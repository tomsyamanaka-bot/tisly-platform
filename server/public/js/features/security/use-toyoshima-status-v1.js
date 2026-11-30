/**
 * 豊島邸ステータス SSOT フック
 * /customer と /app が同じ API を読む
 * cache: no-store と ?t= で強制再取得
 */

import { tislyCustomerUpdateStatusLabel } from "../../tisly-release-version-v1.js";
import {
  HEARTBEAT_UI_ONLINE_MS,
  isHeartbeatUiOnline,
} from "./heartbeat-ui-online-v1.js";
import { paintStaffOnlinePill } from "./staff-online-pill-v1.js";

export const TOYOSHIMA_STATUS_PATH =
  "/api/home/v1/toyoshima/status";
export const TOYOSHIMA_DASHBOARD_PATH =
  "/api/home/v1/toyoshima/dashboard";
export const TOYOSHIMA_SEC_ID = "SEC-JP-TOYOSHIMA-001";
/** タブ間の即時同期チャネル名 */
export const TOYOSHIMA_STATUS_CHANNEL =
  "tisly-toyoshima-hw-status-v1";
/** 警戒・点灯秒・通知・手動ライトのタブ間同期 */
export const TOYOSHIMA_RULES_CHANNEL =
  "tisly-toyoshima-rules-v1";

/** 画面の死活は、最終心拍から11分未満だけを正常にする */
export const HB_UI_ONLINE_MS = HEARTBEAT_UI_ONLINE_MS;

export const NO_STORE_FETCH = {
  cache: "no-store",
  headers: {
    "Cache-Control": "no-store",
    Pragma: "no-cache",
  },
};

/**
 * キャッシュを迂回する URL を作る
 * t と _fresh を毎回付け直す
 */
export function bustCacheUrl(path, extra = {}) {
  const qs = new URLSearchParams();
  const t = String(Date.now());
  qs.set("t", t);
  qs.set("_fresh", t);
  Object.entries(extra || {}).forEach(([key, value]) => {
    if (value == null || value === "") return;
    qs.set(key, String(value));
  });
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${qs.toString()}`;
}

export function isToyoshimaHeartbeatOnline(iso, now = Date.now()) {
  return isHeartbeatUiOnline(iso, now);
}

/**
 * ヘッダー／カード共通の死活判定
 * lastHeartbeatAt のみを見る
 */
export function isHardwareOnline(iso, now = Date.now()) {
  return isToyoshimaHeartbeatOnline(iso, now);
}

function emptyStatus() {
  return {
    ok: false,
    ssot: "toyoshima-commHealth",
    lastHeartbeatAt: null,
    lastHeartbeatLabelJst: "未受信",
    confirmLabelJst: "—",
    uiOnline: false,
    isHardwareOnline: false,
    customerOnline: "🔴 オフライン（通信途絶）",
    operatorOnline: "🔴 オフライン（通信途絶）",
    onlineSummary: "🔴 オフライン（通信途絶）",
    boardTempC: null,
    boardTempLabel: "正常監視中",
    boardTempLevel: "normal",
    firmwareVersion: null,
    firmwareServerVersion: null,
    firmwareLatest: true,
    firmwareLabel: "―",
    devices: [],
  };
}

export function formatFirmwareCustomerLabel(running) {
  const raw = String(running ?? "").trim();
  if (!raw) return "―";
  return /^v/i.test(raw) ? raw : `v${raw}`;
}

function paintFirmwareEls(status) {
  const run =
    status.firmwareVersion || status.runningVersion || null;
  const latest = status.firmwareLatest === true;
  const customerText = tislyCustomerUpdateStatusLabel(latest);
  const fwEl = document.getElementById("ts-assure-fw");
  if (fwEl && document.body.classList.contains("sf-customer")) {
    fwEl.textContent = customerText;
  }
  const cvFw = document.getElementById("cv-firmware-val");
  if (cvFw) cvFw.textContent = customerText;
  const badge = document.getElementById("ts-assure-fw-badge");
  if (badge) badge.hidden = true;
  const cvBadge = document.getElementById("cv-firmware-badge");
  if (cvBadge) cvBadge.hidden = true;
  /* 社内OTAカードの実機版は
   * 配信APIの表示を上書きしない */
  if (run) {
    const painted = formatFirmwareCustomerLabel(run);
    const op = document.getElementById("ts-ota-running");
    if (op) op.textContent = painted;
  }
}

function paintTempEl(el, status, customerView) {
  if (!el) return;
  const level = customerView
    ? status.customerBoardTempLevel || "normal"
    : status.boardTempLevel || "normal";
  const emoji =
    level === "warning" ? "🔴" : level === "caution" ? "🟡" : "🟢";
  const c = status.boardTempC;
  const hasTemp = typeof c === "number" && Number.isFinite(c);
  const label = customerView
    ? status.customerBoardTempLabel ||
      (hasTemp ? `${Number(c).toFixed(1)}℃（適温・正常）` : "正常監視中")
    : hasTemp
      ? status.boardTempLabel || `${Number(c).toFixed(1)}℃`
      : status.boardTempLabel || "正常監視中";
  el.textContent = `${emoji} ${label}`;
  el.classList.remove("is-normal", "is-caution", "is-warning");
  el.classList.add(`is-${level}`);
}

/**
 * ヘッダー丸バッジと通信カードを
 * 同一 isHardwareOnline で再描画する
 */
export function applyToyoshimaHardwareStatus(status) {
  if (!status) return;
  const online = !!status.isHardwareOnline;
  const cardOnline = online
    ? status.customerOnline ||
      status.operatorOnline ||
      "🟢 正常稼働中（オンライン）"
    : "🔴 オフライン（通信途絶）";
  const operatorOnline = online
    ? status.operatorOnline || cardOnline
    : "🔴 オフライン（通信途絶）";

  const pill = document.getElementById("sf-online");
  paintStaffOnlinePill(pill, {
    online,
    confirmed: online || !!status.lastHeartbeatAt,
  });

  const operatorEl = document.getElementById("ts-online-val");
  if (operatorEl) {
    operatorEl.textContent = operatorOnline;
    operatorEl.classList.toggle("is-offline", !online);
  }

  const assureEl = document.getElementById("ts-assure-online");
  if (assureEl) {
    assureEl.textContent = cardOnline;
    assureEl.classList.toggle("is-offline", !online);
  }

  const hbEl = document.getElementById("ts-heartbeat-val");
  if (hbEl) {
    hbEl.textContent = online
      ? status.lastHeartbeatLabelJst || "—"
      : status.lastHeartbeatAt
        ? status.lastHeartbeatLabelJst || "—"
        : "未受信";
  }

  const confirmEl = document.getElementById("ts-assure-confirm");
  if (confirmEl) {
    confirmEl.textContent = status.confirmLabelJst || "—";
  }

  paintTempEl(document.getElementById("ts-board-temp-val"), status, false);
  paintTempEl(document.getElementById("ts-assure-temp"), status, true);
  paintFirmwareEls(status);

  const big = document.getElementById("cv-status-big");
  if (big) big.textContent = cardOnline;
  const last = document.getElementById("cv-last-checked");
  if (last) {
    const time = status.confirmLabelJst || "—";
    last.textContent = `最終確認：${time}`;
  }
}

export function broadcastToyoshimaStatus(status) {
  if (!status || typeof BroadcastChannel !== "function") return;
  try {
    const ch = new BroadcastChannel(TOYOSHIMA_STATUS_CHANNEL);
    ch.postMessage({ type: "hw-status", status });
    ch.close();
  } catch {
    /* 非対応ブラウザはポーリングに任せる */
  }
}

export function broadcastToyoshimaRulesChanged(reason) {
  if (typeof BroadcastChannel !== "function") return;
  try {
    const ch = new BroadcastChannel(TOYOSHIMA_RULES_CHANNEL);
    ch.postMessage({
      type: "rules-changed",
      at: Date.now(),
      reason: reason || "rules",
    });
    ch.close();
  } catch {
    /* 非対応ブラウザは 1.5 秒ポーリングに任せる */
  }
}

export function subscribeToyoshimaRules(onChange) {
  if (typeof BroadcastChannel !== "function") return () => {};
  try {
    const ch = new BroadcastChannel(TOYOSHIMA_RULES_CHANNEL);
    ch.onmessage = (ev) => {
      const msg = ev?.data;
      if (msg?.type !== "rules-changed") return;
      if (typeof onChange === "function") onChange(msg);
    };
    return () => {
      try {
        ch.close();
      } catch {
        /* close 失敗は無視 */
      }
    };
  } catch {
    return () => {};
  }
}

export function subscribeToyoshimaStatus(onStatus) {
  if (typeof BroadcastChannel !== "function") {
    return () => {};
  }
  try {
    const ch = new BroadcastChannel(TOYOSHIMA_STATUS_CHANNEL);
    ch.onmessage = (ev) => {
      const msg = ev?.data;
      if (msg?.type !== "hw-status" || !msg.status) return;
      if (typeof onStatus === "function") onStatus(msg.status);
    };
    return () => {
      try {
        ch.close();
      } catch {
        /* close 失敗は無視 */
      }
    };
  } catch {
    return () => {};
  }
}

function normalizeStatus(data) {
  const lastHeartbeatAt = data.lastHeartbeatAt || null;
  /* 上部バッジは、最終心拍の11分判定だけを使う */
  const hardwareOnline = isHardwareOnline(lastHeartbeatAt);
  return {
    ok: true,
    ssot: data.ssot || "toyoshima-commHealth",
    lastHeartbeatAt,
    lastHeartbeatLabelJst:
      data.lastHeartbeatLabelJst ||
      (lastHeartbeatAt ? String(lastHeartbeatAt) : "未受信"),
    confirmLabelJst: data.confirmLabelJst || "—",
    uiOnline: hardwareOnline,
    isHardwareOnline: hardwareOnline,
    customerOnline: hardwareOnline
      ? data.customerOnline || "🟢 正常稼働中（オンライン）"
      : "🔴 オフライン（通信途絶）",
    operatorOnline: hardwareOnline
      ? data.operatorOnline || "🟢 正常稼働中（オンライン）"
      : "🔴 オフライン（通信途絶）",
    onlineSummary: hardwareOnline
      ? data.onlineSummary || "🟢 正常稼働中（オンライン）"
      : "🔴 オフライン（通信途絶）",
    boardTempC: data.boardTempC ?? null,
    boardTempLabel: data.boardTempLabel || "正常監視中",
    boardTempLevel: data.boardTempLevel || "normal",
    firmwareVersion: data.firmwareVersion || data.runningVersion || null,
    firmwareServerVersion:
      data.firmwareServerVersion || data.serverVersion || null,
    firmwareLatest: data.firmwareLatest === true,
    firmwareLabel:
      data.firmwareLabel ||
      formatFirmwareCustomerLabel(
        data.firmwareVersion || data.runningVersion
      ),
    devices: (Array.isArray(data.devices) ? data.devices : []).filter((row) => {
      if (!document.body?.classList?.contains("sf-customer")) return true;
      return row?.presence !== "planned";
    }),
  };
}

/**
 * 実機 HB が更新したステートを取得
 * lastCommAt など別キーは使わない
 */
export async function fetchToyoshimaStatus(opts = {}) {
  const extra = {
    siteId: opts.siteId || TOYOSHIMA_SEC_ID,
  };
  if (opts.force) extra.forceSync = "1";
  const url = bustCacheUrl(TOYOSHIMA_STATUS_PATH, extra);
  const res = await fetch(url, { ...NO_STORE_FETCH });
  const data = await res.json().catch(() => ({}));
  if (!data?.ok) {
    const empty = {
      ...emptyStatus(),
      error: data?.error || "状態の取得に失敗しました",
    };
    if (opts.apply !== false) applyToyoshimaHardwareStatus(empty);
    return empty;
  }
  const status = normalizeStatus(data);
  if (opts.apply !== false) applyToyoshimaHardwareStatus(status);
  if (opts.force) broadcastToyoshimaStatus(status);
  return status;
}

/** ダッシュボード本体も同じ no-store 規則で取る */
export async function fetchToyoshimaDashboard(opts = {}) {
  const extra = {
    siteId: opts.siteId || TOYOSHIMA_SEC_ID,
  };
  if (opts.force) extra.forceSync = "1";
  const url = bustCacheUrl(TOYOSHIMA_DASHBOARD_PATH, extra);
  const res = await fetch(url, { ...NO_STORE_FETCH });
  const data = await res.json().catch(() => ({}));
  return data;
}

/**
 * /customer と /app 共通の購読フック
 * refresh() でキャッシュを破棄して再取得
 */
export function useToyoshimaStatus(onUpdate) {
  let timer = null;
  let last = emptyStatus();
  let unsubscribe = () => {};

  async function refresh(force = true) {
    const data = await fetchToyoshimaStatus({ force });
    last = data;
    if (typeof onUpdate === "function") onUpdate(data);
    return data;
  }

  function start(intervalMs = 1500) {
    stop();
    const ms = Number(intervalMs) > 0 ? Number(intervalMs) : 1500;
    timer = setInterval(() => {
      refresh(false).catch(() => {});
    }, ms);
    unsubscribe = subscribeToyoshimaStatus((status) => {
      last = { ...last, ...status };
      applyToyoshimaHardwareStatus(last);
      if (typeof onUpdate === "function") onUpdate(last);
    });
    refresh(true).catch(() => {});
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    unsubscribe();
    unsubscribe = () => {};
  }

  function getLast() {
    return last;
  }

  return { refresh, start, stop, getLast };
}

export { emptyStatus as emptyToyoshimaStatus };
