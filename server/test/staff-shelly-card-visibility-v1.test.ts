/**
 * 社内の Shelly カードは、
 * 4物件のどれを選んでもちょうど1枚。
 * お客様画面では0枚。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const publicDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../public"
);

const { staffShellyCardCountV1 } = await import(
  "../public/js/features/security/staff-shelly-card-v1.js"
);

const SITES = [
  {
    siteId: "SEC-JP-ITABASHI-LIVE",
    code: "TOMS001",
    name: "板橋自宅",
  },
  {
    siteId: "SEC-JP-TOYOSHIMA-001",
    code: "TOYOSHIMA001",
    name: "豊島邸",
  },
  {
    siteId: "SEC-JP-RYUGASAKI-001",
    code: "WASHMATE001",
    name: "ウォッシュメイト龍ヶ崎店",
  },
  {
    siteId: "SEC-JP-KEEPRISING-001",
    code: "KEEPRISING001",
    name: "Keep Rising",
  },
];

describe("staff Shelly card is one per selected property", () => {
  for (const site of SITES) {
    for (const lifecycleStatus of ["active", "demo", "archived"]) {
      for (const online of [true, false]) {
        it(`counts 1 for ${site.name} ${lifecycleStatus} online=${online}`, () => {
          const count = staffShellyCardCountV1({
            surface: "staff",
            siteId: site.siteId,
            customerCode: site.code,
            lifecycleStatus,
            online,
            modules: [],
          });
          assert.equal(count, 1);
        });
      }
    }
  }

  it("counts 1 for a future property with no modules", () => {
    assert.equal(
      staffShellyCardCountV1({
        surface: "staff",
        siteId: "SEC-JP-FUTURE-001",
        lifecycleStatus: "demo",
        online: false,
        modules: [],
      }),
      1
    );
  });

  it("counts 0 on the customer surface", () => {
    for (const site of SITES) {
      assert.equal(
        staffShellyCardCountV1({
          surface: "customer",
          siteId: site.siteId,
          lifecycleStatus: "active",
          online: true,
          modules: ["shelly"],
        }),
        0
      );
    }
  });

  it("keeps a single open card outside the floor shell", () => {
    const html = fs.readFileSync(
      path.join(publicDir, "security-v1.html"),
      "utf8"
    );
    const customer = fs.readFileSync(
      path.join(publicDir, "security-customer-v1.html"),
      "utf8"
    );
    const css = fs.readFileSync(
      path.join(publicDir, "css/features/security/security-floor-v1.css"),
      "utf8"
    );
    assert.equal(html.match(/id="sf-shelly-link"/g)?.length, 1);
    assert.equal(html.match(/id="sf-shelly-host"/g)?.length, 1);
    assert.match(
      html,
      /<details class="sf-pro-details" id="sf-shelly-link" open>/
    );
    assert.ok(
      html.indexOf('id="sf-shelly-link"') <
        html.indexOf('class="sf-soc-shell"')
    );
    assert.doesNotMatch(customer, /id="sf-shelly-link"/);
    assert.match(
      css,
      /body\.sf-soc:not\(\.sf-customer\) #sf-shelly-host/
    );
    assert.match(css, /body\.sf-customer #sf-shelly-host/);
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
    assert.match(tools, /pinStaffShellyCard\(/);
    assert.match(operator, /pinStaffShellyCard\(/);
  });
});
