import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import fs from "fs";
import path from "path";

process.env.JWT_SECRET = "test-jwt-firmware-rp2350-ota-v1";
process.env.NODE_ENV = "test";
process.env.TISLY_DB_PATH = "./data/test-firmware-rp2350-ota-v1.db";
process.env.RATE_LIMIT_PROVIDER = "memory";

const { default: request } = await import("supertest");
const { createApp } = await import("../src/app.js");
const { closeDatabase } = await import("../src/db/database.js");
const {
  armTislyOtaForNewReleaseV1,
  listTislyOtaSiteProfilesV1,
  resetTislyOtaStoreForTestV1,
  resolveTislyOtaSiteKeyV1,
} = await import("../src/firmware/tisly-rp2350-ota-v1.js");

const app = createApp();

function logicVersion(fileName: string): string {
  const text = fs.readFileSync(
    path.resolve(process.cwd(), "../rp2350/firmware", fileName),
    "utf8"
  );
  const match = text.match(/FIRMWARE_LOGIC_VERSION = "(\d+\.\d+\.\d+)"/);
  if (!match) throw new Error(`missing logic version in ${fileName}`);
  return match[1];
}

function productSemver(): string {
  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "../package.json"), "utf8")
  ) as { version?: string };
  const match = String(pkg.version || "").match(/\d+\.\d+\.\d+/);
  if (!match) throw new Error("root package.json version missing");
  return match[0];
}

describe("firmware-rp2350-ota-v1", () => {
  before(() => {
    resetTislyOtaStoreForTestV1();
  });

  after(() => {
    closeDatabase();
    try {
      fs.unlinkSync(path.resolve("data/test-firmware-rp2350-ota-v1.db"));
    } catch {
      /* */
    }
  });

  it("resolves toyoshima and itabashi aliases", () => {
    assert.equal(resolveTislyOtaSiteKeyV1("HOME-JP-TOYOSHIMA"), "toyoshima");
    assert.equal(resolveTislyOtaSiteKeyV1("TOYOSHIMA001"), "toyoshima");
    assert.equal(resolveTislyOtaSiteKeyV1("SEC-JP-ITABASHI-LIVE"), "itabashi");
    assert.equal(resolveTislyOtaSiteKeyV1("all"), "all");
    assert.equal(resolveTislyOtaSiteKeyV1("toyoshima"), "toyoshima");
    assert.equal(resolveTislyOtaSiteKeyV1("SEC-JP-TOYOSHIMA-001"), "toyoshima");
    assert.equal(resolveTislyOtaSiteKeyV1("SEC-JP-TOSHIMA-001"), "toyoshima");
  });

  it("GET version keeps the site target without a global pending flag", async () => {
    resetTislyOtaStoreForTestV1();
    const res = await request(app).get("/api/firmware/toyoshima/version");
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.siteId, "toyoshima");
    assert.equal(res.body.version, logicVersion("toyoshima_security.py"));
    assert.equal(typeof res.body.checksum, "string");
    assert.equal(res.body.checksum.length, 64);
    assert.equal(res.body.pending, false);
    assert.equal(res.body.has_ota_update, false);
    assert.ok(res.body.files.includes("main.py"));
    assert.ok(res.body.skipFiles.includes("config.py"));
    assert.ok(res.body.files.includes("lib/tisly_rgb.py"));
    assert.ok(res.body.files.includes("tisly_self_test.py"));
    assert.equal(res.body.kitting.shippable, false);
    assert.equal(typeof res.body.kitting.label, "string");
  });

  it("GET script serves main.py and toyoshima_security.py", async () => {
    const main = await request(app).get(
      "/api/firmware/toyoshima/script?name=main.py"
    );
    assert.equal(main.status, 200);
    assert.match(main.text, /豊島邸/);
    assert.match(main.text, /toyoshima\/command/);
    assert.match(main.text, /_relay_gpio_level/);
    assert.match(main.text, /COMMAND_WAIT_MS = 0/);
    assert.match(main.text, /_channels_for_manual_cmd/);
    assert.match(main.text, /HIGH=コイルON を強制/);
    assert.match(main.text, /sensor_near/);
    assert.match(main.text, /BOARD_CH_GPIO = \{1: 17, 2: 18, 3: 19/);
    assert.match(main.text, /_resolve_pin_map/);
    assert.match(main.text, /SAFE_MODE/);
    assert.match(main.text, /_safe_mode_loop/);
    assert.match(main.text, /_safe_print/);
    assert.match(main.headers["content-type"] || "", /text\/plain/);

    const logic = await request(app).get(
      "/api/firmware/HOME-JP-TOYOSHIMA/script?file=toyoshima_security.py"
    );
    assert.equal(logic.status, 200);
    assert.match(logic.text, /ToyoshimaMainHouseController|heartbeat/);
    assert.match(
      logic.text,
      new RegExp(`FIRMWARE_LOGIC_VERSION = "${productSemver()}"`)
    );
    assert.match(logic.text, /rising fire/);
  });

  it("GET itabashi script serves board firmware", async () => {
    const res = await request(app).get(
      "/api/firmware/itabashi/script?name=security_light.py"
    );
    assert.equal(res.status, 200);
    assert.match(res.text, /SecurityLight|security_light|DI/);
    assert.match(res.text, /JST_OFFSET_SEC/);
    assert.match(res.text, /DO2\+DO3/);
  });

  it("production needs confirmation and all-sites is rejected", async () => {
    const production = await request(app)
      .post("/api/firmware/toyoshima/deploy")
      .send({ channel: "production" });
    assert.equal(production.status, 409);
    assert.equal(production.body.ok, false);
    const allSites = await request(app)
      .post("/api/firmware/all/deploy")
      .send({
        channel: "staging",
        allSites: true,
        confirmAllSites: true,
      });
    assert.equal(allSites.status, 400);
    assert.match(allSites.body.error, /all-sites/);
    const broadcast = await request(app)
      .post("/api/firmware/toyoshima/deploy")
      .send({
        channel: "staging",
        broadcast: true,
        siteId: "toyoshima",
      });
    assert.equal(broadcast.status, 400);
    assert.match(broadcast.body.error, /all-sites/);
  });

  it("POST deploy sets pending and has_ota_update", async () => {
    const deploy = await request(app)
      .post("/api/firmware/toyoshima/deploy")
      .send({ channel: "production", confirmProduction: true });
    assert.equal(deploy.status, 200);
    assert.equal(deploy.body.ok, true);
    assert.match(deploy.body.message, /予約/);
    assert.equal(deploy.body.sites[0].pending, true);
    assert.equal(deploy.body.sites[0].has_ota_update, true);

    const version = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.0.0"
    );
    assert.equal(version.body.has_ota_update, true);
    assert.notEqual(version.body.version, "1.0.0");
  });

  it("POST deploy binds currentSiteId even if path is stale itabashi", async () => {
    resetTislyOtaStoreForTestV1();
    const res = await request(app)
      .post("/api/firmware/itabashi/deploy")
      .send({
        channel: "staging",
        allSites: false,
        siteId: "SEC-JP-TOYOSHIMA-001",
        currentSiteId: "TOYOSHIMA001",
      });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.channel, "staging");
    assert.equal(res.body.sites.length, 1);
    assert.equal(res.body.sites[0].siteId, "toyoshima");
    assert.match(res.body.message, /豊島邸 へステージング配信を予約しました/);
    const version = await request(app).get(
      "/api/firmware/toyoshima/version?channel=staging&firmware_version=1.0.0"
    );
    assert.equal(version.body.has_ota_update, true);
    assert.equal(version.body.pending, true);
    assert.notEqual(version.body.version, "1.0.0");
  });

  it("POST TOYOSHIMA001 deploy targets toyoshima only", async () => {
    resetTislyOtaStoreForTestV1();
    const res = await request(app)
      .post("/api/firmware/TOYOSHIMA001/deploy")
      .send({
        channel: "production",
        currentSiteId: "toyoshima",
        confirmProduction: true,
      });
    assert.equal(res.status, 200);
    assert.equal(res.body.sites.length, 1);
    assert.equal(res.body.sites[0].siteId, "toyoshima");
    assert.match(res.body.message, /豊島邸 へ最新ファームウェア配信を予約しました/);
  });

  it("Toyoshima heartbeat returns pending OTA after selected-site deploy", async () => {
    resetTislyOtaStoreForTestV1();
    const deploy = await request(app)
      .post("/api/firmware/itabashi/deploy")
      .send({
        channel: "production",
        allSites: false,
        confirmProduction: true,
        currentSiteId: "TOYOSHIMA001",
      });
    assert.equal(deploy.body.sites[0].siteId, "toyoshima");
    const latest = String(deploy.body.sites[0].version);
    assert.match(latest, /^\d+\.\d+\.\d+$/);
    const hb = await request(app)
      .post("/api/home/v1/toyoshima/heartbeat")
      .send({
        building: "main",
        deviceId: "rp2350-toyoshima-main-01",
        firmware_version: "1.0.0",
        siteId: "HOME-JP-TOYOSHIMA",
      });
    assert.equal(hb.status, 200);
    assert.equal(hb.body.ok, true);
    assert.equal(hb.body.has_ota_update, true);
    assert.equal(hb.body.firmware_latest, latest);
    assert.equal(hb.body.ota.siteId, "toyoshima");
    assert.equal(hb.body.dashboard, undefined);
    assert.notEqual(hb.body.firmware_latest, "1.0.0");
    assert.deepEqual(hb.body.ota.files, ["boot.py", "lib/tisly_ota.py"]);
  });

  it("stream heartbeat offers the full Toyoshima bundle", async () => {
    resetTislyOtaStoreForTestV1();
    const hb = await request(app)
      .post("/api/home/v1/toyoshima/heartbeat")
      .send({
        building: "main",
        deviceId: "rp2350-toyoshima-main-01",
        firmware_version: "1.2.29",
        ota_engine: "stream",
        siteId: "HOME-JP-TOYOSHIMA",
      });
    assert.equal(hb.status, 200);
    assert.equal(hb.body.update_required, false);
    assert.equal(hb.body.has_ota_update, false);
    assert.ok(hb.body.ota.files.includes("main.py"));
    assert.ok(hb.body.ota.files.includes("toyoshima_security.py"));
    assert.ok(hb.body.ota.skipFiles.includes("config.py"));
  });

  it("picks the numeric firmware report, not lexicographic order", async () => {
    resetTislyOtaStoreForTestV1();
    const {
      recordTislyOtaDeviceFirmwareV1,
    } = await import("../src/firmware/tisly-rp2350-ota-v1.js");
    recordTislyOtaDeviceFirmwareV1({
      siteKey: "toyoshima",
      deviceId: "old-lex",
      firmwareVersion: "1.2.9",
    });
    recordTislyOtaDeviceFirmwareV1({
      siteKey: "toyoshima",
      deviceId: "rp2350-toyoshima-main-01",
      firmwareVersion: "1.2.61",
    });
    const version = await request(app).get("/api/firmware/toyoshima/version");
    assert.equal(version.status, 200);
    assert.equal(version.body.runningVersion, "1.2.61");
  });

  it("rejects bulk or missing site and accepts one site", async () => {
    resetTislyOtaStoreForTestV1();
    const missing = await request(app)
      .post("/api/firmware/ota")
      .send({ channel: "staging" });
    assert.equal(missing.status, 400);
    assert.match(missing.body.error, /siteId/);
    const many = await request(app)
      .post("/api/firmware/ota")
      .send({
        channel: "staging",
        siteId: ["toyoshima", "itabashi"],
      });
    assert.equal(many.status, 400);
    assert.match(many.body.error, /all-sites/);
    const one = await request(app)
      .post("/api/firmware/ota")
      .send({
        channel: "staging",
        tenantId: "SEC-JP-TOYOSHIMA-001",
        allSites: false,
      });
    assert.equal(one.status, 200);
    assert.equal(one.body.ok, true);
    assert.equal(one.body.sites.length, 1);
    assert.equal(one.body.sites[0].siteId, "toyoshima");
    const itabashi = await request(app).get(
      "/api/firmware/itabashi/version?channel=production"
    );
    assert.equal(itabashi.body.pending, false);
  });

  it("ships MicroPython OTA engine with A/B rollback", () => {
    const fw = path.resolve(process.cwd(), "../rp2350/firmware");
    const ota = fs.readFileSync(path.join(fw, "lib/tisly_ota.py"), "utf8");
    assert.match(ota, /main_new\.py|main_backup\.py/);
    assert.match(ota, /ota_engine=stream/);
    assert.match(ota, /sock\.recv\(/);
    assert.match(ota, /compile\(/);
    assert.match(ota, /machine\.reset|recover_if_needed/);
    const boot = fs.readFileSync(path.join(fw, "boot.py"), "utf8");
    assert.match(boot, /recover_if_needed|main_backup\.py/);
    const rgb = fs.readFileSync(path.join(fw, "lib/tisly_rgb.py"), "utf8");
    assert.match(rgb, /set_status/);
    assert.match(rgb, /SHIPPABLE|STATUS_SHIPPABLE/);
    const kit = fs.readFileSync(path.join(fw, "tisly_self_test.py"), "utf8");
    assert.match(kit, /shippable\.json/);
    assert.match(kit, /config\.json/);
  });

  it("heartbeat kitting fields mark shippable on version API", async () => {
    resetTislyOtaStoreForTestV1();
    const {
      recordTislyOtaDeviceFirmwareV1,
    } = await import("../src/firmware/tisly-rp2350-ota-v1.js");
    const recorded = recordTislyOtaDeviceFirmwareV1({
      siteKey: "itabashi",
      deviceId: "rp2350-itabashi-main-01",
      firmwareVersion: "1.0.0",
      shippable: true,
      rgbStatus: "SHIPPABLE",
      selfTest: {
        config: true,
        lan: true,
        heartbeat: true,
        ota: true,
      },
    });
    assert.equal(recorded.kitting.shippable, true);
    assert.equal(recorded.kitting.rgbStatus, "SHIPPABLE");
    const version = await request(app).get("/api/firmware/itabashi/version");
    assert.equal(version.body.kitting.shippable, true);
    assert.match(version.body.kitting.label, /出荷準備完了/);
  });

  it("POST /api/devices/firmware/ota stages toyoshima with force", async () => {
    resetTislyOtaStoreForTestV1();
    const res = await request(app)
      .post("/api/devices/firmware/ota")
      .send({
        siteId: "TOYOSHIMA001",
        channel: "production",
        confirmProduction: true,
        force: true,
      });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.sites[0].siteId, "toyoshima");
    assert.equal(res.body.sites[0].force, true);
    assert.equal(res.body.sites[0].pending, true);
  });

  it("GET toyoshima command returns queued live-kick", async () => {
    const { queueToyoshimaDeviceCommandV1 } = await import(
      "../src/home/home-toyoshima-command-queue-v1.js"
    );
    queueToyoshimaDeviceCommandV1({
      deviceId: "rp2350-toyoshima-main-01",
      command: "do1_on",
    });
    const res = await request(app).get(
      "/api/home/v1/toyoshima/command?deviceId=rp2350-toyoshima-main-01"
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.command, "do1_on");
    assert.equal(res.body.bypassSchedule, true);
    assert.equal(res.body.pipeline, "immediate");
    const empty = await request(app).get(
      "/api/home/v1/toyoshima/command?deviceId=rp2350-toyoshima-main-01"
    );
    assert.equal(empty.body.command, null);
  });

  it("GET toyoshima command waitMs returns queued live-kick", async () => {
    const {
      queueToyoshimaDeviceCommandV1,
      resetToyoshimaDeviceCommandQueueForTestV1,
    } = await import("../src/home/home-toyoshima-command-queue-v1.js");
    resetToyoshimaDeviceCommandQueueForTestV1();
    queueToyoshimaDeviceCommandV1({
      deviceId: "rp2350-toyoshima-main-01",
      command: "do2_on",
    });
    const res = await request(app).get(
      "/api/home/v1/toyoshima/command?deviceId=rp2350-toyoshima-main-01&waitMs=200"
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.command, "do2_on");
    assert.equal(res.body.pipeline, "immediate");
    assert.equal(res.body.forceRelayTest, true);
  });

  it("heartbeat piggybacks pending live-kick command", async () => {
    const {
      queueToyoshimaDeviceCommandV1,
      resetToyoshimaDeviceCommandQueueForTestV1,
    } = await import("../src/home/home-toyoshima-command-queue-v1.js");
    resetToyoshimaDeviceCommandQueueForTestV1();
    queueToyoshimaDeviceCommandV1({
      deviceId: "rp2350-toyoshima-main-01",
      command: "bulk_on",
    });
    const hb = await request(app)
      .post("/api/home/v1/toyoshima/heartbeat")
      .send({
        building: "main",
        deviceId: "rp2350-toyoshima-main-01",
        firmware_version: "1.0.0",
        siteId: "HOME-JP-TOYOSHIMA",
      });
    assert.equal(hb.status, 200);
    assert.equal(hb.body.command, "bulk_on");
    assert.deepEqual(hb.body.channels, [1, 2, 3]);
    assert.equal(hb.body.bypassSchedule, true);
    assert.equal(hb.body.pipeline, "immediate");
  });

  it("toyoshima firmware long-polls waitMs and HB piggyback", () => {
    const fw = fs.readFileSync(
      path.resolve(process.cwd(), "../rp2350/firmware/main_toyoshima.py"),
      "utf8"
    );
    assert.match(fw, /waitMs=/);
    assert.match(fw, /COMMAND_WAIT_MS/);
    assert.match(fw, /_stash_hb_command/);
    assert.match(fw, /LOOP_IDLE_MS/);
    assert.match(fw, /execute_manual_command/);
    assert.match(fw, /bypass schedule|bypass=1/);
    assert.match(fw, /payload\.get\("channels"\)/);
    assert.match(fw, /CH1\+CH2\+CH3/);
    assert.match(fw, /_channels_for_manual_cmd/);
    assert.match(fw, /HIGH=コイルON を強制/);
    assert.match(fw, /LOOP_IDLE_MS = 50/);
    assert.match(fw, /sensor_near/);
    assert.match(fw, /set_ch_output\(3, False\)/);
    const loop = fw.slice(fw.indexOf("while True:"));
    assert.ok(
      loop.indexOf("poll_inputs()") < loop.indexOf("payload = poll_command()")
    );
    assert.match(fw, /_flush_pending_events/);
    assert.match(fw, /event_retry_loop/);
    assert.match(fw, /event queued/);
    assert.match(fw, /mark_event_acked|event skip acked/);
    assert.match(fw, /_json_dumps_safe/);
    assert.match(fw, /http_post_timed/);
    assert.match(fw, /EVENT_HTTP_TIMEOUT_SEC/);
    assert.ok(
      loop.indexOf("_flush_pending_events()") <
        loop.indexOf("send_heartbeat_with_retry")
    );
  });

  it("older reported firmware gets the live bundle URL without a version bump", async () => {
    resetTislyOtaStoreForTestV1();
    const prod = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.17"
    );
    assert.equal(prod.status, 200);
    assert.equal(prod.body.pending, false);
    assert.equal(prod.body.has_ota_update, false);
    assert.equal(prod.body.update_required, false);
    assert.equal(prod.body.force, false);
    assert.deepEqual(prod.body.files, ["boot.py", "lib/tisly_ota.py"]);
    for (const item of prod.body.downloads) {
      const script = await request(app).get(item.url);
      assert.equal(script.status, 200, item.url);
      const hash = crypto
        .createHash("sha256")
        .update(script.text, "utf8")
        .digest("hex");
      assert.equal(hash, prod.body.checksums[item.name]);
    }
    const rawLib = await request(app).get(
      "/api/firmware/toyoshima/script?name=lib/tisly_ota.py"
    );
    assert.equal(rawLib.status, 200);
    assert.match(rawLib.text, /ota_engine=stream/);
    const stream = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.17&ota_engine=stream"
    );
    assert.equal(stream.body.pending, false);
    assert.equal(stream.body.update_required, false);
    assert.ok(stream.body.files.includes("toyoshima_security.py"));
    assert.ok(stream.body.files.includes("main.py"));
    assert.equal(String(prod.body.version), "1.2.17");
    assert.equal(
      String(prod.body.bundleVersion),
      logicVersion("toyoshima_security.py")
    );
    assert.match(String(prod.body.updateUrl), /\/api\/firmware\/toyoshima\/version/);
    assert.match(String(prod.body.scriptBaseUrl), /\/api\/firmware\/toyoshima\/script/);
    const offered = logicVersion("toyoshima_security.py");
    const same = await request(app).get(
      `/api/firmware/toyoshima/version?firmware_version=${offered}`
    );
    assert.equal(same.body.has_ota_update, false);
    assert.equal(same.body.update_required, false);
    assert.equal(same.body.force, false);
    assert.equal(same.body.version, offered);
    assert.equal(same.body.bundleVersion, offered);
    const currentSite = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.29"
    );
    assert.equal(currentSite.body.pending, false);
    assert.equal(currentSite.body.update_required, false);
    assert.equal(currentSite.body.version, "1.2.29");
    assert.equal(
      currentSite.body.bundleVersion,
      logicVersion("toyoshima_security.py")
    );
    const script = await request(app).get(
      "/api/firmware/toyoshima/script?name=toyoshima_security.py"
    );
    assert.doesNotMatch(script.text, /WASHMATE001|ryugasaki_security/);
    const drifted = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.20"
    );
    assert.equal(drifted.body.pending, false);
    assert.equal(drifted.body.update_required, false);
    assert.equal(drifted.body.version, "1.2.20");
    assert.equal(
      drifted.body.bundleVersion,
      logicVersion("toyoshima_security.py")
    );
    const itabashi = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.6"
    );
    assert.equal(itabashi.body.siteId, "itabashi");
    assert.equal(itabashi.body.version, "1.6.6");
    assert.equal(
      itabashi.body.bundleVersion,
      logicVersion("security_light.py")
    );
    assert.equal(itabashi.body.pending, false);
    assert.equal(itabashi.body.update_required, false);
    assert.equal(itabashi.body.files.includes("mmwave_gpio44.py"), true);
    assert.equal(itabashi.body.files.includes("matrix_lidar.py"), true);
    assert.equal(itabashi.body.files.includes("lib/tisly_wdt.py"), true);
    assert.equal(
      itabashi.body.files.includes("lib/tisly_chatter_guard.py"),
      true
    );
    const itabashiPrev = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.9"
    );
    assert.equal(itabashiPrev.body.pending, false);
    assert.equal(itabashiPrev.body.update_required, false);
    const itabashiCurrent = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.15"
    );
    assert.equal(itabashiCurrent.body.pending, false);
    assert.equal(itabashiCurrent.body.update_required, false);
    const itabashiLatest = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.17"
    );
    assert.equal(itabashiLatest.body.pending, false);
    assert.equal(itabashiLatest.body.update_required, false);
    assert.equal(itabashiLatest.body.has_ota_update, false);
    const itabashiBehind = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.16"
    );
    assert.equal(itabashiBehind.body.pending, false);
    assert.equal(itabashiBehind.body.update_required, false);
    const itabashi614 = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.14"
    );
    assert.equal(itabashi614.body.pending, false);
    assert.equal(itabashi614.body.update_required, false);
    const itabashi613 = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.13"
    );
    assert.equal(itabashi613.body.pending, false);
    assert.equal(itabashi613.body.update_required, false);
    const itabashiOneBehind = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.11"
    );
    assert.equal(itabashiOneBehind.body.pending, false);
    assert.equal(itabashiOneBehind.body.update_required, false);
    assert.equal(same.body.bundleVersion, prod.body.bundleVersion);
  });

  it("GET toyoshima version advertises the synced release and stages it", async () => {
    resetTislyOtaStoreForTestV1();
    const prod = await request(app).get("/api/firmware/toyoshima/version");
    assert.equal(prod.status, 200);
    assert.equal(prod.body.version, logicVersion("toyoshima_security.py"));
    assert.equal(prod.body.pending, false);
    const staging = await request(app).get(
      "/api/firmware/toyoshima/version?channel=staging"
    );
    assert.equal(staging.status, 200);
    assert.equal(
      staging.body.version,
      logicVersion("toyoshima_security.py")
    );
    assert.equal(staging.body.pending, false);
    assert.equal(staging.body.channel, "staging");
  });

  it("ryugasaki OTA ships only that store and keeps its own target", async () => {
    resetTislyOtaStoreForTestV1();
    const live = logicVersion("ryugasaki_security.py");
    const version = await request(app).get(
      `/api/firmware/WASHMATE001/version?firmware_version=${live}`
    );
    assert.equal(version.status, 200);
    assert.equal(version.body.siteId, "ryugasaki");
    assert.equal(version.body.version, live);
    assert.equal(version.body.update_required, false);
    assert.equal(version.body.force, false);
    const floor = await request(app).get(
      "/api/firmware/WASHMATE001/version?firmware_version=1.2.42"
    );
    assert.equal(floor.body.pending, false);
    assert.equal(floor.body.update_required, false);
    assert.equal(floor.body.version, "1.2.42");
    assert.equal(floor.body.bundleVersion, live);
    assert.equal(floor.body.force, false);
    const behind = await request(app).get(
      "/api/firmware/ryugasaki/version?firmware_version=1.2.41"
    );
    assert.equal(behind.body.pending, false);
    assert.equal(behind.body.update_required, false);
    assert.ok(version.body.files.includes("main.py"));
    assert.ok(version.body.files.includes("ryugasaki_security.py"));
    assert.equal(version.body.files.includes("toyoshima_security.py"), false);
    assert.equal(version.body.files.includes("security_light.py"), false);
    const main = await request(app).get(
      "/api/firmware/ryugasaki/script?name=main.py"
    );
    assert.equal(main.status, 200);
    assert.match(main.text, /龍ヶ崎/);
    assert.doesNotMatch(main.text, /toyoshima_security|ToyoshimaMainHouseController/);
    const older = await request(app).get(
      "/api/firmware/ryugasaki/version?firmware_version=1.2.20"
    );
    assert.equal(older.body.pending, false);
    assert.equal(older.body.update_required, false);
    const toyoshima = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.34"
    );
    assert.equal(toyoshima.body.version, "1.2.34");
    assert.equal(
      toyoshima.body.bundleVersion,
      logicVersion("toyoshima_security.py")
    );
    assert.equal(toyoshima.body.pending, false);
    assert.equal(toyoshima.body.update_required, false);
  });

  it("toyoshima one patch behind streams the live bundle", async () => {
    resetTislyOtaStoreForTestV1();
    const live = logicVersion("toyoshima_security.py");
    const parts = live.split(".").map((part) => Number(part));
    const previous = `${parts[0]}.${parts[1]}.${Math.max(0, parts[2] - 1)}`;
    const res = await request(app).get(
      `/api/firmware/toyoshima/version?firmware_version=${previous}&ota_engine=stream`
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.version, previous);
    assert.equal(res.body.bundleVersion, live);
    assert.equal(res.body.pending, false);
    assert.equal(res.body.update_required, false);
    assert.equal(res.body.has_ota_update, false);
    assert.equal(res.body.force, false);
    assert.ok(res.body.files.includes("main.py"));
    assert.ok(res.body.files.includes("toyoshima_security.py"));
    assert.ok(res.body.skipFiles.includes("config.py"));
  });

  it("a new release does not reserve every site", async () => {
    resetTislyOtaStoreForTestV1();
    const first = armTislyOtaForNewReleaseV1("9.9.1");
    assert.equal(first.armed, false);
    assert.deepEqual(first.sites, []);
    const toyoshima = await request(app).get(
      `/api/firmware/toyoshima/version?firmware_version=${logicVersion("toyoshima_security.py")}`
    );
    assert.equal(toyoshima.body.force, false);
    assert.equal(toyoshima.body.pending, false);
    assert.equal(toyoshima.body.update_required, false);
    assert.ok(toyoshima.body.skipFiles.includes("config.py"));
    const itabashi = await request(app).get(
      `/api/firmware/itabashi/version?firmware_version=${logicVersion("security_light.py")}`
    );
    assert.equal(itabashi.body.version, logicVersion("security_light.py"));
    assert.match(itabashi.body.version, /^1\.6\./);
    assert.equal(itabashi.body.force, false);
    assert.equal(itabashi.body.pending, false);
    const again = armTislyOtaForNewReleaseV1("9.9.1");
    assert.equal(again.armed, false);
    assert.deepEqual(again.sites, []);
    const behind = await request(app).get(
      "/api/firmware/keeprising/version?firmware_version=1.2.1"
    );
    assert.equal(behind.body.pending, false);
    assert.equal(behind.body.update_required, false);
    assert.equal(behind.body.force, false);
    assert.equal(behind.body.version, "1.2.1");
    assert.equal(
      behind.body.bundleVersion,
      logicVersion("keeprising_security.py")
    );
  });

  it("stages the common core without moving live site targets", async () => {
    const { TISLY_SITE_TARGET_VERSIONS_V1 } = await import(
      "../src/firmware/tisly-site-target-version-v1.js"
    );
    assert.equal(TISLY_SITE_TARGET_VERSIONS_V1.toyoshima, "1.2.77");
    assert.equal(TISLY_SITE_TARGET_VERSIONS_V1.itabashi, "1.6.15");
    assert.equal(TISLY_SITE_TARGET_VERSIONS_V1.ryugasaki, "1.2.42");
    assert.equal(TISLY_SITE_TARGET_VERSIONS_V1.keeprising, "1.2.69");
    assert.equal(resolveTislyOtaSiteKeyV1("HOME-JP-TOYOSHIMA"), "toyoshima");
    assert.equal(resolveTislyOtaSiteKeyV1("SEC-JP-ITABASHI-LIVE"), "itabashi");
    assert.equal(resolveTislyOtaSiteKeyV1("KEEPRISING001"), "keeprising");
    assert.equal(resolveTislyOtaSiteKeyV1("core"), "all");
    assert.equal(resolveTislyOtaSiteKeyV1("HOME-JP-CORE-BENCH"), "corebench");
    assert.equal(resolveTislyOtaSiteKeyV1("TISLYCORE001"), "corebench");
    const byKey = Object.fromEntries(
      listTislyOtaSiteProfilesV1().map((profile) => [profile.siteKey, profile])
    );
    assert.equal(byKey.toyoshima.fileMap["main.py"], "main_toyoshima.py");
    assert.equal(byKey.itabashi.fileMap["main.py"], "main.py");
    assert.equal(byKey.keeprising.fileMap["main.py"], "main_keeprising.py");
    assert.equal(byKey.ryugasaki.fileMap["main.py"], "main_ryugasaki.py");
    assert.equal(byKey.corebench.fileMap["main.py"], "tisly_core_main.py");
    assert.ok(byKey.corebench.skipFiles.includes("config.py"));
    resetTislyOtaStoreForTestV1();
    const staged = await request(app)
      .post("/api/firmware/corebench/deploy")
      .send({ channel: "staging", force: false });
    assert.equal(staged.status, 200);
    assert.equal(staged.body.channel, "staging");
    assert.equal(staged.body.sites.length, 1);
    assert.equal(staged.body.sites[0].siteId, "corebench");
    assert.equal(staged.body.sites[0].version, "0.3.0");
    assert.equal(staged.body.sites[0].force, false);
    assert.ok(staged.body.sites[0].files.includes("main.py"));
    assert.ok(staged.body.sites[0].skipFiles.includes("config.py"));
    const script = await request(app).get(
      "/api/firmware/corebench/script?channel=staging&name=main.py"
    );
    assert.equal(script.status, 200);
    assert.match(script.text, /CoreEngine/);
    assert.match(script.text, /ota_engine/);
    assert.doesNotMatch(script.text, /import tisly_/);
    const toyoshima = await request(app).get(
      "/api/firmware/toyoshima/script?name=main.py"
    );
    assert.equal(toyoshima.status, 200);
    assert.match(toyoshima.text, /豊島邸/);
    assert.doesNotMatch(toyoshima.text, /class CoreEngine/);
  });

  it("legacy auto pending stays off until one site is deployed", async () => {
    resetTislyOtaStoreForTestV1();
    const { getDatabase } = await import("../src/db/database.js");
    const legacy = {
      sites: {
        toyoshima: {
          version: "1.2.80",
          pending: true,
          pendingStaging: true,
          force: false,
          files: { "main.py": "print(1)" },
          stagingFiles: {},
          checksums: {},
          reported: {
            "rp2350-toyoshima-main-01": {
              deviceId: "rp2350-toyoshima-main-01",
              firmwareVersion: "1.2.80",
              reportedAt: "2026-11-30T00:00:00.000Z",
            },
          },
        },
        itabashi: {
          version: "1.6.16",
          pending: true,
          pendingStaging: false,
          force: true,
          files: {},
          stagingFiles: {},
          checksums: {},
          reported: {},
        },
      },
      updatedAt: "2026-11-30T00:00:00.000Z",
    };
    getDatabase()
      .prepare(
        `INSERT INTO tisly_rp2350_ota_v1 (id, state_json, updated_at)
         VALUES (?, ?, ?)`
      )
      .run("global", JSON.stringify(legacy), legacy.updatedAt);
    const toyoshima = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.80&ota_engine=stream"
    );
    assert.equal(toyoshima.body.pending, false);
    assert.equal(toyoshima.body.force, false);
    assert.equal(toyoshima.body.has_ota_update, false);
    assert.equal(toyoshima.body.update_required, false);
    const itabashi = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.10"
    );
    assert.equal(itabashi.body.pending, false);
    assert.equal(itabashi.body.force, false);
    assert.equal(itabashi.body.has_ota_update, false);
    const hb = await request(app)
      .post("/api/home/v1/toyoshima/heartbeat")
      .send({
        building: "main",
        deviceId: "rp2350-toyoshima-main-01",
        firmware_version: "1.2.80",
        ota_engine: "stream",
        siteId: "HOME-JP-TOYOSHIMA",
      });
    assert.equal(hb.body.has_ota_update, false);
    assert.equal(hb.body.update_required, false);
    const deploy = await request(app)
      .post("/api/firmware/toyoshima/deploy")
      .send({ channel: "production", confirmProduction: true });
    assert.equal(deploy.body.sites[0].pending, true);
    assert.equal(deploy.body.sites[0].has_ota_update, true);
    const itabashiAfter = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.10"
    );
    assert.equal(itabashiAfter.body.pending, false);
  });

  it("offers Itabashi 1.6.20 without reserving Toyoshima or Itabashi", async () => {
    resetTislyOtaStoreForTestV1();
    const itabashi = await request(app).get(
      "/api/firmware/itabashi/version?firmware_version=1.6.18"
    );
    assert.equal(itabashi.body.pending, false);
    assert.equal(itabashi.body.force, false);
    assert.equal(itabashi.body.has_ota_update, false);
    assert.equal(itabashi.body.update_required, false);
    assert.equal(itabashi.body.version, "1.6.18");
    assert.equal(itabashi.body.bundleVersion, "1.6.20");
    assert.equal(
      itabashi.body.bundleVersion,
      logicVersion("security_light.py")
    );
    const toyoshima = await request(app).get(
      "/api/firmware/toyoshima/version?firmware_version=1.2.91"
    );
    assert.equal(toyoshima.body.pending, false);
    assert.equal(toyoshima.body.force, false);
    assert.equal(toyoshima.body.has_ota_update, false);
    assert.equal(toyoshima.body.update_required, false);
    assert.equal(toyoshima.body.version, "1.2.91");
    assert.equal(
      toyoshima.body.bundleVersion,
      logicVersion("toyoshima_security.py")
    );
    assert.match(toyoshima.body.bundleVersion, /^1\.2\./);
  });
});
