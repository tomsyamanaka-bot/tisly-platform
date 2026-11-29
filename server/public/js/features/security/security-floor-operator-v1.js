/**
 * 社内向け Security Floor
 * 警報 · ライト操作 · ログ
 * 全物件を selectedPropertyId で同期切替
 */

import { showViewportToast } from "./toast-viewport-v1.js";
import { paintStaffOnlinePill } from "./staff-online-pill-v1.js";
import {
  formatAlarmTime,
  renderOperatorGuardModes,
  renderIsoStack,
  renderSocLayerButtons,
  socFloorLabel,
  visibleFloors,
} from "./security-floor-map-v1.js";
import {
  applySecurityOrbit,
  bindSecurityOrbit,
  setSecurityDrumFloor,
} from "./security-floor-orbit-v1.js";
import {
  FALLBACK_DEFAULT_SITE_ID,
  ITABASHI_PROPERTY_ID,
  applyLocalAck,
  applyLocalGuardMode,
  applyLocalLights,
  applyLocalPrimaryAlert,
  getFallbackOperatorBundle,
  listFallbackSites,
  markSecurityUiReady,
  resolveOperatorSiteIdV1,
} from "./security-floor-fallback-v1.js";
import { refreshSecurityRemoteConfigV1 } from "./security-floor-remote-config-v1.js";
import { refreshSecurityProToolsSiteV1 } from "./security-floor-pro-tools-v1.js?v=2615";
import {
  hideToyoshimaDashboard,
  isToyoshimaSecuritySite,
  loadToyoshimaDashboard,
  setToyoshimaCustomerPane,
  startToyoshimaPolling,
  stopToyoshimaPolling,
} from "./toyoshima-security-dashboard-v1.js";
import { fetchToyoshimaStatus } from "./use-toyoshima-status-v1.js";
import {
  applyItabashiHardwareStatus,
  fetchItabashiStatus,
  isItabashiSecuritySite,
  postItabashiSimHeartbeat,
  setItabashiHeartbeatWatch,
  useItabashiStatus,
} from "./use-itabashi-status-v1.js";
import {
  getSelectedPropertyId,
  restoreOperatorPropertyScope,
  setPropertyScope,
} from "../../shared/property-scope-v1.js";
import {
  bindSecurityHistoryModalV1,
  setSecurityHistorySiteIdV1,
} from "./security-history-modal-v1.js";
import {
  bindTenantSettingSummaryRefresh,
  paintTenantSettingSummary,
} from "./tenant-setting-summary-v1.js";
import { syncMatrixLidarCard } from "./matrix-lidar-card-v1.js";
import { syncMmwaveGpio44Card } from "./mmwave-gpio44-card-v1.js";
import {
  isKeepRisingSecuritySite,
  mountKeepRisingSettings,
} from "./keeprising-customer-settings-v1.js?v=2607";

const state = {
  siteId: FALLBACK_DEFAULT_SITE_ID,
  selectedPropertyId: "",
  siteOptions: [],
  floorId: "1f",
  site: null,
  dash: null,
  showSensors: true,
  showZones: true,
  showLabels: true,
  logKind: "",
  logFloor: "",
  logQ: "",
  logDate: "",
  pane: "alert",
  pollTimer: null,
  alarmSig: "",
  layoutSiteId: null,
};

function $(id) {
  return document.getElementById(id);
}

function setText(id, text) {
  const el = $(id);
  if (el) el.textContent = text;
}

function setHtml(id, html) {
  const el = $(id);
  if (el) el.innerHTML = html;
}

/**
 * 3Dマウントがある時だけエンジンを読む
 * three.js の静的読込で画面全体を止めない
 */
async function updateSecurityIso3d(site, floorId, opts = {}) {
  if (!document.getElementById("sf-iso3d-mount")) return;
  const mod = await import("./security-floor-iso3d-v1.js");
  return mod.updateSecurityIso3d(site, floorId, opts);
}

async function fetchJson(url, opts) {
  const res = await fetch(url, {
    cache: "no-store",
    ...opts,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("応答を解析できません");
  }
  if (!data?.ok) {
    throw new Error(data?.error || "読込失敗");
  }
  return data;
}

function tickClock() {
  const el = $("sf-clock");
  if (!el) return;
  el.textContent = new Date().toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** 内部 ID を除いた現場日本語ラベル */
function siteOptionLabel(s) {
  return String(s.displayName || s.siteId || s.id || "")
    .replace(/\s*\(HOME-JP-[^)]+\)/gi, "")
    .replace(/\s*\(SEC-JP-[^)]+\)/gi, "")
    .replace(/\s*\(Toyoshima Residence\)/gi, "")
    .trim();
}

function normalizeSiteOption(row) {
  const siteId = row?.siteId || row?.id || "";
  return {
    siteId,
    displayName: siteOptionLabel(row),
    propertyId: row?.propertyId || row?.homeSiteId || siteId,
    useToyoshimaDashboard:
      Boolean(row?.useToyoshimaDashboard) ||
      isToyoshimaSecuritySite(siteId),
    countryCode: row?.countryCode || "JP",
  };
}

function sortSitesForSelect(sites) {
  const list = [...(sites || [])];
  list.sort((a, b) => {
    const aid = a.siteId || a.id;
    const bid = b.siteId || b.id;
    if (aid === "SEC-JP-ITABASHI-LIVE") return -1;
    if (bid === "SEC-JP-ITABASHI-LIVE") return 1;
    if (aid === "SEC-JP-TOYOSHIMA-001") return -1;
    if (bid === "SEC-JP-TOYOSHIMA-001") return 1;
    return siteOptionLabel(a).localeCompare(siteOptionLabel(b), "ja");
  });
  return list;
}

function currentSiteOption() {
  return state.siteOptions.find((s) => s.siteId === state.siteId) || null;
}

function publishOperatorScope() {
  const row = currentSiteOption();
  const displayName =
    row?.displayName || siteOptionLabel({ displayName: state.siteId });
  const propertyId =
    row?.propertyId || state.selectedPropertyId || state.siteId;
  state.selectedPropertyId = propertyId;
  setPropertyScope({
    siteId: state.siteId,
    propertyId,
    displayName,
    locked: false,
    source: "operator",
    persist: true,
  });
}

const STAFF_DEMO_SITE_IDS = new Set([
  "SEC-JP-MORIYA-001",
  "SEC-JP-TSUKUBA-001",
  "SEC-AU-SYDNEY-001",
]);

function isStaffSwitchSite(site) {
  const id = String(site?.siteId || "");
  if (!id || STAFF_DEMO_SITE_IDS.has(id)) return false;
  if (String(site?.countryCode || "").toUpperCase() === "AU") return false;
  if (id.includes("-AU-")) return false;
  return true;
}

function fillSiteSelect(sites) {
  const sel = $("sf-site-select");
  if (!sel) return;
  const incoming = (sites?.length ? sites : listFallbackSites()).map(
    normalizeSiteOption
  );
  const merged = [...incoming];
  for (const row of listFallbackSites()) {
    const normalized = normalizeSiteOption(row);
    if (!merged.some((s) => s.siteId === normalized.siteId)) {
      merged.push(normalized);
    }
  }
  let list = sortSitesForSelect(merged).filter(
    (s) => s.siteId && isStaffSwitchSite(s)
  );
  if (!list.length) {
    list.push(
      normalizeSiteOption({
        id: "SEC-JP-ITABASHI-LIVE",
        siteId: "SEC-JP-ITABASHI-LIVE",
        displayName: "板橋自宅",
        propertyId: "HOME-JP-ITABASHI-LIVE",
        countryCode: "JP",
      })
    );
  }
  state.siteOptions = list;
  sel.innerHTML = list
    .map((s) => `<option value="${s.siteId}">${siteOptionLabel(s)}</option>`)
    .join("");
  const ids = list.map((s) => s.siteId);
  restoreOperatorPropertyScope(ids, FALLBACK_DEFAULT_SITE_ID);
  /* HOME ID や空値は板橋 Security ID へ寄せる */
  state.siteId = resolveOperatorSiteIdV1(
    window.__TISLY_SF_SITE_ID || state.siteId,
    ids
  );
  const row = list.find((s) => s.siteId === state.siteId) || list[0];
  if (row) state.siteId = row.siteId;
  state.selectedPropertyId =
    row?.propertyId ||
    (state.siteId === FALLBACK_DEFAULT_SITE_ID
      ? ITABASHI_PROPERTY_ID
      : getSelectedPropertyId() || state.siteId);
  sel.value = state.siteId;
  if (!sel.value || sel.selectedIndex < 0) {
    const itabashi = list.find((s) => s.siteId === FALLBACK_DEFAULT_SITE_ID);
    const fallback = itabashi || list[0];
    if (fallback) {
      state.siteId = fallback.siteId;
      sel.value = fallback.siteId;
    }
  }
  sel.disabled = list.length <= 1;
  sel.hidden = false;
  sel.removeAttribute("aria-hidden");
  publishOperatorScope();
  window.TislySiteSignalBoardV1?.syncSelect?.();
}

function syncHeaderTitle(site) {
  const row = currentSiteOption();
  const title = row?.displayName || siteOptionLabel(site) || "TiSLY Security";
  setText("sf-title", "TiSLY Security");
  if (document.title) document.title = `TiSLY · ${title}`;
  const remoteLabel = isToyoshimaSecuritySite(state.siteId)
    ? "実機: 豊島邸（主装置・子機）"
    : state.siteId === "SEC-JP-ITABASHI-LIVE"
      ? "実機: 板橋自宅"
      : `実機: ${title}`;
  setText("sf-remote-target", remoteLabel);
}

function applyOptionalModuleVisibility(isToyoshima) {
  const hide = !!isToyoshima;
  const intercom = $("sf-intercom-link");
  if (intercom) {
    intercom.hidden = hide;
    intercom.setAttribute("aria-hidden", hide ? "true" : "false");
  }
  const shelly = $("sf-pro-shelly-failsafe");
  if (shelly) {
    shelly.hidden = hide;
    shelly.setAttribute("aria-hidden", hide ? "true" : "false");
  }
  ["sf-pro-shelly-cold", "sf-pro-shelly-manual", "sf-pro-shelly-script"].forEach(
    (id) => {
      const el = $(id);
      if (!el) return;
      el.hidden = hide;
      el.setAttribute("aria-hidden", hide ? "true" : "false");
    }
  );
}

function applySiteLayout(force = false) {
  const isToyoshima = isToyoshimaSecuritySite(state.siteId);
  document.body.classList.toggle("is-toyoshima", isToyoshima);
  document.body.classList.toggle(
    "is-keeprising",
    isKeepRisingSecuritySite(state.siteId)
  );
  window.__TISLY_SF_SITE_ID = state.siteId;
  setSecurityHistorySiteIdV1(state.siteId);
  applyOptionalModuleVisibility(isToyoshima);
  // 豊島邸では旧 KPI（別系統心拍）を完全除外
  const kpi = $("sf-kpi");
  if (kpi) {
    if (isToyoshima) {
      kpi.innerHTML = "";
      kpi.hidden = true;
      kpi.setAttribute("aria-hidden", "true");
    } else {
      kpi.hidden = false;
      kpi.removeAttribute("aria-hidden");
    }
  }
  const manualLight = $("sf-manual-light");
  const itabashi = isItabashiSecuritySite(state.siteId);
  if (manualLight) {
    manualLight.hidden = !itabashi;
    manualLight.setAttribute("aria-hidden", itabashi ? "false" : "true");
  }
  syncMatrixLidarCard(itabashi);
  syncMmwaveGpio44Card(itabashi);
  mountKeepRisingSettings(state.siteId);
  if (itabashi) {
    setText("sf-manual-light-note", "RP2350 実機へ即時命令（板橋自宅）");
  }
  if (!force && state.layoutSiteId === state.siteId) return;
  state.layoutSiteId = state.siteId;
  if (isToyoshima) {
    stopItabashiCommPolling();
    loadToyoshimaDashboard().catch(() => {});
    startToyoshimaPolling();
    setToyoshimaCustomerPane(state.pane || "map");
  } else if (isItabashiSecuritySite(state.siteId)) {
    stopToyoshimaPolling();
    hideToyoshimaDashboard();
    startItabashiCommPolling();
  } else {
    stopToyoshimaPolling();
    stopItabashiCommPolling();
    hideToyoshimaDashboard();
  }
  refreshSecurityProToolsSiteV1(state.siteId);
}

function openAlarms(soc) {
  return (soc?.alarmLogs || []).filter((l) => l.status !== "done");
}

function alarmSignature(site) {
  const open = openAlarms(site?.soc);
  return [
    site?.hasAlert ? "1" : "0",
    String(open.length),
    open.map((a) => `${a.id}:${a.at}:${a.status}:${a.kindLabel}`).join("|"),
  ].join("::");
}

function applyStatusHero(site) {
  const alerting = !!site?.hasAlert || openAlarms(site?.soc).length > 0;
  $("sf-status-hero")?.classList.toggle("is-alert", alerting);
  setText("sf-status-emoji", alerting ? "🚨" : "🟢");
  setText("sf-status-label", alerting ? "発報中" : "正常です");
}

function formatHeartbeatAt(iso) {
  if (!iso) return "未受信";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "未受信";
  return new Date(t).toLocaleString("ja-JP", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function latencyLabelFromMs(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return "計測中…";
  const n = Math.max(0, Math.round(Number(ms)));
  const quality = n < 80 ? "良好" : n < 200 ? "普通" : "遅延";
  return `${n} ms（${quality}）`;
}

function renderItabashiCommCard(status) {
  const online = !!status?.isHardwareOnline;
  const watchOn = status?.heartbeatWatchEnabled !== false;
  const hasTemp =
    typeof status?.boardTempC === "number" &&
    Number.isFinite(status.boardTempC);
  const tempLevel = status?.boardTempLevel || "normal";
  const tempEmoji = hasTemp
    ? tempLevel === "warning"
      ? "🔴"
      : tempLevel === "caution"
        ? "🟡"
        : "🟢"
    : "";
  const tempLabel = status?.boardTempLabel || "―（取得中）";
  return `<section class="ts-card ts-health-card" id="ib-health-card" data-ssot="itabashi-commHealth">
    <div class="ts-assure-head-row">
      <h3 class="ts-card-head">🛰️ 通信ステータス</h3>
      <button type="button" class="ts-refresh-btn" data-ib-action="refresh" aria-label="最新状態に更新">
        <span class="ts-refresh-ico" aria-hidden="true">🔄</span>
        <span class="ts-refresh-label">最新状態に更新</span>
      </button>
    </div>
    <div class="ts-health-grid">
      <div class="ts-health-cell">
        <span class="ts-health-key">稼働ステータス</span>
        <span class="ts-health-val ${online ? "" : "is-offline"}" id="ib-online-val">${
          online ? "🟢 正常稼働中（オンライン）" : "🔴 通信途絶"
        }</span>
      </div>
      <div class="ts-health-cell">
        <span class="ts-health-key">最新ハートビート</span>
        <span class="ts-health-val" id="ib-heartbeat-val">${
          status?.lastHeartbeatLabelJst || "未受信"
        }</span>
      </div>
      <div class="ts-health-cell">
        <span class="ts-health-key">ネットワーク遅延</span>
        <span class="ts-health-val" id="ib-latency-val">${latencyLabelFromMs(
          status?.latencyMs
        )}</span>
      </div>
      <div class="ts-health-cell">
        <span class="ts-health-key">盤内温度（主装置・チップ実測）</span>
        <span class="ts-health-val ts-board-temp is-${tempLevel}" id="ib-board-temp-val">${tempEmoji} ${tempLabel}</span>
      </div>
    </div>
    <label class="ts-switch-row ts-hb-watch-row" for="ib-hb-watch">
      <span class="ts-label">ハートビート死活監視</span>
      <span class="ts-switch">
        <input type="checkbox" id="ib-hb-watch" ${watchOn ? "checked" : ""} />
        <span class="ts-switch-ui" aria-hidden="true"></span>
        <span class="ts-switch-text" id="ib-hb-watch-label">${
          watchOn ? "監視中（有効）" : "一時停止（無効）"
        }</span>
      </span>
    </label>
    <div class="ts-btn-row ts-hb-sim-row">
      <button type="button" class="ts-btn" data-ib-action="sim_heartbeat">
        💗 疑似ハートビート送信
      </button>
    </div>
  </section>`;
}

function bindItabashiCommCard() {
  if (window.__TISLY_IB_COMM_BOUND) return;
  window.__TISLY_IB_COMM_BOUND = true;
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest?.("[data-ib-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-ib-action");
    if (action === "sim_heartbeat") {
      btn.disabled = true;
      try {
        await postItabashiSimHeartbeat();
        const status = await fetchItabashiStatus({ force: true });
        paintItabashiKpi(status);
        flashStatusToast("最新の接続状態を取得しました");
      } catch (err) {
        console.warn("[itabashi-comm] sim", err);
        flashStatusToast("疑似ハートビートに失敗しました");
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (action === "refresh") {
      refreshOperatorStatus(btn).catch(() => {});
    }
  });
  document.addEventListener("change", async (e) => {
    const input = e.target;
    if (!input || input.id !== "ib-hb-watch") return;
    try {
      await setItabashiHeartbeatWatch(!!input.checked);
      const status = await fetchItabashiStatus({ force: true });
      paintItabashiKpi(status);
    } catch (err) {
      console.warn("[itabashi-comm] watch", err);
    }
  });
}

let itabashiStatusHook = null;

function startItabashiCommPolling() {
  bindItabashiCommCard();
  if (itabashiStatusHook) {
    itabashiStatusHook.refresh(true).catch(() => {});
    return;
  }
  itabashiStatusHook = useItabashiStatus((status) => {
    paintItabashiKpi(status);
  });
  itabashiStatusHook.start(1500);
}

function stopItabashiCommPolling() {
  itabashiStatusHook?.stop?.();
  itabashiStatusHook = null;
}

function paintItabashiKpi(status) {
  const kpi = $("sf-kpi");
  if (!kpi) return;
  kpi.hidden = false;
  kpi.classList.add("is-comm-unified");
  kpi.removeAttribute("aria-hidden");
  /* 初回だけカード HTML を組み立てる
   * 以降は値だけ塗ってトグルを残す */
  if (!kpi.querySelector("#ib-health-card")) {
    kpi.innerHTML = renderItabashiCommCard(status);
  }
  applyItabashiHardwareStatus(status || {});
  const watch = $("ib-hb-watch");
  if (watch) {
    watch.checked = status?.heartbeatWatchEnabled !== false;
  }
  const watchLabel = $("ib-hb-watch-label");
  if (watchLabel) {
    watchLabel.textContent =
      status?.heartbeatWatchEnabled !== false
        ? "監視中（有効）"
        : "一時停止（無効）";
  }
}

function renderKpi(site, _dash) {
  // 豊島邸は ts-health-card（commHealth SSOT）のみ表示
  if (isToyoshimaSecuritySite(state.siteId)) {
    const kpi = $("sf-kpi");
    if (kpi) {
      kpi.innerHTML = "";
      kpi.hidden = true;
      kpi.classList.remove("is-comm-unified");
      kpi.setAttribute("aria-hidden", "true");
    }
    return;
  }
  if (isItabashiSecuritySite(state.siteId)) {
    startItabashiCommPolling();
    return;
  }
  const soc = site.soc || {};
  const kpiEl = $("sf-kpi");
  if (kpiEl) kpiEl.classList.remove("is-comm-unified");
  const online = !!soc.deviceOnline;
  const ms =
    typeof soc.networkMs === "number" && Number.isFinite(soc.networkMs)
      ? Math.max(0, Math.round(soc.networkMs))
      : null;
  const html = [
    [
      "ネットワーク遅延",
      ms != null ? `${ms} ms` : "—",
      "API 往復の実測",
      online ? "ok" : "alert",
    ],
    [
      "稼働ステータス",
      online ? "オンライン" : "オフライン",
      online ? "実機接続中" : "ハートビート待機",
      online ? "ok" : "alert",
    ],
    [
      "最新ハートビート",
      formatHeartbeatAt(soc.lastHeartbeatAt),
      "実機",
      online ? "ok" : "info",
    ],
  ]
    .map(
      (row) => `<article class="sf-kpi ${row[3]}">
        <p>${row[0]}</p><strong>${row[1]}</strong><span>${row[2]}</span>
      </article>`
    )
    .join("");
  const kpi = $("sf-kpi");
  if (kpi) {
    kpi.hidden = false;
    kpi.removeAttribute("aria-hidden");
  }
  setHtml("sf-kpi", html);
  const seenHb = !!soc.lastHeartbeatAt;
  paintStaffOnlinePill($("sf-online"), {
    online,
    confirmed: online || seenHb,
  });
}

function renderAlarms(site) {
  const soc = site.soc || {};
  const open = openAlarms(soc);
  $("sf-alarm-panel")?.classList.toggle("is-live", open.length > 0);
  setText("sf-alarm-count", `${open.length}件発生中`);
  setText("sf-bell-count", String(open.length));
  setHtml(
    "sf-alarm-list",
    open
      .slice(0, 8)
      .map(
        (a) => `<li class="sf-alarm-row" data-sensor="${a.sensorId || ""}">
          <time>${formatAlarmTime(a.at)}</time>
          <span>【発報中】${a.location ? `${a.location} / ` : ""}${a.kindLabel || a.deviceLabel || "センサー検知"}</span>
        </li>`
      )
      .join("") || "<li>発報はありません</li>"
  );
  const top = open[0];
  setHtml(
    "sf-alarm-detail",
    top
      ? `<div><dt>時刻</dt><dd>${formatAlarmTime(top.at)}</dd></div>
         <div><dt>デバイス</dt><dd>${top.deviceLabel}</dd></div>
         <div><dt>種別</dt><dd>${top.kindLabel}</dd></div>
         <div><dt>ステータス</dt><dd><em class="st-open">未対応</em></dd></div>
         <div><dt>場所</dt><dd>${top.location}</dd></div>
         <div><dt>フロア</dt><dd>${socFloorLabel(top.floorId)}</dd></div>`
      : "<p>選択中の警報はありません</p>"
  );
  applyStatusHero(site);
}

function logIconFor(entry) {
  const kind = String(entry.kindLabel || entry.kind || "");
  const loc = `${entry.location || ""}${entry.deviceLabel || ""}${kind}`;
  if (/湯|風呂|浴槽|bath/i.test(loc)) return "♨️";
  if (/ライト|照明|light|点灯/i.test(loc)) return "💡";
  if (/警戒|警備|guard|モード/i.test(loc)) return "🛡️";
  if (/侵入|開放|人感|ガス|警報|アラーム/i.test(loc)) return "🚨";
  if (entry.status === "open" || entry.status === "handling") return "🚨";
  return "🛡️";
}

function logCategoryBucket(entry) {
  const kind = String(entry.kindLabel || "");
  if (/侵入|開放|人感|ガス|警報/.test(kind)) return "security";
  if (/湯|風呂|空調|鍵|ライト|照明/.test(kind + (entry.location || ""))) {
    return "home";
  }
  return "system";
}

function filterAlarmLogs(logs) {
  const kind = state.logKind;
  const floor = state.logFloor;
  const q = state.logQ.trim();
  const date = state.logDate;
  return logs.filter((l) => {
    if (floor && l.floorId !== floor) return false;
    if (q && !`${l.location}${l.deviceLabel}${l.kindLabel}`.includes(q)) {
      return false;
    }
    if (date) {
      const day = String(l.at || "").slice(0, 10);
      if (day !== date) return false;
    }
    if (!kind) return true;
    if (kind === "security" || kind === "home" || kind === "system") {
      return logCategoryBucket(l) === kind;
    }
    return l.kindLabel === kind;
  });
}

function renderLogs(site) {
  const logs = [...(site.soc?.alarmLogs || [])];
  const compact = $("sf-log-compact");
  const body = $("sf-log-body");
  const recent = logs.slice(0, 10);

  if (compact) {
    if (!recent.length) {
      compact.innerHTML =
        '<p class="sf-log-empty">動作ログはまだありません</p>';
    } else {
      compact.innerHTML = recent
        .map((l) => {
          const alert =
            l.status === "open" ||
            /侵入|警報|センサー検知/.test(l.kindLabel || "");
          return `<article class="sf-log-row${alert ? " is-alert" : ""}">
            <span class="sf-log-ico" aria-hidden="true">${logIconFor(l)}</span>
            <div class="sf-log-main">
              <p class="sf-log-title">${l.kindLabel} · ${l.location}</p>
              <p class="sf-log-sub">${socFloorLabel(l.floorId)} · ${l.deviceLabel}</p>
            </div>
            <time class="sf-log-time">${formatAlarmTime(l.at)}</time>
          </article>`;
        })
        .join("");
    }
  }

  if (body) {
    const rows = filterAlarmLogs(logs);
    const stClass = { open: "st-open", handling: "st-busy", done: "st-done" };
    const stLabel = { open: "未対応", handling: "対応中", done: "対応済み" };
    body.innerHTML = rows
      .map(
        (l) => `<tr>
        <td>${formatAlarmTime(l.at)}</td>
        <td>${socFloorLabel(l.floorId)}</td>
        <td>${l.location}</td>
        <td>${l.kindLabel}</td>
        <td>${l.deviceLabel}</td>
        <td><em class="${stClass[l.status] || "st-open"}">${stLabel[l.status] || l.status}</em></td>
        <td>${l.handler || "—"}</td>
      </tr>`
      )
      .join("");
  }

  const fl = $("sf-log-floor");
  if (fl) {
    const current = fl.value;
    fl.innerHTML = '<option value="">フロアすべて</option>';
    visibleFloors(site.floors, site).forEach((f) => {
      const op = document.createElement("option");
      op.value = f.id;
      op.textContent = socFloorLabel(f.id, f.label);
      fl.appendChild(op);
    });
    if ([...fl.options].some((o) => o.value === current)) {
      fl.value = current;
    }
  }
}

function refreshLiveAlarms(site, dash) {
  if (!site) return;
  state.site = site;
  if (dash) state.dash = dash;
  state.alarmSig = alarmSignature(site);
  applyStatusHero(site);
  setText(
    "sf-sum-alert",
    String(dash?.alertCount ?? openAlarms(site.soc).length)
  );
  renderAlarms(site);
  renderLogs(site);
  renderKpi(site, state.dash);
  try {
    if (window.TislySecurityIso3d?.setAlert) {
      window.TislySecurityIso3d.setAlert(
        !!site.hasAlert || openAlarms(site.soc).length > 0
      );
    }
  } catch (_e) {
    /* ignore */
  }
}

function renderSite(site, dash) {
  if (!site) return;
  if (isToyoshimaSecuritySite(state.siteId)) {
    syncHeaderTitle(site);
    return;
  }
  try {
    state.site = site;
    state.dash = dash || state.dash || { alertCount: 0 };
    state.alarmSig = alarmSignature(site);
    applyStatusHero(site);
    syncHeaderTitle(site);
    setText(
      "sf-plan",
      `${site.planCode || "home_security_std"} / ${site.planStatus || "active"} / ${site.currency || "JPY"}`
    );
    const row = currentSiteOption();
    const title = row?.displayName || siteOptionLabel(site) || "物件";
    setHtml(
      "sf-property",
      `<strong>${title}</strong><br>${site.addressLabel || ""}`
    );
    const w = site.soc?.weather;
    if (w) {
      setText(
        "sf-weather",
        `${w.tempC}℃ · ${w.label} · 湿度 ${w.humidity}% · 風 ${w.windMs}m/s`
      );
    }
    const floors = site.floors || [];
    /* 3Dキャンバスが無い画面では
     * 俯瞰描画をスキップする */
    if ($("sf-floor-tabs")) {
      setHtml("sf-floor-tabs", renderSocLayerButtons(floors, state.floorId, site));
    }
    const mapOpts = {
      showCameras: false,
      showSensors: state.showSensors,
      showZones: state.showZones,
      showLabels: state.showLabels,
    };
    if ($("sf-map-wrap")) {
      setHtml("sf-map-wrap", renderIsoStack(site, state.floorId, mapOpts));
      bindSecurityOrbit();
      applySecurityOrbit();
      setSecurityDrumFloor(state.floorId);
    }
    setHtml("sf-modes", renderOperatorGuardModes(site.guardMode));
    setHtml(
      "sf-notes",
      (site.notes || []).map((n) => `<li>${n}</li>`).join("")
    );
    renderKpi(site, state.dash);
    renderAlarms(site);
    renderLogs(site);
    if ($("sf-iso3d-mount")) {
      updateSecurityIso3d(site, state.floorId, mapOpts).catch((e) => {
        console.warn("[security-floor] iso3d", e);
      });
    }
    markSecurityUiReady();
  } catch (err) {
    setText("sf-status-label", "表示を再構築しました");
    console.warn("[security-floor]", err);
  }
}

function bootFallback() {
  const bundle = getFallbackOperatorBundle(state.siteId);
  fillSiteSelect(bundle.dashboard.sites);
  applySiteLayout(true);
  setText("sf-sum-total", String(bundle.dashboard.totalSites));
  setText("sf-sum-alert", String(bundle.dashboard.alertCount));
  if (!isToyoshimaSecuritySite(state.siteId)) {
    renderSite(bundle.site, bundle.dashboard);
  }
}

async function loadOperatorSites() {
  try {
    const data = await fetchJson("/api/security-floor/v1/operator-sites");
    fillSiteSelect(data.sites);
  } catch {
    fillSiteSelect(listFallbackSites());
  }
}

async function loadOperator(opts = {}) {
  const soft = !!opts.soft;
  if (isToyoshimaSecuritySite(state.siteId)) {
    syncHeaderTitle({ displayName: "豊島邸" });
    if (!soft) applySiteLayout(true);
    return;
  }
  const t0 = performance.now();
  try {
    const data = await fetchJson(
      `/api/security-floor/v1/operator?siteId=${encodeURIComponent(state.siteId)}`
    );
    const rttMs = Math.max(0, Math.round(performance.now() - t0));
    if (!soft) {
      setText(
        "sf-sum-total",
        String(data.dashboard?.totalSites ?? state.siteOptions.length)
      );
    }
    setText("sf-sum-alert", String(data.dashboard?.alertCount ?? 0));
    if (data.site) {
      if (!data.site.soc) data.site.soc = {};
      data.site.soc.networkMs = rttMs;
      const nextSig = alarmSignature(data.site);
      if (soft && state.site && nextSig === state.alarmSig) {
        state.site.soc = {
          ...state.site.soc,
          ...data.site.soc,
          networkMs: rttMs,
        };
        renderKpi(state.site, data.dashboard || state.dash);
        return;
      }
      if (soft && state.site) {
        refreshLiveAlarms(data.site, data.dashboard);
      } else {
        renderSite(data.site, data.dashboard);
      }
    }
  } catch (err) {
    if (!state.site) bootFallback();
    if (!soft) {
      paintStaffOnlinePill($("sf-online"), {
        online: false,
        confirmed: true,
      });
    }
    console.warn("[security-floor] API fallback", err);
  }
}

async function switchOperatorSite(nextSiteId) {
  const allowed = state.siteOptions.some((s) => s.siteId === nextSiteId);
  if (!allowed || nextSiteId === state.siteId) return;
  state.siteId = nextSiteId;
  state.layoutSiteId = null;
  state.site = null;
  state.dash = null;
  state.alarmSig = "";
  state.floorId = "1f";
  const row = currentSiteOption();
  state.selectedPropertyId = row?.propertyId || nextSiteId;
  publishOperatorScope();
  syncHeaderTitle(row || { displayName: nextSiteId });
  applySiteLayout(true);
  await refreshSecurityRemoteConfigV1(state.siteId).catch(() => {});
  await paintTenantSettingSummary(state.siteId);
  if (!isToyoshimaSecuritySite(state.siteId)) {
    await loadOperator();
  }
}

function startAlarmPolling() {
  if (!window.__tislyMmwaveAlarmBound) {
    window.__tislyMmwaveAlarmBound = true;
    window.addEventListener("tisly-mmwave-alarm", () => {
      loadOperator({ soft: true }).catch(() => {});
    });
  }
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (isToyoshimaSecuritySite(state.siteId)) return;
    loadOperator({ soft: true }).catch(() => {});
  }, 2000);
}

async function setMode(mode) {
  try {
    const data = await fetchJson("/api/security-floor/v1/guard-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: state.siteId, mode }),
    });
    renderSite(
      data.operatorSite || applyLocalGuardMode(state.site, mode),
      state.dash
    );
  } catch {
    renderSite(applyLocalGuardMode(state.site, mode), state.dash);
  }
}

async function toggleLivingAlert() {
  try {
    const data = await fetchJson("/api/security-floor/v1/test-notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: state.siteId }),
    });
    const site = data.operatorSite || applyLocalPrimaryAlert(state.site);
    if (site?.hasAlert) state.floorId = "1f";
    renderSite(site, state.dash);
    if (data.push && data.push.success === false) {
      const msg = data.push.hint || data.push.error || "Push 送信失敗";
      window.alert(`通知テスト: ${msg}`);
    }
  } catch {
    const site = applyLocalPrimaryAlert(state.site);
    if (site?.hasAlert) state.floorId = "1f";
    renderSite(site, state.dash);
  }
}

async function ackAlarms() {
  try {
    const data = await fetchJson("/api/security-floor/v1/alarm-ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: state.siteId }),
    });
    refreshLiveAlarms(
      data.operatorSite || applyLocalAck(state.site),
      data.dashboard || state.dash
    );
  } catch {
    refreshLiveAlarms(applyLocalAck(state.site), state.dash);
  }
}

async function setLights(on) {
  try {
    const data = await fetchJson("/api/security-floor/v1/lighting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: state.siteId, on }),
    });
    renderSite(
      data.operatorSite || applyLocalLights(state.site, on),
      state.dash
    );
  } catch {
    renderSite(applyLocalLights(state.site, on), state.dash);
  }
}

function exportReport() {
  const site = state.site;
  if (!site) return;
  const lines = [
    "時刻,フロア,場所,種別,デバイス,ステータス,対応者",
    ...(site.soc?.alarmLogs || []).map((l) =>
      [
        l.at,
        socFloorLabel(l.floorId),
        l.location,
        l.kindLabel,
        l.deviceLabel,
        l.status,
        l.handler,
      ].join(",")
    ),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `tisly-alarm-log-${site.siteId || site.id}.csv`;
  a.click();
}

function flashStatusToast(message) {
  showViewportToast("sf-status-toast", "ts-toast", message, 2800);
}

async function refreshOperatorStatus(btn) {
  if (!btn) return;
  btn.disabled = true;
  btn.classList.add("is-spinning");
  try {
    /* 空セレクタなら板橋自宅を再セット */
    if (!$("sf-site-select")?.value) {
      fillSiteSelect(state.siteOptions);
    }
    if (isToyoshimaSecuritySite(state.siteId)) {
      await fetchToyoshimaStatus({ force: true });
      await loadToyoshimaDashboard({ forceHealthSync: true });
    } else if (isItabashiSecuritySite(state.siteId)) {
      const status = await fetchItabashiStatus({ force: true });
      paintItabashiKpi(status);
      await loadOperator();
    } else {
      await loadOperator();
    }
    if (window.TislySiteSignalBoardV1) {
      await window.TislySiteSignalBoardV1.reload();
    }
    flashStatusToast("最新の接続状態を取得しました");
  } catch (err) {
    console.warn("[security-floor] refresh", err);
    flashStatusToast("状態の取得に失敗しました");
  } finally {
    btn.classList.remove("is-spinning");
    btn.disabled = false;
  }
}

function bind() {
  document.addEventListener("tisly-sf-floor", (e) => {
    const id = e.detail?.id;
    if (id) state.floorId = id;
  });
  $("sf-site-select")?.addEventListener("change", (e) => {
    const next = e.target.value;
    switchOperatorSite(next).catch((err) => {
      console.warn("[security-floor] site switch", err);
      e.target.value = state.siteId;
    });
  });

  $("sf-status-refresh")?.addEventListener("click", () => {
    refreshOperatorStatus($("sf-status-refresh")).catch(() => {});
  });

  const bindAlarmControls = () => {
    if (window.__TISLY_SF_ALARM_BOUND) return;
    window.__TISLY_SF_ALARM_BOUND = true;
    $("sf-demo-alert")?.addEventListener("click", () => {
      toggleLivingAlert().catch(() => {});
    });
    $("sf-ack")?.addEventListener("click", () => {
      ackAlarms().catch(() => {});
    });
  };
  bindAlarmControls();

  if (window.__TISLY_SF_CTRL_BOUND) {
    startAlarmPolling();
    return;
  }
  $("sf-floor-tabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-floor]");
    if (!btn || btn.disabled) return;
    state.floorId = btn.getAttribute("data-floor");
    if (state.site) renderSite(state.site, state.dash);
  });
  $("sf-modes")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mode]");
    if (!btn) return;
    setMode(btn.getAttribute("data-mode")).catch(() => {});
  });
  $("sf-light-on")?.addEventListener("click", () => {
    setLights(true).catch(() => {});
  });
  $("sf-light-off")?.addEventListener("click", () => {
    setLights(false).catch(() => {});
  });
  $("sf-export")?.addEventListener("click", exportReport);
  $("sf-log-csv")?.addEventListener("click", exportReport);
  bindSecurityHistoryModalV1();
  $("sf-opt-sens")?.addEventListener("change", (e) => {
    state.showSensors = e.target.checked;
    if (state.site) renderSite(state.site, state.dash);
  });
  $("sf-opt-zone")?.addEventListener("change", (e) => {
    state.showZones = e.target.checked;
    if (state.site) renderSite(state.site, state.dash);
  });
  $("sf-opt-label")?.addEventListener("change", (e) => {
    state.showLabels = e.target.checked;
    if (state.site) renderSite(state.site, state.dash);
  });
  $("sf-log-kind")?.addEventListener("change", (e) => {
    state.logKind = e.target.value;
    if (state.site) renderLogs(state.site);
  });
  $("sf-log-floor")?.addEventListener("change", (e) => {
    state.logFloor = e.target.value;
    if (state.site) renderLogs(state.site);
  });
  $("sf-log-q")?.addEventListener("input", (e) => {
    state.logQ = e.target.value;
    if (state.site) renderLogs(state.site);
  });
  $("sf-log-date")?.addEventListener("change", (e) => {
    state.logDate = e.target.value;
    if (state.site) renderLogs(state.site);
  });
  document.querySelectorAll(".sf-mobile-tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pane = btn.getAttribute("data-pane") || "alert";
      document
        .querySelectorAll(".sf-mobile-tabs button")
        .forEach((b) => b.classList.toggle("is-on", b === btn));
      document.body.setAttribute("data-pane", state.pane);
      const toyoshimaUi =
        isToyoshimaSecuritySite(state.siteId) ||
        document.body.classList.contains("is-toyoshima") ||
        $("ts-dashboard-root")?.dataset?.mounted === "1";
      if (toyoshimaUi) {
        setToyoshimaCustomerPane(state.pane);
        return;
      }
      const target = document.querySelector(
        `.sf-soc-shell [data-pane="${state.pane}"]`
      );
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  startAlarmPolling();
}

async function boot() {
  bind();
  tickClock();
  setInterval(tickClock, 1000);
  await loadOperatorSites();
  applySiteLayout(true);
  syncHeaderTitle(currentSiteOption() || { displayName: "板橋自宅" });
  if (isItabashiSecuritySite(state.siteId)) {
    /* 物件確定後に生存HBを即時取得 */
    const status = await fetchItabashiStatus({ force: true }).catch(() => null);
    if (status) paintItabashiKpi(status);
  }
  if (!isToyoshimaSecuritySite(state.siteId)) {
    await loadOperator();
  }
  await refreshSecurityRemoteConfigV1(state.siteId).catch(() => {});
  bindTenantSettingSummaryRefresh(() => state.siteId);
}

boot().catch((err) => {
  bootFallback();
  console.warn("[security-floor] boot", err);
});
