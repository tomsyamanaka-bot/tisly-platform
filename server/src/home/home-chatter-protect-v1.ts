/**
 * 自動サイレント退避の社内通知。
 * 顧客の Push 購読へは出さない。
 * 同じ退避は 1 回だけ。復帰のあとだけ次を出す。
 * 実機のデバウンスと端子はここでは変えない。
 */

import fs from "fs";
import path from "path";
import { opsSiteDisplayNameV1, canonicalOpsSiteKeyV1 } from "./home-ops-safety-v1.js";

export const CHATTER_STAFF_TITLE_V1 =
  "【TiSLY保守】メンテナンス推奨（自動保護発動）";
export const CHATTER_STAFF_LOG_V1 =
  "🔧 要メンテナンス（自動保護発動中）";
export const CHATTER_STAFF_BADGE_V1 =
  "🔧 要メンテナンス（連続チャタリング保護中・15分正常で自動復帰）";
export const CHATTER_CUSTOMER_BADGE_V1 =
  "🛡️ 自動保護モード中（TOMS保守センターへ点検連携済み）";

const SENSOR_NAMES_V1: Record<string, Record<number, string>> = {
  "HOME-JP-ITABASHI-LIVE": {
    1: "駐車場センサー",
    2: "ガレージセンサー",
  },
  "HOME-JP-TOYOSHIMA": {
    1: "赤外線ビーム（遠）",
    2: "赤外線ビーム（近）",
  },
  "HOME-JP-RYUGASAKI": {
    1: "バックヤード入口MS",
    2: "両替機MS",
    3: "バックヤード人感センサー",
  },
  "HOME-JP-KEEPRISING": {
    1: "ビームセンサー1（外周・遠距離）",
    2: "ビームセンサー2（敷地内・中間）",
    3: "ビームセンサー3（建物至近・事務所前）",
  },
};

interface SlotV1 {
  di: number;
  sensorName: string;
  reason: string;
  since: string;
  pushSent: boolean;
}

interface StoreV1 {
  slots: Record<string, SlotV1>;
}

export interface ChatterPushV1 {
  title: string;
  body: string;
  eventType: "ops_chatter_protect";
  audience: "toms";
  url: "/app/security";
  siteId: string;
  logMessage: string;
  sensorName: string;
  di: number;
}

export interface ChatterIngestResultV1 {
  ok: true;
  active: boolean;
  customerPush: false;
  staffPush: ChatterPushV1 | null;
  siteId: string;
  siteName: string;
  sensorName: string;
  di: number;
  phase: "enter" | "clear";
}

export interface ChatterViewV1 {
  active: boolean;
  staffBadge: string;
  customerBadge: string;
  logLabel: string;
  sensors: Array<{ di: number; sensorName: string; reason: string }>;
}

let memoryMode = false;
let memoryStore: StoreV1 | null = null;

function emptyStore(): StoreV1 {
  return { slots: {} };
}

function storePath(): string {
  return path.join(process.cwd(), "data", "home-chatter-protect-v1.json");
}

function loadStore(): StoreV1 {
  if (memoryMode && memoryStore) return memoryStore;
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath(), "utf8")) as Partial<StoreV1>;
    return { slots: parsed.slots ?? {} };
  } catch {
    return emptyStore();
  }
}

function saveStore(store: StoreV1): void {
  if (memoryMode) {
    memoryStore = store;
    return;
  }
  const file = storePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), "utf8");
  fs.renameSync(tmp, file);
}

export function useChatterProtectMemoryForTestV1(): void {
  memoryMode = true;
  memoryStore = emptyStore();
}

export function resetChatterProtectForTestV1(): void {
  memoryMode = true;
  memoryStore = emptyStore();
}

function slotKey(siteId: string, di: number): string {
  return `${canonicalOpsSiteKeyV1(siteId)}:DI${di}`;
}

export function chatterSensorNameV1(
  siteId: string,
  di: number,
  given?: string
): string {
  const text = String(given || "").trim();
  if (text) return text.slice(0, 80);
  const key = canonicalOpsSiteKeyV1(siteId);
  const named = SENSOR_NAMES_V1[key]?.[di];
  if (named) return named;
  return `DI${di}`;
}

export function chatterStaffBodyV1(siteName: string, sensorName: string): string {
  return (
    `${siteName} の ${sensorName} で連続チャタリングを検知しました。` +
    "現在サイレント退避中です。お客様への先回り連絡・点検をご検討ください。"
  );
}

function pushFor(
  siteId: string,
  siteName: string,
  sensorName: string,
  di: number
): ChatterPushV1 {
  return {
    title: CHATTER_STAFF_TITLE_V1,
    body: chatterStaffBodyV1(siteName, sensorName),
    eventType: "ops_chatter_protect",
    audience: "toms",
    url: "/app/security",
    siteId: canonicalOpsSiteKeyV1(siteId),
    logMessage: CHATTER_STAFF_LOG_V1,
    sensorName,
    di,
  };
}

export function chatterProtectViewV1(siteId: string): ChatterViewV1 {
  const store = loadStore();
  const prefix = `${canonicalOpsSiteKeyV1(siteId)}:`;
  const sensors: ChatterViewV1["sensors"] = [];
  for (const [key, slot] of Object.entries(store.slots)) {
    if (!key.startsWith(prefix)) continue;
    sensors.push({
      di: slot.di,
      sensorName: slot.sensorName,
      reason: slot.reason,
    });
  }
  sensors.sort((a, b) => a.di - b.di);
  return {
    active: sensors.length > 0,
    staffBadge: CHATTER_STAFF_BADGE_V1,
    customerBadge: CHATTER_CUSTOMER_BADGE_V1,
    logLabel: CHATTER_STAFF_LOG_V1,
    sensors,
  };
}

export function chatterProtectActiveForDiV1(siteId: string, di: number): boolean {
  const store = loadStore();
  return Boolean(store.slots[slotKey(siteId, di)]);
}

export function chatterProtectBlocksCustomerPushV1(
  siteId: string,
  di: number
): boolean {
  if (chatterProtectActiveForDiV1(siteId, di)) return true;
  const view = chatterProtectViewV1(siteId);
  return view.active && (di <= 0 || view.sensors.some((row) => row.di === di));
}

export function ingestChatterProtectV1(input: {
  siteId: string;
  di: number;
  sensorName?: string;
  phase: string;
  reason?: string;
  nowMs?: number;
}): ChatterIngestResultV1 {
  const siteId = String(input.siteId || "").trim();
  const di = Number(input.di);
  const phase = input.phase === "clear" ? "clear" : "enter";
  const siteName = opsSiteDisplayNameV1(siteId);
  const sensorName = chatterSensorNameV1(siteId, di, input.sensorName);
  const store = loadStore();
  const key = slotKey(siteId, di);
  if (!siteId || !Number.isFinite(di) || di < 1 || di > 16) {
    return {
      ok: true,
      active: false,
      customerPush: false,
      staffPush: null,
      siteId,
      siteName,
      sensorName,
      di: Number.isFinite(di) ? di : 0,
      phase,
    };
  }
  if (phase === "clear") {
    delete store.slots[key];
    saveStore(store);
    return {
      ok: true,
      active: chatterProtectViewV1(siteId).active,
      customerPush: false,
      staffPush: null,
      siteId: canonicalOpsSiteKeyV1(siteId),
      siteName,
      sensorName,
      di,
      phase,
    };
  }
  const existing = store.slots[key];
  if (existing?.pushSent) {
    existing.sensorName = sensorName;
    existing.reason = String(input.reason || existing.reason || "chatter");
    store.slots[key] = existing;
    saveStore(store);
    return {
      ok: true,
      active: true,
      customerPush: false,
      staffPush: null,
      siteId: canonicalOpsSiteKeyV1(siteId),
      siteName,
      sensorName,
      di,
      phase: "enter",
    };
  }
  const nowMs = input.nowMs ?? Date.now();
  store.slots[key] = {
    di,
    sensorName,
    reason: String(input.reason || "chatter"),
    since: new Date(nowMs).toISOString(),
    pushSent: true,
  };
  saveStore(store);
  return {
    ok: true,
    active: true,
    customerPush: false,
    staffPush: pushFor(siteId, siteName, sensorName, di),
    siteId: canonicalOpsSiteKeyV1(siteId),
    siteName,
    sensorName,
    di,
    phase: "enter",
  };
}
