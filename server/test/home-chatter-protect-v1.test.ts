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
  useChatterProtectFileForTestV1,
} from "../src/home/home-chatter-protect-v1.js";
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
    assert.equal(cleared.active, false);

    const next = ingestChatterProtectV1({
      siteId: SITE,
      di: 1,
      sensorName: "赤外線ビーム（遠）",
      phase: "enter",
      nowMs: T0 + 3000,
    });
    assert.ok(next.staffPush);
    assert.equal(next.customerPush, false);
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

  it("clears an old flag when uptime drops and DI is normal", () => {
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
    assert.deepEqual(reboot.cleared, [1]);
    assert.equal(chatterProtectViewV1(SITE).active, false);
    assert.equal(
      chatterProtectViewV1("HOME-JP-ITABASHI-LIVE").active,
      true
    );
  });

  it("clears on a fresh power-on when DI is already normal", () => {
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
    assert.equal(chatterProtectViewV1(SITE).active, false);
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
});
