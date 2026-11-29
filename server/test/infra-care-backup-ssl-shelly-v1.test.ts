/**
 * 世代バックアップ、SSL 残日数、
 * Shelly の 30 分ロックと 2 回上限。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-infra-care-v1";
process.env.TISLY_DB_PATH = "./data/test-infra-care-v1.db";
process.env.KNOWLEDGE_MODULE_DATA_DIR =
  "./data/test-infra-care-knowledge";
process.env.TISLY_INFRA_CARE = "0";
process.env.SHELLY_CLOUD_AUTH_KEY = "";
process.env.SHELLY_CLOUD_SERVER = "";

const publicDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../public"
);

const {
  writeJsonAtomicV1,
} = await import("../src/ops/atomic-json-v1.js");
const {
  jstDateKeyV1,
  persistentBackupDueV1,
  pruneBackupGenerationsV1,
  runPersistentGenerationBackupV1,
  PERSISTENT_BACKUP_RETAIN_V1,
} = await import("../src/ops/persistent-generation-backup-v1.js");
const {
  sslDaysRemainingV1,
  sslNeedsCriticalAlertV1,
  SSL_ALERT_WITHIN_DAYS_V1,
} = await import("../src/ops/ssl-cert-expiry-watch-v1.js");
const { classifyStaffEventClassV1 } = await import(
  "../src/notification/staff-notify-policy-v1.js"
);
const {
  SHELLY_CLOUD_REBOOT_OK_MESSAGE_V1,
  SHELLY_FAILSAFE_MAX_RETRIES_V1,
  buildShellyCloudOffTimerBodyV1,
  explainShellyCloudRelayResponseV1,
  maybeTriggerShellyAutoRebootV1,
  maskHomeShellyFailsafeV1,
  resolveShellyCloudControlV1,
  runShellyColdPowerCycleFromConfigV1,
  sanitizeShellyServerUriV1,
  setShellyCloudFetchForTestV1,
  shellyAutoRebootLockMsV1,
  shellyCloudRelayIsDryRunV1,
  shellyHeartbeatGapDueV1,
  updateHomeShellyFailsafeV1,
} = await import("../src/home/home-shelly-failsafe-v1.js");

const SITE = "HOME-INFRA-CARE-TEST";
const DAY = 24 * 60 * 60 * 1000;

function resetShelly(): void {
  setShellyCloudFetchForTestV1(null);
  updateHomeShellyFailsafeV1(SITE, {
    shellyEnabled: false,
    autoRebootEnabled: false,
    shellyHost: "",
    shellyServerUri: "",
    shellyDeviceId: "",
    shellyCloudId: "",
    shellyChannel: 0,
    shellyAuthKey: "",
    autoKickCount: 0,
    lastAutoRebootAt: null,
  });
}

describe("infra-care backup ssl shelly", () => {
  afterEach(() => {
    resetShelly();
  });

  it("writes json by rename and keeps 14 backup generations", async () => {
    assert.equal(PERSISTENT_BACKUP_RETAIN_V1, 14);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-backup-"));
    const dataDir = path.join(root, "data");
    const backupRoot = path.join(dataDir, "persistent-backups");
    fs.mkdirSync(dataDir, { recursive: true });
    const cfg = path.join(root, "cfg.json");
    writeJsonAtomicV1(cfg, { sites: { keep: true } });
    const raw = JSON.parse(fs.readFileSync(cfg, "utf8"));
    assert.equal(raw.sites.keep, true);
    assert.equal(
      fs.readdirSync(root).some((name) => name.endsWith(".tmp")),
      false
    );
    fs.copyFileSync(cfg, path.join(dataDir, "site-lifecycle-v1.json"));
    for (let i = 1; i <= 16; i += 1) {
      fs.mkdirSync(path.join(backupRoot, String(i).padStart(4, "0")), {
        recursive: true,
      });
    }
    const result = await runPersistentGenerationBackupV1({
      dataDir,
      backupRoot,
      dbFile: null,
      knowledgeCardsDir: null,
      retain: 14,
      now: new Date("2026-11-27T18:05:00.000Z"),
    });
    assert.equal(result.ok, true);
    assert.equal(result.generationCount, 14);
    assert.equal(pruneBackupGenerationsV1(backupRoot, 14).length, 0);
    assert.ok(
      result.copied.some((name) => name.includes("site-lifecycle-v1.json"))
    );
    const copied = fs.readFileSync(
      path.join(result.backupDir, "json", "site-lifecycle-v1.json"),
      "utf8"
    );
    assert.match(copied, /keep/);
    assert.equal(fs.existsSync(path.join(result.backupDir, ".env")), false);
  });

  it("runs the daily backup only after JST 03:00", () => {
    const tooEarly = new Date("2026-11-27T17:59:00.000Z");
    const onTime = new Date("2026-11-27T18:00:00.000Z");
    assert.equal(persistentBackupDueV1(null, tooEarly), false);
    assert.equal(persistentBackupDueV1(null, onTime), true);
    assert.equal(
      persistentBackupDueV1(jstDateKeyV1(onTime), onTime),
      false
    );
  });

  it("alerts when the certificate has 14 days or less", () => {
    assert.equal(SSL_ALERT_WITHIN_DAYS_V1, 14);
    const now = Date.parse("2026-11-28T00:00:00.000Z");
    assert.equal(sslDaysRemainingV1(now + 15 * DAY, now), 15);
    assert.equal(sslNeedsCriticalAlertV1(15), false);
    assert.equal(sslDaysRemainingV1(now + 14 * DAY, now), 14);
    assert.equal(sslNeedsCriticalAlertV1(14), true);
    assert.equal(sslNeedsCriticalAlertV1(0), true);
    assert.equal(sslNeedsCriticalAlertV1(-1), true);
    assert.equal(
      classifyStaffEventClassV1("ssl_cert_expiry"),
      "critical_maintenance"
    );
  });

  it("sends turn=off timer=5 and enforces 30 min lock and 2 retries", async () => {
    assert.equal(SHELLY_FAILSAFE_MAX_RETRIES_V1, 2);
    assert.equal(shellyAutoRebootLockMsV1(15), 30 * 60 * 1000);
    assert.equal(shellyHeartbeatGapDueV1(10 * 60 * 1000), false);
    assert.equal(
      shellyHeartbeatGapDueV1(10 * 60 * 1000 + 30 * 1000),
      true
    );
    const secret = "infra-care-secret-value";
    const body = buildShellyCloudOffTimerBodyV1({
      authKey: secret,
      deviceId: "device-1",
      channel: 0,
    });
    assert.match(body, /turn=off/);
    assert.match(body, /timer=5/);
    const saved = updateHomeShellyFailsafeV1(SITE, {
      shellyEnabled: true,
      shellyServerUri: "https://shelly-46-eu.shelly.cloud",
      shellyDeviceId: "device-1",
      shellyChannel: 0,
      shellyAuthKey: secret,
      lastAutoRebootAt: null,
    });
    const masked = maskHomeShellyFailsafeV1(saved);
    assert.equal(masked.shellyAuthKey, "");
    assert.equal(masked.shellyAuthKeyDisplay, "****");
    assert.equal(masked.shellyLinked, true);
    assert.doesNotMatch(JSON.stringify(masked), new RegExp(secret));

    const calls: string[] = [];
    setShellyCloudFetchForTestV1(async (_url, init) => {
      calls.push(init.body);
      return { ok: true, status: 200 };
    });
    const unlinked = await runShellyColdPowerCycleFromConfigV1({
      siteId: "HOME-INFRA-CARE-EMPTY",
      auto: false,
    });
    assert.equal(unlinked.ok, false);
    assert.match(unlinked.message, /Shelly未連携/);

    const locked = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(locked.triggered, true);
    assert.equal(calls.length, 1);
    assert.match(calls[0] || "", /turn=off/);
    assert.match(calls[0] || "", /timer=5/);
    assert.equal(locked.result?.dryRun, false);
    assert.equal(locked.result?.message, SHELLY_CLOUD_REBOOT_OK_MESSAGE_V1);
    assert.doesNotMatch(locked.result?.message || "", new RegExp(secret));

    const cooling = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(cooling.triggered, false);
    assert.match(cooling.skippedReason || "", /クールダウン|最低30分/);

    updateHomeShellyFailsafeV1(SITE, {
      lastAutoRebootAt: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    });
    const second = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(second.triggered, true);
    assert.equal(calls.length, 2);

    updateHomeShellyFailsafeV1(SITE, {
      autoKickCount: 2,
      lastAutoRebootAt: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    });
    const capped = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(capped.triggered, false);
    assert.match(capped.skippedReason || "", /リトライ上限/);
    assert.equal(calls.length, 2);
  });

  it("sanitizes a trailing slash comma or space before the live post", async () => {
    const dirty = "  https://shelly-46-eu.shelly.cloud/ , ";
    assert.equal(
      sanitizeShellyServerUriV1(dirty),
      "https://shelly-46-eu.shelly.cloud"
    );
    const saved = updateHomeShellyFailsafeV1(SITE, {
      shellyEnabled: true,
      shellyServerUri: dirty,
      shellyDeviceId: "device-uri",
      shellyChannel: 0,
      shellyAuthKey: "uri-secret",
      lastAutoRebootAt: null,
    });
    assert.equal(saved.shellyServerUri, "https://shelly-46-eu.shelly.cloud");
    const target = resolveShellyCloudControlV1(saved);
    assert.equal(
      target?.url,
      "https://shelly-46-eu.shelly.cloud/device/relay/control"
    );
    assert.equal(
      resolveShellyCloudControlV1({
        ...saved,
        shellyServerUri:
          "https://shelly-46-eu.shelly.cloud/device/relay/control/ ",
      })?.url,
      "https://shelly-46-eu.shelly.cloud/device/relay/control"
    );
    const calls: string[] = [];
    setShellyCloudFetchForTestV1(async (url, init) => {
      calls.push(`${url}\n${init.body}`);
      return { ok: true, status: 200 };
    });
    const sent = await runShellyColdPowerCycleFromConfigV1({
      siteId: SITE,
    });
    assert.equal(sent.ok, true);
    assert.equal(sent.dryRun, false);
    assert.match(calls[0] || "", /\/device\/relay\/control\n/);
    assert.doesNotMatch(calls[0] || "", /cloud\/ ,/);
    assert.match(calls[0] || "", /turn=off/);
    assert.match(calls[0] || "", /timer=5/);
  });

  it("does not post when Shelly integration is OFF", async () => {
    updateHomeShellyFailsafeV1(SITE, {
      shellyEnabled: false,
      autoRebootEnabled: false,
      shellyServerUri: "https://shelly-46-eu.shelly.cloud",
      shellyDeviceId: "device-off",
      shellyAuthKey: "off-secret",
      lastAutoRebootAt: null,
    });
    let calls = 0;
    setShellyCloudFetchForTestV1(async () => {
      calls += 1;
      return { ok: true, status: 200 };
    });
    const manual = await runShellyColdPowerCycleFromConfigV1({
      siteId: SITE,
    });
    const auto = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(manual.ok, false);
    assert.match(manual.message, /OFFのため送信しません/);
    assert.equal(auto.triggered, false);
    assert.equal(calls, 0);
  });

  it("keeps the 30 minute lock and stops a third kick in one outage", async () => {
    updateHomeShellyFailsafeV1(SITE, {
      shellyEnabled: true,
      shellyServerUri: "https://shelly-46-eu.shelly.cloud",
      shellyDeviceId: "device-lock",
      shellyAuthKey: "lock-secret",
      autoKickCount: 0,
      lastAutoRebootAt: null,
    });
    let calls = 0;
    setShellyCloudFetchForTestV1(async () => {
      calls += 1;
      return { ok: true, status: 200 };
    });
    const first = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    const cooling = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(first.triggered, true);
    assert.equal(cooling.triggered, false);
    assert.match(cooling.skippedReason || "", /30/);
    assert.equal(calls, 1);
    updateHomeShellyFailsafeV1(SITE, {
      autoKickCount: 2,
      lastAutoRebootAt: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    });
    const capped = await maybeTriggerShellyAutoRebootV1({
      siteId: SITE,
      buildingLabel: "主装置",
    });
    assert.equal(capped.triggered, false);
    assert.match(capped.skippedReason || "", /リトライ上限/);
    assert.equal(calls, 1);
  });

  it("posts to Shelly Cloud when SHELLY_MODE is mock outside tests", async () => {
    assert.equal(
      shellyCloudRelayIsDryRunV1({
        nodeEnv: "production",
        hasTestFetcher: false,
      }),
      false
    );
    assert.equal(
      shellyCloudRelayIsDryRunV1({
        nodeEnv: "test",
        hasTestFetcher: false,
      }),
      true
    );
    const prevEnv = process.env.NODE_ENV;
    const prevMode = process.env.SHELLY_MODE;
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: string }> = [];
    try {
      process.env.NODE_ENV = "production";
      process.env.SHELLY_MODE = "mock";
      setShellyCloudFetchForTestV1(null);
      updateHomeShellyFailsafeV1(SITE, {
        shellyEnabled: true,
        shellyServerUri: "https://shelly-46-eu.shelly.cloud/,",
        shellyDeviceId: "device-live",
        shellyChannel: 0,
        shellyAuthKey: "live-secret",
        lastAutoRebootAt: null,
        autoKickCount: 0,
      });
      globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          body: String(init?.body ?? ""),
        });
        return new Response(JSON.stringify({ isok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;
      const sent = await runShellyColdPowerCycleFromConfigV1({
        siteId: SITE,
      });
      assert.equal(sent.ok, true);
      assert.equal(sent.dryRun, false);
      assert.equal(sent.message, SHELLY_CLOUD_REBOOT_OK_MESSAGE_V1);
      assert.equal(
        calls[0]?.url,
        "https://shelly-46-eu.shelly.cloud/device/relay/control"
      );
      assert.match(calls[0]?.body || "", /turn=off/);
      assert.match(calls[0]?.body || "", /timer=5/);
      assert.match(calls[0]?.body || "", /id=device-live/);
      assert.doesNotMatch(sent.message, /dry-run/);
      assert.doesNotMatch(sent.message, /live-secret/);
    } finally {
      globalThis.fetch = originalFetch;
      process.env.NODE_ENV = prevEnv;
      if (prevMode === undefined) delete process.env.SHELLY_MODE;
      else process.env.SHELLY_MODE = prevMode;
      setShellyCloudFetchForTestV1(null);
    }
  });

  it("turns Shelly Cloud errors into a Japanese reason", () => {
    const auth = explainShellyCloudRelayResponseV1(
      200,
      JSON.stringify({
        isok: false,
        errors: { invalid_token: "bad auth_key=super-secret" },
      })
    );
    assert.equal(auth.ok, false);
    assert.match(auth.message, /認証キーが正しくありません/);
    assert.doesNotMatch(auth.message, /super-secret/);
    const missing = explainShellyCloudRelayResponseV1(
      200,
      JSON.stringify({
        isok: false,
        errors: { device_not_found: "Device not found" },
      })
    );
    assert.match(missing.message, /デバイスIDが見つかりません/);
  });

  it("keeps backup and shelly controls off the customer screen", () => {
    const customer = fs.readFileSync(
      path.join(publicDir, "security-customer-v1.html"),
      "utf8"
    );
    const staff = fs.readFileSync(
      path.join(publicDir, "security-v1.html"),
      "utf8"
    );
    assert.doesNotMatch(customer, /sf-shelly-link-reboot/);
    assert.doesNotMatch(customer, /sf-infra-care/);
    assert.match(staff, /ShellyでPoE電源を5秒再起動/);
    assert.match(staff, /id="sf-infra-care"/);
    const tools = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-pro-tools-v1.js"
      ),
      "utf8"
    );
    assert.match(tools, /dryRun:\s*false/);
    assert.match(tools, /tisly_admin_token/);
    assert.match(tools, /function sanitizeShellyServerUri/);
    assert.match(tools, /Shelly連携がOFFのため送信しません/);
    assert.match(tools, /5秒後に自動復帰します/);
    assert.doesNotMatch(customer, /dryRun:\s*false/);
  });

  it("appends the infra-care knowledge seed without dropping it", async () => {
    const { listKnowledgeModuleItemsV1 } = await import(
      "../src/knowledge/knowledge-module-v1.js"
    );
    const listed = listKnowledgeModuleItemsV1();
    const card = listed.find(
      (item) => item.id === "kn-seed-infra-care-backup-ssl-shelly-001"
    );
    assert.ok(card);
    assert.match(card!.title, /VPS自動世代バックアップ/);
    for (const tag of [
      "#バックアップ",
      "#SSL監視",
      "#Shelly",
      "#コールドリブート",
      "#インフラ保守",
      "#TiSLY_Core",
    ]) {
      assert.ok(card!.tags.includes(tag), tag);
    }
  });
});
