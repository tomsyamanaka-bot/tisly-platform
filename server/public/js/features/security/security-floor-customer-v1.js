/**
 * お客様向け見守り
 * ステータスとやさしい警報表示
 * ログイン後は自邸1件に完全固定
 */

import { showViewportToast } from "./toast-viewport-v1.js";
import { displayedLightWindowV1 } from "./light-schedule-window-v1.js";
import {
  formatAlarmTime,
  renderGuardModes,
  renderIsoStack,
  renderSocLayerButtons,
} from "./security-floor-map-v1.js";
import {
  applySecurityOrbit,
  bindSecurityOrbit,
  setSecurityDrumFloor,
} from "./security-floor-orbit-v1.js";
import {
  applyLocalGuardMode,
  getFallbackCustomerDash,
  listFallbackSites,
  markSecurityUiReady,
} from "./security-floor-fallback-v1.js";
import {
  hideToyoshimaDashboard,
  isToyoshimaSecuritySite,
  loadToyoshimaDashboard,
  requestToyoshimaApi,
  setToyoshimaCustomerPane,
  startToyoshimaPolling,
  stopToyoshimaPolling,
} from "./toyoshima-security-dashboard-v1.js?v=2641";
import { fetchToyoshimaStatus } from "./use-toyoshima-status-v1.js";
import {
  isWashmateSecuritySite,
  mountWashmateCustomerSettings,
} from "./washmate-customer-settings-v1.js";
import {
  isKeepRisingSecuritySite,
  keepRisingGuardLabel,
  mountKeepRisingSettings,
  renderKeepRisingGuardModes,
} from "./keeprising-customer-settings-v1.js?v=2607";
import {
  applyItabashiHardwareStatus,
  fetchItabashiStatus,
  isItabashiSecuritySite,
  useItabashiStatus,
} from "./use-itabashi-status-v1.js";
import { syncMatrixLidarCard } from "./matrix-lidar-card-v1.js";
import { syncMmwaveGpio44Card } from "./mmwave-gpio44-card-v1.js?v=2641";
import {
  paintCustomerAssureCardV1,
  startCustomerAssureStatusV1,
} from "./customer-assure-status-v1.js";
import {
  getCustomerCode,
  getCustomerToken,
  isLoggedIn,
  loadTenantProfile,
  refreshTenantProfile,
  requireCustomerSession,
  resolveSecuritySiteId,
} from "../../customer-tenant-session-v1.js";
import { setPropertyScope } from "../../shared/property-scope-v1.js";
import { bindGuardViewerLaunchersV1 } from "./open-guard-viewer-v1.js";
import { resolveHomeSiteId } from "./security-floor-remote-config-v1.js";
import {
  bindSecurityHistoryModalV1,
  setSecurityHistorySiteIdV1,
} from "./security-history-modal-v1.js";
import { bootNvrSnapshotUiV1 } from "./nvr-snapshot-card-v1.js?v=2641";

const HOME_API = "/api/home/v1";
const SECURITY_ASSET_COMMIT_KEY = "tisly-security-customer-commit";

/**
 * 本番 commit 差分でキャッシュを強制破棄
 * Safari/Chrome の古い画面残留を防ぐ
 */
async function forceRefreshOnDeployedCommit() {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    const data = await res.json();
    const short = String(data?.commitShort || "").trim();
    if (!short) return;
    const url = new URL(location.href);
    /* 直前の強制更新直後は再リロードしない */
    if (url.searchParams.get("_tisly_refresh") === short) {
      url.searchParams.delete("_tisly_refresh");
      history.replaceState({}, "", url.toString());
      localStorage.setItem(SECURITY_ASSET_COMMIT_KEY, short);
      return;
    }
    const prev = localStorage.getItem(SECURITY_ASSET_COMMIT_KEY) || "";
    if (prev && prev !== short) {
      localStorage.setItem(SECURITY_ASSET_COMMIT_KEY, short);
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      const reg = await navigator.serviceWorker?.getRegistration?.();
      if (reg) {
        try {
          await reg.update();
        } catch {
          /* ignore */
        }
        const worker = reg.waiting || reg.installing;
        worker?.postMessage?.({ type: "SKIP_WAITING" });
      }
      url.searchParams.set("_tisly_refresh", short);
      location.replace(url.toString());
      return;
    }
    localStorage.setItem(SECURITY_ASSET_COMMIT_KEY, short);
  } catch (err) {
    console.warn("[security-customer] cache refresh", err);
  }
}

async function ensureSecurityServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register("/service-worker.js", {
      updateViaCache: "none",
    });
    reg.update?.().catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (window.__TISLY_SF_SW_RELOADED) return;
      window.__TISLY_SF_SW_RELOADED = true;
      location.reload();
    });
    if (reg.waiting) {
      reg.waiting.postMessage({ type: "SKIP_WAITING" });
    }
  } catch (err) {
    console.warn("[security-customer] sw", err);
  }
}

const state = {
  siteId: "",
  siteOptions: [],
  propertyId: null,
  layoutSiteId: null,
  floorId: "1f",
  dash: null,
  pane: "alert",
  pollTimer: null,
  alarmSig: "",
  tenantReady: false,
  tenantSiteId: null,
  locked: true,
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
  const headers = { ...(opts?.headers || {}) };
  const token = getCustomerToken();
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, {
    cache: "no-store",
    ...opts,
    headers,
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

function customerSiteTitle(label) {
  return String(label || "")
    .replace(/\s*\(HOME-JP-[^)]+\)/gi, "")
    .replace(/\s*\(SEC-JP-[^)]+\)/gi, "")
    .replace(/\s*\(Toyoshima Residence\)/gi, "")
    .trim();
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function ensureFixedSiteLabel() {
  const meta = $("sf-soc-meta");
  if (!meta) return null;
  let fixed = $("sf-site-fixed-label");
  if (fixed) return fixed;
  fixed = document.createElement("span");
  fixed.id = "sf-site-fixed-label";
  fixed.className = "sf-site-fixed-label";
  fixed.setAttribute("aria-label", "ご契約のおうち");
  const sel = $("sf-site-select");
  if (sel) meta.insertBefore(fixed, sel);
  else meta.prepend(fixed);
  return fixed;
}

/** 物件セレクトを DOM から外す */
function dropCustomerSiteSelect() {
  document
    .querySelectorAll("#sf-site-select, .sf-soc-meta select")
    .forEach((node) => node.remove());
}

/** 自邸名だけを固定表示する */
function lockSiteSelectorUi(displayName) {
  dropCustomerSiteSelect();
  const title = customerSiteTitle(displayName) || "ご契約のおうち";
  $("sf-soc-meta")?.classList.add("sf-tenant-fixed");
  const fixed = ensureFixedSiteLabel();
  if (fixed) {
    fixed.textContent = title;
    fixed.hidden = false;
  }
}

function publishTenantScope(displayName) {
  setPropertyScope({
    siteId: state.siteId,
    propertyId: state.propertyId || state.siteId,
    displayName: customerSiteTitle(displayName),
    locked: true,
    source: "customer-tenant",
    persist: false,
  });
}

function syncCustomerHeaderTitle() {
  const row = state.siteOptions.find((s) => s.siteId === state.siteId);
  let title = row?.displayName || "TiSLY Security";
  if (!row && state.tenantReady) {
    const profile = loadTenantProfile();
    if (profile?.displayName) {
      title = customerSiteTitle(profile.displayName);
    }
  } else if (!row && state.dash?.displayName) {
    title = customerSiteTitle(state.dash.displayName);
  }
  title = customerSiteTitle(title);
  const el = $("sf-title");
  if (el) el.textContent = title;
  document.title = `TiSLY · ${title}`;
  const fixed = $("sf-site-fixed-label");
  if (fixed) {
    fixed.textContent = title;
    fixed.hidden = false;
  }
}

/**
 * テナント自邸のみを確定（他物件遮断）
 */
function applyTenantSingleSite(sites, preferredId) {
  const profile = loadTenantProfile();
  const tenantId =
    preferredId ||
    state.tenantSiteId ||
    resolveSecuritySiteId() ||
    profile?.securitySiteId ||
    "";
  if (!tenantId) {
    dropCustomerSiteSelect();
    return;
  }

  const scoped = (sites || []).filter((row) => row?.siteId === tenantId);
  const fromApi = scoped[0];
  const fallback = listFallbackSites().find(
    (s) => (s.siteId || s.id) === tenantId
  );
  const displayName = customerSiteTitle(
    fromApi?.displayName ||
      profile?.displayName ||
      fallback?.displayName ||
      "ご契約のおうち"
  );
  const propertyId =
    fromApi?.propertyId ||
    fromApi?.homeSiteId ||
    profile?.homeSiteId ||
    fallback?.propertyId ||
    null;

  state.locked = true;
  state.siteId = tenantId;
  state.propertyId = propertyId;
  state.siteOptions = [
    {
      siteId: tenantId,
      displayName,
      propertyId,
      useToyoshimaDashboard:
        Boolean(fromApi?.useToyoshimaDashboard) ||
        Boolean(profile?.useToyoshimaDashboard) ||
        isToyoshimaSecuritySite(tenantId),
    },
  ];
  lockSiteSelectorUi(displayName);
  publishTenantScope(displayName);
  syncCustomerHeaderTitle();
}

function applySiteLayout(force = false) {
  const isToyoshima = isToyoshimaSecuritySite(state.siteId);
  const washmate = isWashmateSecuritySite(state.siteId);
  const keepRising = isKeepRisingSecuritySite(state.siteId);
  document.body.classList.toggle("is-toyoshima", isToyoshima);
  document.body.classList.toggle("is-washmate", washmate);
  document.body.classList.toggle("is-keeprising", keepRising);
  const daily = $("sf-customer-daily-settings");
  if (daily) daily.hidden = washmate || keepRising;
  mountWashmateCustomerSettings(state.siteId);
  mountKeepRisingSettings(state.siteId);
  window.__TISLY_SF_SITE_ID = state.siteId;
  setSecurityHistorySiteIdV1(state.siteId);

  const fixed = $("sf-site-fixed-label");
  if (fixed && state.tenantReady) {
    fixed.hidden = false;
  }

  ensureCustomerAssure();
  syncMatrixLidarCard(isItabashiSecuritySite(state.siteId));
  syncMmwaveGpio44Card(isItabashiSecuritySite(state.siteId));
  if (!force && state.layoutSiteId === state.siteId) {
    return;
  }
  state.layoutSiteId = state.siteId;
  if (isToyoshima) {
    stopItabashiAssurePolling();
    loadToyoshimaDashboard().catch(() => {});
    startToyoshimaPolling();
    setToyoshimaCustomerPane(state.pane || "alert");
  } else if (isItabashiSecuritySite(state.siteId)) {
    stopToyoshimaPolling();
    hideToyoshimaDashboard();
    startItabashiAssurePolling();
  } else {
    stopToyoshimaPolling();
    stopItabashiAssurePolling();
    hideToyoshimaDashboard();
  }
}

function openAlarms(soc) {
  return (soc?.alarmLogs || []).filter((l) => l.status !== "done");
}

function alarmSignature(dash) {
  const open = openAlarms(dash?.soc);
  return [
    dash?.status || "",
    String(open.length),
    open.map((a) => `${a.id}:${a.at}:${a.kindLabel}`).join("|"),
  ].join("::");
}

let customerAssureReady = false;

function ensureCustomerAssure() {
  if (customerAssureReady) return;
  if (!document.getElementById("sf-customer-assure-card")) return;
  customerAssureReady = true;
  startCustomerAssureStatusV1(() => state.siteId);
}

function paintItabashiAssureCard(status) {
  const card = $("sf-itabashi-assure-card");
  if (!card) return;
  const show = isItabashiSecuritySite(state.siteId);
  card.hidden = !show;
  if (!show || !status) return;
  applyItabashiHardwareStatus(status);
}

let itabashiAssureHook = null;

function startItabashiAssurePolling() {
  if (itabashiAssureHook) {
    itabashiAssureHook.refresh(true).catch(() => {});
    return;
  }
  itabashiAssureHook = useItabashiStatus((status) => {
    paintItabashiAssureCard(status);
  });
  itabashiAssureHook.start(1500);
}

function stopItabashiAssurePolling() {
  itabashiAssureHook?.stop?.();
  itabashiAssureHook = null;
  paintItabashiAssureCard(null);
}

function renderDash(dash, opts = {}) {
  if (!dash) return;
  if (isToyoshimaSecuritySite(state.siteId)) {
    syncCustomerHeaderTitle();
    const hide = $("sf-itabashi-assure-card");
    if (hide) hide.hidden = true;
    return;
  }
  try {
    const soft = !!opts.soft;
    const nextSig = alarmSignature(dash);
    if (soft && state.dash && nextSig === state.alarmSig) {
      if (
        isKeepRisingSecuritySite(state.siteId) &&
        dash.guardMode !== state.dash.guardMode
      ) {
        state.dash = dash;
        paintKeepRisingModes(dash);
      }
      if (isItabashiSecuritySite(state.siteId)) {
        fetchItabashiStatus({ force: false })
          .then((status) => paintItabashiAssureCard(status))
          .catch(() => {});
      }
      return;
    }
    state.dash = dash;
    state.alarmSig = nextSig;
    syncCustomerHeaderTitle();
    const open = openAlarms(dash.soc);
    const alerting = open.length > 0 || dash.status === "alert";
    setText("sf-status-emoji", alerting ? "🚨" : "🟢");
    setText(
      "sf-status-label",
      alerting
        ? "異常があります"
        : dash.statusLabel || "正常に動いています"
    );
    setText(
      "sf-guard-label",
      isKeepRisingSecuritySite(state.siteId)
        ? keepRisingGuardLabel(dash.guardMode)
        : dash.guardModeLabel || "—"
    );
    if (!soft) {
      const floors = dash.floors || [];
      /* 3Dキャンバスが無い画面では
       * 俯瞰描画をスキップする */
      if ($("sf-floor-tabs")) {
        setHtml(
          "sf-floor-tabs",
          renderSocLayerButtons(floors, state.floorId, dash)
        );
      }
      if ($("sf-map-wrap")) {
        setHtml(
          "sf-map-wrap",
          renderIsoStack(dash, state.floorId, { showCameras: false })
        );
        bindSecurityOrbit();
        applySecurityOrbit();
        setSecurityDrumFloor(state.floorId);
      }
      const modeHost = $("sf-modes");
      const keepRising = isKeepRisingSecuritySite(state.siteId);
      modeHost?.classList.toggle("sf-modes-keeprising", keepRising);
      setHtml(
        "sf-modes",
        keepRising
          ? renderKeepRisingGuardModes(
              dash.guardMode,
              dash.status === "alert"
            )
          : renderGuardModes(dash.guardMode)
      );
      setHtml(
        "sf-notes",
        (dash.notes || []).map((n) => `<li>${n}</li>`).join("")
      );
    }
    $("sf-alarm-panel")?.classList.toggle("is-live", open.length > 0);
    setHtml(
      "sf-alarm-list",
      open
        .map(
          (a) =>
            `<li class="sf-alarm-row"><time>${formatAlarmTime(a.at)}</time><span>${a.location ? `${a.location} / ` : ""}${a.kindLabel || "センサー検知"}</span></li>`
        )
        .join("") || "<li>異常はありません</li>"
    );
    const logs = dash.soc?.alarmLogs || [];
    const recent = logs.slice(0, 10);
    setHtml(
      "sf-log-compact",
      recent
        .map((l) => {
          const ico = /侵入|警報|開放|人感|センサー検知/.test(l.kindLabel || "")
            ? "🚨"
            : /ライト|照明/.test(l.kindLabel || "")
              ? "💡"
              : "🛡️";
          return `<article class="sf-log-row">
            <span class="sf-log-ico">${ico}</span>
            <div class="sf-log-main">
              <p class="sf-log-title">${l.kindLabel} · ${l.location}</p>
              <p class="sf-log-sub">${l.deviceLabel || ""}</p>
            </div>
            <time class="sf-log-time">${formatAlarmTime(l.at)}</time>
          </article>`;
        })
        .join("") ||
        '<p class="sf-log-empty">まだできごとはありません</p>'
    );
    setHtml(
      "sf-log-body",
      logs
        .map((l) => {
          const st = l.status === "done" ? "確認済み" : "お知らせ";
          return `<tr><td>${formatAlarmTime(l.at)}</td><td>${l.location}</td><td>${l.kindLabel}</td><td>${st}</td></tr>`;
        })
        .join("")
    );
    if (!soft && $("sf-iso3d-mount")) {
      updateSecurityIso3d(dash, state.floorId, { showCameras: false }).catch(
        (e) => {
          console.warn("[security-customer] iso3d", e);
        }
      );
    }
    if (!soft) {
      markSecurityUiReady();
    } else {
      try {
        window.TislySecurityIso3d?.setAlert?.(alerting);
      } catch (_e) {
        /* ignore */
      }
    }
    if (isItabashiSecuritySite(state.siteId)) {
      fetchItabashiStatus({ force: !soft })
        .then((status) => paintItabashiAssureCard(status))
        .catch(() => paintItabashiAssureCard(null));
    } else {
      paintItabashiAssureCard(null);
    }
  } catch (err) {
    setText("sf-status-label", "表示を再構築しました");
    console.warn("[security-customer]", err);
  }
}

function bootFallback() {
  const profile = loadTenantProfile();
  const siteId = profile?.securitySiteId || resolveSecuritySiteId();
  if (!siteId) {
    dropCustomerSiteSelect();
    return;
  }
  applyTenantSingleSite(
    [
      {
        siteId,
        displayName: profile?.displayName || "ご契約のおうち",
        propertyId: profile?.homeSiteId || null,
        useToyoshimaDashboard: Boolean(profile?.useToyoshimaDashboard),
      },
    ],
    siteId
  );
  applySiteLayout(true);
  if (!isToyoshimaSecuritySite(state.siteId)) {
    renderDash(getFallbackCustomerDash(state.siteId));
  }
}

async function loadTenantSites() {
  try {
    const data = await fetchJson("/api/security-floor/v1/customer-sites");
    applyTenantSingleSite(data.sites, data.defaultSiteId);
  } catch {
    applyTenantSingleSite([], resolveSecuritySiteId());
  }
}

async function loadDash(opts = {}) {
  if (isToyoshimaSecuritySite(state.siteId)) {
    syncCustomerHeaderTitle();
    return;
  }
  try {
    const fresh =
      opts.force || isKeepRisingSecuritySite(state.siteId)
        ? `&t=${Date.now()}&_fresh=${Date.now()}`
        : "";
    const data = await fetchJson(
      `/api/security-floor/v1/customer?siteId=${encodeURIComponent(state.siteId)}${fresh}`
    );
    if (data.dashboard) renderDash(data.dashboard, opts);
  } catch (err) {
    if (!state.dash) bootFallback();
    console.warn("[security-customer] API fallback", err);
  }
}

function startAlarmPolling() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (isToyoshimaSecuritySite(state.siteId)) return;
    loadDash({ soft: true }).catch(() => {});
  }, 2000);
}

function paintKeepRisingModes(dash) {
  const modeHost = $("sf-modes");
  modeHost?.classList.add("sf-modes-keeprising");
  setHtml(
    "sf-modes",
    renderKeepRisingGuardModes(dash?.guardMode, dash?.status === "alert")
  );
  setText("sf-guard-label", keepRisingGuardLabel(dash?.guardMode));
}

async function setMode(mode) {
  if (isKeepRisingSecuritySite(state.siteId)) {
    const mapped =
      mode === "home" ? "home" : mode === "disarmed" ? "disarmed" : "away";
    try {
      await fetchJson("/api/home/v1/keeprising/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guardMode: mapped }),
      });
      const data = await fetchJson("/api/security-floor/v1/guard-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId: state.siteId, mode: mapped }),
      });
      const dash = data.dashboard || applyLocalGuardMode(state.dash, mapped);
      if (dash) dash.guardModeLabel = keepRisingGuardLabel(mapped);
      renderDash(dash);
      flashStatusToast(
        mapped === "disarmed"
          ? "警戒 OFF にしました"
          : mapped === "home"
            ? "通知のみにしました"
            : "警戒 ON にしました"
      );
    } catch (err) {
      const dash = applyLocalGuardMode(state.dash, mapped);
      if (dash) dash.guardModeLabel = keepRisingGuardLabel(mapped);
      renderDash(dash);
      flashStatusToast(err?.message || "モード切替に失敗しました");
    }
    return;
  }
  if (isToyoshimaSecuritySite(state.siteId)) {
    const mapped =
      mode === "disarmed" ? "disarmed" : mode === "home" ? "home" : "away";
    try {
      await requestToyoshimaApi("POST", "/security/mode", {
        siteId: "HOME-JP-TOYOSHIMA",
        mode: mapped,
        actor: "customer-portal",
      });
      flashStatusToast(
        mapped === "disarmed" ? "警戒 OFF にしました" : "警戒を更新しました"
      );
    } catch (err) {
      flashStatusToast(err.message || "モード切替に失敗しました");
    }
    return;
  }
  try {
    const data = await fetchJson("/api/security-floor/v1/guard-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: state.siteId, mode }),
    });
    renderDash(data.dashboard || applyLocalGuardMode(state.dash, mode));
  } catch {
    renderDash(applyLocalGuardMode(state.dash, mode));
  }
}

function bindCustomerLightSlider() {
  const slider = $("sf-customer-lighting-duration");
  if (!slider || slider.dataset.bound === "1") return;
  slider.dataset.bound = "1";
  slider.addEventListener("input", () => {
    const sec = Number(slider.value) || 45;
    const val = $("sf-customer-lighting-duration-val");
    if (val) val.innerHTML = `${sec}<span class="sf-unit">秒</span>`;
    const hint = $("sf-customer-settings-pending");
    if (hint) {
      hint.textContent = "未保存の変更があります。確定すると保存されます";
    }
  });
}

let customerLightRules = null;

/** 天文は計算窓。手動入力の 18:00 では塗らない。 */
function customerLightSource(rules, modeOverride) {
  const mode =
    modeOverride ||
    (rules?.lightingScheduleMode === "astronomical"
      ? "astronomical"
      : "manual");
  return displayedLightWindowV1({
    lightingScheduleMode: mode,
    scheduleStart: rules?.scheduleStart,
    scheduleEnd: rules?.scheduleEnd,
    astroScheduleStart: rules?.astroPreview?.startHm,
    astroScheduleEnd: rules?.astroPreview?.endHm,
    deliveredScheduleStart: rules?.deliveredScheduleStart,
    deliveredScheduleEnd: rules?.deliveredScheduleEnd,
  });
}

function paintCustomerDayNight(rules, modeOverride) {
  const win = customerLightSource(rules, modeOverride);
  try {
    window.TislySecurityTimeRangeV1?.paintDayNightTiles?.(
      "sf-customer-daynight",
      "sf-customer-schedule-start",
      "sf-customer-schedule-end",
      win
    );
  } catch {
    /* 装飾のみ */
  }
  const note = $("sf-customer-light-note");
  if (!note) return;
  const overnight = win.start > win.end;
  const mark = overnight ? `翌${win.end}` : win.end;
  note.textContent = `夜間ライト ${win.start}〜${mark}／通知は 24 時間`;
}

function bindCustomerSchedule() {
  const start = $("sf-customer-schedule-start");
  const end = $("sf-customer-schedule-end");
  if (!start || start.dataset.bound === "1") return;
  start.dataset.bound = "1";
  if (end) end.dataset.bound = "1";
  const mark = () => {
    const hint = $("sf-customer-settings-pending");
    if (hint) {
      hint.textContent = "未保存の変更があります。確定すると保存されます";
    }
  };
  const paint = () => {
    const mode =
      customerLightRules?.lightingScheduleMode === "astronomical"
        ? "astronomical"
        : "manual";
    paintCustomerDayNight(
      {
        ...(customerLightRules || {}),
        scheduleStart: start.value,
        scheduleEnd: end?.value,
      },
      mode
    );
  };
  start.addEventListener("change", () => {
    paint();
    mark();
  });
  end?.addEventListener("change", () => {
    paint();
    mark();
  });
  $("sf-customer-astro")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-astro-mode]");
    if (!btn) return;
    const current = customerAstroFields();
    const nextMode = btn.getAttribute("data-astro-mode");
    window.TislyAstroScheduleUiV1?.paint("sf-customer", {
      mode: nextMode,
      label: $("sf-customer-astro-label")?.textContent || "",
      sunset: current.sunsetOffsetMin,
      sunrise: current.sunriseOffsetMin,
      startId: "sf-customer-schedule-start",
      endId: "sf-customer-schedule-end",
    });
    paintCustomerDayNight(customerLightRules, nextMode);
    saveCustomerSchedule(start.value, end?.value).catch(() => {});
  });
  $("sf-customer-astro-sunset")?.addEventListener("change", () => {
    saveCustomerSchedule(start.value, end?.value).catch(() => {});
  });
  $("sf-customer-astro-sunrise")?.addEventListener("change", () => {
    saveCustomerSchedule(start.value, end?.value).catch(() => {});
  });
  paint();
}

async function loadCustomerLightDuration() {
  if (isKeepRisingSecuritySite(state.siteId)) return;
  const homeSiteId = resolveHomeSiteId(state.siteId);
  try {
    const data = await fetchJson(
      `${HOME_API}/security-rules?siteId=${encodeURIComponent(homeSiteId)}`
    );
    const sec = data.rules?.lightingDurationSec ?? 45;
    const slider = $("sf-customer-lighting-duration");
    if (slider) slider.value = String(sec);
    const lightVal = $("sf-customer-lighting-duration-val");
    if (lightVal) lightVal.innerHTML = `${sec}<span class="sf-unit">秒</span>`;
    const start = $("sf-customer-schedule-start");
    const end = $("sf-customer-schedule-end");
    if (start && data.rules?.scheduleStart) {
      start.value = String(data.rules.scheduleStart).slice(0, 5);
    }
    if (end && data.rules?.scheduleEnd) {
      end.value = String(data.rules.scheduleEnd).slice(0, 5);
    }
    customerLightRules = data.rules || null;
    paintCustomerDayNight(customerLightRules);
    window.TislyAstroScheduleUiV1?.paint("sf-customer", {
      mode: data.rules?.lightingScheduleMode,
      label: data.rules?.astroPreview?.label || "",
      sunset: data.rules?.sunsetOffsetMin,
      sunrise: data.rules?.sunriseOffsetMin,
      startId: "sf-customer-schedule-start",
      endId: "sf-customer-schedule-end",
    });
  } catch {
    /* 未取得でもスライダーは操作可能 */
  }
}

async function saveCustomerLightDuration(sec) {
  if (isKeepRisingSecuritySite(state.siteId)) return;
  const homeSiteId = resolveHomeSiteId(state.siteId);
  if (isToyoshimaSecuritySite(state.siteId)) {
    await requestToyoshimaApi("PUT", "/security-rules", {
      siteId: "HOME-JP-TOYOSHIMA",
      actor: "customer-portal",
      lightingDurationSec: sec,
      di1DurationSec: sec,
    });
    return;
  }
  await fetchJson(`${HOME_API}/security-rules`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      siteId: homeSiteId,
      actor: "customer-portal",
      lightingDurationSec: sec,
      di1DurationSec: sec,
    }),
  });
}

function customerAstroFields() {
  return (
    window.TislyAstroScheduleUiV1?.read("sf-customer") || {
      lightingScheduleMode: "manual",
      sunsetOffsetMin: -15,
      sunriseOffsetMin: 15,
    }
  );
}

async function saveCustomerSchedule(scheduleStart, scheduleEnd) {
  if (isKeepRisingSecuritySite(state.siteId)) return;
  const homeSiteId = resolveHomeSiteId(state.siteId);
  const body = {
    siteId: isToyoshimaSecuritySite(state.siteId)
      ? "HOME-JP-TOYOSHIMA"
      : homeSiteId,
    actor: "customer-portal",
    scheduleStart: String(scheduleStart || "18:00").slice(0, 5),
    scheduleEnd: String(scheduleEnd || "06:00").slice(0, 5),
    ...customerAstroFields(),
  };
  if (isToyoshimaSecuritySite(state.siteId)) {
    const data = await requestToyoshimaApi("PUT", "/security-rules", body);
    customerLightRules = data?.rules || customerLightRules;
    paintCustomerAstro(data?.rules);
    paintCustomerDayNight(customerLightRules);
    return;
  }
  const data = await fetchJson(`${HOME_API}/security-rules`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      siteId: homeSiteId,
      actor: "customer-portal",
      scheduleStart: String(scheduleStart || "18:00").slice(0, 5),
      scheduleEnd: String(scheduleEnd || "06:00").slice(0, 5),
      ...customerAstroFields(),
    }),
  });
  paintCustomerAstro(data?.rules);
  paintCustomerDayNight(data?.rules);
}

function paintCustomerAstro(rules) {
  if (!rules) return;
  customerLightRules = rules;
  window.TislyAstroScheduleUiV1?.paint("sf-customer", {
    mode: rules.lightingScheduleMode,
    label: rules.astroPreview?.label || "",
    sunset: rules.sunsetOffsetMin,
    sunrise: rules.sunriseOffsetMin,
    startId: "sf-customer-schedule-start",
    endId: "sf-customer-schedule-end",
  });
}

async function commitCustomerDailySettings() {
  if (isKeepRisingSecuritySite(state.siteId)) return;
  const sec = Number($("sf-customer-lighting-duration")?.value) || 45;
  const start = $("sf-customer-schedule-start")?.value || "18:00";
  const end = $("sf-customer-schedule-end")?.value || "06:00";
  const homeSiteId = isToyoshimaSecuritySite(state.siteId)
    ? "HOME-JP-TOYOSHIMA"
    : resolveHomeSiteId(state.siteId);
  const body = {
    siteId: homeSiteId,
    actor: "customer-portal",
    lightingDurationSec: sec,
    di1DurationSec: sec,
    scheduleStart: String(start).slice(0, 5),
    scheduleEnd: String(end).slice(0, 5),
    ...customerAstroFields(),
  };
  if (isToyoshimaSecuritySite(state.siteId)) {
    const data = await requestToyoshimaApi("PUT", "/security-rules", body);
    customerLightRules = data?.rules || customerLightRules;
    paintCustomerDayNight(customerLightRules);
  } else {
    await fetchJson(`${HOME_API}/security-rules`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }
  const hint = $("sf-customer-settings-pending");
  if (hint) {
    hint.textContent = "変更は「設定変更を確定する（保存）」を押すまで反映されません";
  }
  flashStatusToast("設定変更を保存しました");
}

function bindCustomerManualLights() {
  if (window.__TISLY_SF_CUST_LIGHTS) return;
  window.__TISLY_SF_CUST_LIGHTS = true;
  document.addEventListener("click", async (e) => {
    const commit = e.target.closest?.("#sf-customer-commit-settings");
    if (commit) {
      e.preventDefault();
      commit.disabled = true;
      try {
        await commitCustomerDailySettings();
      } catch (err) {
        flashStatusToast(err.message || "設定の保存に失敗しました");
      } finally {
        commit.disabled = false;
      }
      return;
    }
    const btn = e.target.closest?.("[data-sf-manual-light]");
    if (!btn || btn.disabled) return;
    const action = btn.getAttribute("data-sf-manual-light");
    if (!action) return;
    e.preventDefault();
    btn.disabled = true;
    try {
      const toyoshima = isToyoshimaSecuritySite(state.siteId);
      if (action === "bulk_lights_on" || action === "bulk_lights_off") {
        const payload = {
          siteId: toyoshima ? "HOME-JP-TOYOSHIMA" : resolveHomeSiteId(state.siteId),
          action: action === "bulk_lights_on" ? "on" : "off",
          actor: "customer-portal",
        };
        if (toyoshima) {
          await requestToyoshimaApi("POST", "/toyoshima/bulk-lights", payload);
        } else {
          await fetchJson(`${HOME_API}/toyoshima/bulk-lights`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
        }
      } else if (toyoshima) {
        await requestToyoshimaApi("POST", "/toyoshima/control", {
          siteId: "HOME-JP-TOYOSHIMA",
          building: "main",
          action,
          actor: "customer-portal",
        });
      } else {
        await fetchJson(`${HOME_API}/toyoshima/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            building: "main",
            action,
            actor: "customer-portal",
          }),
        });
      }
      flashStatusToast("防犯ライトを操作しました");
    } catch (err) {
      flashStatusToast(err.message || "点灯に失敗しました");
    } finally {
      btn.disabled = false;
    }
  });
}

function bindCustomerCamera() {
  /* 委譲クリックで Guard Viewer を起動 */
  bindGuardViewerLaunchersV1();
}

/** ヘッダー／カード共通 · 最新状態トースト */
function flashStatusToast(message) {
  showViewportToast("sf-status-toast", "ts-toast", message, 2800);
}

async function refreshCustomerStatus(btn) {
  if (!btn) return;
  btn.disabled = true;
  btn.classList.add("is-spinning");
  try {
    if (isToyoshimaSecuritySite(state.siteId)) {
      await fetchToyoshimaStatus({ force: true });
      await loadToyoshimaDashboard({ forceHealthSync: true });
    } else if (isItabashiSecuritySite(state.siteId)) {
      const status = await fetchItabashiStatus({ force: true });
      paintItabashiAssureCard(status);
      await loadDash();
    } else if (isKeepRisingSecuritySite(state.siteId)) {
      const res = await fetch(
        `/api/home/v1/keeprising/status?t=${Date.now()}&_fresh=${Date.now()}`,
        {
          cache: "no-store",
          headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
        }
      );
      const status = await res.json().catch(() => ({}));
      paintCustomerAssureCardV1({
        ...status,
        isHardwareOnline:
          status.online === true || status.isHardwareOnline === true,
      });
      await loadDash({ force: true });
    } else {
      await loadDash({ force: true });
    }
    flashStatusToast("最新の接続状態を取得しました");
  } catch (err) {
    console.warn("[security-customer] refresh", err);
    flashStatusToast("状態の取得に失敗しました");
  } finally {
    btn.classList.remove("is-spinning");
    btn.disabled = false;
  }
}

/**
 * 上部タブ（家のようす / お知らせ / 履歴）
 * light-v1 の CTRL_BOUND とは独立して結線する
 */
function bindCustomerPaneTabs() {
  if (window.__TISLY_SF_TABS_BOUND) return;
  window.__TISLY_SF_TABS_BOUND = true;
  const nav = document.querySelector(".sf-mobile-tabs");
  if (!nav) return;
  nav.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-pane]");
    if (!btn || !nav.contains(btn)) return;
    e.preventDefault();
    state.pane = btn.getAttribute("data-pane") || "alert";
    window.__TISLY_TS_PANE_USER = true;
    document
      .querySelectorAll(".sf-mobile-tabs button")
      .forEach((b) => b.classList.toggle("is-on", b === btn));
    document.body.setAttribute("data-pane", state.pane);
    const toyoshimaUi =
      isToyoshimaSecuritySite(state.siteId) ||
      document.body.classList.contains("is-toyoshima") ||
      $("ts-dashboard-root")?.dataset?.mounted === "1";
    if (toyoshimaUi) {
      setToyoshimaCustomerPane(state.pane, { fetchNotify: true });
      return;
    }
    const target = document.querySelector(
      `.sf-soc-shell [data-pane="${state.pane}"]`
    );
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function bind() {
  bindCustomerLightSlider();
  bindCustomerSchedule();
  bindCustomerManualLights();
  bindCustomerCamera();
  bindCustomerPaneTabs();
  window.__TISLY_CUSTOMER_FORCE_REDRAW = () => {
    refreshCustomerStatus($("sf-customer-assure-refresh")).catch(() => {});
  };
  document.addEventListener("tisly-sf-floor", (e) => {
    const id = e.detail?.id;
    if (id) state.floorId = id;
  });
  dropCustomerSiteSelect();

  if (window.__TISLY_SF_CTRL_BOUND) return;
  window.__TISLY_SF_CTRL_BOUND = true;
  $("sf-floor-tabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-floor]");
    if (!btn || btn.disabled) return;
    state.floorId = btn.getAttribute("data-floor");
    if (state.dash) renderDash(state.dash);
  });
  $("sf-modes")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mode]");
    if (!btn) return;
    if (isToyoshimaSecuritySite(state.siteId)) {
      e.preventDefault();
      e.stopPropagation();
    }
    setMode(btn.getAttribute("data-mode")).catch(() => {});
  });
  bindSecurityHistoryModalV1();
}

function setTenantResolving(on, profileName) {
  document.body.classList.toggle("is-resolving-tenant", !!on);
  const skel = $("sf-tenant-skeleton");
  if (skel) {
    skel.setAttribute("aria-busy", on ? "true" : "false");
  }
  const msg = $("sf-tenant-skeleton-msg");
  if (msg && on) {
    const name =
      profileName ||
      customerSiteTitle(loadTenantProfile()?.displayName || "");
    msg.textContent = name
      ? `${name}の安心ステータスを確認中...`
      : "安心ステータスを確認中...";
  }
}

function revealTenantUi() {
  document.body.classList.remove("is-resolving-tenant");
  const skel = $("sf-tenant-skeleton");
  if (skel) skel.setAttribute("aria-busy", "false");
  markSecurityUiReady();
}

async function initTenantSecurity() {
  if (!requireCustomerSession()) return false;
  if (!isLoggedIn()) return false;
  await refreshTenantProfile();
  const siteId = resolveSecuritySiteId();
  if (!siteId) {
    console.warn("[security-customer] tenant site missing", getCustomerCode());
    return false;
  }
  state.tenantReady = true;
  state.tenantSiteId = siteId;
  state.layoutSiteId = null;
  state.locked = true;
  return true;
}

async function boot() {
  bootNvrSnapshotUiV1();
  dropCustomerSiteSelect();
  setTenantResolving(true);
  await forceRefreshOnDeployedCommit();
  await ensureSecurityServiceWorker();
  bind();
  document.body.setAttribute("data-pane", state.pane || "alert");
  const tenantOk = await initTenantSecurity();
  if (!tenantOk) return;
  const profile = loadTenantProfile();
  setTenantResolving(true, customerSiteTitle(profile?.displayName || ""));
  await loadTenantSites();
  applySiteLayout(true);
  syncCustomerHeaderTitle();
  if (isToyoshimaSecuritySite(state.siteId)) {
    await loadToyoshimaDashboard({ forceHealthSync: true });
  } else {
    await loadDash();
    await loadCustomerLightDuration();
  }
  startAlarmPolling();
  revealTenantUi();
}

boot().catch((err) => {
  bootFallback();
  revealTenantUi();
  console.warn("[security-customer] boot", err);
});
