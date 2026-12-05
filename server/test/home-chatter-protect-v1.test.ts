process.env.NODE_ENV = "test";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  CHATTER_BOOT_MASK_MS_V1,
  CHATTER_CUSTOMER_BADGE_V1,
  CHATTER_ESCALATION_TITLE_V1,
  CHATTER_RECOVER_MS_V1,
  CHATTER_RELEASE_BLOCK_V1,
  CHATTER_STAFF_BADGE_V1,
  CHATTER_STAFF_LOG_V1,
  CHATTER_STAFF_TITLE_V1,
  CHATTER_STAGE_HOLD_MS_V1,
  CHATTER_STAGE_RESET_MS_V1,
  chatterProtectBlocksCustomerPushV1,
  chatterProtectViewV1,
  chatterReleaseBlockedReasonV1,
  chatterStaffBodyV1,
  ingestChatterProtectV1,
  markChatterBootMaskV1,
  observeChatterProtectSampleV1,
  reconcileChatterProtectV1,
  releaseChatterProtectForSiteV1,
  resetChatterProtectForTestV1,
  setItabashiReportedFirmwareForTestV1,
  useChatterProtectFileForTestV1,
} from "../src/home/home-chatter-protect-v1.js";
import {
  applyChatterProtectV1,
  setChatterProtectPushForTestV1,
} from "../src/home/home-chatter-protect-apply-v1.js";
import { resetDeviceHealthForTestV1 } from "../src/home/home-device-health-v1.js";
import { applySensorPushGateV1 } from "../src/home/home-ops-safety-apply-v1.js";
import { resetOpsSafetyForTestV1 } from "../src/home/home-ops-safety-v1.js";
import {
  decideStaffNotifyV1,
  resetStaffNotifyPolicyForTestV1,
} from "../src/notification/staff-notify-policy-v1.js";
import {
  chatterProtectHistoryLabelV1,
  chatterProtectHistoryVisibleV1,
} from "../src/security-floor/security-history-v1.js";

const SITE = "HOME-JP-TOYOSHIMA";
const T0 = Date.parse("2026-11-30T03:00:00.000Z");

describe("chatter protect staff routing", () => {
  it("sends one staff push and never a customer push", () => {
    resetChatterProtectForTestV1();
    const first = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      sensorName: "赤外線ビーム（遠）",
      phase: "enter",
      reason: "chatter",
      nowMs: T0,
    });
    assert.equal(first.customerPush, false);
    assert.equal(first.staffPush?.audience, "toms");
    assert.equal(first.staffPush?.eventType, "ops_chatter_protect");
    assert.equal(first.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    assert.equal(first.staffPush?.logMessage, CHATTER_STAFF_LOG_V1);
    assert.equal(
      first.staffPush?.body,
      chatterStaffBodyV1("豊島邸", "赤外線ビーム（遠）")
    );
    assert.equal(
      first.staffPush?.body,
      "豊島邸 の 赤外線ビーム（遠） で連続チャタリングを検知しました。現在サイレント退避中です。お客様への先回り連絡・点検をご検討ください。"
    );

    const again = ingestChatterProtectV1({
      siteId: "SEC-JP-TOYOSHIMA-001",
      di: 1,
      phase: "enter",
      nowMs: T0 + 1000,
    });
    assert.equal(again.staffPush, null);
    assert.equal(again.customerPush, false);

    const view = chatterProtectViewV1(SITE);
    assert.equal(view.active, true);
    assert.equal(view.staffBadge, CHATTER_STAFF_BADGE_V1);
    assert.equal(view.customerBadge, CHATTER_CUSTOMER_BADGE_V1);
    assert.equal(view.logLabel, "🔧 要メンテナンス（自動保護発動中）");

    const cleared = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "clear",
      nowMs: T0 + 2000,
    });
    assert.equal(cleared.staffPush, null);
    assert.equal(cleared.active, true);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階1\/3/);

    const next = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      sensorName: "赤外線ビーム（遠）",
      phase: "enter",
      nowMs: T0 + 3000,
    });
    assert.equal(next.staffPush, null);
    assert.equal(next.customerPush, false);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階1\/3/);

    reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: T0 + CHATTER_RECOVER_MS_V1,
      levels: { 1: false },
    });
    assert.equal(chatterProtectViewV1(SITE).active, false);
    const later = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      sensorName: "赤外線ビーム（遠）",
      phase: "enter",
      nowMs: T0 + CHATTER_RECOVER_MS_V1 + 1000,
    });
    assert.ok(later.staffPush);
    assert.equal(later.customerPush, false);
  });

  it("keeps the staff title and hides the log from customers", () => {
    resetStaffNotifyPolicyForTestV1();
    const plan = decideStaffNotifyV1({
      siteId: SITE,
      eventType: "ops_chatter_protect",
      title: CHATTER_STAFF_TITLE_V1,
      nowMs: T0,
      maintenanceActive: false,
    });
    assert.equal(plan.eventClass, "critical_maintenance");
    assert.equal(plan.title, CHATTER_STAFF_TITLE_V1);
    assert.equal(
      chatterProtectHistoryVisibleV1({ kind: "chatter_protect" }, "customer"),
      false
    );
    assert.equal(
      chatterProtectHistoryVisibleV1({ kind: "chatter_protect" }, "staff"),
      true
    );
    assert.equal(
      chatterProtectHistoryLabelV1(
        { kind: "chatter_protect" },
        "センサー"
      ),
      "🔧 要メンテナンス（自動保護発動中）"
    );
  });

  it("stops the customer sensor push while that input is protected", async () => {
    resetChatterProtectForTestV1();
    resetOpsSafetyForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 2,
      sensorName: "赤外線ビーム（近）",
      phase: "enter",
      nowMs: T0,
    });
    assert.equal(chatterProtectBlocksCustomerPushV1(SITE, 2), true);
    assert.equal(chatterProtectBlocksCustomerPushV1(SITE, 1), false);
    const gate = await applySensorPushGateV1({
      siteId: SITE,
      di: 2,
      nowMs: T0,
    });
    assert.equal(gate.allowCustomerPush, false);
  });
});

describe("chatter protect auto release", () => {
  const normal = { 1: false, 2: false };

  it("clears after the first-stage hold on status reconcile", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      sensorName: "赤外線ビーム（遠）",
      phase: "enter",
      nowMs: T0,
    });
    ingestChatterProtectV1({
      siteId: "HOME-JP-ITABASHI-LIVE",
      di: 1,
      sensorName: "駐車場センサー",
      phase: "enter",
      nowMs: T0,
    });
    const early = reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: T0 + CHATTER_RECOVER_MS_V1 - 1,
      levels: normal,
    });
    assert.deepEqual(early.cleared, []);
    assert.equal(chatterProtectViewV1(SITE).active, true);

    const due = reconcileChatterProtectV1({
      siteId: "SEC-JP-TOYOSHIMA-001",
      nowMs: T0 + CHATTER_RECOVER_MS_V1,
      levels: normal,
    });
    assert.deepEqual(due.cleared, [1]);
    assert.equal(chatterProtectViewV1(SITE).active, false);
    assert.equal(chatterProtectBlocksCustomerPushV1(SITE, 1), false);
    assert.equal(
      chatterProtectViewV1("HOME-JP-ITABASHI-LIVE").active,
      true
    );
  });

  it("clears when the hold ends even if the input stays on", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 2,
      phase: "enter",
      nowMs: T0,
    });
    ingestChatterProtectV1({
      siteId: SITE,
      di: 2,
      phase: "enter",
      nowMs: T0 + CHATTER_RECOVER_MS_V1 - 1000,
    });
    const due = reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: T0 + CHATTER_RECOVER_MS_V1,
      levels: { 2: true },
    });
    assert.deepEqual(due.cleared, [2]);
    assert.equal(chatterProtectViewV1(SITE).active, false);
  });

  it("keeps the hold when uptime drops and DI is normal", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0,
    });
    ingestChatterProtectV1({
      siteId: "HOME-JP-ITABASHI-LIVE",
      di: 2,
      phase: "enter",
      nowMs: T0,
    });
    const first = observeChatterProtectSampleV1({
      siteId: SITE,
      nowMs: T0 + 1000,
      uptimeSec: 900,
      resetReason: "PWRON",
      levels: normal,
    });
    assert.equal(first.restarted, false);
    assert.equal(chatterProtectViewV1(SITE).active, true);
    const reboot = observeChatterProtectSampleV1({
      siteId: "TOYOSHIMA001",
      nowMs: T0 + 2000,
      uptimeSec: 20,
      resetReason: "PWRON",
      levels: { 1: false },
    });
    assert.equal(reboot.restarted, true);
    assert.deepEqual(reboot.cleared, []);
    assert.equal(chatterProtectViewV1(SITE).active, true);
    assert.equal(
      chatterProtectViewV1("HOME-JP-ITABASHI-LIVE").active,
      true
    );
    const again = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0 + 3000,
    });
    assert.equal(again.staffPush, null);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階1\/3/);
  });

  it("keeps the hold on a fresh power-on while DI is normal", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0,
    });
    const boot = observeChatterProtectSampleV1({
      siteId: SITE,
      nowMs: T0 + 5000,
      uptimeSec: 20,
      resetReason: "PWRON",
      levels: { 1: false },
    });
    assert.equal(boot.restarted, true);
    assert.equal(chatterProtectViewV1(SITE).active, true);
    const again = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0 + 6000,
    });
    assert.equal(again.staffPush, null);
  });

  it("does not clear on reboot while the input is detecting", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0,
    });
    observeChatterProtectSampleV1({
      siteId: SITE,
      nowMs: T0 + 1000,
      uptimeSec: 400,
      levels: { 1: true },
    });
    const reboot = observeChatterProtectSampleV1({
      siteId: SITE,
      nowMs: T0 + 2000,
      uptimeSec: 30,
      resetReason: "PWRON",
      levels: { 1: true },
    });
    assert.equal(reboot.restarted, true);
    assert.equal(chatterProtectViewV1(SITE).active, true);
  });

  it("writes the clear to the file and the memory copy together", () => {
    const file = path.join(
      os.tmpdir(),
      `tisly-chatter-${process.pid}.json`
    );
    try {
      useChatterProtectFileForTestV1(file);
      ingestChatterProtectV1({
        siteId: SITE,
        di: 1,
        phase: "enter",
        nowMs: T0,
      });
      const before = JSON.parse(fs.readFileSync(file, "utf8")) as {
        slots: Record<string, unknown>;
      };
      assert.ok(before.slots["HOME-JP-TOYOSHIMA:DI1"]);
      releaseChatterProtectForSiteV1(SITE);
      const after = JSON.parse(fs.readFileSync(file, "utf8")) as {
        slots: Record<string, unknown>;
      };
      assert.deepEqual(after.slots, {});
      assert.equal(chatterProtectViewV1(SITE).active, false);
    } finally {
      resetChatterProtectForTestV1();
      fs.rmSync(file, { force: true });
    }
  });

  it("shows the staff release control and hides it from customers", () => {
    const root = path.join(process.cwd(), "public");
    const staff = fs.readFileSync(
      path.join(root, "security-v1.html"),
      "utf8"
    );
    const customer = fs.readFileSync(
      path.join(root, "security-customer-v1.html"),
      "utf8"
    );
    const script = fs.readFileSync(
      path.join(root, "js/features/security/chatter-protect-badge-v1.js"),
      "utf8"
    );
    assert.match(staff, /sf-chatter-release/);
    assert.match(staff, /保護を今すぐ解除/);
    assert.doesNotMatch(customer, /sf-chatter-release/);
    assert.doesNotMatch(customer, /保護を今すぐ解除/);
    assert.match(script, /customerView\(\)/);
    assert.match(script, /button\.remove\(\)/);
    assert.match(script, /\/api\/home\/v1\/chatter-protect\/release/);
    assert.equal(
      chatterReleaseBlockedReasonV1({
        hasSession: true,
        scope: "customer",
        role: "owner",
        surface: "customer",
      }),
      CHATTER_RELEASE_BLOCK_V1
    );
    assert.equal(
      chatterReleaseBlockedReasonV1({
        hasSession: true,
        scope: "customer",
        role: "owner",
        surface: "staff",
      }),
      CHATTER_RELEASE_BLOCK_V1
    );
    assert.equal(
      chatterReleaseBlockedReasonV1({
        hasSession: false,
        scope: null,
        role: null,
        surface: "staff",
      }),
      CHATTER_RELEASE_BLOCK_V1
    );
    assert.equal(
      chatterReleaseBlockedReasonV1({
        hasSession: true,
        scope: "platform",
        role: "admin",
        surface: "staff",
      }),
      null
    );
  });

  it("ignores chatter inside the 15 second boot mask", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    observeChatterProtectSampleV1({
      siteId: SITE,
      nowMs: T0,
      uptimeSec: 5,
      resetReason: "PWRON",
      levels: { 1: false },
    });
    const masked = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0 + 1000,
    });
    assert.equal(masked.staffPush, null);
    assert.equal(chatterProtectViewV1(SITE).active, false);
    markChatterBootMaskV1("HOME-JP-ITABASHI-LIVE", T0);
    const shelly = ingestChatterProtectV1({
      siteId: "HOME-JP-ITABASHI-LIVE",
      di: 1,
      phase: "enter",
      nowMs: T0 + CHATTER_BOOT_MASK_MS_V1 - 1,
    });
    assert.equal(shelly.staffPush, null);
    const open = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0 + 20_000,
    });
    assert.ok(open.staffPush);
    assert.equal(chatterProtectViewV1(SITE).active, true);
  });

  it("backs off 5 then 15 then 60 minutes and resets after 30 quiet", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    const first = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0,
    });
    assert.equal(first.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階1\/3・5分/);
    reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: T0 + CHATTER_STAGE_HOLD_MS_V1[1],
      levels: { 1: false },
    });
    assert.equal(chatterProtectViewV1(SITE).active, false);

    const second = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0 + CHATTER_STAGE_HOLD_MS_V1[1] + 1000,
    });
    assert.equal(second.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階2\/3・15分/);
    const secondSince = T0 + CHATTER_STAGE_HOLD_MS_V1[1] + 1000;
    reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: secondSince + CHATTER_STAGE_HOLD_MS_V1[2] - 1,
      levels: { 1: false },
    });
    assert.equal(chatterProtectViewV1(SITE).active, true);
    reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: secondSince + CHATTER_STAGE_HOLD_MS_V1[2],
      levels: { 1: false },
    });
    assert.equal(chatterProtectViewV1(SITE).active, false);

    const thirdSince = secondSince + CHATTER_STAGE_HOLD_MS_V1[2] + 1000;
    const third = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: thirdSince,
    });
    assert.equal(third.staffPush?.title, CHATTER_ESCALATION_TITLE_V1);
    assert.match(String(third.staffPush?.body), /連続チャタリング（要点検）/);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階3\/3・60分/);
    const repeat = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: thirdSince + 1000,
    });
    assert.equal(repeat.staffPush, null);
    reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: thirdSince + CHATTER_STAGE_HOLD_MS_V1[3],
      levels: { 1: true },
    });
    assert.equal(chatterProtectViewV1(SITE).active, false);

    const resetAt = thirdSince + CHATTER_STAGE_HOLD_MS_V1[3] + CHATTER_STAGE_RESET_MS_V1;
    const again = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: resetAt,
    });
    assert.equal(again.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階1\/3・5分/);
  });

  it("manual release resets the stage count", () => {
    resetChatterProtectForTestV1();
    ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0,
    });
    reconcileChatterProtectV1({
      siteId: SITE,
      nowMs: T0 + CHATTER_STAGE_HOLD_MS_V1[1],
      levels: { 1: false },
    });
    releaseChatterProtectForSiteV1(SITE);
    const next = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      phase: "enter",
      nowMs: T0 + CHATTER_STAGE_HOLD_MS_V1[1] + 1000,
    });
    assert.equal(next.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    assert.match(chatterProtectViewV1(SITE).staffBadge, /段階1\/3/);
  });

  it("does not spam or raise the stage during an open hold", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    const first = ingestChatterProtectV1({
      siteId: "HOME-JP-ITABASHI-LIVE",
      di: 1,
      sensorName: "駐車場センサー",
      phase: "enter",
      reason: "stuck",
      nowMs: T0,
    });
    assert.equal(first.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    let extra = 0;
    for (const at of [60_000, 3 * 60_000, 4 * 60_000]) {
      const cleared = ingestChatterProtectV1({
        siteId: "TOMS001",
        di: 1,
        phase: "clear",
        nowMs: T0 + at,
      });
      const again = ingestChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        di: 1,
        phase: "enter",
        reason: "stuck",
        nowMs: T0 + at + 1000,
      });
      if (cleared.staffPush || again.staffPush) extra += 1;
    }
    observeChatterProtectSampleV1({
      siteId: "HOME-JP-ITABASHI-LIVE",
      nowMs: T0 + 4 * 60_000,
      uptimeSec: 15,
      resetReason: "PWRON",
      levels: { 1: false, 2: false },
    });
    assert.equal(extra, 0);
    assert.equal(chatterProtectViewV1("TOMS001").active, true);
    assert.match(
      chatterProtectViewV1("HOME-JP-ITABASHI-LIVE").staffBadge,
      /段階1\/3・5分/
    );
  });

  it("sends the 60 minute alert once across repeats, reboot, and reload", async () => {
    const file = path.join(
      os.tmpdir(),
      `tisly-chatter-once-${process.pid}.json`
    );
    const pushes: string[] = [];
    setChatterProtectPushForTestV1(async (push) => {
      pushes.push(push.title);
    });
    try {
      useChatterProtectFileForTestV1(file);
      resetDeviceHealthForTestV1();
      let cursor = T0;
      const arm = (di: number, name: string) =>
        applyChatterProtectV1({
          siteId: "HOME-JP-ITABASHI-LIVE",
          di,
          sensorName: name,
          phase: "enter",
          reason: "stuck",
          nowMs: cursor,
        });
      await arm(1, "駐車場センサー");
      cursor += CHATTER_STAGE_HOLD_MS_V1[1];
      reconcileChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        nowMs: cursor,
        levels: { 1: true },
      });
      cursor += 1000;
      await arm(1, "駐車場センサー");
      cursor += CHATTER_STAGE_HOLD_MS_V1[2];
      reconcileChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        nowMs: cursor,
        levels: { 1: true },
      });
      cursor += 1000;
      const third = await arm(1, "駐車場センサー");
      assert.equal(third.staffPush?.title, CHATTER_ESCALATION_TITLE_V1);
      assert.match(String(third.staffPush?.body), /60分停止します/);
      const saved = JSON.parse(fs.readFileSync(file, "utf8")) as {
        notices: Record<string, { lastAlertSentAt?: string; stage?: number }>;
      };
      const stamp =
        saved.notices["HOME-JP-ITABASHI-LIVE:DI1"]?.lastAlertSentAt;
      assert.ok(stamp);
      assert.equal(saved.notices["HOME-JP-ITABASHI-LIVE:DI1"]?.stage, 3);
      const second = await applyChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        di: 2,
        sensorName: "ガレージセンサー",
        phase: "enter",
        reason: "stuck",
        nowMs: cursor,
      });
      assert.equal(second.staffPush?.title, CHATTER_STAFF_TITLE_V1);
      const secondAgain = await applyChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        di: 2,
        phase: "enter",
        nowMs: cursor + 60_000,
      });
      assert.equal(secondAgain.staffPush, null);

      useChatterProtectFileForTestV1(file);
      for (const gap of [60_000, 3 * 60_000, 10 * 60_000]) {
        const at = cursor + gap;
        await applyChatterProtectV1({
          siteId: "TOMS001",
          di: 1,
          sensorName: "駐車場センサー",
          phase: "clear",
          nowMs: at,
        });
        const again = await applyChatterProtectV1({
          siteId: "HOME-JP-ITABASHI-LIVE",
          di: 1,
          sensorName: "駐車場センサー",
          phase: "enter",
          reason: "stuck",
          nowMs: at + 1500,
        });
        assert.equal(again.staffPush, null);
        observeChatterProtectSampleV1({
          siteId: "HOME-JP-ITABASHI-LIVE",
          nowMs: at + 2000,
          uptimeSec: 8,
          resetReason: "PWRON",
          levels: { 1: false },
        });
      }
      const reloaded = JSON.parse(fs.readFileSync(file, "utf8")) as {
        notices: Record<string, { lastAlertSentAt?: string; stage?: number }>;
        slots: Record<string, { stage?: number }>;
      };
      assert.equal(
        reloaded.notices["HOME-JP-ITABASHI-LIVE:DI1"]?.lastAlertSentAt,
        stamp
      );
      assert.equal(reloaded.slots["HOME-JP-ITABASHI-LIVE:DI1"]?.stage, 3);
      assert.equal(
        pushes.filter((title) => title === CHATTER_ESCALATION_TITLE_V1).length,
        1
      );
      assert.equal(chatterProtectViewV1("TOMS001").active, true);

      releaseChatterProtectForSiteV1("HOME-JP-ITABASHI-LIVE");
      const afterRelease = await applyChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        di: 1,
        phase: "enter",
        nowMs: cursor + 11 * 60_000,
      });
      assert.equal(afterRelease.staffPush?.title, CHATTER_STAFF_TITLE_V1);
      assert.match(chatterProtectViewV1("TOMS001").staffBadge, /段階1\/3/);
    } finally {
      setChatterProtectPushForTestV1(null);
      resetChatterProtectForTestV1();
      fs.rmSync(file, { force: true });
    }
  });

  it("does not arm protection from an idle heartbeat", () => {
    resetChatterProtectForTestV1();
    resetDeviceHealthForTestV1();
    observeChatterProtectSampleV1({
      siteId: "HOME-JP-ITABASHI-LIVE",
      nowMs: T0,
      uptimeSec: 4000,
      resetReason: "PWRON",
      levels: { 1: false, 2: false },
    });
    observeChatterProtectSampleV1({
      siteId: "HOME-JP-TOYOSHIMA",
      nowMs: T0,
      uptimeSec: 4000,
      resetReason: "PWRON",
      levels: { 1: false, 2: false },
    });
    observeChatterProtectSampleV1({
      siteId: "TOMS001",
      nowMs: T0 + 60_000,
      uptimeSec: 4060,
      resetReason: "PWRON",
      levels: { 1: true, 2: true },
    });
    assert.equal(chatterProtectViewV1("HOME-JP-ITABASHI-LIVE").active, false);
    assert.equal(chatterProtectViewV1("TOYOSHIMA001").active, false);
  });

  it("clears Itabashi stage 3 once and keeps Toyoshima", () => {
    const file = path.join(
      os.tmpdir(),
      `tisly-chatter-nc-reset-${process.pid}.json`
    );
    const stamp = "2026-12-05T01:00:00.000Z";
    const hold = "2026-12-05T02:00:00.000Z";
    const slot = (di: number, name: string) => ({
      di,
      sensorName: name,
      reason: "stuck",
      since: stamp,
      pushSent: true,
      stage: 3,
      holdMs: 60 * 60 * 1000,
    });
    const notice = {
      stage: 3,
      startedAt: stamp,
      holdUntil: hold,
      lastAlertSentAt: stamp,
      alertStage: 3,
    };
    fs.writeFileSync(
      file,
      JSON.stringify({
        slots: {
          "HOME-JP-ITABASHI-LIVE:DI1": slot(1, "駐車場センサー"),
          "HOME-JP-ITABASHI-LIVE:DI2": slot(2, "ガレージセンサー"),
          "HOME-JP-TOYOSHIMA:DI1": slot(1, "赤外線ビーム（遠）"),
        },
        notices: {
          "HOME-JP-ITABASHI-LIVE:DI1": notice,
          "HOME-JP-ITABASHI-LIVE:DI2": notice,
          "HOME-JP-TOYOSHIMA:DI1": notice,
        },
        stages: {
          "HOME-JP-ITABASHI-LIVE:DI1": { stage: 3, clearedAt: stamp },
          "HOME-JP-ITABASHI-LIVE:DI2": { stage: 3, clearedAt: stamp },
          "HOME-JP-TOYOSHIMA:DI1": { stage: 3, clearedAt: stamp },
        },
        levels: {
          "HOME-JP-ITABASHI-LIVE:DI1": { active: true, at: stamp },
        },
        boots: {},
      })
    );
    try {
      useChatterProtectFileForTestV1(file);
      assert.equal(chatterProtectViewV1("TOMS001").active, false);
      assert.equal(chatterProtectViewV1("TOYOSHIMA001").active, true);
      const saved = JSON.parse(fs.readFileSync(file, "utf8")) as {
        resets?: string[];
        notices: Record<string, { lastAlertSentAt?: string }>;
        stages: Record<string, { stage?: number }>;
        slots: Record<string, { stage?: number }>;
      };
      assert.equal(saved.notices["HOME-JP-ITABASHI-LIVE:DI1"], undefined);
      assert.equal(saved.notices["HOME-JP-ITABASHI-LIVE:DI2"], undefined);
      assert.equal(saved.stages["HOME-JP-ITABASHI-LIVE:DI1"], undefined);
      assert.equal(saved.slots["HOME-JP-ITABASHI-LIVE:DI1"], undefined);
      assert.equal(
        saved.notices["HOME-JP-TOYOSHIMA:DI1"]?.lastAlertSentAt,
        stamp
      );
      assert.equal(saved.slots["HOME-JP-TOYOSHIMA:DI1"]?.stage, 3);
      assert.ok(
        saved.resets?.includes("itabashi-di-nc-false-stuck-2026-12-05")
      );
      assert.ok(
        saved.resets?.includes(
          "itabashi-di-nc-false-stuck-rule14-2026-12-05"
        )
      );

      setItabashiReportedFirmwareForTestV1("1.6.18");
      const ignored = ingestChatterProtectV1({
        siteId: "TOMS001",
        di: 1,
        sensorName: "駐車場センサー",
        phase: "enter",
        reason: "stuck",
        nowMs: T0,
      });
      assert.equal(ignored.staffPush, null);
      assert.equal(chatterProtectViewV1("HOME-JP-ITABASHI-LIVE").active, false);
      assert.equal(chatterProtectViewV1("TOYOSHIMA001").active, true);

      setItabashiReportedFirmwareForTestV1("1.6.19");
      const real = ingestChatterProtectV1({
        siteId: "HOME-JP-ITABASHI-LIVE",
        di: 2,
        sensorName: "ガレージセンサー",
        phase: "enter",
        reason: "stuck",
        nowMs: T0,
      });
      assert.equal(real.staffPush?.title, CHATTER_STAFF_TITLE_V1);
      assert.equal(chatterProtectViewV1("TOMS001").active, true);
      useChatterProtectFileForTestV1(file);
      assert.equal(chatterProtectViewV1("TOMS001").active, true);
      assert.equal(chatterProtectViewV1("TOYOSHIMA001").active, true);
    } finally {
      setItabashiReportedFirmwareForTestV1(null);
      resetChatterProtectForTestV1();
      fs.rmSync(file, { force: true });
    }
  });
});
