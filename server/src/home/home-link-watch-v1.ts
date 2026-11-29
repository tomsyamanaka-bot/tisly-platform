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
  message: string;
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
}): LinkWatchPlanV1 {
  const sec = input.disconnectSec;
  const blank: LinkWatchPlanV1 = {
    record: false,
    push: false,
    reason: "ignore",
    message: "",
  };
  if (sec == null || sec < LAN_FLAP_HISTORY_SEC_V1) return blank;
  const message = `LAN瞬断・復帰（切断：${sec}秒）`;
  if (sec < LAN_FLAP_PUSH_SEC_V1) {
    return {
      record: true,
      push: false,
      reason: "history",
      message,
    };
  }
  if (input.maintenance) {
    return {
      record: true,
      push: false,
      reason: "maintenance",
      message,
    };
  }
  if (!cooled(input.lastPushAtMs, input.nowMs)) {
    return {
      record: true,
      push: false,
      reason: "cooldown",
      message,
    };
  }
  return { record: true, push: true, reason: "push", message };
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
}): LinkWatchPlanV1 {
  if (!input.detected) {
    return {
      record: false,
      push: false,
      reason: "ignore",
      message: "",
    };
  }
  const label = input.resetLabel || "未取得";
  const message = `短時間再起動検知（理由：${label}）`;
  if (input.ota) {
    return {
      record: true,
      push: false,
      reason: "history",
      message,
    };
  }
  if (input.maintenance) {
    return {
      record: true,
      push: false,
      reason: "maintenance",
      message,
    };
  }
  if (!cooled(input.lastPushAtMs, input.nowMs)) {
    return {
      record: true,
      push: false,
      reason: "cooldown",
      message,
    };
  }
  return { record: true, push: true, reason: "push", message };
}
