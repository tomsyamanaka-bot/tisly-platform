/**
 * 電源フェイルセーフ（Shelly連動）v1
 *
 * RP2350 通信途絶時に Shelly 電源を
 * 自動再投入する設定と実行ロジック。
 * 既存物件データは削除せず追記のみ。
 */

import { getDatabase } from "../db/database.js";
import {
  getShellyEnvMode,
  shellyToggle,
} from "../device/shelly-real-client.js";
import { maintenanceBlocksAutoRebootV1 } from "./home-ops-safety-v1.js";
import {
  TISLY_SHELLY_AUTO_REBOOT_LOCK_MS_V1,
  TISLY_SHELLY_AUTO_REBOOT_MS_V1,
} from "./home-heartbeat-standard-v1.js";
import { recordSystemLogV1 } from "./home-system-log-v1.js";

/** 自動再起動クールダウン既定（分）· 無限再起動防止 */
export const SHELLY_FAILSAFE_COOLDOWN_MIN_V1 = 30;
/** 自動キック直後の最低ロック（分） */
export const SHELLY_AUTO_REBOOT_LOCK_MIN_V1 = 30;
/** OFF→ON 間隔（秒） */
export const SHELLY_FAILSAFE_OFF_SEC_V1 = 5;
/** 同一途絶期間の最大自動キック回数 */
export const SHELLY_FAILSAFE_MAX_RETRIES_V1 = 2;

export interface HomeShellyFailsafeConfigV1 {
  siteId: string;
  /** 自動電源復旧 ON/OFF */
  autoRebootEnabled: boolean;
  /** 連携の有効フラグ（自動復旧と同じ） */
  shellyEnabled: boolean;
  /** Shelly ローカルIP または http(s) URL */
  shellyHost: string;
  /** Shelly Cloud のサーバ URI */
  shellyServerUri: string;
  /** Shelly Cloud デバイスID（任意） */
  shellyCloudId: string;
  /** デバイス ID（クラウド ID と同じ） */
  shellyDeviceId: string;
  /** リレーチャネル。Mini / Pro は 0 */
  shellyChannel: number;
  /** 認証キー（保存用・表示はマスク） */
  shellyAuthKey: string;
  /** クールダウン（分）15〜30 */
  cooldownMinutes: number;
  /** 同一途絶中の自動キック回数 */
  autoKickCount: number;
  /** 最終自動再投入時刻 */
  lastAutoRebootAt: string | null;
  updatedAt: string;
}

export interface HomeShellyFailsafePatchV1 {
  autoRebootEnabled?: boolean;
  shellyEnabled?: boolean;
  shellyHost?: string;
  shellyServerUri?: string;
  shellyCloudId?: string;
  shellyDeviceId?: string;
  shellyChannel?: number;
  shellyAuthKey?: string;
  cooldownMinutes?: number;
  autoKickCount?: number;
  lastAutoRebootAt?: string | null;
}

export interface ShellyCloudFetchV1 {
  (
    url: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body: string;
    }
  ): Promise<{ ok: boolean; status: number }>;
}

let cloudFetchForTest: ShellyCloudFetchV1 | null = null;

/** テストがクラウド通信を差し替える */
export function setShellyCloudFetchForTestV1(
  fetcher: ShellyCloudFetchV1 | null
): void {
  cloudFetchForTest = fetcher;
}

let tableReady = false;

function nowIso(): string {
  return new Date().toISOString();
}

function ensureTableV1(): void {
  if (tableReady) return;
  getDatabase().exec(`
    CREATE TABLE IF NOT EXISTS home_shelly_failsafe_v1 (
      site_id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  tableReady = true;
}

function clampCooldownMin(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(15, Math.min(30, Math.round(n)));
}

function clampChannel(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(3, Math.round(n)));
}

function clampKickCount(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(SHELLY_FAILSAFE_MAX_RETRIES_V1, Math.round(n));
}

function defaultConfigV1(siteId: string): HomeShellyFailsafeConfigV1 {
  return {
    siteId,
    autoRebootEnabled: false,
    shellyEnabled: false,
    shellyHost: "",
    shellyServerUri: "",
    shellyCloudId: "",
    shellyDeviceId: "",
    shellyChannel: 0,
    shellyAuthKey: "",
    cooldownMinutes: SHELLY_FAILSAFE_COOLDOWN_MIN_V1,
    autoKickCount: 0,
    lastAutoRebootAt: null,
    updatedAt: nowIso(),
  };
}

function parseConfigV1(
  siteId: string,
  raw: unknown
): HomeShellyFailsafeConfigV1 {
  const base = defaultConfigV1(siteId);
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  const enabled =
    typeof o.shellyEnabled === "boolean"
      ? o.shellyEnabled
      : Boolean(o.autoRebootEnabled);
  const deviceId = String(
    o.shellyDeviceId ?? o.shellyCloudId ?? ""
  ).trim();
  return {
    siteId,
    autoRebootEnabled: enabled,
    shellyEnabled: enabled,
    shellyHost: String(o.shellyHost ?? "").trim(),
    shellyServerUri: String(o.shellyServerUri ?? "").trim(),
    shellyCloudId: deviceId,
    shellyDeviceId: deviceId,
    shellyChannel: clampChannel(o.shellyChannel),
    shellyAuthKey: String(o.shellyAuthKey ?? "").trim(),
    cooldownMinutes: clampCooldownMin(
      o.cooldownMinutes,
      SHELLY_FAILSAFE_COOLDOWN_MIN_V1
    ),
    autoKickCount: clampKickCount(o.autoKickCount),
    lastAutoRebootAt:
      typeof o.lastAutoRebootAt === "string" ? o.lastAutoRebootAt : null,
    updatedAt:
      typeof o.updatedAt === "string" ? o.updatedAt : nowIso(),
  };
}

function persistV1(cfg: HomeShellyFailsafeConfigV1): void {
  ensureTableV1();
  getDatabase()
    .prepare(
      `INSERT INTO home_shelly_failsafe_v1 (site_id, config_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(site_id) DO UPDATE SET
         config_json = excluded.config_json,
         updated_at = excluded.updated_at`
    )
    .run(cfg.siteId, JSON.stringify(cfg), cfg.updatedAt);
}

/** 物件の Shelly フェイルセーフ設定を取得 */
export function getHomeShellyFailsafeV1(
  siteId: string
): HomeShellyFailsafeConfigV1 {
  const sid = String(siteId || "").trim();
  if (!sid) return defaultConfigV1("");
  ensureTableV1();
  const row = getDatabase()
    .prepare(
      `SELECT config_json FROM home_shelly_failsafe_v1 WHERE site_id = ?`
    )
    .get(sid) as { config_json: string } | undefined;
  if (!row?.config_json) return defaultConfigV1(sid);
  try {
    return parseConfigV1(sid, JSON.parse(row.config_json));
  } catch {
    return defaultConfigV1(sid);
  }
}

/** 設定更新（既存キーは保持） */
export function updateHomeShellyFailsafeV1(
  siteId: string,
  patch: HomeShellyFailsafePatchV1
): HomeShellyFailsafeConfigV1 {
  const sid = String(siteId || "").trim();
  if (!sid) throw new Error("siteId required");
  const current = getHomeShellyFailsafeV1(sid);
  const enabled =
    patch.shellyEnabled !== undefined
      ? Boolean(patch.shellyEnabled)
      : patch.autoRebootEnabled !== undefined
        ? Boolean(patch.autoRebootEnabled)
        : current.autoRebootEnabled;
  const deviceId =
    patch.shellyDeviceId !== undefined
      ? String(patch.shellyDeviceId).trim()
      : patch.shellyCloudId !== undefined
        ? String(patch.shellyCloudId).trim()
        : current.shellyDeviceId || current.shellyCloudId;
  const next: HomeShellyFailsafeConfigV1 = {
    ...current,
    autoRebootEnabled: enabled,
    shellyEnabled: enabled,
    shellyHost:
      patch.shellyHost !== undefined
        ? String(patch.shellyHost).trim()
        : current.shellyHost,
    shellyServerUri:
      patch.shellyServerUri !== undefined
        ? String(patch.shellyServerUri).trim()
        : current.shellyServerUri,
    shellyCloudId: deviceId,
    shellyDeviceId: deviceId,
    shellyChannel:
      patch.shellyChannel !== undefined
        ? clampChannel(patch.shellyChannel)
        : current.shellyChannel,
    shellyAuthKey:
      patch.shellyAuthKey !== undefined
        ? String(patch.shellyAuthKey).trim()
        : current.shellyAuthKey,
    cooldownMinutes:
      patch.cooldownMinutes !== undefined
        ? clampCooldownMin(patch.cooldownMinutes, current.cooldownMinutes)
        : current.cooldownMinutes,
    autoKickCount:
      patch.autoKickCount !== undefined
        ? clampKickCount(patch.autoKickCount)
        : patch.lastAutoRebootAt === null
          ? 0
          : current.autoKickCount,
    lastAutoRebootAt:
      patch.lastAutoRebootAt !== undefined
        ? patch.lastAutoRebootAt
        : current.lastAutoRebootAt,
    updatedAt: nowIso(),
  };
  persistV1(next);
  return next;
}

/** 物件に接続先が保存されているか */
export function isShellyLinkedV1(
  cfg: HomeShellyFailsafeConfigV1
): boolean {
  const device = (cfg.shellyDeviceId || cfg.shellyCloudId || "").trim();
  const server = (cfg.shellyServerUri || "").trim();
  const host = (cfg.shellyHost || "").trim();
  return Boolean(host || device || server);
}

/** UI 表示用（認証キーをマスク） */
export function maskHomeShellyFailsafeV1(
  cfg: HomeShellyFailsafeConfigV1
): HomeShellyFailsafeConfigV1 & {
  shellyAuthKeyMasked: string;
  shellyAuthKeyDisplay: string;
  shellyLinked: boolean;
} {
  const key = cfg.shellyAuthKey || "";
  const masked =
    key.length <= 4
      ? key
        ? "••••"
        : ""
      : `${"•".repeat(Math.min(8, key.length - 4))}${key.slice(-4)}`;
  return {
    ...cfg,
    shellyAuthKey: "",
    shellyAuthKeyMasked: masked,
    shellyAuthKeyDisplay: key ? "****" : "",
    shellyLinked: isShellyLinkedV1(cfg),
  };
}

/** 10分30秒以上の未受信ならキック対象 */
export function shellyHeartbeatGapDueV1(elapsedMs: number): boolean {
  return elapsedMs >= TISLY_SHELLY_AUTO_REBOOT_MS_V1;
}

export interface ShellyCloudTargetV1 {
  url: string;
  deviceId: string;
  channel: number;
  authKey: string;
}

function shellyAuthFromEnvV1(): string {
  return String(
    process.env.SHELLY_CLOUD_AUTH_KEY ||
      process.env.SHELLY_AUTH_KEY ||
      ""
  ).trim();
}

/** Cloud の relay/control 宛先。キーが無ければ null */
export function resolveShellyCloudControlV1(
  cfg: HomeShellyFailsafeConfigV1
): ShellyCloudTargetV1 | null {
  const deviceId = (cfg.shellyDeviceId || cfg.shellyCloudId || "").trim();
  const server = (
    cfg.shellyServerUri ||
    process.env.SHELLY_CLOUD_SERVER ||
    ""
  ).trim();
  const authKey = (cfg.shellyAuthKey || shellyAuthFromEnvV1()).trim();
  if (!deviceId || !server || !authKey) return null;
  const base = server.replace(/\/$/, "");
  const url = /\/device\/relay\/control$/i.test(base)
    ? base
    : `${base}/device/relay/control`;
  return {
    url,
    deviceId,
    channel: clampChannel(cfg.shellyChannel),
    authKey,
  };
}

/** turn=off&timer=5 のフォーム本文 */
export function buildShellyCloudOffTimerBodyV1(input: {
  authKey: string;
  deviceId: string;
  channel: number;
}): string {
  return new URLSearchParams({
    auth_key: input.authKey,
    id: input.deviceId,
    channel: String(clampChannel(input.channel)),
    turn: "off",
    timer: "5",
  }).toString();
}

async function postShellyCloudOffTimerV1(
  target: ShellyCloudTargetV1
): Promise<{ ok: boolean; message: string; dryRun?: boolean }> {
  const body = buildShellyCloudOffTimerBodyV1(target);
  if (cloudFetchForTest) {
    const res = await cloudFetchForTest(target.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    return {
      ok: res.ok,
      message: res.ok
        ? "Shellyへ turn=off timer=5 を送信しました"
        : "Shellyクラウド制御に失敗しました",
    };
  }
  if (getShellyEnvMode() === "mock") {
    return {
      ok: true,
      dryRun: true,
      message: "dry-run: turn=off&timer=5",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(target.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: controller.signal,
    });
    return {
      ok: res.ok,
      message: res.ok
        ? "Shellyへ turn=off timer=5 を送信しました"
        : "Shellyクラウド制御に失敗しました",
    };
  } catch {
    return { ok: false, message: "Shellyクラウド制御に失敗しました" };
  } finally {
    clearTimeout(timer);
  }
}

/** Shelly RPC 用ベースURLを組み立て */
export function resolveShellyFailsafeBaseUrlV1(
  cfg: HomeShellyFailsafeConfigV1
): string | null {
  const host = String(cfg.shellyHost || "").trim();
  if (!host) return null;
  if (/^https?:\/\//i.test(host)) {
    return host.replace(/\/$/, "");
  }
  return `http://${host.replace(/\/$/, "")}`;
}

function isInCooldownV1(
  cfg: HomeShellyFailsafeConfigV1,
  nowMs: number = Date.now()
): boolean {
  if (!cfg.lastAutoRebootAt) return false;
  const last = Date.parse(cfg.lastAutoRebootAt);
  if (!Number.isFinite(last)) return false;
  const coolMs = shellyAutoRebootLockMsV1(cfg.cooldownMinutes);
  return nowMs - last < coolMs;
}

/** 設定値に関わらず最低 30 分のロック分数 */
export function shellyAutoRebootLockMinutesV1(
  cooldownMinutes?: number
): number {
  const cfgMin = Number(cooldownMinutes);
  const minutes = Number.isFinite(cfgMin)
    ? Math.max(SHELLY_AUTO_REBOOT_LOCK_MIN_V1, Math.round(cfgMin))
    : SHELLY_AUTO_REBOOT_LOCK_MIN_V1;
  return minutes;
}

/** 自動キック後の実効ロック時間（ms） */
export function shellyAutoRebootLockMsV1(
  cooldownMinutes?: number
): number {
  const fromMin = shellyAutoRebootLockMinutesV1(cooldownMinutes) * 60_000;
  return Math.max(TISLY_SHELLY_AUTO_REBOOT_LOCK_MS_V1, fromMin);
}

/** 自動キックがロック中か（テスト／watchdog 用） */
export function isShellyAutoRebootLockedV1(
  cfg: HomeShellyFailsafeConfigV1,
  nowMs: number = Date.now()
): boolean {
  return isInCooldownV1(cfg, nowMs);
}

export interface ShellyColdCycleResultV1 {
  ok: boolean;
  message: string;
  dryRun?: boolean;
  offResult?: { ok: boolean; message: string };
  onResult?: { ok: boolean; message: string };
}

/**
 * Shelly リレー OFF → 5秒 → ON
 * （物件設定の接続先を優先）
 */
export async function runShellyColdPowerCycleFromConfigV1(input: {
  siteId: string;
  actor?: string;
  /** 自動キック時 true */
  auto?: boolean;
  reason?: string;
}): Promise<ShellyColdCycleResultV1> {
  const siteId = String(input.siteId || "").trim();
  const cfg = getHomeShellyFailsafeV1(siteId);
  const cloud = resolveShellyCloudControlV1(cfg);
  if (cloud) {
    const sent = await postShellyCloudOffTimerV1(cloud);
    if (siteId) {
      updateHomeShellyFailsafeV1(siteId, {
        lastAutoRebootAt: nowIso(),
      });
    }
    recordSystemLogV1({
      siteId,
      category: "manual_control",
      message: input.auto
        ? "電源自動復旧（Shellyクラウド）"
        : "Shelly コールドリブート（手動）",
      detail: {
        auto: !!input.auto,
        reason: input.reason,
        mode: "cloud-timer",
        channel: cloud.channel,
        ok: sent.ok,
      },
      actor: input.actor ?? (input.auto ? "failsafe-worker" : "operator-pro"),
    });
    return {
      ok: sent.ok,
      message: sent.message,
      dryRun: sent.dryRun,
      offResult: { ok: sent.ok, message: sent.message },
      onResult: {
        ok: sent.ok,
        message: "Shelly側タイマー5秒で自動ON",
      },
    };
  }
  if (!isShellyLinkedV1(cfg) && !input.auto) {
    return { ok: false, message: "Shelly未連携" };
  }
  const baseUrl = resolveShellyFailsafeBaseUrlV1(cfg);
  const authToken = cfg.shellyAuthKey || undefined;

  const offResult = await shellyToggle({
    confirm: true,
    on: false,
    baseUrl: baseUrl || undefined,
    authToken,
  });
  await new Promise((r) => setTimeout(r, SHELLY_FAILSAFE_OFF_SEC_V1 * 1000));
  const onResult = await shellyToggle({
    confirm: true,
    on: true,
    baseUrl: baseUrl || undefined,
    authToken,
  });

  const ok = offResult.ok && onResult.ok;
  const message = ok
    ? "Shelly電源制御：5秒OFF後に再投入しました"
    : "Shelly電源制御の一部が失敗しました";

  // キック直後は最低30分ロック
  // （手動・自動とも追加キックを遮断）
  if (siteId) {
    updateHomeShellyFailsafeV1(siteId, {
      lastAutoRebootAt: nowIso(),
    });
  }

  recordSystemLogV1({
    siteId,
    category: "manual_control",
    message: input.auto
      ? "電源自動復旧（Shelly連動）"
      : "Shelly コールドリブート（手動）",
    detail: {
      auto: !!input.auto,
      reason: input.reason,
      offResult,
      onResult,
      baseUrl: baseUrl || "(env default)",
    },
    actor: input.actor ?? (input.auto ? "failsafe-worker" : "operator-pro"),
  });

  return {
    ok,
    message,
    dryRun: offResult.dryRun || onResult.dryRun,
    offResult: { ok: offResult.ok, message: offResult.message },
    onResult: { ok: onResult.ok, message: onResult.message },
  };
}

export interface ShellyAutoRebootAttemptV1 {
  triggered: boolean;
  skippedReason?: string;
  result?: ShellyColdCycleResultV1;
  config: HomeShellyFailsafeConfigV1;
}

/**
 * 通信途絶時の自動キック（クールダウン付き）
 */
export async function maybeTriggerShellyAutoRebootV1(input: {
  siteId: string;
  buildingLabel?: string;
  reason?: string;
}): Promise<ShellyAutoRebootAttemptV1> {
  const siteId = String(input.siteId || "").trim();
  const cfg = getHomeShellyFailsafeV1(siteId);

  if (maintenanceBlocksAutoRebootV1(siteId)) {
    return { triggered: false, skippedReason: "点検中", config: cfg };
  }
  if (!cfg.autoRebootEnabled && !cfg.shellyEnabled) {
    return { triggered: false, skippedReason: "自動再起動OFF", config: cfg };
  }
  if (
    !resolveShellyCloudControlV1(cfg) &&
    !resolveShellyFailsafeBaseUrlV1(cfg) &&
    !process.env.SHELLY_BASE_URL
  ) {
    return {
      triggered: false,
      skippedReason: "Shelly接続先未設定",
      config: cfg,
    };
  }
  if ((cfg.autoKickCount ?? 0) >= SHELLY_FAILSAFE_MAX_RETRIES_V1) {
    return {
      triggered: false,
      skippedReason: "リトライ上限（最大2回）",
      config: cfg,
    };
  }
  if (isInCooldownV1(cfg)) {
    const lockMin = shellyAutoRebootLockMinutesV1(cfg.cooldownMinutes);
    return {
      triggered: false,
      skippedReason: `クールダウン中（最低${lockMin}分ロック）`,
      config: cfg,
    };
  }

  const result = await runShellyColdPowerCycleFromConfigV1({
    siteId,
    auto: true,
    actor: "failsafe-worker",
    reason:
      input.reason ||
      `${input.buildingLabel || "RP2350"}通信途絶による電源自動復旧`,
  });

  const updated = updateHomeShellyFailsafeV1(siteId, {
    lastAutoRebootAt: nowIso(),
    autoKickCount: (cfg.autoKickCount ?? 0) + 1,
  });

  return { triggered: true, result, config: updated };
}

/** 通信が戻ったらリトライ枠だけ戻す。30分ロックは残す */
export function resetShellyOutageRetriesV1(siteId: string): void {
  const sid = String(siteId || "").trim();
  if (!sid) return;
  const cfg = getHomeShellyFailsafeV1(sid);
  if (!cfg.autoKickCount) return;
  updateHomeShellyFailsafeV1(sid, { autoKickCount: 0 });
}

/**
 * 最終心拍から 10分30秒以上なら
 * 連携 ON の物件だけ自動キックする。
 */
export async function evaluateShellyHeartbeatGapV1(input: {
  siteId: string;
  lastHeartbeatAt: string | null;
  nowMs?: number;
  deviceLabel?: string;
}): Promise<ShellyAutoRebootAttemptV1 | null> {
  const at = input.lastHeartbeatAt;
  if (!at) return null;
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed)) return null;
  const nowMs = input.nowMs ?? Date.now();
  const elapsed = nowMs - parsed;
  if (!shellyHeartbeatGapDueV1(elapsed)) return null;
  return maybeTriggerShellyAutoRebootV1({
    siteId: input.siteId,
    buildingLabel: input.deviceLabel || "主装置",
    reason: "ハートビート10分30秒未受信",
  });
}

/** Shelly Script 用テンプレート生成 */
export function buildShellyLocalWatchdogScriptV1(input?: {
  targetUrl?: string;
  failThreshold?: number;
  intervalMs?: number;
  offMs?: number;
}): string {
  const target =
    String(input?.targetUrl || "http://192.168.1.50/").trim() ||
    "http://192.168.1.50/";
  const failThreshold = Math.max(1, Math.min(10, input?.failThreshold ?? 3));
  const intervalMs = Math.max(10000, input?.intervalMs ?? 60000);
  const offMs = Math.max(1000, Math.min(30000, input?.offMs ?? 5000));

  return `// TiSLY 電源フェイルセーフ — Shelly 1 Mini Gen3
// RP2350 疎通監視 → 連続失敗で電源再投入
// このスクリプトを Shelly に保存して有効化してください

let TARGET_URL = ${JSON.stringify(target)};
let FAIL_LIMIT = ${failThreshold};
let INTERVAL_MS = ${intervalMs};
let OFF_MS = ${offMs};
let failCount = 0;
let cycling = false;

function powerCycle() {
  if (cycling) return;
  cycling = true;
  print("[TiSLY] RP不通 → Shelly電源OFF");
  Shelly.call("Switch.Set", { id: 0, on: false }, function () {
    Timer.set(OFF_MS, false, function () {
      print("[TiSLY] Shelly電源ON（再投入）");
      Shelly.call("Switch.Set", { id: 0, on: true }, function () {
        cycling = false;
        failCount = 0;
      });
    });
  });
}

function checkTarget() {
  if (cycling) return;
  Shelly.call(
    "HTTP.GET",
    { url: TARGET_URL, timeout: 5 },
    function (res, err_code) {
      let ok = err_code === 0 && res && (res.code === 200 || res.code === 204);
      if (ok) {
        failCount = 0;
        return;
      }
      failCount = failCount + 1;
      print("[TiSLY] 疎通失敗 ", failCount, "/", FAIL_LIMIT);
      if (failCount >= FAIL_LIMIT) {
        powerCycle();
      }
    }
  );
}

Timer.set(INTERVAL_MS, true, checkTarget);
print("[TiSLY] ローカル自律Ping監視を開始");
`;
}
