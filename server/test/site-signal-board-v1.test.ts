import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import {
  buildSiteSignalBoardV1,
  classifySiteSignalV1,
  clearSiteSignalFirmwareForTestV1,
  setSiteSignalFirmwareForTestV1,
  sortSiteSignalsV1,
  type SiteSignalFactsV1,
} from "../src/home/site-signal-board-v1.js";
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
    assert.match(lost.statusLabel, /オフライン 12分/);
    const flood = classifySiteSignalV1(facts({ sensorFlood: true }));
    assert.equal(flood.healthLevel, "critical");
  });

  it("keeps a quiet site online", () => {
    const row = classifySiteSignalV1(facts());
    assert.equal(row.healthLevel, "ok");
    assert.equal(row.statusLabel, "オンライン");
  });

  it("says 未受信 only when nothing has ever arrived", () => {
    const stale = classifySiteSignalV1(
      facts({ offline: true, offlineAgeMs: 12 * 60_000 })
    );
    assert.equal(stale.statusLabel, "🔴 オフライン 12分");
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
    assert.equal(toyoshima?.statusLabel, "オンライン");
    assert.equal(toyoshima?.lastHeartbeatAt, fresh);
    assert.equal(rising?.healthLevel, "ok");
    assert.equal(rising?.statusLabel, "オンライン");
    assert.equal(rising?.lastHeartbeatAt, fresh);
  });
});
