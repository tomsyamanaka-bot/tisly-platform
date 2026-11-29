import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  noteDeviceHealthV1,
  resetDeviceHealthForTestV1,
} from "../src/home/home-device-health-v1.js";
import {
  applyDeviceHealthV1,
  setDeviceHealthPushForTestV1,
} from "../src/home/home-device-health-apply-v1.js";
import { resetOpsSafetyForTestV1 } from "../src/home/home-ops-safety-v1.js";
import {
  formatDisconnectSpanJaV1,
  formatWatchSpanJaV1,
  LAN_FLAP_HISTORY_SEC_V1,
  LAN_FLAP_PUSH_SEC_V1,
  LINK_WATCH_PUSH_COOLDOWN_MS_V1,
  planLanFlapV1,
  planShortRebootV1,
} from "../src/home/home-link-watch-v1.js";

const SITE = "HOME-JP-TOYOSHIMA";
const NOW = Date.parse("2026-11-29T01:00:00.000Z");

describe("LAN flap staff plan", () => {
  it("records 10 seconds and pushes only at 30", () => {
    assert.equal(LAN_FLAP_HISTORY_SEC_V1, 10);
    assert.equal(LAN_FLAP_PUSH_SEC_V1, 30);
    const short = planLanFlapV1({
      disconnectSec: 9,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(short.record, false);
    assert.equal(short.push, false);

    const history = planLanFlapV1({
      disconnectSec: 10,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(history.record, true);
    assert.equal(history.push, false);
    assert.equal(
      history.title,
      "【LAN瞬断】現場（切断10秒）"
    );
    assert.match(history.body, /11\/29 10:00に自動復帰しました/);
    assert.match(history.message, /切断10秒/);

    const almost = planLanFlapV1({
      disconnectSec: 29,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(almost.push, false);
    assert.match(almost.title, /切断29秒/);
    assert.match(almost.message, /切断29秒/);

    const push = planLanFlapV1({
      disconnectSec: 30,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(push.push, true);
    assert.equal(push.reason, "push");
    assert.equal(push.title, "【LAN瞬断】現場（切断30秒）");
    assert.match(push.body, /自動復帰しました/);
    assert.match(push.message, /切断30秒/);
  });

  it("cools down for 15 minutes and stays quiet in maintenance", () => {
    const cooled = planLanFlapV1({
      disconnectSec: 40,
      maintenance: false,
      lastPushAtMs: NOW - 60_000,
      nowMs: NOW,
    });
    assert.equal(cooled.record, true);
    assert.equal(cooled.push, false);
    assert.equal(cooled.reason, "cooldown");

    const later = planLanFlapV1({
      disconnectSec: 40,
      maintenance: false,
      lastPushAtMs: NOW - LINK_WATCH_PUSH_COOLDOWN_MS_V1,
      nowMs: NOW,
    });
    assert.equal(later.push, true);

    const work = planLanFlapV1({
      disconnectSec: 90,
      maintenance: true,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(work.record, true);
    assert.equal(work.push, false);
    assert.equal(work.reason, "maintenance");
  });
});

describe("short reboot inside five minutes", () => {
  it("detects an uptime drop and skips the first beat", () => {
    resetDeviceHealthForTestV1();
    const first = noteDeviceHealthV1({
      siteId: SITE,
      uptimeSec: 300,
      resetReason: "PWRON",
      nowMs: NOW,
    });
    assert.equal(first.shortReboot, null);

    const again = noteDeviceHealthV1({
      siteId: SITE,
      uptimeSec: 301,
      resetReason: "PWRON",
      nowMs: NOW + 60_000,
    });
    assert.equal(again.shortReboot, null);

    const reboot = noteDeviceHealthV1({
      siteId: SITE,
      uptimeSec: 20,
      resetReason: "WDT",
      nowMs: NOW + 120_000,
    });
    assert.ok(reboot.shortReboot);
    assert.equal(reboot.shortReboot?.ota, false);
    assert.match(reboot.shortReboot?.resetLabel || "", /WDT/);
    assert.equal(reboot.shortReboot?.prevUptimeSec, 301);
    assert.equal(reboot.shortReboot?.prevSeenAtMs, NOW + 60_000);

    const jitter = noteDeviceHealthV1({
      siteId: SITE,
      uptimeSec: 16,
      resetReason: "WDT",
      nowMs: NOW + 180_000,
    });
    assert.equal(jitter.shortReboot, null);
  });

  it("records OTA without push and suppresses maintenance", () => {
    const ota = planShortRebootV1({
      detected: true,
      resetLabel: "OTA更新",
      ota: true,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(ota.record, true);
    assert.equal(ota.push, false);
    assert.equal(ota.title, "【再起動】現場（OTA更新）");
    assert.match(ota.message, /OTA更新/);
    assert.match(ota.body, /直前稼働:/);

    const wdt = planShortRebootV1({
      detected: true,
      resetLabel: "WDT自動復旧",
      ota: false,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(wdt.push, true);
    assert.equal(wdt.title, "【再起動】現場（WDT自動復旧）");
    assert.match(wdt.message, /WDT自動復旧/);
    assert.match(wdt.body, /直前稼働:/);

    const work = planShortRebootV1({
      detected: true,
      resetLabel: "通常電源投入",
      ota: false,
      maintenance: true,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(work.record, true);
    assert.equal(work.push, false);
    assert.equal(work.reason, "maintenance");

    const quiet = planShortRebootV1({
      detected: false,
      resetLabel: "通常電源投入",
      ota: false,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(quiet.record, false);
    assert.equal(quiet.title, "");
    assert.equal(quiet.body, "");
  });
});

describe("lock screen copy for staff", () => {
  it("formats uptime, gap, and disconnect for the lock screen", () => {
    assert.equal(formatWatchSpanJaV1(300), "5分");
    assert.equal(formatWatchSpanJaV1(2 * 3600 + 15 * 60), "2時間15分");
    assert.equal(formatWatchSpanJaV1(86400 + 3 * 3600), "1日3時間");
    assert.equal(formatWatchSpanJaV1(12), "12秒");
    assert.equal(formatDisconnectSpanJaV1(30), "30秒");
    assert.equal(formatDisconnectSpanJaV1(72), "1分12秒");
    assert.equal(formatDisconnectSpanJaV1(60), "1分");

    const reboot = planShortRebootV1({
      detected: true,
      resetLabel: "通常電源投入",
      ota: false,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW + 125_000,
      siteName: "豊島邸",
      prevUptimeSec: 86400 + 3 * 3600,
      uptimeSec: 12,
      prevSeenAtMs: NOW,
    });
    assert.equal(reboot.push, true);
    assert.equal(reboot.title, "【再起動】豊島邸（電源投入）");
    assert.equal(
      reboot.body,
      "直前稼働: 1日3時間 → 12秒 / 前回受信から約2分後に復帰（11/29 10:02）"
    );
    assert.match(reboot.message, /電源投入/);
    assert.match(reboot.message, /1日3時間/);
    assert.match(reboot.message, /前回受信から約2分後に復帰/);

    const wdt = planShortRebootV1({
      detected: true,
      resetLabel: "WDT自動復旧",
      ota: false,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
      siteName: "豊島邸",
      prevUptimeSec: 300,
      uptimeSec: 20,
      prevSeenAtMs: NOW - 120_000,
    });
    assert.equal(wdt.title, "【再起動】豊島邸（WDT自動復旧）");
    assert.match(wdt.body, /直前稼働: 5分 → 20秒/);
    assert.match(wdt.body, /前回受信から約2分後に復帰/);

    const flap = planLanFlapV1({
      disconnectSec: 72,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
      siteName: "豊島邸",
      uptimeSec: 2 * 3600 + 15 * 60,
    });
    assert.equal(flap.push, true);
    assert.equal(flap.title, "【LAN瞬断】豊島邸（切断1分12秒）");
    assert.equal(
      flap.body,
      "11/29 10:00に自動復帰しました（連続稼働: 2時間15分）"
    );
    assert.match(flap.message, /切断1分12秒/);
    assert.match(flap.message, /2時間15分/);
  });

  it("pushes staff only and keeps the same words in history", async () => {
    resetDeviceHealthForTestV1();
    resetOpsSafetyForTestV1();
    const calls: Array<{
      title: string;
      body: string;
      url: string;
      audience: string;
      data: { audience: string };
    }> = [];
    setDeviceHealthPushForTestV1(async (payload) => {
      calls.push(payload);
    });
    try {
      const flap = await applyDeviceHealthV1({
        siteId: SITE,
        uptimeSec: 2 * 3600 + 15 * 60,
        resetReason: "PWRON",
        disconnectSec: 72,
        nowMs: NOW,
      });
      assert.equal(flap.lanFlap.push, true);
      assert.equal(flap.lanFlap.record, true);
      assert.match(flap.lanFlap.message, /切断1分12秒/);
      assert.match(flap.lanFlap.message, /連続稼働: 2時間15分/);
      assert.equal(flap.shortReboot.record, false);

      const quiet = await applyDeviceHealthV1({
        siteId: SITE,
        uptimeSec: 2 * 3600 + 16 * 60,
        disconnectSec: 10,
        nowMs: NOW + 60_000,
      });
      assert.equal(quiet.lanFlap.record, true);
      assert.equal(quiet.lanFlap.push, false);
      assert.match(quiet.lanFlap.message, /切断10秒/);

      const reboot = await applyDeviceHealthV1({
        siteId: SITE,
        uptimeSec: 12,
        resetReason: "WDT",
        nowMs: NOW + 180_000,
      });
      assert.equal(reboot.shortReboot.push, true);
      assert.equal(
        reboot.shortReboot.title,
        "【再起動】豊島邸（WDT自動復旧）"
      );
      assert.match(reboot.shortReboot.body, /直前稼働: 2時間16分 → 12秒/);
      assert.match(reboot.shortReboot.body, /前回受信から約/);
      assert.match(reboot.shortReboot.message, /WDT自動復旧/);
      assert.match(reboot.shortReboot.message, /直前稼働:/);

      const ota = await applyDeviceHealthV1({
        siteId: SITE,
        uptimeSec: 0,
        resetReason: "OTA",
        nowMs: NOW + 240_000,
      });
      assert.equal(ota.shortReboot.record, true);
      assert.equal(ota.shortReboot.push, false);
      assert.match(ota.shortReboot.message, /OTA更新/);
      assert.match(ota.shortReboot.message, /直前稼働:/);

      assert.equal(calls.length, 2);
      for (const call of calls) {
        assert.equal(call.audience, "toms");
        assert.equal(call.data.audience, "toms");
        assert.equal(call.url, "/app/security");
        assert.doesNotMatch(call.url, /customer/);
        assert.notEqual(call.audience, "customer");
      }
      assert.equal(
        calls.some((call) => call.audience === "customer"),
        false
      );
      assert.match(calls[0].title, /^【LAN瞬断】豊島邸（切断1分12秒）$/);
      assert.match(calls[0].body, /連続稼働: 2時間15分/);
      assert.match(calls[1].title, /^【再起動】豊島邸（WDT自動復旧）$/);
      assert.match(calls[1].body, /直前稼働:/);
      assert.match(calls[1].body, /前回受信から約/);
    } finally {
      setDeviceHealthPushForTestV1(null);
    }
  });
});
