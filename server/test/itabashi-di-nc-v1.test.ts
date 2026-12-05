process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-itabashi-di-nc-v1";
process.env.TISLY_DB_PATH = "./data/test-itabashi-di-nc-v1.db";
process.env.RATE_LIMIT_PROVIDER = "memory";

import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

const { closeDatabase } = await import("../src/db/database.js");
const {
  findSecuritySiteV1,
  SECURITY_FLOOR_ITABASHI_LIVE_SITE_ID_V1,
  SECURITY_FLOOR_TOYOSHIMA_SITE_ID_V1,
} = await import("../src/security-floor/security-floor-sites-v1.js");
const {
  processHomeSecurityEventV1,
  processHomeSecurityInputChangesV1,
  resetHomeSecurityNotifyStateV1,
} = await import("../src/home/home-security-notify-v1.js");
const {
  getHomeSecurityRulesV1,
  updateHomeSecurityRulesV1,
} = await import("../src/home/home-security-rules-v1.js");
const { armItabashiLiveDiSensorLightsV1 } = await import(
  "../src/home/home-security-light-v1.js"
);
const { getRemoteTestStatus, resetRemoteTestState } = await import(
  "../src/remote-test/remote-test-state.js"
);
const { HOME_ITABASHI_LIVE_SITE_ID_V1 } = await import(
  "../src/home/home-sites-v1.js"
);
const { resetOpsSafetyForTestV1 } = await import(
  "../src/home/home-ops-safety-v1.js"
);
const { resetChatterProtectForTestV1 } = await import(
  "../src/home/home-chatter-protect-v1.js"
);

function jstDate(hour: number, minute: number): Date {
  return new Date(Date.UTC(2026, 11, 5, hour - 9, minute, 0));
}

describe("itabashi DI1/DI2 NC", () => {
  after(() => {
    resetHomeSecurityNotifyStateV1();
    resetRemoteTestState();
    closeDatabase();
  });

  it("keeps Toyoshima NC and marks Itabashi parking and garage NC", () => {
    const itabashi = findSecuritySiteV1(
      SECURITY_FLOOR_ITABASHI_LIVE_SITE_ID_V1
    );
    const park = itabashi.sensors.find((s) => s.id === "my-di1-park");
    const garage = itabashi.sensors.find((s) => s.id === "my-di2-garage");
    assert.equal(park?.contactType, "NC");
    assert.equal(garage?.contactType, "NC");
    const toyoshima = findSecuritySiteV1(
      SECURITY_FLOOR_TOYOSHIMA_SITE_ID_V1
    );
    const far = toyoshima.sensors.find((s) => s.id === "tm-main-di1");
    const near = toyoshima.sensors.find((s) => s.id === "tm-main-di2");
    assert.equal(far?.contactType, "NC");
    assert.equal(near?.contactType, "NC");
  });

  it("fires /event push and night lights when the logical input rises", async () => {
    resetChatterProtectForTestV1();
    resetOpsSafetyForTestV1();
    resetHomeSecurityNotifyStateV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
    resetRemoteTestState();
    updateHomeSecurityRulesV1(HOME_ITABASHI_LIVE_SITE_ID_V1, {
      guardMode: "always",
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
      securityPausedUntil: null,
      forceRelayTest: false,
      notifyDi1Mode: "critical",
      notifyDi2Mode: "critical",
      notifyStagedMode: "critical",
    });
    const night = armItabashiLiveDiSensorLightsV1({
      siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      di: 1,
      pattern: "pattern_a",
      at: jstDate(22, 0),
    });
    assert.equal(night.queued, true);
    assert.match(String(night.command), /^sensor_pulse_A_\d+$/);

    resetOpsSafetyForTestV1();
    resetHomeSecurityNotifyStateV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
    const event = await processHomeSecurityEventV1({
      siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      di: 1,
    });
    assert.equal(event.pattern, "pattern_a");
    assert.equal(event.pushSent, true);

    resetOpsSafetyForTestV1();
    resetHomeSecurityNotifyStateV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
    const garage = await processHomeSecurityEventV1({
      siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
      di: 2,
    });
    assert.equal(garage.pushSent, true);

    resetRemoteTestState();
    resetOpsSafetyForTestV1();
    updateHomeSecurityRulesV1(HOME_ITABASHI_LIVE_SITE_ID_V1, {
      scheduleStart: "00:00",
      scheduleEnd: "23:59",
    });
    const rules = getHomeSecurityRulesV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
    assert.equal(rules.scheduleStart, "00:00");
    await processHomeSecurityInputChangesV1(HOME_ITABASHI_LIVE_SITE_ID_V1, [
      { input: 1, from: "off", to: "on" },
    ]);
    assert.match(
      String(getRemoteTestStatus().pendingCommand),
      /^sensor_pulse_A_\d+$/
    );
  });
});
