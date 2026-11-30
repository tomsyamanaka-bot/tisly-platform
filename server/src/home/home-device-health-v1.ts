/**
 * 稼働時間とリセット理由。
 * 欠損の心拍でも例外にしない。
 * お客様画面へは出さない。
 */

import fs from "fs";
import path from "path";
import {
  canonicalOpsSiteKeyV1,
  opsSiteDisplayNameV1,
} from "./home-ops-safety-v1.js";

export const DEVICE_HEALTH_WDT_WINDOW_MS_V1 = 24 * 60 * 60 * 1000;
export const DEVICE_HEALTH_WDT_COUNT_V1 = 3;
export const DEVICE_HEALTH_ALERT_COOLDOWN_MS_V1 = 6 * 60 * 60 * 1000;
export const DEVICE_HEALTH_SHORT_BOOT_SEC_V1 = 180;
export const DEVICE_HEALTH_SCHEMA_V1 = 2;
/** 秒の揺れでは再起動にしない幅。 */
export const DEVICE_HEALTH_ROLLBACK_SEC_V1 = 5;

const FALSE_COUNT_RESET_KEYS_V1 = [
  "HOME-JP-ITABASHI-LIVE",
  "HOME-JP-TOYOSHIMA",
];

const REASONS = new Set([
  "PWRON",
  "WDT",
  "SOFT",
  "HARD",
  "OTA",
  "DEEPSLEEP",
  "UNKNOWN",
]);

const REASON_LABEL: Record<string, string> = {
  PWRON: "通常電源投入",
  WDT: "WDT自動復旧",
  SOFT: "ソフトリセット",
  HARD: "ハードリセット",
  OTA: "OTA更新",
  DEEPSLEEP: "ディープスリープ",
  UNKNOWN: "不明",
};

interface HealthEventV1 {
  at: number;
  kind: "wdt" | "short";
}

interface HealthSlotV1 {
  bootKey: number | null;
  uptimeSec: number | null;
  maxUptimeSec: number | null;
  resetReason: string | null;
  events: HealthEventV1[];
  lastAlertMs: number;
  history: Array<{
    at: string;
    uptimeSec: number | null;
    resetReason: string | null;
  }>;
  seenCuts: string[];
  /** LAN瞬断Pushの最終時刻 */
  lastLanFlapPushMs?: number;
  /** 短時間再起動Pushの最終時刻 */
  lastShortRebootPushMs?: number;
  /** 直前に稼働を受け取った時刻 */
  lastSeenAtMs?: number;
}

interface HealthStateV1 {
  schemaVersion: number;
  slots: Record<string, HealthSlotV1>;
}

export interface DeviceHealthViewV1 {
  uptimeSec: number | null;
  uptimeLabel: string;
  resetReason: string | null;
  resetLabel: string;
  wdtFrequent: boolean;
  badge: string | null;
}

let memoryMode = false;
let memoryState: HealthStateV1 | null = null;

function emptySlot(): HealthSlotV1 {
  return {
    bootKey: null,
    uptimeSec: null,
    maxUptimeSec: null,
    resetReason: null,
    events: [],
    lastAlertMs: 0,
    history: [],
    seenCuts: [],
  };
}

function emptyState(): HealthStateV1 {
  return { schemaVersion: DEVICE_HEALTH_SCHEMA_V1, slots: {} };
}

/**
 * 同じ起動のまま届いた WDT の誤回数を、一度だけ空に戻す。
 * 対象は板橋自宅と豊島邸で、稼働秒と起動理由は残す。
 */
export function migrateFalseRestartCountsV1(
  state: HealthStateV1
): boolean {
  if ((state.schemaVersion ?? 0) >= DEVICE_HEALTH_SCHEMA_V1) {
    return false;
  }
  for (const key of FALSE_COUNT_RESET_KEYS_V1) {
    const slot = state.slots[key];
    if (!slot) continue;
    slot.events = [];
    slot.lastAlertMs = 0;
  }
  state.schemaVersion = DEVICE_HEALTH_SCHEMA_V1;
  return true;
}

function storePath(): string {
  return path.join(process.cwd(), "data", "home-device-health-v1.json");
}

function loadState(): HealthStateV1 {
  if (memoryMode && memoryState) return memoryState;
  try {
    const parsed = JSON.parse(
      fs.readFileSync(storePath(), "utf8")
    ) as Partial<HealthStateV1>;
    const state = emptyState();
    state.schemaVersion = Number(parsed.schemaVersion ?? 0);
    state.slots = parsed.slots ?? {};
    if (migrateFalseRestartCountsV1(state)) saveState(state);
    return state;
  } catch {
    return emptyState();
  }
}

function saveState(state: HealthStateV1): void {
  if (memoryMode) {
    memoryState = state;
    return;
  }
  const file = storePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), "utf8");
  fs.renameSync(tmp, file);
}

export function resetDeviceHealthForTestV1(): void {
  memoryMode = true;
  memoryState = emptyState();
}

export function parseUptimeSecV1(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

export function parseResetReasonV1(raw: unknown): string | null {
  const text = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!text) return null;
  if (REASONS.has(text)) return text;
  const clean = text.replace(/[^A-Z0-9_]/g, "").slice(0, 16);
  return clean || null;
}

export function formatUptimeLabelV1(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "—";
  const total = Math.floor(sec);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}日 ${hours}時間${mins}分`;
  if (hours > 0) return `${hours}時間${mins}分`;
  return `${mins}分`;
}

export function resetReasonLabelV1(reason: string | null): string {
  if (!reason) return "未取得";
  return REASON_LABEL[reason] ?? reason;
}

function slotOf(state: HealthStateV1, key: string): HealthSlotV1 {
  if (!state.slots[key]) state.slots[key] = emptySlot();
  return state.slots[key];
}

function prune(slot: HealthSlotV1, nowMs: number): void {
  const from = nowMs - DEVICE_HEALTH_WDT_WINDOW_MS_V1;
  slot.events = slot.events.filter((row) => row.at >= from);
  if (slot.history.length > 120) {
    slot.history = slot.history.slice(-120);
  }
  if (slot.seenCuts.length > 40) {
    slot.seenCuts = slot.seenCuts.slice(-40);
  }
}

function countKind(slot: HealthSlotV1, kind: "wdt" | "short"): number {
  return slot.events.filter((row) => row.kind === kind).length;
}

/** 保存前の最終受信。旧データは履歴から取る。 */
function previousSeenAtMs(slot: HealthSlotV1): number | null {
  if (
    typeof slot.lastSeenAtMs === "number" &&
    Number.isFinite(slot.lastSeenAtMs)
  ) {
    return slot.lastSeenAtMs;
  }
  const row = slot.history[slot.history.length - 1];
  if (!row?.at) return null;
  const ms = Date.parse(row.at);
  return Number.isFinite(ms) ? ms : null;
}

export function deviceHealthViewV1(
  siteId: string,
  nowMs: number = Date.now()
): DeviceHealthViewV1 {
  const state = loadState();
  const slot = state.slots[canonicalOpsSiteKeyV1(siteId)];
  const uptimeSec = slot?.uptimeSec ?? null;
  const reason = slot?.resetReason ?? null;
  const frequent =
    !!slot &&
    (countKind(slot, "wdt") >= DEVICE_HEALTH_WDT_COUNT_V1 ||
      countKind(slot, "short") >= DEVICE_HEALTH_WDT_COUNT_V1);
  return {
    uptimeSec,
    uptimeLabel: formatUptimeLabelV1(uptimeSec),
    resetReason: reason,
    resetLabel: resetReasonLabelV1(reason),
    wdtFrequent: frequent,
    badge: frequent ? "⚠️ 再起動頻発" : null,
  };
}

function parseCuts(raw: unknown): Array<{
  ch: number;
  limitSec: number | null;
  atMs: number;
}> {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const ch = Number(rec.ch);
    if (!Number.isFinite(ch)) continue;
    const limit = Number(rec.limit_sec);
    const at = Number(rec.at_ms);
    rows.push({
      ch: Math.floor(ch),
      limitSec: Number.isFinite(limit) ? limit : null,
      atMs: Number.isFinite(at) ? Math.floor(at) : 0,
    });
  }
  return rows;
}

export interface ShortRebootNoteV1 {
  prevUptimeSec: number;
  uptimeSec: number;
  resetReason: string | null;
  resetLabel: string;
  ota: boolean;
  /** 前回の受信時刻。経過の計算に使う。 */
  prevSeenAtMs: number | null;
}

export function noteDeviceHealthV1(input: {
  siteId: string;
  uptimeSec?: unknown;
  resetReason?: unknown;
  doLimitCuts?: unknown;
  nowMs?: number;
}): {
  stored: boolean;
  staffAlert: string | null;
  newCuts: Array<{ ch: number; limitSec: number | null }>;
  /** 5分以内に稼働秒が戻った再起動 */
  shortReboot: ShortRebootNoteV1 | null;
} {
  const uptime = parseUptimeSecV1(input.uptimeSec);
  const reason = parseResetReasonV1(input.resetReason);
  const cuts = parseCuts(input.doLimitCuts);
  if (uptime == null && !reason && cuts.length === 0) {
    return {
      stored: false,
      staffAlert: null,
      newCuts: [],
      shortReboot: null,
    };
  }
  const nowMs = input.nowMs ?? Date.now();
  const state = loadState();
  const key = canonicalOpsSiteKeyV1(input.siteId);
  const slot = slotOf(state, key);
  const name = opsSiteDisplayNameV1(input.siteId);
  let shortReboot: ShortRebootNoteV1 | null = null;
  if (uptime != null) {
    const prev = slot.uptimeSec;
    const prevMax = slot.maxUptimeSec;
    const prevSeenAtMs = previousSeenAtMs(slot);
    // 稼働秒が5秒を超えて巻き戻ったときだけ、新しい再起動として数える。
    // 5分ごとの心拍で稼働秒が増えているあいだは、再起動を増やさない。
    const restarted =
      prev == null ||
      uptime + DEVICE_HEALTH_ROLLBACK_SEC_V1 < prev;
    /* 前回より減っていれば、5分以内の再起動。
       初回の心拍は再起動に数えない。 */
    if (
      prev != null &&
      uptime + DEVICE_HEALTH_ROLLBACK_SEC_V1 < prev
    ) {
      shortReboot = {
        prevUptimeSec: prev,
        uptimeSec: uptime,
        resetReason: reason,
        resetLabel: resetReasonLabelV1(reason),
        ota: reason === "OTA",
        prevSeenAtMs,
      };
    }
    // 正常なOTA更新の再起動は、WDT頻発の回数に加えない。
    if (restarted && reason !== "OTA") {
      if (reason === "WDT") {
        slot.events.push({ at: nowMs, kind: "wdt" });
      } else if (
        prev != null &&
        prevMax != null &&
        prevMax < DEVICE_HEALTH_SHORT_BOOT_SEC_V1
      ) {
        slot.events.push({ at: nowMs, kind: "short" });
      }
    }
    if (restarted) {
      slot.bootKey = Math.round(nowMs / 8000);
    }
    slot.uptimeSec = uptime;
    slot.maxUptimeSec = restarted
      ? uptime
      : Math.max(prevMax ?? 0, uptime);
    slot.lastSeenAtMs = nowMs;
  }
  if (reason) slot.resetReason = reason;
  slot.history.push({
    at: new Date(nowMs).toISOString(),
    uptimeSec: slot.uptimeSec,
    resetReason: slot.resetReason,
  });
  const newCuts = [];
  for (const cut of cuts) {
    const mark = `${slot.bootKey ?? 0}:${cut.ch}:${cut.atMs}`;
    if (slot.seenCuts.includes(mark)) continue;
    slot.seenCuts.push(mark);
    newCuts.push({ ch: cut.ch, limitSec: cut.limitSec });
  }
  prune(slot, nowMs);
  let staffAlert: string | null = null;
  const wdtCount = countKind(slot, "wdt");
  const shortCount = countKind(slot, "short");
  const cooled =
    nowMs - slot.lastAlertMs >= DEVICE_HEALTH_ALERT_COOLDOWN_MS_V1;
  if (cooled && wdtCount >= DEVICE_HEALTH_WDT_COUNT_V1) {
    staffAlert =
      `⚠️ 【不安定・再起動頻発】${name}：` +
      "24時間以内にWDTリセットが3回以上発生しています" +
      "（電源ノイズ・通信詰まりの疑い）";
    slot.lastAlertMs = nowMs;
  } else if (cooled && shortCount >= DEVICE_HEALTH_WDT_COUNT_V1) {
    staffAlert =
      `⚠️ 【不安定・再起動頻発】${name}：` +
      "24時間以内に起動直後の再起動が3回以上発生しています" +
      "（電源ノイズ・通信詰まりの疑い）";
    slot.lastAlertMs = nowMs;
  }
  saveState(state);
  return { stored: true, staffAlert, newCuts, shortReboot };
}

/** 社内Pushの間隔を物件ごとに覚える。 */
export function readStaffLinkPushV1(siteId: string): {
  lastLanFlapPushMs: number | null;
  lastShortRebootPushMs: number | null;
} {
  const state = loadState();
  const slot = state.slots[canonicalOpsSiteKeyV1(siteId)];
  return {
    lastLanFlapPushMs: slot?.lastLanFlapPushMs ?? null,
    lastShortRebootPushMs: slot?.lastShortRebootPushMs ?? null,
  };
}

/** 送った時刻だけ足す。他の稼働記録は残す。 */
export function markStaffLinkPushV1(
  siteId: string,
  kind: "lan" | "reboot",
  nowMs: number
): void {
  const state = loadState();
  const slot = slotOf(state, canonicalOpsSiteKeyV1(siteId));
  if (kind === "lan") slot.lastLanFlapPushMs = nowMs;
  else slot.lastShortRebootPushMs = nowMs;
  saveState(state);
}

/**
 * 保護が始まったあと、稼働秒が戻っていれば
 * 実機は再起動している。
 */
export function deviceUptimeRolledBackSinceV1(
  siteId: string,
  sinceMs: number
): boolean {
  try {
    const state = loadState();
    const slot = state.slots[canonicalOpsSiteKeyV1(siteId)];
    if (!slot || !Array.isArray(slot.history)) return false;
    let prev: number | null = null;
    for (const row of slot.history) {
      const up = row.uptimeSec;
      if (up == null || !Number.isFinite(up)) continue;
      const at = Date.parse(row.at);
      if (!Number.isFinite(at) || at + 1000 < sinceMs) {
        prev = up;
        continue;
      }
      if (prev != null && up + DEVICE_HEALTH_ROLLBACK_SEC_V1 < prev) {
        return true;
      }
      prev = up;
    }
    return false;
  } catch {
    return false;
  }
}
