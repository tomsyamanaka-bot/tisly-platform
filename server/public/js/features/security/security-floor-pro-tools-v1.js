/**
 * 社内向け Security 施工・保守 Pro ツール UI
 * /app/security-v1 専用（operator のみ）
 */

import {
  resolveHomeSiteId,
  showSecurityRemoteToastV1,
} from "./security-floor-remote-config-v1.js";
import {
  buildOtaDeployRequestV1,
  buildOtaVersionRequestV1,
  formatFirmwareVersionLabel,
  formatOtaHeartbeatLabel,
  otaCardStatusText,
  otaConfirmMessageV1,
  otaDeployNeedsConfirmV1,
  resolveOtaSiteSlugV1,
} from "./ota-site-card-v1.js";
import { refreshOpsSafetyCardV1 } from "./ops-safety-card-v1.js?v=2619";
import {
  getSelectedSiteId,
  onPropertyScopeChange,
} from "../../shared/property-scope-v1.js";
import { pinStaffShellyCard } from "./staff-shelly-card-v1.js?v=2622";

const HOME_API = "/api/home/v1";

/**
 * Shelly の保存キー。
 * ドロップダウンの物件だけを使い、
 * 未登録を板橋へ寄せない。
 */
const SHELLY_SITE_KEY = {
  "SEC-JP-ITABASHI-LIVE": "HOME-JP-ITABASHI-LIVE",
  "HOME-JP-ITABASHI-LIVE": "HOME-JP-ITABASHI-LIVE",
  TOMS001: "HOME-JP-ITABASHI-LIVE",
  HOME001: "HOME-JP-ITABASHI-LIVE",
  "SEC-JP-TOYOSHIMA-001": "HOME-JP-TOYOSHIMA",
  "HOME-JP-TOYOSHIMA": "HOME-JP-TOYOSHIMA",
  TOYOSHIMA001: "HOME-JP-TOYOSHIMA",
  "SEC-JP-RYUGASAKI-001": "HOME-JP-RYUGASAKI",
  "HOME-JP-RYUGASAKI": "HOME-JP-RYUGASAKI",
  WASHMATE001: "HOME-JP-RYUGASAKI",
  "SEC-JP-KEEPRISING-001": "HOME-JP-KEEPRISING",
  "HOME-JP-KEEPRISING": "HOME-JP-KEEPRISING",
  KEEPRISING001: "HOME-JP-KEEPRISING",
};

let currentHomeSiteId = "HOME-JP-ITABASHI-LIVE";
let currentSecuritySiteId = "";
let currentShellySiteId = "HOME-JP-ITABASHI-LIVE";
let shellyPaintSeq = 0;
let diPollTimer = null;

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg) {
  if (typeof showSecurityRemoteToastV1 === "function") {
    showSecurityRemoteToastV1(msg);
  }
}

function showStaffOtaCard() {
  if (document.body.classList.contains("sf-customer")) return;
  const host = $("sf-ota-host");
  if (host) host.hidden = false;
  const panel = $("sf-pro-ota-panel");
  if (panel) panel.hidden = false;
}

function resolveShellyStorageSiteId(securitySiteId) {
  const id = String(securitySiteId || "").trim();
  if (!id) return "";
  if (SHELLY_SITE_KEY[id]) return SHELLY_SITE_KEY[id];
  const upper = id.toUpperCase();
  if (SHELLY_SITE_KEY[upper]) return SHELLY_SITE_KEY[upper];
  if (upper.includes("RYUGASAKI") || upper.includes("WASHMATE")) {
    return "HOME-JP-RYUGASAKI";
  }
  if (upper.includes("KEEPRISING")) return "HOME-JP-KEEPRISING";
  if (upper.includes("TOYOSHIMA") || upper.includes("TOSHIMA")) {
    return "HOME-JP-TOYOSHIMA";
  }
  if (
    upper.includes("ITABASHI") ||
    upper === "TOMS001" ||
    upper === "HOME001"
  ) {
    return "HOME-JP-ITABASHI-LIVE";
  }
  return id;
}

function liveSecuritySiteId() {
  return String(
    $("sf-site-select")?.value || currentSecuritySiteId || ""
  ).trim();
}

/**
 * 保存と送信は、いま選んでいる
 * ドロップダウンの物件だけを使う。
 */
function liveShellySiteId() {
  const security = liveSecuritySiteId();
  return (
    resolveShellyStorageSiteId(security) ||
    resolveShellyStorageSiteId(resolveHomeSiteId(security)) ||
    ""
  );
}

function setHomeSite(securitySiteId, opts = {}) {
  const prevShelly = currentShellySiteId;
  const prevSecurity = currentSecuritySiteId;
  currentSecuritySiteId = String(
    securitySiteId || liveSecuritySiteId() || ""
  ).trim();
  currentHomeSiteId = resolveHomeSiteId(currentSecuritySiteId);
  currentShellySiteId =
    resolveShellyStorageSiteId(currentSecuritySiteId) ||
    resolveShellyStorageSiteId(currentHomeSiteId);
  showStaffOtaCard();
  const label = $("sf-pro-site-label");
  if (label) {
    label.textContent = selectedSiteLabel(currentSecuritySiteId);
  }
  applyToyoshimaOptionalModuleVisibility();
  const shellyChanged = currentShellySiteId !== prevShelly;
  const siteChanged = currentSecuritySiteId !== prevSecurity;
  if (shellyChanged) blankShellyLinkForm();
  if (opts.silent) {
    if (shellyChanged) loadShellyLinkPanel().catch(() => {});
    if (siteChanged) {
      refreshOpsSafetyCardV1(currentSecuritySiteId).catch(() => {});
    }
    return;
  }
  refreshProToolsPanels().catch(() => {});
}

function applyToyoshimaOptionalModuleVisibility() {
  /* 状態や機器構成を見ずに、社内の1枚を開く */
  pinStaffShellyCard();
  const hide = isToyoshimaHomeSite(currentHomeSiteId);
  const intercom = $("sf-intercom-link");
  if (intercom) {
    intercom.hidden = hide;
    intercom.setAttribute("aria-hidden", hide ? "true" : "false");
  }
}

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!data?.ok && data?.error) throw new Error(data.error);
  return data;
}

function renderTestPulseOutputs(outputs) {
  const root = $("sf-pro-test-grid");
  if (!root) return;
  if (!outputs?.length) {
    root.innerHTML = '<p class="sf-pro-hint">出力回路がありません</p>';
    return;
  }
  root.innerHTML = outputs
    .map(
      (o) => `<button type="button" class="sf-pro-pulse-btn" data-pro-output="${escapeHtml(
        o.id
      )}" data-pro-building="${escapeHtml(o.building || "")}">
        <span class="sf-pro-pulse-label">${escapeHtml(o.label)}</span>
        <span class="sf-pro-pulse-sub">1秒テストON</span>
      </button>`
    )
    .join("");
}

async function loadTestOutputs() {
  const data = await fetchJson(
    `${HOME_API}/hardware/test-outputs?siteId=${encodeURIComponent(currentHomeSiteId)}`
  );
  renderTestPulseOutputs(data.outputs);
}

function renderDiChannels(channels) {
  const root = $("sf-pro-di-list");
  if (!root) return;
  if (!channels?.length) {
    root.innerHTML = '<p class="sf-pro-hint">DI端子情報がありません</p>';
    return;
  }
  root.innerHTML = channels
    .map(
      (c) => `<div class="sf-pro-di-row ${c.state === "detecting" ? "is-on" : ""}">
      <div class="sf-pro-di-state">
        <span class="sf-pro-di-emoji" aria-hidden="true">${c.stateEmoji || "⚪"}</span>
        <div>
          <strong class="sf-pro-di-label">${escapeHtml(c.label)}</strong>
          <span class="sf-pro-di-sub">${escapeHtml(c.stateLabel || "OFF")}</span>
        </div>
      </div>
      <button type="button" class="sf-pro-di-trigger" data-pro-di="${escapeHtml(
        c.id
      )}" data-pro-building="${escapeHtml(c.building || "")}">
        ⚡ 擬似発報
      </button>
    </div>`
    )
    .join("");
}

async function loadDiStatus() {
  const data = await fetchJson(
    `${HOME_API}/hardware/di-status?siteId=${encodeURIComponent(currentHomeSiteId)}`
  );
  renderDiChannels(data.channels);
}

function startDiPolling() {
  stopDiPolling();
  loadDiStatus().catch(() => {});
  diPollTimer = setInterval(() => {
    loadDiStatus().catch(() => {});
    loadKittingPanel().catch(() => {});
  }, 2500);
}

function stopDiPolling() {
  if (diPollTimer) {
    clearInterval(diPollTimer);
    diPollTimer = null;
  }
}

async function runDiTrigger(diId, building) {
  const body = {
    siteId: currentHomeSiteId,
    diId,
    actor: "operator-pro",
  };
  if (building) body.building = building;
  const data = await fetchJson(`${HOME_API}/hardware/test-di-trigger`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let msg = data.message || "DI擬似発報を実行しました";
  if (data.lightsQueued) {
    msg =
      `${msg}` +
      (String(msg).includes("DO2")
        ? ""
        : `（DO2+DO3 ${data.durationSec || ""}秒点灯）`);
  } else if (data.isWithinTimeRange === false) {
    if (!String(msg).includes("時間帯外")) {
      msg += "（点灯時間帯外のためリレーは動作しません）";
    }
  }
  toast(msg);
  await loadDiStatus().catch(() => {});
}

async function loadFieldPhotos() {
  const data = await fetchJson(
    `${HOME_API}/field-photos?siteId=${encodeURIComponent(currentHomeSiteId)}`
  );
  renderFieldPhotos(data.photos);
}

function renderFieldPhotos(photos) {
  const root = $("sf-pro-photo-grid");
  if (!root) return;
  if (!photos?.length) {
    root.innerHTML = '<p class="sf-pro-hint">まだ写真がありません</p>';
    return;
  }
  root.innerHTML = photos
    .map(
      (p) => `<figure class="sf-pro-photo-card">
      <button type="button" class="sf-pro-photo-thumb" data-pro-photo-preview="${escapeHtml(
        p.url
      )}" aria-label="${escapeHtml(p.title)}">
        <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.title)}" loading="lazy" />
      </button>
      <figcaption>
        <strong>${escapeHtml(p.title)}</strong>
        <span>${escapeHtml(p.categoryLabel || "")}</span>
        <span class="sf-pro-qnap ${p.qnapSyncStatus === "synced" ? "is-synced" : ""}">
          QNAP: ${p.qnapSyncStatus === "synced" ? "同期済" : "待機"}
        </span>
      </figcaption>
      <button type="button" class="sf-pro-photo-del" data-pro-photo-del="${escapeHtml(
        p.id
      )}">削除</button>
    </figure>`
    )
    .join("");
}

async function refreshProToolsPanels() {
  applyToyoshimaOptionalModuleVisibility();
  await Promise.all([
    loadTestOutputs(),
    loadFieldPhotos(),
    loadDiStatus(),
    loadShellyLinkPanel().catch(() => {}),
    loadInfraCarePanel().catch(() => {}),
    loadHeartbeatWatch().catch(() => {}),
    loadOtaPanel(currentSecuritySiteId).catch(() => {}),
    loadKittingPanel().catch(() => {}),
    refreshOpsSafetyCardV1(currentSecuritySiteId).catch(() => {}),
  ]);
  startDiPolling();
}

function readCurrentSiteId() {
  // ヘッダーで選択中の現場IDを
  // 配信のたびに動的に読む
  const selectId = $("sf-site-select")?.value || "";
  const scopeId = getSelectedSiteId() || "";
  const globalId =
    window.__TISLY_SELECTED_SITE_ID || window.__TISLY_SF_SITE_ID || "";
  return String(
    selectId || scopeId || globalId || currentSecuritySiteId || ""
  ).trim();
}

function selectedSiteLabel(siteId) {
  const sel = $("sf-site-select");
  if (!sel) return "選択中の物件";
  const options = Array.from(sel.options || []);
  const hit = options.find((opt) => opt.value === siteId);
  const text = hit?.textContent || sel.selectedOptions?.[0]?.textContent || "";
  return String(text || "選択中の物件").trim();
}

function paintOtaMiss(message) {
  if ($("sf-ota-running")) $("sf-ota-running").textContent = "未受信";
  if ($("sf-ota-server")) $("sf-ota-server").textContent = "未受信";
  if ($("sf-ota-heartbeat")) $("sf-ota-heartbeat").textContent = "未受信";
  if ($("sf-ota-status")) $("sf-ota-status").textContent = message;
}

function otaSiteSlug(rawId) {
  return resolveOtaSiteSlugV1(rawId || readCurrentSiteId());
}

function otaChannel() {
  return $("sf-ota-staging")?.checked ? "staging" : "production";
}

function paintOtaGuardLabels() {
  const all = !!$("sf-ota-all-sites")?.checked;
  const staging = !!$("sf-ota-staging")?.checked;
  const allLab = $("sf-ota-all-sites-label");
  const stageLab = $("sf-ota-staging-label");
  if (allLab) allLab.textContent = all ? "ON" : "OFF";
  if (stageLab) stageLab.textContent = staging ? "ステージング" : "本番";
}

function askOtaGuard(message) {
  const modal = $("sf-ota-guard");
  const text = $("sf-ota-guard-text");
  const ok = $("sf-ota-guard-ok");
  const cancel = $("sf-ota-guard-cancel");
  if (!modal || !text || !ok || !cancel) {
    return Promise.resolve(window.confirm(message));
  }
  text.textContent = message;
  modal.hidden = false;
  return new Promise((resolve) => {
    const finish = (yes) => {
      modal.hidden = true;
      ok.removeEventListener("click", onOk);
      cancel.removeEventListener("click", onCancel);
      resolve(yes);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    ok.addEventListener("click", onOk);
    cancel.addEventListener("click", onCancel);
  });
}

async function loadOtaPanel(siteId) {
  showStaffOtaCard();
  const liveId = String(siteId || readCurrentSiteId()).trim();
  if (liveId) setHomeSite(liveId, { silent: true });
  const siteLabel = $("sf-ota-site");
  if (siteLabel) siteLabel.textContent = `対象: ${selectedSiteLabel(liveId)}`;
  const slug = otaSiteSlug(liveId);
  const host = $("sf-ota-host");
  if (host) {
    host.dataset.otaSlug = slug;
    host.dataset.otaSiteId = liveId;
  }
  const deployBtn = $("sf-ota-deploy");
  if (!slug) {
    paintOtaMiss("この物件の配信先は未登録です");
    if (deployBtn) deployBtn.disabled = true;
    return;
  }
  if (deployBtn && !$("sf-ota-all-sites")?.checked) {
    deployBtn.disabled = false;
  }
  const channel = otaChannel();
  const req = buildOtaVersionRequestV1(slug, channel, Date.now());
  const res = await fetch(req.url, req.init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    paintOtaMiss("バージョンを取得できません");
    return;
  }
  if ($("sf-ota-running")) {
    $("sf-ota-running").textContent = formatFirmwareVersionLabel(
      data.runningVersion
    );
  }
  if ($("sf-ota-server")) {
    $("sf-ota-server").textContent = formatFirmwareVersionLabel(data.version);
  }
  if ($("sf-ota-heartbeat")) {
    $("sf-ota-heartbeat").textContent = formatOtaHeartbeatLabel(
      data.kitting?.reportedAt
    );
  }
  const status = $("sf-ota-status");
  if (status) status.textContent = otaCardStatusText(data);
  renderKittingFromPayload(data);
}

function kittingTone(rgb, shippable) {
  if (shippable || rgb === "SHIPPABLE") return "green";
  if (rgb === "CONFIGURED") return "blue";
  if (rgb === "FAULT" || rgb === "UNCONFIGURED") return "red";
  return "wait";
}

function renderKittingFromPayload(data) {
  const kit = data?.kitting || {};
  const shippable = !!kit.shippable;
  const rgb = kit.rgbStatus || "UNCONFIGURED";
  const tone = kittingTone(rgb, shippable);
  const emoji =
    tone === "green" ? "🟢" : tone === "blue" ? "🔵" : tone === "red" ? "🔴" : "⚪";
  const label = kit.label
    ? `${emoji} ${kit.label}`
    : `${emoji} 検査待ち`;
  const labelEl = $("sf-kitting-label");
  const subEl = $("sf-kitting-sub");
  const dot = $("sf-kitting-dot");
  const checksEl = $("sf-kitting-checks");
  if (labelEl) labelEl.textContent = label;
  if (subEl) {
    subEl.textContent = `shippable: ${shippable ? "true" : "false"}`;
  }
  if (dot) {
    dot.classList.remove("is-green", "is-blue", "is-red", "is-wait");
    dot.classList.add(`is-${tone}`);
  }
  const device = Array.isArray(kit.devices) ? kit.devices[0] : null;
  const checks = device?.selfTest || kit.checks;
  if (checksEl) {
    if (checks) {
      checksEl.textContent = [
        `config ${checks.config ? "OK" : "NG"}`,
        `LAN ${checks.lan ? "OK" : "NG"}`,
        `HB ${checks.heartbeat ? "OK" : "NG"}`,
        `OTA ${checks.ota ? "OK" : "NG"}`,
      ].join(" / ");
    } else if (kit.reportedAt) {
      checksEl.textContent = "最終報告 " + String(kit.reportedAt);
    } else {
      checksEl.textContent = "config / LAN / HB / OTA 未受信";
    }
  }
}

async function loadKittingPanel() {
  const slug = otaSiteSlug(readCurrentSiteId());
  if (!slug) return;
  const req = buildOtaVersionRequestV1(slug, otaChannel(), Date.now());
  const res = await fetch(req.url, req.init);
  const data = await res.json();
  renderKittingFromPayload(data);
}

async function deployOtaFirmware() {
  const allSites = !!$("sf-ota-all-sites")?.checked;
  const channel = otaChannel();
  const need = otaDeployNeedsConfirmV1({ allSites, channel });
  if (need.confirm) {
    const yes = await askOtaGuard(otaConfirmMessageV1(need.kind));
    if (!yes) return;
  }
  const liveId = readCurrentSiteId();
  if (liveId) setHomeSite(liveId, { silent: true });
  const plan = buildOtaDeployRequestV1({
    siteId: liveId,
    channel,
    allSites,
    confirmProduction: channel === "production",
    confirmAllSites: allSites,
  });
  if (!plan.ok || !plan.body.currentSiteId) {
    toast("選択中の物件へは配信できません");
    return;
  }
  if (
    !allSites &&
    plan.slug === "itabashi" &&
    !String(liveId).toUpperCase().includes("ITABASHI") &&
    !String(liveId).toUpperCase().includes("TOMS001") &&
    liveId !== "HOME001"
  ) {
    toast("板橋以外の選択を板橋へは送りません");
    return;
  }
  const data = await fetchJson(plan.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(plan.body),
  });
  toast(
    data.message ||
      "次回ハートビート時に実機が自動更新されます"
  );
  await loadOtaPanel();
}

function isToyoshimaHomeSite(siteId) {
  const id = String(siteId || "");
  return id.includes("TOYOSHIMA") || id.includes("TOSHIMA");
}

async function loadHeartbeatWatch() {
  const panel = $("sf-pro-heartbeat-watch");
  if (panel) {
    panel.hidden = !isToyoshimaHomeSite(currentHomeSiteId);
  }
  if (!isToyoshimaHomeSite(currentHomeSiteId)) return;
  const data = await fetchJson(
    `${HOME_API}/toyoshima/config?siteId=${encodeURIComponent(
      currentHomeSiteId
    )}`
  );
  const enabled = data.config?.heartbeatWatchEnabled !== false;
  const input = $("sf-pro-hb-watch");
  const label = $("sf-pro-hb-watch-label");
  const caption = $("sf-pro-hb-watch-caption");
  if (input) input.checked = enabled;
  const text = enabled ? "監視中（有効）" : "一時停止（無効）";
  if (label) label.textContent = text;
  if (caption) caption.textContent = text;
}

async function saveHeartbeatWatch(enabled) {
  const data = await fetchJson(`${HOME_API}/toyoshima/config`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      siteId: currentHomeSiteId,
      heartbeatWatchEnabled: !!enabled,
      actor: "operator-pro",
    }),
  });
  toast(data.message || "ハートビート監視設定を保存しました");
  await loadHeartbeatWatch();
}

async function runTestPulse(outputId, building) {
  const body = {
    siteId: currentHomeSiteId,
    outputId,
    durationMs: 1000,
    actor: "operator-pro",
  };
  if (building) body.building = building;
  const data = await fetchJson(`${HOME_API}/hardware/test-pulse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  toast(data.message || "テスト出力を送信しました");
}

async function runSoftReboot() {
  const data = await fetchJson(`${HOME_API}/hardware/soft-reboot`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      siteId: currentHomeSiteId,
      actor: "operator-pro",
    }),
  });
  toast(data.message || "ソフト再起動を要求しました");
}

const SHELLY_REBOOT_OK =
  "✅ Shellyへ5秒再起動を送信しました（5秒後に自動復帰します）";

/**
 * サーバURI末尾の空白とカンマと
 * スラッシュを保存前に外す。
 */
function sanitizeShellyServerUri(raw) {
  return String(raw || "")
    .trim()
    .replace(/[\s,\/]+$/g, "")
    .trim();
}

const STAFF_SHELLY_ROLES = new Set([
  "admin",
  "super_admin",
  "manager",
  "installer",
  "maintenance",
  "surveyor",
]);

const CUSTOMER_SHELLY_ROLES = new Set(["owner", "viewer", "customer"]);

/**
 * お客様画面か。パスと body の
 * クラスの両方で見る。
 */
function isCustomerShellySurface() {
  try {
    if (document.body?.classList?.contains("sf-customer")) return true;
    const path = location.pathname || "";
    return path === "/customer" || path.startsWith("/customer/");
  } catch {
    return false;
  }
}

/** JWT の中身だけ見て、署名はサーバに任せる */
function shellyTokenPayload(token) {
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

function shellyTokenIsStaff(token) {
  const payload = shellyTokenPayload(token);
  if (!payload) return false;
  if (payload.scope === "platform") return true;
  return STAFF_SHELLY_ROLES.has(String(payload.role || ""));
}

function shellyTokenIsCustomerRole(token) {
  const payload = shellyTokenPayload(token);
  if (!payload) return false;
  return CUSTOMER_SHELLY_ROLES.has(String(payload.role || ""));
}

/**
 * いまの社内ログインを先に使う。
 * 残った施主トークンでは送らない。
 */
function staffShellyToken() {
  let session = "";
  let admin = "";
  try {
    session = sessionStorage.getItem("tisly_token") || "";
    admin = localStorage.getItem("tisly_admin_token") || "";
  } catch {
    /* 保存領域が無いときは空のまま */
  }
  if (shellyTokenIsStaff(session)) return session;
  if (session && shellyTokenIsCustomerRole(session)) return session;
  if (shellyTokenIsStaff(admin)) return admin;
  return session || admin;
}

function staffShellyHeaders() {
  const headers = { "Content-Type": "application/json" };
  headers["X-Tisly-Surface"] = isCustomerShellySurface()
    ? "customer"
    : "staff";
  const token = staffShellyToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function runShellyColdReboot() {
  if (isCustomerShellySurface()) {
    throw new Error("お客様画面からは電源再起動を送れません");
  }
  const siteId = liveShellySiteId();
  currentShellySiteId = siteId;
  const data = await fetchJson(`${HOME_API}/hardware/shelly-cold-reboot`, {
    method: "POST",
    headers: staffShellyHeaders(),
    body: JSON.stringify({
      siteId,
      actor: "operator-pro",
    }),
  });
  if (data.ok === false) {
    throw new Error(data.message || data.error || "Shellyへの送信に失敗しました");
  }
  toast(data.message || SHELLY_REBOOT_OK);
}

function formatFailsafeLastAt(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

let shellyLinkReady = false;

async function loadInfraCarePanel() {
  if (document.body.classList.contains("sf-customer")) return;
  const backupEl = $("sf-infra-backup");
  const sslEl = $("sf-infra-ssl");
  if (!backupEl && !sslEl) return;
  const res = await fetch("/api/health", { cache: "no-store" });
  const data = await res.json();
  const care = data.infraCare || {};
  if (backupEl) {
    backupEl.textContent = care.lastBackupAt
      ? `最新バックアップ: ${care.lastBackupAt}`
      : "最新バックアップ: まだありません";
  }
  if (sslEl) {
    const days = care.sslDaysRemaining;
    sslEl.textContent =
      days == null
        ? "SSL証明書残り日数: 未確認"
        : `SSL証明書残り日数: ${days}日`;
  }
}

function shellyLinkFormState() {
  const on = !!$("sf-shelly-link-enabled")?.checked;
  const device = ($("sf-shelly-link-device")?.value || "").trim();
  const server = sanitizeShellyServerUri($("sf-shelly-link-server")?.value || "");
  const authTyped = ($("sf-shelly-link-auth")?.value || "").trim();
  const mask = $("sf-shelly-link-auth-mask")?.textContent || "";
  const authSaved = mask.includes("****");
  const ready = on && !!device && !!server && (authSaved || !!authTyped);
  return { on, ready };
}

function paintShellyLinkGuide() {
  const state = shellyLinkFormState();
  shellyLinkReady = state.ready;
  const guide = $("sf-shelly-link-guide");
  const button = $("sf-shelly-link-reboot");
  if (guide) {
    if (!state.on) {
      guide.textContent =
        "Shelly連携がOFFです。ONと必須項目を保存すると送信できます。";
    } else if (!state.ready) {
      guide.textContent =
        "デバイスID、サーバURI、認証キーを保存してください。";
    } else {
      guide.textContent =
        "連携中。保存済みの設定で、PoE電源を5秒切ります。";
    }
  }
  if (button) button.disabled = !state.ready;
}

function blankShellyLinkForm() {
  const enabled = $("sf-shelly-link-enabled");
  const enabledLabel = $("sf-shelly-link-enabled-label");
  if (enabled) enabled.checked = false;
  if (enabledLabel) enabledLabel.textContent = "OFF";
  const device = $("sf-shelly-link-device");
  if (device) device.value = "";
  const server = $("sf-shelly-link-server");
  if (server) server.value = "";
  const channel = $("sf-shelly-link-channel");
  if (channel) channel.value = "";
  const auth = $("sf-shelly-link-auth");
  if (auth) auth.value = "";
  const mask = $("sf-shelly-link-auth-mask");
  if (mask) mask.textContent = "";
  paintShellyLinkGuide();
}

async function loadShellyLinkPanel() {
  if (document.body.classList.contains("sf-customer")) return;
  if (!$("sf-shelly-link")) return;
  const siteId = liveShellySiteId();
  currentShellySiteId = siteId;
  currentSecuritySiteId = liveSecuritySiteId();
  const seq = ++shellyPaintSeq;
  blankShellyLinkForm();
  if (!siteId) return;
  const data = await fetchJson(
    `${HOME_API}/hardware/shelly-failsafe?siteId=${encodeURIComponent(
      siteId
    )}`
  );
  if (seq !== shellyPaintSeq || siteId !== liveShellySiteId()) return;
  const f = data.failsafe || {};
  const enabled = $("sf-shelly-link-enabled");
  const enabledLabel = $("sf-shelly-link-enabled-label");
  const on = !!(f.shellyEnabled || f.autoRebootEnabled);
  if (enabled) enabled.checked = on;
  if (enabledLabel) enabledLabel.textContent = on ? "ON" : "OFF";
  const device = $("sf-shelly-link-device");
  if (device) device.value = f.shellyDeviceId || f.shellyCloudId || "";
  const server = $("sf-shelly-link-server");
  if (server) server.value = f.shellyServerUri || "";
  const channel = $("sf-shelly-link-channel");
  if (channel) {
    const saved = f.shellyDeviceId || f.shellyCloudId || f.shellyServerUri;
    channel.value = saved ? String(f.shellyChannel ?? 0) : "";
  }
  const auth = $("sf-shelly-link-auth");
  if (auth) auth.value = "";
  const mask = $("sf-shelly-link-auth-mask");
  if (mask) {
    mask.textContent = f.shellyAuthKeyDisplay
      ? `登録済み: ${f.shellyAuthKeyDisplay}`
      : "認証キー未設定";
  }
  paintShellyLinkGuide();
}

async function saveShellyLinkPanel() {
  const siteId = liveShellySiteId();
  currentShellySiteId = siteId;
  if (!siteId) {
    toast("物件を選んでから保存してください");
    return;
  }
  const serverInput = $("sf-shelly-link-server");
  const serverUri = sanitizeShellyServerUri(serverInput?.value || "");
  if (serverInput) serverInput.value = serverUri;
  const body = {
    siteId,
    shellyEnabled: !!$("sf-shelly-link-enabled")?.checked,
    shellyDeviceId: $("sf-shelly-link-device")?.value || "",
    shellyServerUri: serverUri,
    shellyChannel: Number($("sf-shelly-link-channel")?.value) || 0,
    actor: "operator-pro",
  };
  const auth = ($("sf-shelly-link-auth")?.value || "").trim();
  if (auth) body.shellyAuthKey = auth;
  const data = await fetchJson(`${HOME_API}/hardware/shelly-failsafe`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  toast(data.message || "Shelly連携を保存しました");
  await loadShellyLinkPanel();
}

async function runShellyLinkReboot() {
  paintShellyLinkGuide();
  const state = shellyLinkFormState();
  if (!state.on) {
    toast("Shelly連携がOFFのため送信しません");
    return;
  }
  if (!state.ready) {
    toast("デバイスID、サーバURI、認証キーを保存してください。");
    return;
  }
  const label = selectedSiteLabel(currentSecuritySiteId);
  const ok = window.confirm(
    `${label}のPoE電源を、Shellyで5秒切ります。よろしいですか？`
  );
  if (!ok) return;
  await runShellyColdReboot();
  await loadShellyLinkPanel();
}

async function loadShellyFailsafe() {
  const data = await fetchJson(
    `${HOME_API}/hardware/shelly-failsafe?siteId=${encodeURIComponent(
      currentShellySiteId || currentHomeSiteId
    )}`
  );
  const f = data.failsafe || {};
  const auto = $("sf-pro-shelly-auto");
  const autoLabel = $("sf-pro-shelly-auto-label");
  if (auto) auto.checked = !!f.autoRebootEnabled;
  if (autoLabel) autoLabel.textContent = f.autoRebootEnabled ? "ON" : "OFF";
  const host = $("sf-pro-shelly-host");
  if (host) host.value = f.shellyHost || "";
  const cloud = $("sf-pro-shelly-cloud");
  if (cloud) cloud.value = f.shellyCloudId || "";
  const auth = $("sf-pro-shelly-auth");
  if (auth) auth.value = "";
  const mask = $("sf-pro-shelly-auth-mask");
  if (mask) {
    mask.textContent = f.shellyAuthKeyMasked
      ? `登録済み: ${f.shellyAuthKeyMasked}`
      : "認証キー未設定";
  }
  const cool = $("sf-pro-shelly-cooldown");
  if (cool) cool.value = String(f.cooldownMinutes ?? 20);
  const last = $("sf-pro-shelly-last");
  if (last) {
    last.textContent = `最終自動再投入: ${formatFailsafeLastAt(
      f.lastAutoRebootAt
    )}`;
  }
  const script = $("sf-pro-shelly-script");
  if (script) {
    const rp =
      currentHomeSiteId.includes("TOYOSHIMA") ||
      currentHomeSiteId.includes("TOSHIMA")
        ? "http://192.168.1.50/"
        : "http://192.168.1.50/";
    script.href = `${HOME_API}/hardware/shelly-watchdog-script?siteId=${encodeURIComponent(
      currentHomeSiteId
    )}&rpTargetUrl=${encodeURIComponent(rp)}`;
  }
}

async function saveShellyFailsafe() {
  const body = {
    siteId: currentShellySiteId || currentHomeSiteId,
    autoRebootEnabled: !!$("sf-pro-shelly-auto")?.checked,
    shellyHost: $("sf-pro-shelly-host")?.value || "",
    shellyCloudId: $("sf-pro-shelly-cloud")?.value || "",
    cooldownMinutes: Number($("sf-pro-shelly-cooldown")?.value) || 20,
    actor: "operator-pro",
  };
  const auth = ($("sf-pro-shelly-auth")?.value || "").trim();
  if (auth) body.shellyAuthKey = auth;
  const data = await fetchJson(`${HOME_API}/hardware/shelly-failsafe`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  toast(data.message || "電源フェイルセーフ設定を保存しました");
  await loadShellyFailsafe();
}

async function uploadFieldPhoto(file, category, title) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const imageBase64 = btoa(binary);
  await fetchJson(`${HOME_API}/field-photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      siteId: currentHomeSiteId,
      category,
      title,
      fileName: file.name,
      imageBase64,
      actor: "operator-pro",
    }),
  });
  toast("現場写真を登録しました");
  await loadFieldPhotos();
}

async function syncFieldPhotosQnap() {
  const data = await fetchJson(`${HOME_API}/field-photos/qnap-sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siteId: currentHomeSiteId }),
  });
  toast(data.message || "QNAP 同期を開始しました");
  await loadFieldPhotos();
}

function openPhotoPreview(url) {
  const dlg = $("sf-pro-photo-lightbox");
  const img = $("sf-pro-photo-lightbox-img");
  if (!dlg || !img) return;
  img.src = url;
  dlg.showModal?.();
}

function bindProToolsUi() {
  if (window.__TISLY_SF_PRO_BOUND) return;
  window.__TISLY_SF_PRO_BOUND = true;

  $("sf-pro-di-list")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-pro-di]");
    if (!btn) return;
    btn.disabled = true;
    try {
      await runDiTrigger(
        btn.getAttribute("data-pro-di"),
        btn.getAttribute("data-pro-building") || undefined
      );
    } catch (err) {
      toast(err.message || "DI擬似発報に失敗");
    } finally {
      btn.disabled = false;
    }
  });

  $("sf-pro-test-grid")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-pro-output]");
    if (!btn) return;
    btn.disabled = true;
    try {
      await runTestPulse(
        btn.getAttribute("data-pro-output"),
        btn.getAttribute("data-pro-building") || undefined
      );
    } catch (err) {
      toast(err.message || "テスト出力に失敗");
    } finally {
      btn.disabled = false;
    }
  });

  $("sf-pro-soft-reboot")?.addEventListener("click", async () => {
    try {
      await runSoftReboot();
    } catch (err) {
      toast(err.message || "再起動に失敗");
    }
  });

  $("sf-pro-shelly-cold")?.addEventListener("click", async () => {
    try {
      await runShellyColdReboot();
    } catch (err) {
      toast(err.message || "Shelly電源制御に失敗");
    }
  });

  $("sf-pro-shelly-manual")?.addEventListener("click", async () => {
    try {
      await runShellyColdReboot();
    } catch (err) {
      toast(err.message || "Shelly電源制御に失敗");
    }
  });

  $("sf-pro-shelly-auto")?.addEventListener("change", () => {
    const on = !!$("sf-pro-shelly-auto")?.checked;
    const lab = $("sf-pro-shelly-auto-label");
    if (lab) lab.textContent = on ? "ON" : "OFF";
  });

  $("sf-pro-hb-watch")?.addEventListener("change", async () => {
    const on = !!$("sf-pro-hb-watch")?.checked;
    const lab = $("sf-pro-hb-watch-label");
    const caption = $("sf-pro-hb-watch-caption");
    const text = on ? "監視中（有効）" : "一時停止（無効）";
    if (lab) lab.textContent = text;
    if (caption) caption.textContent = text;
    try {
      await saveHeartbeatWatch(on);
    } catch (err) {
      toast(err.message || "監視設定の保存に失敗");
      await loadHeartbeatWatch().catch(() => {});
    }
  });

  $("sf-shelly-link-enabled")?.addEventListener("change", () => {
    const on = !!$("sf-shelly-link-enabled")?.checked;
    const lab = $("sf-shelly-link-enabled-label");
    if (lab) lab.textContent = on ? "ON" : "OFF";
    paintShellyLinkGuide();
  });

  $("sf-shelly-link-save")?.addEventListener("click", async () => {
    try {
      await saveShellyLinkPanel();
    } catch (err) {
      toast(err.message || "Shelly連携の保存に失敗");
    }
  });

  $("sf-shelly-link-reboot")?.addEventListener("click", async () => {
    try {
      await runShellyLinkReboot();
    } catch (err) {
      toast(err.message || "Shelly電源制御に失敗");
    }
  });

  $("sf-pro-shelly-save")?.addEventListener("click", async () => {
    try {
      await saveShellyFailsafe();
    } catch (err) {
      toast(err.message || "設定保存に失敗");
    }
  });

  $("sf-pro-photo-upload")?.addEventListener("click", () => {
    $("sf-pro-photo-file")?.click();
  });

  $("sf-pro-photo-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const category = $("sf-pro-photo-category")?.value || "wiring";
    const title = $("sf-pro-photo-title")?.value?.trim() || file.name;
    try {
      await uploadFieldPhoto(file, category, title);
      e.target.value = "";
      if ($("sf-pro-photo-title")) $("sf-pro-photo-title").value = "";
    } catch (err) {
      toast(err.message || "写真アップロードに失敗");
    }
  });

  $("sf-pro-photo-grid")?.addEventListener("click", async (e) => {
    const preview = e.target.closest("[data-pro-photo-preview]");
    if (preview) {
      openPhotoPreview(preview.getAttribute("data-pro-photo-preview"));
      return;
    }
    const del = e.target.closest("[data-pro-photo-del]");
    if (!del) return;
    const photoId = del.getAttribute("data-pro-photo-del");
    try {
      await fetchJson(
        `${HOME_API}/field-photos/${encodeURIComponent(photoId)}?siteId=${encodeURIComponent(
          currentHomeSiteId
        )}`,
        { method: "DELETE" }
      );
      toast("写真を削除しました");
      await loadFieldPhotos();
    } catch (err) {
      toast(err.message || "削除に失敗");
    }
  });

  $("sf-pro-qnap-sync")?.addEventListener("click", async () => {
    try {
      await syncFieldPhotosQnap();
    } catch (err) {
      toast(err.message || "QNAP 同期に失敗");
    }
  });

  $("sf-ota-deploy")?.addEventListener("click", async () => {
    const btn = $("sf-ota-deploy");
    if (btn) btn.disabled = true;
    try {
      await deployOtaFirmware();
    } catch (err) {
      toast(err.message || "OTA配信に失敗");
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  $("sf-ota-refresh")?.addEventListener("click", async () => {
    try {
      await loadOtaPanel();
      toast("バージョンを再読込しました");
    } catch (err) {
      toast(err.message || "OTA状態の取得に失敗");
    }
  });

  $("sf-ota-all-sites")?.addEventListener("change", async () => {
    const box = $("sf-ota-all-sites");
    if (box?.checked) {
      const yes = await askOtaGuard(
        "全現場一括配信をONにします。本番のまま配信すると、全顧客の実機が対象です。"
      );
      if (!yes && box) box.checked = false;
    }
    paintOtaGuardLabels();
  });

  $("sf-ota-staging")?.addEventListener("change", async () => {
    const box = $("sf-ota-staging");
    if (box && !box.checked) {
      const yes = await askOtaGuard(
        "配信先を本番の現場実機へ切り替えます。未検証のコードは、確認するまで送りません。"
      );
      if (!yes) box.checked = true;
    }
    paintOtaGuardLabels();
    loadOtaPanel().catch(() => {});
  });

  paintOtaGuardLabels();

  $("sf-site-select")?.addEventListener("change", (ev) => {
    setHomeSite(ev.target?.value || readCurrentSiteId());
  });

  onPropertyScopeChange((detail) => {
    const siteId = String(
      detail?.selectedSiteId ||
        $("sf-site-select")?.value ||
        currentSecuritySiteId ||
        ""
    ).trim();
    if (!siteId) return;
    setHomeSite(siteId);
  });

  const initialSite =
    getSelectedSiteId() ||
    $("sf-site-select")?.value ||
    window.__TISLY_SF_SITE_ID ||
    "SEC-JP-ITABASHI-LIVE";
  setHomeSite(initialSite);
}

bindProToolsUi();

export { setHomeSite as refreshSecurityProToolsSiteV1 };
