/**
 * 全現場 RP2350 PoE LAN OTA
 * 既存物件データは削除せず upsert のみ
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getDatabase } from "../db/database.js";
import {
  deviceNeedsSiteFirmwareUpdateV1,
  offeredFirmwareVersionV1,
  tislySiteTargetVersionV1,
} from "./tisly-site-target-version-v1.js";

export type TislyOtaSiteKeyV1 =
  | "toyoshima"
  | "itabashi"
  | "ryugasaki"
  | "keeprising"
  | "corebench";
export type TislyOtaChannelV1 = "staging" | "production";

export type TislyRgbStatusV1 =
  | "UNCONFIGURED"
  | "FAULT"
  | "CONFIGURED"
  | "SHIPPABLE";

export interface TislySelfTestChecksV1 {
  config: boolean;
  lan: boolean;
  heartbeat: boolean;
  ota: boolean;
}

export interface TislyOtaDeviceReportV1 {
  deviceId: string;
  building?: string;
  firmwareVersion: string;
  reportedAt: string;
  shippable?: boolean;
  rgbStatus?: TislyRgbStatusV1;
  selfTest?: TislySelfTestChecksV1;
}

export interface TislyKittingPayloadV1 {
  shippable: boolean;
  rgbStatus: TislyRgbStatusV1;
  label: string;
  reportedAt: string | null;
  devices: Array<{
    deviceId: string;
    shippable: boolean;
    rgbStatus: TislyRgbStatusV1;
    firmwareVersion: string;
    reportedAt: string;
    selfTest?: TislySelfTestChecksV1;
  }>;
}

export interface TislyOtaSiteStateV1 {
  siteKey: TislyOtaSiteKeyV1;
  version: string;
  stagingVersion: string;
  checksum: string;
  checksums: Record<string, string>;
  files: Record<string, string>;
  stagingFiles: Record<string, string>;
  pending: boolean;
  pendingStaging: boolean;
  force: boolean;
  lastDeployAt: string | null;
  lastStagingDeployAt: string | null;
  reported: Record<string, TislyOtaDeviceReportV1>;
}

export interface TislyOtaVersionPayloadV1 {
  ok: true;
  siteId: TislyOtaSiteKeyV1;
  displayName: string;
  homeSiteId: string;
  securitySiteId: string;
  version: string;
  /** リポジトリ上の配信版。予約前は実機へ見せない。 */
  bundleVersion: string;
  checksum: string;
  checksums: Record<string, string>;
  files: string[];
  downloads: Array<{ name: string; url: string }>;
  skipFiles: string[];
  pending: boolean;
  force: boolean;
  channel: TislyOtaChannelV1;
  has_ota_update: boolean;
  /** この現場の実機だけが次の心拍で取り込む */
  update_required: boolean;
  /** 実機が版確認に使うパス（ホストは現場の API 基点） */
  updateUrl: string;
  /** 実機がスクリプトを取るパスの基点 */
  scriptBaseUrl: string;
  runningVersion: string | null;
  lastDeployAt: string | null;
  kitting: TislyKittingPayloadV1;
}

interface TislyOtaStoreV1 {
  sites: Partial<Record<TislyOtaSiteKeyV1, TislyOtaSiteStateV1>>;
  updatedAt: string;
  /** この製品版では全現場の配信予約を済ませた */
  armedRelease?: string | null;
  /**
   * true のあと、心拍や起動では pending を立てない。
   * 予約は /app の単一物件ボタンだけ。
   */
  manualOtaOnly?: boolean;
}

interface SiteProfileV1 {
  siteKey: TislyOtaSiteKeyV1;
  displayName: string;
  homeSiteId: string;
  securitySiteId: string;
  customerCode: string;
  aliases: string[];
  /* 実機上書き禁止（物件固有） */
  skipFiles: string[];
  fileMap: Record<string, string>;
}

const STORE_ID = "global";
const DEFAULT_VERSION = "1.0.0";
const SKIP_CONFIG = ["config.py"];

const SITE_PROFILES: SiteProfileV1[] = [
  {
    siteKey: "toyoshima",
    displayName: "豊島邸",
    homeSiteId: "HOME-JP-TOYOSHIMA",
    securitySiteId: "SEC-JP-TOYOSHIMA-001",
    customerCode: "TOYOSHIMA001",
    aliases: [
      "toyoshima",
      "TOYOSHIMA001",
      "TOSHIMA001",
      "HOME-JP-TOYOSHIMA",
      "SEC-JP-TOYOSHIMA-001",
      "SEC-JP-TOSHIMA-001",
    ],
    skipFiles: SKIP_CONFIG,
    fileMap: {
      "main.py": "main_toyoshima.py",
      "lib/tisly_wdt.py": "lib/tisly_wdt.py",
      "lib/tisly_net_guard.py": "lib/tisly_net_guard.py",
      "lib/tisly_do_guard.py": "lib/tisly_do_guard.py",
      "lib/tisly_chatter_guard.py": "lib/tisly_chatter_guard.py",
      "toyoshima_security.py": "toyoshima_security.py",
      "boot.py": "boot.py",
      "lib/tisly_ota.py": "lib/tisly_ota.py",
      "lib/tisly_rgb.py": "lib/tisly_rgb.py",
      "lib/tisly_usb_safe.py": "lib/tisly_usb_safe.py",
      "tisly_self_test.py": "tisly_self_test.py",
      "config.py": "config_toyoshima.py",
    },
  },
  {
    siteKey: "itabashi",
    displayName: "板橋自宅",
    homeSiteId: "HOME-JP-ITABASHI-LIVE",
    securitySiteId: "SEC-JP-ITABASHI-LIVE",
    customerCode: "TOMS001",
    aliases: [
      "itabashi",
      "TOMS001",
      "HOME001",
      "HOME-JP-ITABASHI-LIVE",
      "SEC-JP-ITABASHI-LIVE",
    ],
    skipFiles: SKIP_CONFIG,
    fileMap: {
      "main.py": "main.py",
      "lib/tisly_wdt.py": "lib/tisly_wdt.py",
      "lib/tisly_do_guard.py": "lib/tisly_do_guard.py",
      "lib/tisly_chatter_guard.py": "lib/tisly_chatter_guard.py",
      "matrix_lidar.py": "matrix_lidar.py",
      "mmwave_gpio44.py": "mmwave_gpio44.py",
      "security_light.py": "security_light.py",
      "boot.py": "boot.py",
      "lib/tisly_ota.py": "lib/tisly_ota.py",
      "lib/tisly_rgb.py": "lib/tisly_rgb.py",
      "lib/tisly_usb_safe.py": "lib/tisly_usb_safe.py",
      "tisly_self_test.py": "tisly_self_test.py",
      "config.py": "config.py",
    },
  },
  {
    siteKey: "ryugasaki",
    displayName: "ウォッシュメイト龍ヶ崎店",
    homeSiteId: "HOME-JP-RYUGASAKI",
    securitySiteId: "SEC-JP-RYUGASAKI-001",
    customerCode: "WASHMATE001",
    aliases: [
      "ryugasaki",
      "WASHMATE001",
      "RYUGASAKI001",
      "HOME-JP-RYUGASAKI",
      "SEC-JP-RYUGASAKI-001",
    ],
    skipFiles: SKIP_CONFIG,
    fileMap: {
      "main.py": "main_ryugasaki.py",
      "lib/tisly_wdt.py": "lib/tisly_wdt.py",
      "lib/tisly_do_guard.py": "lib/tisly_do_guard.py",
      "lib/tisly_chatter_guard.py": "lib/tisly_chatter_guard.py",
      "ryugasaki_security.py": "ryugasaki_security.py",
      "boot.py": "boot.py",
      "lib/tisly_ota.py": "lib/tisly_ota.py",
      "lib/tisly_rgb.py": "lib/tisly_rgb.py",
      "lib/tisly_usb_safe.py": "lib/tisly_usb_safe.py",
      "config.py": "config_ryugasaki.py",
    },
  },
  {
    siteKey: "keeprising",
    displayName: "Keep Rising",
    homeSiteId: "HOME-JP-KEEPRISING",
    securitySiteId: "SEC-JP-KEEPRISING-001",
    customerCode: "KEEPRISING001",
    aliases: [
      "keeprising",
      "KEEPRISING001",
      "RISING001",
      "Rising001",
      "HOME-JP-KEEPRISING",
      "SEC-JP-KEEPRISING-001",
    ],
    skipFiles: SKIP_CONFIG,
    fileMap: {
      "main.py": "main_keeprising.py",
      "lib/tisly_wdt.py": "lib/tisly_wdt.py",
      "lib/tisly_do_guard.py": "lib/tisly_do_guard.py",
      "lib/tisly_chatter_guard.py": "lib/tisly_chatter_guard.py",
      "keeprising_security.py": "keeprising_security.py",
      "boot.py": "boot.py",
      "lib/tisly_ota.py": "lib/tisly_ota.py",
      "lib/tisly_rgb.py": "lib/tisly_rgb.py",
      "lib/tisly_usb_safe.py": "lib/tisly_usb_safe.py",
      "config.py": "config_keeprising.py",
    },
  },
  {
    siteKey: "corebench",
    displayName: "卓上共通コア",
    homeSiteId: "HOME-JP-CORE-BENCH",
    securitySiteId: "SEC-JP-CORE-BENCH",
    customerCode: "TISLYCORE001",
    aliases: [
      "corebench",
      "TISLYCORE001",
      "HOME-JP-CORE-BENCH",
      "SEC-JP-CORE-BENCH",
    ],
    skipFiles: SKIP_CONFIG,
    fileMap: {
      "main.py": "tisly_core_main.py",
      "config.py": "config_core_bench.py",
    },
  },
];

/** 全現場へは広げない。1物件以外はここで止める。 */
function deploySiteKeys(
  siteKey: TislyOtaSiteKeyV1 | "all"
): TislyOtaSiteKeyV1[] {
  if (siteKey === "all") {
    throw new Error("all-sites deploy is disabled");
  }
  return [siteKey];
}

let tableReady = false;

function nowIso(): string {
  return new Date().toISOString();
}

function sha256Text(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function combinedChecksum(checksums: Record<string, string>): string {
  const joined = Object.keys(checksums)
    .sort()
    .map((name) => `${name}:${checksums[name]}`)
    .join("|");
  return sha256Text(joined);
}

function emptySiteState(siteKey: TislyOtaSiteKeyV1): TislyOtaSiteStateV1 {
  return {
    siteKey,
    version: DEFAULT_VERSION,
    stagingVersion: DEFAULT_VERSION,
    checksum: "",
    checksums: {},
    files: {},
    stagingFiles: {},
    pending: false,
    pendingStaging: false,
    force: false,
    lastDeployAt: null,
    lastStagingDeployAt: null,
    reported: {},
  };
}

export function listTislyOtaSiteProfilesV1(): SiteProfileV1[] {
  return SITE_PROFILES.map((p) => ({
    ...p,
    aliases: [...p.aliases],
    skipFiles: [...p.skipFiles],
    fileMap: { ...p.fileMap },
  }));
}

export function resolveTislyOtaSiteKeyV1(
  raw: string | null | undefined
): TislyOtaSiteKeyV1 | "all" | null {
  const key = String(raw ?? "").trim();
  if (!key) return null;
  if (
    key === "all" ||
    key === "*" ||
    key === "core" ||
    key.toLowerCase() === "all-sites"
  ) {
    return "all";
  }
  const lower = key.toLowerCase();
  for (const profile of SITE_PROFILES) {
    if (profile.siteKey === lower) return profile.siteKey;
    if (profile.aliases.some((a) => a.toLowerCase() === lower)) {
      return profile.siteKey;
    }
  }
  const upper = key.toUpperCase();
  if (upper.includes("RYUGASAKI") || upper.includes("WASHMATE")) {
    return "ryugasaki";
  }
  if (upper.includes("KEEPRISING")) {
    return "keeprising";
  }
  /* 豊島邸の別名は板橋へ落とさない */
  if (upper.includes("TOYOSHIMA") || upper.includes("TOSHIMA")) {
    return "toyoshima";
  }
  if (upper.includes("ITABASHI")) {
    return "itabashi";
  }
  return null;
}

export function getTislyOtaSiteProfileV1(
  siteKey: TislyOtaSiteKeyV1
): SiteProfileV1 {
  const found = SITE_PROFILES.find((p) => p.siteKey === siteKey);
  if (!found) {
    throw new Error(`unknown OTA site: ${siteKey}`);
  }
  return found;
}

function resolveFirmwareDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), "rp2350/firmware"),
    path.resolve(process.cwd(), "../rp2350/firmware"),
    path.resolve(here, "../../../rp2350/firmware"),
    path.resolve(here, "../../../../rp2350/firmware"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "boot.py"))) return dir;
  }
  return candidates[1];
}

function readMappedFiles(
  profile: SiteProfileV1
): { files: Record<string, string>; checksums: Record<string, string> } {
  const root = resolveFirmwareDir();
  const files: Record<string, string> = {};
  const checksums: Record<string, string> = {};
  for (const [dest, srcName] of Object.entries(profile.fileMap)) {
    const full = path.join(root, srcName);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, "utf8");
    files[dest] = text;
    checksums[dest] = sha256Text(text);
  }
  return { files, checksums };
}

function looseSemverV1(value: string | null | undefined): string | null {
  const match = String(value || "").match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

function compareSemverV1(a: string, b: string): number {
  const pa = String(a || "")
    .split(".")
    .map((x) => Number.parseInt(x, 10) || 0);
  const pb = String(b || "")
    .split(".")
    .map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function parseBundleSemverV1(text: string): string | null {
  const patterns = [
    /FIRMWARE_LOGIC_VERSION\s*=\s*["'](\d+\.\d+\.\d+)/,
    /OTA_VERSION\s*=\s*["'](\d+\.\d+\.\d+)/,
    /FIRMWARE_VERSION\s*=\s*["'](\d+\.\d+\.\d+)/,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) return m[1];
  }
  return null;
}

function liveBundleSemverV1(
  siteKey: TislyOtaSiteKeyV1,
  files: Record<string, string>
): string | null {
  const names =
    siteKey === "toyoshima"
      ? ["toyoshima_security.py", "config.py", "main.py"]
      : siteKey === "ryugasaki"
        ? ["ryugasaki_security.py", "config.py", "main.py"]
        : siteKey === "keeprising"
          ? ["keeprising_security.py", "config.py", "main.py"]
          : siteKey === "corebench"
            ? ["main.py", "config.py"]
            : ["security_light.py", "config.py", "main.py"];
  let best: string | null = null;
  for (const name of names) {
    const text = files[name];
    if (!text) continue;
    const ver = parseBundleSemverV1(text);
    if (!ver) continue;
    if (!best || compareSemverV1(ver, best) > 0) best = ver;
  }
  return best;
}

/** 画面の「最新」判定。ストアの予約フラグは変えない。 */
export function isOfferedFirmwareCurrentV1(
  siteKey: TislyOtaSiteKeyV1,
  reported: string | null | undefined
): boolean {
  const profile = getTislyOtaSiteProfileV1(siteKey);
  const live = readMappedFiles(profile);
  const offered = offeredFirmwareVersionV1(
    siteKey,
    liveBundleSemverV1(siteKey, live.files)
  );
  const reportedCore = looseSemverV1(reported);
  const offeredCore = looseSemverV1(offered);
  if (!reportedCore || !offeredCore) return false;
  return compareSemverV1(reportedCore, offeredCore) >= 0;
}

/** リポジトリ上の実機スクリプト版を OTA ストアへ反映する（既存データは上書きせず版だけ上げる） */
function syncLiveBundleVersionV1(
  store: TislyOtaStoreV1,
  site: TislyOtaSiteStateV1,
  siteKey: TislyOtaSiteKeyV1,
  live: { files: Record<string, string>; checksums: Record<string, string> }
): void {
  const bundle = liveBundleSemverV1(siteKey, live.files);
  const target =
    offeredFirmwareVersionV1(siteKey, bundle) ||
    tislySiteTargetVersionV1(siteKey) ||
    bundle;
  if (!target) return;
  const liveChecksum = combinedChecksum(live.checksums);
  let changed = false;
  /* 同じ系統でスクリプトが新しければ、その版を配る。1.6 を 1.2 へは上げない */
  if (site.version !== target) {
    site.version = target;
    changed = true;
  }
  if (site.stagingVersion !== target) {
    site.stagingVersion = target;
    changed = true;
  }
  /* ストア版がバンドルより先にバンプされてもライブ本体を配る */
  if (
    site.checksum !== liveChecksum ||
    Object.keys(site.files).length === 0
  ) {
    site.files = { ...live.files };
    site.checksums = { ...live.checksums };
    site.checksum = liveChecksum;
    changed = true;
  }
  const stagingChecksum = combinedChecksum(
    Object.fromEntries(
      Object.entries(site.stagingFiles).map(([name, text]) => [
        name,
        sha256Text(text),
      ])
    )
  );
  if (
    Object.keys(site.stagingFiles).length === 0 ||
    stagingChecksum !== liveChecksum
  ) {
    site.stagingFiles = { ...live.files };
    changed = true;
  }
  if (!changed) return;
  store.sites[siteKey] = site;
  saveStore(store);
}

function ensureTableV1(): void {
  if (tableReady) return;
  getDatabase().exec(`
    CREATE TABLE IF NOT EXISTS tisly_rp2350_ota_v1 (
      id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  tableReady = true;
}

function parseSiteState(
  siteKey: TislyOtaSiteKeyV1,
  raw: unknown
): TislyOtaSiteStateV1 {
  const base = emptySiteState(siteKey);
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  const files =
    o.files && typeof o.files === "object"
      ? { ...(o.files as Record<string, string>) }
      : {};
  const stagingFiles =
    o.stagingFiles && typeof o.stagingFiles === "object"
      ? { ...(o.stagingFiles as Record<string, string>) }
      : {};
  const checksums =
    o.checksums && typeof o.checksums === "object"
      ? { ...(o.checksums as Record<string, string>) }
      : {};
  const reported: Record<string, TislyOtaDeviceReportV1> = {};
  if (o.reported && typeof o.reported === "object") {
    for (const [id, row] of Object.entries(
      o.reported as Record<string, unknown>
    )) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const ver = String(r.firmwareVersion ?? "").trim();
      const rgbStatus = parseTislyRgbStatusV1(r.rgbStatus ?? r.rgb_status);
      const shippable = asBool(r.shippable);
      const selfTest = parseSelfTest(r.selfTest ?? r.self_test);
      if (!ver && shippable === undefined && !rgbStatus && !selfTest) {
        continue;
      }
      reported[id] = {
        deviceId: String(r.deviceId ?? id),
        building:
          typeof r.building === "string" ? r.building : undefined,
        firmwareVersion: ver,
        reportedAt:
          typeof r.reportedAt === "string" ? r.reportedAt : nowIso(),
        shippable,
        rgbStatus: rgbStatus ?? undefined,
        selfTest,
      };
    }
  }
  return {
    ...base,
    version:
      typeof o.version === "string" && o.version.trim()
        ? o.version.trim()
        : base.version,
    stagingVersion:
      typeof o.stagingVersion === "string" && o.stagingVersion.trim()
        ? o.stagingVersion.trim()
        : base.stagingVersion,
    checksum: typeof o.checksum === "string" ? o.checksum : "",
    checksums,
    files,
    stagingFiles,
    pending: Boolean(o.pending),
    pendingStaging: Boolean(o.pendingStaging),
    force: Boolean(o.force),
    lastDeployAt:
      typeof o.lastDeployAt === "string" ? o.lastDeployAt : null,
    lastStagingDeployAt:
      typeof o.lastStagingDeployAt === "string"
        ? o.lastStagingDeployAt
        : null,
    reported,
  };
}

function emptyStore(): TislyOtaStoreV1 {
  return {
    sites: {},
    updatedAt: nowIso(),
    armedRelease: null,
    manualOtaOnly: true,
  };
}

function loadStore(): TislyOtaStoreV1 {
  try {
    ensureTableV1();
    const row = getDatabase()
      .prepare(
        `SELECT state_json FROM tisly_rp2350_ota_v1 WHERE id = ?`
      )
      .get(STORE_ID) as { state_json?: string } | undefined;
    if (!row?.state_json) return emptyStore();
    const parsed = JSON.parse(row.state_json) as Record<string, unknown>;
    const sitesRaw =
      parsed.sites && typeof parsed.sites === "object"
        ? (parsed.sites as Record<string, unknown>)
        : parsed;
    const sites: TislyOtaStoreV1["sites"] = {};
    for (const key of SITE_PROFILES.map((p) => p.siteKey)) {
      if (sitesRaw[key]) {
        sites[key] = parseSiteState(key, sitesRaw[key]);
      }
    }
    const store: TislyOtaStoreV1 = {
      sites,
      updatedAt:
        typeof parsed.updatedAt === "string"
          ? parsed.updatedAt
          : nowIso(),
      armedRelease:
        typeof parsed.armedRelease === "string"
          ? parsed.armedRelease
          : null,
      manualOtaOnly: parsed.manualOtaOnly === true,
    };
    /* 旧ストアは心拍で pending を立てていた。
       最初の読込で一度だけ外し、以後は
       /app の単一物件ボタンだけが予約する。 */
    if (!store.manualOtaOnly) {
      for (const site of Object.values(store.sites)) {
        if (!site) continue;
        site.pending = false;
        site.pendingStaging = false;
        site.force = false;
      }
      store.manualOtaOnly = true;
      try {
        saveStore(store);
      } catch {
        /* 書けなくても、この応答の予約は外す */
      }
    }
    return store;
  } catch {
    return emptyStore();
  }
}

function saveStore(store: TislyOtaStoreV1): void {
  ensureTableV1();
  const next: TislyOtaStoreV1 = {
    sites: { ...store.sites },
    updatedAt: nowIso(),
    armedRelease: store.armedRelease ?? null,
    manualOtaOnly: store.manualOtaOnly !== false,
  };
  getDatabase()
    .prepare(
      `INSERT INTO tisly_rp2350_ota_v1 (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`
    )
    .run(STORE_ID, JSON.stringify(next), next.updatedAt);
}

function getOrCreateSite(
  store: TislyOtaStoreV1,
  siteKey: TislyOtaSiteKeyV1
): TislyOtaSiteStateV1 {
  const existing = store.sites[siteKey];
  if (existing) return existing;
  const created = emptySiteState(siteKey);
  store.sites[siteKey] = created;
  return created;
}

function kittingLabel(status: TislyRgbStatusV1, shippable: boolean): string {
  if (shippable || status === "SHIPPABLE") {
    return "出荷準備完了（正常）";
  }
  if (status === "CONFIGURED") {
    return "設定済・未疎通";
  }
  if (status === "FAULT") {
    return "異常（通信または自己診断失敗）";
  }
  return "未設定・検査未完了";
}

export function parseTislyRgbStatusV1(raw: unknown): TislyRgbStatusV1 | null {
  const key = String(raw ?? "").trim().toUpperCase();
  if (
    key === "UNCONFIGURED" ||
    key === "FAULT" ||
    key === "CONFIGURED" ||
    key === "SHIPPABLE"
  ) {
    return key;
  }
  const lower = String(raw ?? "").trim().toLowerCase();
  if (lower === "green" || lower === "ok") return "SHIPPABLE";
  if (lower === "blue" || lower === "boot") return "CONFIGURED";
  if (lower === "red" || lower === "error") return "FAULT";
  return null;
}

function asBool(raw: unknown): boolean | undefined {
  if (typeof raw === "boolean") return raw;
  if (raw === 1 || raw === "1" || raw === "true") return true;
  if (raw === 0 || raw === "0" || raw === "false") return false;
  return undefined;
}

function parseSelfTest(raw: unknown): TislySelfTestChecksV1 | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    config: asBool(rec.config) === true,
    lan: asBool(rec.lan) === true,
    heartbeat: asBool(rec.heartbeat ?? rec.heartbeat_ok) === true,
    ota: asBool(rec.ota ?? rec.ota_ok) === true,
  };
}

export function extractTislyKittingFromHeartbeatV1(body: unknown): {
  shippable?: boolean;
  rgbStatus?: TislyRgbStatusV1;
  selfTest?: TislySelfTestChecksV1;
} {
  if (!body || typeof body !== "object") return {};
  const rec = body as Record<string, unknown>;
  const nested =
    rec.kitting && typeof rec.kitting === "object"
      ? (rec.kitting as Record<string, unknown>)
      : rec;
  const shippable = asBool(nested.shippable ?? rec.shippable);
  const rgbStatus = parseTislyRgbStatusV1(
    nested.rgb_status ?? nested.rgbStatus ?? rec.rgb_status ?? rec.rgbStatus
  );
  const selfTest = parseSelfTest(
    nested.self_test ?? nested.selfTest ?? rec.self_test ?? rec.selfTest
  );
  return { shippable, rgbStatus: rgbStatus ?? undefined, selfTest };
}

function summarizeKitting(site: TislyOtaSiteStateV1): TislyKittingPayloadV1 {
  const devices = Object.values(site.reported).map((row) => {
    const rgb =
      row.rgbStatus ??
      (row.shippable ? "SHIPPABLE" : "UNCONFIGURED");
    return {
      deviceId: row.deviceId,
      shippable: Boolean(row.shippable) || rgb === "SHIPPABLE",
      rgbStatus: rgb,
      firmwareVersion: row.firmwareVersion,
      reportedAt: row.reportedAt,
      selfTest: row.selfTest,
    };
  });
  if (devices.length === 0) {
    return {
      shippable: false,
      rgbStatus: "UNCONFIGURED",
      label: kittingLabel("UNCONFIGURED", false),
      reportedAt: null,
      devices: [],
    };
  }
  const shippable = devices.every((d) => d.shippable);
  const latest = [...devices].sort((a, b) =>
    String(b.reportedAt).localeCompare(String(a.reportedAt))
  )[0];
  let rgb: TislyRgbStatusV1 = latest?.rgbStatus ?? "UNCONFIGURED";
  if (shippable) rgb = "SHIPPABLE";
  else if (devices.some((d) => d.rgbStatus === "FAULT")) rgb = "FAULT";
  else if (devices.some((d) => d.rgbStatus === "CONFIGURED")) {
    rgb = "CONFIGURED";
  }
  return {
    shippable,
    rgbStatus: rgb,
    label: kittingLabel(rgb, shippable),
    reportedAt: latest?.reportedAt ?? null,
    devices,
  };
}

/** 申告版だけ読む。配信ファイルと予約フラグは変えない */
export function readReportedFirmwareVersionV1(
  siteKey: TislyOtaSiteKeyV1
): string | null {
  try {
    const site = loadStore().sites[siteKey];
    if (!site) return null;
    return pickRunningVersion(site);
  } catch {
    return null;
  }
}

function pickRunningVersion(site: TislyOtaSiteStateV1): string | null {
  const versions = Object.values(site.reported)
    .map((r) => r.firmwareVersion)
    .filter(Boolean);
  if (versions.length === 0) return null;
  /* 文字順だと 1.2.9 が 1.2.61 より新しく見える。数値で比べる */
  let best = versions[0];
  let bestCore = looseSemverV1(best);
  for (let i = 1; i < versions.length; i += 1) {
    const cur = versions[i];
    const core = looseSemverV1(cur);
    if (!bestCore && core) {
      best = cur;
      bestCore = core;
      continue;
    }
    if (core && bestCore && compareSemverV1(core, bestCore) > 0) {
      best = cur;
      bestCore = core;
    }
  }
  return best;
}

function versionCoreEqual(a: string, b: string): boolean {
  const left = looseSemverV1(a);
  const right = looseSemverV1(b);
  if (!left || !right) return a === b;
  return compareSemverV1(left, right) === 0;
}

function allDevicesMatch(
  site: TislyOtaSiteStateV1,
  version: string
): boolean {
  const rows = Object.values(site.reported);
  if (rows.length === 0) return false;
  return rows.every((r) => versionCoreEqual(r.firmwareVersion, version));
}

export function getTislyOtaVersionV1(input: {
  siteKey: TislyOtaSiteKeyV1;
  channel?: TislyOtaChannelV1;
  deviceId?: string | null;
  reportedVersion?: string | null;
  /** stream のとき全ファイル。未指定で版が違う豊島邸は小さい起動ファイルだけ */
  otaEngine?: string | null;
}): TislyOtaVersionPayloadV1 {
  const profile = getTislyOtaSiteProfileV1(input.siteKey);
  const channel = input.channel === "staging" ? "staging" : "production";
  const store = loadStore();
  const site = getOrCreateSite(store, input.siteKey);
  const live = readMappedFiles(profile);
  syncLiveBundleVersionV1(store, site, input.siteKey, live);
  const snapFiles =
    channel === "staging"
      ? Object.keys(site.stagingFiles).length
        ? site.stagingFiles
        : live.files
      : Object.keys(site.files).length
        ? site.files
        : live.files;
  const checksums: Record<string, string> = {};
  for (const [name, text] of Object.entries(snapFiles)) {
    checksums[name] = sha256Text(text);
  }
  const version =
    channel === "staging" ? site.stagingVersion : site.version;
  const reported =
    String(input.reportedVersion ?? "").trim() ||
    (input.deviceId && site.reported[input.deviceId]
      ? site.reported[input.deviceId].firmwareVersion
      : pickRunningVersion(site));
  const reportedExact = String(reported || "").trim();
  /* 古い豊島邸へ渡すファイルの大きさだけを決める。
     ここでは予約も更新フラグも立てない。 */
  const deviceBehind = deviceNeedsSiteFirmwareUpdateV1(
    input.siteKey,
    reportedExact
  );
  const reportedCore = looseSemverV1(reportedExact);
  const targetCore = looseSemverV1(version);
  const atOrAboveTarget =
    Boolean(reportedCore) &&
    Boolean(targetCore) &&
    compareSemverV1(reportedCore as string, targetCore as string) >= 0;
  /* 心拍と版の照会では予約しない。
     pending は /app の単一物件ボタンだけ。
     実機が古くても、予約が無いあいだは
     更新フラグを立てない。 */
  const pendingForOffer =
    channel === "staging" ? site.pendingStaging : site.pending;
  const hasUpdate =
    Boolean(site.force) ||
    (pendingForOffer && !atOrAboveTarget);
  const explicitReported = String(input.reportedVersion ?? "").trim();
  /* 予約が無い実機へ新しい版の文字列を見せると、
     実機が版の差だけで自分から取りに行く。
     ボタンを押すまで、照会してきた版を返す。 */
  const bundleVersion = version;
  const advertised =
    !hasUpdate && explicitReported && explicitReported !== version
      ? explicitReported
      : version;
  const updateUrl = `/api/firmware/${input.siteKey}/version?channel=${channel}`;
  const scriptBaseUrl = `/api/firmware/${input.siteKey}/script?channel=${channel}`;
  const streamEngine = String(input.otaEngine || "").trim() === "stream";
  /* 古い実機だけ、最初は小さい起動ファイルを渡す */
  const legacyBootstrap =
    input.siteKey === "toyoshima" &&
    !streamEngine &&
    deviceBehind;
  let offerChecksums = checksums;
  let offerFiles = Object.keys(checksums).sort();
  if (legacyBootstrap) {
    offerChecksums = {};
    offerFiles = [];
    for (const name of ["boot.py", "lib/tisly_ota.py"]) {
      const text = snapFiles[name];
      if (typeof text !== "string" || !text) continue;
      offerChecksums[name] = sha256Text(text);
      offerFiles.push(name);
    }
    if (offerFiles.length === 0) {
      offerChecksums = checksums;
      offerFiles = Object.keys(checksums).sort();
    }
  }
  const downloads = offerFiles.map((name) => ({
    name,
    url: `${scriptBaseUrl}&name=${encodeURIComponent(name)}`,
  }));
  return {
    ok: true,
    siteId: input.siteKey,
    displayName: profile.displayName,
    homeSiteId: profile.homeSiteId,
    securitySiteId: profile.securitySiteId,
    version: advertised,
    bundleVersion,
    checksum: combinedChecksum(offerChecksums),
    checksums: offerChecksums,
    files: offerFiles,
    downloads,
    skipFiles: [...profile.skipFiles],
    pending: pendingForOffer,
    force: Boolean(site.force),
    channel,
    has_ota_update: hasUpdate,
    update_required: hasUpdate,
    updateUrl,
    scriptBaseUrl,
    runningVersion: reported || null,
    lastDeployAt:
      channel === "staging"
        ? site.lastStagingDeployAt
        : site.lastDeployAt,
    kitting: summarizeKitting(site),
  };
}

export function getTislyOtaScriptV1(input: {
  siteKey: TislyOtaSiteKeyV1;
  name?: string | null;
  channel?: TislyOtaChannelV1;
}): { name: string; body: string; checksum: string } | null {
  const profile = getTislyOtaSiteProfileV1(input.siteKey);
  const channel = input.channel === "staging" ? "staging" : "production";
  let requested = String(input.name ?? "main.py").trim() || "main.py";
  try {
    if (requested.includes("%")) requested = decodeURIComponent(requested);
  } catch {
    /* 不正な % はそのままファイル名として扱う */
  }
  requested = requested.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!(requested in profile.fileMap)) return null;
  const store = loadStore();
  const site = getOrCreateSite(store, input.siteKey);
  /* スナップショットが古いまま配られないよう毎回ライブと突き合わせる */
  syncLiveBundleVersionV1(store, site, input.siteKey, readMappedFiles(profile));
  const snap =
    channel === "staging" ? site?.stagingFiles : site?.files;
  if (snap && typeof snap[requested] === "string") {
    const body = snap[requested];
    return { name: requested, body, checksum: sha256Text(body) };
  }
  const live = readMappedFiles(profile);
  const body = live.files[requested];
  if (typeof body !== "string") return null;
  return { name: requested, body, checksum: sha256Text(body) };
}

function readProductReleaseV1(): string {
  const starts = [
    process.cwd(),
    path.dirname(fileURLToPath(import.meta.url)),
  ];
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 6; i += 1) {
      const pkgPath = path.join(dir, "package.json");
      if (fs.existsSync(pkgPath)) {
        try {
          const json = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
            name?: string;
            version?: string;
          };
          if (json.name === "tisly-home-security-demo" && json.version) {
            return String(json.version).trim();
          }
        } catch {
          /* 次の親を探す */
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return "";
}

/**
 * 全現場予約は廃止した。呼び出し元が残っても、
 * pending は付けず、配信ストアも書き換えない。
 */
export function reserveTislyOtaAllSitesV1(): {
  sites: TislyOtaSiteKeyV1[];
  force: false;
} {
  return { sites: [], force: false };
}

/**
 * 製品版が変わった起動でも、全現場へは予約しない。
 * ストアは読まず、pending も立てない。
 */
export function armTislyOtaForNewReleaseV1(release?: string): {
  armed: boolean;
  release: string;
  sites: TislyOtaSiteKeyV1[];
} {
  try {
    /* 起動時に旧い自動予約を一度だけ外す。
       ここでは新しい pending を立てない。 */
    loadStore();
  } catch {
    /* ストアが無くてもサーバー起動は続ける */
  }
  const current = String(release || readProductReleaseV1() || "").trim();
  if (!current) return { armed: false, release: "", sites: [] };
  return { armed: false, release: current, sites: [] };
}

export function deployTislyOtaFirmwareV1(input: {
  siteKey: TislyOtaSiteKeyV1 | "all";
  channel?: TislyOtaChannelV1;
  force?: boolean;
}): {
  ok: true;
  channel: TislyOtaChannelV1;
  sites: TislyOtaVersionPayloadV1[];
  message: string;
} {
  if (input.siteKey === "all") {
    throw new Error("all-sites deploy is disabled");
  }
  const channel = input.channel === "staging" ? "staging" : "production";
  const keys = deploySiteKeys(input.siteKey);
  const store = loadStore();
  const at = nowIso();
  for (const key of keys) {
    const profile = getTislyOtaSiteProfileV1(key);
    const live = readMappedFiles(profile);
    const site = getOrCreateSite(store, key);
    syncLiveBundleVersionV1(store, site, key, live);
    const checksum = combinedChecksum(live.checksums);
    if (channel === "staging") {
      site.stagingFiles = { ...live.files };
      site.stagingVersion = tislySiteTargetVersionV1(key) || site.stagingVersion;
      site.pendingStaging = true;
      site.lastStagingDeployAt = at;
    } else {
      site.files = { ...live.files };
      site.checksums = { ...live.checksums };
      site.checksum = checksum;
      site.version = tislySiteTargetVersionV1(key) || site.version;
      site.pending = true;
      site.lastDeployAt = at;
    }
    site.force = Boolean(input.force);
    store.sites[key] = site;
  }
  saveStore(store);
  const sites = keys.map((key) =>
    getTislyOtaVersionV1({ siteKey: key, channel })
  );
  const names = sites.map((s) => s.displayName).join("・");
  const message =
    channel === "staging"
      ? `${names} へステージング配信を予約しました`
      : `${names} へ最新ファームウェア配信を予約しました`;
  return { ok: true, channel, sites, message };
}

/**
 * 保存済み報告のいちばん新しい時刻。
 * 再起動でメモリの心拍が消えても、未受信と決めない。
 */
export function readTislyOtaLatestReportedAtV1(
  siteKey: TislyOtaSiteKeyV1
): string | null {
  try {
    const site = loadStore().sites[siteKey];
    const rows = Object.values(site?.reported ?? {});
    let latest: string | null = null;
    let latestMs = Number.NEGATIVE_INFINITY;
    for (const row of rows) {
      const at = row?.reportedAt;
      const ms = at ? Date.parse(at) : Number.NaN;
      if (!Number.isFinite(ms)) continue;
      if (ms >= latestMs) {
        latest = at;
        latestMs = ms;
      }
    }
    return latest;
  } catch {
    return null;
  }
}

/** 保存済みの報告版だけを読む。更新予約は変えない */
export function readTislyOtaReportedFirmwareV1(
  siteKey: TislyOtaSiteKeyV1,
  deviceId: string
): string {
  try {
    const id = String(deviceId || "").trim();
    if (!id) return "";
    const site = loadStore().sites[siteKey];
    return String(site?.reported?.[id]?.firmwareVersion || "").trim();
  } catch {
    return "";
  }
}

export function recordTislyOtaDeviceFirmwareV1(input: {
  siteKey: TislyOtaSiteKeyV1;
  deviceId?: string | null;
  building?: string | null;
  firmwareVersion?: string | null;
  shippable?: boolean;
  rgbStatus?: TislyRgbStatusV1 | null;
  selfTest?: TislySelfTestChecksV1 | null;
  /** stream のとき全ファイル。未指定の古い実機は小さい起動ファイルだけ */
  otaEngine?: string | null;
}): TislyOtaVersionPayloadV1 {
  const version = String(input.firmwareVersion ?? "").trim();
  const store = loadStore();
  const site = getOrCreateSite(store, input.siteKey);
  const id =
    String(input.deviceId ?? "").trim() ||
    String(input.building ?? "").trim() ||
    "default";
  const prev = site.reported[id];
  const hasKitting =
    typeof input.shippable === "boolean" ||
    Boolean(input.rgbStatus) ||
    Boolean(input.selfTest);
  if (version || hasKitting) {
    /* 既存報告は消さず当該キーだけ更新 */
    site.reported = {
      ...site.reported,
      [id]: {
        deviceId: id,
        building: input.building ? String(input.building) : prev?.building,
        firmwareVersion: version || prev?.firmwareVersion || "",
        reportedAt: nowIso(),
        shippable:
          typeof input.shippable === "boolean"
            ? input.shippable
            : prev?.shippable,
        rgbStatus: input.rgbStatus || prev?.rgbStatus,
        selfTest: input.selfTest || prev?.selfTest,
      },
    };
    if (site.pending && allDevicesMatch(site, site.version)) {
      site.pending = false;
      site.force = false;
    }
    if (
      site.pendingStaging &&
      allDevicesMatch(site, site.stagingVersion)
    ) {
      site.pendingStaging = false;
    }
    store.sites[input.siteKey] = site;
    saveStore(store);
  }
  return getTislyOtaVersionV1({
    siteKey: input.siteKey,
    reportedVersion: version || null,
    deviceId: input.deviceId,
    otaEngine: input.otaEngine,
  });
}

export function listTislyOtaCatalogV1(channel?: TislyOtaChannelV1): {
  ok: true;
  channel: TislyOtaChannelV1;
  sites: TislyOtaVersionPayloadV1[];
} {
  const ch = channel === "staging" ? "staging" : "production";
  return {
    ok: true,
    channel: ch,
    sites: SITE_PROFILES.map((profile) =>
      getTislyOtaVersionV1({ siteKey: profile.siteKey, channel: ch })
    ),
  };
}

/**
 * 実機版と配信版の比較だけ。
 * 更新予約のフラグは変えない。
 */
export function readTislyFirmwareBoardV1(siteKey: TislyOtaSiteKeyV1): {
  runningVersion: string | null;
  latestVersion: string | null;
  versionsMatch: boolean | null;
} {
  let running: string | null = null;
  try {
    const site = loadStore().sites[siteKey];
    running = site ? pickRunningVersion(site) : null;
  } catch {
    running = null;
  }
  const profile = getTislyOtaSiteProfileV1(siteKey);
  const live = readMappedFiles(profile);
  const latest = offeredFirmwareVersionV1(
    siteKey,
    liveBundleSemverV1(siteKey, live.files)
  );
  const versionsMatch =
    running && latest
      ? isOfferedFirmwareCurrentV1(siteKey, running)
      : null;
  return {
    runningVersion: running,
    latestVersion: latest,
    versionsMatch,
  };
}

/** テスト専用。本番の既存行は触らない */
export function resetTislyOtaStoreForTestV1(): void {
  try {
    ensureTableV1();
    getDatabase().exec(`DELETE FROM tisly_rp2350_ota_v1`);
  } catch {
    /* テーブル未作成なら無視 */
  }
}
