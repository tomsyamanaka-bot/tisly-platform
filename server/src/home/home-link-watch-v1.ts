/**
 * 5分心拍のあいだのLAN瞬断と、
 * 稼働秒が戻った短時間再起動。
 * 履歴は社内。Pushも社内だけ。
 */

export const LAN_FLAP_HISTORY_SEC_V1 = 10;
export const LAN_FLAP_PUSH_SEC_V1 = 30;
export const LINK_WATCH_PUSH_COOLDOWN_MS_V1 = 15 * 60 * 1000;

export type LinkWatchReasonV1 =
  | "ignore"
  | "history"
  | "push"
  | "maintenance"
  | "cooldown";

export interface LinkWatchPlanV1 {
  record: boolean;
  push: boolean;
  reason: LinkWatchReasonV1;
  /** 社内履歴の1行。題と本文を両方含む。 */
  message: string;
  /** ロック画面で切れない短い題。 */
  title: string;
  /** 直前稼働・経過・復帰時刻の本文。 */
  body: string;
}

const JST_OFFSET_MS_V1 = 9 * 60 * 60 * 1000;

function quietPlan(): LinkWatchPlanV1 {
  return {
    record: false,
    push: false,
    reason: "ignore",
    message: "",
    title: "",
    body: "",
  };
}

function planned(
  reason: LinkWatchReasonV1,
  push: boolean,
  title: string,
  body: string
): LinkWatchPlanV1 {
  return {
    record: true,
    push,
    reason,
    title,
    body,
    message: `${title} ${body}`,
  };
}

/**
 * ロック画面用の稼働時間。
 * 1分未満は秒、以降は日・時・分。
 * ゼロの単位は出さない。
 */
export function formatWatchSpanJaV1(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) {
    return "不明";
  }
  const total = Math.floor(sec);
  if (total < 60) return `${total}秒`;
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}日`);
  if (hours > 0) parts.push(`${hours}時間`);
  if (mins > 0) parts.push(`${mins}分`);
  return parts.length ? parts.join("") : "0秒";
}

/**
 * 切断秒。60秒未満はそのまま秒。
 * それ以上は1分12秒のように出す。
 */
export function formatDisconnectSpanJaV1(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  if (total < 60) return `${total}秒`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (rest === 0) return `${minutes}分`;
  return `${minutes}分${rest}秒`;
}

/** 通知に載せる日本時間。評価だけ +9時間。 */
export function formatLinkWatchJstV1(ms: number): string {
  const jst = new Date(ms + JST_OFFSET_MS_V1);
  const month = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const day = String(jst.getUTCDate()).padStart(2, "0");
  const hour = String(jst.getUTCHours()).padStart(2, "0");
  const minute = String(jst.getUTCMinutes()).padStart(2, "0");
  return `${month}/${day} ${hour}:${minute}`;
}

/** 題は短く。通常電源投入だけ電源投入。 */
export function lockResetLabelV1(label: string): string {
  const text = String(label || "").trim() || "未取得";
  if (text === "通常電源投入") return "電源投入";
  return text;
}

function siteNameOf(raw: string | undefined): string {
  const name = String(raw || "").trim();
  return name || "現場";
}

function gapPhrase(
  prevSeenAtMs: number | null | undefined,
  nowMs: number
): string {
  if (prevSeenAtMs == null || !Number.isFinite(prevSeenAtMs)) {
    return "前回受信時刻は未記録";
  }
  const sec = Math.max(
    0,
    Math.floor((nowMs - prevSeenAtMs) / 1000)
  );
  return `前回受信から約${formatWatchSpanJaV1(sec)}後に復帰`;
}

export function buildShortRebootCopyV1(input: {
  siteName?: string;
  resetLabel: string;
  prevUptimeSec?: number | null;
  uptimeSec?: number | null;
  prevSeenAtMs?: number | null;
  nowMs: number;
}): { title: string; body: string } {
  const title =
    `【再起動】${siteNameOf(input.siteName)}` +
    `（${lockResetLabelV1(input.resetLabel)}）`;
  const prev = formatWatchSpanJaV1(input.prevUptimeSec ?? null);
  const now = formatWatchSpanJaV1(input.uptimeSec ?? null);
  const gap = gapPhrase(input.prevSeenAtMs, input.nowMs);
  const jst = formatLinkWatchJstV1(input.nowMs);
  const body =
    `直前稼働: ${prev} → ${now} / ${gap}（${jst}）`;
  return { title, body };
}

export function buildLanFlapCopyV1(input: {
  siteName?: string;
  disconnectSec: number;
  uptimeSec?: number | null;
  nowMs: number;
}): { title: string; body: string } {
  const span = formatDisconnectSpanJaV1(input.disconnectSec);
  const title =
    `【LAN瞬断】${siteNameOf(input.siteName)}（切断${span}）`;
  const jst = formatLinkWatchJstV1(input.nowMs);
  const up = formatWatchSpanJaV1(input.uptimeSec ?? null);
  const body = `${jst}に自動復帰しました（連続稼働: ${up}）`;
  return { title, body };
}

export function parseDisconnectSecV1(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

/** 実機が日本語で返しても OTA とみなす。 */
export function isOtaResetV1(
  raw: unknown,
  parsed: string | null
): boolean {
  if (parsed === "OTA") return true;
  const text = String(raw ?? "").trim();
  if (!text) return false;
  if (text.toUpperCase() === "OTA") return true;
  return text.includes("OTA更新");
}

function cooled(
  lastPushAtMs: number | null,
  nowMs: number
): boolean {
  if (lastPushAtMs == null) return true;
  return nowMs - lastPushAtMs >= LINK_WATCH_PUSH_COOLDOWN_MS_V1;
}

/**
 * 10秒以上は履歴。30秒以上だけPush。
 * 点検中と15分以内は通知しない。
 */
export function planLanFlapV1(input: {
  disconnectSec: number | null;
  maintenance: boolean;
  lastPushAtMs: number | null;
  nowMs: number;
  siteName?: string;
  uptimeSec?: number | null;
}): LinkWatchPlanV1 {
  const sec = input.disconnectSec;
  if (sec == null || sec < LAN_FLAP_HISTORY_SEC_V1) {
    return quietPlan();
  }
  const copy = buildLanFlapCopyV1({
    siteName: input.siteName,
    disconnectSec: sec,
    uptimeSec: input.uptimeSec,
    nowMs: input.nowMs,
  });
  if (sec < LAN_FLAP_PUSH_SEC_V1) {
    return planned("history", false, copy.title, copy.body);
  }
  if (input.maintenance) {
    return planned("maintenance", false, copy.title, copy.body);
  }
  if (!cooled(input.lastPushAtMs, input.nowMs)) {
    return planned("cooldown", false, copy.title, copy.body);
  }
  return planned("push", true, copy.title, copy.body);
}

/**
 * 稼働秒が減った再起動を社内履歴へ。
 * OTA更新と点検中と15分以内はPushしない。
 */
export function planShortRebootV1(input: {
  detected: boolean;
  resetLabel: string;
  ota: boolean;
  maintenance: boolean;
  lastPushAtMs: number | null;
  nowMs: number;
  siteName?: string;
  prevUptimeSec?: number | null;
  uptimeSec?: number | null;
  prevSeenAtMs?: number | null;
}): LinkWatchPlanV1 {
  if (!input.detected) return quietPlan();
  const copy = buildShortRebootCopyV1({
    siteName: input.siteName,
    resetLabel: input.resetLabel,
    prevUptimeSec: input.prevUptimeSec,
    uptimeSec: input.uptimeSec,
    prevSeenAtMs: input.prevSeenAtMs,
    nowMs: input.nowMs,
  });
  if (input.ota) {
    return planned("history", false, copy.title, copy.body);
  }
  if (input.maintenance) {
    return planned("maintenance", false, copy.title, copy.body);
  }
  if (!cooled(input.lastPushAtMs, input.nowMs)) {
    return planned("cooldown", false, copy.title, copy.body);
  }
  return planned("push", true, copy.title, copy.body);
}
