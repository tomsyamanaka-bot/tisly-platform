import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHATTER_CUSTOMER_BADGE_V1,
  CHATTER_STAFF_BADGE_V1,
  CHATTER_STAFF_LOG_V1,
  CHATTER_STAFF_TITLE_V1,
  chatterProtectBlocksCustomerPushV1,
  chatterProtectViewV1,
  chatterStaffBodyV1,
  ingestChatterProtectV1,
  resetChatterProtectForTestV1,
} from "../src/home/home-chatter-protect-v1.js";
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
