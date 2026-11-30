/**
 * 板橋自宅 通信ステータス SSOT
 * 豊島邸と同じカード項目を返す。
 * 既存 DI/DO・顧客配列は変更しない。
 */

import { HOME_ITABASHI_LIVE_SITE_ID_V1 } from "./home-sites-v1.js";
import {
  TISLY_HEARTBEAT_OFFLINE_MS_V1,
  TISLY_HEARTBEAT_UI_ONLINE_MS_V1,
  buildHeartbeatCommLossPushBodyV1,
  buildHeartbeatCommLossPushTitleV1,
  isHeartbeatOnlineV1,
} from "./home-heartbeat-standard-v1.js";
import { applyDeviceHealthV1 } from "./home-device-health-apply-v1.js";
import { observeChatterProtectSampleV1 } from "./home-chatter-protect-v1.js";
import { applyCabinetTempV1 } from "./home-ops-safety-apply-v1.js";
import {
  isMaintenanceActiveV1,
  takeMaintenanceHoldLogV1,
} from "./home-ops-safety-v1.js";
import { siteAllowsLiveWatchV1 } from "./site-lifecycle-v1.js";
import {
  getToyoshimaOpsConfigV1,
  updateToyoshimaOpsConfigV1,
} from "./home-toyoshima-ops-config-v1.js";
import {
  loadToyoshimaHeartbeatStoreV1,
  saveToyoshimaHeartbeatStoreV1,
  type ToyoshimaHeartbeatStoreV1,
} from "./home-toyoshima-heartbeat-store-v1.js";
import { getHeartbeatDebugSnapshot } from "../remote-test/remote-test-state.js";
import {
  deliverCommRecoveryV1,
  noteCommOfflineV1,
  resetCommRecoveryForTestV1,
} from "./home-comm-recovery-v1.js";
import { getTislyOtaVersionV1 } from "../firmware/tisly-rp2350-ota-v1.js";
import { sendWebPush } from "../notification/channels/web-push.js";
import { recordSystemLogV1 } from "./home-system-log-v1.js";
import {
  evaluateShellyHeartbeatGapV1,
  resetShellyOutageRetriesV1,
} from "./home-shelly-failsafe-v1.js";
import {
  buildBoardTempEmergencyPushV1,
  buildBoardTempTomsPushV1,
  customerBoardTempLevelV1,
  formatCustomerBoardTempLabelV1,
  nextBoardTempAlertLatchesV1,
} from "./home-board-temp-alert-v1.js";

export const ITABASHI_COMM_SSOT_ID_V1 = "itabashi-commHealth";
export const ITABASHI_BOARD_TEMP_CAUTION_C_V1 = 45;
export const ITABASHI_BOARD_TEMP_WARN_C_V1 = 60;
export const ITABASHI_RP2350_MAIN_ID_V1 = "rp2350-itabashi-main-01";

const itabashiTempLatches = {
  tomsNotified: false,
  emergencyNotified: false,
};

async function processItabashiBoardTempAlertV1(
  boardTempC: number | null
): Promise<void> {
  if (boardTempC == null) return;
  const next = nextBoardTempAlertLatchesV1(boardTempC, itabashiTempLatches);
  itabashiTempLatches.tomsNotified = next.tomsNotified;
  itabashiTempLatches.emergencyNotified = next.emergencyNotified;
  if (next.fireEmergency) {
    const msg = buildBoardTempEmergencyPushV1("板橋自宅");
    recordSystemLogV1({
      siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      category: "sensor_alert",
      message: msg.title,
      detail: { boardTempC, audience: "all" },
      actor: "rp2350",
    });
    try {
      await sendWebPush({
        title: msg.title,
        body: msg.body,
        eventType: msg.eventType,
        deviceId: HOME_ITABASHI_LIVE_SITE_ID_V1,
        url: "/customer/security",
      });
    } catch (err) {
      console.error("Push Send Error:", err);
    }
    return;
  }
  if (next.fireToms) {
    const msg = buildBoardTempTomsPushV1("板橋自宅");
    recordSystemLogV1({
      siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      category: "sensor_alert",
      message: msg.title,
      detail: { boardTempC, audience: "toms" },
      actor: "rp2350",
    });
    try {
      await sendWebPush({
        title: msg.title,
        body: msg.body,
        eventType: msg.eventType,
        deviceId: HOME_ITABASHI_LIVE_SITE_ID_V1,
        url: "/app/security",
        audience: "toms",
      });
    } catch (err) {
      console.error("Push Send Error:", err);
    }
  }
}

export interface ItabashiStatusSsotV1 {
  ok: true;
  ssot: typeof ITABASHI_COMM_SSOT_ID_V1;
  siteId: string;
  lastHeartbeatAt: string | null;
  lastHeartbeatLabelJst: string;
  confirmLabelJst: string;
  uiOnline: boolean;
  isHardwareOnline: boolean;
  customerOnline: string;
  operatorOnline: string;
  onlineSummary: string;
  boardTempC: number | null;
  boardTempLabel: string;
  boardTempLevel: "normal" | "caution" | "warning";
  customerBoardTempLabel: string;
  customerBoardTempLevel: "normal" | "caution" | "warning";
  firmwareVersion: string | null;
  firmwareServerVersion: string;
  firmwareLatest: boolean;
  firmwareLabel: string;
  heartbeatWatchEnabled: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function parseBoardTempC(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < -40 || n > 125) return null;
  return Math.round(n * 10) / 10;
}

function boardTempLevelV1(
  c: number
): "normal" | "caution" | "warning" {
  if (c >= ITABASHI_BOARD_TEMP_WARN_C_V1) return "warning";
  if (c >= ITABASHI_BOARD_TEMP_CAUTION_C_V1) return "caution";
  return "normal";
}

function formatFirmwareLabelV1(running: string | null): string {
  const raw = String(running ?? "").trim();
  if (!raw) return "―";
  return /^v/i.test(raw) ? raw : `v${raw}`;
}

function formatBoardTempLabelV1(c: number | null): string {
  /* 未取得は数値を出さず取得中と書く */
  if (c == null || Number.isNaN(c)) return "―（取得中）";
  const level = boardTempLevelV1(c);
  const suffix =
    level === "warning"
      ? "（警告）"
      : level === "caution"
        ? "（注意）"
        : "（適温・正常）";
  return `${c.toFixed(1)}℃${suffix}`;
}

function formatJstCommTimeV1(iso: string | null): string {
  if (!iso) return "未受信";
  try {
    return new Date(iso).toLocaleString("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return "未受信";
  }
}

function formatJstConfirmTimeV1(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "—";
  }
}

function emptyStore(): ToyoshimaHeartbeatStoreV1 {
  return {
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    main: {
      lastHeartbeatAt: null,
      lastCommAt: null,
      boardTempC: null,
    },
    detached: {
      lastHeartbeatAt: null,
      lastCommAt: null,
      boardTempC: null,
    },
    updatedAt: nowIso(),
  };
}

function loadStore(): ToyoshimaHeartbeatStoreV1 {
  const existing = loadToyoshimaHeartbeatStoreV1(
    HOME_ITABASHI_LIVE_SITE_ID_V1
  );
  if (existing) return existing;
  /* 初回のみ remote-test 直近を取り込む
   * 既存の板橋行は上書きしない */
  return hydrateFromRemoteTestIfEmpty(emptyStore());
}

/**
 * remote-test の直近 HB を初回だけ取り込む
 * 既存の板橋行は上書きしない
 */
function hydrateFromRemoteTestIfEmpty(
  store: ToyoshimaHeartbeatStoreV1
): ToyoshimaHeartbeatStoreV1 {
  if (store.main.lastHeartbeatAt) return store;
  const snap = getHeartbeatDebugSnapshot();
  if (!snap.lastHeartbeatAt) return store;
  const body =
    snap.heartbeatBody && typeof snap.heartbeatBody === "object"
      ? (snap.heartbeatBody as Record<string, unknown>)
      : {};
  const temp = parseBoardTempC(body.board_temp ?? body.boardTemp);
  const next: ToyoshimaHeartbeatStoreV1 = {
    ...store,
    main: {
      lastHeartbeatAt: snap.lastHeartbeatAt,
      lastCommAt: snap.lastHeartbeatAt,
      boardTempC: temp ?? store.main.boardTempC,
    },
    updatedAt: nowIso(),
  };
  saveToyoshimaHeartbeatStoreV1(next);
  return next;
}

function buildFirmwareSsotV1(): {
  firmwareVersion: string | null;
  firmwareServerVersion: string;
  firmwareLatest: boolean;
  firmwareLabel: string;
} {
  try {
    const ota = getTislyOtaVersionV1({ siteKey: "itabashi" });
    const running = ota.runningVersion || null;
    const server = ota.version || "1.6.12";
    const latest = !ota.has_ota_update && !ota.update_required;
    return {
      firmwareVersion: running,
      firmwareServerVersion: server,
      firmwareLatest: latest,
      firmwareLabel: formatFirmwareLabelV1(running),
    };
  } catch {
    return {
      firmwareVersion: null,
      firmwareServerVersion: "1.0.0",
      firmwareLatest: false,
      firmwareLabel: "―",
    };
  }
}

/** 最終心拍と温度だけ。OTA の予約は変えない。 */
export function readItabashiHeartbeatV1(): {
  lastHeartbeatAt: string | null;
  boardTempC: number | null;
} {
  const store = loadStore();
  return {
    lastHeartbeatAt: store.main.lastHeartbeatAt,
    boardTempC: store.main.boardTempC,
  };
}

/** 板橋自宅の通信ステータス単一ソース */
export function buildItabashiStatusSsotV1(
  nowMs: number = Date.now()
): ItabashiStatusSsotV1 {
  const store = loadStore();
  const lastHeartbeatAt = store.main.lastHeartbeatAt;
  const boardTempC = store.main.boardTempC;
  const uiOnline = isHeartbeatOnlineV1(
    lastHeartbeatAt,
    nowMs,
    TISLY_HEARTBEAT_UI_ONLINE_MS_V1
  );
  const onlineLabel = uiOnline
    ? "🟢 正常稼働中（オンライン）"
    : "🔴 通信途絶";
  const fw = buildFirmwareSsotV1();
  const watch = getToyoshimaOpsConfigV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
  return {
    ok: true,
    ssot: ITABASHI_COMM_SSOT_ID_V1,
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    lastHeartbeatAt,
    lastHeartbeatLabelJst: formatJstCommTimeV1(lastHeartbeatAt),
    confirmLabelJst: formatJstConfirmTimeV1(lastHeartbeatAt),
    uiOnline,
    isHardwareOnline: uiOnline,
    customerOnline: uiOnline
      ? "🟢 正常稼働中（オンライン）"
      : "🔴 オフライン（通信途絶）",
    operatorOnline: onlineLabel,
    onlineSummary: onlineLabel,
    boardTempC,
    boardTempLabel: formatBoardTempLabelV1(boardTempC),
    boardTempLevel:
      boardTempC != null ? boardTempLevelV1(boardTempC) : "normal",
    customerBoardTempLabel: formatCustomerBoardTempLabelV1(
      boardTempC,
      "―（取得中）"
    ),
    customerBoardTempLevel: customerBoardTempLevelV1(boardTempC),
    firmwareVersion: fw.firmwareVersion,
    firmwareServerVersion: fw.firmwareServerVersion,
    firmwareLatest: fw.firmwareLatest,
    firmwareLabel: fw.firmwareLabel,
    heartbeatWatchEnabled: watch.heartbeatWatchEnabled !== false,
  };
}

/** 実機 / 疑似ハートビートを追記（既存行は消さない） */
export function recordItabashiHeartbeatV1(input?: {
  boardTemp?: unknown;
  deviceId?: string;
  uptimeSec?: unknown;
  resetReason?: unknown;
  doLimitCuts?: unknown;
  disconnectSec?: unknown;
  inputStates?: unknown;
}): ItabashiStatusSsotV1 {
  const at = nowIso();
  void deliverCommRecoveryV1({
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    deviceKey: "main",
    siteName: "板橋自宅",
    maintenance: isMaintenanceActiveV1(HOME_ITABASHI_LIVE_SITE_ID_V1),
  });
  const store = loadStore();
  const temp = parseBoardTempC(input?.boardTemp);
  const next: ToyoshimaHeartbeatStoreV1 = {
    ...store,
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    main: {
      lastHeartbeatAt: at,
      lastCommAt: at,
      boardTempC: temp ?? store.main.boardTempC,
    },
    updatedAt: at,
  };
  saveToyoshimaHeartbeatStoreV1(next);
  void processItabashiBoardTempAlertV1(temp);
  void applyCabinetTempV1({
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    siteName: "板橋自宅",
    tempC: temp,
  });
  void applyDeviceHealthV1({
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    uptimeSec: input?.uptimeSec,
    resetReason: input?.resetReason,
    doLimitCuts: input?.doLimitCuts,
    disconnectSec: input?.disconnectSec,
  });
  try {
    observeChatterProtectSampleV1({
      siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      uptimeSec: input?.uptimeSec,
      resetReason: input?.resetReason,
      inputStates: input?.inputStates,
    });
  } catch (err) {
    console.error(
      "[chatter-protect] itabashi",
      err instanceof Error ? err.message : err
    );
  }
  return buildItabashiStatusSsotV1();
}

let itabashiLossNotified = false;

/** 5分途絶の通知。点検中は送らず、期限後に戻す。 */
export async function runItabashiHeartbeatWatchdogV1(): Promise<void> {
  if (!siteAllowsLiveWatchV1(HOME_ITABASHI_LIVE_SITE_ID_V1)) return;
  const status = buildItabashiStatusSsotV1();
  if (status.heartbeatWatchEnabled === false) return;
  if (!status.lastHeartbeatAt) return;
  const online = isHeartbeatOnlineV1(
    status.lastHeartbeatAt,
    Date.now(),
    TISLY_HEARTBEAT_OFFLINE_MS_V1
  );
  if (online) {
    itabashiLossNotified = false;
    resetShellyOutageRetriesV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
    return;
  }
  if (isMaintenanceActiveV1(HOME_ITABASHI_LIVE_SITE_ID_V1)) {
    noteCommOfflineV1(HOME_ITABASHI_LIVE_SITE_ID_V1, "main", Date.now(), false);
    if (takeMaintenanceHoldLogV1(HOME_ITABASHI_LIVE_SITE_ID_V1, "comm")) {
      recordSystemLogV1({
        siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
        category: "rp2350_comm",
        message: "[点検中] 主装置の途絶通知を保留",
        detail: { maintenance: true },
        actor: "ops-safety",
      });
    }
    return;
  }
  await evaluateShellyHeartbeatGapV1({
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    lastHeartbeatAt: status.lastHeartbeatAt,
    deviceLabel: "主装置",
  });
  if (itabashiLossNotified) return;
  itabashiLossNotified = true;
  noteCommOfflineV1(HOME_ITABASHI_LIVE_SITE_ID_V1, "main", Date.now(), true);
  try {
    await sendWebPush({
      title: buildHeartbeatCommLossPushTitleV1({
        siteDisplayName: "板橋自宅",
        deviceLabel: "主装置",
      }),
      body: buildHeartbeatCommLossPushBodyV1({ deviceLabel: "主装置" }),
      eventType: "itabashi_heartbeat_lost",
      deviceId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      url: "/app/security",
    });
  } catch (err) {
    console.error("Push Send Error:", err);
  }
}

/** 死活監視トグル（板橋 siteId 行のみ） */
export function setItabashiHeartbeatWatchV1(
  enabled: boolean
): ItabashiStatusSsotV1 {
  updateToyoshimaOpsConfigV1(HOME_ITABASHI_LIVE_SITE_ID_V1, {
    heartbeatWatchEnabled: enabled,
  });
  return buildItabashiStatusSsotV1();
}

export function parseItabashiBoardTempC(raw: unknown): number | null {
  return parseBoardTempC(raw);
}

/** テスト用: 板橋行だけ空に戻す
 * 豊島邸の heartbeat 行は消さない */
export function resetItabashiCommForTestV1(): void {
  itabashiLossNotified = false;
  resetCommRecoveryForTestV1();
  itabashiTempLatches.tomsNotified = false;
  itabashiTempLatches.emergencyNotified = false;
  saveToyoshimaHeartbeatStoreV1(emptyStore());
  updateToyoshimaOpsConfigV1(HOME_ITABASHI_LIVE_SITE_ID_V1, {
    heartbeatWatchEnabled: true,
  });
}

/** テスト用: 最終受信時刻だけ差し替える */
export function setItabashiHeartbeatAtForTestV1(
  iso: string | null,
  boardTempC?: number | null
): void {
  const store = loadStore();
  saveToyoshimaHeartbeatStoreV1({
    ...store,
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    main: {
      lastHeartbeatAt: iso,
      lastCommAt: iso,
      boardTempC:
        boardTempC === undefined ? store.main.boardTempC : boardTempC,
    },
    updatedAt: nowIso(),
  });
}
