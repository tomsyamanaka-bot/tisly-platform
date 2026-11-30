/**
 * 自動保護のバッジ。
 * 社内とお客様で文言を分ける。音は出さない。
 * 手動解除は社内の /app だけ。
 */

import { resolveSecuritySiteId } from "../../customer-tenant-session-v1.js";
import { showViewportToast } from "./toast-viewport-v1.js";

const STAFF_BADGE =
  "🔧 要メンテナンス（連続チャタリング保護中・15分正常で自動復帰）";
const CUSTOMER_BADGE =
  "🛡️ 自動保護モード中（TOMS保守センターへ点検連携済み）";
const RELEASE_LABEL = "🔓 保護を今すぐ解除";
const STAFF_ROLES = new Set([
  "admin",
  "super_admin",
  "manager",
  "installer",
  "maintenance",
  "surveyor",
]);

function customerView() {
  return document.body.classList.contains("sf-customer");
}

function selectedSiteId() {
  if (customerView()) {
    return String(resolveSecuritySiteId() || "").trim();
  }
  return String(
    document.getElementById("sf-site-select")?.value || ""
  ).trim();
}

function paintHost(active, text, names) {
  const host = document.getElementById("sf-chatter-protect");
  if (!host) return;
  host.hidden = !active;
  const label = host.querySelector("[data-chatter-label]");
  const sensors = host.querySelector("[data-chatter-sensors]");
  if (label) label.textContent = active ? text : "";
  if (sensors) sensors.textContent = active ? names : "";
}

function paintInline(active, text, names) {
  document.querySelectorAll("[data-chatter-inline]").forEach((node) => {
    node.remove();
  });
  if (!active) return;
  const line = names ? `${text}（${names}）` : text;
  for (const id of ["ts-di-card", "sf-pro-di-list"]) {
    const node = document.getElementById(id);
    if (!node) continue;
    const badge = document.createElement("p");
    badge.className = customerView()
      ? "sf-chatter-badge is-customer"
      : "sf-chatter-badge is-staff";
    badge.setAttribute("data-chatter-inline", "1");
    badge.textContent = line;
    node.prepend(badge);
  }
}

function paintRelease(active) {
  const button = document.getElementById("sf-chatter-release");
  if (!button) return;
  if (customerView()) {
    button.remove();
    return;
  }
  button.hidden = !active;
  button.textContent = RELEASE_LABEL;
}

function tokenPayload(token) {
  const part = String(token || "").split(".")[1] || "";
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(pad));
  } catch {
    return null;
  }
}

function tokenIsStaff(token) {
  const payload = tokenPayload(token);
  if (!payload) return false;
  if (payload.scope === "platform") return true;
  return STAFF_ROLES.has(String(payload.role || ""));
}

/** 社内トークンだけ付ける。顧客トークンは送らない。 */
function staffToken() {
  let session = "";
  let admin = "";
  try {
    session = sessionStorage.getItem("tisly_token") || "";
    admin = localStorage.getItem("tisly_admin_token") || "";
  } catch {
    /* 保存領域が無いときは空のまま */
  }
  if (tokenIsStaff(session)) return session;
  if (tokenIsStaff(admin)) return admin;
  return "";
}

function staffHeaders() {
  const headers = { "Content-Type": "application/json" };
  headers["X-Tisly-Surface"] = "staff";
  const token = staffToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function toast(message) {
  showViewportToast("sf-chatter-toast", "ts-toast", message, 3200);
}

async function refreshChatterProtectBadge() {
  const siteId = selectedSiteId();
  if (!siteId) {
    paintHost(false, "", "");
    paintInline(false, "", "");
    paintRelease(false);
    return;
  }
  let data = null;
  try {
    const res = await fetch(
      `/api/home/v1/chatter-protect?siteId=${encodeURIComponent(siteId)}&_=${Date.now()}`,
      { cache: "no-store", credentials: "same-origin" }
    );
    if (res.ok) data = await res.json();
  } catch {
    data = null;
  }
  const active = Boolean(data?.active);
  const text = customerView()
    ? String(data?.customerBadge || CUSTOMER_BADGE)
    : String(data?.staffBadge || STAFF_BADGE);
  const names = (data?.sensors || [])
    .map((row) => String(row?.sensorName || "").trim())
    .filter(Boolean)
    .join(" / ");
  paintHost(active, text, names);
  paintInline(active, text, names);
  paintRelease(active);
}

async function releaseNow(button) {
  if (customerView()) return;
  const siteId = selectedSiteId();
  if (!siteId) {
    toast("物件を選んでから解除してください");
    return;
  }
  button.disabled = true;
  try {
    const res = await fetch("/api/home/v1/chatter-protect/release", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: staffHeaders(),
      body: JSON.stringify({ siteId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || "保護の解除に失敗しました");
    }
    paintHost(false, "", "");
    paintInline(false, "", "");
    paintRelease(false);
    toast("連続チャタリング保護を解除し、監視へ戻しました");
    await refreshChatterProtectBadge();
  } catch (err) {
    toast(err instanceof Error ? err.message : "保護の解除に失敗しました");
  } finally {
    button.disabled = false;
  }
}

function bindRelease() {
  const button = document.getElementById("sf-chatter-release");
  if (!button) return;
  if (customerView()) {
    button.remove();
    return;
  }
  if (button.dataset.bound === "1") return;
  button.dataset.bound = "1";
  button.addEventListener("click", () => {
    void releaseNow(button);
  });
}

function bind() {
  bindRelease();
  document.getElementById("sf-site-select")?.addEventListener("change", () => {
    void refreshChatterProtectBadge();
  });
  window.setInterval(() => {
    void refreshChatterProtectBadge();
  }, 15000);
  void refreshChatterProtectBadge();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bind);
} else {
  bind();
}
