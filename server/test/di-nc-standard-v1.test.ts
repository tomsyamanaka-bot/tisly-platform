/**
 * ルール14の追記と、既存データの非破壊を見る。
 * ナレッジ、台帳、LINE見積、HOME、OTA予約。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-di-nc-"));
process.env.NODE_ENV = "test";
process.env.KNOWLEDGE_MODULE_DATA_DIR = dataDir;
process.env.KNOWLEDGE_MODULE_UPLOAD_DIR = path.join(dataDir, "uploads");
process.env.JWT_SECRET = "test-jwt-di-nc-standard-v1";
process.env.TISLY_DB_PATH = path.join(dataDir, "di-nc.db");
process.env.RATE_LIMIT_PROVIDER = "memory";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

const { listKnowledgeModuleItemsV1 } = await import(
  "../src/knowledge/knowledge-module-v1.js"
);
const { DI_NC_STANDARD_MODULE_SEED_IDS } = await import(
  "../src/knowledge/knowledge-di-nc-standard-seed-v1.js"
);
const { CHATTER_PROTECT_MODULE_SEED_IDS } = await import(
  "../src/knowledge/knowledge-chatter-protect-seed-v1.js"
);
const {
  buildCustomerSiteProfileCloneV1,
  defaultDiContactTypeV1,
} = await import(
  "../src/shared/customer/customer-site-profile-clone-v1.js"
);
const { isLaborWorkItemNameV1, parseLineQuoteTextV1 } = await import(
  "../src/estimate/line-quote-cost-v1.js"
);
const { listHomeUiSitesV1, HOME_ITABASHI_LIVE_SITE_ID_V1 } = await import(
  "../src/home/home-sites-v1.js"
);
const { findSecuritySiteV1 } = await import(
  "../src/security-floor/security-floor-sites-v1.js"
);
const { closeDatabase } = await import("../src/db/database.js");

after(() => {
  closeDatabase();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("DI NC standard does not drop existing records", () => {
  it("appends the DI card and keeps older knowledge", () => {
    const listed = listKnowledgeModuleItemsV1();
    const card = listed.find(
      (item) => item.id === DI_NC_STANDARD_MODULE_SEED_IDS[0]
    );
    assert.ok(card);
    assert.equal(
      card?.title,
      "RP2350 DIセンサー基本仕様（B接点NC標準・断線検知とLEDの見方）"
    );
    assert.match(String(card?.summary), /B接点（NC）/);
    assert.match(String(card?.body), /LED 点灯/);
    assert.match(String(card?.body), /NO/);
    assert.ok(
      listed.some((item) => item.id === CHATTER_PROTECT_MODULE_SEED_IDS[0])
    );
    assert.ok(listed.some((item) => item.id === "kn-seed-ew-ph-cal-001"));
    const ids = listed.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it("keeps the device ledger and marks both homes NC", () => {
    const ledger = fs.readFileSync(
      path.join(root, "docs/CUSTOMER_DEVICES.md"),
      "utf8"
    );
    assert.match(ledger, /TOYOSHIMA001/);
    assert.match(ledger, /TOMS001/);
    assert.match(ledger, /板橋自宅の DI1\/DI2 は A接点（NO）のまま/);
    assert.match(ledger, /ルール14/);
    assert.match(ledger, /DI1 遠 \| `NC`/);
    assert.match(ledger, /DI1 駐車場 \| `NC`/);
    const vision = fs.readFileSync(
      path.join(root, "docs/TISLY_MASTER_VISION.md"),
      "utf8"
    );
    assert.match(vision, /ルール14/);
    assert.match(vision, /板橋自宅の DI1 と DI2 は A接点（NO）のまま/);
    const rule = fs.readFileSync(
      path.join(root, ".cursor/rules/tisly-di-nc-rule-14.mdc"),
      "utf8"
    );
    assert.match(rule, /alwaysApply: true/);
    assert.match(rule, /contact_type/);
  });

  it("defaults a missing contact to NC and keeps an explicit NO", () => {
    assert.equal(defaultDiContactTypeV1(undefined), "NC");
    assert.equal(defaultDiContactTypeV1(""), "NC");
    assert.equal(defaultDiContactTypeV1("NO"), "NO");
    assert.equal(defaultDiContactTypeV1("A接点"), "NO");
    const itabashi = buildCustomerSiteProfileCloneV1({
      sourceCustomerCode: "TOMS001",
      newCustomerCode: "NCDI001",
      newDisplayName: "接点試験邸",
    });
    assert.equal(itabashi.ok, true);
    if (!itabashi.ok) return;
    assert.equal(itabashi.deviceBlueprint.di1Contact, "NC");
    assert.equal(itabashi.deviceBlueprint.di2Contact, "NC");
    assert.match(itabashi.customerDevicesMarkdownAppend, /DI1接点 \| NC/);
    const toyoshima = buildCustomerSiteProfileCloneV1({
      sourceCustomerCode: "TOYOSHIMA001",
      newCustomerCode: "NCDI002",
      newDisplayName: "豊島複製試験",
    });
    assert.equal(toyoshima.ok, true);
    if (!toyoshima.ok) return;
    assert.equal(toyoshima.deviceBlueprint.di1Contact, "NC");
    assert.equal(toyoshima.deviceBlueprint.di2Contact, "NC");
  });

  it("keeps LINE quotes, TiSLY HOME, and Toyoshima on the 1.2 line", () => {
    assert.equal(isLaborWorkItemNameV1("カメラ取付"), true);
    assert.equal(isLaborWorkItemNameV1("防犯カメラ"), false);
    const parsed = parseLineQuoteTextV1(
      [
        "田中",
        "夜間カラーカメラ HV-800G2A5 4台 28,000円",
        "カメラ取付 1式 12,000円",
      ].join("\n")
    );
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.items[0]?.name, "夜間カラーカメラ HV-800G2A5");
    assert.equal(parsed.items[0]?.unitPrice, 28000);
    assert.equal(isLaborWorkItemNameV1(parsed.items[1]?.name ?? ""), true);
    const homes = listHomeUiSitesV1();
    assert.ok(homes.some((site) => site.id === HOME_ITABASHI_LIVE_SITE_ID_V1));
    assert.equal(
      homes.filter((site) => site.id === "HOME-JP-TOYOSHIMA").length,
      0
    );
    const park = findSecuritySiteV1("SEC-JP-ITABASHI-LIVE").sensors.find(
      (sensor) => sensor.id === "my-di1-park"
    );
    const far = findSecuritySiteV1("SEC-JP-TOYOSHIMA-001").sensors.find(
      (sensor) => sensor.id === "tm-main-di1"
    );
    assert.equal(park?.contactType, "NC");
    assert.equal(far?.contactType, "NC");
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    ) as { version: string };
    const toyoshima = fs.readFileSync(
      path.join(root, "rp2350/firmware/toyoshima_security.py"),
      "utf8"
    );
    assert.match(pkg.version, /^1\.2\.\d+$/);
    assert.match(
      toyoshima,
      new RegExp(`FIRMWARE_LOGIC_VERSION = "${pkg.version}"`)
    );
    assert.match(toyoshima, /TOYOSHIMA_NC_CHANNELS = \(1, 2\)/);
    const light = fs.readFileSync(
      path.join(root, "rp2350/firmware/security_light.py"),
      "utf8"
    );
    assert.match(light, /FIRMWARE_LOGIC_VERSION = "1\.6\.20"/);
  });
});
