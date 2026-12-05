/**
 * 検知スクショのカードと全画面。
 * 画像はログイン済みの端末だけ読む。
 */

import {
  CUSTOMER_TOKEN_KEY,
  LEGACY_ADMIN_TOKEN_KEY,
  LEGACY_SESSION_TOKEN_KEY,
  STAFF_TOKEN_KEY,
  decodeTokenPayloadV1,
  pickRealmTokenV1,
} from "../../tisly-auth-realm-v1.js?v=2641";

function tokenStillValidV1(token) {
  const value = String(token || "").trim();
  if (!value) return "";
  const payload = decodeTokenPayloadV1(value);
  if (!payload || payload.exp == null || payload.exp === "") return value;
  const expMs = Number(payload.exp) * 1000;
  if (!Number.isFinite(expMs)) return value;
  if (expMs <= Date.now() + 5000) return "";
  return value;
}

function nvrSnapshotTokenV1(input) {
  const surface = input?.surface === "customer" ? "customer" : "staff";
  const cleaned = {
    staff: tokenStillValidV1(input?.staff),
    customer: tokenStillValidV1(input?.customer),
    legacyAdmin: tokenStillValidV1(input?.legacyAdmin),
    legacySession: tokenStillValidV1(input?.legacySession),
  };
  if (surface === "customer") {
    return pickRealmTokenV1({ surface: "customer", ...cleaned });
  }
  const staff = pickRealmTokenV1({ surface: "staff", ...cleaned });
  if (staff) return staff;
  return pickRealmTokenV1({ surface: "customer", ...cleaned });
}

const SNAP_API = "/api/nvr-ftp/v1/snapshots";

let booted = false;
let painting = false;
const blobUrls = new Map();

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readStored(store, key) {
  try {
    return store?.getItem(key) || "";
  } catch {
    return "";
  }
}

function readBearer() {
  const path = typeof location !== "undefined" ? location.pathname || "" : "";
  const surface = path.startsWith("/customer") ? "customer" : "staff";
  return nvrSnapshotTokenV1({
    surface,
    staff: readStored(localStorage, STAFF_TOKEN_KEY),
    customer:
      readStored(localStorage, CUSTOMER_TOKEN_KEY) ||
      readStored(sessionStorage, CUSTOMER_TOKEN_KEY),
    legacyAdmin: readStored(localStorage, LEGACY_ADMIN_TOKEN_KEY),
    legacySession:
      readStored(sessionStorage, LEGACY_SESSION_TOKEN_KEY) ||
      readStored(localStorage, LEGACY_SESSION_TOKEN_KEY),
  });
}

function readCustomerCode() {
  try {
    return String(
      sessionStorage.getItem("tisly_customer_code") ||
        localStorage.getItem("tisly_customer_code") ||
        ""
    )
      .trim()
      .toUpperCase();
  } catch {
    return "";
  }
}

function readSiteId() {
  const fromBody = String(
    document.body?.getAttribute("data-sf-site-id") || ""
  ).trim();
  if (fromBody) return fromBody;
  return String(window.__TISLY_SF_SITE_ID || "").trim();
}

function formatJst(iso) {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return String(iso || "");
  }
}

function ensureCss() {
  if (document.getElementById("nvr-snapshot-css")) return;
  const link = document.createElement("link");
  link.id = "nvr-snapshot-css";
  link.rel = "stylesheet";
  link.href = "/css/features/security/nvr-snapshot-card-v1.css";
  document.head.appendChild(link);
}

function ensureDialog() {
  let dialog = document.getElementById("nvr-snap-dialog");
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.id = "nvr-snap-dialog";
  dialog.className = "nvr-snap-dialog";
  dialog.innerHTML = `
    <img id="nvr-snap-full" alt="検知スクショ" />
    <p id="nvr-snap-caption"></p>
    <button type="button" class="nvr-snap-close" data-nvr-close>
      閉じる
    </button>`;
  document.body.appendChild(dialog);
  dialog.addEventListener("click", (event) => {
    const close = event.target.closest?.("[data-nvr-close]");
    if (!close && event.target !== dialog) return;
    if (typeof dialog.close === "function") dialog.close();
  });
  dialog.querySelector("[data-nvr-close]")?.addEventListener("click", () => {
    if (typeof dialog.close === "function") dialog.close();
  });
  return dialog;
}

function findAnchor() {
  return (
    document.getElementById("sf-alarm-panel") ||
    document.getElementById("ts-alarm-card") ||
    document.getElementById("nvr-snapshot-portal") ||
    document.querySelector(".cv-notifications") ||
    document.getElementById("notif-list")
  );
}

function ensureCard() {
  const anchor = findAnchor();
  if (!anchor) return null;
  let card = document.getElementById("nvr-snapshot-card");
  if (!card) {
    card = document.createElement("section");
    card.id = "nvr-snapshot-card";
    card.className = "nvr-snap-card";
    card.setAttribute("aria-label", "検知スクショ");
    card.innerHTML = `
      <h3 class="nvr-snap-title">検知スクショ</h3>
      <div class="nvr-snap-grid" id="nvr-snap-grid"></div>
      <p class="nvr-snap-empty" id="nvr-snap-empty">読み込み中です</p>`;
  }
  if (anchor.id === "nvr-snapshot-portal") {
    if (card.parentElement !== anchor) anchor.appendChild(card);
    return card;
  }
  if (anchor.id === "notif-list") {
    if (card.nextElementSibling !== anchor) {
      anchor.parentElement?.insertBefore(card, anchor);
    }
    return card;
  }
  if (card.previousElementSibling !== anchor) {
    anchor.parentElement?.insertBefore(card, anchor.nextSibling);
  }
  return card;
}

async function authedBlob(path) {
  const cached = blobUrls.get(path);
  if (cached) return cached;
  const headers = {};
  const token = readBearer();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (location.pathname.startsWith("/customer")) {
    headers["X-Tisly-Portal"] = "customer";
  }
  const res = await fetch(path, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  blobUrls.set(path, url);
  return url;
}

export async function hydrateNvrSnapshotThumbsV1(root) {
  const scope = root || document;
  const buttons = scope.querySelectorAll("[data-nvr-file]");
  for (const button of buttons) {
    const file = button.getAttribute("data-nvr-file") || "";
    const img = button.querySelector("img");
    if (!file || !img || img.dataset.nvrReady === "1") continue;
    img.dataset.nvrReady = "1";
    try {
      img.src = await authedBlob(file);
      img.alt = button.getAttribute("data-nvr-title") || "検知スクショ";
    } catch {
      img.alt = "画像を読み込めませんでした";
      button.insertAdjacentHTML(
        "beforeend",
        `<span class="nvr-snap-miss">画像を読み込めませんでした</span>`
      );
    }
  }
}

async function refreshCard() {
  const card = ensureCard();
  if (!card) return;
  const grid = card.querySelector("#nvr-snap-grid");
  const empty = card.querySelector("#nvr-snap-empty");
  if (!grid || !empty) return;
  const params = new URLSearchParams();
  const siteId = readSiteId();
  const code = readCustomerCode();
  if (siteId) params.set("siteId", siteId);
  if (code) params.set("customerCode", code);
  try {
    const headers = {};
    const token = readBearer();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${SNAP_API}?${params.toString()}`, {
      headers,
      cache: "no-store",
    });
    if (res.status === 401) {
      empty.textContent = "ログインすると検知画像を表示します";
      grid.innerHTML = "";
      return;
    }
    if (!res.ok) {
      empty.textContent = "検知画像を取得できませんでした";
      return;
    }
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      empty.textContent = "まだ検知画像はありません";
      grid.innerHTML = "";
      return;
    }
    empty.textContent = "";
    grid.innerHTML = items
      .map((item) => {
        const title = `${item.label || "検知"} ${formatJst(item.at)}`;
        return `<button type="button" class="nvr-snap-thumb" data-nvr-file="${escapeHtml(
          item.imagePath
        )}" data-nvr-title="${escapeHtml(title)}">
          <img alt="検知スクショ" data-nvr-pending="1" />
          <span class="nvr-snap-meta">${escapeHtml(title)}</span>
        </button>`;
      })
      .join("");
    await hydrateNvrSnapshotThumbsV1(grid);
  } catch {
    empty.textContent = "検知画像を取得できませんでした";
  }
}

function openPreview(button) {
  const dialog = ensureDialog();
  const img = dialog.querySelector("#nvr-snap-full");
  const caption = dialog.querySelector("#nvr-snap-caption");
  const source = button.querySelector("img");
  if (img) {
    img.src = source?.src || "";
    img.alt = button.getAttribute("data-nvr-title") || "検知スクショ";
  }
  if (caption) {
    caption.textContent = button.getAttribute("data-nvr-title") || "";
  }
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
}

export function bootNvrSnapshotUiV1() {
  ensureCss();
  ensureDialog();
  ensureCard();
  void hydrateNvrSnapshotThumbsV1(document);
  if (booted) {
    void refreshCard();
    return;
  }
  booted = true;
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-nvr-file]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    openPreview(button);
  });
  const observer = new MutationObserver(() => {
    if (painting) return;
    painting = true;
    try {
      ensureCard();
      void hydrateNvrSnapshotThumbsV1(document);
    } finally {
      painting = false;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setInterval(() => {
    void refreshCard();
  }, 8000);
  void refreshCard();
}
