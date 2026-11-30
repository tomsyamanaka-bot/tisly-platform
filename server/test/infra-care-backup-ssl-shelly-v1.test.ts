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
  buildShellyCloudSwitchBodyV1,
  buildShellyCloudSwitchRequestUrlV1,
  canonicalShellySiteIdV1,
  explainShellyCloudRelayResponseV1,
  getHomeShellyFailsafeV1,
  maybeTriggerShellyAutoRebootV1,
  maskHomeShellyFailsafeV1,
  purgeLeakedShellyConfigsV1,
  resolveShellyCloudControlV1,
  runShellyColdPowerCycleFromConfigV1,
  sanitizeShellyServerUriV1,
  setShellyCloudFetchForTestV1,
  shellyAutoRebootLockMsV1,
  shellyCloudRelayIsDryRunV1,
  shellyHeartbeatGapDueV1,
  updateHomeShellyFailsafeV1,
} = await import("../src/home/home-shelly-failsafe-v1.js");
const { listSystemLogsV1 } = await import(
  "../src/home/home-system-log-v1.js"
);
const {
  SHELLY_CUSTOMER_BLOCK_MESSAGE_V1,
  shellyColdRebootBlockedReasonV1,
  shellyRebootSurfaceFromRequestV1,
} = await import("../src/home/shelly-reboot-guard-v1.js");

const SITE = "HOME-INFRA-CARE-TEST";
const DAY = 24 * 60 * 60 * 1000;
const SWITCH_PATH = "/v2/devices/api/set/switch";

function switchUrl(authKey: string): string {
  return (
    "https://shelly-46-eu.shelly.cloud" +
    SWITCH_PATH +
    "?auth_key=" +
    encodeURIComponent(authKey)
  );
}

function assertSwitchJson(
  body: string,
  deviceId: string,
  channel: number
): void {
  const payload = JSON.parse(body) as {
    id?: unknown;
    channel?: unknown;
    on?: unknown;
    toggle_after?: unknown;
    auth_key?: unknown;
    turn?: unknown;
    timer?: unknown;
  };
  assert.equal(payload.id, deviceId);
  assert.equal(payload.on, false);
  assert.equal(payload.toggle_after, 5);
  assert.equal(typeof payload.toggle_after, "number");
  assert.equal(payload.channel, channel);
  assert.equal(typeof payload.channel, "number");
  assert.equal(payload.auth_key, undefined);
  assert.equal(payload.turn, undefined);
  assert.equal(payload.timer, undefined);
  assert.match(body, /"on":false/);
  assert.match(body, /"toggle_after":5/);
  assert.doesNotMatch(body, /"toggle_after":"/);
  assert.doesNotMatch(body, /"channel":"/);
}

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

  it("sends v2 switch off with toggle_after 5 and keeps the lock", async () => {
    assert.equal(SHELLY_FAILSAFE_MAX_RETRIES_V1, 2);
    assert.equal(shellyAutoRebootLockMsV1(15), 30 * 60 * 1000);
    assert.equal(shellyHeartbeatGapDueV1(10 * 60 * 1000), false);
    assert.equal(
      shellyHeartbeatGapDueV1(10 * 60 * 1000 + 30 * 1000),
      true
    );
    const secret = "infra-care-secret-value";
    const body = buildShellyCloudSwitchBodyV1({
      deviceId: "device-1",
      channel: 0,
    });
    assertSwitchJson(body, "device-1", 0);
    const channelTwo = buildShellyCloudSwitchBodyV1({
      deviceId: "device-1",
      channel: 2,
    });
    assertSwitchJson(channelTwo, "device-1", 2);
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

    const calls: Array<{
      url: string;
      body: string;
      method: string;
      contentType: string;
    }> = [];
    setShellyCloudFetchForTestV1(async (url, init) => {
      calls.push({
        url,
        body: init.body,
        method: init.method,
        contentType: init.headers["Content-Type"] || "",
      });
      return {
        ok: true,
        status: 200,
        bodyText: JSON.stringify({ isok: true }),
      };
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
    assert.equal(calls[0]?.method, "POST");
    assert.equal(calls[0]?.contentType, "application/json");
    assert.equal(calls[0]?.url, switchUrl(secret));
    assertSwitchJson(calls[0]?.body || "", "device-1", 0);
    assert.doesNotMatch(calls[0]?.body || "", new RegExp(secret));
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
      "https://shelly-46-eu.shelly.cloud" + SWITCH_PATH
    );
    assert.equal(
      resolveShellyCloudControlV1({
        ...saved,
        shellyServerUri:
          "https://shelly-46-eu.shelly.cloud/device/relay/control/ ",
      })?.url,
      "https://shelly-46-eu.shelly.cloud" + SWITCH_PATH
    );
    assert.equal(
      buildShellyCloudSwitchRequestUrlV1(
        "https://shelly-46-eu.shelly.cloud/device/relay/control/ ",
        "a+b/c=&"
      ),
      "https://shelly-46-eu.shelly.cloud" +
        SWITCH_PATH +
        "?auth_key=" +
        encodeURIComponent("a+b/c=&")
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
    assert.match(calls[0] || "", /\/v2\/devices\/api\/set\/switch\?/);
    assert.match(calls[0] || "", /auth_key=uri-secret/);
    assert.doesNotMatch(calls[0] || "", /relay\/control/);
    assert.doesNotMatch(calls[0] || "", /cloud\/ ,/);
    assertSwitchJson(
      (calls[0] || "").split("\n").slice(1).join("\n"),
      "device-uri",
      0
    );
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
    const prevDry = process.env.SHELLY_DRY_RUN;
    const originalFetch = globalThis.fetch;
      const calls: Array<{
        url: string;
        body: string;
        method: string;
        contentType: string;
      }> = [];
      try {
        process.env.NODE_ENV = "production";
        process.env.SHELLY_MODE = "mock";
        process.env.SHELLY_DRY_RUN = "1";
        assert.equal(
          shellyCloudRelayIsDryRunV1({
            nodeEnv: "production",
            hasTestFetcher: false,
            shellyDryRunEnv: "1",
          }),
          false
        );
        setShellyCloudFetchForTestV1(null);
        updateHomeShellyFailsafeV1(SITE, {
          shellyEnabled: true,
          shellyServerUri: "https://shelly-46-eu.shelly.cloud/,",
          shellyDeviceId: "device-live",
          shellyChannel: 1,
          shellyAuthKey: "live-secret",
          lastAutoRebootAt: null,
          autoKickCount: 0,
        });
        globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
          const headers = new Headers(init?.headers);
          calls.push({
            url: String(url),
            body: String(init?.body ?? ""),
            method: String(init?.method || ""),
            contentType: headers.get("content-type") || "",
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
        assert.equal(calls[0]?.method, "POST");
        assert.equal(calls[0]?.contentType, "application/json");
        assert.equal(calls[0]?.url, switchUrl("live-secret"));
        assertSwitchJson(calls[0]?.body || "", "device-live", 1);
        assert.doesNotMatch(calls[0]?.body || "", /live-secret/);
        assert.doesNotMatch(sent.message, /dry-run/);
        assert.doesNotMatch(sent.message, /live-secret/);
    } finally {
      globalThis.fetch = originalFetch;
      process.env.NODE_ENV = prevEnv;
      if (prevMode === undefined) delete process.env.SHELLY_MODE;
      else process.env.SHELLY_MODE = prevMode;
      if (prevDry === undefined) delete process.env.SHELLY_DRY_RUN;
      else process.env.SHELLY_DRY_RUN = prevDry;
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
    const offline = explainShellyCloudRelayResponseV1(
      400,
      JSON.stringify({
        error: "DEVICE_OFFLINE",
        data: { messages: ["The device is offline"] },
      })
    );
    assert.equal(offline.ok, false);
    assert.match(offline.message, /デバイスがオフラインです/);
    assert.match(offline.message, /Shellyへの送信に失敗しました/);
  });

  it("puts the cloud error on the toast text and the system log", async () => {
    const secret = "err-secret-value";
    updateHomeShellyFailsafeV1(SITE, {
      shellyEnabled: true,
      shellyServerUri: "https://shelly-46-eu.shelly.cloud",
      shellyDeviceId: "device-err",
      shellyChannel: 0,
      shellyAuthKey: secret,
      lastAutoRebootAt: null,
    });
    const errors: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map((item) => String(item)).join(" "));
    };
    try {
      setShellyCloudFetchForTestV1(async (url, init) => {
        assert.equal(url, switchUrl(secret));
        assert.equal(init.method, "POST");
        assert.equal(init.headers["Content-Type"], "application/json");
        assertSwitchJson(init.body, "device-err", 0);
        return {
          ok: false,
          status: 401,
          bodyText: JSON.stringify({
            isok: false,
            errors: { invalid_key: "auth_key=err-secret-value rejected" },
          }),
        };
      });
      const sent = await runShellyColdPowerCycleFromConfigV1({
        siteId: SITE,
      });
      assert.equal(sent.ok, false);
      assert.match(sent.message, /認証キーが正しくありません/);
      assert.doesNotMatch(sent.message, /err-secret-value/);
      const logged = errors.join("\n");
      assert.match(logged, /5秒再起動に失敗/);
      assert.match(logged, /認証キーが正しくありません/);
      assert.doesNotMatch(logged, /err-secret-value/);
      const rows = listSystemLogsV1({ siteId: SITE, limit: 5 });
      assert.match(rows[0]?.message || "", /認証キーが正しくありません/);
      assert.equal(rows[0]?.detail?.ok, false);
      assert.match(String(rows[0]?.detail?.error || ""), /認証キー/);
      assert.doesNotMatch(JSON.stringify(rows[0]?.detail), /err-secret-value/);
    } finally {
      console.error = original;
    }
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
    assert.doesNotMatch(tools, /dryRun:\s*true/);
    assert.match(tools, /currentShellySiteId/);
    assert.match(tools, /tisly_admin_token/);
    assert.match(tools, /X-Tisly-Surface/);
    assert.match(tools, /function shellyTokenIsStaff/);
    assert.match(tools, /お客様画面からは電源再起動を送れません/);
    assert.match(tools, /function sanitizeShellyServerUri/);
    const authJs = fs.readFileSync(
      path.join(publicDir, "js/customer-auth.js"),
      "utf8"
    );
    assert.match(authJs, /X-Tisly-Surface/);
    const route = fs.readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "../src/api/routes/home.ts"
      ),
      "utf8"
    );
    assert.match(route, /shellyColdRebootBlockedReasonV1/);
    assert.doesNotMatch(
      route,
      /session\.scope === "customer"/
    );
    assert.match(tools, /Shelly連携がOFFのため送信しません/);
    assert.match(tools, /5秒後に自動復帰します/);
    assert.doesNotMatch(customer, /dryRun:\s*false/);
  });

  it("shows one Shelly card for every property", () => {
    const html = fs.readFileSync(
      path.join(publicDir, "security-v1.html"),
      "utf8"
    );
    const css = fs.readFileSync(
      path.join(
        publicDir,
        "css/features/security/toyoshima-security-v1.css"
      ),
      "utf8"
    );
    const tools = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-pro-tools-v1.js"
      ),
      "utf8"
    );
    const operator = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-operator-v1.js"
      ),
      "utf8"
    );
    assert.equal(html.match(/id="sf-shelly-link"/g)?.length, 1);
    assert.equal(html.match(/id="sf-shelly-host"/g)?.length, 1);
    const shellyAt = html.indexOf('id="sf-shelly-link"');
    const shellAt = html.indexOf('class="sf-soc-shell"');
    assert.ok(shellyAt > 0 && shellAt > shellyAt);
    assert.doesNotMatch(html, /電源フェイルセーフ設定/);
    assert.doesNotMatch(css, /#sf-shelly-link/);
    assert.match(operator, /pinStaffShellyCard\(/);
    const sites = [
      ["SEC-JP-ITABASHI-LIVE", "HOME-JP-ITABASHI-LIVE"],
      ["TOMS001", "HOME-JP-ITABASHI-LIVE"],
      ["SEC-JP-TOYOSHIMA-001", "HOME-JP-TOYOSHIMA"],
      ["SEC-JP-RYUGASAKI-001", "HOME-JP-RYUGASAKI"],
      ["WASHMATE001", "HOME-JP-RYUGASAKI"],
      ["SEC-JP-KEEPRISING-001", "HOME-JP-KEEPRISING"],
    ] as const;
    for (const [from, to] of sites) {
      assert.match(tools, new RegExp(from));
      assert.equal(canonicalShellySiteIdV1(from), to);
    }
    const future = canonicalShellySiteIdV1("SEC-JP-FUTURE-001");
    assert.equal(future, "SEC-JP-FUTURE-001");
    assert.notEqual(future, "HOME-JP-ITABASHI-LIVE");
  });

  it("keeps Shelly settings on the selected property only", () => {
    updateHomeShellyFailsafeV1("TOMS001", {
      shellyEnabled: true,
      shellyDeviceId: "dcda0ce31a38",
      shellyServerUri: " https://shelly-287-eu.shelly.cloud/ , ",
      shellyChannel: 0,
      shellyAuthKey: "itabashi-secret",
    });
    updateHomeShellyFailsafeV1("SEC-JP-RYUGASAKI-001", {
      shellyEnabled: false,
      shellyDeviceId: "",
      shellyServerUri: "",
      shellyAuthKey: "",
    });
    updateHomeShellyFailsafeV1("SEC-JP-TOYOSHIMA-001", {
      shellyEnabled: true,
      shellyDeviceId: "toyoshima-own",
      shellyServerUri: "https://shelly-9-eu.shelly.cloud/",
      shellyChannel: 1,
      shellyAuthKey: "toyoshima-secret",
    });
    const ita = getHomeShellyFailsafeV1("HOME-JP-ITABASHI-LIVE");
    assert.equal(ita.siteId, "HOME-JP-ITABASHI-LIVE");
    assert.equal(ita.shellyEnabled, true);
    assert.equal(ita.shellyDeviceId, "dcda0ce31a38");
    assert.equal(ita.shellyServerUri, "https://shelly-287-eu.shelly.cloud");
    assert.equal(ita.shellyChannel, 0);
    assert.equal(ita.shellyAuthKey, "itabashi-secret");
    const ryu = getHomeShellyFailsafeV1("HOME-JP-RYUGASAKI");
    assert.equal(ryu.siteId, "HOME-JP-RYUGASAKI");
    assert.equal(ryu.shellyEnabled, false);
    assert.equal(ryu.shellyDeviceId, "");
    assert.equal(ryu.shellyServerUri, "");
    assert.equal(ryu.shellyAuthKey, "");
    const toy = getHomeShellyFailsafeV1("HOME-JP-TOYOSHIMA");
    assert.equal(toy.shellyEnabled, true);
    assert.equal(toy.shellyDeviceId, "toyoshima-own");
    assert.equal(toy.shellyChannel, 1);
    assert.notEqual(toy.shellyAuthKey, "itabashi-secret");
    const keep = getHomeShellyFailsafeV1("SEC-JP-KEEPRISING-001");
    assert.equal(keep.siteId, "HOME-JP-KEEPRISING");
    assert.equal(keep.shellyEnabled, false);
    assert.equal(keep.shellyDeviceId, "");
    assert.equal(keep.shellyServerUri, "");
    updateHomeShellyFailsafeV1("SEC-JP-RYUGASAKI-001", {
      shellyEnabled: false,
      shellyDeviceId: "dcda0ce31a38",
      shellyServerUri: "https://shelly-287-eu.shelly.cloud",
      shellyChannel: 0,
      shellyAuthKey: "copied-key",
    });
    const leaked = getHomeShellyFailsafeV1("WASHMATE001");
    assert.equal(leaked.shellyEnabled, false);
    assert.equal(leaked.shellyDeviceId, "");
    assert.equal(leaked.shellyServerUri, "");
    assert.equal(leaked.shellyAuthKey, "");
    const kept = getHomeShellyFailsafeV1("HOME-JP-ITABASHI-LIVE");
    assert.equal(kept.shellyEnabled, true);
    assert.equal(kept.shellyDeviceId, "dcda0ce31a38");
    assert.equal(kept.shellyAuthKey, "itabashi-secret");
  });

  it("clears leaked Itabashi Shelly rows on other sites", async () => {
    updateHomeShellyFailsafeV1("HOME-JP-ITABASHI-LIVE", {
      shellyEnabled: true,
      shellyDeviceId: "dcda0ce31a38",
      shellyServerUri: "https://shelly-287-eu.shelly.cloud",
      shellyChannel: 0,
      shellyAuthKey: "keep-me",
    });
    const { getDatabase } = await import("../src/db/database.js");
    const leaked = {
      siteId: "SEC-JP-RYUGASAKI-001",
      autoRebootEnabled: false,
      shellyEnabled: false,
      shellyHost: "",
      shellyServerUri: "https://shelly-287-eu.shelly.cloud",
      shellyCloudId: "dcda0ce31a38",
      shellyDeviceId: "dcda0ce31a38",
      shellyChannel: 0,
      shellyAuthKey: "leaked-key",
      cooldownMinutes: 30,
      autoKickCount: 0,
      lastAutoRebootAt: null,
      updatedAt: new Date().toISOString(),
    };
    getDatabase()
      .prepare(
        `INSERT INTO home_shelly_failsafe_v1 (site_id, config_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(site_id) DO UPDATE SET
           config_json = excluded.config_json,
           updated_at = excluded.updated_at`
      )
      .run(
        "SEC-JP-RYUGASAKI-001",
        JSON.stringify(leaked),
        leaked.updatedAt
      );
    const cleared = purgeLeakedShellyConfigsV1();
    assert.ok(cleared.includes("HOME-JP-RYUGASAKI"));
    const ryu = getHomeShellyFailsafeV1("SEC-JP-RYUGASAKI-001");
    assert.equal(ryu.shellyEnabled, false);
    assert.equal(ryu.shellyDeviceId, "");
    assert.equal(ryu.shellyAuthKey, "");
    assert.equal(ryu.shellyServerUri, "");
    const ita = getHomeShellyFailsafeV1("TOMS001");
    assert.equal(ita.shellyEnabled, true);
    assert.equal(ita.shellyDeviceId, "dcda0ce31a38");
    assert.equal(ita.shellyServerUri, "https://shelly-287-eu.shelly.cloud");
    assert.equal(ita.shellyChannel, 0);
    assert.equal(ita.shellyAuthKey, "keep-me");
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

describe("shelly cold reboot staff surface", () => {
  it("allows a staff role on /app when the token scope is customer", () => {
    const surface = shellyRebootSurfaceFromRequestV1({
      surfaceHeader: "staff",
      referer: "https://tisly.jp/app/security",
    });
    assert.equal(surface, "staff");
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: true,
        scope: "customer",
        role: "admin",
        surface,
      }),
      null
    );
    for (const role of [
      "super_admin",
      "manager",
      "installer",
      "maintenance",
      "surveyor",
    ]) {
      assert.equal(
        shellyColdRebootBlockedReasonV1({
          hasSession: true,
          scope: "customer",
          role,
          surface: "staff",
        }),
        null,
        role
      );
    }
  });

  it("blocks customer screens and owner or viewer roles", () => {
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: true,
        scope: "customer",
        role: "owner",
        surface: "staff",
      }),
      SHELLY_CUSTOMER_BLOCK_MESSAGE_V1
    );
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: true,
        scope: "customer",
        role: "viewer",
        surface: shellyRebootSurfaceFromRequestV1({
          surfaceHeader: "staff",
          referer: "https://tisly.jp/customer/security",
        }),
      }),
      SHELLY_CUSTOMER_BLOCK_MESSAGE_V1
    );
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: true,
        scope: "platform",
        role: "super_admin",
        surface: "customer",
      }),
      SHELLY_CUSTOMER_BLOCK_MESSAGE_V1
    );
    assert.equal(
      shellyRebootSurfaceFromRequestV1({
        surfaceHeader: "staff",
        referer: "https://tisly.jp/customer",
      }),
      "customer"
    );
  });

  it("keeps platform staff and a tokenless staff screen", () => {
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: true,
        scope: "platform",
        role: "super_admin",
        surface: "unknown",
      }),
      null
    );
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: false,
        scope: null,
        role: null,
        surface: "staff",
      }),
      null
    );
    assert.equal(
      shellyColdRebootBlockedReasonV1({
        hasSession: false,
        scope: null,
        role: null,
        surface: "customer",
      }),
      SHELLY_CUSTOMER_BLOCK_MESSAGE_V1
    );
  });
});
