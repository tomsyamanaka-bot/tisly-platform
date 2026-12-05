/**
 * 自動サイレント退避の保持と解除。
 * 顧客の Push 購読へは出さない。
 * 同じ退避は 1 回だけ。再検知では延ばさない。
 * 1回目は5分、30分以内の再発は15分、
 * その次は60分で戻す。30分静かなら段階は0。
 * 停止中の解除・再進入・再起動では、
 * 終了時刻も段階も通知時刻も動かさない。
 * 60分の段は送信から60分、再送しない。
 * 起動から15秒は電源ノイズを数えない。
 * 実機のデバウンスと端子はここでは変えない。
 */

import fs from "fs";
import path from "path";
import {
  parseResetReasonV1,
  parseUptimeSecV1,
} from "./home-device-health-v1.js";
import { opsSiteDisplayNameV1, canonicalOpsSiteKeyV1 } from "./home-ops-safety-v1.js";

export const CHATTER_STAFF_TITLE_V1 =
  "【TiSLY保守】メンテナンス推奨（自動保護発動）";
export const CHATTER_ESCALATION_TITLE_V1 =
  "【TiSLY保守】連続チャタリング（要点検）";
export const CHATTER_STAFF_LOG_V1 =
  "🔧 要メンテナンス（自動保護発動中）";

/** 段階1は5分、2は15分、3は60分。 */
export function chatterStaffBadgeV1(stage: number): string {
  const n = stage >= 3 ? 3 : stage === 2 ? 2 : 1;
  const minutes = n === 3 ? 60 : n === 2 ? 15 : 5;
  return (
    "🔧 要メンテナンス（連続チャタリング保護中・" +
    `段階${n}/3・${minutes}分で自動復帰）`
  );
}

export const CHATTER_STAFF_BADGE_V1 = chatterStaffBadgeV1(1);
export const CHATTER_CUSTOMER_BADGE_V1 =
  "🛡️ 自動保護モード中（TOMS保守センターへ点検連携済み）";
/** 1段目の停止。古い呼び出しはこれを5分として使う。 */
export const CHATTER_RECOVER_MS_V1 = 5 * 60 * 1000;
export const CHATTER_BOOT_MASK_MS_V1 = 15 * 1000;
export const CHATTER_STAGE_RESET_MS_V1 = 30 * 60 * 1000;
export const CHATTER_STAGE_HOLD_MS_V1: Record<number, number> = {
  1: 5 * 60 * 1000,
  2: 15 * 60 * 1000,
  3: 60 * 60 * 1000,
};
export const CHATTER_RELEASE_BLOCK_V1 =
  "お客様画面からは保護を解除できません";

/** 受信の揺れでは再起動にしない秒。 */
const UPTIME_JITTER_SEC_V1 = 5;
/** 起動直後の電源投入とみなす秒。 */
const FRESH_POWER_ON_SEC_V1 = 180;
const STAFF_RELEASE_ROLES_V1 = new Set([
  "admin",
  "super_admin",
  "manager",
  "installer",
  "maintenance",
  "surveyor",
]);

const CUSTOMER_RELEASE_ROLES_V1 = new Set([
  "owner",
  "viewer",
  "customer",
  "family",
]);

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
  lastFaultAt?: string;
  pushSent: boolean;
  stage?: number;
  holdMs?: number;
  escalateNotified?: boolean;
}

interface LevelV1 {
  active: boolean;
  at: string;
}

interface BootV1 {
  uptimeSec: number | null;
  resetReason: string | null;
  bootAtMs?: number;
  pendingReboot?: boolean;
}

interface StageBookV1 {
  stage: number;
  clearedAt: string;
}

/** 停止枠と送信時刻。スロットが消えても残す。 */
interface NoticeV1 {
  stage: number;
  startedAt: string;
  holdUntil: string;
  lastAlertSentAt?: string;
  alertStage?: number;
}

interface StoreV1 {
  slots: Record<string, SlotV1>;
  levels: Record<string, LevelV1>;
  boots: Record<string, BootV1>;
  stages: Record<string, StageBookV1>;
  notices: Record<string, NoticeV1>;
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

export interface ChatterRecoverResultV1 {
  cleared: number[];
  restarted: boolean;
}

let memoryMode = false;
let memoryStore: StoreV1 | null = null;
/** ファイルと同時に持つメモリ側。 */
let processMirror: StoreV1 | null = null;
let fileOverride: string | null = null;

function emptyStore(): StoreV1 {
  return { slots: {}, levels: {}, boots: {}, stages: {}, notices: {} };
}

function storePath(): string {
  if (fileOverride) return fileOverride;
  return path.join(process.cwd(), "data", "home-chatter-protect-v1.json");
}

function normalizeStore(parsed: Partial<StoreV1> | null): StoreV1 {
  return {
    slots: parsed?.slots ?? {},
    levels: parsed?.levels ?? {},
    boots: parsed?.boots ?? {},
    stages: parsed?.stages ?? {},
    notices: parsed?.notices ?? {},
  };
}

function readStoreFile(): StoreV1 {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(storePath(), "utf8")
    ) as Partial<StoreV1>;
    return normalizeStore(parsed);
  } catch {
    return emptyStore();
  }
}

function loadStore(): StoreV1 {
  if (memoryMode) {
    if (!memoryStore) memoryStore = emptyStore();
    backfillNotices(memoryStore);
    return memoryStore;
  }
  if (!processMirror) processMirror = readStoreFile();
  if (backfillNotices(processMirror)) saveStore(processMirror);
  return processMirror;
}

/**
 * メモリとファイルを同じ内容にする。
 * 解除後に古いフラグが残らないようにする。
 */
function saveStore(store: StoreV1): void {
  processMirror = store;
  if (memoryMode) {
    memoryStore = store;
    return;
  }
  memoryStore = store;
  const file = storePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), "utf8");
  fs.renameSync(tmp, file);
}

export function useChatterProtectMemoryForTestV1(): void {
  memoryMode = true;
  memoryStore = emptyStore();
  processMirror = null;
  fileOverride = null;
}

export function resetChatterProtectForTestV1(): void {
  memoryMode = true;
  memoryStore = emptyStore();
  processMirror = null;
  fileOverride = null;
}

/** テストだけ、ファイルとメモリの両方を見る。 */
export function useChatterProtectFileForTestV1(file: string): void {
  memoryMode = false;
  memoryStore = null;
  processMirror = null;
  fileOverride = file;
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

export function chatterEscalationBodyV1(
  siteName: string,
  sensorName: string
): string {
  return (
    `${siteName} の ${sensorName} で連続チャタリング（要点検）です。` +
    "60分停止します。夜間の連続通知は出していません。"
  );
}

function holdMsForStage(stage: number): number {
  if (stage >= 3) return CHATTER_STAGE_HOLD_MS_V1[3];
  if (stage === 2) return CHATTER_STAGE_HOLD_MS_V1[2];
  return CHATTER_STAGE_HOLD_MS_V1[1];
}

function parseMs(value: string | undefined): number {
  const ms = Date.parse(value || "");
  return Number.isFinite(ms) ? ms : 0;
}

/** 60分の段だけ、送信から60分は再送しない。 */
function stage3SilenceUntilMs(input: {
  stage?: number;
  alertStage?: number;
  sentAt?: string;
}): number {
  const stage = Math.max(input.stage || 0, input.alertStage || 0);
  if (stage < 3) return 0;
  const sent = parseMs(input.sentAt);
  if (!sent) return 0;
  return sent + CHATTER_STAGE_HOLD_MS_V1[3];
}

/**
 * いまの停止が終わる時刻。
 * 枠の終了と、60分通知の送信時刻の遅い方。
 */
function protectedUntilMs(
  store: StoreV1,
  key: string,
  slot?: SlotV1
): number {
  const notice = store.notices[key];
  let until = 0;
  if (notice) {
    until = Math.max(until, parseMs(notice.holdUntil));
    until = Math.max(
      until,
      stage3SilenceUntilMs({
        stage: notice.stage,
        alertStage: notice.alertStage,
        sentAt: notice.lastAlertSentAt,
      })
    );
  }
  if (slot?.since) {
    const since = parseMs(slot.since);
    const stage = slot.stage || 1;
    const hold = slot.holdMs || holdMsForStage(stage);
    if (since) until = Math.max(until, since + hold);
    if (slot.pushSent) {
      until = Math.max(
        until,
        stage3SilenceUntilMs({
          stage,
          alertStage: slot.escalateNotified ? stage : stage,
          sentAt: slot.since,
        })
      );
    }
  }
  return until;
}

function protectionOpen(
  store: StoreV1,
  key: string,
  nowMs: number,
  slot?: SlotV1
): boolean {
  return nowMs < protectedUntilMs(store, key, slot);
}

function writeNotice(
  store: StoreV1,
  key: string,
  stage: number,
  nowMs: number,
  holdMs: number
): void {
  const started = new Date(nowMs).toISOString();
  store.notices[key] = {
    stage,
    startedAt: started,
    holdUntil: new Date(nowMs + holdMs).toISOString(),
    lastAlertSentAt: started,
    alertStage: stage,
  };
}

/** 消えた枠を、保存済みの終了時刻のまま戻す。 */
function restoreSlot(
  store: StoreV1,
  key: string,
  di: number,
  sensorName: string,
  reason: string
): void {
  if (store.slots[key]) return;
  const notice = store.notices[key];
  if (!notice?.startedAt) return;
  const stage = notice.stage || 1;
  const started = parseMs(notice.startedAt);
  const until = parseMs(notice.holdUntil);
  const hold =
    until > started ? until - started : holdMsForStage(stage);
  store.slots[key] = {
    di,
    sensorName,
    reason: reason || "chatter",
    since: notice.startedAt,
    lastFaultAt: notice.startedAt,
    pushSent: true,
    stage,
    holdMs: hold,
    escalateNotified: stage >= 3,
  };
}

/** 古い保存に印が無いとき、枠から送り済み時刻を補う。 */
function backfillNotices(store: StoreV1): boolean {
  if (!store.notices) store.notices = {};
  let changed = false;
  for (const [key, slot] of Object.entries(store.slots)) {
    if (store.notices[key]?.holdUntil) continue;
    const since = parseMs(slot.since);
    if (!since) continue;
    const stage = slot.stage || 1;
    const hold = slot.holdMs || holdMsForStage(stage);
    store.notices[key] = {
      stage,
      startedAt: slot.since,
      holdUntil: new Date(since + hold).toISOString(),
      lastAlertSentAt: slot.pushSent ? slot.since : undefined,
      alertStage: slot.pushSent ? stage : 0,
    };
    changed = true;
  }
  return changed;
}

function pushFor(
  siteId: string,
  siteName: string,
  sensorName: string,
  di: number,
  stage: number
): ChatterPushV1 {
  const escalate = stage >= 3;
  return {
    title: escalate ? CHATTER_ESCALATION_TITLE_V1 : CHATTER_STAFF_TITLE_V1,
    body: escalate
      ? chatterEscalationBodyV1(siteName, sensorName)
      : chatterStaffBodyV1(siteName, sensorName),
    eventType: "ops_chatter_protect",
    audience: "toms",
    url: "/app/security",
    siteId: canonicalOpsSiteKeyV1(siteId),
    logMessage: CHATTER_STAFF_LOG_V1,
    sensorName,
    di,
  };
}

function levelActiveV1(value: unknown): boolean | null {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return null;
  if (["on", "1", "true", "detecting", "active", "high"].includes(text)) {
    return true;
  }
  if (
    ["off", "0", "false", "normal", "inactive", "low", "clear"].includes(text)
  ) {
    return false;
  }
  return null;
}

/** 心拍や状態APIの DI を、検知中かどうかへ揃える。 */
export function parseChatterLevelsV1(
  raw: unknown
): Record<number, boolean> | null {
  if (raw == null) return null;
  const out: Record<number, boolean> = {};
  let seen = false;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const di = Number(rec.di ?? rec.ch ?? rec.channel);
      if (!Number.isFinite(di)) continue;
      const active = levelActiveV1(
        rec.active ?? rec.state ?? rec.on ?? rec.value
      );
      if (active == null) continue;
      out[di] = active;
      seen = true;
    }
    return seen ? out : null;
  }
  if (typeof raw !== "object") return null;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const di = Number(String(key).replace(/^di/i, ""));
    if (!Number.isFinite(di) || di < 1 || di > 16) continue;
    const active = levelActiveV1(value);
    if (active == null) continue;
    out[di] = active;
    seen = true;
  }
  return seen ? out : null;
}

function mergeLevels(
  levels?: Record<number, boolean> | null,
  inputStates?: unknown
): Record<number, boolean> | null {
  const merged: Record<number, boolean> = {};
  let seen = false;
  if (levels) {
    for (const [key, active] of Object.entries(levels)) {
      const di = Number(key);
      if (!Number.isFinite(di)) continue;
      merged[di] = Boolean(active);
      seen = true;
    }
  }
  const parsed = parseChatterLevelsV1(inputStates);
  if (parsed) {
    Object.assign(merged, parsed);
    seen = true;
  }
  return seen ? merged : null;
}

function rememberLevels(
  store: StoreV1,
  siteKey: string,
  levels: Record<number, boolean> | null,
  nowMs: number
): boolean {
  if (!levels) return false;
  let changed = false;
  for (const [key, active] of Object.entries(levels)) {
    const di = Number(key);
    if (!Number.isFinite(di) || di < 1 || di > 16) continue;
    const slot = `${siteKey}:DI${di}`;
    const next = Boolean(active);
    const prev = store.levels[slot];
    store.levels[slot] = {
      active: next,
      at: new Date(nowMs).toISOString(),
    };
    if (!prev || prev.active !== next) changed = true;
  }
  return changed;
}

function levelIsActive(store: StoreV1, key: string): boolean {
  return store.levels[key]?.active === true;
}

function inBootMask(store: StoreV1, siteKey: string, nowMs: number): boolean {
  const at = store.boots[siteKey]?.bootAtMs;
  if (at == null || !Number.isFinite(at)) return false;
  return nowMs - at < CHATTER_BOOT_MASK_MS_V1;
}

function nextStage(book: StageBookV1 | undefined, nowMs: number): number {
  if (!book?.clearedAt) return 1;
  const cleared = Date.parse(book.clearedAt);
  if (!Number.isFinite(cleared)) return 1;
  if (nowMs - cleared >= CHATTER_STAGE_RESET_MS_V1) return 1;
  const prev = Number(book.stage) || 0;
  if (prev < 1) return 1;
  return Math.min(3, prev + 1);
}

function rememberStage(
  store: StoreV1,
  key: string,
  stage: number,
  nowMs: number
): void {
  store.stages[key] = {
    stage: stage >= 3 ? 3 : stage === 2 ? 2 : 1,
    clearedAt: new Date(nowMs).toISOString(),
  };
}

function siteHasSlot(store: StoreV1, siteKey: string): boolean {
  const prefix = `${siteKey}:`;
  return Object.keys(store.slots).some((key) => key.startsWith(prefix));
}

/**
 * 稼働秒の減少、または起動直後の
 * 通常電源投入を、再起動として覚える。
 */
function noteBoot(
  store: StoreV1,
  siteKey: string,
  uptimeSec: unknown,
  resetReason: unknown,
  nowMs: number
): { restarted: boolean; changed: boolean } {
  const uptime = parseUptimeSecV1(uptimeSec);
  const reason = parseResetReasonV1(resetReason);
  if (uptime == null && !reason) {
    return { restarted: false, changed: false };
  }
  const prev = store.boots[siteKey] ?? {
    uptimeSec: null,
    resetReason: null,
  };
  let restarted = false;
  if (
    uptime != null &&
    prev.uptimeSec != null &&
    uptime + UPTIME_JITTER_SEC_V1 < prev.uptimeSec
  ) {
    restarted = true;
  }
  if (
    !restarted &&
    uptime != null &&
    prev.uptimeSec == null &&
    reason === "PWRON" &&
    uptime < FRESH_POWER_ON_SEC_V1 &&
    siteHasSlot(store, siteKey)
  ) {
    restarted = true;
  }
  let bootAtMs = prev.bootAtMs;
  if (uptime != null) {
    const computed = nowMs - uptime * 1000;
    if (
      restarted ||
      bootAtMs == null ||
      computed > bootAtMs + CHATTER_BOOT_MASK_MS_V1
    ) {
      bootAtMs = computed;
    }
  }
  const next: BootV1 = {
    uptimeSec: uptime ?? prev.uptimeSec,
    resetReason: reason ?? prev.resetReason,
    bootAtMs,
    pendingReboot: restarted || prev.pendingReboot === true,
  };
  const changed =
    next.uptimeSec !== prev.uptimeSec ||
    next.resetReason !== prev.resetReason ||
    next.bootAtMs !== prev.bootAtMs ||
    next.pendingReboot !== prev.pendingReboot;
  if (changed) store.boots[siteKey] = next;
  return { restarted, changed };
}

function dropSlot(store: StoreV1, key: string): void {
  delete store.slots[key];
  delete store.levels[key];
}

function recoverSite(
  store: StoreV1,
  siteKey: string,
  input: {
    nowMs: number;
    reboot?: boolean;
    honorHealthReboot?: boolean;
  }
): { cleared: number[]; dirty: boolean } {
  const prefix = `${siteKey}:`;
  const cleared: number[] = [];
  let dirty = false;
  const masked = inBootMask(store, siteKey, input.nowMs);
  const boot = store.boots[siteKey];
  const pending = boot?.pendingReboot === true;
  if (!masked && pending && boot) {
    boot.pendingReboot = false;
    dirty = true;
  }
  for (const [key, slot] of Object.entries(store.slots)) {
    if (!key.startsWith(prefix)) continue;
    /* 起動15秒は、ノイズで消しも延ばしもしない。 */
    if (masked) continue;
    const stage = slot.stage || 1;
    const until = protectedUntilMs(store, key, slot);
    /* 停止中は再起動でも消さない。
       終了時刻と通知の印は残す。 */
    if (!(until > 0) || input.nowMs < until) continue;
    rememberStage(store, key, stage, input.nowMs);
    dropSlot(store, key);
    cleared.push(slot.di);
    dirty = true;
  }
  return { cleared, dirty };
}

export function chatterProtectViewV1(siteId: string): ChatterViewV1 {
  const store = loadStore();
  const prefix = `${canonicalOpsSiteKeyV1(siteId)}:`;
  const sensors: ChatterViewV1["sensors"] = [];
  let stage = 1;
  for (const [key, slot] of Object.entries(store.slots)) {
    if (!key.startsWith(prefix)) continue;
    const rowStage = slot.stage || 1;
    if (rowStage > stage) stage = rowStage;
    sensors.push({
      di: slot.di,
      sensorName: slot.sensorName,
      reason: slot.reason,
    });
  }
  sensors.sort((a, b) => a.di - b.di);
  return {
    active: sensors.length > 0,
    staffBadge: sensors.length
      ? chatterStaffBadgeV1(stage)
      : CHATTER_STAFF_BADGE_V1,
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

/**
 * 状態取得と定期確認で、期限の来た保護を消す。
 * 検知が残っていても、段階の時間で戻す。
 */
export function reconcileChatterProtectV1(input: {
  siteId: string;
  nowMs?: number;
  levels?: Record<number, boolean> | null;
  inputStates?: unknown;
  reboot?: boolean;
  honorHealthReboot?: boolean;
}): ChatterRecoverResultV1 {
  const siteKey = canonicalOpsSiteKeyV1(input.siteId);
  const nowMs = input.nowMs ?? Date.now();
  const store = loadStore();
  const levels = mergeLevels(input.levels, input.inputStates);
  const levelsChanged = rememberLevels(store, siteKey, levels, nowMs);
  const recovered = recoverSite(store, siteKey, {
    nowMs,
    reboot: input.reboot === true,
    honorHealthReboot: input.honorHealthReboot === true,
  });
  if (recovered.dirty || levelsChanged) saveStore(store);
  return { cleared: recovered.cleared, restarted: input.reboot === true };
}

/** 保護が残っている現場を、まとめて期限確認する。 */
export function reconcileChatterProtectAllV1(input?: {
  nowMs?: number;
  levelsBySite?: Record<string, Record<number, boolean> | null>;
  honorHealthReboot?: boolean;
}): Array<{ siteId: string; di: number }> {
  const nowMs = input?.nowMs ?? Date.now();
  const store = loadStore();
  const keys = new Set<string>();
  for (const key of Object.keys(store.slots)) {
    const site = key.split(":DI")[0];
    if (site) keys.add(site);
  }
  const cleared: Array<{ siteId: string; di: number }> = [];
  let dirty = false;
  for (const siteKey of keys) {
    const raw = input?.levelsBySite?.[siteKey];
    if (rememberLevels(store, siteKey, raw ?? null, nowMs)) dirty = true;
    const recovered = recoverSite(store, siteKey, {
      nowMs,
      honorHealthReboot: input?.honorHealthReboot === true,
    });
    if (recovered.dirty) dirty = true;
    for (const di of recovered.cleared) {
      cleared.push({ siteId: siteKey, di });
    }
  }
  if (dirty) saveStore(store);
  return cleared;
}

/**
 * ハートビートで DI と稼働秒を見て、
 * 段階の時間か、正常な再起動で保護を消す。
 */
export function observeChatterProtectSampleV1(input: {
  siteId: string;
  nowMs?: number;
  uptimeSec?: unknown;
  resetReason?: unknown;
  inputStates?: unknown;
  levels?: Record<number, boolean> | null;
}): ChatterRecoverResultV1 {
  const siteKey = canonicalOpsSiteKeyV1(input.siteId);
  const nowMs = input.nowMs ?? Date.now();
  const store = loadStore();
  const levels = mergeLevels(input.levels, input.inputStates);
  const levelsChanged = rememberLevels(store, siteKey, levels, nowMs);
  const boot = noteBoot(
    store,
    siteKey,
    input.uptimeSec,
    input.resetReason,
    nowMs
  );
  const recovered = recoverSite(store, siteKey, {
    nowMs,
    reboot: boot.restarted,
    honorHealthReboot: true,
  });
  if (recovered.dirty || levelsChanged || boot.changed) {
    saveStore(store);
  }
  return { cleared: recovered.cleared, restarted: boot.restarted };
}

/**
 * 社内の手動解除。選んだ物件の保護だけ消す。
 * ファイルとメモリを同時に空にする。
 */
export function releaseChatterProtectForSiteV1(
  siteId: string
): ChatterViewV1 {
  const store = loadStore();
  const prefix = `${canonicalOpsSiteKeyV1(siteId)}:`;
  for (const key of Object.keys(store.slots)) {
    if (!key.startsWith(prefix)) continue;
    dropSlot(store, key);
  }
  for (const key of Object.keys(store.stages)) {
    if (!key.startsWith(prefix)) continue;
    delete store.stages[key];
  }
  for (const key of Object.keys(store.notices)) {
    if (!key.startsWith(prefix)) continue;
    delete store.notices[key];
  }
  saveStore(store);
  return chatterProtectViewV1(siteId);
}

/**
 * お客様画面と顧客アカウントは拒否する。
 * 社内ロールだけ通す。未ログインも拒否する。
 */
export function chatterReleaseBlockedReasonV1(input: {
  hasSession: boolean;
  scope?: string | null;
  role?: string | null;
  surface: "customer" | "staff" | "unknown";
}): string | null {
  if (input.surface === "customer") return CHATTER_RELEASE_BLOCK_V1;
  if (!input.hasSession) return CHATTER_RELEASE_BLOCK_V1;
  const scope = String(input.scope || "").trim().toLowerCase();
  const role = String(input.role || "").trim().toLowerCase();
  if (scope === "customer" || CUSTOMER_RELEASE_ROLES_V1.has(role)) {
    return CHATTER_RELEASE_BLOCK_V1;
  }
  if (scope === "platform" || STAFF_RELEASE_ROLES_V1.has(role)) {
    return null;
  }
  return CHATTER_RELEASE_BLOCK_V1;
}

/** Shelly 再起動の直後から、15秒マスクを始める。 */
export function markChatterBootMaskV1(
  siteId: string,
  nowMs: number = Date.now()
): void {
  const siteKey = canonicalOpsSiteKeyV1(siteId);
  if (!siteKey) return;
  const store = loadStore();
  const prev = store.boots[siteKey] ?? {
    uptimeSec: null,
    resetReason: null,
  };
  const at = Number.isFinite(nowMs) ? nowMs : Date.now();
  prev.bootAtMs = Math.max(prev.bootAtMs ?? 0, at);
  prev.pendingReboot = true;
  store.boots[siteKey] = prev;
  saveStore(store);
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
  const phase: "enter" | "clear" =
    input.phase === "clear" ? "clear" : "enter";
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
  const nowMs = input.nowMs ?? Date.now();
  const siteKey = canonicalOpsSiteKeyV1(siteId);
  const quiet = {
    ok: true as const,
    active: true,
    customerPush: false as const,
    staffPush: null,
    siteId: siteKey,
    siteName,
    sensorName,
    di,
    phase,
  };
  if (phase === "clear") {
    const current = store.slots[key];
    /* 停止中の解除は、枠も段階も動かさない。 */
    if (protectionOpen(store, key, nowMs, current)) {
      const had = Boolean(current);
      restoreSlot(
        store,
        key,
        di,
        sensorName,
        String(input.reason || current?.reason || "chatter")
      );
      if (!had && store.slots[key]) saveStore(store);
      return quiet;
    }
    if (current) {
      rememberStage(store, key, current.stage || 1, nowMs);
    }
    dropSlot(store, key);
    saveStore(store);
    return {
      ...quiet,
      active: chatterProtectViewV1(siteId).active,
      phase,
    };
  }
  if (protectionOpen(store, key, nowMs, store.slots[key])) {
    const had = Boolean(store.slots[key]);
    restoreSlot(
      store,
      key,
      di,
      sensorName,
      String(input.reason || "chatter")
    );
    if (!had && store.slots[key]) saveStore(store);
    return { ...quiet, phase: "enter" };
  }
  if (inBootMask(store, siteKey, nowMs)) {
    return {
      ...quiet,
      active: Boolean(store.slots[key]),
      phase: "enter",
    };
  }
  const existing = store.slots[key];
  if (existing) {
    /* 期限後の再進入だけ、次の段階へ進める。 */
    rememberStage(store, key, existing.stage || 1, nowMs);
    dropSlot(store, key);
  }
  const stage = nextStage(store.stages[key], nowMs);
  const at = new Date(nowMs).toISOString();
  store.slots[key] = {
    di,
    sensorName,
    reason: String(input.reason || "chatter"),
    since: at,
    lastFaultAt: at,
    pushSent: true,
    stage,
    holdMs: holdMsForStage(stage),
    escalateNotified: stage >= 3,
  };
  writeNotice(store, key, stage, nowMs, holdMsForStage(stage));
  saveStore(store);
  return {
    ok: true,
    active: true,
    customerPush: false,
    staffPush: pushFor(siteId, siteName, sensorName, di, stage),
    siteId: canonicalOpsSiteKeyV1(siteId),
    siteName,
    sensorName,
    di,
    phase: "enter",
  };
}
