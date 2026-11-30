import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../src/app.js";
import {
  applyToyoshimaBulkLightsV1,
  applyToyoshimaManualControlV1,
  buildToyoshimaSecurityDashboardV1,
  clearToyoshimaAlarmsV1,
  HOME_JP_TOYOSHIMA_SITE_ID_V1,
  formatToyoshimaJstStampV1,
  processToyoshimaSecurityEventV1,
  recordToyoshimaHeartbeatV1,
  recordToyoshimaModeChangeV1,
  shouldToyoshimaDriveSensorLightsV1,
  setToyoshimaNowForTestV1,
  setToyoshimaHeartbeatAtForTestV1,
  resetToyoshimaSecurityStateForTestV1,
  runToyoshimaHeartbeatWatchdogV1,
  SEC_JP_TOYOSHIMA_SITE_ID_V1,
  TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1,
  updateToyoshimaNotifyModeV1,
} from "../src/home/home-toyoshima-security-v1.js";
import {
  consumeOrWaitToyoshimaDeviceCommandV1,
  consumeToyoshimaDeviceCommandV1,
  queueToyoshimaDeviceCommandV1,
  resetToyoshimaDeviceCommandQueueForTestV1,
} from "../src/home/home-toyoshima-command-queue-v1.js";
import { findHomeSiteV1 } from "../src/home/home-sites-v1.js";
import {
  buildHomeSecurityFirmwareRulesV1,
  deliveredLightScheduleV1,
  getHomeSecurityRulesV1,
  isHomeScheduleWindowActiveV1,
  updateHomeSecurityRulesV1,
} from "../src/home/home-security-rules-v1.js";
import {
  buildAstroWindowV1,
  hmToMinutesV1,
} from "../src/home/astro-schedule-v1.js";
import { displayedLightWindowV1 } from "../public/js/features/security/light-schedule-window-v1.js";
import { listSystemLogsV1 } from "../src/home/home-system-log-v1.js";
import {
  findSecuritySiteV1,
  SECURITY_FLOOR_TOYOSHIMA_SITE_ID_V1,
} from "../src/security-floor/security-floor-sites-v1.js";

describe("toyoshima-security-v1", () => {
  afterEach(() => {
    resetToyoshimaSecurityStateForTestV1();
    resetToyoshimaDeviceCommandQueueForTestV1();
  });

  it("HOME site is registered at catalog tail", () => {
    const site = findHomeSiteV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    assert.equal(site.id, HOME_JP_TOYOSHIMA_SITE_ID_V1);
    assert.match(site.displayName, /豊島邸/);
    assert.equal(site.customerCode, "TOYOSHIMA001");
  });

  it("SEC site is registered with main and detached sensors", () => {
    const site = findSecuritySiteV1(SECURITY_FLOOR_TOYOSHIMA_SITE_ID_V1);
    assert.equal(site.id, SEC_JP_TOYOSHIMA_SITE_ID_V1);
    assert.equal(site.propertyId, HOME_JP_TOYOSHIMA_SITE_ID_V1);
    assert.ok(site.sensors.some((s) => s.id === "tm-main-di1"));
    assert.ok(site.sensors.some((s) => s.id === "tm-det-di2"));
  });

  it("dashboard exposes main and detached building cards", () => {
    const dash = buildToyoshimaSecurityDashboardV1(SEC_JP_TOYOSHIMA_SITE_ID_V1);
    assert.equal(dash.main.label, "母屋");
    assert.equal(dash.detached.label, "はなれ");
    assert.equal(dash.main.do.length, 3);
    assert.equal(dash.detached.di.length, 2);
    assert.ok(dash.debounceDi1Ms >= 20);
    assert.ok(Array.isArray(dash.notifySensors));
  });

  it("admin and customer dashboards read the same Toyoshima rules", () => {
    const before = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      lightingDurationSec: 77,
      scheduleStart: "19:30",
      scheduleEnd: "05:15",
      patliteThreatEnabled: false,
      securityMode: "two_stage_blink",
      flashEnabled: false,
    });
    try {
      const fromSecurityId = buildToyoshimaSecurityDashboardV1(
        SEC_JP_TOYOSHIMA_SITE_ID_V1
      );
      const fromHomeId = buildToyoshimaSecurityDashboardV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1
      );
      for (const dash of [fromSecurityId, fromHomeId]) {
        assert.equal(dash.lightingDurationSec, 77);
        assert.equal(dash.scheduleStart, "19:30");
        assert.equal(dash.scheduleEnd, "05:15");
        assert.equal(dash.patliteThreatEnabled, false);
        assert.equal(dash.securityMode, "two_stage_blink");
        assert.equal(dash.flashEnabled, false);
        assert.equal(dash.lightsScheduleLabel, "19:30〜05:15");
      }
    } finally {
      updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
        lightingDurationSec: before.lightingDurationSec,
        scheduleStart: before.scheduleStart,
        scheduleEnd: before.scheduleEnd,
        patliteThreatEnabled: before.patliteThreatEnabled,
        securityMode: before.securityMode,
        flashEnabled: before.flashEnabled,
      });
    }
  });

  it("security-rules PUT returns the shared Toyoshima dashboard", async () => {
    const before = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    const app = createApp();
    try {
      const res = await request(app)
        .put("/api/home/v1/security-rules")
        .send({
          siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
          actor: "customer-portal",
          lightingDurationSec: 66,
          scheduleStart: "18:10",
          scheduleEnd: "06:10",
          securityMode: "two_stage_blink",
        });
      assert.equal(res.status, 200);
      assert.equal(res.body.ok, true);
      assert.notEqual(res.body.reviewSandbox, true);
      assert.equal(res.body.dashboard.lightingDurationSec, 66);
      assert.equal(res.body.dashboard.scheduleStart, "18:10");
      assert.equal(res.body.dashboard.securityMode, "two_stage_blink");
      assert.equal(res.body.rules.lightingDurationSec, 66);
    } finally {
      updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
        lightingDurationSec: before.lightingDurationSec,
        scheduleStart: before.scheduleStart,
        scheduleEnd: before.scheduleEnd,
        patliteThreatEnabled: before.patliteThreatEnabled,
        securityMode: before.securityMode,
        flashEnabled: before.flashEnabled,
      });
    }
  });

  it("main beam event lights DO1/DO2 when schedule active", async () => {
    const result = await processToyoshimaSecurityEventV1({
      siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
      building: "main",
      di: 1,
    });
    assert.equal(result.ok, true);
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.di[0].state, "detecting");
    assert.ok(dash.timeline.some((t) => t.kind === "main_beam"));
  });

  it("detached road DI1 records timeline", async () => {
    await processToyoshimaSecurityEventV1({
      building: "detached",
      di: 1,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.ok(
      dash.timeline.some((t) => t.kind === "detached_road")
    );
  });

  it("manual DO toggle updates state", () => {
    const result = applyToyoshimaManualControlV1({
      building: "main",
      action: "do1_on",
    });
    assert.equal(result.ok, true);
    assert.equal(result.state.do[0].on, true);
  });

  it("patlite test starts blinking on detached DO2", () => {
    const result = applyToyoshimaManualControlV1({
      building: "detached",
      action: "patlite_test",
    });
    assert.equal(result.ok, true);
    assert.equal(result.state.do[1].blinking, true);
  });

  it("dashboard exposes comm health, alarm, and notify sensors", async () => {
    await recordToyoshimaHeartbeatV1({ building: "main" });
    await recordToyoshimaHeartbeatV1({ building: "detached" });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.ok(dash.commHealth);
    assert.match(dash.commHealth.onlineSummary, /オンライン/);
    assert.equal(dash.commHealth.uiOnline, true);
    assert.equal(dash.commHealth.isHardwareOnline, true);
    assert.ok(Array.isArray(dash.notifySensors));
    assert.equal(dash.notifySensors.length, 4);
    assert.equal(dash.alarm.active, false);
  });

  it("bulk lights and alarm clear work", async () => {
    await processToyoshimaSecurityEventV1({
      building: "detached",
      di: 1,
    });
    const dash1 = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash1.alarm.active, true);
    clearToyoshimaAlarmsV1();
    const dash2 = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash2.alarm.active, false);
    applyToyoshimaBulkLightsV1({ action: "on" });
    const dash3 = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash3.main.do[0].on, true);
    assert.equal(dash3.detached.do[0].on, true);
  });

  it("notify mode update persists", () => {
    updateToyoshimaNotifyModeV1({
      sensorId: "detached_road",
      mode: "silent",
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    const road = dash.notifySensors.find((s) => s.id === "detached_road");
    assert.equal(road?.mode, "silent");
    assert.match(road?.label || "", /外側・遠センサー検知/);
  });

  it("dashboard exposes patliteThreatEnabled for customer daily settings", () => {
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(typeof dash.patliteThreatEnabled, "boolean");
    assert.ok(
      dash.notifySensors.some((s) => s.label.includes("外側・遠センサー検知"))
    );
  });

  it("timed bulk lights auto-off is accepted", () => {
    const result = applyToyoshimaBulkLightsV1({
      action: "on",
      durationSec: 180,
    });
    assert.equal(result.ok, true);
    assert.equal(result.durationSec, 180);
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
  });

  it("heartbeat records and watchdog marks offline after grace", async () => {
    resetToyoshimaSecurityStateForTestV1();
    await recordToyoshimaHeartbeatV1({ building: "main", boardTemp: 36.4 });
    const dash1 = buildToyoshimaSecurityDashboardV1();
    assert.match(dash1.commHealth.onlineSummary, /オンライン/);
    assert.ok(dash1.commHealth.lastHeartbeatAt);
    assert.equal(dash1.commHealth.boardTempC, 36.4);
    assert.match(dash1.commHealth.boardTempLabel, /36\.4℃/);
    assert.match(dash1.commHealth.boardTempLabel, /正常/);
    assert.ok(dash1.lightingDurationSec >= 5);
    assert.ok(dash1.perimeterTimeoutSec >= 30);
    assert.equal(dash1.heartbeatWatchEnabled, true);

    const stale = new Date(
      Date.now() - TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1 - 1000
    ).toISOString();
    setToyoshimaHeartbeatAtForTestV1("main", stale);
    setToyoshimaHeartbeatAtForTestV1("detached", stale);
    await runToyoshimaHeartbeatWatchdogV1();
    const dash2 = buildToyoshimaSecurityDashboardV1();
    /* 5分30秒で途絶は記録する。画面の赤は11分未満では出さない */
    assert.equal(dash2.commHealth.uiOnline, true);
    assert.match(dash2.commHealth.onlineSummary, /オンライン/);
    assert.ok(dash2.timeline.some((t) => t.kind === "comm_loss"));
  });

  it("heartbeat watch OFF mutes push and shelly auto reboot", async () => {
    resetToyoshimaSecurityStateForTestV1();
    const { updateToyoshimaOpsConfigV1 } = await import(
      "../src/home/home-toyoshima-ops-config-v1.js"
    );
    updateToyoshimaOpsConfigV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      heartbeatWatchEnabled: false,
    });
    await recordToyoshimaHeartbeatV1({ building: "main", boardTemp: 36.0 });
    const stale = new Date(
      Date.now() - TOYOSHIMA_HEARTBEAT_OFFLINE_MS_V1 - 1000
    ).toISOString();
    setToyoshimaHeartbeatAtForTestV1("main", stale);
    setToyoshimaHeartbeatAtForTestV1("detached", stale);
    await runToyoshimaHeartbeatWatchdogV1();
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.heartbeatWatchEnabled, false);
    assert.equal(
      dash.timeline.some((t) => t.kind === "comm_loss"),
      false
    );
    updateToyoshimaOpsConfigV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      heartbeatWatchEnabled: true,
    });
  });

  it("heartbeat API marks ONLINE and updates JST label fields", async () => {
    resetToyoshimaSecurityStateForTestV1();
    await recordToyoshimaHeartbeatV1({
      building: "main",
      boardTemp: 35.0,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.match(dash.commHealth.onlineSummary, /オンライン/);
    assert.match(dash.commHealth.onlineSummary, /実機稼働中|主装置/);
    assert.ok(dash.commHealth.lastHeartbeatAt);
    assert.equal(dash.main.online, true);
    assert.match(dash.commHealth.boardTempLabel, /適温・正常|正常/);
  });

  it("stale offline recovers to ONLINE after both-building heartbeat", async () => {
    resetToyoshimaSecurityStateForTestV1();
    const stale = new Date(Date.now() - 665 * 1000).toISOString();
    setToyoshimaHeartbeatAtForTestV1("main", stale);
    setToyoshimaHeartbeatAtForTestV1("detached", stale);
    const offline = buildToyoshimaSecurityDashboardV1();
    assert.match(offline.commHealth.onlineSummary, /オフライン/);

    await recordToyoshimaHeartbeatV1({ building: "main" });
    await recordToyoshimaHeartbeatV1({ building: "detached" });
    const online = buildToyoshimaSecurityDashboardV1();
    assert.match(online.commHealth.onlineSummary, /オンライン/);
    assert.equal(online.main.online, true);
    assert.equal(online.detached.online, true);
    assert.ok(online.commHealth.lastHeartbeatAt);
  });

  it("null board temp shows monitoring label without fake value", () => {
    resetToyoshimaSecurityStateForTestV1();
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.commHealth.boardTempC, null);
    assert.match(dash.commHealth.boardTempLabel, /正常監視中/);
  });

  it("SOC heartbeat snapshot uses Toyoshima SSOT", async () => {
    resetToyoshimaSecurityStateForTestV1();
    const { getToyoshimaSocHeartbeatSnapshotV1 } = await import(
      "../src/home/home-toyoshima-security-v1.js"
    );
    await recordToyoshimaHeartbeatV1({ building: "main", boardTemp: 36.4 });
    const snap = getToyoshimaSocHeartbeatSnapshotV1();
    assert.equal(snap.deviceOnline, true);
    assert.equal(snap.boardTempC, 36.4);
    assert.ok(snap.lastHeartbeatAt);
  });

  it("heartbeat board_temp caution and overheat warning", async () => {
    resetToyoshimaSecurityStateForTestV1();
    await recordToyoshimaHeartbeatV1({ building: "main", boardTemp: 48.2 });
    const dashCaution = buildToyoshimaSecurityDashboardV1();
    assert.equal(dashCaution.commHealth.boardTempLevel, "caution");
    assert.match(dashCaution.commHealth.boardTempLabel, /注意/);

    await recordToyoshimaHeartbeatV1({ building: "main", boardTemp: 62.5 });
    const dashWarn = buildToyoshimaSecurityDashboardV1();
    assert.equal(dashWarn.commHealth.boardTempLevel, "warning");
    assert.match(dashWarn.commHealth.onlineSummary, /盤内高温警告/);
    assert.ok(dashWarn.timeline.some((t) => t.kind === "board_overheat"));
    assert.ok(dashWarn.alarm.active);
    assert.match(dashWarn.commHealth.customerBoardTempLabel, /警告/);
  });

  it("50C is TOMS-only and customer stays calm", async () => {
    resetToyoshimaSecurityStateForTestV1();
    await recordToyoshimaHeartbeatV1({ building: "main", boardTemp: 52.0 });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.commHealth.boardTempLevel, "caution");
    assert.equal(dash.commHealth.customerBoardTempLevel, "normal");
    assert.match(dash.commHealth.customerBoardTempLabel, /軽微な注意/);
    assert.equal(dash.alarm.active, false);
    assert.ok(dash.timeline.some((t) => t.kind === "board_temp_toms"));
    assert.ok(
      dash.timeline.some((t) => t.kind === "board_temp_toms" && t.audience === "toms")
    );
  });

  it("status SSOT uses lastHeartbeatAt only and 11min UI window", async () => {
    const { buildToyoshimaStatusSsotV1 } = await import(
      "../src/home/home-toyoshima-security-v1.js"
    );
    resetToyoshimaSecurityStateForTestV1();
    const empty = buildToyoshimaStatusSsotV1();
    assert.equal(empty.ssot, "toyoshima-commHealth");
    assert.equal(empty.uiOnline, false);
    assert.equal(empty.isHardwareOnline, false);
    assert.match(empty.customerOnline, /オフライン（通信途絶）/);
    assert.equal(empty.lastHeartbeatAt, null);

    await recordToyoshimaHeartbeatV1({ building: "main" });
    await recordToyoshimaHeartbeatV1({ building: "detached" });
    const online = buildToyoshimaStatusSsotV1();
    assert.equal(online.uiOnline, true);
    assert.equal(online.isHardwareOnline, online.uiOnline);
    assert.match(online.customerOnline, /正常稼働中（オンライン）/);
    assert.match(online.operatorOnline, /正常稼働中（オンライン）/);
    assert.ok(online.lastHeartbeatAt);

    const gap = new Date(Date.now() - 599 * 1000).toISOString();
    setToyoshimaHeartbeatAtForTestV1("main", gap);
    setToyoshimaHeartbeatAtForTestV1("detached", gap);
    const still = buildToyoshimaStatusSsotV1();
    assert.equal(still.uiOnline, true);
    assert.equal(still.isHardwareOnline, true);

    const stale = new Date(Date.now() - 665 * 1000).toISOString();
    setToyoshimaHeartbeatAtForTestV1("main", stale);
    setToyoshimaHeartbeatAtForTestV1("detached", stale);
    const uiOff = buildToyoshimaStatusSsotV1();
    assert.equal(uiOff.uiOnline, false);
    assert.equal(uiOff.isHardwareOnline, false);
    assert.match(uiOff.customerOnline, /オフライン（通信途絶）/);
  });

  it("sim heartbeat 36.2C drives header and card from isHardwareOnline", async () => {
    const { buildToyoshimaStatusSsotV1 } = await import(
      "../src/home/home-toyoshima-security-v1.js"
    );
    resetToyoshimaSecurityStateForTestV1();
    await recordToyoshimaHeartbeatV1({
      building: "main",
      boardTemp: 36.2,
    });
    await recordToyoshimaHeartbeatV1({
      building: "detached",
      boardTemp: 36.2,
    });
    const ssot = buildToyoshimaStatusSsotV1();
    assert.equal(ssot.isHardwareOnline, true);
    assert.equal(ssot.uiOnline, ssot.isHardwareOnline);
    assert.match(ssot.customerOnline, /正常稼働中（オンライン）/);
    assert.match(ssot.operatorOnline, /正常稼働中（オンライン）/);
    assert.equal(ssot.boardTempC, 36.2);
    assert.match(ssot.boardTempLabel, /36\.2℃/);
  });

  it("status SSOT firmware matches OTA runningVersion", async () => {
    const { resetTislyOtaStoreForTestV1, recordTislyOtaDeviceFirmwareV1 } =
      await import("../src/firmware/tisly-rp2350-ota-v1.js");
    const {
      buildToyoshimaStatusSsotV1,
      formatTislyFirmwareCustomerLabelV1,
    } = await import("../src/home/home-toyoshima-security-v1.js");
    resetTislyOtaStoreForTestV1();
    resetToyoshimaSecurityStateForTestV1();
    assert.equal(formatTislyFirmwareCustomerLabelV1(null), "―");
    assert.equal(formatTislyFirmwareCustomerLabelV1("1.1.0"), "v1.1.0");
    const empty = buildToyoshimaStatusSsotV1();
    assert.equal(empty.firmwareLabel, "―");
    assert.equal(empty.firmwareVersion, null);
    recordTislyOtaDeviceFirmwareV1({
      siteKey: "toyoshima",
      deviceId: "rp2350-toyoshima-main-01",
      firmwareVersion: "1.1.0",
    });
    const ssot = buildToyoshimaStatusSsotV1();
    assert.equal(ssot.firmwareVersion, "1.1.0");
    assert.equal(ssot.firmwareLabel, "v1.1.0");
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.ota?.runningVersion, "1.1.0");
    assert.equal(dash.commHealth.firmwareLabel, "v1.1.0");
  });

  it("heartbeat store upserts JSON state without wiping other keys", async () => {
    const {
      saveToyoshimaHeartbeatStoreV1,
      loadToyoshimaHeartbeatStoreV1,
    } = await import("../src/home/home-toyoshima-heartbeat-store-v1.js");
    const at = new Date().toISOString();
    saveToyoshimaHeartbeatStoreV1({
      siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
      main: {
        lastHeartbeatAt: at,
        lastCommAt: at,
        boardTempC: 36.1,
      },
      detached: {
        lastHeartbeatAt: at,
        lastCommAt: at,
        boardTempC: null,
      },
      updatedAt: at,
    });
    const loaded = loadToyoshimaHeartbeatStoreV1(
      HOME_JP_TOYOSHIMA_SITE_ID_V1
    );
    assert.ok(loaded);
    assert.equal(loaded.main.lastHeartbeatAt, at);
    assert.equal(loaded.main.boardTempC, 36.1);
    assert.equal(loaded.detached.lastHeartbeatAt, at);
  });

  it("records customer mode change on the timeline without wiping history", () => {
    const before = buildToyoshimaSecurityDashboardV1(
      HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).timeline.length;
    recordToyoshimaModeChangeV1("おでかけ警戒");
    const dash = buildToyoshimaSecurityDashboardV1(
      HOME_JP_TOYOSHIMA_SITE_ID_V1
    );
    assert.ok(dash.timeline.length >= before + 1);
    assert.equal(dash.timeline[0]?.kind, "mode_change");
    assert.match(dash.timeline[0]?.title || "", /おでかけ警戒/);
  });

  it("2STEP DI1 lights only DO1 during all-day schedule", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "2STEP",
      flashEnabled: true,
      flashDurationSec: 15,
    });
    const result = await processToyoshimaSecurityEventV1({
      building: "main",
      di: 1,
    });
    assert.equal(result.message, "外側・遠センサー検知");
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, false);
    assert.equal(dash.main.do[2].blinking, false);
  });

  it("2STEP DI2 alone lights DO1+DO2 and flashes DO3 when enabled", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "2STEP",
      flashEnabled: true,
    });
    const result = await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    assert.equal(result.message, "建物側・近センサー検知");
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[2].on, true);
    assert.equal(dash.main.do[2].blinking, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.deepEqual(cmd?.channels, [1, 2, 3]);
  });

  it("2STEP DI2 alone leaves DO3 off when flash is disabled", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "2STEP",
      flashEnabled: false,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[2].blinking, false);
    assert.equal(dash.main.do[2].on, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.deepEqual(cmd?.channels, [1, 2]);
  });

  it("2STEP near retrigger extends the off timer without a second push", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "2STEP",
      flashEnabled: true,
      lightingDurationSec: 45,
      flashDurationSec: 5,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    consumeToyoshimaDeviceCommandV1("main");
    const again = await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    assert.equal(again.pushSent, false);
    const extend = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(extend?.command, "sensor_near");
    assert.equal(extend?.durationMs, 45000);
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[2].on, true);
    assert.equal(dash.main.do[2].blinking, false);
  });

  it("bulk off clears a running near sequence", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "two_stage_blink",
      flashEnabled: true,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    applyToyoshimaBulkLightsV1({ action: "off" });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, false);
    assert.equal(dash.main.do[0].blinking, false);
    assert.equal(dash.main.do[1].on, false);
    assert.equal(dash.main.do[1].blinking, false);
    assert.equal(dash.main.do[2].on, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(cmd?.command, "work_light");
    const off = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(off?.command, "bulk_off");
    assert.deepEqual(off?.channels, [1, 2, 3]);
  });

  it("DIRECT DI2 alone still skips DO3", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "DIRECT",
      flashEnabled: true,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[2].blinking, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.deepEqual(cmd?.channels, [1, 2]);
  });

  it("2STEP DI2 after DI1 flashes DO3", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "2STEP",
      flashEnabled: true,
      perimeterTimeoutSec: 120,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 1,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[2].on, true);
    assert.equal(dash.main.do[2].blinking, false);
    const far = consumeToyoshimaDeviceCommandV1("main");
    const near = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(far?.command, "sensor_far");
    assert.equal(near?.command, "sensor_near");
    assert.deepEqual(near?.channels, [1, 2, 3]);
  });

  it("two_stage_blink far blinks DO1 and leaves DO2 and DO3 off", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "two_stage_blink",
      flashEnabled: true,
      flashDurationSec: 15,
      lightingDurationSec: 45,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 1,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.securityMode, "two_stage_blink");
    assert.equal(dash.main.do[0].blinking, true);
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[1].on, false);
    assert.equal(dash.main.do[1].blinking, false);
    assert.equal(dash.main.do[2].on, false);
    assert.equal(dash.main.do[2].blinking, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(cmd?.command, "sensor_far");
    assert.deepEqual(cmd?.channels, [1]);
    assert.equal(cmd?.durationMs, 45_000);
  });

  it("slider seconds are the DO command duration in every beam mode", async () => {
    for (const sec of [5, 30]) {
      for (const securityMode of ["2STEP", "DIRECT", "two_stage_blink"]) {
        resetToyoshimaSecurityStateForTestV1();
        resetToyoshimaDeviceCommandQueueForTestV1();
        updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
          customerSecurityMode: "away",
          guardMode: "always",
          scheduleStart: "00:00",
          scheduleEnd: "00:00",
          securityMode,
          flashEnabled: true,
          flashDurationSec: 15,
          lightingDurationSec: sec,
        });
        await processToyoshimaSecurityEventV1({
          building: "main",
          di: 1,
        });
        const far = consumeToyoshimaDeviceCommandV1("main");
        assert.equal(far?.durationMs, sec * 1000, securityMode);
        await processToyoshimaSecurityEventV1({
          building: "main",
          di: 2,
        });
        const near = consumeToyoshimaDeviceCommandV1("main");
        assert.equal(near?.durationMs, sec * 1000, securityMode);
        while (consumeToyoshimaDeviceCommandV1("main")) {
          /* 次のモードへ持ち越さない */
        }
      }
    }
  });

  it("two_stage_blink near alone is steady work light without flash", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "two_stage_blink",
      flashEnabled: true,
      flashDurationSec: 15,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[0].blinking, false);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[1].blinking, false);
    assert.equal(dash.main.do[2].on, false);
    assert.equal(dash.main.do[2].blinking, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(cmd?.command, "work_light");
    assert.deepEqual(cmd?.channels, [1, 2]);
  });

  it("two_stage_blink near after far blinks both lights and steadies DO3", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "two_stage_blink",
      flashEnabled: true,
      flashDurationSec: 15,
      perimeterTimeoutSec: 120,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 1,
    });
    consumeToyoshimaDeviceCommandV1("main");
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].blinking, true);
    assert.equal(dash.main.do[1].blinking, true);
    assert.equal(dash.main.do[2].on, true);
    assert.equal(dash.main.do[2].blinking, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(cmd?.command, "sensor_near");
    assert.deepEqual(cmd?.channels, [1, 2, 3]);
  });

  it("two_stage_blink near leaves DO3 off when flash linkage is off", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "two_stage_blink",
      flashEnabled: false,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, true);
    assert.equal(dash.main.do[0].blinking, false);
    assert.equal(dash.main.do[1].on, true);
    assert.equal(dash.main.do[1].blinking, false);
    assert.equal(dash.main.do[2].on, false);
    assert.equal(dash.main.do[2].blinking, false);
    const cmd = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(cmd?.command, "work_light");
    assert.deepEqual(cmd?.channels, [1, 2]);
  });

  it("firmware JSON keeps two_stage_blink for RP2350 sync", () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      securityMode: "TWO_STAGE_BLINK",
      flashEnabled: true,
    });
    const fw = buildHomeSecurityFirmwareRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    assert.equal(fw.security_mode, "two_stage_blink");
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.securityMode, "two_stage_blink");
  });

  it("SILENT mode skips lights and flash", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "SILENT",
      flashEnabled: true,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.main.do[0].on, false);
    assert.equal(dash.main.do[1].on, false);
    assert.equal(dash.main.do[2].blinking, false);
  });

  it("firmware JSON exposes 2-step keys for RP2350 sync", () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      securityMode: "2STEP",
      flashDurationSec: 15,
      flashEnabled: true,
    });
    const fw = buildHomeSecurityFirmwareRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    assert.equal(fw.security_mode, "2STEP");
    assert.equal(fw.flash_duration_sec, 15);
    assert.equal(fw.flash_enabled, true);
    assert.equal(fw.light_schedule.start, fw.light_start);
    assert.equal(typeof fw.light_duration_sec, "number");
  });

  it("PWA dashboard exposes 2-step remote settings", () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      securityMode: "2STEP",
      flashEnabled: true,
      flashDurationSec: 15,
    });
    const dash = buildToyoshimaSecurityDashboardV1();
    assert.equal(dash.securityMode, "2STEP");
    assert.equal(typeof dash.flashEnabled, "boolean");
    assert.equal(dash.flashDurationSec, 15);
    assert.match(dash.main.di[0].label, /外周/);
    assert.match(dash.main.do[2].label, /フラッシュ/);
  });

  it("manual DO queues dedicated live-kick command", () => {
    applyToyoshimaManualControlV1({
      building: "main",
      action: "do1_on",
    });
    const row = consumeToyoshimaDeviceCommandV1(
      "rp2350-toyoshima-main-01"
    );
    assert.equal(row?.command, "do1_on");
    assert.equal(row?.bypassSchedule, true);
    assert.equal(row?.forceRelayTest, true);
    assert.deepEqual(row?.channels, [1]);
  });

  it("infers CH1-3 when bulk_on is queued without channels", () => {
    queueToyoshimaDeviceCommandV1({
      building: "main",
      command: "bulk_on",
    });
    const row = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(row?.command, "bulk_on");
    assert.deepEqual(row?.channels, [1, 2, 3]);
  });

  it("bulk lights queues one bulk command per building", () => {
    applyToyoshimaBulkLightsV1({ action: "on", durationSec: 30 });
    const main = consumeToyoshimaDeviceCommandV1("main");
    const detached = consumeToyoshimaDeviceCommandV1("detached");
    assert.equal(main?.command, "bulk_on");
    assert.equal(detached?.command, "bulk_on");
    assert.deepEqual(main?.channels, [1, 2, 3]);
    assert.deepEqual(detached?.channels, [1]);
    assert.equal(main?.durationMs, 30_000);
  });

  it("flash test queues flash_test for 15s", () => {
    applyToyoshimaManualControlV1({
      building: "main",
      action: "patlite_test",
    });
    const row = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(row?.command, "flash_test");
    assert.equal(row?.durationMs, 15_000);
  });

  it("main DI1 queues sensor_far live-kick", async () => {
    await processToyoshimaSecurityEventV1({
      siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
      building: "main",
      di: 1,
    });
    const row = consumeToyoshimaDeviceCommandV1(
      "rp2350-toyoshima-main-01"
    );
    assert.equal(row?.command, "sensor_far");
    assert.deepEqual(row?.channels, [1]);
    assert.equal(row?.bypassSchedule, true);
    assert.equal(row?.forceRelayTest, true);
  });

  it("main DI2 alone queues sensor_near with CH1-3 when flash is on", async () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      scheduleStart: "00:00",
      scheduleEnd: "00:00",
      securityMode: "2STEP",
      flashEnabled: true,
    });
    await processToyoshimaSecurityEventV1({
      building: "main",
      di: 2,
    });
    const row = consumeToyoshimaDeviceCommandV1("main");
    assert.equal(row?.command, "sensor_near");
    assert.deepEqual(row?.channels, [1, 2, 3]);
  });

  it("firmware JSON exposes force_relay_test", () => {
    const fw = buildHomeSecurityFirmwareRulesV1(
      HOME_JP_TOYOSHIMA_SITE_ID_V1
    );
    assert.equal(fw.force_relay_test, true);
  });

  it("long-poll waiter wakes when command is queued", async () => {
    const pending = consumeOrWaitToyoshimaDeviceCommandV1("main", 800);
    await new Promise((resolve) => setTimeout(resolve, 20));
    applyToyoshimaManualControlV1({
      building: "main",
      action: "do2_on",
    });
    const row = await pending;
    assert.equal(row?.command, "do2_on");
    assert.equal(row?.bypassSchedule, true);
    assert.equal(
      consumeToyoshimaDeviceCommandV1("main"),
      null
    );
  });

  it("daytime sensor with forceRelayTest off keeps the event and skips the relay", async () => {
    const before = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      ...(before.customerSecurityMode === "disarmed"
        ? { customerSecurityMode: "away" as const }
        : {}),
      guardMode: "always",
      forceRelayTest: false,
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
      securityMode: "2STEP",
    });
    setToyoshimaNowForTestV1(new Date("2026-10-30T02:30:00.000Z"));
    try {
      const result = await processToyoshimaSecurityEventV1({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        building: "main",
        di: 1,
      });
      assert.equal(result.ok, true);
      assert.equal(result.message.length > 0, true);
      const row = consumeToyoshimaDeviceCommandV1(
        "rp2350-toyoshima-main-01"
      );
      assert.equal(row, null);
      const dash = buildToyoshimaSecurityDashboardV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1
      );
      assert.equal(
        dash.timeline.some((ev) => ev.kind === "main_beam"),
        true
      );
      const fw = buildHomeSecurityFirmwareRulesV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1
      );
      assert.equal(fw.force_relay_test, false);
      assert.equal(typeof fw.jstMinutes, "number");
      assert.ok(fw.jstMinutes >= 0 && fw.jstMinutes <= 1439);
      assert.equal(typeof fw.lightScheduleActive, "boolean");
    } finally {
      setToyoshimaNowForTestV1(null);
      updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
        ...(before.customerSecurityMode
          ? { customerSecurityMode: before.customerSecurityMode }
          : {}),
        guardMode: before.guardMode,
        forceRelayTest: before.forceRelayTest,
        scheduleStart: before.scheduleStart,
        scheduleEnd: before.scheduleEnd,
        securityMode: before.securityMode,
      });
    }
  });

  it("night sensor with forceRelayTest off still queues the relay", async () => {
    const before = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      ...(before.customerSecurityMode === "disarmed"
        ? { customerSecurityMode: "away" as const }
        : {}),
      guardMode: "always",
      forceRelayTest: false,
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
      securityMode: "2STEP",
    });
    setToyoshimaNowForTestV1(new Date("2026-10-30T12:00:00.000Z"));
    try {
      await processToyoshimaSecurityEventV1({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        building: "main",
        di: 1,
      });
      const row = consumeToyoshimaDeviceCommandV1(
        "rp2350-toyoshima-main-01"
      );
      assert.equal(row?.command, "sensor_far");
      assert.deepEqual(row?.channels, [1]);
    } finally {
      setToyoshimaNowForTestV1(null);
      updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
        ...(before.customerSecurityMode
          ? { customerSecurityMode: before.customerSecurityMode }
          : {}),
        guardMode: before.guardMode,
        forceRelayTest: before.forceRelayTest,
        scheduleStart: before.scheduleStart,
        scheduleEnd: before.scheduleEnd,
        securityMode: before.securityMode,
      });
    }
  });

  it("sensor logs are stamped in Asia/Tokyo", () => {
    assert.equal(
      formatToyoshimaJstStampV1(new Date("2026-11-16T09:00:00.000Z")),
      "2026-11-16 18:00:00"
    );
    assert.equal(
      formatToyoshimaJstStampV1(new Date("2026-11-16T20:30:00.000Z")),
      "2026-11-17 05:30:00"
    );
    recordToyoshimaModeChangeV1("在宅");
    const dash = buildToyoshimaSecurityDashboardV1(
      SEC_JP_TOYOSHIMA_SITE_ID_V1
    );
    assert.equal(dash.timeline[0].timeZone, "Asia/Tokyo");
    assert.match(dash.timeline[0].jst, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it("overnight 17:00-05:30 is judged in JST", () => {
    const before = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      forceRelayTest: false,
      scheduleStart: "17:00",
      scheduleEnd: "05:30",
    });
    try {
      const rules = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
      assert.equal(
        shouldToyoshimaDriveSensorLightsV1(
          rules,
          new Date("2026-11-16T08:00:00.000Z")
        ),
        true
      );
      assert.equal(
        shouldToyoshimaDriveSensorLightsV1(
          rules,
          new Date("2026-11-15T20:29:00.000Z")
        ),
        true
      );
      assert.equal(
        shouldToyoshimaDriveSensorLightsV1(
          rules,
          new Date("2026-11-16T01:00:00.000Z")
        ),
        false
      );
    } finally {
      updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
        customerSecurityMode: before.customerSecurityMode,
        forceRelayTest: before.forceRelayTest,
        scheduleStart: before.scheduleStart,
        scheduleEnd: before.scheduleEnd,
      });
    }
  });

  it("night schedule drives lights even when daytime forceRelayTest is off", () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      forceRelayTest: false,
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
    });
    const rules = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    const night = new Date("2026-09-22T10:15:00.000Z");
    const day = new Date("2026-09-22T03:00:00.000Z");
    assert.equal(shouldToyoshimaDriveSensorLightsV1(rules, night), true);
    assert.equal(shouldToyoshimaDriveSensorLightsV1(rules, day), false);
  });

  it("daytime forceRelayTest turns lights on only outside the night window", () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      forceRelayTest: true,
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
    });
    const rules = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    const day = new Date("2026-09-22T03:00:00.000Z");
    assert.equal(shouldToyoshimaDriveSensorLightsV1(rules, day), true);
  });

  it("disarmed never drives sensor lights even at night", () => {
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "disarmed",
      forceRelayTest: true,
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
    });
    const rules = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    const night = new Date("2026-09-22T10:15:00.000Z");
    assert.equal(shouldToyoshimaDriveSensorLightsV1(rules, night), false);
  });

  it("astro 16:11-06:45 is night at JST 17:27 and drives DI lights", async () => {
    const before = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
    const at = new Date("2026-11-30T08:27:00.000Z");
    const place = {
      latitude: before.latitude ?? 36,
      longitude: before.longitude ?? 140.15,
      timezoneOffsetSec: before.timezoneOffsetSec ?? 32400,
    };
    const raw = buildAstroWindowV1({
      at,
      ...place,
      sunsetOffsetMin: 0,
      sunriseOffsetMin: 0,
    });
    assert.ok(raw);
    const shift = (target: number, actual: number) => {
      let delta = target - actual;
      if (delta > 720) delta -= 1440;
      if (delta < -720) delta += 1440;
      return delta;
    };
    const sunsetOffsetMin = shift(16 * 60 + 11, hmToMinutesV1(raw.sunsetHm));
    const sunriseOffsetMin = shift(6 * 60 + 45, hmToMinutesV1(raw.sunriseHm));
    updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
      customerSecurityMode: "away",
      guardMode: "always",
      forceRelayTest: false,
      scheduleStart: "18:00",
      scheduleEnd: "06:00",
      lightingScheduleMode: "astronomical",
      sunsetOffsetMin,
      sunriseOffsetMin,
      securityMode: "2STEP",
      flashEnabled: true,
      notifyMainFarMode: "critical",
      notifyMainNearMode: "critical",
    });
    setToyoshimaNowForTestV1(at);
    try {
      const rules = getHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1);
      const delivered = deliveredLightScheduleV1(rules, at);
      assert.equal(delivered.mode, "astronomical");
      assert.equal(delivered.scheduleStart, "16:11");
      assert.equal(delivered.scheduleEnd, "06:45");
      assert.equal(
        isHomeScheduleWindowActiveV1("18:00", "06:00", at),
        false
      );
      assert.equal(shouldToyoshimaDriveSensorLightsV1(rules, at), true);
      const fw = buildHomeSecurityFirmwareRulesV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1,
        at
      );
      assert.equal(fw.scheduleStart, "16:11");
      assert.equal(fw.scheduleEnd, "06:45");
      assert.equal(fw.light_start, "16:11");
      assert.equal(fw.light_end, "06:45");
      assert.equal(fw.light_schedule.start, "16:11");
      assert.equal(fw.light_schedule.end, "06:45");
      assert.equal(fw.lightScheduleActive, true);
      assert.equal(fw.jstMinutes, 17 * 60 + 27);
      const dash = buildToyoshimaSecurityDashboardV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1
      );
      assert.equal(dash.scheduleStart, "18:00");
      assert.equal(dash.scheduleEnd, "06:00");
      assert.equal(dash.effectiveScheduleStart, "16:11");
      assert.equal(dash.effectiveScheduleEnd, "06:45");
      assert.equal(dash.lightsActive, true);
      assert.equal(dash.lightsScheduleLabel, "16:11〜06:45");
      const shown = displayedLightWindowV1(dash);
      assert.equal(shown.source, "astronomical");
      assert.equal(shown.start, "16:11");
      assert.equal(shown.end, "06:45");
      assert.deepEqual(
        displayedLightWindowV1({
          ...dash,
          lightingScheduleMode: "manual",
        }),
        { start: "18:00", end: "06:00", source: "manual" }
      );

      const far = await processToyoshimaSecurityEventV1({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        building: "main",
        di: 1,
      });
      assert.equal(far.ok, true);
      assert.equal(far.sensorLabel, "外側・遠センサー検知");
      const farCmd = consumeToyoshimaDeviceCommandV1("main");
      assert.equal(farCmd?.command, "sensor_far");
      assert.deepEqual(farCmd?.channels, [1]);

      const near = await processToyoshimaSecurityEventV1({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        building: "main",
        di: 2,
      });
      assert.equal(near.ok, true);
      assert.equal(near.sensorLabel, "建物側・近センサー検知");
      const nearCmd = consumeToyoshimaDeviceCommandV1("main");
      assert.equal(nearCmd?.command, "sensor_near");
      assert.deepEqual(nearCmd?.channels, [1, 2, 3]);
      const after = buildToyoshimaSecurityDashboardV1(
        HOME_JP_TOYOSHIMA_SITE_ID_V1
      );
      assert.equal(after.alarm.active, true);
      assert.equal(after.main.do[1].on, true);
      assert.equal(after.main.do[2].on, true);
      const pushes = listSystemLogsV1({
        siteId: HOME_JP_TOYOSHIMA_SITE_ID_V1,
        category: "push_notify",
        limit: 8,
      });
      const titles = pushes.map((row) => row.message).join("\n");
      /* テスト環境は購読が無いので失敗ログになる。
       * 見送りではなく送信処理まで進んだことを見る。 */
      assert.match(titles, /Push送信(失敗)? 外側・遠センサー検知/);
      assert.match(titles, /Push送信(失敗)? 建物側・近センサー検知/);
      assert.doesNotMatch(titles, /Push見送り/);
      const farPush = pushes.find((row) =>
        String(row.message).includes("外側・遠センサー検知")
      );
      const nearPush = pushes.find((row) =>
        String(row.message).includes("建物側・近センサー検知")
      );
      assert.equal(farPush?.detail?.forcePush, true);
      assert.equal(nearPush?.detail?.forcePush, true);
    } finally {
      setToyoshimaNowForTestV1(null);
      updateHomeSecurityRulesV1(HOME_JP_TOYOSHIMA_SITE_ID_V1, {
        customerSecurityMode: before.customerSecurityMode,
        guardMode: before.guardMode,
        forceRelayTest: before.forceRelayTest,
        scheduleStart: before.scheduleStart,
        scheduleEnd: before.scheduleEnd,
        lightingScheduleMode:
          before.lightingScheduleMode === "astronomical"
            ? "astronomical"
            : "manual",
        sunsetOffsetMin: before.sunsetOffsetMin ?? -15,
        sunriseOffsetMin: before.sunriseOffsetMin ?? 15,
        securityMode: before.securityMode,
        flashEnabled: before.flashEnabled,
        notifyMainFarMode: before.notifyMainFarMode,
        notifyMainNearMode: before.notifyMainNearMode,
      });
    }
  });
});
