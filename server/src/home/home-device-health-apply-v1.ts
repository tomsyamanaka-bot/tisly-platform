/**
 * 稼働テレメトリのログと社内 Push。
 * 施主端末には WDT 警告を出さない。
 * LAN瞬断と短時間再起動も社内だけ。
 */

import { sendWebPush } from "../notification/channels/web-push.js";
import {
  markStaffLinkPushV1,
  noteDeviceHealthV1,
  parseUptimeSecV1,
  readStaffLinkPushV1,
  type ShortRebootNoteV1,
} from "./home-device-health-v1.js";
import {
  isOtaResetV1,
  parseDisconnectSecV1,
  planLanFlapV1,
  planShortRebootV1,
  type LinkWatchPlanV1,
} from "./home-link-watch-v1.js";
import { recordSystemLogV1 } from "./home-system-log-v1.js";
import {
  isMaintenanceActiveV1,
  opsSiteDisplayNameV1,
} from "./home-ops-safety-v1.js";

export interface DeviceHealthApplyResultV1 {
  lanFlap: LinkWatchPlanV1;
  shortReboot: LinkWatchPlanV1;
}

function staffLog(
  siteId: string,
  message: string,
  detail: Record<string, unknown>
): void {
  try {
    recordSystemLogV1({
      siteId,
      category: "rp2350_comm",
      message,
      detail: {
        audience: "toms",
        staffOnly: true,
        ...detail,
      },
      actor: "link-watch",
    });
  } catch (err) {
    console.error(
      "[device-health] link log",
      err instanceof Error ? err.message : err
    );
  }
}

/** 社内Pushだけ。顧客の購読へは渡さない。 */
export interface StaffLinkPushPayloadV1 {
  title: string;
  body: string;
  eventType: string;
  deviceId: string;
  url: "/app/security";
  audience: "toms";
  data: { siteId: string; audience: "toms" };
}

type StaffLinkPushSenderV1 = (
  input: StaffLinkPushPayloadV1
) => Promise<unknown>;

let pushSenderForTest: StaffLinkPushSenderV1 | null = null;

/** テストだけ送信先を差し替える。本番は null。 */
export function setDeviceHealthPushForTestV1(
  sender: StaffLinkPushSenderV1 | null
): void {
  pushSenderForTest = sender;
}

function staffLinkPayload(
  siteId: string,
  title: string,
  body: string,
  eventType: string
): StaffLinkPushPayloadV1 {
  return {
    title,
    body,
    eventType,
    deviceId: siteId,
    url: "/app/security",
    audience: "toms",
    data: { siteId, audience: "toms" },
  };
}

async function staffPush(
  siteId: string,
  title: string,
  body: string,
  eventType: string
): Promise<void> {
  const payload = staffLinkPayload(
    siteId,
    title,
    body,
    eventType
  );
  try {
    if (pushSenderForTest) {
      await pushSenderForTest(payload);
      return;
    }
    await sendWebPush(payload);
  } catch (err) {
    console.error(
      "[device-health] link push",
      err instanceof Error ? err.message : err
    );
  }
}

export async function applyDeviceHealthV1(input: {
  siteId: string;
  uptimeSec?: unknown;
  resetReason?: unknown;
  doLimitCuts?: unknown;
  disconnectSec?: unknown;
  nowMs?: number;
}): Promise<DeviceHealthApplyResultV1> {
  const nowMs = input.nowMs ?? Date.now();
  let noted: ReturnType<typeof noteDeviceHealthV1> | null = null;
  try {
    noted = noteDeviceHealthV1(input);
  } catch (err) {
    console.error(
      "[device-health] note",
      err instanceof Error ? err.message : err
    );
  }
  if (noted?.stored) {
    for (const cut of noted.newCuts) {
      const limit =
        cut.limitSec == null ? "上限" : `${cut.limitSec}秒`;
      try {
        recordSystemLogV1({
          siteId: input.siteId,
          category: "rp2350_comm",
          message: `DO${cut.ch} を連続${limit}で遮断`,
        });
      } catch (err) {
        console.error(
          "[device-health] cut log",
          err instanceof Error ? err.message : err
        );
      }
    }
    if (noted.staffAlert) {
      try {
        recordSystemLogV1({
          siteId: input.siteId,
          category: "rp2350_comm",
          message: noted.staffAlert,
        });
      } catch {
        /* ログ失敗でも心拍は続ける */
      }
      try {
        await sendWebPush({
          title: noted.staffAlert,
          body: "社内画面の連続稼働と起動理由を確認してください。",
          eventType: "ops_wdt_frequent",
          deviceId: input.siteId,
          url: "/app/security",
          audience: "toms",
        });
      } catch (err) {
        console.error(
          "[device-health] staff push",
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  const maintenance = isMaintenanceActiveV1(input.siteId, nowMs);
  let stamps = {
    lastLanFlapPushMs: null as number | null,
    lastShortRebootPushMs: null as number | null,
  };
  try {
    stamps = readStaffLinkPushV1(input.siteId);
  } catch {
    /* 間隔が読めなくても履歴は残す */
  }
  const name = opsSiteDisplayNameV1(input.siteId);
  const uptimeSec = parseUptimeSecV1(input.uptimeSec);
  const disconnectSec = parseDisconnectSecV1(input.disconnectSec);
  const lanFlap = planLanFlapV1({
    disconnectSec,
    maintenance,
    lastPushAtMs: stamps.lastLanFlapPushMs,
    nowMs,
    siteName: name,
    uptimeSec,
  });
  const rebootNote: ShortRebootNoteV1 | null =
    noted?.shortReboot ?? null;
  const shortReboot = planShortRebootV1({
    detected: !!rebootNote,
    resetLabel: rebootNote?.resetLabel || "未取得",
    ota:
      !!rebootNote &&
      (rebootNote.ota ||
        isOtaResetV1(input.resetReason, rebootNote.resetReason)),
    maintenance,
    lastPushAtMs: stamps.lastShortRebootPushMs,
    nowMs,
    siteName: name,
    prevUptimeSec: rebootNote?.prevUptimeSec ?? null,
    uptimeSec: rebootNote?.uptimeSec ?? uptimeSec,
    prevSeenAtMs: rebootNote?.prevSeenAtMs ?? null,
  });
  if (lanFlap.record) {
    staffLog(input.siteId, lanFlap.message, {
      kind: "lan_flap",
      disconnectSec,
      title: lanFlap.title,
      body: lanFlap.body,
      uptimeSec,
      push: lanFlap.push,
      reason: lanFlap.reason,
    });
    if (lanFlap.push) {
      try {
        markStaffLinkPushV1(input.siteId, "lan", nowMs);
      } catch {
        /* 間隔の保存失敗でも通知は試す */
      }
      await staffPush(
        input.siteId,
        lanFlap.title,
        lanFlap.body,
        "lan_flap"
      );
    }
  }
  if (shortReboot.record) {
    staffLog(input.siteId, shortReboot.message, {
      kind: "short_reboot",
      resetReason: rebootNote?.resetReason ?? null,
      resetLabel: rebootNote?.resetLabel ?? null,
      prevUptimeSec: rebootNote?.prevUptimeSec ?? null,
      uptimeSec: rebootNote?.uptimeSec ?? null,
      prevSeenAtMs: rebootNote?.prevSeenAtMs ?? null,
      title: shortReboot.title,
      body: shortReboot.body,
      push: shortReboot.push,
      reason: shortReboot.reason,
    });
    if (shortReboot.push) {
      try {
        markStaffLinkPushV1(input.siteId, "reboot", nowMs);
      } catch {
        /* 間隔の保存失敗でも通知は試す */
      }
      await staffPush(
        input.siteId,
        shortReboot.title,
        shortReboot.body,
        "short_reboot"
      );
    }
  }
  return { lanFlap, shortReboot };
}
