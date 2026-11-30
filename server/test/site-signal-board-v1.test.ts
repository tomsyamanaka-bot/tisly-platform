import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  buildSiteSignalBoardV1,
  classifySiteSignalV1,
  clearSiteSignalFirmwareForTestV1,
  setSiteSignalFirmwareForTestV1,
  sortSiteSignalsV1,
  type SiteSignalFactsV1,
} from "../src/home/site-signal-board-v1.js";
import {
  TISLY_HEARTBEAT_UI_LOST_LABEL_V1,
  TISLY_HEARTBEAT_UI_OK_LABEL_V1,
  isHeartbeatUiOnlineV1,
} from "../src/home/home-heartbeat-standard-v1.js";
import { buildToyoshimaStatusSsotV1 } from "../src/home/home-toyoshima-security-v1.js";
import { isHeartbeatUiOnline } from "../public/js/features/security/heartbeat-ui-online-v1.js";
import { staffOnlinePillModelV1 } from "../public/js/features/security/staff-online-pill-v1.js";
import { resetDeviceHealthForTestV1 } from "../src/home/home-device-health-v1.js";
import {
  setKeepRisingHeartbeatAtForTestV1,
  resetKeepRisingSecurityStateForTestV1,
} from "../src/home/home-keeprising-security-v1.js";
import { resetOpsSafetyForTestV1 } from "../src/home/home-ops-safety-v1.js";
import {
  resetToyoshimaSecurityStateForTestV1,
  setToyoshimaHeartbeatAtForTestV1,
} from "../src/home/home-toyoshima-security-v1.js";
import {
  resetSiteLifecycleForTestV1,
  useSiteLifecycleSnapshotForTestV1,
  watchedHeartbeatSlotsV1,
} from "../src/home/site-lifecycle-v1.js";

function facts(extra: Partial<SiteSignalFactsV1> = {}): SiteSignalFactsV1 {
  return {
    offline: false,
    offlineAgeMs: null,
    maintenance: false,
    maintenanceRemainingMin: null,
    cabinetTempC: 36,
    wdtFrequent: false,
    sensorFlood: false,
    firmwareMismatch: false,
    ...extra,
  };
}

describe("site signal board", () => {
  it("sorts critical, then warning, then ok", () => {
    const rows = sortSiteSignalsV1([
      { healthLevel: "ok" as const, displayName: "板橋自宅" },
      { healthLevel: "warning" as const, displayName: "龍ヶ崎" },
      { healthLevel: "critical" as const, displayName: "豊島邸" },
      { healthLevel: "ok" as const, displayName: "Keep Rising" },
    ]);
    assert.deepEqual(
      rows.map((row) => row.healthLevel),
      ["critical", "warning", "ok", "ok"]
    );
  });

  it("treats an offline site in maintenance as warning", () => {
    const row = classifySiteSignalV1(
      facts({
        offline: true,
        offlineAgeMs: 12 * 60_000,
        maintenance: true,
        maintenanceRemainingMin: 25,
      })
    );
    assert.equal(row.healthLevel, "warning");
    assert.match(row.statusLabel, /点検中 残り25分/);
  });

  it("marks 65C and frequent restarts as critical", () => {
    const hot = classifySiteSignalV1(facts({ cabinetTempC: 65 }));
    const warm = classifySiteSignalV1(facts({ cabinetTempC: 58.2 }));
    const wdt = classifySiteSignalV1(facts({ wdtFrequent: true }));
    const lost = classifySiteSignalV1(
      facts({ offline: true, offlineAgeMs: 12 * 60_000 })
    );
    assert.equal(hot.healthLevel, "critical");
    assert.match(hot.statusLabel, /65\.0/);
    assert.equal(warm.healthLevel, "warning");
    assert.match(warm.statusLabel, /高温注意 58\.2/);
    assert.equal(wdt.healthLevel, "critical");
    assert.equal(lost.healthLevel, "critical");
    assert.equal(lost.statusLabel, "🔴 オフライン（異常）");
    const flood = classifySiteSignalV1(facts({ sensorFlood: true }));
    assert.equal(flood.healthLevel, "critical");
  });

  it("keeps a quiet site online", () => {
    const row = classifySiteSignalV1(facts());
    assert.equal(row.healthLevel, "ok");
    assert.equal(row.statusLabel, "🟢 オンライン（正常）");
  });

  it("says 未受信 only when nothing has ever arrived", () => {
    const stale = classifySiteSignalV1(
      facts({ offline: true, offlineAgeMs: 12 * 60_000 })
    );
    assert.equal(stale.statusLabel, "🔴 オフライン（異常）");
    const none = classifySiteSignalV1(
      facts({ offline: true, offlineAgeMs: null })
    );
    assert.equal(none.statusLabel, "🔴 オフライン 未受信");
  });
});

describe("sites summary matches the detail heartbeat", () => {
  after(() => {
    clearSiteSignalFirmwareForTestV1();
    resetSiteLifecycleForTestV1();
    resetToyoshimaSecurityStateForTestV1();
    resetKeepRisingSecurityStateForTestV1();
    resetOpsSafetyForTestV1();
    resetDeviceHealthForTestV1();
  });

  it("keeps Toyoshima and Keep Rising online within five minutes", () => {
    resetSiteLifecycleForTestV1();
    resetOpsSafetyForTestV1();
    resetDeviceHealthForTestV1();
    resetToyoshimaSecurityStateForTestV1();
    resetKeepRisingSecurityStateForTestV1();
    setSiteSignalFirmwareForTestV1({
      runningVersion: null,
      latestVersion: null,
      versionsMatch: null,
    });
    const now = Date.now();
    const fresh = new Date(now - 60_000).toISOString();
    useSiteLifecycleSnapshotForTestV1({
      "HOME-JP-TOYOSHIMA": {
        lifecycleStatus: "active",
        units: [
          {
            id: "main",
            name: "母屋",
            role: "parent",
            kind: "rp2350",
            modbusId: null,
            presence: "active",
          },
        ],
      },
    });
    setToyoshimaHeartbeatAtForTestV1("main", fresh);
    setKeepRisingHeartbeatAtForTestV1(fresh, 25.4);
    const board = buildSiteSignalBoardV1(now);
    const toyoshima = board.sites.find(
      (row) => row.siteId === "HOME-JP-TOYOSHIMA"
    );
    const rising = board.sites.find(
      (row) => row.siteId === "HOME-JP-KEEPRISING"
    );
    assert.equal(toyoshima?.healthLevel, "ok");
    assert.equal(toyoshima?.statusLabel, "🟢 オンライン（正常）");
    assert.equal(toyoshima?.lastHeartbeatAt, fresh);
    assert.equal(rising?.healthLevel, "ok");
    assert.equal(rising?.statusLabel, "🟢 オンライン（正常）");
    assert.equal(rising?.lastHeartbeatAt, fresh);
  });
});

describe("header badge and summary share the 11 minute heartbeat", () => {
  after(() => {
    clearSiteSignalFirmwareForTestV1();
    resetSiteLifecycleForTestV1();
    resetToyoshimaSecurityStateForTestV1();
    resetKeepRisingSecurityStateForTestV1();
    resetOpsSafetyForTestV1();
    resetDeviceHealthForTestV1();
  });

  function prepare(ageSec: number) {
    resetSiteLifecycleForTestV1();
    resetOpsSafetyForTestV1();
    resetDeviceHealthForTestV1();
    resetToyoshimaSecurityStateForTestV1();
    setSiteSignalFirmwareForTestV1({
      runningVersion: null,
      latestVersion: null,
      versionsMatch: null,
    });
    useSiteLifecycleSnapshotForTestV1({
      "HOME-JP-TOYOSHIMA": {
        lifecycleStatus: "active",
        units: [
          {
            id: "main",
            name: "母屋",
            role: "parent",
            kind: "rp2350",
            modbusId: null,
            presence: "active",
          },
        ],
      },
    });
    const now = Date.now();
    const at = new Date(now - ageSec * 1000).toISOString();
    setToyoshimaHeartbeatAtForTestV1("main", at);
    return { now, at };
  }

  function expectBoth(ageSec: number, online: boolean) {
    const { now, at } = prepare(ageSec);
    const serverOnline = isHeartbeatUiOnlineV1(at, now);
    const clientOnline = isHeartbeatUiOnline(at, now);
    assert.equal(serverOnline, online);
    assert.equal(clientOnline, serverOnline);
    const pill = staffOnlinePillModelV1({
      online: clientOnline,
      confirmed: true,
    });
    const wanted = online
      ? TISLY_HEARTBEAT_UI_OK_LABEL_V1
      : TISLY_HEARTBEAT_UI_LOST_LABEL_V1;
    assert.equal(pill.text, wanted);
    const link = watchedHeartbeatSlotsV1(
      [{ id: "main", presence: "active", at }],
      now
    );
    const judged = classifySiteSignalV1(
      facts({
        offline: link.offline,
        offlineAgeMs: link.ageMs,
      })
    );
    assert.equal(judged.statusLabel, pill.text);
    assert.equal(judged.healthLevel, online ? "ok" : "critical");
    const board = buildSiteSignalBoardV1(now);
    const row = board.sites.find(
      (site) => site.siteId === "HOME-JP-TOYOSHIMA"
    );
    const ssot = buildToyoshimaStatusSsotV1(now);
    assert.equal(row?.statusLabel, pill.text);
    assert.equal(row?.lastHeartbeatAt, at);
    assert.equal(ssot.lastHeartbeatAt, at);
    assert.equal(ssot.isHardwareOnline, online);
    assert.equal(ssot.uiOnline, online);
  }

  it("stays online at 5m05s and 9m59s", () => {
    expectBoth(305, true);
    expectBoth(599, true);
  });

  it("turns offline together at 11m05s", () => {
    expectBoth(665, false);
  });

  it("refreshes the summary without a cached copy", () => {
    const root = path.join(process.cwd(), "public");
    const signal = fs.readFileSync(
      path.join(root, "js/features/security/site-signal-board-v1.js"),
      "utf8"
    );
    const dash = fs.readFileSync(
      path.join(
        root,
        "js/features/security/toyoshima-security-dashboard-v1.js"
      ),
      "utf8"
    );
    assert.match(signal, /cache:\s*"no-store"/);
    assert.match(signal, /_fresh/);
    assert.match(dash, /TislySiteSignalBoardV1\?\.reload/);
  });
});
