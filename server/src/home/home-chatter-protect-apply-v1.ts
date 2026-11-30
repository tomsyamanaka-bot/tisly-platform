/**
 * サイレント退避の記録と社内 Push。
 * audience は toms だけ。顧客購読へは渡さない。
 */

import { sendWebPush } from "../notification/channels/web-push.js";
import { recordSystemLogV1 } from "./home-system-log-v1.js";
import {
  ingestChatterProtectV1,
  type ChatterIngestResultV1,
  type ChatterPushV1,
} from "./home-chatter-protect-v1.js";

type PushSenderV1 = (input: ChatterPushV1) => Promise<unknown>;

let pushSenderForTest: PushSenderV1 | null = null;

export function setChatterProtectPushForTestV1(
  sender: PushSenderV1 | null
): void {
  pushSenderForTest = sender;
}

async function sendStaff(push: ChatterPushV1): Promise<void> {
  const payload = {
    title: push.title,
    body: push.body,
    eventType: push.eventType,
    deviceId: push.siteId,
    url: push.url,
    audience: "toms" as const,
    data: {
      siteId: push.siteId,
      audience: "toms" as const,
      di: push.di,
      sensorName: push.sensorName,
    },
  };
  if (pushSenderForTest) {
    await pushSenderForTest(push);
    return;
  }
  await sendWebPush(payload);
}

export async function applyChatterProtectV1(input: {
  siteId: string;
  di: number;
  sensorName?: string;
  phase: string;
  reason?: string;
  nowMs?: number;
}): Promise<ChatterIngestResultV1> {
  const result = ingestChatterProtectV1(input);
  if (result.phase === "enter" && result.staffPush) {
    try {
      recordSystemLogV1({
        siteId: result.siteId,
        category: "sensor_alert",
        message: result.staffPush.logMessage,
        detail: {
          kind: "chatter_protect",
          staffOnly: true,
          audience: "toms",
          di: result.di,
          sensorName: result.sensorName,
          reason: input.reason || "chatter",
        },
        actor: "chatter-protect",
      });
    } catch {
      /* ログ不能でも社内Pushは試みる */
    }
    try {
      await sendStaff(result.staffPush);
    } catch (err) {
      console.error(
        "[chatter-protect] staff push",
        err instanceof Error ? err.message : err
      );
    }
  }
  return result;
}
