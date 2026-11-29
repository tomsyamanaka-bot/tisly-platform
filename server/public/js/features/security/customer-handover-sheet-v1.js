/**
 * 社内 Security の顧客ログイン管理。
 * 一覧は常時出さず、ボタンの
 * モーダルだけで開く。
 * 平文は発行した直後だけ残す。
 */

import {
  getPropertyScope,
  onPropertyScopeChange,
} from "../../shared/property-scope-v1.js";

const PORTAL_URL = "https://tisly.jp/customer";
const API = "/api/customer-portal/v1/admin/handover";

/** 固定URLだけのQR。外部APIは使わない */
const PORTAL_QR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="168" height="168" viewBox="0 0 27 27" shape-rendering="crispEdges" role="img" aria-label="顧客ログインURLのQRコード"><path fill="#ffffff" d="M0 0h27v27H0z"/><path stroke="#000000" d="M1 1.5h7m2 0h2m1 0h1m3 0h1m1 0h7M1 2.5h1m5 0h1m3 0h1m1 0h2m1 0h2m1 0h1m5 0h1M1 3.5h1m1 0h3m1 0h1m1 0h2m1 0h1m2 0h1m1 0h1m1 0h1m1 0h3m1 0h1M1 4.5h1m1 0h3m1 0h1m1 0h2m2 0h3m3 0h1m1 0h3m1 0h1M1 5.5h1m1 0h3m1 0h1m1 0h1m1 0h3m1 0h1m3 0h1m1 0h3m1 0h1M1 6.5h1m5 0h1m1 0h4m2 0h2m2 0h1m5 0h1M1 7.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M9 8.5h3m1 0h1m1 0h2M1 9.5h1m1 0h5m2 0h1m1 0h1m1 0h4m1 0h5M2 10.5h1m1 0h1m1 0h1m4 0h3m1 0h1m1 0h1m2 0h1m3 0h1M7 11.5h1m4 0h1m1 0h1m1 0h1m5 0h1m1 0h2M3 12.5h4m3 0h2m1 0h1m1 0h1m2 0h3m4 0h1M5 13.5h3m2 0h1m2 0h3m2 0h4m1 0h3M1 14.5h1m2 0h1m5 0h2m3 0h1m1 0h2m1 0h1m1 0h1m1 0h1M1 15.5h1m4 0h5m1 0h2m1 0h2m2 0h4m1 0h2M1 16.5h1m2 0h1m1 0h1m1 0h1m2 0h2m4 0h2m1 0h2m3 0h1M1 17.5h1m1 0h3m1 0h1m3 0h5m1 0h5m1 0h1M9 18.5h2m2 0h2m1 0h2m3 0h2M1 19.5h7m2 0h1m2 0h3m1 0h1m1 0h1m1 0h1m1 0h3M1 20.5h1m5 0h1m1 0h1m1 0h3m1 0h3m3 0h2m1 0h2M1 21.5h1m1 0h3m1 0h1m1 0h2m3 0h8m1 0h1M1 22.5h1m1 0h3m1 0h1m1 0h1m2 0h1m1 0h1m3 0h2m1 0h5M1 23.5h1m1 0h3m1 0h1m1 0h1m1 0h1m3 0h3m4 0h2m1 0h1M1 24.5h1m5 0h1m2 0h2m3 0h1m1 0h2m1 0h3m2 0h1M1 25.5h7m1 0h1m1 0h1m1 0h3m3 0h7"/></svg>';

const SITE_CUSTOMER = {
  "SEC-JP-ITABASHI-LIVE": ["TOMS001", "板橋自宅"],
  "HOME-JP-ITABASHI-LIVE": ["TOMS001", "板橋自宅"],
  "SEC-JP-TOYOSHIMA-001": ["TOYOSHIMA001", "豊島邸"],
  "HOME-JP-TOYOSHIMA": ["TOYOSHIMA001", "豊島邸"],
  "SEC-JP-RYUGASAKI-001": ["WASHMATE001", "ウォッシュメイト龍ヶ崎店"],
  "HOME-JP-RYUGASAKI": ["WASHMATE001", "ウォッシュメイト龍ヶ崎店"],
  "SEC-JP-KEEPRISING-001": ["KEEPRISING001", "Keep Rising"],
  "HOME-JP-KEEPRISING": ["KEEPRISING001", "Keep Rising"],
};

const issued = new Map();
let accounts = [];
let target = null;
let sheetUsername = "";

function $(id) {
  return document.getElementById(id);
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function authHeaders() {
  const token =
    sessionStorage.getItem("tisly_token") ||
    localStorage.getItem("tisly_admin_token") ||
    localStorage.getItem("tisly_token") ||
    "";
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function setStatus(text) {
  const el = $("cls-status");
  if (el) el.textContent = text || "";
}

/** お客様用。家族追加は viewer */
const CUSTOMER_ROLES = new Set(["owner", "viewer"]);

function isCustomerRole(role) {
  return CUSTOMER_ROLES.has(String(role || ""));
}

function roleLabel(role) {
  if (role === "owner") return "主契約者";
  if (role === "admin" || role === "super_admin") return "管理者";
  if (role === "viewer") return "家族";
  if (role === "installer") return "施工";
  if (role === "maintenance") return "保守";
  if (role === "manager") return "管理";
  if (role === "surveyor") return "現調";
  return role || "利用者";
}

function compareAccounts(a, b) {
  if (a.role === "owner" && b.role !== "owner") return -1;
  if (b.role === "owner" && a.role !== "owner") return 1;
  return String(a.username).localeCompare(String(b.username), "ja");
}

function statusLabel(status) {
  return status === "active" ? "有効" : "停止";
}

function resolveTarget(detail) {
  const site = String(detail?.selectedSiteId || "");
  const property = String(detail?.selectedPropertyId || "");
  const hit = SITE_CUSTOMER[site] || SITE_CUSTOMER[property];
  if (!hit) return null;
  const name = String(detail?.displayName || hit[1] || hit[0]).trim();
  return { code: hit[0], name: name || hit[1] };
}

function currentDetail() {
  const scope = getPropertyScope();
  if (scope.selectedSiteId || scope.selectedPropertyId) return scope;
  const sel = $("sf-site-select");
  return {
    selectedSiteId: sel?.value || "",
    selectedPropertyId: "",
    displayName: sel?.selectedOptions?.[0]?.textContent || "",
  };
}

function knownPassword(username) {
  return issued.get(String(username || "").toLowerCase()) || "";
}

/**
 * LINEへ貼る文面。URLは固定で、
 * 物件IDのクエリは付けない。
 */
function buildLineText(account) {
  const pw =
    knownPassword(account?.username) ||
    "設定済み（再発行すると表示されます）";
  const memo = account?.displayName ? `\nメモ: ${account.displayName}` : "";
  const name = target?.name || "";
  const code = target?.code || "";
  return [
    "TiSLY ご利用開始のご案内",
    "",
    `物件: ${name}`,
    `ログインURL: ${PORTAL_URL}`,
    `顧客コード: ${code}`,
    `ログインID: ${account?.username || ""}${memo}`,
    `パスワード: ${pw}`,
    "",
    "【iPhone】Safariで開く → 共有 → ホーム画面に追加 → 通知を許可",
    "【Android】Chromeで開く → メニュー → ホーム画面に追加 → 通知を許可",
    "",
    "ご不明な点は株式会社TOMSまでご連絡ください。",
  ].join("\n");
}

function paintSheet(account) {
  const site = $("cls-sheet-site");
  const code = $("cls-sheet-code");
  const user = $("cls-sheet-user");
  const memo = $("cls-sheet-memo");
  const pw = $("cls-sheet-pw");
  const url = $("cls-sheet-url");
  if (site) site.textContent = target?.name || "—";
  if (code) code.textContent = target?.code || "—";
  if (user) user.textContent = account?.username || "—";
  if (memo) {
    memo.textContent = account?.displayName || "—";
  }
  if (pw) {
    pw.textContent =
      knownPassword(account?.username) ||
      "設定済み（再発行すると表示されます）";
  }
  if (url) url.textContent = PORTAL_URL;
}

function selectSheet(username) {
  sheetUsername = String(username || "");
  const account =
    accounts.find((row) => row.username === sheetUsername) ||
    accounts.find((row) => row.role === "owner") ||
    accounts[0] ||
    null;
  if (account) sheetUsername = account.username;
  paintSheet(account);
  return account;
}

function showIssued(username, password, lineText) {
  issued.set(String(username).toLowerCase(), password);
  const box = $("cls-issued");
  if (!box) return;
  box.hidden = false;
  box.innerHTML = [
    "<p>発行したパスワードです。このあとサーバーは平文を返しません。</p>",
    `<strong>${esc(username)}</strong>`,
    `<span class="cls-secret">${esc(password)}</span>`,
  ].join("");
  void lineText;
}

function paintCount() {
  const el = $("cls-count");
  if (el) el.textContent = String(accounts.length);
}

function accountItem(row, primaries, activePrimaries) {
  const lastPrimary = row.primary && primaries.length <= 1;
  const lastActive =
    row.primary &&
    row.status === "active" &&
    activePrimaries.length <= 1;
  const next = row.status === "active" ? "suspended" : "active";
  const toggleLabel = row.status === "active" ? "停止" : "有効化";
  const toggleClass =
    row.status === "active" ? "cls-btn-gray" : "cls-btn-green";
  return `<li class="cls-account">
        <strong>${esc(row.username)}</strong>
        <p class="cls-meta">${esc(row.displayName || roleLabel(row.role))} · ${esc(roleLabel(row.role))} · ${esc(statusLabel(row.status))}</p>
        <div class="cls-row-actions">
          <button type="button" class="cls-btn" data-act="reissue" data-user="${esc(row.username)}">🔑 PW再発行</button>
          <button type="button" class="cls-btn" data-act="sheet" data-user="${esc(row.username)}">📄 引き渡しシート</button>
          <button type="button" class="cls-btn ${toggleClass}" data-act="status" data-next="${next}" data-user="${esc(row.username)}" ${lastActive ? "disabled" : ""}>${toggleLabel}</button>
          <button type="button" class="cls-btn cls-btn-alert" data-act="delete" data-user="${esc(row.username)}" ${lastPrimary || lastActive ? "disabled" : ""}>削除</button>
        </div>
      </li>`;
}

/**
 * お客様用を上に出す。
 * admin など社内ロールは
 * 初期状態で折りたたむ。
 */
function renderAccounts() {
  const list = $("cls-accounts");
  const staffHost = $("cls-staff");
  const staffList = $("cls-staff-list");
  const staffSummary = $("cls-staff-summary");
  if (!list) return;
  paintCount();
  const activePrimaries = accounts.filter(
    (row) => row.primary && row.status === "active"
  );
  const primaries = accounts.filter((row) => row.primary);
  if (!accounts.length) {
    list.innerHTML = "<li class=\"cls-note\">ログインはまだありません。</li>";
    if (staffHost) staffHost.hidden = true;
    selectSheet("");
    return;
  }
  const customers = accounts
    .filter((row) => isCustomerRole(row.role))
    .sort(compareAccounts);
  const staff = accounts
    .filter((row) => !isCustomerRole(row.role))
    .sort(compareAccounts);
  list.innerHTML = customers.length
    ? customers
        .map((row) => accountItem(row, primaries, activePrimaries))
        .join("")
    : "<li class=\"cls-note\">お客様用のログインはまだありません。</li>";
  if (staffHost) {
    if (!staff.length) {
      staffHost.hidden = true;
    } else {
      staffHost.hidden = false;
      if (staffSummary) {
        staffSummary.textContent = `社内アカウント（${staff.length}件）`;
      }
      if (staffList) {
        staffList.innerHTML = staff
          .map((row) => accountItem(row, primaries, activePrimaries))
          .join("");
      }
    }
  }
  selectSheet(sheetUsername);
}

async function api(path, options) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...authHeaders(),
      ...(options?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    throw new Error("社内ログインが必要です。/app から入り直してください。");
  }
  if (!res.ok || data.status === "error") {
    throw new Error(data.error || "操作に失敗しました");
  }
  return data;
}

async function loadAccounts() {
  const lead = $("cls-site");
  if (!target) {
    if (lead) lead.textContent = "対象: 顧客コード未登録の物件";
    accounts = [];
    renderAccounts();
    setStatus("この物件の顧客コードは未登録です。");
    return;
  }
  if (lead) lead.textContent = `対象: ${target.name} / ${target.code}`;
  setStatus(`${target.name}（${target.code}）を読み込んでいます`);
  const data = await api(`${API}/${encodeURIComponent(target.code)}`);
  accounts = Array.isArray(data.accounts) ? data.accounts : [];
  renderAccounts();
  setStatus(`${target.name} のログイン ${accounts.length} 件`);
}

async function reissue(username) {
  const row = accounts.find((item) => item.username === username);
  const label = row?.displayName || username;
  const ok = window.confirm(
    `${label} のパスワードを再発行します。\n今のパスワードはすぐ使えなくなります。`
  );
  if (!ok) return;
  const data = await api(`${API}/${encodeURIComponent(target.code)}/reissue`, {
    method: "POST",
    body: JSON.stringify({ username }),
  });
  showIssued(data.username, data.password, data.lineText);
  sheetUsername = data.username;
  await loadAccounts();
  selectSheet(data.username);
  $("cls-sheet")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function toggleStatus(username, next) {
  await api(
    `${API}/${encodeURIComponent(target.code)}/users/${encodeURIComponent(username)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    }
  );
  await loadAccounts();
  setStatus(next === "suspended" ? "停止しました" : "有効に戻しました");
}

async function removeAccount(username) {
  const row = accounts.find((item) => item.username === username);
  const label = row?.displayName || username;
  const ok = window.confirm(
    `${label} を削除します。\nこのIDではログインできなくなります。`
  );
  if (!ok) return;
  await api(
    `${API}/${encodeURIComponent(target.code)}/users/${encodeURIComponent(username)}`,
    { method: "DELETE" }
  );
  issued.delete(String(username).toLowerCase());
  if (sheetUsername === username) sheetUsername = "";
  await loadAccounts();
  setStatus("削除しました");
}

async function addFamily(event) {
  event.preventDefault();
  if (!target) {
    setStatus("先に物件を選んでください");
    return;
  }
  const username = $("cls-family-id")?.value || "";
  const displayName = $("cls-family-name")?.value || "";
  const data = await api(`${API}/${encodeURIComponent(target.code)}/family`, {
    method: "POST",
    body: JSON.stringify({ username, displayName }),
  });
  if ($("cls-family-id")) $("cls-family-id").value = "";
  if ($("cls-family-name")) $("cls-family-name").value = "";
  showIssued(data.username, data.password, data.lineText);
  sheetUsername = data.username;
  await loadAccounts();
  selectSheet(data.username);
  setStatus("家族アカウントを追加し、初期パスワードを発行しました");
}

async function copyLine() {
  const account =
    accounts.find((row) => row.username === sheetUsername) || accounts[0];
  if (!account) {
    setStatus("コピーするログインがありません");
    return;
  }
  const text = buildLineText(account);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  setStatus("LINE/メール用の文面をコピーしました");
}

function printSheet() {
  const style = document.createElement("style");
  style.id = "cls-print-page";
  style.textContent = "@page { size: A4 portrait; margin: 12mm; }";
  document.head.appendChild(style);
  document.body.classList.add("cls-printing");
  const done = () => {
    document.body.classList.remove("cls-printing");
    style.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
}

function openModal() {
  const modal = $("cls-modal");
  if (!modal) return;
  modal.hidden = false;
  $("cls-open")?.setAttribute("aria-expanded", "true");
  document.body.classList.add("cls-modal-open");
  $("cls-close")?.focus();
}

function closeModal() {
  const modal = $("cls-modal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  $("cls-open")?.setAttribute("aria-expanded", "false");
  document.body.classList.remove("cls-modal-open");
  $("cls-open")?.focus();
}

/**
 * 豊島邸はフロアシェルを隠す。
 * ボタンだけはシステム情報の
 * 近く、またはその直下へ出す。
 */
function placeLauncher() {
  const launch = $("cls-launch");
  if (!launch) return;
  const toyoshima = document.body.classList.contains("is-toyoshima");
  const infra = $("sf-infra-care");
  const notify = $("sf-staff-notify");
  const anchor = toyoshima || !infra ? notify : infra;
  if (!anchor || launch.previousElementSibling === anchor) return;
  anchor.insertAdjacentElement("afterend", launch);
}

function bind() {
  $("cls-open")?.addEventListener("click", () => openModal());
  $("cls-modal")?.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-cls-close]");
    if (closer) closeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeModal();
  });
  $("cls-card")?.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || !target) return;
    const username = button.getAttribute("data-user") || "";
    const act = button.getAttribute("data-act");
    const run =
      act === "reissue"
        ? reissue(username)
        : act === "sheet"
          ? Promise.resolve().then(() => {
              selectSheet(username);
              $("cls-sheet")?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              });
            })
          : act === "status"
            ? toggleStatus(username, button.getAttribute("data-next"))
            : act === "delete"
              ? removeAccount(username)
              : null;
    if (!run) return;
    Promise.resolve(run).catch((error) => setStatus(error.message));
  });
  $("cls-family")?.addEventListener("submit", (event) => {
    addFamily(event).catch((error) => setStatus(error.message));
  });
  $("cls-copy")?.addEventListener("click", () => {
    copyLine().catch((error) => setStatus(error.message));
  });
  $("cls-print")?.addEventListener("click", printSheet);
  const qr = $("cls-qr");
  if (qr) qr.innerHTML = PORTAL_QR_SVG;
  const url = $("cls-sheet-url");
  if (url) url.textContent = PORTAL_URL;
}

function applyScope(detail) {
  const next = resolveTarget(detail);
  const same = next?.code === target?.code && next?.name === target?.name;
  if (next?.code !== target?.code) {
    issued.clear();
    sheetUsername = "";
    const staffFold = $("cls-staff");
    if (staffFold) staffFold.open = false;
    const box = $("cls-issued");
    if (box) {
      box.hidden = true;
      box.innerHTML = "";
    }
  }
  target = next;
  if (!next) {
    const lead = $("cls-site");
    if (lead) lead.textContent = "対象: 顧客コード未登録の物件";
    accounts = [];
    renderAccounts();
    setStatus("この物件の顧客コードは未登録です。");
    return;
  }
  if (same && accounts.length) return;
  loadAccounts().catch((error) => setStatus(error.message));
}

function boot() {
  const card = $("cls-card");
  if (!card && !$("cls-launch")) return;
  if (document.body.classList.contains("sf-customer")) {
    $("cls-launch")?.remove();
    $("cls-modal")?.remove();
    return;
  }
  bind();
  placeLauncher();
  const bodyClass = new MutationObserver(() => placeLauncher());
  bodyClass.observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
  applyScope(currentDetail());
  onPropertyScopeChange((detail) => applyScope(detail));
  $("sf-site-select")?.addEventListener("change", () => {
    window.setTimeout(() => applyScope(currentDetail()), 0);
  });
}

boot();
