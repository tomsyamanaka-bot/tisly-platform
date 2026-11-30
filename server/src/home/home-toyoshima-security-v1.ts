/**
 * 豊島邸 Security 専用ロジック v1
 *
 * 母屋（8CH RP2350）とはなれ（6CH RP2350）の
 * DI 立上り検知・DO 連動・Push 通知を管理する。
 * 既存物件データは変更せず merge のみ。
 */

import { v4 as uuid } from "uuid";
import {
  isVapidConfigured,
  sendWebPush,
} from "../notification/channels/web-push.js";
import { getDatabase } from "../db/database.js";
import type { DeliveryResult } from "../notification/types.js";
import {
  TISLY_HEARTBEAT_INTERVAL_SEC_V1,
  TISLY_HEARTBEAT_OFFLINE_MS_V1,
  TISLY_HEARTBEAT_UI_ONLINE_MS_V1,
  TISLY_SHELLY_AUTO_REBOOT_MS_V1,
  TISLY_SHELLY_AUTO_REBOOT_MAX_RETRIES_V1,
  buildHeartbeatCommLossPushBodyV1,
  buildHeartbeatCommLossPushTitleV1,
  isHeartbeatOnlineV1,
  isHeartbeatUiOnlineV1,
} from "./home-heartbeat-standard-v1.js";
import { applyDeviceHealthV1 } from "./home-device-health-apply-v1.js";
import { observeChatterProtectSampleV1 } from "./home-chatter-protect-v1.js";
import { applyCabinetTempV1, applySensorPushGateV1 } from "./home-ops-safety-apply-v1.js";
import {
  isMaintenanceActiveV1,
  markSensorCustomerPushV1,
  takeMaintenanceHoldLogV1,
} from "./home-ops-safety-v1.js";
import {
  unitAllowsLiveWatchV1,
  unitFeedsSiteSignalV1,
  unitPresenceV1,
} from "./site-lifecycle-v1.js";
import { getTislyOtaVersionV1 } from "../firmware/tisly-rp2350-ota-v1.js";
import { TISLY_SITE_TARGET_VERSIONS_V1 } from "../firmware/tisly-site-target-version-v1.js";
import {
  loadToyoshimaHeartbeatStoreV1,
  saveToyoshimaHeartbeatStoreV1,
} from "./home-toyoshima-heartbeat-store-v1.js";
import {
  buildHomeSecurityFirmwareRulesV1,
  getHomeSecurityRulesV1,
  homeGuardModeLabelJaV1,
  isHomeGuardActiveV1,
  isHomeNotifyAnyPushV1,
  isHomeNotifyModeV1,
  isHomeNotifyPushEnabledV1,
  deliveredLightScheduleV1,
  isHomeScheduleWindowActiveV1,
  isHomeSecurityArmedV1,
  isHomeSecurityPausedV1,
  parseHomeSecurityModeV1,
  type HomeGuardModeV1,
  type HomeNotifyModeV1,
  type HomeSecurityModeV1,
  updateHomeSecurityRulesV1,
} from "./home-security-rules-v1.js";
import {
  customerControllerLabelV1,
  customerIoLabelV1,
  customerSiteTitleV1,
} from "../shared/customer/customer-display-labels-v1.js";
import { findHomeSiteV1 } from "./home-sites-v1.js";
import { recordSystemLogV1 } from "./home-system-log-v1.js";
import {
  deliverCommRecoveryV1,
  noteCommOfflineV1,
  resetCommRecoveryForTestV1,
} from "./home-comm-recovery-v1.js";
import {
  queueToyoshimaDeviceCommandV1,
} from "./home-toyoshima-command-queue-v1.js";
import {
  captureSecurityAlarmSnapshotV1,
  type SecurityAlarmSnapshotV1,
} from "./home-security-alarm-snapshot-v1.js";
import {
  customerSecurityModeLabelV1,
  deriveCustomerSecurityModeV1,
  type CustomerSecurityModeV1,
} from "./home-customer-security-mode-v1.js";
import {
  getToyoshimaOpsConfigV1,
  isToyoshimaHeartbeatWatchEnabledV1,
} from "./home-toyoshima-ops-config-v1.js";
import {
  BOARD_TEMP_TOMS_ALERT_C_V1,
  BOARD_TEMP_TOMS_CLEAR_C_V1,
  buildBoardTempEmergencyPushV1,
  buildBoardTempTomsPushV1,
  customerBoardTempLevelV1,
  formatCustomerBoardTempLabelV1,
  nextBoardTempAlertLatchesV1,
} from "./home-board-temp-alert-v1.js";

/** 豊島邸 HOME / propertyId */
export const HOME_JP_TOYOSHIMA_SITE_ID_V1 = "HOME-JP-TOYOSHIMA";

/** 豊島邸 Security Floor サイト ID */
export const SEC_JP_TOYOSHIMA_SITE_ID_V1 = "SEC-JP-TOYOSHIMA-001";

/** 母屋 RP2350 deviceId */
export const TOYOSHIMA_MAIN_DEVICE_ID_V1 = "rp2350-toyoshima-main-01";

/** はなれ RP2350 deviceId */
export const TOYOSHIMA_DETACHED_DEVICE_ID_V1 =
  "rp2350-toyoshima-detached-01";

/** DI デバウンス（ms）— 実機 toyoshima_security.py と同期 */
export const TOYOSHIMA_DI_DEBOUNCE_MS_V1 = 100;

/** パトライト点滅周期（ms） */
export const TOYOSHIMA_PATLITE_BLINK_MS_V1 = 500;

/** 実機 heartbeat 送信周期（秒）— 標準 300s */
export const TOYOSHIMA_HEARTBEAT_INTERVAL_SEC_V1 =
  TISLY_HEARTBEAT_INTERVAL_SEC_V1;

/** 通信途絶猶予（ms）— 標準 5分30秒 */
export const TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1 =
  TISLY_HEARTBEAT_OFFLINE_MS_V1;

/** PWA 表示のオンライン判定（ms）— 11分未満 */
export const TOYOSHIMA_HEARTBEAT_UI_ONLINE_MS_V1 =
  TISLY_HEARTBEAT_UI_ONLINE_MS_V1;

/** Shelly 自動キックしきい値（10分30秒） */
export const TOYOSHIMA_SHELLY_AUTO_REBOOT_MS_V1 =
  TISLY_SHELLY_AUTO_REBOOT_MS_V1;

/** 盤内温度 — 注意（℃） */
export const TOYOSHIMA_BOARD_TEMP_CAUTION_C_V1 = 45;

/** 盤内温度 — 過熱警告（℃） */
export const TOYOSHIMA_BOARD_TEMP_WARN_C_V1 = 60;

/** 盤内温度 — TOMS先回り（℃） */
export const TOYOSHIMA_BOARD_TEMP_TOMS_C_V1 = BOARD_TEMP_TOMS_ALERT_C_V1;

export type ToyoshimaBuildingIdV1 = "main" | "detached";

export type ToyoshimaDiChannelV1 = 1 | 2;

export type ToyoshimaDoChannelV1 = 1 | 2 | 3;

export interface ToyoshimaDoStateV1 {
  ch: ToyoshimaDoChannelV1;
  label: string;
  on: boolean;
  /** 点滅中（パトライト等） */
  blinking?: boolean;
}

export interface ToyoshimaDiStateV1 {
  ch: ToyoshimaDiChannelV1;
  label: string;
  /** normal=待機 / detecting=検知中 */
  state: "normal" | "detecting";
  /** NC は B接点。LED点灯が待機、消灯が検知 */
  contactType?: "NC" | "NO";
}

/** 豊島邸ビームの接点。保存済みの点灯設定とは別。 */
export const TOYOSHIMA_DI_CONTACT_V1: Record<1 | 2, "NC"> = {
  1: "NC",
  2: "NC",
};

export interface ToyoshimaBuildingStateV1 {
  id: ToyoshimaBuildingIdV1;
  label: string;
  labelEn: string;
  controllerLabel: string;
  online: boolean;
  di: ToyoshimaDiStateV1[];
  do: ToyoshimaDoStateV1[];
}

export interface ToyoshimaTimelineEventV1 {
  id: string;
  at: string;
  /** 記録時刻のタイムゾーン。センサー履歴は Asia/Tokyo 固定 */
  timeZone: "Asia/Tokyo";
  /** JST の壁時計。YYYY-MM-DD HH:mm:ss */
  jst: string;
  building: ToyoshimaBuildingIdV1;
  kind:
    | "main_beam"
    | "detached_road"
    | "detached_path"
    | "manual"
    | "patlite_test"
    | "comm_loss"
    | "comm_recovered"
    | "shelly_auto_reboot"
    | "board_overheat"
    | "board_temp_toms"
    | "lan_flap"
    | "short_reboot"
    | "mode_change";
  title: string;
  detail?: string;
  /** toms は社内履歴のみ */
  audience?: "all" | "toms";
  /** 警報時カメラ静止画 */
  snapshot?: SecurityAlarmSnapshotV1 | null;
}

export type ToyoshimaNotifySensorIdV1 =
  | "detached_road"
  | "detached_path"
  | "main_beam"
  | "main_beam_far"
  | "main_beam_near";

export interface ToyoshimaNotifySensorV1 {
  id: ToyoshimaNotifySensorIdV1;
  label: string;
  mode: HomeNotifyModeV1;
  modeLabel: string;
}

export interface ToyoshimaDeviceHealthV1 {
  building: ToyoshimaBuildingIdV1;
  label: string;
  /** 未設置は planned。お客様画面では出さない。 */
  presence?: "active" | "planned";
  online: boolean;
  lastCommAt: string | null;
  lastHeartbeatAt: string | null;
  /** 盤内温度（℃） */
  boardTempC: number | null;
  boardTempLabel: string;
  boardTempLevel: "normal" | "caution" | "warning";
  customerBoardTempLabel: string;
  customerBoardTempLevel: "normal" | "caution" | "warning";
}

export interface ToyoshimaAlarmStateV1 {
  active: boolean;
  message: string;
  items: string[];
}

export interface ToyoshimaCommHealthV1 {
  onlineSummary: string;
  lastCommAt: string | null;
  lastCommLabel: string;
  lastHeartbeatAt: string | null;
  /** 主装置の盤内温度表示（例: 36.4℃（正常）） */
  boardTempLabel: string;
  boardTempLevel: "normal" | "caution" | "warning";
  boardTempC: number | null;
  customerBoardTempLabel: string;
  customerBoardTempLevel: "normal" | "caution" | "warning";
  devices: ToyoshimaDeviceHealthV1[];
  /**
   * UI SSOT · 直近 5 分以内の HB のみ true
   * lastCommAt は判定に使わない
   */
  uiOnline: boolean;
  /** ヘッダー／カード共通の死活フラグ */
  isHardwareOnline: boolean;
  customerOnline: string;
  operatorOnline: string;
  lastHeartbeatLabelJst: string;
  confirmLabelJst: string;
  /** 実機稼働バージョン（未報告は null） */
  firmwareVersion: string | null;
  firmwareServerVersion: string;
  firmwareLatest: boolean;
  firmwareLabel: string;
}

/** /customer と /app が同じ値を読む SSOT */
export interface ToyoshimaStatusSsotV1 {
  ssot: "toyoshima-commHealth";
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
  devices: ToyoshimaDeviceHealthV1[];
  firmwareVersion: string | null;
  firmwareServerVersion: string;
  firmwareLatest: boolean;
  firmwareLabel: string;
}

export interface ToyoshimaFirmwareSsotV1 {
  runningVersion: string | null;
  serverVersion: string;
  pending: boolean;
  has_ota_update: boolean;
  channel: "staging" | "production";
  firmwareVersion: string | null;
  firmwareServerVersion: string;
  firmwareLatest: boolean;
  firmwareLabel: string;
  kitting?: {
    shippable: boolean;
    rgbStatus: string;
    label: string;
    reportedAt: string | null;
  };
}

/**
 * 顧客表示用のバージョンラベル。
 * 未取得は ― 、取得済みは v 付き。
 */
export function formatTislyFirmwareCustomerLabelV1(
  running: string | null | undefined
): string {
  const raw = String(running ?? "").trim();
  if (!raw) return "―";
  return /^v/i.test(raw) ? raw : `v${raw}`;
}

/**
 * /app OTA カードと同じ
 * runningVersion を顧客へ返す
 */
export function buildToyoshimaFirmwareSsotV1(): ToyoshimaFirmwareSsotV1 {
  try {
    const ota = getTislyOtaVersionV1({ siteKey: "toyoshima" });
    const running = ota.runningVersion || null;
    const server = ota.version || TISLY_SITE_TARGET_VERSIONS_V1.toyoshima;
    const latest = !ota.has_ota_update && !ota.update_required;
    return {
      runningVersion: running,
      serverVersion: server,
      pending: ota.pending,
      has_ota_update: ota.has_ota_update,
      channel: ota.channel,
      firmwareVersion: running,
      firmwareServerVersion: server,
      firmwareLatest: latest,
      firmwareLabel: formatTislyFirmwareCustomerLabelV1(running),
      kitting: ota.kitting,
    };
  } catch {
    return {
      runningVersion: null,
      serverVersion: "1.0.0",
      pending: false,
      has_ota_update: false,
      channel: "production",
      firmwareVersion: null,
      firmwareServerVersion: "1.0.0",
      firmwareLatest: false,
      firmwareLabel: "―",
    };
  }
}

export interface ToyoshimaSecurityDashboardV1 {
  siteId: string;
  displayName: string;
  addressLabel: string;
  propertyId: string;
  homeSiteId: string;
  guardMode: HomeGuardModeV1;
  guardModeLabel: string;
  /** 顧客ワンタップ警戒モード */
  customerMode: CustomerSecurityModeV1;
  customerModeLabel: string;
  scheduleStart: string;
  scheduleEnd: string;
  /** 判定に使う開始。天文は計算結果 */
  effectiveScheduleStart: string;
  /** 判定に使う終了。天文は計算結果 */
  effectiveScheduleEnd: string;
  /** 日没追従の開始。手動中もプレビュー用 */
  astroScheduleStart?: string;
  /** 日の出追従の終了。手動中もプレビュー用 */
  astroScheduleEnd?: string;
  lightsScheduleLabel: string;
  lightingScheduleMode?: "manual" | "astronomical";
  sunsetOffsetMin?: number;
  sunriseOffsetMin?: number;
  astroLabel?: string;
  armed: boolean;
  lightsActive: boolean;
  lightingDurationSec: number;
  perimeterTimeoutSec: number;
  /** おでかけ警戒時パトライト威嚇 */
  patliteThreatEnabled: boolean;
  /** 遠近ビーム連動モード */
  securityMode: HomeSecurityModeV1;
  /** 母屋 DO3 フラッシュ連動 */
  flashEnabled: boolean;
  /** フラッシュ維持秒数 */
  flashDurationSec: number;
  /** 昼間でもセンサー連動リレー */
  forceRelayTest: boolean;
  /** センサー感応度（ms） */
  diConfirmMs: number;
  debounceDi1Ms: number;
  debounceDi2Ms: number;
  debounceBeamMs: number;
  /**
   * ハートビート死活監視
   * false 時は Push・Shelly自動再投入を抑止
   */
  heartbeatWatchEnabled: boolean;
  /** 今月のセンサー発報件数 */
  monthlyDetectionCount: number;
  monthlyDetectionLabel: string;
  commHealth: ToyoshimaCommHealthV1;
  alarm: ToyoshimaAlarmStateV1;
  notifySensors: ToyoshimaNotifySensorV1[];
  main: ToyoshimaBuildingStateV1;
  detached: ToyoshimaBuildingStateV1;
  /** お客様画面では未設置のはなれを出さない。 */
  detachedInstalled?: boolean;
  timeline: ToyoshimaTimelineEventV1[];
  lastUpdatedAt: string;
  ota?: {
    runningVersion: string | null;
    serverVersion: string;
    pending: boolean;
    has_ota_update: boolean;
    channel: "staging" | "production";
    kitting?: {
      shippable: boolean;
      rgbStatus: string;
      label: string;
      reportedAt: string | null;
    };
  };
}

interface ToyoshimaDeviceCommRuntimeV1 {
  lastCommAt: string | null;
  lastHeartbeatAt: string | null;
  online: boolean;
  /** 途絶 Push を送ったか */
  offlineNotified: boolean;
  /** 同一途絶期間の Shelly キック回数 */
  shellyKickCount: number;
  /** 最新盤内温度（℃） */
  boardTempC: number | null;
  /** 過熱 Push を送ったか（温度低下で解除） */
  overheatNotified: boolean;
  /** 50℃ TOMS 先回りを送ったか */
  tomsTempAlertNotified: boolean;
}

/** ランタイム状態（VPS メモリ） */
interface ToyoshimaRuntimeV1 {
  main: ToyoshimaBuildingStateV1;
  detached: ToyoshimaBuildingStateV1;
  timeline: ToyoshimaTimelineEventV1[];
  patliteTimers: Map<string, ReturnType<typeof setInterval>>;
  lightAutoOffTimers: ReturnType<typeof setTimeout>[];
  deviceComm: Record<ToyoshimaBuildingIdV1, ToyoshimaDeviceCommRuntimeV1>;
  alarmLatch: boolean;
}

function defaultMainBuilding(): ToyoshimaBuildingStateV1 {
  return {
    id: "main",
    label: "母屋",
    labelEn: "Main House",
    controllerLabel:
      "Waveshare RP2350 8CH Relay Board (親機)",
    online: false,
    di: [
      {
        ch: 1,
        label: "赤外線ビーム（遠・外周境界） DI1",
        state: "normal",
        contactType: "NC",
      },
      {
        ch: 2,
        label: "赤外線ビーム（近・建物アプローチ） DI2",
        state: "normal",
        contactType: "NC",
      },
    ],
    do: [
      { ch: 1, label: "100V 防犯ライト 1（主照明） (DO1)", on: false },
      { ch: 2, label: "100V 防犯ライト 2（増設投光器） (DO2)", on: false },
      {
        ch: 3,
        label: "100V フラッシュライト（ストロボ） (DO3)",
        on: false,
        blinking: false,
      },
    ],
  };
}

function defaultDetachedBuilding(): ToyoshimaBuildingStateV1 {
  return {
    id: "detached",
    label: "はなれ",
    labelEn: "Detached House",
    controllerLabel:
      "Waveshare RP2350 6CH Relay Board (子機/拠点2)",
    online: false,
    di: [
      {
        ch: 1,
        label: "道路側 赤外線ビーム (DI1)",
        state: "normal",
        contactType: "NC",
      },
      {
        ch: 2,
        label: "通路側 赤外線ビーム (DI2)",
        state: "normal",
        contactType: "NC",
      },
    ],
    do: [
      { ch: 1, label: "100V 防犯ライト (DO1)", on: false },
      {
        ch: 2,
        label: "24V パトライト 点滅 (DO2)",
        on: false,
        blinking: false,
      },
      { ch: 3, label: "予備100V ライト (DO3)", on: false },
    ],
  };
}

function defaultDeviceComm(): ToyoshimaDeviceCommRuntimeV1 {
  /* 未受信は null。起動時刻で偽オンラインにしない */
  return {
    lastCommAt: null,
    lastHeartbeatAt: null,
    online: false,
    offlineNotified: false,
    shellyKickCount: 0,
    boardTempC: null,
    overheatNotified: false,
    tomsTempAlertNotified: false,
  };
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
    return iso;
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
    return iso;
  }
}

/** メモリ上の HB を JSON/DB へ残す */
function persistToyoshimaHeartbeatV1(): void {
  if (process.env.NODE_ENV === "test") return;
  saveToyoshimaHeartbeatStoreV1({
    siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
    main: {
      lastHeartbeatAt: runtime.deviceComm.main.lastHeartbeatAt,
      lastCommAt: runtime.deviceComm.main.lastCommAt,
      boardTempC: runtime.deviceComm.main.boardTempC,
    },
    detached: {
      lastHeartbeatAt: runtime.deviceComm.detached.lastHeartbeatAt,
      lastCommAt: runtime.deviceComm.detached.lastCommAt,
      boardTempC: runtime.deviceComm.detached.boardTempC,
    },
    updatedAt: nowIso(),
  });
}

/** 再起動後も実機 HB 時刻を復元する */
function hydrateToyoshimaHeartbeatFromStoreV1(): void {
  if (process.env.NODE_ENV === "test") return;
  const saved = loadToyoshimaHeartbeatStoreV1(
    HOME_JP_TOYOSHIMA_SITE_ID_V1
  );
  if (!saved) return;
  for (const building of ["main", "detached"] as ToyoshimaBuildingIdV1[]) {
    const row = saved[building];
    const prev = runtime.deviceComm[building];
    const online = isHeartbeatOnlineV1(
      row.lastHeartbeatAt,
      Date.now(),
      TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1
    );
    runtime.deviceComm[building] = {
      ...prev,
      lastHeartbeatAt: row.lastHeartbeatAt,
      lastCommAt: row.lastCommAt,
      boardTempC: row.boardTempC,
      online,
    };
    getBuilding(building).online = online;
  }
}

function boardTempLevelV1(
  c: number
): "normal" | "caution" | "warning" {
  if (c >= TOYOSHIMA_BOARD_TEMP_WARN_C_V1) return "warning";
  if (c >= TOYOSHIMA_BOARD_TEMP_CAUTION_C_V1) return "caution";
  return "normal";
}

function formatBoardTempLabelV1(c: number | null): string {
  // 未受信時は数値を作らず監視中表示
  if (c == null || Number.isNaN(c)) return "正常監視中";
  const level = boardTempLevelV1(c);
  const suffix =
    level === "warning"
      ? "（警告）"
      : level === "caution"
        ? "（注意）"
        : "（適温・正常）";
  // 実測℃を必ず先頭に出す
  return `${c.toFixed(1)}℃${suffix}`;
}

function parseBoardTempC(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < -40 || n > 125) return null;
  return Math.round(n * 10) / 10;
}

const runtime: ToyoshimaRuntimeV1 = {
  main: defaultMainBuilding(),
  detached: defaultDetachedBuilding(),
  timeline: [],
  patliteTimers: new Map(),
  lightAutoOffTimers: [],
  deviceComm: {
    main: defaultDeviceComm(),
    detached: defaultDeviceComm(),
  },
  alarmLatch: false,
};

hydrateToyoshimaHeartbeatFromStoreV1();

/** 実機・操作の通信時刻を記録 */
export function touchToyoshimaDeviceCommV1(
  building: ToyoshimaBuildingIdV1
): void {
  const at = nowIso();
  const prev = runtime.deviceComm[building];
  runtime.deviceComm[building] = {
    ...prev,
    lastCommAt: at,
    online: true,
  };
  getBuilding(building).online = true;
}

/** 保護解除が見る、いまのビーム。検知中だけ true。 */
export function toyoshimaChatterDiLevelsV1(): Record<number, boolean> {
  const levels: Record<number, boolean> = {};
  for (const row of runtime.main.di) {
    levels[row.ch] = row.state === "detecting";
  }
  for (const row of runtime.detached.di) {
    if (row.state === "detecting") levels[row.ch] = true;
  }
  return levels;
}

/** RP2350 からの生存確認 heartbeat を記録 */
export async function recordToyoshimaHeartbeatV1(input: {
  building: ToyoshimaBuildingIdV1;
  deviceId?: string;
  siteId?: string;
  boardTemp?: unknown;
  inputStates?: unknown;
  uptimeSec?: unknown;
  resetReason?: unknown;
  doLimitCuts?: unknown;
  disconnectSec?: unknown;
}): Promise<void> {
  const at = nowIso();
  const prev = runtime.deviceComm[input.building];
  const wasOffline = !prev.online || prev.offlineNotified;
  runtime.deviceComm[input.building] = {
    ...prev,
    lastCommAt: at,
    lastHeartbeatAt: at,
    online: true,
    offlineNotified: false,
    /* 通信復旧で Shelly リトライ枠をリセット */
    shellyKickCount: 0,
  };
  const { resetShellyOutageRetriesV1 } = await import(
    "./home-shelly-failsafe-v1.js"
  );
  resetShellyOutageRetriesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
  getBuilding(input.building).online = true;
  const recovery = await deliverCommRecoveryV1({
    siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
    deviceKey: input.building,
    siteName: "豊島邸",
    maintenance: isMaintenanceActiveV1(HOME_JP_TOYOSHIMA_SITE_ID_V1),
  });
  if (wasOffline && prev.lastHeartbeatAt) {
    const label = input.building === "main" ? "主装置" : "子機";
    appendTimeline({
      at,
      building: input.building,
      kind: "comm_recovered",
      title:
        recovery.action === "ignore"
          ? `${label} 通信復旧`
          : recovery.logMessage,
      detail:
        recovery.action === "ignore"
          ? "ハートビートを再受信しました"
          : recovery.downtimeLabel || "ハートビートを再受信しました",
    });
  }
  const temp = parseBoardTempC(input.boardTemp);
  if (temp != null) {
    await processToyoshimaBoardTempV1(input.building, temp);
  }
  const watch = await applyDeviceHealthV1({
    siteId: input.siteId || "HOME-JP-TOYOSHIMA",
    uptimeSec: input.uptimeSec,
    resetReason: input.resetReason,
    doLimitCuts: input.doLimitCuts,
    disconnectSec: input.disconnectSec,
  });
  try {
    observeChatterProtectSampleV1({
      siteId: input.siteId || HOME_JP_TOYOSHIMA_SITE_ID_V1,
      uptimeSec: input.uptimeSec,
      resetReason: input.resetReason,
      inputStates: input.inputStates,
      levels: toyoshimaChatterDiLevelsV1(),
    });
  } catch (err) {
    console.error(
      "[chatter-protect] toyoshima",
      err instanceof Error ? err.message : err
    );
  }
  /* 社内の動作履歴だけ。顧客の画面には出さない。 */
  if (watch.lanFlap.record) {
    appendTimeline({
      at,
      building: input.building,
      kind: "lan_flap",
      title: watch.lanFlap.title || watch.lanFlap.message,
      detail: watch.lanFlap.body || "社内のみ",
      audience: "toms",
    });
  }
  if (watch.shortReboot.record) {
    appendTimeline({
      at,
      building: input.building,
      kind: "short_reboot",
      title: watch.shortReboot.title || watch.shortReboot.message,
      detail: watch.shortReboot.body || "社内のみ",
      audience: "toms",
    });
  }
  /* ハートビートは死活・温度・版・IP のみ。DI では発報しない。 */
  persistToyoshimaHeartbeatV1();
}

/** 盤内温度 — 2段階 Push と履歴 */
async function processToyoshimaBoardTempV1(
  building: ToyoshimaBuildingIdV1,
  boardTempC: number
): Promise<void> {
  const comm = runtime.deviceComm[building];
  comm.boardTempC = boardTempC;
  void applyCabinetTempV1({
    siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
    siteName: "豊島邸",
    tempC: boardTempC,
  });
  const label = building === "main" ? "主装置" : "子機";
  const level = boardTempLevelV1(boardTempC);
  const next = nextBoardTempAlertLatchesV1(boardTempC, {
    tomsNotified: comm.tomsTempAlertNotified,
    emergencyNotified: comm.overheatNotified,
  });
  comm.tomsTempAlertNotified = next.tomsNotified;
  comm.overheatNotified = next.emergencyNotified;

  if (next.fireEmergency) {
    const now = boardTempC.toFixed(1);
    const msg = buildBoardTempEmergencyPushV1("豊島邸");
    appendTimeline({
      at: nowIso(),
      building,
      kind: "board_overheat",
      title: "盤内過熱警告",
      detail: `${label} 盤内温度 ${now}℃（しきい値 ${TOYOSHIMA_BOARD_TEMP_WARN_C_V1}℃）`,
    });
    recordSystemLogV1({
      siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
      category: "sensor_alert",
      message: msg.title,
      detail: { building, boardTempC, level },
      actor: "rp2350",
    });
    await sendToyoshimaPush({
      title: msg.title,
      body: msg.body,
      eventType: "toyoshima_board_overheat",
    });
    runtime.alarmLatch = true;
    persistToyoshimaHeartbeatV1();
    return;
  }

  if (next.fireToms) {
    const now = boardTempC.toFixed(1);
    const msg = buildBoardTempTomsPushV1("豊島邸");
    appendTimeline({
      at: nowIso(),
      building,
      kind: "board_temp_toms",
      title: "盤内温度 先回り点検",
      detail: `${label} 盤内温度 ${now}℃（TOMS限定）`,
      audience: "toms",
    });
    recordSystemLogV1({
      siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
      category: "sensor_alert",
      message: msg.title,
      detail: { building, boardTempC, level, audience: "toms" },
      actor: "rp2350",
    });
    await sendToyoshimaPush({
      title: msg.title,
      body: msg.body,
      eventType: msg.eventType,
      audience: "toms",
      url: "/app/security",
    });
    persistToyoshimaHeartbeatV1();
    return;
  }

  persistToyoshimaHeartbeatV1();
  void BOARD_TEMP_TOMS_CLEAR_C_V1;
}

/** 5分 heartbeat 監視 — 途絶 Push / 10分で Shelly 自動キック */
export async function runToyoshimaHeartbeatWatchdogV1(): Promise<void> {
  /* 施工中などは監視OFFで通知・自動再投入を抑止 */
  if (!isToyoshimaHeartbeatWatchEnabledV1(HOME_JP_TOYOSHIMA_SITE_ID_V1)) {
    return;
  }

  const now = Date.now();
  for (const building of ["main", "detached"] as ToyoshimaBuildingIdV1[]) {
    if (!unitAllowsLiveWatchV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, building)) {
      continue;
    }
    const comm = runtime.deviceComm[building];
    const hbAt = comm.lastHeartbeatAt;
    if (!hbAt) continue;
    const elapsed = now - Date.parse(hbAt);
    if (elapsed < TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1) {
      continue;
    }
    const label = building === "main" ? "主装置" : "子機";
    if (comm.online) {
      comm.online = false;
      getBuilding(building).online = false;
    }
    /* 点検中は途絶 Push と Shelly を止める。期限後は通常監視へ戻る。 */
    if (isMaintenanceActiveV1(HOME_JP_TOYOSHIMA_SITE_ID_V1)) {
      noteCommOfflineV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1,
        building,
        now,
        false
      );
      if (takeMaintenanceHoldLogV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1,
        `comm-${building}`
      )) {
        recordSystemLogV1({
          siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
          category: "rp2350_comm",
          message: `[点検中] ${label}の途絶通知と電源再投入を保留`,
          detail: { building, elapsedMs: elapsed },
          actor: "ops-safety",
        });
      }
      continue;
    }
    /* 5分30秒: オフライン化 + Push（1回） */
    if (!comm.offlineNotified) {
      comm.offlineNotified = true;
      appendTimeline({
        at: nowIso(),
        building,
        kind: "comm_loss",
        title: "通信断検知",
        detail: `${label}：5分以上ハートビート未受信`,
      });
      const siteName = "豊島邸";
      await sendToyoshimaPush({
        title: buildHeartbeatCommLossPushTitleV1({
          siteDisplayName: siteName,
          deviceLabel: label,
        }),
        body: buildHeartbeatCommLossPushBodyV1({ deviceLabel: label }),
        eventType: "toyoshima_comm_loss",
      });
      noteCommOfflineV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1,
        building,
        now,
        true
      );
    }

    /* 10分30秒: Shelly PoE コールドリブート（最大2回） */
    if (elapsed < TOYOSHIMA_SHELLY_AUTO_REBOOT_MS_V1) {
      continue;
    }
    if (
      (comm.shellyKickCount ?? 0) >= TISLY_SHELLY_AUTO_REBOOT_MAX_RETRIES_V1
    ) {
      continue;
    }

    try {
      const { maybeTriggerShellyAutoRebootV1 } = await import(
        "./home-shelly-failsafe-v1.js"
      );
      const attempt = await maybeTriggerShellyAutoRebootV1({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        buildingLabel: label,
        reason: `${label}ハートビート10分未受信`,
      });
      if (attempt.triggered) {
        comm.shellyKickCount = (comm.shellyKickCount ?? 0) + 1;
        const detail =
          "⚡ 10分未受信検知：ShellyによるPoE電源再投入（5秒リブート）を実行";
        appendTimeline({
          at: nowIso(),
          building,
          kind: "shelly_auto_reboot",
          title: "電源自動復旧",
          detail,
        });
        recordSystemLogV1({
          siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
          category: "rp2350_comm",
          message: detail,
          detail: {
            building,
            label,
            elapsedMs: elapsed,
            kickCount: comm.shellyKickCount,
          },
          actor: "failsafe-worker",
        });
      }
    } catch (err) {
      console.warn(
        "[toyoshima] shelly failsafe",
        err instanceof Error ? err.message : err
      );
    }
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

/** センサー履歴に残す日本時間。UTC の瞬間へ 9 時間を足し、夏時間は無い。 */
export function formatToyoshimaJstStampV1(at: Date = new Date()): string {
  const jst = new Date(at.getTime() + 9 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${jst.getUTCFullYear()}-${p(jst.getUTCMonth() + 1)}-${p(jst.getUTCDate())} ` +
    `${p(jst.getUTCHours())}:${p(jst.getUTCMinutes())}:${p(jst.getUTCSeconds())}`
  );
}

function isToyoshimaSiteId(siteId: string): boolean {
  const sid = String(siteId || "").trim();
  return (
    sid === HOME_JP_TOYOSHIMA_SITE_ID_V1 ||
    sid === SEC_JP_TOYOSHIMA_SITE_ID_V1 ||
    sid === "HOME-JP-TOSHIMA" ||
    sid === "SEC-JP-TOSHIMA-001"
  );
}

function resolveHomeSiteId(siteId: string): string {
  const sid = String(siteId || "").trim();
  if (sid === SEC_JP_TOYOSHIMA_SITE_ID_V1 || sid === "SEC-JP-TOSHIMA-001") {
    return HOME_JP_TOYOSHIMA_SITE_ID_V1;
  }
  if (sid === "HOME-JP-TOSHIMA") {
    return HOME_JP_TOYOSHIMA_SITE_ID_V1;
  }
  return sid || HOME_JP_TOYOSHIMA_SITE_ID_V1;
}

function getBuilding(
  building: ToyoshimaBuildingIdV1
): ToyoshimaBuildingStateV1 {
  return building === "main" ? runtime.main : runtime.detached;
}

function findDo(
  building: ToyoshimaBuildingStateV1,
  ch: ToyoshimaDoChannelV1
): ToyoshimaDoStateV1 | undefined {
  return building.do.find((d) => d.ch === ch);
}

function findDi(
  building: ToyoshimaBuildingStateV1,
  ch: ToyoshimaDiChannelV1
): ToyoshimaDiStateV1 | undefined {
  return building.di.find((d) => d.ch === ch);
}

function appendTimeline(
  event: Omit<ToyoshimaTimelineEventV1, "id" | "timeZone" | "jst">
): void {
  const at = event.at || nowIso();
  const row: ToyoshimaTimelineEventV1 = {
    id: uuid(),
    ...event,
    at,
    timeZone: "Asia/Tokyo",
    jst: formatToyoshimaJstStampV1(new Date(at)),
  };
  runtime.timeline.unshift(row);
  if (runtime.timeline.length > 100) {
    runtime.timeline.length = 100;
  }
}

function patliteTimerKey(
  building: ToyoshimaBuildingIdV1,
  ch: ToyoshimaDoChannelV1
): string {
  return `${building}:do${ch}`;
}

const outputHoldTimers = new Map<string, ReturnType<typeof setTimeout>>();

function unrefHandle(timer: { unref?: () => void }): void {
  if (typeof timer.unref === "function") timer.unref();
}

function clearOutputHold(key: string): void {
  const timer = outputHoldTimers.get(key);
  if (!timer) return;
  clearTimeout(timer);
  outputHoldTimers.delete(key);
}

function armOutputHold(
  key: string,
  durationMs: number,
  fn: () => void
): void {
  clearOutputHold(key);
  const timer = setTimeout(() => {
    outputHoldTimers.delete(key);
    fn();
  }, durationMs);
  unrefHandle(timer);
  outputHoldTimers.set(key, timer);
}

function releaseToyoshimaOutputV1(
  building: ToyoshimaBuildingIdV1,
  ch: ToyoshimaDoChannelV1
): void {
  clearOutputHold(patliteTimerKey(building, ch));
  stopPatliteBlink(building, ch);
}

/** 0.5秒点滅。保持時間後に消灯する */
function startRelayBlink(
  building: ToyoshimaBuildingIdV1,
  ch: ToyoshimaDoChannelV1,
  durationMs: number
): void {
  const key = patliteTimerKey(building, ch);
  clearOutputHold(key);
  stopPatliteBlink(building, ch);
  const dout = findDo(getBuilding(building), ch);
  if (!dout) return;
  dout.blinking = true;
  dout.on = true;
  let on = true;
  const timer = setInterval(() => {
    on = !on;
    dout.on = on;
  }, TOYOSHIMA_PATLITE_BLINK_MS_V1);
  unrefHandle(timer);
  runtime.patliteTimers.set(key, timer);
  armOutputHold(key, durationMs, () => {
    stopPatliteBlink(building, ch);
  });
}

/** 常時点灯。保持時間後に消灯する */
function holdSteadyOutput(
  building: ToyoshimaBuildingIdV1,
  ch: ToyoshimaDoChannelV1,
  durationMs: number
): void {
  const key = patliteTimerKey(building, ch);
  clearOutputHold(key);
  stopPatliteBlink(building, ch);
  const dout = findDo(getBuilding(building), ch);
  if (!dout) return;
  dout.blinking = false;
  dout.on = true;
  armOutputHold(key, durationMs, () => {
    const row = findDo(getBuilding(building), ch);
    if (!row) return;
    row.blinking = false;
    row.on = false;
  });
}

function stopPatliteBlink(
  building: ToyoshimaBuildingIdV1,
  ch: ToyoshimaDoChannelV1
): void {
  const key = patliteTimerKey(building, ch);
  const timer = runtime.patliteTimers.get(key);
  if (timer) {
    clearInterval(timer);
    runtime.patliteTimers.delete(key);
  }
  const b = getBuilding(building);
  const dout = findDo(b, ch);
  if (dout) {
    dout.blinking = false;
    dout.on = false;
  }
}

function startPatliteBlink(
  building: ToyoshimaBuildingIdV1,
  ch: ToyoshimaDoChannelV1,
  durationMs = 45_000
): void {
  const key = patliteTimerKey(building, ch);
  clearOutputHold(key);
  stopPatliteBlink(building, ch);
  const b = getBuilding(building);
  const dout = findDo(b, ch);
  if (!dout) return;
  dout.blinking = true;
  let on = false;
  const timer = setInterval(() => {
    on = !on;
    dout.on = on;
  }, TOYOSHIMA_PATLITE_BLINK_MS_V1);
  unrefHandle(timer);
  runtime.patliteTimers.set(key, timer);
  armOutputHold(key, durationMs, () => {
    stopPatliteBlink(building, ch);
  });
}

async function sendToyoshimaPush(input: {
  title: string;
  body: string;
  eventType: string;
  severity?: "critical" | "silent";
  snapshotUrl?: string | null;
  audience?: "toms" | "customer" | "all";
  url?: string;
}): Promise<DeliveryResult> {
  const fail = (error: string): DeliveryResult => ({
    channel: "web_push",
    success: false,
    error,
    sent: 0,
    attempted: 0,
    attempts: [],
  });
  try {
    console.log(
      `[toyoshima] push try title=${input.title}` +
        ` eventType=${input.eventType}` +
        ` vapid=${isVapidConfigured()}`
    );
    const result = await sendWebPush({
      title: input.title,
      body: input.body,
      eventType: input.eventType,
      deviceId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
      url: input.url || "/customer/security",
      audience: input.audience,
      icon: "/icons/icon-192.png?v=2003",
      badge: "/icons/icon-192.png?v=2003",
      data: {
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        severity: input.severity || "critical",
        snapshotUrl: input.snapshotUrl || undefined,
        audience: input.audience || "all",
      },
    });
    if (!result.success) {
      const reason = result.error || "unknown";
      console.error(`Push Send Error: ${reason}`, {
        title: input.title,
        eventType: input.eventType,
        sent: result.sent ?? 0,
        attempted: result.attempted ?? 0,
        vapid: isVapidConfigured(),
      });
    } else {
      console.log(
        `[toyoshima] push result success=${result.success}` +
          ` sent=${result.sent ?? "?"}/${result.attempted ?? "?"}`
      );
    }
    persistToyoshimaPushLogV1(input, result);
    return result;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`Push Send Error: ${reason}`, err);
    const result = fail(reason);
    persistToyoshimaPushLogV1(input, result);
    return result;
  }
}

function persistToyoshimaPushLogV1(
  input: {
    title: string;
    body: string;
    eventType: string;
  },
  result: DeliveryResult
): void {
  try {
    const db = getDatabase();
    db.prepare(
      `INSERT INTO notification_logs (
        id, user_id, device_id, event_type, channel,
        title, body, payload_json, status, sent_at, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuid(),
      "home-security",
      HOME_JP_TOYOSHIMA_SITE_ID_V1,
      input.eventType,
      "web_push",
      input.title,
      input.body,
      JSON.stringify({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        sent: result.sent ?? 0,
        attempted: result.attempted ?? 0,
        vapid: isVapidConfigured(),
      }),
      result.success ? "sent" : "failed",
      result.success ? new Date().toISOString() : null,
      result.error ?? null
    );
  } catch (err) {
    console.error(
      "Push Send Error: notification_logs write failed",
      err instanceof Error ? err.message : String(err)
    );
  }
}

/** センサー種別（Push・履歴の見出しに使う） */
export type ToyoshimaSensorIdV1 =
  | "main_beam_far"
  | "main_beam_near"
  | "detached_road"
  | "detached_path";

const TOYOSHIMA_SENSOR_LABELS_V1: Record<ToyoshimaSensorIdV1, string> = {
  detached_road: "道路側センサー（はなれ）",
  detached_path: "通路側センサー（はなれ）",
  main_beam_far: "外周ビーム（母屋・遠）",
  main_beam_near: "建物至近ビーム（母屋・近）",
};

/** 履歴・Push で見せる現行名。旧称は下の対応表で読み替える。 */
export const TOYOSHIMA_DI1_DISPLAY_V1 = "外側・遠センサー検知";
export const TOYOSHIMA_DI2_DISPLAY_V1 = "建物側・近センサー検知";

export function toyoshimaDiDisplayNameV1(di: ToyoshimaDiChannelV1): string {
  return di === 1 ? TOYOSHIMA_DI1_DISPLAY_V1 : TOYOSHIMA_DI2_DISPLAY_V1;
}

/** 保存済みの旧名称を、履歴表示用の現行名へ読み替える。 */
export function mapToyoshimaSensorTextV1(
  text: string,
  di?: number | null
): string {
  if (di === 1) return TOYOSHIMA_DI1_DISPLAY_V1;
  if (di === 2) return TOYOSHIMA_DI2_DISPLAY_V1;
  const raw = String(text || "");
  if (!raw) return raw;
  if (
    raw.includes(TOYOSHIMA_DI1_DISPLAY_V1) ||
    raw.includes(TOYOSHIMA_DI2_DISPLAY_V1)
  ) {
    return raw;
  }
  const legacy = Object.values(TOYOSHIMA_SENSOR_LABELS_V1);
  const di2 =
    /建物至近|近センサー|ガレージ|通路側|DI\s*2/.test(raw) ||
    legacy.some((label) => /至近|通路/.test(label) && raw.includes(label));
  const di1 =
    /外周で接近|遠センサー|外周ビーム|駐車場|道路側|DI\s*1/.test(raw) ||
    legacy.some((label) => /外周|道路/.test(label) && raw.includes(label));
  if (di2 && !di1) return TOYOSHIMA_DI2_DISPLAY_V1;
  if (di1 && !di2) return TOYOSHIMA_DI1_DISPLAY_V1;
  return raw;
}

/** DI 番号からセンサー種別を決める */
export function resolveToyoshimaSensorIdV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): ToyoshimaSensorIdV1 {
  if (building === "main") {
    return di === 1 ? "main_beam_far" : "main_beam_near";
  }
  return di === 1 ? "detached_road" : "detached_path";
}

/** センサー名。保存・通知は DI ごとの現行名に統一する。 */
export function toyoshimaSensorLabelV1(
  _building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): string {
  return toyoshimaDiDisplayNameV1(di);
}

/** レスポンス後も Push を落とさないための inflight */
const toyoshimaNotifyInflightV1 = new Set<Promise<unknown>>();

function trackToyoshimaNotifyV1<T>(task: Promise<T>): Promise<T> {
  toyoshimaNotifyInflightV1.add(task);
  void task.finally(() => {
    toyoshimaNotifyInflightV1.delete(task);
  });
  return task;
}

export interface ToyoshimaNotifyGateV1 {
  customerMode: CustomerSecurityModeV1;
  armed: boolean;
  notifyAllowed: boolean;
  effectiveMode: HomeNotifyModeV1;
  skipReason: string | null;
}

/**
 * Push はライトと独立。
 * 見送りは警戒解除・一時停止・通知OFF。
 */
export function resolveToyoshimaNotifyGateV1(input: {
  rules: ReturnType<typeof getHomeSecurityRulesV1>;
  sensorMode?: HomeNotifyModeV1 | null;
}): ToyoshimaNotifyGateV1 {
  const rules = input.rules;
  const customerMode = deriveCustomerSecurityModeV1(rules);
  const paused = isHomeSecurityPausedV1(rules);
  const sensorMode = isHomeNotifyModeV1(input.sensorMode)
    ? input.sensorMode
    : "critical";

  if (customerMode === "disarmed") {
    return {
      customerMode,
      armed: false,
      notifyAllowed: false,
      effectiveMode: "off",
      skipReason: "警戒解除中",
    };
  }
  if (paused) {
    return {
      customerMode,
      armed: false,
      notifyAllowed: false,
      effectiveMode: sensorMode,
      skipReason: "一時停止中",
    };
  }
  if (sensorMode === "off") {
    return {
      customerMode,
      armed: true,
      notifyAllowed: false,
      effectiveMode: "off",
      skipReason: "通知OFF",
    };
  }

  return {
    customerMode,
    armed: true,
    notifyAllowed: true,
    effectiveMode: sensorMode,
    skipReason: null,
  };
}

/** テストから現在時刻を固定する。null で実時刻に戻す */
let toyoshimaNowOverrideMsV1: number | null = null;

export function setToyoshimaNowForTestV1(at: Date | string | null): void {
  if (at == null) {
    toyoshimaNowOverrideMsV1 = null;
    return;
  }
  const ms = at instanceof Date ? at.getTime() : Date.parse(String(at));
  toyoshimaNowOverrideMsV1 = Number.isFinite(ms) ? ms : null;
}

function toyoshimaNowV1(): Date {
  return toyoshimaNowOverrideMsV1 == null
    ? new Date()
    : new Date(toyoshimaNowOverrideMsV1);
}

/**
 * 夜間は昼間テストを無視してライト連動する。
 * 日中だけ forceRelayTest を見る。
 * 時刻は JST（UTC+9、日本は夏時間なし）。
 */
export function shouldToyoshimaDriveSensorLightsV1(
  rules: ReturnType<typeof getHomeSecurityRulesV1>,
  at: Date = new Date()
): boolean {
  const mode = deriveCustomerSecurityModeV1(rules);
  if (mode === "disarmed") return false;
  if (isHomeSecurityPausedV1(rules, at)) return false;
  const window = deliveredLightScheduleV1(rules, at);
  const night = isHomeScheduleWindowActiveV1(
    window.scheduleStart,
    window.scheduleEnd,
    at
  );
  if (night) return true;
  return rules.forceRelayTest === true;
}

function formatToyoshimaJstV1(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function toyoshimaEventTitleV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): string {
  return toyoshimaDiDisplayNameV1(di);
}

function toyoshimaEventTypeV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): string {
  if (building === "main") {
    return di === 1
      ? "toyoshima_main_beam_far"
      : "toyoshima_main_beam_near";
  }
  return di === 1
    ? "toyoshima_detached_road"
    : "toyoshima_detached_path";
}

/** 同一センサーの再通知クールダウン（45秒で必ず解除） */
export const TOYOSHIMA_NOTIFY_COOLDOWN_MS_V1 = 45_000;
/** /event の二重POSTだけ止める短い窓 */
export const TOYOSHIMA_EVENT_BURST_MS_V1 = 2_000;
const lastToyoshimaNotifyAtV1 = new Map<string, number>();
const lastToyoshimaDiStateV1: Record<
  ToyoshimaBuildingIdV1,
  { "1": string; "2": string }
> = {
  main: { "1": "unknown", "2": "unknown" },
  detached: { "1": "unknown", "2": "unknown" },
};
const toyoshimaNotifyResetTimersV1 = new Map<string, ReturnType<typeof setTimeout>>();

function toyoshimaNotifyDedupKeyV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): string {
  return `${building}:${di}`;
}

function releaseToyoshimaNotifyStopperV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): void {
  const key = toyoshimaNotifyDedupKeyV1(building, di);
  lastToyoshimaNotifyAtV1.delete(key);
  /* DI状態は物理OFFまで保持する。
   * off に戻すと次の HB が再発報する */
  const timer = toyoshimaNotifyResetTimersV1.get(key);
  if (timer) {
    clearTimeout(timer);
    toyoshimaNotifyResetTimersV1.delete(key);
  }
  console.log(`[toyoshima] notify cooldown cleared ${key}`);
}

function markToyoshimaNotifyFiredV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): void {
  const key = toyoshimaNotifyDedupKeyV1(building, di);
  lastToyoshimaNotifyAtV1.set(key, Date.now());
  lastToyoshimaDiStateV1[building][String(di) as "1" | "2"] = "on";
  const prev = toyoshimaNotifyResetTimersV1.get(key);
  if (prev) clearTimeout(prev);
  /* 45秒後は時間ガードだけ外す。DIは戻さない */
  toyoshimaNotifyResetTimersV1.set(
    key,
    setTimeout(() => {
      releaseToyoshimaNotifyStopperV1(building, di);
    }, TOYOSHIMA_NOTIFY_COOLDOWN_MS_V1)
  );
}

function isToyoshimaNotifyDuplicateV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1,
  windowMs: number = TOYOSHIMA_NOTIFY_COOLDOWN_MS_V1
): boolean {
  const last = lastToyoshimaNotifyAtV1.get(
    toyoshimaNotifyDedupKeyV1(building, di)
  );
  if (last == null) return false;
  return Date.now() - last < windowMs;
}

/** テスト用 · ストッパーを即時解除する */
export function releaseToyoshimaNotifyStopperForTestV1(
  building: ToyoshimaBuildingIdV1,
  di: ToyoshimaDiChannelV1
): void {
  releaseToyoshimaNotifyStopperV1(building, di);
}

/**
 * センサー検知の通知ディスパッチ。
 * DO 制御とは独立に走らせる前提で、
 * 例外は内部で握りつぶして false を返す。
 * 発報履歴は Push の可否によらず必ず残す。
 */
async function dispatchToyoshimaSensorNotifyV1(input: {
  homeSiteId: string;
  building: ToyoshimaBuildingIdV1;
  di: ToyoshimaDiChannelV1;
  title: string;
  eventType: string;
  notifyMode: HomeNotifyModeV1;
  /** 警戒状態から見て通知してよいか */
  notifyAllowed: boolean;
  /** 通知しない理由（履歴に残す） */
  skipReason?: string | null;
  snapshotUrl?: string | null;
  detail?: Record<string, unknown>;
}): Promise<boolean> {
  const sensorId = resolveToyoshimaSensorIdV1(input.building, input.di);
  const sensorLabel = toyoshimaDiDisplayNameV1(input.di);
  const detectedAt = nowIso();
  const detectedAtJst = formatToyoshimaJstStampV1(new Date(detectedAt));
  const gate = await applySensorPushGateV1({
    siteId: input.homeSiteId,
    di: input.di,
    siteName: "豊島邸",
  });
  const pushAllowed =
    input.notifyAllowed && isHomeNotifyAnyPushV1(input.notifyMode);
  const skipReason = pushAllowed
    ? null
    : input.skipReason || `通知設定 ${input.notifyMode}`;

  console.log(
    `[toyoshima] notify gate sensorId=${sensorId}` +
      ` title=${input.title}` +
      ` mode=${input.notifyMode}` +
      ` allowed=${input.notifyAllowed}` +
      ` pushAllowed=${pushAllowed}` +
      (skipReason ? ` skip=${skipReason}` : "")
  );

  /* 発報履歴（センサー名つき）を先に確定させる */
  try {
    recordSystemLogV1({
      siteId: input.homeSiteId,
      category: "sensor_alert",
      message: `${gate.logPrefix}${detectedAtJst}｜${sensorLabel}｜${input.title}`,
      detail: {
        ...(input.detail ?? {}),
        building: input.building,
        di: input.di,
        sensorId,
        sensorLabel,
        sensorName: sensorLabel,
        detectedAt,
        detectedAtJst,
        timeZone: "Asia/Tokyo",
        notifyMode: input.notifyMode,
        pushAllowed,
        skipReason,
        forcePush: pushAllowed,
      },
      actor: "rp2350",
    });
  } catch (err) {
    console.error("[toyoshima] sensor history failed:", err);
  }

  if (!pushAllowed) {
    console.warn(
      `[toyoshima] push skipped sensorId=${sensorId} reason=${skipReason}`
    );
    try {
      recordSystemLogV1({
        siteId: input.homeSiteId,
        category: "push_notify",
        message: `Push見送り ${sensorLabel}`,
        detail: {
          sensorId,
          sensorLabel,
          sensorName: sensorLabel,
          detectedAt,
          detectedAtJst,
          skipReason,
          notifyMode: input.notifyMode,
        },
        actor: "rp2350",
      });
    } catch (err) {
      console.error("[toyoshima] push skip log failed:", err);
    }
    return false;
  }

  if (pushAllowed && !gate.allowCustomerPush) {
    if (gate.reason !== "maintenance") return false;
    const staff = await sendToyoshimaPush({
      title: input.title,
      body: `${sensorLabel}が反応しました（豊島邸）`,
      eventType: input.eventType,
      severity: "critical",
      snapshotUrl: input.snapshotUrl,
      audience: "toms",
      url: "/app/security",
    });
    return staff.success;
  }
  /* 許可時は必ず sendWebPush を await する */
  let pushSent = false;
  let pushError: string | null = null;
  let attempted = 0;
  let sent = 0;
  try {
    const result = await sendToyoshimaPush({
      title: input.title,
      body: `${sensorLabel}が反応しました（豊島邸）`,
      eventType: input.eventType,
      severity: "critical",
      snapshotUrl: input.snapshotUrl,
    });
    pushSent = result.success;
    pushError = result.error ?? null;
    attempted = result.attempted ?? 0;
    sent = result.sent ?? 0;
    if (pushSent) {
      markSensorCustomerPushV1(input.homeSiteId, input.di);
    }
  } catch (err) {
    pushError = err instanceof Error ? err.message : String(err);
    console.error(`Push Send Error: ${pushError}`, err);
    pushSent = false;
  }

  try {
    recordSystemLogV1({
      siteId: input.homeSiteId,
      category: "push_notify",
      message: pushSent
        ? `Push送信 ${sensorLabel}`
        : `Push送信失敗 ${sensorLabel}`,
      detail: {
        sensorId,
        eventType: input.eventType,
        pushSent,
        error: pushError,
        attempted,
        sent,
        vapid: isVapidConfigured(),
        skipReason,
        forcePush: pushAllowed,
      },
      actor: "rp2350",
    });
  } catch (err) {
    console.error("[toyoshima] push result log failed:", err);
  }

  return pushSent;
}

/** 外周（DI1）検知時刻。DIRECT の至近単独では DO3 を出さない */
const toyoshimaFarBeamAtMsV1 = new Map<string, number>();

/** 2STEP 至近の点灯中＋消灯後に、同じ DI2 を無視する */
export const TOYOSHIMA_NEAR_RETRIGGER_COOLDOWN_MS_V1 = 5_000;
const nearOutputLockUntilMsV1 = new Map<string, number>();

function reserveToyoshima2StepNearOutputV1(
  siteId: string,
  rules: ReturnType<typeof getHomeSecurityRulesV1>
): "locked" | "armed" | "open" {
  if (parseHomeSecurityModeV1(rules.securityMode, "2STEP") !== "2STEP") {
    return "open";
  }
  const id = resolveHomeSiteId(siteId);
  if (Date.now() < (nearOutputLockUntilMsV1.get(id) ?? 0)) {
    return "locked";
  }
  const customerMode = deriveCustomerSecurityModeV1(rules);
  const beamActive = customerMode === "away" || customerMode === "home";
  const drive =
    beamActive &&
    shouldToyoshimaDriveSensorLightsV1(rules, toyoshimaNowV1());
  if (!drive) return "open";
  const lightMs = (rules.lightingDurationSec ?? 45) * 1000;
  const flashMs =
    rules.flashEnabled !== false
      ? (rules.flashDurationSec ?? 15) * 1000
      : 0;
  nearOutputLockUntilMsV1.set(
    id,
    Date.now() +
      Math.max(lightMs, flashMs) +
      TOYOSHIMA_NEAR_RETRIGGER_COOLDOWN_MS_V1
  );
  return "armed";
}

/** 点灯中の再検知は Push せず、消灯期限だけ最新の秒数で伸ばす */
function extendToyoshima2StepNearHoldV1(
  siteId: string,
  rules: ReturnType<typeof getHomeSecurityRulesV1>
): void {
  if (!shouldToyoshimaDriveSensorLightsV1(rules, toyoshimaNowV1())) {
    return;
  }
  const id = resolveHomeSiteId(siteId);
  const durationMs = (rules.lightingDurationSec ?? 45) * 1000;
  const flashOn = rules.flashEnabled !== false;
  const flashMs = flashOn ? (rules.flashDurationSec ?? 15) * 1000 : 0;
  holdSteadyOutput("main", 1, durationMs);
  holdSteadyOutput("main", 2, durationMs);
  if (flashOn) {
    holdSteadyOutput("main", 3, flashMs);
  } else {
    releaseToyoshimaOutputV1("main", 3);
  }
  nearOutputLockUntilMsV1.set(
    id,
    Date.now() +
      Math.max(durationMs, flashMs) +
      TOYOSHIMA_NEAR_RETRIGGER_COOLDOWN_MS_V1
  );
  queueToyoshimaDeviceCommandV1({
    building: "main",
    command: "sensor_near",
    channels: flashOn ? [1, 2, 3] : [1, 2],
    durationMs,
  });
}

function markToyoshimaFarBeamV1(siteId: string): void {
  toyoshimaFarBeamAtMsV1.set(siteId, Date.now());
}

function isToyoshimaNearStagedV1(
  siteId: string,
  perimeterTimeoutSec: number
): boolean {
  const seen = toyoshimaFarBeamAtMsV1.get(siteId);
  if (seen == null) return false;
  const windowMs = Math.max(1, perimeterTimeoutSec) * 1000;
  return Date.now() - seen <= windowMs;
}

/**
 * 遠近威嚇点滅。
 * 外周: DO1 点滅。DO2 と DO3 は出さない。
 * 遠のあとの至近: DO1/DO2 点滅。フラッシュ連動ONのときだけ DO3 を点ける。
 * 遠の履歴が無い至近（す抜け）: DO1 と DO2 だけ常時点灯。DO3 は出さない。
 * 点灯維持時間が来たら実機が全 DO を消す。
 */
function driveTwoStageBlinkMainV1(input: {
  rules: ReturnType<typeof getHomeSecurityRulesV1>;
  isFar: boolean;
  beamActive: boolean;
  flashEnabled: boolean;
  nearAlone: boolean;
}): void {
  const drive =
    input.beamActive &&
    shouldToyoshimaDriveSensorLightsV1(input.rules, toyoshimaNowV1());
  const lightMs = (input.rules.lightingDurationSec ?? 45) * 1000;
  const flashMs = (input.rules.flashDurationSec ?? 15) * 1000;
  const at = nowIso();
  if (!drive) {
    appendTimeline({
      at,
      building: "main",
      kind: "manual",
      title: "遠近威嚇点滅 · 日中はライト省略",
      detail: "two_stage_blink",
    });
    return;
  }
  if (input.isFar) {
    startRelayBlink("main", 1, lightMs);
    releaseToyoshimaOutputV1("main", 2);
    releaseToyoshimaOutputV1("main", 3);
    appendTimeline({
      at,
      building: "main",
      kind: "manual",
      title: "外周 威嚇（ライト1点滅）",
      detail: "two_stage_blink · DO2もDO3も出さない",
    });
    queueToyoshimaDeviceCommandV1({
      building: "main",
      command: "sensor_far",
      channels: [1],
      durationMs: lightMs,
    });
    return;
  }
  if (input.nearAlone) {
    holdSteadyOutput("main", 1, lightMs);
    holdSteadyOutput("main", 2, lightMs);
    releaseToyoshimaOutputV1("main", 3);
    appendTimeline({
      at,
      building: "main",
      kind: "manual",
      title: "至近単独 作業灯（ライト1+2点灯・点滅なし）",
      detail: "two_stage_blink · DO3なし",
    });
    queueToyoshimaDeviceCommandV1({
      building: "main",
      command: "work_light",
      channels: [1, 2],
      durationMs: lightMs,
    });
    return;
  }
  const flashOn = input.flashEnabled;
  startRelayBlink("main", 1, lightMs);
  startRelayBlink("main", 2, lightMs);
  if (flashOn) {
    holdSteadyOutput("main", 3, flashMs);
  } else {
    releaseToyoshimaOutputV1("main", 3);
  }
  appendTimeline({
    at,
    building: "main",
    kind: "manual",
    title: flashOn
      ? "至近 威嚇（ライト1+2点滅・フラッシュ点灯）"
      : "至近 威嚇（ライト1+2点滅・フラッシュなし）",
    detail: "two_stage_blink",
  });
  queueToyoshimaDeviceCommandV1({
    building: "main",
    command: "sensor_near",
    channels: flashOn ? [1, 2, 3] : [1, 2],
    durationMs: lightMs,
  });
}

/** 母屋：遠近2段階検知 → ライト／フラッシュ連動
 * 2STEP の至近は DO1+DO2。フラッシュ連動ONなら DO3 も点ける。
 * DIRECT の至近単独だけ DO3 を出さない。
 * Push は processToyoshimaSecurityEventV1 側で独立発火 */
async function handleMainBeamDetect(
  siteId: string,
  di: ToyoshimaDiChannelV1
): Promise<void> {
  const homeId = resolveHomeSiteId(siteId);
  const rules = getHomeSecurityRulesV1(homeId);
  const customerMode = deriveCustomerSecurityModeV1(rules);
  const securityMode = parseHomeSecurityModeV1(
    rules.securityMode,
    "2STEP"
  );
  const flashEnabled = rules.flashEnabled !== false;
  const isFar = di === 1;
  /* 解除以外は外周・至近とも有効 */
  const beamActive =
    customerMode === "away" || customerMode === "home";

  const diState = findDi(runtime.main, di);
  if (diState) diState.state = "detecting";

  const title = toyoshimaDiDisplayNameV1(di);
  const at = nowIso();
  const snapshot = captureSecurityAlarmSnapshotV1({
    eventKind: "main_beam",
    at,
    customerCode: "TOYOSHIMA001",
  });
  appendTimeline({
    at,
    building: "main",
    kind: "main_beam",
    title,
    detail: toyoshimaDiDisplayNameV1(di),
    snapshot,
  });

  runtime.alarmLatch = beamActive;
  touchToyoshimaDeviceCommV1("main");

  if (isFar) {
    markToyoshimaFarBeamV1(homeId);
  }
  const nearAlone =
    !isFar &&
    !isToyoshimaNearStagedV1(homeId, rules.perimeterTimeoutSec ?? 120);
  if (securityMode === "two_stage_blink") {
    driveTwoStageBlinkMainV1({
      rules,
      isFar,
      beamActive,
      flashEnabled,
      nearAlone,
    });
    const timer = setTimeout(() => {
      if (diState) diState.state = "normal";
    }, 5000);
    unrefHandle(timer);
    return;
  }
  const nearFirst =
    !isFar &&
    !isToyoshimaNearStagedV1(homeId, rules.perimeterTimeoutSec ?? 120);
  const silent = securityMode === "SILENT";
  const full =
    !silent && (securityMode === "DIRECT" || !isFar);
  /* 夜間は昼間テストを見ず無条件で点灯する */
  const driveRelays =
    Boolean(beamActive) &&
    !silent &&
    shouldToyoshimaDriveSensorLightsV1(rules, toyoshimaNowV1());
  const flashOn =
    driveRelays &&
    full &&
    flashEnabled &&
    (securityMode === "2STEP" || !nearFirst);
  const durationMs = (rules.lightingDurationSec ?? 45) * 1000;
  const flashMs = (rules.flashDurationSec ?? 15) * 1000;
  if (driveRelays) {
    if (!full || isFar) {
      holdSteadyOutput("main", 1, durationMs);
    }
    if (full) {
      holdSteadyOutput("main", 1, durationMs);
      holdSteadyOutput("main", 2, durationMs);
    }
    if (securityMode === "2STEP" && (isFar || !flashOn)) {
      if (isFar) releaseToyoshimaOutputV1("main", 2);
      releaseToyoshimaOutputV1("main", 3);
    }
    const lightTitle = !full
      ? "防犯ライト1 点灯（外周）"
      : securityMode === "2STEP"
        ? flashOn
          ? "防犯ライト1+2 点灯（至近・フラッシュ連動）"
          : "防犯ライト1+2 点灯（至近・フラッシュなし）"
        : nearFirst
          ? "防犯ライト1+2 点灯（至近単独・フラッシュなし）"
          : "防犯ライト1+2 点灯（至近／即時）";
    appendTimeline({
      at,
      building: "main",
      kind: "manual",
      title: lightTitle,
      detail: nearFirst
        ? `母屋 至近が先 · ${securityMode}`
        : `母屋 2STEP · ${securityMode}`,
    });
    queueToyoshimaDeviceCommandV1({
      building: "main",
      command: full ? "sensor_near" : "sensor_far",
      channels: !full ? [1] : flashOn ? [1, 2, 3] : [1, 2],
      durationMs,
    });
  }

  if (flashOn) {
    if (securityMode === "2STEP") {
      holdSteadyOutput("main", 3, flashMs);
    } else {
      startPatliteBlink("main", 3, flashMs);
    }
  }

  const diTimer = setTimeout(() => {
    if (diState) diState.state = "normal";
  }, 5000);
  unrefHandle(diTimer);
}

/** はなれ：DI1 駐車場 / DI2 ガレージ */
async function handleDetachedDi(
  siteId: string,
  di: ToyoshimaDiChannelV1
): Promise<void> {
  const homeId = resolveHomeSiteId(siteId);
  const rules = getHomeSecurityRulesV1(homeId);
  const customerMode = deriveCustomerSecurityModeV1(rules);
  /* 一時解除以外は外周センサーを有効 */
  const perimeterActive =
    customerMode === "away" || customerMode === "home";

  const diState = findDi(runtime.detached, di);
  if (diState) diState.state = "detecting";

  const isRoad = di === 1;
  const title = toyoshimaDiDisplayNameV1(di);
  const kind = isRoad ? "detached_road" : "detached_path";
  const at = nowIso();
  const snapshot = captureSecurityAlarmSnapshotV1({
    eventKind: kind,
    at,
    customerCode: "TOYOSHIMA001",
  });

  appendTimeline({
    at,
    building: "detached",
    kind,
    title,
    detail: title,
    snapshot,
  });

  runtime.alarmLatch = perimeterActive;
  touchToyoshimaDeviceCommV1("detached");

  const light = findDo(runtime.detached, 1);
  if (
    perimeterActive &&
    shouldToyoshimaDriveSensorLightsV1(rules, toyoshimaNowV1()) &&
    light
  ) {
    light.on = true;
    appendTimeline({
      at,
      building: "detached",
      kind: "manual",
      title: isRoad
        ? "外側防犯ライト点灯（駐車場連動）"
        : "外側防犯ライト点灯（ガレージ連動）",
      detail: isRoad ? "駐車場 DI1 連動" : "ガレージ DI2 連動",
    });
    setTimeout(() => {
      light.on = false;
    }, rules.lightingDurationSec * 1000);
  }

  /* おでかけ警戒 + パトライト威嚇ON のみ */
  if (
    customerMode === "away" &&
    rules.patliteThreatEnabled !== false
  ) {
    startPatliteBlink("detached", 2, rules.di2AlertDurationSec * 1000);
  }

  setTimeout(() => {
    if (diState) diState.state = "normal";
  }, 5000);
}

/** 顧客警戒モード変更を履歴へ追記（既存行は消さない） */
export function recordToyoshimaModeChangeV1(modeLabel: string): void {
  appendTimeline({
    at: nowIso(),
    building: "main",
    kind: "mode_change",
    title: `警戒モード変更：${modeLabel}`,
    detail: "お客様画面から切替",
  });
}

/** DI 立上りイベント（API / 実機 POST 用）
 * Push を先に起動し、ライト制御の例外では落とさない */
export async function processToyoshimaSecurityEventV1(input: {
  siteId?: string;
  building: ToyoshimaBuildingIdV1;
  di: number;
  deviceId?: string;
  source?: string;
}): Promise<{
  ok: boolean;
  pushSent: boolean;
  message: string;
  sensorLabel: string;
}> {
  const siteId = resolveHomeSiteId(
    String(input.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1)
  );
  findHomeSiteV1(siteId);

  const di = Number(input.di) as ToyoshimaDiChannelV1;
  if (di !== 1 && di !== 2) {
    throw new Error("di must be 1 or 2");
  }

  const building = input.building;
  const sensorId = resolveToyoshimaSensorIdV1(building, di);
  const sensorLabel = toyoshimaSensorLabelV1(building, di);
  const title = toyoshimaEventTitleV1(building, di);
  const eventType = toyoshimaEventTypeV1(building, di);
  console.log(
    `[toyoshima] event recv building=${building} di=${di}` +
      ` siteId=${siteId} sensorId=${sensorId}` +
      ` label=${sensorLabel}` +
      (input.deviceId ? ` deviceId=${input.deviceId}` : "") +
      (input.source ? ` source=${input.source}` : "")
  );

  const rules = getHomeSecurityRulesV1(siteId);
  if (building === "main" && di === 2) {
    const nearGate = reserveToyoshima2StepNearOutputV1(siteId, rules);
    if (nearGate === "locked") {
      extendToyoshima2StepNearHoldV1(siteId, rules);
      console.log(
        `[toyoshima] near hold extended building=main di=2 siteId=${siteId}` +
          ` sec=${rules.lightingDurationSec}`
      );
      return {
        ok: true,
        pushSent: false,
        message: title,
        sensorLabel,
      };
    }
  }
  const sensorMode =
    sensorId === "main_beam_far"
      ? rules.notifyMainFarMode || rules.notifyStagedMode || "critical"
      : sensorId === "main_beam_near"
        ? rules.notifyMainNearMode || rules.notifyStagedMode || "critical"
        : sensorId === "detached_road"
          ? rules.notifyDi1Mode || "critical"
          : rules.notifyDi2Mode || "critical";
  const gate = resolveToyoshimaNotifyGateV1({ rules, sensorMode });
  const fromHeartbeat = input.source === "heartbeat";
  /* /event の初回は止めない。二重POSTだけ 2秒で弾く。
   * heartbeat は同一ONの再送だけ止める。 */
  const skipPush = fromHeartbeat
    ? isToyoshimaNotifyDuplicateV1(building, di)
    : isToyoshimaNotifyDuplicateV1(
        building,
        di,
        TOYOSHIMA_EVENT_BURST_MS_V1
      );
  if (skipPush) {
    console.log(
      `[toyoshima] event skipped (dedup) ${building} DI${di}` +
        ` source=${input.source || "event"}`
    );
    lastToyoshimaDiStateV1[building][String(di) as "1" | "2"] = "on";
    return {
      ok: true,
      pushSent: false,
      message: title,
      sensorLabel,
    };
  }
  markToyoshimaNotifyFiredV1(building, di);

  /* Push を先に完走させてからリレーする */
  let pushSent = false;
  try {
    pushSent = await trackToyoshimaNotifyV1(
      dispatchToyoshimaSensorNotifyV1({
        homeSiteId: siteId,
        building,
        di,
        title,
        eventType,
        notifyMode: gate.effectiveMode,
        notifyAllowed: gate.notifyAllowed,
        skipReason: gate.skipReason,
        detail: {
          customerMode: gate.customerMode,
          armed: gate.armed,
          source: input.source || "event",
          deviceId: input.deviceId || null,
        },
      })
    );
  } catch (err) {
    console.error(`Push Send Error: notify rejected`, err);
    pushSent = false;
  }

  try {
    if (building === "main") {
      await handleMainBeamDetect(siteId, di);
    } else {
      await handleDetachedDi(siteId, di);
    }
  } catch (err) {
    console.error(
      "[toyoshima] relay path failed (notify continues):",
      err
    );
  }
  console.log(
    `[toyoshima] event done building=${building} di=${di}` +
      ` pushSent=${pushSent} mode=${gate.customerMode}`
  );
  return {
    ok: true,
    pushSent,
    message: title,
    sensorLabel,
  };
}

/**
 * ハートビートはセンサー発報に使わない。
 * DI の立上りは POST /event だけが通知する。
 */
export async function ingestToyoshimaHeartbeatInputsV1(_input: {
  siteId?: string;
  building: ToyoshimaBuildingIdV1;
  deviceId?: string;
  inputStates?: unknown;
}): Promise<number> {
  return 0;
}

/** 手動 DO 操作（PWA トグル / テスト） */
export function applyToyoshimaManualControlV1(input: {
  siteId?: string;
  building: ToyoshimaBuildingIdV1;
  action:
    | "do1_on"
    | "do1_off"
    | "do2_on"
    | "do2_off"
    | "do3_on"
    | "do3_off"
    | "patlite_test";
  actor?: string;
  /** false なら実機キューへ積まない（一括側でまとめる） */
  queueDevice?: boolean;
}): { ok: boolean; state: ToyoshimaBuildingStateV1 } {
  const siteId = resolveHomeSiteId(
    String(input.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1)
  );
  const building = getBuilding(input.building);
  const actor = input.actor ?? "app";
  const queueDevice = input.queueDevice !== false;
  touchToyoshimaDeviceCommV1(input.building);

  if (input.action === "patlite_test") {
    const ch = input.building === "main" ? 3 : 2;
    startPatliteBlink(input.building, ch as ToyoshimaDoChannelV1, 10_000);
    /* 手動テストは昼夜を無視して実機へ即時キック */
    if (queueDevice) {
      queueToyoshimaDeviceCommandV1({
        building: input.building,
        command: input.building === "main" ? "flash_test" : "patlite_test",
        channels: [ch],
        durationMs: 15_000,
      });
    }
    appendTimeline({
      at: nowIso(),
      building: input.building,
      kind: "patlite_test",
      title: `${building.label} パトライト手動テスト`,
    });
    recordSystemLogV1({
      siteId,
      category: "manual_control",
      message: `${building.label} パトライト手動テスト`,
      actor,
    });
    return { ok: true, state: building };
  }

  const map: Record<string, { ch: ToyoshimaDoChannelV1; on: boolean }> = {
    do1_on: { ch: 1, on: true },
    do1_off: { ch: 1, on: false },
    do2_on: { ch: 2, on: true },
    do2_off: { ch: 2, on: false },
    do3_on: { ch: 3, on: true },
    do3_off: { ch: 3, on: false },
  };
  const spec = map[input.action];
  if (!spec) {
    return { ok: false, state: building };
  }

  const dout = findDo(building, spec.ch);
  if (!spec.on) {
    releaseToyoshimaOutputV1(input.building, spec.ch);
    nearOutputLockUntilMsV1.delete(siteId);
  } else if (dout) {
    dout.on = true;
    dout.blinking = false;
  }

  /* PWA 手動はスケジュール外でも実機リレーを動かす */
  if (queueDevice) {
    queueToyoshimaDeviceCommandV1({
      building: input.building,
      command: input.action,
      channels: [spec.ch],
    });
  }

  appendTimeline({
    at: nowIso(),
    building: input.building,
    kind: "manual",
    title: `${building.label} ${dout?.label ?? "DO"} ${spec.on ? "ON" : "OFF"}`,
  });

  recordSystemLogV1({
    siteId,
    category: "manual_control",
    message: `${building.label} DO${spec.ch} ${spec.on ? "ON" : "OFF"}`,
    detail: { building: input.building, do: spec.ch, on: spec.on },
    actor,
  });

  return { ok: true, state: building };
}

/** DO ワンショット強制出力（配線テスト用） */
export function pulseToyoshimaDoV1(input: {
  siteId?: string;
  building: ToyoshimaBuildingIdV1;
  channel: 1 | 2 | 3;
  durationMs?: number;
  actor?: string;
}): { ok: boolean; message: string } {
  const durationMs = Math.max(
    500,
    Math.min(3000, Math.round(Number(input.durationMs) || 1000))
  );
  const onAction =
    input.channel === 1
      ? "do1_on"
      : input.channel === 2
        ? "do2_on"
        : "do3_on";
  const offAction =
    input.channel === 1
      ? "do1_off"
      : input.channel === 2
        ? "do2_off"
        : "do3_off";

  applyToyoshimaManualControlV1({
    siteId: input.siteId,
    building: input.building,
    action: onAction,
    actor: input.actor ?? "operator-pro",
    queueDevice: false,
  });
  queueToyoshimaDeviceCommandV1({
    building: input.building,
    command: `ch${input.channel}_pulse_${durationMs}`,
    channels: [input.channel],
    durationMs,
  });

  setTimeout(() => {
    applyToyoshimaManualControlV1({
      siteId: input.siteId,
      building: input.building,
      action: offAction,
      actor: input.actor ?? "operator-pro",
    });
  }, durationMs);

  const building = getBuilding(input.building);
  return {
    ok: true,
    message: `${building.label} DO${input.channel} を ${durationMs}ms テストON`,
  };
}

/** 顧客向けに建物カードのラベルを整形 */
function mapToyoshimaBuildingForCustomerV1(
  building: ToyoshimaBuildingStateV1
): ToyoshimaBuildingStateV1 {
  return {
    ...building,
    controllerLabel: customerControllerLabelV1(building.controllerLabel),
    di: building.di.map((row) => ({
      ...row,
      label: customerIoLabelV1(row.label),
    })),
    do: building.do.map((row) => ({
      ...row,
      label: customerIoLabelV1(row.label),
    })),
  };
}

/** 通知モードの日本語ラベル */
function toyoshimaNotifyModeLabelV1(mode: HomeNotifyModeV1): string {
  if (mode === "critical") return "緊急通知ON";
  if (mode === "silent") return "サイレント";
  return "OFF";
}

/** センサー別通知設定（UI 用） */
function buildToyoshimaNotifySensorsV1(
  rules: ReturnType<typeof getHomeSecurityRulesV1>
): ToyoshimaNotifySensorV1[] {
  return [
    {
      id: "detached_road",
      label: toyoshimaDiDisplayNameV1(1),
      mode: rules.notifyDi1Mode,
      modeLabel: toyoshimaNotifyModeLabelV1(rules.notifyDi1Mode),
    },
    {
      id: "detached_path",
      label: toyoshimaDiDisplayNameV1(2),
      mode: rules.notifyDi2Mode,
      modeLabel: toyoshimaNotifyModeLabelV1(rules.notifyDi2Mode),
    },
    {
      id: "main_beam_far",
      label: toyoshimaDiDisplayNameV1(1),
      mode: rules.notifyMainFarMode || rules.notifyStagedMode,
      modeLabel: toyoshimaNotifyModeLabelV1(
        rules.notifyMainFarMode || rules.notifyStagedMode
      ),
    },
    {
      id: "main_beam_near",
      label: toyoshimaDiDisplayNameV1(2),
      mode: rules.notifyMainNearMode || rules.notifyStagedMode,
      modeLabel: toyoshimaNotifyModeLabelV1(
        rules.notifyMainNearMode || rules.notifyStagedMode
      ),
    },
  ];
}

function buildToyoshimaAlarmStateV1(): ToyoshimaAlarmStateV1 {
  const items: string[] = [];
  if (runtime.main.di.some((d) => d.state === "detecting")) {
    const far = runtime.main.di.find((d) => d.ch === 1 && d.state === "detecting");
    items.push(
      far ? TOYOSHIMA_DI1_DISPLAY_V1 : TOYOSHIMA_DI2_DISPLAY_V1
    );
  }
  if (runtime.detached.di.some((d) => d.state === "detecting")) {
    const det = runtime.detached.di.find((d) => d.state === "detecting");
    items.push(
      det?.ch === 1 ? TOYOSHIMA_DI1_DISPLAY_V1 : TOYOSHIMA_DI2_DISPLAY_V1
    );
  }
  if (runtime.detached.do.some((d) => d.blinking)) {
    items.push("はなれ パトライト作動中");
  }
  if (runtime.main.do.some((d) => d.blinking)) {
    items.push("母屋 フラッシュライト作動中");
  }
  for (const building of ["main", "detached"] as ToyoshimaBuildingIdV1[]) {
    if (
      unitPresenceV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, building) === "planned"
    ) {
      continue;
    }
    const comm = runtime.deviceComm[building];
    if (
      comm.boardTempC != null &&
      comm.boardTempC >= TOYOSHIMA_BOARD_TEMP_WARN_C_V1
    ) {
      const label = building === "main" ? "主装置" : "子機";
      items.push(
        `${label} 盤内高温（${comm.boardTempC.toFixed(1)}℃）`
      );
    }
  }
  const active = runtime.alarmLatch || items.length > 0;
  return {
    active,
    message: active ? items[0] || "警報発報中" : "発報はありません",
    items,
  };
}

/**
 * サマリーが見る母屋とはなれの、いちばん新しい心拍。
 * 未設置の子機は含めず、詳細画面と同じ時刻にする。
 */
function toyoshimaUiHeartbeatAtV1(): string | null {
  let slots: Array<{ at: string | null }> = [];
  try {
    slots = listToyoshimaHeartbeatAtsV1();
  } catch {
    return null;
  }
  const ids = ["main", "detached"] as const;
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const presence = unitPresenceV1(
      HOME_JP_TOYOSHIMA_SITE_ID_V1,
      id
    );
    if (!unitFeedsSiteSignalV1({ id, presence })) continue;
    const at = slots[i]?.at ?? null;
    if (!at) continue;
    const ms = Date.parse(at);
    if (!Number.isFinite(ms)) continue;
    if (ms >= latestMs) {
      latest = at;
      latestMs = ms;
    }
  }
  return latest;
}

function buildToyoshimaCommHealthV1(
  now: number = Date.now()
): ToyoshimaCommHealthV1 {
  const devices: ToyoshimaDeviceHealthV1[] = (
    ["main", "detached"] as ToyoshimaBuildingIdV1[]
  ).map((building) => {
    const comm = runtime.deviceComm[building];
    const hbAt = comm.lastHeartbeatAt;
    const online = isHeartbeatOnlineV1(
      hbAt,
      now,
      TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1
    );
    comm.online = online;
    getBuilding(building).online = online;
    const boardTempC = comm.boardTempC;
    const presence = unitPresenceV1(
      HOME_JP_TOYOSHIMA_SITE_ID_V1,
      building
    );
    return {
      building,
      label: building === "main" ? "主装置" : "子機",
      presence: presence === "planned" ? "planned" : "active",
      online,
      lastCommAt: comm.lastCommAt,
      lastHeartbeatAt: comm.lastHeartbeatAt,
      boardTempC,
      boardTempLabel: formatBoardTempLabelV1(boardTempC),
      boardTempLevel:
        boardTempC != null ? boardTempLevelV1(boardTempC) : "normal",
      customerBoardTempLabel: formatCustomerBoardTempLabelV1(
        boardTempC,
        "正常監視中"
      ),
      customerBoardTempLevel: customerBoardTempLevelV1(boardTempC),
    };
  });
  const watched = devices.filter((d) => d.presence !== "planned");
  const judge = watched.length ? watched : devices;
  const latestHb = judge
    .filter((d) => d.lastHeartbeatAt)
    .sort((a, b) =>
      String(b.lastHeartbeatAt).localeCompare(String(a.lastHeartbeatAt))
    )[0];
  const latest = judge
    .filter((d) => d.lastCommAt)
    .sort((a, b) =>
      String(b.lastCommAt).localeCompare(String(a.lastCommAt))
    )[0];
  const allOnline = judge.length > 0 && judge.every((d) => d.online);
  const mainDevice = devices.find((d) => d.building === "main");
  const mainTemp = mainDevice?.boardTempC ?? null;
  const mainLevel =
    mainTemp != null ? boardTempLevelV1(mainTemp) : "normal";
  const anyOverheat = judge.some(
    (d) =>
      d.boardTempC != null &&
      d.boardTempC >= TOYOSHIMA_BOARD_TEMP_WARN_C_V1
  );

  let onlineSummary = "🔴 オフライン（通信途絶）";
  const onlineDevices = judge.filter((d) => d.online);
  if (allOnline && devices.length > 0) {
    // UI 表示の SSOT · 実機稼働中を優先
    onlineSummary = "🟢 オンライン（実機稼働中）";
  } else if (onlineDevices.length > 0) {
    const names = onlineDevices.map((d) => d.label).join("・");
    onlineSummary = `🟢 オンライン（${names} 接続中）`;
  }
  if (onlineDevices.length > 0 && anyOverheat) {
    onlineSummary = "⚠️ 盤内高温警告";
  }

  const lastHeartbeatAt =
    toyoshimaUiHeartbeatAtV1() ??
    latestHb?.lastHeartbeatAt ??
    null;
  /* 表示は11分未満の心拍だけ。lastComm は使わない */
  const uiOnline = isHeartbeatUiOnlineV1(lastHeartbeatAt, now);
  if (!uiOnline) {
    onlineSummary = "🔴 オフライン（通信途絶）";
  } else if (!onlineSummary.startsWith("⚠️") && !onlineSummary.startsWith("🟢")) {
    /* 5分30秒の装置フラグが赤でも、11分未満は正常文言 */
    onlineSummary = "🟢 正常稼働中（オンライン）";
  }
  const customerOnline = uiOnline
    ? "🟢 正常稼働中（オンライン）"
    : "🔴 オフライン（通信途絶）";
  const operatorOnline = uiOnline
    ? onlineSummary.startsWith("⚠️")
      ? onlineSummary
      : "🟢 正常稼働中（オンライン）"
    : "🔴 オフライン（通信途絶）";
  const fw = buildToyoshimaFirmwareSsotV1();

  return {
    onlineSummary,
    lastCommAt: latest?.lastCommAt ?? null,
    lastCommLabel: latest?.label ?? "—",
    lastHeartbeatAt,
    boardTempC: mainTemp,
    boardTempLabel: formatBoardTempLabelV1(mainTemp),
    boardTempLevel: mainLevel,
    customerBoardTempLabel: formatCustomerBoardTempLabelV1(
      mainTemp,
      "正常監視中"
    ),
    customerBoardTempLevel: customerBoardTempLevelV1(mainTemp),
    devices,
    uiOnline,
    isHardwareOnline: uiOnline,
    customerOnline,
    operatorOnline,
    lastHeartbeatLabelJst: formatJstCommTimeV1(lastHeartbeatAt),
    confirmLabelJst: formatJstConfirmTimeV1(lastHeartbeatAt),
    firmwareVersion: fw.firmwareVersion,
    firmwareServerVersion: fw.firmwareServerVersion,
    firmwareLatest: fw.firmwareLatest,
    firmwareLabel: fw.firmwareLabel,
  };
}

/** /customer と /app が同じ判定を読む */
export function buildToyoshimaStatusSsotV1(
  nowMs: number = Date.now()
): ToyoshimaStatusSsotV1 {
  const health = buildToyoshimaCommHealthV1(nowMs);
  return {
    ssot: "toyoshima-commHealth",
    lastHeartbeatAt: health.lastHeartbeatAt,
    lastHeartbeatLabelJst: health.lastHeartbeatLabelJst,
    confirmLabelJst: health.confirmLabelJst,
    uiOnline: health.uiOnline,
    isHardwareOnline: health.isHardwareOnline,
    customerOnline: health.customerOnline,
    operatorOnline: health.operatorOnline,
    onlineSummary: health.onlineSummary,
    boardTempC: health.boardTempC,
    boardTempLabel: health.boardTempLabel,
    boardTempLevel: health.boardTempLevel,
    customerBoardTempLabel: health.customerBoardTempLabel,
    customerBoardTempLevel: health.customerBoardTempLevel,
    devices: health.devices,
    firmwareVersion: health.firmwareVersion,
    firmwareServerVersion: health.firmwareServerVersion,
    firmwareLatest: health.firmwareLatest,
    firmwareLabel: health.firmwareLabel,
  };
}

/**
 * Security Floor SOC 向けの豊島邸ハートビート SSOT。
 * remote-test の別系統スナップショットと二重化しない。
 */
/** テスト中は SQLite の古い心拍で上書きしない。 */
let heartbeatReadsMemoryOnly = false;

function newerHeartbeatSlotV1(
  memoryAt: string | null,
  memoryTemp: number | null,
  savedAt: string | null,
  savedTemp: number | null
): { at: string | null; tempC: number | null } {
  const memoryMs = memoryAt ? Date.parse(memoryAt) : Number.NaN;
  const savedMs = savedAt ? Date.parse(savedAt) : Number.NaN;
  const memoryOk = Number.isFinite(memoryMs);
  const savedOk = Number.isFinite(savedMs);
  if (savedOk && (!memoryOk || savedMs > memoryMs)) {
    return {
      at: savedAt,
      tempC: savedTemp ?? memoryTemp,
    };
  }
  if (memoryOk) {
    return {
      at: memoryAt,
      tempC: memoryTemp ?? savedTemp,
    };
  }
  return {
    at: null,
    tempC: memoryTemp ?? savedTemp,
  };
}

/**
 * 母屋とはなれの最終心拍。状態は書き換えない。
 * プロセスメモリと保存済みのうち、新しい受信を詳細と同じ源にする。
 */
export function listToyoshimaHeartbeatAtsV1(): Array<{
  at: string | null;
  tempC: number | null;
}> {
  const memory = [
    {
      at: runtime.deviceComm.main.lastHeartbeatAt,
      tempC: runtime.deviceComm.main.boardTempC,
    },
    {
      at: runtime.deviceComm.detached.lastHeartbeatAt,
      tempC: runtime.deviceComm.detached.boardTempC,
    },
  ];
  if (heartbeatReadsMemoryOnly || process.env.NODE_ENV === "test") {
    return memory;
  }
  const saved = loadToyoshimaHeartbeatStoreV1(
    HOME_JP_TOYOSHIMA_SITE_ID_V1
  );
  if (!saved) return memory;
  return [
    newerHeartbeatSlotV1(
      memory[0].at,
      memory[0].tempC,
      saved.main.lastHeartbeatAt,
      saved.main.boardTempC
    ),
    newerHeartbeatSlotV1(
      memory[1].at,
      memory[1].tempC,
      saved.detached.lastHeartbeatAt,
      saved.detached.boardTempC
    ),
  ];
}

export function getToyoshimaSocHeartbeatSnapshotV1(): {
  lastHeartbeatAt: string | null;
  deviceOnline: boolean;
  boardTempC: number | null;
  boardTempLabel: string;
  onlineSummary: string;
} {
  const health = buildToyoshimaCommHealthV1();
  return {
    lastHeartbeatAt: health.lastHeartbeatAt,
    deviceOnline: health.isHardwareOnline,
    boardTempC: health.boardTempC,
    boardTempLabel: health.boardTempLabel,
    onlineSummary: health.onlineSummary,
  };
}

const NOTIFY_SENSOR_FIELD: Record<
  ToyoshimaNotifySensorIdV1,
  | "notifyDi1Mode"
  | "notifyDi2Mode"
  | "notifyStagedMode"
  | "notifyMainFarMode"
  | "notifyMainNearMode"
> = {
  detached_road: "notifyDi1Mode",
  detached_path: "notifyDi2Mode",
  main_beam: "notifyStagedMode",
  main_beam_far: "notifyMainFarMode",
  main_beam_near: "notifyMainNearMode",
};

/** センサー通知モードを切替 */
export function updateToyoshimaNotifyModeV1(input: {
  siteId?: string;
  sensorId: ToyoshimaNotifySensorIdV1;
  mode: HomeNotifyModeV1;
  actor?: string;
}): { ok: boolean; rules: ReturnType<typeof getHomeSecurityRulesV1> } {
  const homeId = resolveHomeSiteId(
    String(input.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1)
  );
  if (!isHomeNotifyModeV1(input.mode)) {
    throw new Error("mode must be critical, silent, or off");
  }
  const field = NOTIFY_SENSOR_FIELD[input.sensorId];
  if (!field) {
    throw new Error("sensorId invalid");
  }
  const rules = updateHomeSecurityRulesV1(homeId, {
    [field]: input.mode,
  });
  recordSystemLogV1({
    siteId: homeId,
    category: "manual_control",
    message: `通知設定変更: ${input.sensorId} → ${input.mode}`,
    actor: input.actor ?? "customer-portal",
  });
  return { ok: true, rules };
}

/** 警報ラッチ解除・検知状態リセット */
export function clearToyoshimaAlarmsV1(input?: {
  siteId?: string;
  actor?: string;
}): { ok: boolean } {
  const homeId = resolveHomeSiteId(
    String(input?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1)
  );
  runtime.alarmLatch = false;
  runtime.main.di.forEach((d) => {
    d.state = "normal";
  });
  runtime.detached.di.forEach((d) => {
    d.state = "normal";
  });
  stopPatliteBlink("main", 3);
  stopPatliteBlink("detached", 2);
  recordSystemLogV1({
    siteId: homeId,
    category: "manual_control",
    message: "アラーム対応完了",
    actor: input?.actor ?? "customer-portal",
  });
  return { ok: true };
}

/** 防犯ライト一括 ON/OFF（パトライト除く） */
export function applyToyoshimaBulkLightsV1(input: {
  siteId?: string;
  action: "on" | "off";
  /** ON 時の自動消灯秒数（帰宅確認用・既定なし） */
  durationSec?: number;
  actor?: string;
}): { ok: boolean; durationSec?: number } {
  const on = input.action === "on";
  const actor = input.actor ?? "customer-portal";
  if (!on) {
    nearOutputLockUntilMsV1.clear();
    for (const building of ["main", "detached"] as ToyoshimaBuildingIdV1[]) {
      releaseToyoshimaOutputV1(building, 1);
      releaseToyoshimaOutputV1(building, 2);
      if (building === "main") {
        releaseToyoshimaOutputV1(building, 3);
      }
    }
  }
  for (const building of ["main", "detached"] as ToyoshimaBuildingIdV1[]) {
    touchToyoshimaDeviceCommV1(building);
    applyToyoshimaManualControlV1({
      building,
      action: on ? "do1_on" : "do1_off",
      actor,
      queueDevice: false,
    });
    if (building === "main") {
      applyToyoshimaManualControlV1({
        building,
        action: on ? "do2_on" : "do2_off",
        actor,
        queueDevice: false,
      });
    }
    /* 一括ONは母屋 CH1〜CH3 を強制 HIGH */
    queueToyoshimaDeviceCommandV1({
      building,
      command: on ? "bulk_on" : "bulk_off",
      channels: building === "main" ? [1, 2, 3] : [1],
      durationMs:
        on && input.durationSec != null
          ? Math.max(5, Math.min(180, Math.round(Number(input.durationSec) || 180))) *
            1000
          : undefined,
    });
  }
  const durationSec =
    on && input.durationSec != null
      ? Math.max(5, Math.min(180, Math.round(Number(input.durationSec) || 180)))
      : undefined;
  if (durationSec) {
    const timer = setTimeout(() => {
      applyToyoshimaBulkLightsV1({
        siteId: input.siteId,
        action: "off",
        actor: "auto-off",
      });
    }, durationSec * 1000);
    if (typeof (timer as NodeJS.Timeout).unref === "function") {
      (timer as NodeJS.Timeout).unref();
    }
    runtime.lightAutoOffTimers.push(timer);
  }
  appendTimeline({
    at: nowIso(),
    building: "main",
    kind: "manual",
    title: on
      ? durationSec
        ? `外構ライト点灯（${durationSec}秒）`
        : "照明を一括ON"
      : "照明を一括OFF",
    detail: "母屋・はなれの防犯ライト",
  });
  return { ok: true, durationSec };
}

/** RP2350 向け設定 JSON を返す（同期ボタン用） */
export function syncToyoshimaConfigToFirmwareV1(
  siteId?: string | null
): ReturnType<typeof buildHomeSecurityFirmwareRulesV1> {
  const homeId = resolveHomeSiteId(
    String(siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1)
  );
  touchToyoshimaDeviceCommV1("main");
  touchToyoshimaDeviceCommV1("detached");
  recordSystemLogV1({
    siteId: homeId,
    category: "manual_control",
    message: "主装置・子機へ設定を反映",
    actor: "customer-portal",
  });
  return buildHomeSecurityFirmwareRulesV1(homeId);
}

/** 模擬 Push 通知 */
export async function sendToyoshimaTestNotifyV1(
  siteId?: string | null
): Promise<{ ok: boolean; pushSent: boolean }> {
  const homeId = resolveHomeSiteId(
    String(siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1)
  );
  const pushSent = (
    await sendToyoshimaPush({
      title: "🔔 豊島邸 通知テスト",
      body: "Push通知が正常に届きました（豊島邸 Security）",
      eventType: "toyoshima_test_notify",
    })
  ).success;
  recordSystemLogV1({
    siteId: homeId,
    category: "manual_control",
    message: "通知テスト送信",
    detail: { pushSent },
    actor: "customer-portal",
  });
  return { ok: true, pushSent };
}

/** 動作ログレポート（テキスト） */
export function buildToyoshimaActivityReportV1(
  siteId?: string | null,
  options?: { includeStaff?: boolean }
): string {
  const includeStaff = options?.includeStaff === true;
  const dash = buildToyoshimaSecurityDashboardV1(siteId);
  const lines = [
    `豊島邸 Security 動作レポート`,
    `出力日時: ${new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}`,
    `警戒: ${dash.guardModeLabel}`,
    `ライト点灯: ${dash.lightsScheduleLabel}`,
    `通信: ${dash.commHealth.onlineSummary}`,
    "",
    "— イベント履歴 —",
  ];
  for (const ev of dash.timeline) {
    if (!includeStaff && ev.audience === "toms") continue;
    lines.push(
      `${ev.at} | ${ev.title}${ev.detail ? ` / ${ev.detail}` : ""}`
    );
  }
  return lines.join("\n");
}

/** 警戒時間帯の表示ラベル */
function toyoshimaGuardScheduleLabelV1(
  rules: ReturnType<typeof getHomeSecurityRulesV1>
): string {
  if (rules.guardMode === "off") {
    return homeGuardModeLabelJaV1("off");
  }
  if (rules.guardMode === "always") {
    return homeGuardModeLabelJaV1("always");
  }
  return `警戒時間 ${rules.scheduleStart}〜${rules.scheduleEnd}`;
}

/** JST の年月（YYYY-MM） */
function jstYearMonthV1(at = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(at);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  return `${y}-${m}`;
}

/** 今月のセンサー発報件数を集計 */
function countMonthlyDetectionsV1(
  timeline: ToyoshimaTimelineEventV1[]
): number {
  const ym = jstYearMonthV1();
  return timeline.filter((ev) => {
    if (
      ev.kind !== "main_beam" &&
      ev.kind !== "detached_road" &&
      ev.kind !== "detached_path"
    ) {
      return false;
    }
    try {
      return jstYearMonthV1(new Date(ev.at)) === ym;
    } catch {
      return false;
    }
  }).length;
}

/** 豊島邸ダッシュボード JSON */
export function buildToyoshimaSecurityDashboardV1(
  siteId?: string | null
): ToyoshimaSecurityDashboardV1 {
  const homeId = resolveHomeSiteId(
    String(siteId ?? SEC_JP_TOYOSHIMA_SITE_ID_V1)
  );
  const site = findHomeSiteV1(homeId);
  const rules = getHomeSecurityRulesV1(homeId);
  const scheduleStart = rules.scheduleStart || "18:00";
  const scheduleEnd = rules.scheduleEnd || "06:00";
  const delivered = deliveredLightScheduleV1(rules, toyoshimaNowV1());
  const customerMode = deriveCustomerSecurityModeV1(rules);
  const ops = getToyoshimaOpsConfigV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
  const timeline = [...runtime.timeline];
  const monthlyDetectionCount = countMonthlyDetectionsV1(timeline);

  return {
    siteId: SEC_JP_TOYOSHIMA_SITE_ID_V1,
    displayName: customerSiteTitleV1(site.displayName || "豊島邸"),
    addressLabel: site.addressLabel || "—",
    propertyId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
    homeSiteId: homeId,
    guardMode: rules.guardMode,
    guardModeLabel: toyoshimaGuardScheduleLabelV1(rules),
    customerMode,
    customerModeLabel: customerSecurityModeLabelV1(customerMode),
    scheduleStart,
    scheduleEnd,
    effectiveScheduleStart: delivered.scheduleStart,
    effectiveScheduleEnd: delivered.scheduleEnd,
    astroScheduleStart: delivered.astro?.startHm || "",
    astroScheduleEnd: delivered.astro?.endHm || "",
    lightsScheduleLabel:
      delivered.mode === "astronomical"
        ? `${delivered.scheduleStart}〜${delivered.scheduleEnd}`
        : `${scheduleStart}〜${scheduleEnd}`,
    lightingScheduleMode: delivered.mode,
    sunsetOffsetMin: rules.sunsetOffsetMin ?? -15,
    sunriseOffsetMin: rules.sunriseOffsetMin ?? 15,
    astroLabel: delivered.astro?.label ?? "",
    armed: isHomeSecurityArmedV1(rules, toyoshimaNowV1()),
    lightsActive: isHomeGuardActiveV1(rules, toyoshimaNowV1()),
    lightingDurationSec:
      rules.lightingDurationSec ?? rules.di1DurationSec ?? 45,
    perimeterTimeoutSec: rules.perimeterTimeoutSec ?? 120,
    patliteThreatEnabled: rules.patliteThreatEnabled !== false,
    securityMode: parseHomeSecurityModeV1(rules.securityMode, "2STEP"),
    flashEnabled: rules.flashEnabled !== false,
    flashDurationSec: rules.flashDurationSec ?? 15,
    forceRelayTest: rules.forceRelayTest !== false,
    diConfirmMs: rules.diConfirmMs ?? 100,
    debounceDi1Ms: rules.debounceDi1Ms ?? rules.diConfirmMs ?? 100,
    debounceDi2Ms: rules.debounceDi2Ms ?? rules.diConfirmMs ?? 100,
    debounceBeamMs: rules.debounceBeamMs ?? rules.diConfirmMs ?? 100,
    heartbeatWatchEnabled: ops.heartbeatWatchEnabled !== false,
    monthlyDetectionCount,
    monthlyDetectionLabel: `${monthlyDetectionCount}件`,
    commHealth: buildToyoshimaCommHealthV1(),
    alarm: buildToyoshimaAlarmStateV1(),
    notifySensors: buildToyoshimaNotifySensorsV1(rules),
    main: mapToyoshimaBuildingForCustomerV1({
      ...runtime.main,
      di: [...runtime.main.di],
      do: [...runtime.main.do],
    }),
    detached: mapToyoshimaBuildingForCustomerV1({
      ...runtime.detached,
      di: [...runtime.detached.di],
      do: [...runtime.detached.do],
    }),
    detachedInstalled:
      unitPresenceV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, "detached") === "active",
    timeline,
    lastUpdatedAt: nowIso(),
    ota: (() => {
      const fw = buildToyoshimaFirmwareSsotV1();
      return {
        runningVersion: fw.runningVersion,
        serverVersion: fw.serverVersion,
        pending: fw.pending,
        has_ota_update: fw.has_ota_update,
        channel: fw.channel,
        kitting: fw.kitting,
      };
    })(),
  };
}

/** テスト用：heartbeat 時刻を手動設定 */
export function setToyoshimaHeartbeatAtForTestV1(
  building: ToyoshimaBuildingIdV1,
  at: string
): void {
  heartbeatReadsMemoryOnly = true;
  runtime.deviceComm[building].lastHeartbeatAt = at;
  runtime.deviceComm[building].lastCommAt = at;
}

/** テスト用：状態リセット */
export function resetToyoshimaSecurityStateForTestV1(): void {
  heartbeatReadsMemoryOnly = true;
  runtime.main = defaultMainBuilding();
  runtime.detached = defaultDetachedBuilding();
  runtime.timeline = [];
  runtime.deviceComm = {
    main: defaultDeviceComm(),
    detached: defaultDeviceComm(),
  };
  runtime.alarmLatch = false;
  setToyoshimaNowForTestV1(null);
  resetCommRecoveryForTestV1();
  lastToyoshimaNotifyAtV1.clear();
  toyoshimaFarBeamAtMsV1.clear();
  nearOutputLockUntilMsV1.clear();
  lastToyoshimaDiStateV1.main = { "1": "unknown", "2": "unknown" };
  lastToyoshimaDiStateV1.detached = { "1": "unknown", "2": "unknown" };
  for (const timer of toyoshimaNotifyResetTimersV1.values()) {
    clearTimeout(timer);
  }
  toyoshimaNotifyResetTimersV1.clear();
  for (const [, timer] of runtime.patliteTimers) {
    clearInterval(timer);
  }
  runtime.patliteTimers.clear();
  for (const timer of runtime.lightAutoOffTimers) {
    clearTimeout(timer);
  }
  runtime.lightAutoOffTimers = [];
  for (const timer of outputHoldTimers.values()) {
    clearTimeout(timer);
  }
  outputHoldTimers.clear();
}

/** 豊島邸の初期ルールを merge（初回のみ） */
export function ensureToyoshimaSecurityRulesV1(): void {
  updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
    guardMode: "scheduled",
    scheduleStart: "18:00",
    scheduleEnd: "06:00",
    lightingDurationSec: 45,
    notifyDi1Mode: "critical",
    notifyDi2Mode: "critical",
    notifyStagedMode: "critical",
  });
}

export function isToyoshimaSecuritySiteIdV1(
  siteId: string | null | undefined
): boolean {
  return isToyoshimaSiteId(String(siteId ?? ""));
}

ensureToyoshimaSecurityRulesV1();
