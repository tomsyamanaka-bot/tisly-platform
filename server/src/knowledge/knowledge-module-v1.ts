/** TiSLY Knowledge Module v1 —
 * 現場ナレッジ（PDF/写真/動画添付 · タグ）
 */

import fs from "fs";
import path from "path";
import { v4 as uuid } from "uuid";
import {
  FAB_FINISH_MODULE_SEED_IDS,
  getFabFinishModuleSeedItemsV1,
} from "./knowledge-fab-finish-seed-v1.js";
import {
  ECO_WATER_PH_MODULE_SEED_IDS,
  getEcoWaterPhModuleSeedItemsV1,
} from "./knowledge-eco-water-ph-seed-v1.js";
import {
  ECO_WATER_FIELD_MODULE_SEED_IDS,
  getEcoWaterFieldModuleSeedItemsV1,
} from "./knowledge-eco-water-field-seed-v1.js";
import {
  SECURITY_FLOOR_MODULE_SEED_IDS,
  getSecurityFloorModuleSeedItemsV1,
} from "./knowledge-security-floor-seed-v1.js";
import {
  OPS_INSIGHT_MODULE_SEED_IDS,
  getOpsInsightModuleSeedItemsV1,
} from "./knowledge-ops-insight-seed-v1.js";
import {
  SECURITY_STREAM_MODULE_SEED_IDS,
  getSecurityStreamModuleSeedItemsV1,
} from "./knowledge-security-stream-seed-v1.js";
import {
  VOICE_CALL_MODULE_SEED_IDS,
  getVoiceCallModuleSeedItemsV1,
} from "./knowledge-voice-call-seed-v1.js";
import {
  FACTORY_STL_MODULE_SEED_IDS,
  getFactoryStlModuleSeedItemsV1,
} from "./knowledge-factory-stl-seed-v1.js";
import {
  REVOPOINT_SCAN_MODULE_SEED_IDS,
  getRevopointScanModuleSeedItemsV1,
} from "./knowledge-revopoint-scan-seed-v1.js";
import {
  HYBRID_3D_STORE_MODULE_SEED_IDS,
  getHybrid3dStoreModuleSeedItemsV1,
} from "./knowledge-hybrid-3d-store-seed-v1.js";
import {
  PARAMETRIC_3D_MODULE_SEED_IDS,
  getParametric3dModuleSeedItemsV1,
} from "./knowledge-parametric-3d-seed-v1.js";
import {
  FACTORY_DX_PART1_MODULE_SEED_IDS,
  getFactoryDxPart1ModuleSeedItemsV1,
} from "./knowledge-factory-dx-part1-seed-v1.js";
import {
  FACTORY_DX_PART2_MODULE_SEED_IDS,
  getFactoryDxPart2ModuleSeedItemsV1,
} from "./knowledge-factory-dx-part2-seed-v1.js";
import {
  IR_BEAM_MOUNT_MODULE_SEED_IDS,
  getIrBeamMountModuleSeedItemsV1,
} from "./knowledge-ir-beam-mount-seed-v1.js";
import {
  RJ45_BEAM_HOUSING_MODULE_SEED_IDS,
  getRj45BeamHousingModuleSeedItemsV1,
} from "./knowledge-rj45-beam-housing-seed-v1.js";
import {
  SMART_INTERCOM_MODULE_SEED_IDS,
  getSmartIntercomModuleSeedItemsV1,
} from "./knowledge-smart-intercom-seed-v1.js";
import {
  HOME_INTERCOM_MODULE_SEED_IDS,
  getHomeIntercomModuleSeedItemsV1,
} from "./knowledge-home-intercom-seed-v1.js";
import {
  TEXT_TO_3D_MODULE_SEED_IDS,
  getTextTo3dModuleSeedItemsV1,
} from "./knowledge-text-to-3d-seed-v1.js";
import {
  MULTI_ANGLE_SKETCH_MODULE_SEED_IDS,
  getMultiAngleSketchModuleSeedItemsV1,
} from "./knowledge-multi-angle-sketch-seed-v1.js";
import {
  RP2350_COVER_MODULE_SEED_IDS,
  getRp2350CoverModuleSeedItemsV1,
} from "./knowledge-rp2350-cover-seed-v1.js";
import {
  FIELD_DX_3D_MODULE_SEED_IDS,
  getFieldDx3dModuleSeedItemsV1,
} from "./knowledge-field-dx-3d-seed-v1.js";
import {
  TOP_DOWN_ORIENT_MODULE_SEED_IDS,
  getTopDownOrientModuleSeedItemsV1,
} from "./knowledge-top-down-orient-seed-v1.js";
import {
  PART_OFFSET_ORIENT_MODULE_SEED_IDS,
  getPartOffsetOrientModuleSeedItemsV1,
} from "./knowledge-part-offset-orient-seed-v1.js";
import {
  PWA_WEB_PUSH_MODULE_SEED_IDS,
  getPwaWebPushModuleSeedItemsV1,
} from "./knowledge-pwa-push-seed-v1.js";
import {
  DOORPHONE_TD_B30C_MODULE_SEED_IDS,
  getDoorphoneTdB30cModuleSeedItemsV1,
} from "./knowledge-doorphone-td-b30c-seed-v1.js";
import {
  ATTENDANCE_NFC_MODULE_SEED_IDS,
  getAttendanceNfcModuleSeedItemsV1,
} from "./knowledge-attendance-nfc-seed-v1.js";
import {
  RS485_MODBUS_STANDARD_MODULE_SEED_IDS,
  getRs485ModbusStandardModuleSeedItemsV1,
} from "./knowledge-rs485-modbus-standard-seed-v1.js";
import {
  CUSTOMER_DEVICES_MODULE_SEED_IDS,
  getCustomerDevicesModuleSeedItemsV1,
} from "./knowledge-customer-devices-seed-v1.js";
import {
  HEARTBEAT_CLONE_MODULE_SEED_IDS,
  getHeartbeatCloneModuleSeedItemsV1,
} from "./knowledge-heartbeat-clone-seed-v1.js";
import {
  STATUS_REFRESH_MODULE_SEED_IDS,
  getStatusRefreshModuleSeedItemsV1,
} from "./knowledge-status-refresh-seed-v1.js";
import {
  SHELLY_FAILSAFE_MODULE_SEED_IDS,
  getShellyFailsafeModuleSeedItemsV1,
} from "./knowledge-shelly-failsafe-seed-v1.js";
import {
  GUARD_VIEWER_EMBED_MODULE_SEED_IDS,
  getGuardViewerEmbedModuleSeedItemsV1,
} from "./knowledge-guard-viewer-embed-seed-v1.js";
import {
  PWA_TENANT_SKELETON_MODULE_SEED_IDS,
  getPwaTenantSkeletonModuleSeedItemsV1,
} from "./knowledge-pwa-tenant-skeleton-seed-v1.js";
import {
  HB_RETRY_SHELLY_LOCK_MODULE_SEED_IDS,
  getHbRetryShellyLockModuleSeedItemsV1,
} from "./knowledge-hb-retry-shelly-lock-seed-v1.js";
import {
  RP2350_OTA_STANDARD_MODULE_SEED_IDS,
  getRp2350OtaStandardModuleSeedItemsV1,
} from "./knowledge-rp2350-ota-standard-seed-v1.js";
import {
  RP2350_RGB_KITTING_MODULE_SEED_IDS,
  getRp2350RgbKittingModuleSeedItemsV1,
} from "./knowledge-rp2350-rgb-kitting-seed-v1.js";
import {
  HW_KITTING_SURGE_MODULE_SEED_IDS,
  getHwKittingSurgeModuleSeedItemsV1,
} from "./knowledge-hw-kitting-surge-seed-v1.js";
import {
  LEAKAGE_CURRENT_STANDARD_MODULE_SEED_IDS,
  getLeakageCurrentStandardModuleSeedItemsV1,
} from "./knowledge-leakage-current-standard-seed-v1.js";
import {
  UIUX_DESIGN_STANDARD_MODULE_SEED_IDS,
  getUiuxDesignStandardModuleSeedItemsV1,
} from "./knowledge-uiux-design-standard-seed-v1.js";
import {
  MATRIX_LIDAR_HEATMAP_MODULE_SEED_IDS,
  getMatrixLidarHeatmapModuleSeedItemsV1,
} from "./knowledge-matrix-lidar-heatmap-seed-v1.js";
import {
  MMWAVE_GPIO44_MODULE_SEED_IDS,
  getMmwaveGpio44ModuleSeedItemsV1,
} from "./knowledge-mmwave-gpio44-seed-v1.js";
import {
  WDT_HANG_GUARD_MODULE_SEED_IDS,
  getWdtHangGuardModuleSeedItemsV1,
} from "./knowledge-wdt-hang-guard-seed-v1.js";
import {
  INFRA_CARE_MODULE_SEED_IDS,
  getInfraCareModuleSeedItemsV1,
} from "./knowledge-infra-care-seed-v1.js";
import {
  DEPLOY_OTA_MODULE_SEED_IDS,
  getDeployOtaModuleSeedItemsV1,
} from "./knowledge-deploy-ota-seed-v1.js";
import {
  OPS_SAFETY_MODULE_SEED_IDS,
  getOpsSafetyModuleSeedItemsV1,
} from "./knowledge-ops-safety-seed-v1.js";
import {
  DO_GUARD_MODULE_SEED_IDS,
  getDoGuardModuleSeedItemsV1,
} from "./knowledge-do-guard-seed-v1.js";
import {
  STAFF_NOTIFY_MODULE_SEED_IDS,
  getStaffNotifyModuleSeedItemsV1,
} from "./knowledge-staff-notify-seed-v1.js";
import {
  RP2350_BASELINE_MODULE_SEED_IDS,
  getRp2350BaselineModuleSeedItemsV1,
} from "./knowledge-rp2350-baseline-seed-v1.js";
import {
  ASTRO_RECOVERY_MODULE_SEED_IDS,
  getAstroRecoveryModuleSeedItemsV1,
} from "./knowledge-astro-recovery-seed-v1.js";
import {
  SITE_SIGNAL_MODULE_SEED_IDS,
  getSiteSignalModuleSeedItemsV1,
} from "./knowledge-site-signal-seed-v1.js";
import {
  SITE_LIFECYCLE_MODULE_SEED_IDS,
  getSiteLifecycleModuleSeedItemsV1,
} from "./knowledge-site-lifecycle-seed-v1.js";
import {
  LAN_FLAP_MODULE_SEED_IDS,
  getLanFlapModuleSeedItemsV1,
} from "./knowledge-lan-flap-seed-v1.js";
import {
  CHATTER_PROTECT_MODULE_SEED_IDS,
  getChatterProtectModuleSeedItemsV1,
} from "./knowledge-chatter-protect-seed-v1.js";
import {
  CUSTOMER_HANDOVER_MODULE_SEED_IDS,
  getCustomerHandoverModuleSeedItemsV1,
} from "./knowledge-customer-handover-seed-v1.js";
import {
  DI_NC_STANDARD_MODULE_SEED_IDS,
  getDiNcStandardModuleSeedItemsV1,
} from "./knowledge-di-nc-standard-seed-v1.js";
import { bindUnifiedGenresToKnowledgeItemV1 } from "./knowledge-genre-map-v1.js";

export interface KnowledgeModuleItemV1 {
  id: string;
  title: string;
  summary: string;
  genre: string;
  tags: string[];
  /** 添付 URL（互換のため pdf_url）。
   * PDF / 画像 / 動画いずれか */
  pdf_url: string | null;
  /** 複数添付の正規化済み配列 */
  medias?: KnowledgeModuleMediaV1[];
  /** URL 配列を使う旧・外部データとの互換フィールド */
  files?: Array<string | KnowledgeModuleMediaV1>;
  /** 単一添付を使う旧データとの互換フィールド */
  file?: string | KnowledgeModuleMediaV1 | null;
  media?: string | KnowledgeModuleMediaV1 | null;
  createdAt: string;
  /** 本文詳細（任意・既存カードは未設定） */
  body?: string;
  /** 8統一ジャンル（既存 genre は維持） */
  unifiedGenre?: string;
  [key: string]: unknown;
}

export interface KnowledgeModuleMediaV1 {
  url: string;
  fileName?: string;
  kind?: MediaKind | "unknown";
}

export interface KnowledgeModuleItemInputV1 {
  title: string;
  summary: string;
  genre: string;
  tags?: string[];
  /** 本文詳細（任意） */
  body?: string;
  pdf_url?: string | null;
  medias?: unknown[];
  files?: unknown[];
  file?: unknown;
  media?: unknown;
}

const MODULE_ITEMS_FILE = "module-items.json";
/** PDF・画像の上限 */
const MEDIA_MAX_BYTES_DEFAULT = 15 * 1024 * 1024;
/** 動画は現場撮影向けに大きめ */
const MEDIA_MAX_BYTES_VIDEO = 80 * 1024 * 1024;

const ALLOWED_EXTS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".heic",
  ".heif",
  ".webp",
  ".mp4",
  ".mov",
]);

type MediaKind = "pdf" | "image" | "video";

function mediaKindFromExt(ext: string): MediaKind | null {
  if (ext === ".pdf") return "pdf";
  if (
    ext === ".jpg" ||
    ext === ".jpeg" ||
    ext === ".png" ||
    ext === ".heic" ||
    ext === ".heif" ||
    ext === ".webp"
  ) {
    return "image";
  }
  if (ext === ".mp4" || ext === ".mov") return "video";
  return null;
}

/**
 * マジックバイトで実体を確認。
 * HEIC/動画は ftyp ベースで緩和判定。
 */
function looksLikeAllowedMedia(
  buffer: Buffer,
  kind: MediaKind,
  ext: string
): boolean {
  if (buffer.length < 12) return false;
  if (kind === "pdf") {
    return buffer.subarray(0, 5).toString("ascii").startsWith("%PDF-");
  }
  if (kind === "image") {
    if (ext === ".jpg" || ext === ".jpeg") {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (ext === ".png") {
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    }
    if (ext === ".webp") {
      const riff = buffer.subarray(0, 4).toString("ascii");
      const webp = buffer.subarray(8, 12).toString("ascii");
      return riff === "RIFF" && webp === "WEBP";
    }
    if (ext === ".heic" || ext === ".heif") {
      const brand = buffer.subarray(4, 8).toString("ascii");
      const type = buffer.subarray(8, 12).toString("ascii").toLowerCase();
      return (
        brand === "ftyp" &&
        (type.includes("hei") || type.includes("mif") || type.includes("hevc"))
      );
    }
  }
  if (kind === "video") {
    // MP4 / MOV は ISO BMFF（ftyp）が多い
    const brand = buffer.subarray(4, 8).toString("ascii");
    if (brand === "ftyp") return true;
    // 一部 MOV は moov から始まる
    const head = buffer.subarray(4, 8).toString("ascii");
    return head === "moov" || head === "mdat" || head === "free";
  }
  return false;
}

function getModuleDataPath(): string {
  const customDir = String(process.env.KNOWLEDGE_MODULE_DATA_DIR ?? "").trim();
  return customDir
    ? path.join(path.resolve(customDir), MODULE_ITEMS_FILE)
    : path.join(process.cwd(), "data", "knowledge", MODULE_ITEMS_FILE);
}

export function getKnowledgeModulePdfUploadDir(): string {
  const customDir = String(process.env.KNOWLEDGE_MODULE_UPLOAD_DIR ?? "").trim();
  return customDir
    ? path.resolve(customDir)
    : path.join(process.cwd(), "uploads", "knowledge", "module");
}

function getKnowledgeModuleUploadUrlPrefix(): string {
  const customPrefix = String(
    process.env.KNOWLEDGE_MODULE_UPLOAD_URL_PREFIX ?? ""
  ).trim();
  return (customPrefix || "/uploads/knowledge/module").replace(/\/+$/, "");
}

function tagsContainAll(
  existing: string[],
  required: string[]
): boolean {
  return required.every((tag) => existing.includes(tag));
}

function mergeKeepExtraTags(
  existing: string[],
  seedTags: string[]
): string[] {
  const next = [...existing];
  for (const tag of seedTags) {
    if (!next.includes(tag)) next.push(tag);
  }
  return next;
}

function ensureDirs(): void {
  fs.mkdirSync(path.dirname(getModuleDataPath()), { recursive: true });
  fs.mkdirSync(getKnowledgeModulePdfUploadDir(), { recursive: true });
}

/**
 * 仕上げノウハウ 4 件を upsert。
 * 既存ユーザー登録は保持し、シード ID のみ更新する。
 */
function mergeFabFinishSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(FAB_FINISH_MODULE_SEED_IDS);
  const seeds = getFabFinishModuleSeedItemsV1();
  const byId = new Map(items.map((item) => [item.id, item]));
  let changed = false;

  for (const seed of seeds) {
    const existing = byId.get(seed.id);
    if (!existing) {
      byId.set(seed.id, { ...seed });
      changed = true;
      continue;
    }
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      byId.set(seed.id, {
        ...seed,
        createdAt: existing.createdAt,
        pdf_url: existing.pdf_url ?? null,
        medias: existing.medias,
        files: existing.files,
        file: existing.file,
        media: existing.media,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
        unifiedGenre: existing.unifiedGenre,
      });
      changed = true;
    }
  }

  const nonSeed = items.filter((item) => !seedIds.has(item.id));
  const seedItems = seeds.map((seed) => byId.get(seed.id)!);
  return { items: [...seedItems, ...nonSeed], changed };
}

/**
 * Eco-Water pH 保守 2 件を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeEcoWaterPhSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(ECO_WATER_PH_MODULE_SEED_IDS);
  const seeds = getEcoWaterPhModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * Eco-Water 現場ナレッジ 3 件を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeEcoWaterFieldSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(ECO_WATER_FIELD_MODULE_SEED_IDS);
  const seeds = getEcoWaterFieldModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * ホームセキュリティ施工ナレッジ 4 件を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeSecurityFloorSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(SECURITY_FLOOR_MODULE_SEED_IDS);
  const seeds = getSecurityFloorModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * TiSLY 運用知見ナレッジ 5 件を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeOpsInsightSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(OPS_INSIGHT_MODULE_SEED_IDS);
  const seeds = getOpsInsightModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 防犯・映像・施工ナレッジ 5 件を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeSecurityStreamSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(SECURITY_STREAM_MODULE_SEED_IDS);
  const seeds = getSecurityStreamModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 現場DX・音声AIナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeVoiceCallSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(VOICE_CALL_MODULE_SEED_IDS);
  const seeds = getVoiceCallModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX・方眼紙→STL ナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeFactoryStlSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(FACTORY_STL_MODULE_SEED_IDS);
  const seeds = getFactoryStlModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX・Revopoint スキャンを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeRevopointScanSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(REVOPOINT_SCAN_MODULE_SEED_IDS);
  const seeds = getRevopointScanModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX・3Dハイブリッド保存を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeHybrid3dStoreSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(HYBRID_3D_STORE_MODULE_SEED_IDS);
  const seeds = getHybrid3dStoreModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX・パラメトリック寸法 2 件を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeParametric3dSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(PARAMETRIC_3D_MODULE_SEED_IDS);
  const seeds = getParametric3dModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX/保守DX Part1（3件）を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeFactoryDxPart1Seed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(FACTORY_DX_PART1_MODULE_SEED_IDS);
  const seeds = getFactoryDxPart1ModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX Part2（4件）を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeFactoryDxPart2Seed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(FACTORY_DX_PART2_MODULE_SEED_IDS);
  const seeds = getFactoryDxPart2ModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * RP2350-POE 専用カバー＆スキャン結合を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeRp2350CoverSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(RP2350_COVER_MODULE_SEED_IDS);
  const seeds = getRp2350CoverModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 電工DX統合3Dジェネレーターを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeFieldDx3dSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(FIELD_DX_3D_MODULE_SEED_IDS);
  const seeds = getFieldDx3dModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 防犯DX・赤外線ビーム単管マウントを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeIrBeamMountSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(IR_BEAM_MOUNT_MODULE_SEED_IDS);
  const seeds = getIrBeamMountModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製品化DX・RJ45ビームハウジングを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeRj45BeamHousingSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(RJ45_BEAM_HOUSING_MODULE_SEED_IDS);
  const seeds = getRj45BeamHousingModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 施工DX・スマートインターホンを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeSmartIntercomSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(SMART_INTERCOM_MODULE_SEED_IDS);
  const seeds = getSmartIntercomModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * スマートホーム施工・HOME インターホン統合を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeHomeIntercomSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(HOME_INTERCOM_MODULE_SEED_IDS);
  const seeds = getHomeIntercomModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX・Text-to-3D を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeTextTo3dSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(TEXT_TO_3D_MODULE_SEED_IDS);
  const seeds = getTextTo3dModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 製造DX・マルチアングル方眼紙を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeMultiAngleSketchSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(MULTI_ANGLE_SKETCH_MODULE_SEED_IDS);
  const seeds = getMultiAngleSketchModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 天面接地オートオリエンテーションを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeTopDownOrientSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(TOP_DOWN_ORIENT_MODULE_SEED_IDS);
  const seeds = getTopDownOrientModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * パーツオフセット＋天面接地ナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergePartOffsetOrientSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(PART_OFFSET_ORIENT_MODULE_SEED_IDS);
  const seeds = getPartOffsetOrientModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * PWA Web Push 通知登録バー復旧ナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergePwaWebPushSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(PWA_WEB_PUSH_MODULE_SEED_IDS);
  const seeds = getPwaWebPushModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * TD-B30C ドアホン PWA 統合ナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeDoorphoneTdB30cSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(DOORPHONE_TD_B30C_MODULE_SEED_IDS);
  const seeds = getDoorphoneTdB30cModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * RP2350 NFC 勤怠打刻ナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeAttendanceNfcSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(ATTENDANCE_NFC_MODULE_SEED_IDS);
  const seeds = getAttendanceNfcModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * RS485 Modbus 既製品ハック標準を末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeRs485ModbusStandardSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(RS485_MODBUS_STANDARD_MODULE_SEED_IDS);
  const seeds = getRs485ModbusStandardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 顧客機器マスター台帳ナレッジを末尾追記。
 * 既存行は削除せず、未登録 ID のみ append する。
 */
function mergeCustomerDevicesSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(CUSTOMER_DEVICES_MODULE_SEED_IDS);
  const seeds = getCustomerDevicesModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * ハートビート・クローン仕様ナレッジを末尾追記。
 */
function mergeHeartbeatCloneSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(HEARTBEAT_CLONE_MODULE_SEED_IDS);
  const seeds = getHeartbeatCloneModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 手動ステータス更新・0秒HB復帰ナレッジを末尾追記。
 */
function mergeStatusRefreshSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(STATUS_REFRESH_MODULE_SEED_IDS);
  const seeds = getStatusRefreshModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * Shelly Gen3 フェイルセーフナレッジを末尾追記。
 */
function mergeShellyFailsafeSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(SHELLY_FAILSAFE_MODULE_SEED_IDS);
  const seeds = getShellyFailsafeModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * Guard Viewer / EZCloud 埋め込みナレッジを末尾追記。
 */
function mergeGuardViewerEmbedSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(GUARD_VIEWER_EMBED_MODULE_SEED_IDS);
  const seeds = getGuardViewerEmbedModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * PWA テナント初期描画スケルトン
 * ＆ HB 強制同期ナレッジを末尾追記。
 */
function mergePwaTenantSkeletonSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(PWA_TENANT_SKELETON_MODULE_SEED_IDS);
  const seeds = getPwaTenantSkeletonModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 実機 HB 例外自己復旧
 * ＆ Shelly 30 分ロック仕様を末尾追記。
 */
function mergeHbRetryShellyLockSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(HB_RETRY_SHELLY_LOCK_MODULE_SEED_IDS);
  const seeds = getHbRetryShellyLockModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 全現場 RP2350 OTA 標準規格を末尾追記。
 */
function mergeRp2350OtaStandardSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(RP2350_OTA_STANDARD_MODULE_SEED_IDS);
  const seeds = getRp2350OtaStandardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * RP2350 出荷判定 RGB 自己診断を末尾追記。
 */
function mergeRp2350RgbKittingSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(RP2350_RGB_KITTING_MODULE_SEED_IDS);
  const seeds = getRp2350RgbKittingModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * ハードウェアキッティング＆サージ保護を末尾追記。
 */
function mergeHwKittingSurgeSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(HW_KITTING_SURGE_MODULE_SEED_IDS);
  const seeds = getHwKittingSurgeModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 電技解釈 漏えい電流 1.0mA 基準を末尾追記。
 */
function mergeLeakageCurrentStandardSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(LEAKAGE_CURRENT_STANDARD_MODULE_SEED_IDS);
  const seeds = getLeakageCurrentStandardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * UI/UX デザイン標準を末尾追記。
 */
function mergeUiuxDesignStandardSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(UIUX_DESIGN_STANDARD_MODULE_SEED_IDS);
  const seeds = getUiuxDesignStandardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * Matrix LiDAR ヒートマップの調整手順を末尾追記。
 */
function mergeMatrixLidarHeatmapSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(MATRIX_LIDAR_HEATMAP_MODULE_SEED_IDS);
  const seeds = getMatrixLidarHeatmapModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * GPIO44 ミリ波レーダーの配線を末尾追記。
 */
function mergeMmwaveGpio44Seed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(MMWAVE_GPIO44_MODULE_SEED_IDS);
  const seeds = getMmwaveGpio44ModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * デプロイ連動の全現場 OTA を末尾追記。
 */
function mergeDeployOtaSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(DEPLOY_OTA_MODULE_SEED_IDS);
  const seeds = getDeployOtaModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * WDT ハング根絶を末尾追記。既存項目は消さない。
 */
function mergeWdtHangSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(WDT_HANG_GUARD_MODULE_SEED_IDS);
  const seeds = getWdtHangGuardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * LAN瞬断と短時間再起動を末尾へ足す。
 * 既存カードは消さない。
 */
/**
 * 顧客パスワード再発行と引き渡しシートを
 * 末尾へ足す。既存カードは消さない。
 */
function mergeCustomerHandoverSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(CUSTOMER_HANDOVER_MODULE_SEED_IDS);
  const seeds = getCustomerHandoverModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * DI基本B接点の施工メモを末尾へ足す。
 * 既存カードの本文は、この関数では消さない。
 */
function mergeDiNcStandardSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(DI_NC_STANDARD_MODULE_SEED_IDS);
  const seeds = getDiNcStandardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

function mergeLanFlapSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(LAN_FLAP_MODULE_SEED_IDS);
  const seeds = getLanFlapModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

function mergeChatterProtectSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(CHATTER_PROTECT_MODULE_SEED_IDS);
  const seeds = getChatterProtectModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

function mergeInfraCareSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(INFRA_CARE_MODULE_SEED_IDS);
  const seeds = getInfraCareModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 保守セーフティ3点を末尾追記。既存項目は消さない。
 */
function mergeOpsSafetySeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(OPS_SAFETY_MODULE_SEED_IDS);
  const seeds = getOpsSafetyModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 実機フェイルセーフを末尾追記。既存項目は消さない。
 */
function mergeDoGuardSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(DO_GUARD_MODULE_SEED_IDS);
  const seeds = getDoGuardModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

function mergeStaffNotifySeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(STAFF_NOTIFY_MODULE_SEED_IDS);
  const seeds = getStaffNotifyModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 全物件共通の RP2350 基準を末尾追記。
 * 既存項目は消さない。
 */
function mergeRp2350BaselineSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(RP2350_BASELINE_MODULE_SEED_IDS);
  const seeds = getRp2350BaselineModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 天文タイマーと通信復旧を末尾追記。
 * 既存項目は消さない。
 */
function mergeAstroRecoverySeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(ASTRO_RECOVERY_MODULE_SEED_IDS);
  const seeds = getAstroRecoveryModuleSeedItemsV1();
  const next = [...items];
  let changed = false;

  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }

  return { items: next, changed };
}

/**
 * 信号機一覧を末尾へ足す。
 * 既存の項目は消さない。
 */
function mergeSiteSignalSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(SITE_SIGNAL_MODULE_SEED_IDS);
  const seeds = getSiteSignalModuleSeedItemsV1();
  const next = [...items];
  let changed = false;
  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }
  return { items: next, changed };
}

/**
 * 物件と子機の運用を末尾へ足す。
 * 既存の項目は消さない。
 */
function mergeSiteLifecycleSeed(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  const seedIds = new Set<string>(SITE_LIFECYCLE_MODULE_SEED_IDS);
  const seeds = getSiteLifecycleModuleSeedItemsV1();
  const next = [...items];
  let changed = false;
  for (const seed of seeds) {
    if (!seedIds.has(seed.id)) continue;
    const index = next.findIndex((item) => item.id === seed.id);
    if (index < 0) {
      next.push({ ...seed });
      changed = true;
      continue;
    }
    const existing = next[index];
    const same =
      existing.title === seed.title &&
      existing.summary === seed.summary &&
      existing.body === seed.body &&
      existing.genre === seed.genre &&
      tagsContainAll(existing.tags, seed.tags);
    if (!same) {
      next[index] = {
        ...existing,
        title: seed.title,
        summary: seed.summary,
        body: seed.body,
        genre: seed.genre,
        tags: mergeKeepExtraTags(existing.tags, seed.tags),
      };
      changed = true;
    }
  }
  return { items: next, changed };
}

function mergeUnifiedGenreBindings(
  items: KnowledgeModuleItemV1[]
): { items: KnowledgeModuleItemV1[]; changed: boolean } {
  let changed = false;
  const next = items.map((item) => {
    const bound = bindUnifiedGenresToKnowledgeItemV1(item);
    if (bound.changed) changed = true;
    return bound.item;
  });
  return { items: next, changed };
}

function readAll(): KnowledgeModuleItemV1[] {
  ensureDirs();
  const filePath = getModuleDataPath();
  let items: KnowledgeModuleItemV1[] = [];
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
      if (Array.isArray(parsed)) {
        items = parsed.map(normalizeItem);
      } else {
        throw new Error("Knowledge module data must be an array");
      }
    } catch (error) {
      throw new Error(
        `Knowledge module data could not be read; existing data was not overwritten: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  const mergedFab = mergeFabFinishSeed(items);
  const mergedPh = mergeEcoWaterPhSeed(mergedFab.items);
  const mergedField = mergeEcoWaterFieldSeed(mergedPh.items);
  const mergedSec = mergeSecurityFloorSeed(mergedField.items);
  const mergedOps = mergeOpsInsightSeed(mergedSec.items);
  const mergedStream = mergeSecurityStreamSeed(mergedOps.items);
  const mergedVoice = mergeVoiceCallSeed(mergedStream.items);
  const mergedFactory = mergeFactoryStlSeed(mergedVoice.items);
  const mergedRevopoint = mergeRevopointScanSeed(mergedFactory.items);
  const mergedHybrid = mergeHybrid3dStoreSeed(mergedRevopoint.items);
  const mergedParametric = mergeParametric3dSeed(mergedHybrid.items);
  const mergedPart1 = mergeFactoryDxPart1Seed(mergedParametric.items);
  const mergedPart2 = mergeFactoryDxPart2Seed(mergedPart1.items);
  const mergedIrBeam = mergeIrBeamMountSeed(mergedPart2.items);
  const mergedRj45Housing = mergeRj45BeamHousingSeed(mergedIrBeam.items);
  const mergedIntercom = mergeSmartIntercomSeed(mergedRj45Housing.items);
  const mergedHomeIntercom = mergeHomeIntercomSeed(mergedIntercom.items);
  const mergedTextTo3d = mergeTextTo3dSeed(mergedHomeIntercom.items);
  const mergedMultiAngle = mergeMultiAngleSketchSeed(mergedTextTo3d.items);
  const mergedRp2350Cover = mergeRp2350CoverSeed(mergedMultiAngle.items);
  const mergedFieldDx3d = mergeFieldDx3dSeed(mergedRp2350Cover.items);
  const mergedTopDown = mergeTopDownOrientSeed(mergedFieldDx3d.items);
  const mergedPartOffset = mergePartOffsetOrientSeed(mergedTopDown.items);
  const mergedPwaPush = mergePwaWebPushSeed(mergedPartOffset.items);
  const mergedDoorphone = mergeDoorphoneTdB30cSeed(mergedPwaPush.items);
  const mergedAttendance = mergeAttendanceNfcSeed(mergedDoorphone.items);
  const mergedRs485 = mergeRs485ModbusStandardSeed(mergedAttendance.items);
  const mergedCustomerDevices = mergeCustomerDevicesSeed(mergedRs485.items);
  const mergedHeartbeatClone = mergeHeartbeatCloneSeed(
    mergedCustomerDevices.items
  );
  const mergedStatusRefresh = mergeStatusRefreshSeed(
    mergedHeartbeatClone.items
  );
  const mergedShellyFailsafe = mergeShellyFailsafeSeed(
    mergedStatusRefresh.items
  );
  const mergedGuardViewer = mergeGuardViewerEmbedSeed(
    mergedShellyFailsafe.items
  );
  const mergedPwaSkeleton = mergePwaTenantSkeletonSeed(
    mergedGuardViewer.items
  );
  const mergedHbRetryLock = mergeHbRetryShellyLockSeed(
    mergedPwaSkeleton.items
  );
  const mergedOtaStandard = mergeRp2350OtaStandardSeed(
    mergedHbRetryLock.items
  );
  const mergedRgbKitting = mergeRp2350RgbKittingSeed(
    mergedOtaStandard.items
  );
  const mergedHwKittingSurge = mergeHwKittingSurgeSeed(
    mergedRgbKitting.items
  );
  const mergedLeakageCurrent = mergeLeakageCurrentStandardSeed(
    mergedHwKittingSurge.items
  );
  const mergedUiuxDesign = mergeUiuxDesignStandardSeed(
    mergedLeakageCurrent.items
  );
  const mergedLidarHeatmap = mergeMatrixLidarHeatmapSeed(
    mergedUiuxDesign.items
  );
  const mergedDeployOta = mergeDeployOtaSeed(mergedLidarHeatmap.items);
  const mergedOpsSafety = mergeOpsSafetySeed(mergedDeployOta.items);
  const mergedDoGuard = mergeDoGuardSeed(mergedOpsSafety.items);
  const mergedStaffNotify = mergeStaffNotifySeed(mergedDoGuard.items);
  const mergedBaseline = mergeRp2350BaselineSeed(mergedStaffNotify.items);
  const mergedAstro = mergeAstroRecoverySeed(mergedBaseline.items);
  const mergedSignal = mergeSiteSignalSeed(mergedAstro.items);
  const mergedLifecycle = mergeSiteLifecycleSeed(mergedSignal.items);
  const mergedMmwave = mergeMmwaveGpio44Seed(mergedLifecycle.items);
  const mergedWdt = mergeWdtHangSeed(mergedMmwave.items);
  const mergedInfraCare = mergeInfraCareSeed(mergedWdt.items);
  const mergedLanFlap = mergeLanFlapSeed(mergedInfraCare.items);
  const mergedChatter = mergeChatterProtectSeed(mergedLanFlap.items);
  const mergedHandover = mergeCustomerHandoverSeed(mergedChatter.items);
  const mergedDiNc = mergeDiNcStandardSeed(mergedHandover.items);
  const mergedGenre = mergeUnifiedGenreBindings(mergedDiNc.items);
  if (
    mergedFab.changed ||
    mergedPh.changed ||
    mergedField.changed ||
    mergedSec.changed ||
    mergedOps.changed ||
    mergedStream.changed ||
    mergedVoice.changed ||
    mergedFactory.changed ||
    mergedRevopoint.changed ||
    mergedHybrid.changed ||
    mergedParametric.changed ||
    mergedPart1.changed ||
    mergedPart2.changed ||
    mergedIrBeam.changed ||
    mergedRj45Housing.changed ||
    mergedIntercom.changed ||
    mergedHomeIntercom.changed ||
    mergedTextTo3d.changed ||
    mergedMultiAngle.changed ||
    mergedRp2350Cover.changed ||
    mergedFieldDx3d.changed ||
    mergedTopDown.changed ||
    mergedPartOffset.changed ||
    mergedPwaPush.changed ||
    mergedDoorphone.changed ||
    mergedAttendance.changed ||
    mergedRs485.changed ||
    mergedCustomerDevices.changed ||
    mergedHeartbeatClone.changed ||
    mergedStatusRefresh.changed ||
    mergedShellyFailsafe.changed ||
    mergedGuardViewer.changed ||
    mergedPwaSkeleton.changed ||
    mergedHbRetryLock.changed ||
    mergedOtaStandard.changed ||
    mergedRgbKitting.changed ||
    mergedHwKittingSurge.changed ||
    mergedLeakageCurrent.changed ||
    mergedUiuxDesign.changed ||
    mergedLidarHeatmap.changed ||
    mergedDeployOta.changed ||
    mergedOpsSafety.changed ||
    mergedDoGuard.changed ||
    mergedStaffNotify.changed ||
    mergedBaseline.changed ||
    mergedAstro.changed ||
    mergedSignal.changed ||
    mergedLifecycle.changed ||
    mergedMmwave.changed ||
    mergedWdt.changed ||
    mergedInfraCare.changed ||
    mergedLanFlap.changed ||
    mergedChatter.changed ||
    mergedHandover.changed ||
    mergedDiNc.changed ||
    mergedGenre.changed
  ) {
    writeAll(mergedGenre.items);
  }
  return mergedGenre.items;
}

function writeAll(items: KnowledgeModuleItemV1[]): void {
  ensureDirs();
  const filePath = getModuleDataPath();
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(items, null, 2), "utf8");
  fs.renameSync(tempPath, filePath);
}

export function parseKnowledgeModuleTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    if (typeof raw === "string") {
      return parseKnowledgeModuleTagsFromText(raw);
    }
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const tag = String(t ?? "").trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

export function parseKnowledgeModuleTagsFromText(text: string): string[] {
  return parseKnowledgeModuleTags(
    String(text ?? "")
      .split(/[,、\s#]+/)
      .map((t) => t.trim())
      .filter(Boolean)
  );
}

function normalizeMediaEntry(raw: unknown): KnowledgeModuleMediaV1 | null {
  if (typeof raw === "string") {
    const url = raw.trim();
    if (!url) return null;
    return {
      url,
      fileName: path.basename(url.split("?")[0].split("#")[0]),
      kind: mediaKindFromExt(path.extname(url.split("?")[0]).toLowerCase()) ?? "unknown",
    };
  }
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const url = String(
    source.url ?? source.pdf_url ?? source.path ?? source.src ?? ""
  ).trim();
  if (!url) return null;
  const fileName = String(source.fileName ?? source.name ?? "").trim();
  const detected =
    mediaKindFromExt(path.extname(fileName || url.split("?")[0]).toLowerCase()) ??
    "unknown";
  return {
    ...source,
    url,
    ...(fileName ? { fileName } : {}),
    kind:
      source.kind === "pdf" || source.kind === "image" || source.kind === "video"
        ? source.kind
        : detected,
  } as KnowledgeModuleMediaV1;
}

/** 配列を優先し、単一添付は不足分として末尾に統合する */
export function normalizeKnowledgeModuleMediasV1(raw: unknown): KnowledgeModuleMediaV1[] {
  const r =
    raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : {};
  const candidates: unknown[] = [];
  if (Array.isArray(r.medias)) candidates.push(...r.medias);
  if (Array.isArray(r.files)) candidates.push(...r.files);
  if (r.media != null) candidates.push(r.media);
  if (r.file != null) candidates.push(r.file);
  if (r.pdf_url != null) candidates.push(r.pdf_url);

  const byUrl = new Map<string, KnowledgeModuleMediaV1>();
  for (const candidate of candidates) {
    const media = normalizeMediaEntry(candidate);
    if (!media || byUrl.has(media.url)) continue;
    byUrl.set(media.url, media);
  }
  return [...byUrl.values()];
}

function normalizeItem(raw: unknown): KnowledgeModuleItemV1 {
  const r =
    raw && typeof raw === "object"
      ? (raw as Partial<KnowledgeModuleItemV1>)
      : {};
  const title = String(r.title ?? "").trim();
  const summary = String(r.summary ?? "").trim();
  const genre = String(r.genre ?? "プラント").trim() || "プラント";
  const medias = normalizeKnowledgeModuleMediasV1(r);
  const pdfUrl = medias[0]?.url ?? null;
  const body = String(r.body ?? "").trim();
  return {
    ...r,
    id: String(r.id ?? `kn-${uuid()}`),
    title,
    summary,
    genre,
    tags: parseKnowledgeModuleTags(r.tags),
    pdf_url: pdfUrl,
    medias,
    files: medias.map((entry) => entry.url),
    createdAt: String(r.createdAt ?? new Date().toISOString()),
    ...(body ? { body } : {}),
  };
}

export function listKnowledgeModuleItemsV1(): KnowledgeModuleItemV1[] {
  return readAll().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function createKnowledgeModuleItemV1(
  input: KnowledgeModuleItemInputV1
): KnowledgeModuleItemV1 {
  const title = String(input.title ?? "").trim();
  const summary = String(input.summary ?? "").trim();
  const genre = String(input.genre ?? "").trim();
  const medias = normalizeKnowledgeModuleMediasV1(input);
  const pdfUrl = medias[0]?.url ?? null;

  if (!title) throw new Error("title is required");
  if (!summary && !pdfUrl) {
    throw new Error("summary is required when no media is attached");
  }
  if (!genre) throw new Error("genre is required");

  const body = String(input.body ?? "").trim();
  const item: KnowledgeModuleItemV1 = {
    id: `kn-${Date.now()}-${uuid().slice(0, 8)}`,
    title,
    summary,
    genre,
    tags: parseKnowledgeModuleTags(input.tags),
    pdf_url: pdfUrl,
    medias,
    files: medias.map((entry) => entry.url),
    createdAt: new Date().toISOString(),
    ...(body ? { body } : {}),
  };

  const items = readAll();
  items.unshift(item);
  writeAll(items);
  return item;
}

export function updateKnowledgeModuleItemV1(
  id: string,
  input: KnowledgeModuleItemInputV1
): KnowledgeModuleItemV1 {
  const itemId = String(id ?? "").trim();
  const items = readAll();
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) throw new Error("Knowledge item not found");

  const current = items[index];
  const hasAttachmentUpdate =
    Object.prototype.hasOwnProperty.call(input, "medias") ||
    Object.prototype.hasOwnProperty.call(input, "files") ||
    Object.prototype.hasOwnProperty.call(input, "media") ||
    Object.prototype.hasOwnProperty.call(input, "file") ||
    Object.prototype.hasOwnProperty.call(input, "pdf_url");
  const attachmentUpdate = hasAttachmentUpdate
    ? {
        medias: input.medias ?? [],
        files: input.files ?? [],
        media: input.media ?? null,
        file: input.file ?? null,
        pdf_url: input.pdf_url ?? null,
      }
    : {};
  const next = normalizeItem({
    ...current,
    ...input,
    ...attachmentUpdate,
    id: current.id,
    createdAt: current.createdAt,
  });
  if (!next.title) throw new Error("title is required");
  if (!next.summary && next.medias?.length === 0) {
    throw new Error("summary is required when no media is attached");
  }
  if (!next.genre) throw new Error("genre is required");

  items[index] = next;
  writeAll(items);
  return next;
}

/**
 * PDF / 画像 / 動画を保存。
 * 戻り値の pdf_url は互換フィールド名。
 */
export function saveKnowledgeModulePdfV1(input: {
  fileName?: string;
  fileBase64: string;
}): { pdf_url: string; fileName: string } {
  const base64 = String(input.fileBase64 ?? "").trim();
  if (!base64) throw new Error("fileBase64 is required");

  const originalName =
    String(input.fileName ?? "attachment.pdf").trim() || "attachment.pdf";
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTS.has(ext)) {
    throw new Error(
      "Unsupported file type (allowed: pdf, jpg, jpeg, png, heic, webp, mp4, mov)"
    );
  }
  const kind = mediaKindFromExt(ext);
  if (!kind) {
    throw new Error("Unsupported file type");
  }

  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) throw new Error("Invalid file data");

  const maxBytes =
    kind === "video" ? MEDIA_MAX_BYTES_VIDEO : MEDIA_MAX_BYTES_DEFAULT;
  if (buffer.length > maxBytes) {
    throw new Error(
      `File exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit`
    );
  }

  if (!looksLikeAllowedMedia(buffer, kind, ext)) {
    throw new Error(`File content does not match ${ext} type`);
  }

  ensureDirs();
  const safeName = `${uuid()}${ext}`;
  const fullPath = path.join(getKnowledgeModulePdfUploadDir(), safeName);
  fs.writeFileSync(fullPath, buffer);

  return {
    pdf_url: `${getKnowledgeModuleUploadUrlPrefix()}/${safeName}`,
    fileName: safeName,
  };
}

export function collectKnowledgeModuleTagsV1(
  items: KnowledgeModuleItemV1[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    for (const tag of item.tags) {
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
    }
  }
  return out.sort((a, b) => a.localeCompare(b, "ja"));
}
