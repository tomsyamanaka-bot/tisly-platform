/**
 * TiSLY HOME は板橋自宅だけを本番一覧にする。
 * 展示デモ3件と偽の呼出は出さない。
 * 警備側の豊島邸と板橋データは残す。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../src/app.js";
import {
  findHomeSiteV1,
  HOME_SHOWCASE_DEMO_IDS_V1,
} from "../src/home/home-sites-v1.js";
import {
  buildHomeOperatorDashboardV1,
  buildHomeQuickSwitchV1,
} from "../src/home/home-dashboard-v1.js";
import { buildHomeCustomerSiteOptionsV1 } from "../src/home/home-customer-facing-v1.js";
import { listSecurityFloorUiSitesV1 } from "../src/security-floor/security-floor-sites-v1.js";

const app = createApp();
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const ITABASHI = "HOME-JP-ITABASHI-LIVE";
const DEMO_NAMES = [
  "守谷 デモ邸（警報デモ）",
  "つくばモデルハウス",
  "Gold Coast Demo House",
];

describe("tisly home itabashi only", () => {
  it("lists only Itabashi and omits the three showcase homes", () => {
    const dash = buildHomeOperatorDashboardV1();
    const names = dash.sites.map((site) => site.displayName);
    assert.equal(dash.sites.length, 1);
    assert.equal(dash.totalSites, 1);
    assert.equal(dash.sites[0].siteId, ITABASHI);
    assert.match(dash.sites[0].displayName, /板橋自宅/);
    assert.equal(dash.sites[0].operationMode, "live");
    assert.equal(findHomeSiteV1(ITABASHI).customerCode, "TOMS001");
    for (const id of HOME_SHOWCASE_DEMO_IDS_V1) {
      assert.ok(!dash.sites.some((site) => site.siteId === id));
    }
    for (const name of DEMO_NAMES) {
      assert.ok(!names.includes(name));
    }
    assert.equal(dash.intercomRingingCount, 0);
    assert.equal(dash.securityAlertCount, 0);
    assert.equal(dash.overloadCount, 0);

    const options = buildHomeCustomerSiteOptionsV1();
    assert.deepEqual(
      options.map((site) => site.id),
      [ITABASHI]
    );
    const quick = buildHomeQuickSwitchV1();
    assert.deepEqual(
      quick.map((item) => item.siteId),
      [ITABASHI]
    );
  });

  it("does not arm a demo intercom or force the test-mode label", () => {
    const shared = fs.readFileSync(
      path.join(root, "server/public/js/features/home/home-shared-v1.js"),
      "utf8"
    );
    const operatorJs = fs.readFileSync(
      path.join(root, "server/public/js/features/home/home-operator-v1.js"),
      "utf8"
    );
    assert.match(shared, /isHomeShowcaseDemoClientV1/);
    assert.match(shared, /__TISLY_HOME_PRODUCTION = onlyItabashi/);
    assert.match(shared, /板橋自宅 実機連動/);
    assert.match(shared, /cache: "no-store"/);
    assert.doesNotMatch(operatorJs, /デモ物件を表示しています/);
    assert.match(operatorJs, /板橋自宅（TOMS001）/);
    const moriya = findHomeSiteV1("HOME-JP-MORIYA-ALERT");
    assert.equal(moriya.intercom.state, "ringing");
    const dash = buildHomeOperatorDashboardV1();
    assert.ok(!dash.sites.some((site) => site.intercomRinging));
  });

  it("keeps security homes for Itabashi and Toyoshima", async () => {
    const ids = listSecurityFloorUiSitesV1().map((site) => site.id);
    assert.ok(ids.includes("SEC-JP-ITABASHI-LIVE"));
    assert.ok(ids.includes("SEC-JP-TOYOSHIMA-001"));
    const toyoshima = findHomeSiteV1("HOME-JP-TOYOSHIMA");
    assert.equal(toyoshima.displayName.includes("豊島邸"), true);
    assert.equal(toyoshima.customerCode, "TOYOSHIMA001");
    const sec = await request(app).get(
      "/api/security-floor/v1/operator-sites"
    );
    assert.equal(sec.status, 200);
    const secIds = sec.body.sites.map(
      (site: { siteId: string }) => site.siteId
    );
    assert.ok(secIds.includes("SEC-JP-ITABASHI-LIVE"));
    assert.ok(secIds.includes("SEC-JP-TOYOSHIMA-001"));
    const toyFw = fs.readFileSync(
      path.join(root, "rp2350/firmware/toyoshima_security.py"),
      "utf8"
    );
    const itaFw = fs.readFileSync(
      path.join(root, "rp2350/firmware/security_light.py"),
      "utf8"
    );
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    ) as { version: string };
    assert.match(
      toyFw,
      new RegExp(
        `FIRMWARE_LOGIC_VERSION = "${pkg.version.replace(/\./g, "\\.")}"`
      )
    );
    assert.match(itaFw, /FIRMWARE_LOGIC_VERSION = "1\.6\.20"/);
  });

  it("serves Itabashi from the operator API without the showcase homes", async () => {
    const res = await request(app).get("/api/home/v1/operator");
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "no-store, no-cache, must-revalidate");
    const ids = res.body.dashboard.sites.map(
      (site: { siteId: string }) => site.siteId
    );
    assert.deepEqual(ids, [ITABASHI]);
    assert.equal(res.body.dashboard.totalSites, 1);
    assert.equal(res.body.dashboard.intercomRingingCount, 0);
    const names = res.body.dashboard.sites.map(
      (site: { displayName: string }) => site.displayName
    );
    for (const name of DEMO_NAMES) {
      assert.ok(!names.includes(name));
    }
  });
});
