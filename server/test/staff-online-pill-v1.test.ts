import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { staffOnlinePillModelV1 } from "../public/js/features/security/staff-online-pill-v1.js";

const publicDir = path.join(process.cwd(), "public");

describe("staff online pill colors", () => {
  it("uses green, red, and yellow for the three states", () => {
    const online = staffOnlinePillModelV1({
      online: true,
      confirmed: true,
    });
    assert.equal(online.text, "🟢 オンライン（正常）");
    assert.equal(online.className, "is-online");

    const offline = staffOnlinePillModelV1({
      online: false,
      confirmed: true,
    });
    assert.equal(offline.text, "🔴 オフライン（異常）");
    assert.equal(offline.className, "is-offline");

    const unknown = staffOnlinePillModelV1({
      online: null,
      confirmed: false,
    });
    assert.equal(unknown.text, "🟡 未確認");
    assert.equal(unknown.className, "is-caution");
  });

  it("keeps the header pill from staying green while offline", () => {
    const css = fs.readFileSync(
      path.join(publicDir, "css/features/security/security-floor-v1.css"),
      "utf8"
    );
    assert.match(css, /\.sf-online-pill\.is-offline/);
    assert.match(css, /\.sf-online-pill\.is-caution/);
    const operator = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-operator-v1.js"
      ),
      "utf8"
    );
    assert.match(operator, /paintStaffOnlinePill/);
    assert.doesNotMatch(operator, /● オフライン/);
  });
});
