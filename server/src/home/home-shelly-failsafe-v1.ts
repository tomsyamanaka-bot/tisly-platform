/**
 * 電源フェイルセーフ（Shelly連動）v1
 *
 * RP2350 通信途絶時に Shelly 電源を
 * 自動再投入する設定と実行ロジック。
 * 既存物件データは削除せず追記のみ。
 */

import { getDatabase } from "../db/database.js";
import { shellyToggle } from "../device/shelly-real-client.js";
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
/** 本番送信が通ったときの社内トースト文言 */
export const SHELLY_CLOUD_REBOOT_OK_MESSAGE_V1 =
  "✅ Shellyへ5秒再起動を送信しました（5秒後に自動復帰します）";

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

export interface ShellyCloudHttpResultV1 {
  ok: boolean;
  status: number;
  /** 応答本文。無いときは成否だけを見る */
  bodyText?: string;
}

export interface ShellyCloudFetchV1 {
  (
    url: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body: string;
    }
  ): Promise<ShellyCloudHttpResultV1>;
}

let cloudFetchForTest: ShellyCloudFetchV1 | null = null;

/** テストがクラウド通信を差し替える */
export function setShellyCloudFetchForTestV1(
  fetcher: ShellyCloudFetchV1 | null
): void {
  cloudFetchForTest = fetcher;
}

/**
 * 本番は物件の認証でクラウドへ送る。
 * SHELLY_MODE や予行フラグでは止めない。
 * 自動テストで差替通信が無いときだけ
 * 予行にして外部へ出さない。
 */
export function shellyCloudRelayIsDryRunV1(input?: {
  nodeEnv?: string;
  hasTestFetcher?: boolean;
  shellyDryRunEnv?: string;
}): boolean {
  const hasTestFetcher =
    input?.hasTestFetcher ?? cloudFetchForTest != null;
  if (hasTestFetcher) return false;
  const nodeEnv = String(
    input?.nodeEnv ?? process.env.NODE_ENV ?? ""
  ).trim();
  // SHELLY_DRY_RUN と SHELLY_MODE は
  // 本番のクラウド送信を止めない。
  // 自動テストの NODE_ENV だけ予行。
  void (
    input?.shellyDryRunEnv ??
    process.env.SHELLY_DRY_RUN ??
    process.env.SHELLY_MODE ??
    ""
  );
  return nodeEnv === "test";
}

let tableReady = false;

function nowIso(): string {
  return new Date().toISOString();
}

function createShellyTableV1(): void {
  getDatabase().exec(`
    CREATE TABLE IF NOT EXISTS home_shelly_failsafe_v1 (
      site_id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
}

function ensureTableV1(): void {
  if (tableReady) return;
  createShellyTableV1();
  tableReady = true;
  if (String(process.env.NODE_ENV || "").trim() !== "test") {
    purgeLeakedShellyConfigsV1();
  }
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

/**
 * サーバURIの末尾に付いた余分を落とす。
 * 空白、カンマ、スラッシュが対象で、
 * 保存時と送信直前の両方で使う。
 */
export function sanitizeShellyServerUriV1(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/[\s,\/]+$/g, "")
    .trim();
}

/** 板橋自宅の Shelly 保存キー */
export const SHELLY_ITABASHI_SITE_V1 = "HOME-JP-ITABASHI-LIVE";
/** 豊島邸の Shelly 保存キー */
export const SHELLY_TOYOSHIMA_SITE_V1 = "HOME-JP-TOYOSHIMA";
/** 龍ヶ崎店の Shelly 保存キー */
export const SHELLY_RYUGASAKI_SITE_V1 = "HOME-JP-RYUGASAKI";
/** Keep Rising の Shelly 保存キー */
export const SHELLY_KEEPRISING_SITE_V1 = "HOME-JP-KEEPRISING";
/**
 * 板橋自宅に登録済みのデバイス。
 * 他物件へ写った行だけを空に戻す。
 */
export const SHELLY_ITABASHI_DEVICE_V1 = "dcda0ce31a38";

const SHELLY_SITE_ALIAS_V1: Record<string, string> = {
  "SEC-JP-ITABASHI-LIVE": SHELLY_ITABASHI_SITE_V1,
  "HOME-JP-ITABASHI-LIVE": SHELLY_ITABASHI_SITE_V1,
  TOMS001: SHELLY_ITABASHI_SITE_V1,
  HOME001: SHELLY_ITABASHI_SITE_V1,
  "SEC-JP-TOYOSHIMA-001": SHELLY_TOYOSHIMA_SITE_V1,
  "SEC-JP-TOSHIMA-001": SHELLY_TOYOSHIMA_SITE_V1,
  "HOME-JP-TOYOSHIMA": SHELLY_TOYOSHIMA_SITE_V1,
  "HOME-JP-TOSHIMA": SHELLY_TOYOSHIMA_SITE_V1,
  TOYOSHIMA001: SHELLY_TOYOSHIMA_SITE_V1,
  TOSHIMA001: SHELLY_TOYOSHIMA_SITE_V1,
  "SEC-JP-RYUGASAKI-001": SHELLY_RYUGASAKI_SITE_V1,
  "HOME-JP-RYUGASAKI": SHELLY_RYUGASAKI_SITE_V1,
  WASHMATE001: SHELLY_RYUGASAKI_SITE_V1,
  RYUGASAKI001: SHELLY_RYUGASAKI_SITE_V1,
  "SEC-JP-KEEPRISING-001": SHELLY_KEEPRISING_SITE_V1,
  "HOME-JP-KEEPRISING": SHELLY_KEEPRISING_SITE_V1,
  KEEPRISING001: SHELLY_KEEPRISING_SITE_V1,
  RISING001: SHELLY_KEEPRISING_SITE_V1,
};

/**
 * 物件ごとの保存キー。
 * 別名は同じ物件へ寄せ、
 * 未知の物件は板橋へ混ぜない。
 */
export function canonicalShellySiteIdV1(siteId: string): string {
  const raw = String(siteId || "").trim();
  if (!raw) return "";
  if (SHELLY_SITE_ALIAS_V1[raw]) return SHELLY_SITE_ALIAS_V1[raw];
  const upper = raw.toUpperCase();
  if (SHELLY_SITE_ALIAS_V1[upper]) return SHELLY_SITE_ALIAS_V1[upper];
  if (upper.includes("RYUGASAKI") || upper.includes("WASHMATE")) {
    return SHELLY_RYUGASAKI_SITE_V1;
  }
  if (upper.includes("KEEPRISING")) return SHELLY_KEEPRISING_SITE_V1;
  if (upper.includes("TOYOSHIMA") || upper.includes("TOSHIMA")) {
    return SHELLY_TOYOSHIMA_SITE_V1;
  }
  if (
    upper.includes("ITABASHI") ||
    upper === "TOMS001" ||
    upper === "HOME001"
  ) {
    return SHELLY_ITABASHI_SITE_V1;
  }
  return raw;
}

function shellyDeviceKeyV1(deviceId: string): string {
  return String(deviceId || "").trim().toLowerCase();
}

function isItabashiShellyDeviceV1(deviceId: string): boolean {
  return shellyDeviceKeyV1(deviceId) === SHELLY_ITABASHI_DEVICE_V1;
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
    shellyServerUri: sanitizeShellyServerUriV1(o.shellyServerUri ?? ""),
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

function deleteShellyRowV1(siteId: string): void {
  const sid = String(siteId || "").trim();
  if (!sid) return;
  getDatabase()
    .prepare(`DELETE FROM home_shelly_failsafe_v1 WHERE site_id = ?`)
    .run(sid);
}

function readShellyRowsV1(): Array<{
  siteId: string;
  config: HomeShellyFailsafeConfigV1;
}> {
  createShellyTableV1();
  const rows = getDatabase()
    .prepare(
      `SELECT site_id, config_json FROM home_shelly_failsafe_v1`
    )
    .all() as Array<{ site_id: string; config_json: string }>;
  return rows.map((row) => {
    const siteId = String(row.site_id || "");
    try {
      return {
        siteId,
        config: parseConfigV1(siteId, JSON.parse(row.config_json)),
      };
    } catch {
      return { siteId, config: defaultConfigV1(siteId) };
    }
  });
}

/**
 * 板橋のデバイスが他物件に
 * 写っている行を OFF・空欄へ戻す。
 * 板橋自宅の認証キーは残す。
 */
export function purgeLeakedShellyConfigsV1(): string[] {
  createShellyTableV1();
  tableReady = true;
  const rows = readShellyRowsV1();
  const cleared: string[] = [];
  const canonicalRow = rows.find(
    (row) => row.siteId === SHELLY_ITABASHI_SITE_V1
  );
  const keeperExisted = Boolean(canonicalRow);
  let keeper = canonicalRow
    ? { ...canonicalRow.config, siteId: SHELLY_ITABASHI_SITE_V1 }
    : defaultConfigV1(SHELLY_ITABASHI_SITE_V1);
  let keeperDirty = false;
  for (const row of rows) {
    const device = row.config.shellyDeviceId || row.config.shellyCloudId;
    if (!isItabashiShellyDeviceV1(device)) continue;
    if (!keeper.shellyServerUri && row.config.shellyServerUri) {
      keeper.shellyServerUri = row.config.shellyServerUri;
      keeperDirty = true;
    }
    if (!keeper.shellyAuthKey && row.config.shellyAuthKey) {
      keeper.shellyAuthKey = row.config.shellyAuthKey;
      keeperDirty = true;
    }
    if (!keeper.shellyDeviceId && device) {
      const id = device.trim();
      keeper.shellyDeviceId = id;
      keeper.shellyCloudId = id;
      keeper.shellyChannel = row.config.shellyChannel;
      if (!keeperExisted) {
        keeper.shellyEnabled = row.config.shellyEnabled;
        keeper.autoRebootEnabled = row.config.shellyEnabled;
      }
      keeperDirty = true;
    }
  }
  if (keeperDirty) {
    keeper.siteId = SHELLY_ITABASHI_SITE_V1;
    keeper.updatedAt = nowIso();
    persistV1(keeper);
  }
  const canonicalDevice = new Map<string, string>();
  for (const row of rows) {
    const canon = canonicalShellySiteIdV1(row.siteId);
    if (row.siteId !== canon) continue;
    canonicalDevice.set(
      canon,
      row.config.shellyDeviceId || row.config.shellyCloudId || ""
    );
  }
  for (const row of rows) {
    const canon = canonicalShellySiteIdV1(row.siteId);
    const device = row.config.shellyDeviceId || row.config.shellyCloudId;
    if (canon === SHELLY_ITABASHI_SITE_V1) {
      if (row.siteId !== SHELLY_ITABASHI_SITE_V1) {
        deleteShellyRowV1(row.siteId);
      }
      continue;
    }
    if (!isItabashiShellyDeviceV1(device)) continue;
    if (row.siteId !== canon) deleteShellyRowV1(row.siteId);
    const stored = canonicalDevice.get(canon) || "";
    const ownLeak =
      row.siteId === canon ||
      !stored ||
      isItabashiShellyDeviceV1(stored);
    if (!ownLeak) continue;
    persistV1(defaultConfigV1(canon));
    if (!cleared.includes(canon)) cleared.push(canon);
  }
  return cleared;
}

/** 物件の Shelly フェイルセーフ設定を取得 */
export function getHomeShellyFailsafeV1(
  siteId: string
): HomeShellyFailsafeConfigV1 {
  const sid = canonicalShellySiteIdV1(String(siteId || "").trim());
  if (!sid) return defaultConfigV1("");
  ensureTableV1();
  const row = getDatabase()
    .prepare(
      `SELECT config_json FROM home_shelly_failsafe_v1 WHERE site_id = ?`
    )
    .get(sid) as { config_json: string } | undefined;
  if (!row?.config_json) return defaultConfigV1(sid);
  try {
    const cfg = parseConfigV1(sid, JSON.parse(row.config_json));
    const device = cfg.shellyDeviceId || cfg.shellyCloudId;
    /*
     * 読み出し時にも漏れを空へ戻す。
     * 板橋自宅の行と鍵は残す。
     */
    if (
      sid !== SHELLY_ITABASHI_SITE_V1 &&
      isItabashiShellyDeviceV1(device)
    ) {
      const clean = defaultConfigV1(sid);
      persistV1(clean);
      return clean;
    }
    return cfg;
  } catch {
    return defaultConfigV1(sid);
  }
}

/** 設定更新（既存キーは保持） */
export function updateHomeShellyFailsafeV1(
  siteId: string,
  patch: HomeShellyFailsafePatchV1
): HomeShellyFailsafeConfigV1 {
  const sid = canonicalShellySiteIdV1(String(siteId || "").trim());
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
  /*
   * 板橋のデバイスIDは板橋の行だけ。
   * 他物件へ来たら空のOFFに戻す。
   */
  if (
    sid !== SHELLY_ITABASHI_SITE_V1 &&
    isItabashiShellyDeviceV1(deviceId)
  ) {
    const clean = defaultConfigV1(sid);
    persistV1(clean);
    return clean;
  }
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
        ? sanitizeShellyServerUriV1(patch.shellyServerUri)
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

/** Gen3 向け Cloud API v2 の switch パス */
export const SHELLY_CLOUD_SWITCH_PATH_V1 =
  "/v2/devices/api/set/switch";

/**
 * 旧 relay/control が URI に残っていても外す。
 * v2 の switch パス自体も一度外してから
 * 同じパスを二重に足さない。
 */
function stripShellyControlPathV1(pathname: string): string {
  let path = String(pathname || "").replace(/\/+$/, "");
  path = path.replace(/\/device\/relay\/control$/i, "");
  path = path.replace(/\/v2\/devices\/api\/set\/switch$/i, "");
  if (path === "/") path = "";
  return path;
}

/**
 * サーバURIから v2 の switch 宛先を作る。
 * プロトコルが http(s) 以外なら null。
 * クエリはここでは付けない。
 */
export function shellyCloudSwitchEndpointV1(
  serverUri: string
): string | null {
  const server = sanitizeShellyServerUriV1(serverUri);
  if (!server) return null;
  let parsed: URL;
  try {
    parsed = new URL(server);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  const path = stripShellyControlPathV1(parsed.pathname);
  return `${parsed.origin}${path}${SHELLY_CLOUD_SWITCH_PATH_V1}`;
}

/**
 * 認証キーはクエリの auth_key だけに載せる。
 * JSON 本文へは入れない。送信の直前に
 * encodeURIComponent で一度だけ符号化する。
 */
export function buildShellyCloudSwitchRequestUrlV1(
  serverOrEndpoint: string,
  authKey: string
): string | null {
  const endpoint = shellyCloudSwitchEndpointV1(serverOrEndpoint);
  const key = String(authKey || "").trim();
  if (!endpoint || !key) return null;
  return `${endpoint}?auth_key=${encodeURIComponent(key)}`;
}

/**
 * Cloud v2 の switch 宛先。鍵が無ければ null。
 * 保存URIが旧 relay/control でも v2 へ直す。
 */
export function resolveShellyCloudControlV1(
  cfg: HomeShellyFailsafeConfigV1
): ShellyCloudTargetV1 | null {
  const deviceId = (cfg.shellyDeviceId || cfg.shellyCloudId || "").trim();
  const server = sanitizeShellyServerUriV1(
    cfg.shellyServerUri || process.env.SHELLY_CLOUD_SERVER || ""
  );
  const authKey = (cfg.shellyAuthKey || shellyAuthFromEnvV1()).trim();
  if (!deviceId || !server || !authKey) return null;
  const endpoint = shellyCloudSwitchEndpointV1(server);
  return {
    url: endpoint || server,
    deviceId,
    channel: clampChannel(cfg.shellyChannel),
    authKey,
  };
}

function redactShellySecretTextV1(raw: string): string {
  return String(raw || "")
    .replace(/auth_key=[^&\s]+/gi, "auth_key=****")
    .replace(/Bearer\s+\S+/gi, "Bearer ****");
}

/** v2 の data.messages から読める失敗文を取る */
function shellyCloudMessageTextV1(
  payload: Record<string, unknown> | null
): string {
  const data = payload?.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  const messages = (data as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) return "";
  const first = messages.find(
    (item) => typeof item === "string" && item.trim()
  );
  return typeof first === "string" ? first.trim() : "";
}

/** クラウド応答の理由を短い日本語にする */
export function shellyCloudErrorReasonV1(
  payload: Record<string, unknown> | null,
  fallback: string
): string {
  let text = fallback;
  const errors = payload?.errors;
  if (typeof errors === "string" && errors.trim()) {
    text = errors;
  } else if (errors && typeof errors === "object" && !Array.isArray(errors)) {
    const entries = Object.entries(errors as Record<string, unknown>);
    if (entries.length) {
      const [key, val] = entries[0];
      text = typeof val === "string" && val.trim() ? `${key} ${val}` : key;
    }
  } else if (typeof payload?.error === "string" && payload.error.trim()) {
    text = payload.error;
  }
  const readable = shellyCloudMessageTextV1(payload);
  const code = typeof payload?.error === "string" ? payload.error : "";
  const low = `${code} ${text} ${readable}`.toLowerCase();
  if (/auth|token|unauthor|forbidden|invalid_key/.test(low)) {
    return "認証キーが正しくありません";
  }
  if (/device_offline|\boffline\b/.test(low)) {
    return "デバイスがオフラインです";
  }
  if (/device.?not.?found|not_found|unknown device|no device/.test(low)) {
    return "デバイスIDが見つかりません";
  }
  if (/channel/.test(low)) {
    return "チャネル指定が正しくありません";
  }
  if (/timeout|timed out|abort/.test(low)) {
    return "通信がタイムアウトしました";
  }
  if (readable) text = readable;
  const clipped = redactShellySecretTextV1(text)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return clipped || "原因不明の応答です";
}

/**
 * クラウド応答を社内向けの文言にする。
 * isok が false、または error があるときは
 * HTTP 成功でも失敗として理由を返す。
 */
export function explainShellyCloudRelayResponseV1(
  status: number,
  bodyText: string
): { ok: boolean; message: string; dryRun: boolean } {
  const raw = String(bodyText || "");
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object") {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = null;
  }
  if (payload && payload.isok === false) {
    const reason = shellyCloudErrorReasonV1(payload, raw || `HTTP ${status}`);
    return {
      ok: false,
      dryRun: false,
      message: `Shellyへの送信に失敗しました（${reason}）`,
    };
  }
  const errorCode =
    payload && typeof payload.error === "string" ? payload.error.trim() : "";
  if (errorCode) {
    const reason = shellyCloudErrorReasonV1(payload, errorCode);
    return {
      ok: false,
      dryRun: false,
      message: `Shellyへの送信に失敗しました（${reason}）`,
    };
  }
  const httpOk = status >= 200 && status < 300;
  if (httpOk && (!payload || payload.isok !== false)) {
    return {
      ok: true,
      dryRun: false,
      message: SHELLY_CLOUD_REBOOT_OK_MESSAGE_V1,
    };
  }
  const reason = shellyCloudErrorReasonV1(
    payload,
    raw.trim() || `HTTP ${status}`
  );
  return {
    ok: false,
    dryRun: false,
    message: `Shellyへの送信に失敗しました（${reason}）`,
  };
}

function shellyTransportFailureMessageV1(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "AbortError") {
    return "Shellyへの送信に失敗しました（通信がタイムアウトしました）";
  }
  return "Shellyへの送信に失敗しました（通信できませんでした）";
}

/**
 * Gen3 は旧 timer を見ないため、
 * on は false、toggle_after は数値の 5。
 * channel も数値。未設定のときは 0。
 */
export function buildShellyCloudSwitchBodyV1(input: {
  deviceId: string;
  channel: number;
}): string {
  const payload = {
    id: String(input.deviceId || "").trim(),
    channel: clampChannel(input.channel),
    on: false,
    toggle_after: SHELLY_FAILSAFE_OFF_SEC_V1,
  };
  return JSON.stringify(payload);
}

/**
 * 互換名。本文は v2 の JSON だけで、
 * 認証キーはクエリ側に残し本文へ入れない。
 */
export function buildShellyCloudOffTimerBodyV1(input: {
  authKey: string;
  deviceId: string;
  channel: number;
}): string {
  void input.authKey;
  return buildShellyCloudSwitchBodyV1({
    deviceId: input.deviceId,
    channel: input.channel,
  });
}

/**
 * 失敗理由をプロセスログへ出す。
 * 認証キーの生値はマスクしてから書く。
 */
function logShellyCloudFailureV1(
  message: string,
  status?: number
): void {
  const safe = redactShellySecretTextV1(message)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  const code = status == null ? "-" : String(status);
  console.error(
    `[shelly-cloud] 5秒再起動に失敗 status=${code} ${safe}`
  );
}

function shellyCloudResultOrLogV1(
  result: { ok: boolean; message: string; dryRun: boolean },
  status?: number
): { ok: boolean; message: string; dryRun: boolean } {
  if (!result.ok) logShellyCloudFailureV1(result.message, status);
  return result;
}

async function postShellyCloudOffTimerV1(
  target: ShellyCloudTargetV1
): Promise<{ ok: boolean; message: string; dryRun?: boolean }> {
  const body = buildShellyCloudSwitchBodyV1({
    deviceId: target.deviceId,
    channel: target.channel,
  });
  const init = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body,
  };
  const targetUrl = buildShellyCloudSwitchRequestUrlV1(
    target.url,
    target.authKey
  );
  if (!targetUrl) {
    return shellyCloudResultOrLogV1({
      ok: false,
      dryRun: false,
      message: "サーバURIの形式が正しくありません",
    });
  }
  if (cloudFetchForTest) {
    const res = await cloudFetchForTest(targetUrl, init);
    if (typeof res.bodyText === "string") {
      return shellyCloudResultOrLogV1(
        explainShellyCloudRelayResponseV1(res.status, res.bodyText),
        res.status
      );
    }
    return shellyCloudResultOrLogV1(
      {
        ok: res.ok,
        dryRun: false,
        message: res.ok
          ? SHELLY_CLOUD_REBOOT_OK_MESSAGE_V1
          : "Shellyへの送信に失敗しました（HTTP応答が失敗です）",
      },
      res.status
    );
  }
  if (shellyCloudRelayIsDryRunV1()) {
    return {
      ok: true,
      dryRun: true,
      message: "dry-run: on=false toggle_after=5",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(targetUrl, {
      ...init,
      signal: controller.signal,
    });
    const text = await res.text();
    return shellyCloudResultOrLogV1(
      explainShellyCloudRelayResponseV1(res.status, text),
      res.status
    );
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    if (/expected pattern|invalid url/i.test(raw)) {
      return shellyCloudResultOrLogV1({
        ok: false,
        dryRun: false,
        message: "サーバURIの形式が正しくありません",
      });
    }
    return shellyCloudResultOrLogV1({
      ok: false,
      dryRun: false,
      message: shellyTransportFailureMessageV1(err),
    });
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
  error?: string;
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
  const enabled = cfg.shellyEnabled || cfg.autoRebootEnabled;
  if (!enabled) {
    if (!isShellyLinkedV1(cfg)) {
      return {
        ok: false,
        message: "Shelly未連携",
        error: "Shelly未連携",
      };
    }
    const blocked = "Shelly連携がOFFのため送信しません";
    return { ok: false, message: blocked, error: blocked };
  }
  const cloud = resolveShellyCloudControlV1(cfg);
  if (cloud) {
    const sent = await postShellyCloudOffTimerV1(cloud);
    if (siteId) {
      updateHomeShellyFailsafeV1(siteId, {
        lastAutoRebootAt: nowIso(),
      });
    }
    const failureText = sent.ok
      ? ""
      : redactShellySecretTextV1(sent.message);
    recordSystemLogV1({
      siteId,
      category: "manual_control",
      message: sent.ok
        ? input.auto
          ? "電源自動復旧（Shellyクラウド）"
          : "Shelly コールドリブート（手動）"
        : failureText || "Shellyへの送信に失敗しました",
      detail: {
        auto: !!input.auto,
        reason: input.reason,
        mode: "cloud-switch-v2",
        channel: cloud.channel,
        on: false,
        toggle_after: SHELLY_FAILSAFE_OFF_SEC_V1,
        ok: sent.ok,
        ...(sent.ok ? {} : { error: failureText }),
      },
      actor: input.actor ?? (input.auto ? "failsafe-worker" : "operator-pro"),
    });
    return {
      ok: sent.ok,
      message: sent.message,
      error: sent.ok ? undefined : sent.message,
      dryRun: sent.dryRun === true,
      offResult: { ok: sent.ok, message: sent.message },
      onResult: {
        ok: sent.ok,
        message: "Shelly側タイマー5秒で自動ON",
      },
    };
  }
  const cloudStarted = Boolean(
    cfg.shellyDeviceId ||
      cfg.shellyCloudId ||
      cfg.shellyServerUri ||
      cfg.shellyAuthKey
  );
  if (cloudStarted) {
    const missing =
      "デバイスID・サーバURI・認証キーが不足しているため送信しません";
    return { ok: false, message: missing, error: missing };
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
    error: ok ? undefined : message,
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
