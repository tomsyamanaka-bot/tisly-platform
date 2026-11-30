/**
 * TiSLY HOME — 防犯ルール設定 v1
 *
 * DI1/DI2 ライト動作・警戒モード・
 * 通知フィルターを物件ごとに保持する。
 * 既存データは削除せず merge のみ。
 */

import { getDatabase } from "../db/database.js";
import { findHomeSiteV1 } from "./home-sites-v1.js";
import {
  getJstMinutesOfDayV1,
  isWithinTimeRange,
} from "./home-security-time-range-v1.js";
import {
  ASTRO_DEFAULT_SUNRISE_OFFSET_MIN_V1,
  ASTRO_DEFAULT_SUNSET_OFFSET_MIN_V1,
  buildAstroWindowV1,
  clampAstroOffsetMinV1,
  clampTimezoneOffsetSecV1,
  siteAstroPlaceV1,
  type AstroWindowV1,
} from "./astro-schedule-v1.js";

export { isWithinTimeRange } from "./home-security-time-range-v1.js";
export { getJstMinutesOfDayV1 } from "./home-security-time-range-v1.js";

/** 警戒モード（PWA 表示用）
 * night_only は scheduled の互換エイリアス */
export type HomeGuardModeV1 =
  | "always"
  | "night_only"
  | "scheduled"
  | "off";

/** DI1 外周検知時の点灯モード */
export type HomeDi1LightModeV1 =
  | "steady"
  | "blink"
  | "strobe"
  | "off";

/** 段階侵入 DI2 時の外側100V（DO2）ライトモード */
export type HomeDi2LightModeV1 =
  | "fast_blink"
  | "steady"
  | "off";

/** 100V ライトモード（段階侵入・近接単独） */
export type HomeDi2Light100vModeV1 =
  | "steady"
  | "blink"
  | "off";

/** 近接単独 DI2 の外側100V（DO2）/100V（DO3）モード */
export type HomeDi2StandaloneLightModeV1 =
  | "steady"
  | "blink"
  | "off";

/** Web Push 通知条件トグル（緊急 / サイレント / OFF） */
export type HomeNotifyModeV1 = "critical" | "silent" | "off";

/** 豊島邸 遠近ビーム連動モード */
export type HomeSecurityModeV1 =
  | "2STEP"
  | "DIRECT"
  | "SILENT"
  | "two_stage_blink";

/** JST 夜間開始（18:00）— 実機 security_light.py と同期 */
export const HOME_GUARD_NIGHT_START_HOUR_JST_V1 = 18;
/** JST 夜間終了（06:00） */
export const HOME_GUARD_NIGHT_END_HOUR_JST_V1 = 6;
/** 時間指定の既定開始（HH:MM） */
export const HOME_GUARD_SCHEDULE_START_DEFAULT_V1 = "18:00";
/** 時間指定の既定終了（HH:MM） */
export const HOME_GUARD_SCHEDULE_END_DEFAULT_V1 = "06:00";

export interface HomeSecurityRulesV1 {
  siteId: string;
  /** 24時間常時 / 時間指定 / 警戒OFF */
  guardMode: HomeGuardModeV1;
  /** 時間指定の開始（JST HH:MM）— 防犯ライト点灯時間帯 */
  scheduleStart: string;
  /** 時間指定の終了（JST HH:MM・日跨ぎ可）— 防犯ライト点灯時間帯 */
  scheduleEnd: string;
  /** 夜間ライト点灯維持時間（秒）5〜180 — 実機 lighting_duration_sec */
  lightingDurationSec: number;
  /** DI1 点灯時間（秒）5〜180 */
  di1DurationSec: number;
  di1LightMode: HomeDi1LightModeV1;
  /** 段階侵入 DI1→DI2 接近判定制限（秒）30〜180 */
  perimeterTimeoutSec: number;
  /** DI2 段階侵入時の外側100V（DO2）ライト動作 */
  di2LightMode: HomeDi2LightModeV1;
  /** DI2 段階侵入時の 100V ライト動作 */
  di2Light100vMode: HomeDi2Light100vModeV1;
  /** DI2 威嚇発報時間（秒）5〜180 */
  di2AlertDurationSec: number;
  /** 近接単独 DI2 点灯時間（秒）5〜180 */
  di2StandaloneDurationSec: number;
  /** 近接単独 DI2 の外側100V（DO2）動作 */
  di2Standalone24vMode: HomeDi2StandaloneLightModeV1;
  /** 近接単独 DI2 の 100V 動作 */
  di2Standalone100vMode: HomeDi2StandaloneLightModeV1;
  /** DI1: サイレントログのみ（Push しない）— notifyDi1Mode と同期 */
  notifyDi1SilentLogOnly: boolean;
  /** DI2: 即時 Web Push 緊急通知 — notifyDi2Mode と同期 */
  notifyDi2InstantPush: boolean;
  /** DI1 単独の Push モード */
  notifyDi1Mode: HomeNotifyModeV1;
  /** DI1→DI2 段階侵入の Push モード */
  notifyStagedMode: HomeNotifyModeV1;
  /** DI2 単独の Push モード */
  notifyDi2Mode: HomeNotifyModeV1;
  /** シーン「ただいま」等の一時停止期限 */
  securityPausedUntil: string | null;
  /**
   * 顧客ワンタップ警戒モード
   * （away / home / disarmed）— 追記フィールド
   */
  customerSecurityMode?: "away" | "home" | "disarmed";
  /**
   * おでかけ警戒時のパトライト威嚇
   * （在宅見守りでは常に OFF）
   */
  patliteThreatEnabled?: boolean;
  /**
   * 遠近ビーム連動モード
   * 2STEP / DIRECT / SILENT / two_stage_blink
   */
  securityMode?: HomeSecurityModeV1;
  /** 100V フラッシュ維持秒数（5〜180） */
  flashDurationSec?: number;
  /** 母屋 DO3 フラッシュ連動 */
  flashEnabled?: boolean;
  /** 母屋 外周ビーム Push */
  notifyMainFarMode?: HomeNotifyModeV1;
  /** 母屋 至近ビーム Push */
  notifyMainNearMode?: HomeNotifyModeV1;
  /** DI 確定デバウンス（ms）— 既定100 */
  diConfirmMs?: number;
  /** 外周・道路側 DI1 デバウンス（ms） */
  debounceDi1Ms?: number;
  /** 通路・ガレージ DI2 デバウンス（ms） */
  debounceDi2Ms?: number;
  /** 母屋ビーム等 外周ビーム（ms） */
  debounceBeamMs?: number;
  /**
   * テスト時は昼間でもセンサー連動リレーを動かす
   */
  forceRelayTest?: boolean;
  /** manual は保存時刻。astronomical は太陽追従 */
  lightingScheduleMode?: "manual" | "astronomical";
  latitude?: number;
  longitude?: number;
  /** 秒。既定は日本の 32400 */
  timezoneOffsetSec?: number;
  sunsetOffsetMin?: number;
  sunriseOffsetMin?: number;
  updatedAt: string;
}

export interface HomeSecurityRulesPatchV1 {
  guardMode?: HomeGuardModeV1;
  scheduleStart?: string;
  scheduleEnd?: string;
  lightingDurationSec?: number;
  di1DurationSec?: number;
  di1LightMode?: HomeDi1LightModeV1;
  perimeterTimeoutSec?: number;
  di2LightMode?: HomeDi2LightModeV1;
  di2Light100vMode?: HomeDi2Light100vModeV1;
  di2AlertDurationSec?: number;
  di2StandaloneDurationSec?: number;
  di2Standalone24vMode?: HomeDi2StandaloneLightModeV1;
  di2Standalone100vMode?: HomeDi2StandaloneLightModeV1;
  notifyDi1SilentLogOnly?: boolean;
  notifyDi2InstantPush?: boolean;
  notifyDi1Mode?: HomeNotifyModeV1;
  notifyStagedMode?: HomeNotifyModeV1;
  notifyDi2Mode?: HomeNotifyModeV1;
  securityPausedUntil?: string | null;
  /** 顧客ワンタップ警戒モード（追記） */
  customerSecurityMode?: "away" | "home" | "disarmed";
  /** おでかけ警戒時パトライト威嚇 */
  patliteThreatEnabled?: boolean;
  /** 遠近ビーム連動モード */
  securityMode?: HomeSecurityModeV1;
  /** 100V フラッシュ維持秒数 */
  flashDurationSec?: number;
  /** 母屋 DO3 フラッシュ連動 */
  flashEnabled?: boolean;
  /** 母屋 外周ビーム Push */
  notifyMainFarMode?: HomeNotifyModeV1;
  /** 母屋 至近ビーム Push */
  notifyMainNearMode?: HomeNotifyModeV1;
  diConfirmMs?: number;
  debounceDi1Ms?: number;
  debounceDi2Ms?: number;
  debounceBeamMs?: number;
  /** テスト時は昼間でもリレー作動 */
  forceRelayTest?: boolean;
  /** 同じ意味。OFF の日中はセンサーでリレーを出さない */
  daytime_test_mode?: boolean;
  daytimeTestMode?: boolean;
  lightingScheduleMode?: "manual" | "astronomical";
  latitude?: number;
  longitude?: number;
  timezoneOffsetSec?: number;
  sunsetOffsetMin?: number;
  sunriseOffsetMin?: number;
}

/** RP2350 向けファームウェア JSON */
export interface HomeSecurityFirmwareRulesV1 {
  version: number;
  siteId: string;
  guardMode: HomeGuardModeV1;
  /** 時間指定開始（JST HH:MM）— 防犯ライト点灯時間帯 */
  scheduleStart: string;
  /** 時間指定終了（JST HH:MM） */
  scheduleEnd: string;
  /** RP2350 実機キー（light_start エイリアス） */
  light_start: string;
  /** RP2350 実機キー（light_end エイリアス） */
  light_end: string;
  guardActive: boolean;
  securityPaused: boolean;
  di1DurationMs: number;
  di1LightMode: HomeDi1LightModeV1;
  di2LightMode: HomeDi2LightModeV1;
  di2Light100vMode: HomeDi2Light100vModeV1;
  di2AlertDurationMs: number;
  di2StandaloneDurationMs: number;
  di2Standalone24vMode: HomeDi2StandaloneLightModeV1;
  di2Standalone100vMode: HomeDi2StandaloneLightModeV1;
  perimeterFlagMs: number;
  strobeOnMs: number;
  strobeOffMs: number;
  /** DI 継続 ON 確定時間（ms）— 既定100ms */
  diConfirmMs: number;
  /** 外周 DI1 デバウンス（ms） */
  debounceDi1Ms: number;
  /** 通路 DI2 デバウンス（ms） */
  debounceDi2Ms: number;
  /** 外周ビーム デバウンス（ms） */
  debounceBeamMs: number;
  /** 夜間ライト点灯維持（秒）— RP2350 実機キー */
  lighting_duration_sec: number;
  /** ライト維持秒（エイリアス） */
  light_duration_sec: number;
  /** 遠近ビーム連動モード */
  security_mode: HomeSecurityModeV1;
  /** 点灯時間帯オブジェクト */
  light_schedule: { start: string; end: string };
  /** フラッシュ維持秒 */
  flash_duration_sec: number;
  /** フラッシュ連動 */
  flash_enabled: boolean;
  /** 昼間でもセンサー連動リレー */
  force_relay_test: boolean;
  /** 同じフラグ。PWA の昼間テスト OFF は false */
  daytime_test_mode: boolean;
  /** おでかけ警戒時のパトライト威嚇 */
  patlite_threat_enabled: boolean;
  /** VPS 算出の JST 分（0〜1439） */
  jstMinutes: number;
  /** VPS 側の点灯時間帯判定（JST） */
  lightScheduleActive: boolean;
}

const GUARD_MODES: HomeGuardModeV1[] = [
  "always",
  "night_only",
  "scheduled",
  "off",
];

/** 時間指定系モードか（互換 night_only 含む） */
export function isHomeScheduledGuardModeV1(
  mode: HomeGuardModeV1 | string
): boolean {
  return mode === "scheduled" || mode === "night_only";
}

/** HH:MM を正規化（不正値は fallback） */
export function parseHomeScheduleHmV1(
  value: unknown,
  fallback: string
): string {
  const raw = String(value ?? "").trim();
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(raw);
  if (!m) return fallback;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** JST 現在が開始〜終了の窓内か（日跨ぎ対応） */
export function isHomeScheduleWindowActiveV1(
  startHm: string,
  endHm: string,
  at: Date = new Date()
): boolean {
  const start = parseHomeScheduleHmV1(
    startHm,
    HOME_GUARD_SCHEDULE_START_DEFAULT_V1
  );
  const end = parseHomeScheduleHmV1(
    endHm,
    HOME_GUARD_SCHEDULE_END_DEFAULT_V1
  );
  /* isWithinTimeRange: 同日 / 日またぎを分岐 */
  return isWithinTimeRange(start, end, at);
}
const DI1_MODES: HomeDi1LightModeV1[] = [
  "steady",
  "blink",
  "strobe",
  "off",
];
const DI2_MODES: HomeDi2LightModeV1[] = [
  "fast_blink",
  "steady",
  "off",
];
const DI2_100V_MODES: HomeDi2Light100vModeV1[] = [
  "steady",
  "blink",
  "off",
];
const DI2_STANDALONE_MODES: HomeDi2StandaloneLightModeV1[] = [
  "steady",
  "blink",
  "off",
];
const NOTIFY_MODES: HomeNotifyModeV1[] = ["critical", "silent", "off"];
const SECURITY_MODES: HomeSecurityModeV1[] = [
  "2STEP",
  "DIRECT",
  "SILENT",
  "two_stage_blink",
];

/** 遠近モードを正規化。威嚇点滅は小文字 ID のまま保存する */
export function parseHomeSecurityModeV1(
  value: unknown,
  fallback: HomeSecurityModeV1 = "2STEP"
): HomeSecurityModeV1 {
  const raw = String(value ?? "").trim();
  if (raw.toUpperCase() === "TWO_STAGE_BLINK") return "two_stage_blink";
  const upper = raw.toUpperCase();
  if (upper === "2STEP" || upper === "DIRECT" || upper === "SILENT") {
    return upper;
  }
  return SECURITY_MODES.includes(raw as HomeSecurityModeV1)
    ? (raw as HomeSecurityModeV1)
    : fallback;
}

export function isHomeNotifyModeV1(value: unknown): value is HomeNotifyModeV1 {
  return (
    typeof value === "string" &&
    NOTIFY_MODES.includes(value as HomeNotifyModeV1)
  );
}

/** Push するモードか（critical のみ） */
export function isHomeNotifyPushEnabledV1(mode: HomeNotifyModeV1): boolean {
  return mode === "critical";
}

/** 顧客向け：緊急 + サイレント（静かな通知） */
export function isHomeNotifyAnyPushV1(mode: HomeNotifyModeV1): boolean {
  return mode === "critical" || mode === "silent";
}

function parseNotifyMode(
  value: unknown,
  fallback: HomeNotifyModeV1
): HomeNotifyModeV1 {
  return isHomeNotifyModeV1(value) ? value : fallback;
}

const DEFAULT_RULES: Omit<HomeSecurityRulesV1, "siteId" | "updatedAt"> = {
  guardMode: "always",
  scheduleStart: HOME_GUARD_SCHEDULE_START_DEFAULT_V1,
  scheduleEnd: HOME_GUARD_SCHEDULE_END_DEFAULT_V1,
  lightingDurationSec: 45,
  di1DurationSec: 45,
  di1LightMode: "steady",
  perimeterTimeoutSec: 120,
  di2LightMode: "fast_blink",
  di2Light100vMode: "steady",
  di2AlertDurationSec: 45,
  di2StandaloneDurationSec: 45,
  di2Standalone24vMode: "steady",
  di2Standalone100vMode: "steady",
  notifyDi1SilentLogOnly: true,
  notifyDi2InstantPush: true,
  notifyDi1Mode: "silent",
  notifyStagedMode: "critical",
  notifyDi2Mode: "critical",
  securityPausedUntil: null,
  patliteThreatEnabled: true,
  securityMode: "2STEP",
  flashDurationSec: 15,
  flashEnabled: true,
  forceRelayTest: true,
  notifyMainFarMode: "critical",
  notifyMainNearMode: "critical",
  diConfirmMs: 100,
  debounceDi1Ms: 100,
  debounceDi2Ms: 100,
  debounceBeamMs: 100,
  lightingScheduleMode: "manual",
  sunsetOffsetMin: ASTRO_DEFAULT_SUNSET_OFFSET_MIN_V1,
  sunriseOffsetMin: ASTRO_DEFAULT_SUNRISE_OFFSET_MIN_V1,
  timezoneOffsetSec: 32400,
};

const rulesCache = new Map<string, HomeSecurityRulesV1>();
let tableReady = false;

function nowIso(): string {
  return new Date().toISOString();
}

function clampSec(
  value: unknown,
  fallback: number,
  min = 5,
  max = 180
): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampPerimeterSec(value: unknown, fallback: number): number {
  return clampSec(value, fallback, 30, 180);
}

/** センサー感応度デバウンス（20〜500ms・10ms刻み） */
export function clampDebounceMsV1(
  value: unknown,
  fallback: number
): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n / 10) * 10;
  return Math.max(20, Math.min(500, rounded));
}

function ensureSecurityRulesTableV1(): void {
  if (tableReady) return;
  tableReady = true;
  try {
    const db = getDatabase();
    db.exec(`
      CREATE TABLE IF NOT EXISTS home_security_rules_v1 (
        site_id TEXT PRIMARY KEY,
        rules_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      );
    `);
  } catch {
    /* DB 未初期化でも継続 */
  }
}

function readDaytimeSensorTestV1(
  parsed: Record<string, unknown>
): boolean {
  if (parsed.forceRelayTest !== undefined) {
    return Boolean(parsed.forceRelayTest);
  }
  if (parsed.force_relay_test !== undefined) {
    return Boolean(parsed.force_relay_test);
  }
  if (parsed.daytime_test_mode !== undefined) {
    return Boolean(parsed.daytime_test_mode);
  }
  if (parsed.daytimeTestMode !== undefined) {
    return Boolean(parsed.daytimeTestMode);
  }
  return DEFAULT_RULES.forceRelayTest !== false;
}

function readCoordV1(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return Math.round(n * 1000) / 1000;
}

function astroFieldsFromV1(
  siteId: string,
  source: Record<string, unknown>,
  current?: HomeSecurityRulesV1
) {
  const place = siteAstroPlaceV1(siteId);
  const mode = source.lightingScheduleMode;
  const lightingScheduleMode =
    mode === "astronomical" || mode === "manual"
      ? mode
      : current?.lightingScheduleMode ?? "manual";
  return {
    lightingScheduleMode,
    latitude: readCoordV1(
      source.latitude,
      current?.latitude ?? place.latitude,
      -90,
      90
    ),
    longitude: readCoordV1(
      source.longitude,
      current?.longitude ?? place.longitude,
      -180,
      180
    ),
    timezoneOffsetSec:
      source.timezoneOffsetSec === undefined
        ? current?.timezoneOffsetSec ?? place.timezoneOffsetSec
        : clampTimezoneOffsetSecV1(source.timezoneOffsetSec),
    sunsetOffsetMin:
      source.sunsetOffsetMin === undefined
        ? current?.sunsetOffsetMin ??
          ASTRO_DEFAULT_SUNSET_OFFSET_MIN_V1
        : clampAstroOffsetMinV1(
            source.sunsetOffsetMin,
            current?.sunsetOffsetMin ??
              ASTRO_DEFAULT_SUNSET_OFFSET_MIN_V1
          ),
    sunriseOffsetMin:
      source.sunriseOffsetMin === undefined
        ? current?.sunriseOffsetMin ??
          ASTRO_DEFAULT_SUNRISE_OFFSET_MIN_V1
        : clampAstroOffsetMinV1(
            source.sunriseOffsetMin,
            current?.sunriseOffsetMin ??
              ASTRO_DEFAULT_SUNRISE_OFFSET_MIN_V1
          ),
  };
}

function parseRulesJson(
  siteId: string,
  raw: unknown
): HomeSecurityRulesV1 {
  let parsed: Record<string, unknown> = {};
  if (typeof raw === "string" && raw.trim()) {
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === "object") {
    parsed = raw as Record<string, unknown>;
  }

  const guardMode = GUARD_MODES.includes(
    parsed.guardMode as HomeGuardModeV1
  )
    ? (parsed.guardMode as HomeGuardModeV1)
    : DEFAULT_RULES.guardMode;

  const di1LightMode = DI1_MODES.includes(
    parsed.di1LightMode as HomeDi1LightModeV1
  )
    ? (parsed.di1LightMode as HomeDi1LightModeV1)
    : DEFAULT_RULES.di1LightMode;

  const di2LightMode = DI2_MODES.includes(
    parsed.di2LightMode as HomeDi2LightModeV1
  )
    ? (parsed.di2LightMode as HomeDi2LightModeV1)
    : DEFAULT_RULES.di2LightMode;

  const di2Light100vMode = DI2_100V_MODES.includes(
    parsed.di2Light100vMode as HomeDi2Light100vModeV1
  )
    ? (parsed.di2Light100vMode as HomeDi2Light100vModeV1)
    : DEFAULT_RULES.di2Light100vMode;

  const di2Standalone24vMode = DI2_STANDALONE_MODES.includes(
    parsed.di2Standalone24vMode as HomeDi2StandaloneLightModeV1
  )
    ? (parsed.di2Standalone24vMode as HomeDi2StandaloneLightModeV1)
    : DEFAULT_RULES.di2Standalone24vMode;

  const di2Standalone100vMode = DI2_STANDALONE_MODES.includes(
    parsed.di2Standalone100vMode as HomeDi2StandaloneLightModeV1
  )
    ? (parsed.di2Standalone100vMode as HomeDi2StandaloneLightModeV1)
    : DEFAULT_RULES.di2Standalone100vMode;

  const di2AlertDurationSec = clampSec(
    parsed.di2AlertDurationSec,
    DEFAULT_RULES.di2AlertDurationSec
  );

  const lightingDurationSec = clampSec(
    parsed.lightingDurationSec ?? parsed.di1DurationSec,
    DEFAULT_RULES.lightingDurationSec
  );

  const notifyDi1SilentLogOnly =
    parsed.notifyDi1SilentLogOnly !== undefined
      ? Boolean(parsed.notifyDi1SilentLogOnly)
      : DEFAULT_RULES.notifyDi1SilentLogOnly;
  const notifyDi2InstantPush =
    parsed.notifyDi2InstantPush !== undefined
      ? Boolean(parsed.notifyDi2InstantPush)
      : DEFAULT_RULES.notifyDi2InstantPush;

  /* 新モード優先。未設定時は旧 boolean から復元 */
  const notifyDi1Mode = parseNotifyMode(
    parsed.notifyDi1Mode,
    notifyDi1SilentLogOnly ? "silent" : "critical"
  );
  const notifyStagedMode = parseNotifyMode(
    parsed.notifyStagedMode,
    DEFAULT_RULES.notifyStagedMode
  );
  const notifyDi2Mode = parseNotifyMode(
    parsed.notifyDi2Mode,
    notifyDi2InstantPush ? "critical" : "off"
  );

  return {
    siteId,
    guardMode,
    scheduleStart: parseHomeScheduleHmV1(
      parsed.scheduleStart,
      HOME_GUARD_SCHEDULE_START_DEFAULT_V1
    ),
    scheduleEnd: parseHomeScheduleHmV1(
      parsed.scheduleEnd,
      HOME_GUARD_SCHEDULE_END_DEFAULT_V1
    ),
    lightingDurationSec,
    di1DurationSec: clampSec(
      parsed.di1DurationSec ?? lightingDurationSec,
      lightingDurationSec
    ),
    di1LightMode,
    perimeterTimeoutSec: clampPerimeterSec(
      parsed.perimeterTimeoutSec,
      DEFAULT_RULES.perimeterTimeoutSec
    ),
    di2LightMode,
    di2Light100vMode,
    di2AlertDurationSec,
    di2StandaloneDurationSec: clampSec(
      parsed.di2StandaloneDurationSec ?? parsed.di2AlertDurationSec,
      di2AlertDurationSec
    ),
    di2Standalone24vMode,
    di2Standalone100vMode,
    notifyDi1Mode,
    notifyStagedMode,
    notifyDi2Mode,
    notifyDi1SilentLogOnly: !isHomeNotifyPushEnabledV1(notifyDi1Mode),
    notifyDi2InstantPush: isHomeNotifyPushEnabledV1(notifyDi2Mode),
    securityPausedUntil:
      typeof parsed.securityPausedUntil === "string"
        ? parsed.securityPausedUntil
        : null,
    customerSecurityMode:
      parsed.customerSecurityMode === "away" ||
      parsed.customerSecurityMode === "home" ||
      parsed.customerSecurityMode === "disarmed"
        ? parsed.customerSecurityMode
        : undefined,
    patliteThreatEnabled:
      parsed.patliteThreatEnabled === undefined
        ? DEFAULT_RULES.patliteThreatEnabled !== false
        : Boolean(parsed.patliteThreatEnabled),
    securityMode: parseHomeSecurityModeV1(
      parsed.securityMode ?? parsed.security_mode,
      DEFAULT_RULES.securityMode ?? "2STEP"
    ),
    flashDurationSec: clampSec(
      parsed.flashDurationSec ?? parsed.flash_duration_sec,
      DEFAULT_RULES.flashDurationSec ?? 15
    ),
    flashEnabled:
      parsed.flashEnabled === undefined &&
      parsed.flash_enabled === undefined
        ? DEFAULT_RULES.flashEnabled !== false
        : Boolean(
            parsed.flashEnabled ?? parsed.flash_enabled
          ),
    forceRelayTest: readDaytimeSensorTestV1(parsed),
    notifyMainFarMode: parseNotifyMode(
      parsed.notifyMainFarMode,
      DEFAULT_RULES.notifyMainFarMode ?? "critical"
    ),
    notifyMainNearMode: parseNotifyMode(
      parsed.notifyMainNearMode,
      DEFAULT_RULES.notifyMainNearMode ?? "critical"
    ),
    diConfirmMs: clampDebounceMsV1(
      parsed.diConfirmMs,
      DEFAULT_RULES.diConfirmMs ?? 100
    ),
    debounceDi1Ms: clampDebounceMsV1(
      parsed.debounceDi1Ms ?? parsed.diConfirmMs,
      DEFAULT_RULES.debounceDi1Ms ?? 100
    ),
    debounceDi2Ms: clampDebounceMsV1(
      parsed.debounceDi2Ms ?? parsed.diConfirmMs,
      DEFAULT_RULES.debounceDi2Ms ?? 100
    ),
    debounceBeamMs: clampDebounceMsV1(
      parsed.debounceBeamMs ?? parsed.diConfirmMs,
      DEFAULT_RULES.debounceBeamMs ?? 100
    ),
    ...astroFieldsFromV1(siteId, parsed),
    updatedAt:
      typeof parsed.updatedAt === "string"
        ? parsed.updatedAt
        : nowIso(),
  };
}

function persistRulesV1(rules: HomeSecurityRulesV1): void {
  try {
    ensureSecurityRulesTableV1();
    const db = getDatabase();
    db.prepare(
      `INSERT INTO home_security_rules_v1 (site_id, rules_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(site_id) DO UPDATE SET
         rules_json = excluded.rules_json,
         updated_at = excluded.updated_at`
    ).run(
      rules.siteId,
      JSON.stringify(rules),
      rules.updatedAt
    );
  } catch {
    /* 永続化失敗でもメモリは保持 */
  }
}

/** 物件の防犯ルールを取得（なければデフォルト） */
export function getHomeSecurityRulesV1(
  siteId: string
): HomeSecurityRulesV1 {
  const sid = String(siteId ?? "").trim();
  if (!sid) {
    return parseRulesJson("", { ...DEFAULT_RULES, updatedAt: nowIso() });
  }

  const cached = rulesCache.get(sid);
  if (cached) return cached;

  try {
    ensureSecurityRulesTableV1();
    const db = getDatabase();
    const row = db
      .prepare(
        `SELECT rules_json FROM home_security_rules_v1 WHERE site_id = ?`
      )
      .get(sid) as { rules_json?: string } | undefined;
    if (row?.rules_json) {
      const rules = parseRulesJson(sid, row.rules_json);
      rulesCache.set(sid, rules);
      return rules;
    }
  } catch {
    /* フォールバック */
  }

  const rules: HomeSecurityRulesV1 = {
    siteId: sid,
    ...DEFAULT_RULES,
    updatedAt: nowIso(),
  };
  rulesCache.set(sid, rules);
  return rules;
}

/** 防犯ルールを merge 更新 */
export function updateHomeSecurityRulesV1(
  siteId: string,
  patch: HomeSecurityRulesPatchV1
): HomeSecurityRulesV1 {
  const sid = String(siteId ?? "").trim();
  findHomeSiteV1(sid);
  const current = getHomeSecurityRulesV1(sid);

  const guardMode =
    patch.guardMode && GUARD_MODES.includes(patch.guardMode)
      ? patch.guardMode
      : current.guardMode;

  const di1LightMode =
    patch.di1LightMode && DI1_MODES.includes(patch.di1LightMode)
      ? patch.di1LightMode
      : current.di1LightMode;

  const di2LightMode =
    patch.di2LightMode && DI2_MODES.includes(patch.di2LightMode)
      ? patch.di2LightMode
      : current.di2LightMode;

  const di2Light100vMode =
    patch.di2Light100vMode &&
    DI2_100V_MODES.includes(patch.di2Light100vMode)
      ? patch.di2Light100vMode
      : current.di2Light100vMode;

  const di2Standalone24vMode =
    patch.di2Standalone24vMode &&
    DI2_STANDALONE_MODES.includes(patch.di2Standalone24vMode)
      ? patch.di2Standalone24vMode
      : current.di2Standalone24vMode;

  const di2Standalone100vMode =
    patch.di2Standalone100vMode &&
    DI2_STANDALONE_MODES.includes(patch.di2Standalone100vMode)
      ? patch.di2Standalone100vMode
      : current.di2Standalone100vMode;

  const di2AlertDurationSec =
    patch.di2AlertDurationSec !== undefined
      ? clampSec(patch.di2AlertDurationSec, current.di2AlertDurationSec)
      : current.di2AlertDurationSec;

  let notifyDi1Mode = current.notifyDi1Mode;
  if (isHomeNotifyModeV1(patch.notifyDi1Mode)) {
    notifyDi1Mode = patch.notifyDi1Mode;
  } else if (patch.notifyDi1SilentLogOnly !== undefined) {
    notifyDi1Mode = Boolean(patch.notifyDi1SilentLogOnly)
      ? "silent"
      : "critical";
  }

  let notifyStagedMode = current.notifyStagedMode;
  if (isHomeNotifyModeV1(patch.notifyStagedMode)) {
    notifyStagedMode = patch.notifyStagedMode;
  }

  let notifyDi2Mode = current.notifyDi2Mode;
  if (isHomeNotifyModeV1(patch.notifyDi2Mode)) {
    notifyDi2Mode = patch.notifyDi2Mode;
  } else if (patch.notifyDi2InstantPush !== undefined) {
    notifyDi2Mode = Boolean(patch.notifyDi2InstantPush) ? "critical" : "off";
  }

  const lightingDurationSec =
    patch.lightingDurationSec !== undefined
      ? clampSec(patch.lightingDurationSec, current.lightingDurationSec)
      : patch.di1DurationSec !== undefined
        ? clampSec(patch.di1DurationSec, current.lightingDurationSec)
        : current.lightingDurationSec;

  const di1DurationSec =
    patch.di1DurationSec !== undefined
      ? clampSec(patch.di1DurationSec, current.di1DurationSec)
      : patch.lightingDurationSec !== undefined
        ? lightingDurationSec
        : current.di1DurationSec;

  const di2AlertDurationSecResolved =
    patch.di2AlertDurationSec !== undefined
      ? clampSec(patch.di2AlertDurationSec, current.di2AlertDurationSec)
      : patch.lightingDurationSec !== undefined
        ? lightingDurationSec
        : di2AlertDurationSec;

  const di2StandaloneDurationSec =
    patch.di2StandaloneDurationSec !== undefined
      ? clampSec(
          patch.di2StandaloneDurationSec,
          current.di2StandaloneDurationSec
        )
      : patch.lightingDurationSec !== undefined
        ? lightingDurationSec
        : current.di2StandaloneDurationSec;

  const rules: HomeSecurityRulesV1 = {
    siteId: sid,
    guardMode,
    scheduleStart:
      patch.scheduleStart !== undefined
        ? parseHomeScheduleHmV1(
            patch.scheduleStart,
            current.scheduleStart
          )
        : current.scheduleStart,
    scheduleEnd:
      patch.scheduleEnd !== undefined
        ? parseHomeScheduleHmV1(patch.scheduleEnd, current.scheduleEnd)
        : current.scheduleEnd,
    lightingDurationSec,
    di1DurationSec,
    di1LightMode,
    perimeterTimeoutSec:
      patch.perimeterTimeoutSec !== undefined
        ? clampPerimeterSec(
            patch.perimeterTimeoutSec,
            current.perimeterTimeoutSec
          )
        : current.perimeterTimeoutSec,
    di2LightMode,
    di2Light100vMode,
    di2AlertDurationSec: di2AlertDurationSecResolved,
    di2StandaloneDurationSec,
    di2Standalone24vMode,
    di2Standalone100vMode,
    notifyDi1Mode,
    notifyStagedMode,
    notifyDi2Mode,
    notifyDi1SilentLogOnly: !isHomeNotifyPushEnabledV1(notifyDi1Mode),
    notifyDi2InstantPush: isHomeNotifyPushEnabledV1(notifyDi2Mode),
    securityPausedUntil:
      patch.securityPausedUntil !== undefined
        ? patch.securityPausedUntil
        : current.securityPausedUntil,
    customerSecurityMode:
      patch.customerSecurityMode === "away" ||
      patch.customerSecurityMode === "home" ||
      patch.customerSecurityMode === "disarmed"
        ? patch.customerSecurityMode
        : current.customerSecurityMode,
    patliteThreatEnabled:
      patch.patliteThreatEnabled !== undefined
        ? Boolean(patch.patliteThreatEnabled)
        : current.patliteThreatEnabled !== false,
    securityMode:
      patch.securityMode !== undefined
        ? parseHomeSecurityModeV1(
            patch.securityMode,
            current.securityMode ?? "2STEP"
          )
        : current.securityMode ?? "2STEP",
    flashDurationSec:
      patch.flashDurationSec !== undefined
        ? clampSec(
            patch.flashDurationSec,
            current.flashDurationSec ?? 15
          )
        : current.flashDurationSec ?? 15,
    flashEnabled:
      patch.flashEnabled !== undefined
        ? Boolean(patch.flashEnabled)
        : current.flashEnabled !== false,
    forceRelayTest:
      patch.forceRelayTest !== undefined
        ? Boolean(patch.forceRelayTest)
        : patch.daytime_test_mode !== undefined
          ? Boolean(patch.daytime_test_mode)
          : patch.daytimeTestMode !== undefined
            ? Boolean(patch.daytimeTestMode)
            : current.forceRelayTest === true,
    notifyMainFarMode: isHomeNotifyModeV1(patch.notifyMainFarMode)
      ? patch.notifyMainFarMode
      : current.notifyMainFarMode ?? "critical",
    notifyMainNearMode: isHomeNotifyModeV1(patch.notifyMainNearMode)
      ? patch.notifyMainNearMode
      : current.notifyMainNearMode ?? "critical",
    diConfirmMs:
      patch.diConfirmMs !== undefined
        ? clampDebounceMsV1(patch.diConfirmMs, current.diConfirmMs ?? 100)
        : current.diConfirmMs ?? DEFAULT_RULES.diConfirmMs ?? 100,
    debounceDi1Ms:
      patch.debounceDi1Ms !== undefined
        ? clampDebounceMsV1(
            patch.debounceDi1Ms,
            current.debounceDi1Ms ?? current.diConfirmMs ?? 100
          )
        : current.debounceDi1Ms ?? current.diConfirmMs ?? 100,
    debounceDi2Ms:
      patch.debounceDi2Ms !== undefined
        ? clampDebounceMsV1(
            patch.debounceDi2Ms,
            current.debounceDi2Ms ?? current.diConfirmMs ?? 100
          )
        : current.debounceDi2Ms ?? current.diConfirmMs ?? 100,
    debounceBeamMs:
      patch.debounceBeamMs !== undefined
        ? clampDebounceMsV1(
            patch.debounceBeamMs,
            current.debounceBeamMs ?? current.diConfirmMs ?? 100
          )
        : current.debounceBeamMs ?? current.diConfirmMs ?? 100,
    ...astroFieldsFromV1(sid, patch as Record<string, unknown>, current),
    updatedAt: nowIso(),
  };

  rulesCache.set(sid, rules);
  persistRulesV1(rules);
  return rules;
}

/** 警戒モードの日本語ラベル */
export function homeGuardModeLabelJaV1(mode: HomeGuardModeV1): string {
  const map: Record<HomeGuardModeV1, string> = {
    always: "24時間警戒",
    night_only: "時間指定警戒",
    scheduled: "時間指定警戒",
    off: "警戒一時解除",
  };
  return map[mode] ?? mode;
}

/** 現在時刻で防犯監視が有効か（OFF/一時停止以外） */
export function isHomeSecurityArmedV1(
  rules: HomeSecurityRulesV1,
  at: Date = new Date()
): boolean {
  if (rules.guardMode === "off") return false;
  if (isHomeSecurityPausedV1(rules, at)) return false;
  return true;
}

export interface DeliveredLightScheduleV1 {
  scheduleStart: string;
  scheduleEnd: string;
  mode: "manual" | "astronomical";
  astro: AstroWindowV1 | null;
}

/** 手動はそのまま。天文は当日の計算結果。 */
export function deliveredLightScheduleV1(
  rules: HomeSecurityRulesV1,
  at: Date = new Date()
): DeliveredLightScheduleV1 {
  const place = siteAstroPlaceV1(rules.siteId);
  const astro = buildAstroWindowV1({
    at,
    latitude: rules.latitude ?? place.latitude,
    longitude: rules.longitude ?? place.longitude,
    timezoneOffsetSec:
      rules.timezoneOffsetSec ?? place.timezoneOffsetSec,
    sunsetOffsetMin:
      rules.sunsetOffsetMin ?? ASTRO_DEFAULT_SUNSET_OFFSET_MIN_V1,
    sunriseOffsetMin:
      rules.sunriseOffsetMin ?? ASTRO_DEFAULT_SUNRISE_OFFSET_MIN_V1,
  });
  if (rules.lightingScheduleMode === "astronomical" && astro) {
    return {
      scheduleStart: astro.startHm,
      scheduleEnd: astro.endHm,
      mode: "astronomical",
      astro,
    };
  }
  return {
    scheduleStart: rules.scheduleStart,
    scheduleEnd: rules.scheduleEnd,
    mode: "manual",
    astro,
  };
}

/** 現在時刻で防犯ライト・DO リレー点灯が有効か（時間帯のみ） */
export function isHomeGuardActiveV1(
  rules: HomeSecurityRulesV1,
  at: Date = new Date()
): boolean {
  if (!isHomeSecurityArmedV1(rules, at)) return false;
  const window = deliveredLightScheduleV1(rules, at);
  return isHomeScheduleWindowActiveV1(
    window.scheduleStart,
    window.scheduleEnd,
    at
  );
}

/** 防犯ライト一時停止中か */
export function isHomeSecurityPausedV1(
  rules: HomeSecurityRulesV1,
  at: Date = new Date()
): boolean {
  if (!rules.securityPausedUntil) return false;
  const until = Date.parse(rules.securityPausedUntil);
  if (Number.isNaN(until)) return false;
  return until > at.getTime();
}

/** RP2350 ポーリング用 JSON を生成 */
export function buildHomeSecurityFirmwareRulesV1(
  siteId: string,
  at: Date = new Date()
): HomeSecurityFirmwareRulesV1 {
  const rules = getHomeSecurityRulesV1(siteId);
  const window = deliveredLightScheduleV1(rules, at);
  const guardActive = isHomeGuardActiveV1(rules, at);
  /* 実機 1.6.1 は version が増えたときだけ guardActive を読む。
   * updatedAt のままだと 18 時を跨いでも昼の「点灯しない」が残る。
   * 分単位で単調増加させ、過去の updatedAt よりは小さくしない。 */
  const updatedMs = Math.max(1, Date.parse(rules.updatedAt) || 0);
  const nowMs = Date.now();
  const minuteMs = nowMs - (nowMs % 60_000);
  const version = Math.max(updatedMs, minuteMs, 1);
  return {
    version,
    siteId: rules.siteId,
    guardMode: rules.guardMode,
    scheduleStart: window.scheduleStart,
    scheduleEnd: window.scheduleEnd,
    light_start: window.scheduleStart,
    light_end: window.scheduleEnd,
    guardActive,
    securityPaused: isHomeSecurityPausedV1(rules),
    di1DurationMs: rules.di1DurationSec * 1000,
    di1LightMode: rules.di1LightMode,
    di2LightMode: rules.di2LightMode,
    di2Light100vMode: rules.di2Light100vMode,
    di2AlertDurationMs: rules.di2AlertDurationSec * 1000,
    di2StandaloneDurationMs: rules.di2StandaloneDurationSec * 1000,
    di2Standalone24vMode: rules.di2Standalone24vMode,
    di2Standalone100vMode: rules.di2Standalone100vMode,
    perimeterFlagMs: rules.perimeterTimeoutSec * 1000,
    strobeOnMs: 250,
    strobeOffMs: 250,
    diConfirmMs: clampDebounceMsV1(
      rules.diConfirmMs,
      DEFAULT_RULES.diConfirmMs ?? 100
    ),
    debounceDi1Ms: clampDebounceMsV1(
      rules.debounceDi1Ms ?? rules.diConfirmMs,
      rules.diConfirmMs ?? 100
    ),
    debounceDi2Ms: clampDebounceMsV1(
      rules.debounceDi2Ms ?? rules.diConfirmMs,
      rules.diConfirmMs ?? 100
    ),
    debounceBeamMs: clampDebounceMsV1(
      rules.debounceBeamMs ?? rules.diConfirmMs,
      rules.diConfirmMs ?? 100
    ),
    lighting_duration_sec: rules.lightingDurationSec,
    light_duration_sec: rules.lightingDurationSec,
    security_mode: parseHomeSecurityModeV1(
      rules.securityMode,
      "2STEP"
    ),
    light_schedule: {
      start: window.scheduleStart,
      end: window.scheduleEnd,
    },
    flash_duration_sec: rules.flashDurationSec ?? 15,
    flash_enabled: rules.flashEnabled !== false,
    force_relay_test: rules.forceRelayTest === true,
    daytime_test_mode: rules.forceRelayTest === true,
    patlite_threat_enabled: rules.patliteThreatEnabled !== false,
    /* RP2350 RTC 未設定でも
     * VPS の JST 判定を正とする。
     * 点灯窓と同じ時刻で分を渡す。 */
    jstMinutes: getJstMinutesOfDayV1(at),
    lightScheduleActive: isHomeScheduleWindowActiveV1(
      window.scheduleStart,
      window.scheduleEnd,
      at
    ),
  };
}

/** 防犯一時停止（分） */
export function pauseHomeSecurityV1(
  siteId: string,
  minutes: number
): HomeSecurityRulesV1 {
  const until = new Date(Date.now() + minutes * 60_000).toISOString();
  return updateHomeSecurityRulesV1(siteId, {
    securityPausedUntil: until,
  });
}
