import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  noteDeviceHealthV1,
  resetDeviceHealthForTestV1,
} from "../src/home/home-device-health-v1.js";
import {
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
    assert.equal(history.message, "LAN瞬断・復帰（切断：10秒）");

    const almost = planLanFlapV1({
      disconnectSec: 29,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(almost.push, false);
    assert.equal(almost.message, "LAN瞬断・復帰（切断：29秒）");

    const push = planLanFlapV1({
      disconnectSec: 30,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(push.push, true);
    assert.equal(push.reason, "push");
    assert.equal(push.message, "LAN瞬断・復帰（切断：30秒）");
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
    assert.equal(ota.message, "短時間再起動検知（理由：OTA更新）");

    const wdt = planShortRebootV1({
      detected: true,
      resetLabel: "WDT自動復旧",
      ota: false,
      maintenance: false,
      lastPushAtMs: null,
      nowMs: NOW,
    });
    assert.equal(wdt.push, true);
    assert.equal(wdt.message, "短時間再起動検知（理由：WDT自動復旧）");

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
  });
});
