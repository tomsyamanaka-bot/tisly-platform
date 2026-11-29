/**
 * 家族ログイン、再発行、既存アカウントの維持、
 * 顧客画面からの管理API拒否。
 */
import { describe, it, before, after } from "node:test";
import fs from "fs";
import assert from "node:assert/strict";

process.env.JWT_SECRET = "test-jwt-customer-handover-accounts-v1";
process.env.CUSTOMER_DEMO_PASSWORD = "demo-remote-2026";
process.env.NODE_ENV = "test";
process.env.TISLY_DB_PATH = "./data/test-customer-handover-accounts-v1.db";
process.env.RATE_LIMIT_PROVIDER = "memory";

const { default: request } = await import("supertest");
const { createApp } = await import("../src/app.js");
const { closeDatabase, getDatabase } = await import("../src/db/database.js");
const { resetRateLimitsForTests } = await import("../src/security/rate-limit.js");
const { generateReadablePasswordV1 } = await import(
  "../src/shared/customer/customer-handover-accounts-v1.js"
);

const app = createApp();
const DEMO = "demo-remote-2026";

async function login(code: string, username: string, password: string) {
  return request(app).post("/api/auth/customer/login").send({
    customerCode: code,
    username,
    password,
  });
}

function ownerHash(): string {
  const row = getDatabase()
    .prepare(
      `SELECT password_hash FROM customer_users
       WHERE username = 'toyoshima001.owner'`
    )
    .get() as { password_hash: string };
  return row.password_hash;
}

describe("customer handover accounts", { concurrency: 1 }, () => {
  let staff = "";
  let resident = "";

  before(async () => {
    closeDatabase();
    const dbPath = process.env.TISLY_DB_PATH!;
    for (const file of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* 初回はファイルが無い */
      }
    }
    resetRateLimitsForTests();
    getDatabase();
    const admin = await login("TOMS001", "toms001.admin", DEMO);
    assert.equal(admin.status, 200, JSON.stringify(admin.body));
    staff = admin.body.token;
    const owner = await login("TOYOSHIMA001", "toyoshima001.owner", DEMO);
    assert.equal(owner.status, 200, JSON.stringify(owner.body));
    resident = owner.body.token;
  });

  after(() => closeDatabase());

  it("builds a readable password without ambiguous characters", () => {
    for (let i = 0; i < 40; i += 1) {
      const password = generateReadablePasswordV1();
      assert.equal(password.length, 12);
      assert.doesNotMatch(password, /[0Oo1lIi]/);
      assert.match(password, /[A-HJ-NP-Za-kmnp-z]/);
      assert.match(password, /[2-9]/);
    }
    assert.equal(generateReadablePasswordV1(10).length, 10);
  });

  it("adds a family login, blocks it when stopped, and rotates the password", async () => {
    const beforeHash = ownerHash();
    const added = await request(app)
      .post("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/family")
      .set("Authorization", `Bearer ${staff}`)
      .send({ username: "family01", displayName: "奥様スマホ" });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const password = String(added.body.password);
    assert.match(password, /^[A-HJ-NP-Za-kmnp-z2-9]{10,12}$/);
    assert.equal(added.body.passwordShownOnce, true);
    assert.equal(added.body.portalUrl, "https://tisly.jp/customer");
    assert.match(
      added.body.lineText,
      /ログインURL: https:\/\/tisly\.jp\/customer\n/
    );
    assert.doesNotMatch(added.body.lineText, /tisly\.jp\/customer\?/);
    assert.doesNotMatch(added.body.lineText, /siteId/);

    const family = await login("TOYOSHIMA001", "family01", password);
    assert.equal(family.status, 200, JSON.stringify(family.body));
    assert.equal(family.body.user.customerCode, "TOYOSHIMA001");

    const listed = await request(app)
      .get("/api/customer-portal/v1/admin/handover/TOYOSHIMA001")
      .set("Authorization", `Bearer ${staff}`);
    assert.equal(listed.status, 200);
    assert.equal(JSON.stringify(listed.body).includes(password), false);
    const row = listed.body.accounts.find(
      (item: { username: string }) => item.username === "family01"
    );
    assert.equal(row.displayName, "奥様スマホ");
    assert.equal(row.role, "viewer");
    assert.equal(row.status, "active");
    assert.equal("password" in row, false);
    assert.equal("password_hash" in row, false);
    assert.equal(listed.body.portalUrl, "https://tisly.jp/customer");

    const duplicate = await request(app)
      .post("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/family")
      .set("Authorization", `Bearer ${staff}`)
      .send({ username: "family01", displayName: "奥様スマホ" });
    assert.equal(duplicate.status, 400);

    const stopped = await request(app)
      .patch("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/family01")
      .set("Authorization", `Bearer ${staff}`)
      .send({ status: "suspended" });
    assert.equal(stopped.status, 200);
    assert.equal(stopped.body.account.status, "suspended");
    const blocked = await login("TOYOSHIMA001", "family01", password);
    assert.equal(blocked.status, 401);

    const resumed = await request(app)
      .patch("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/family01")
      .set("Authorization", `Bearer ${staff}`)
      .send({ status: "active" });
    assert.equal(resumed.status, 200);
    const resumedLogin = await login("TOYOSHIMA001", "family01", password);
    assert.equal(resumedLogin.status, 200);

    const reissued = await request(app)
      .post("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/reissue")
      .set("Authorization", `Bearer ${staff}`)
      .send({ username: "family01", password: "KeepSafe92" });
    assert.equal(reissued.status, 200);
    assert.equal(reissued.body.password, "KeepSafe92");
    const oldPw = await login("TOYOSHIMA001", "family01", password);
    assert.equal(oldPw.status, 401);
    const newPw = await login("TOYOSHIMA001", "family01", "KeepSafe92");
    assert.equal(newPw.status, 200);
    const afterList = await request(app)
      .get("/api/customer-portal/v1/admin/handover/TOYOSHIMA001")
      .set("Authorization", `Bearer ${staff}`);
    assert.equal(JSON.stringify(afterList.body).includes("KeepSafe92"), false);

    assert.equal(ownerHash(), beforeHash);
    const ownerStill = await login("TOYOSHIMA001", "toyoshima001.owner", DEMO);
    assert.equal(ownerStill.status, 200);

    const removed = await request(app)
      .delete("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/family01")
      .set("Authorization", `Bearer ${staff}`);
    assert.equal(removed.status, 200);
    const gone = await login("TOYOSHIMA001", "family01", "KeepSafe92");
    assert.equal(gone.status, 401);
    assert.equal(ownerHash(), beforeHash);
  });

  it("refuses to remove or stop the last primary account", async () => {
    const suspendAdmin = await request(app)
      .patch(
        "/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/toyoshima001.admin"
      )
      .set("Authorization", `Bearer ${staff}`)
      .send({ status: "suspended" });
    assert.equal(suspendAdmin.status, 200, JSON.stringify(suspendAdmin.body));
    const removeOwner = await request(app)
      .delete(
        "/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/toyoshima001.owner"
      )
      .set("Authorization", `Bearer ${staff}`);
    assert.equal(removeOwner.status, 400);
    assert.match(removeOwner.body.error, /最後の1件/);
    const stopOwner = await request(app)
      .patch(
        "/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/toyoshima001.owner"
      )
      .set("Authorization", `Bearer ${staff}`)
      .send({ status: "suspended" });
    assert.equal(stopOwner.status, 400);
    const restoreAdmin = await request(app)
      .patch(
        "/api/customer-portal/v1/admin/handover/TOYOSHIMA001/users/toyoshima001.admin"
      )
      .set("Authorization", `Bearer ${staff}`)
      .send({ status: "active" });
    assert.equal(restoreAdmin.status, 200);
    const ownerStill = await login("TOYOSHIMA001", "toyoshima001.owner", DEMO);
    assert.equal(ownerStill.status, 200);
  });

  it("hides the management API from the customer screen", async () => {
    const deniedGet = await request(app)
      .get("/api/customer-portal/v1/admin/handover/TOYOSHIMA001")
      .set("Authorization", `Bearer ${resident}`);
    assert.equal(deniedGet.status, 403);
    const deniedPost = await request(app)
      .post("/api/customer-portal/v1/admin/handover/TOYOSHIMA001/reissue")
      .set("Authorization", `Bearer ${resident}`)
      .send({ username: "toyoshima001.owner" });
    assert.equal(deniedPost.status, 403);
    const anon = await request(app).get(
      "/api/customer-portal/v1/admin/handover/TOYOSHIMA001"
    );
    assert.equal(anon.status, 401);

    const staffHtml = fs.readFileSync("public/security-v1.html", "utf8");
    const customerHtml = fs.readFileSync("public/customer-v1.html", "utf8");
    const customerSecurity = fs.readFileSync(
      "public/security-customer-v1.html",
      "utf8"
    );
    assert.match(staffHtml, /id="cls-card"/);
    assert.match(staffHtml, /customer-handover-sheet-v1\.js/);
    assert.equal(customerHtml.includes("cls-card"), false);
    assert.equal(customerHtml.includes("customer-handover-sheet-v1.js"), false);
    assert.equal(customerSecurity.includes("cls-card"), false);
    assert.equal(
      customerSecurity.includes("customer-handover-sheet-v1.js"),
      false
    );
    const client = fs.readFileSync(
      "public/js/features/security/customer-handover-sheet-v1.js",
      "utf8"
    );
    assert.match(client, /const PORTAL_URL = "https:\/\/tisly\.jp\/customer"/);
    assert.equal(client.includes("siteId="), false);
    assert.match(staffHtml, /id="cls-modal" hidden/);
    assert.match(staffHtml, /id="cls-open"/);
    assert.match(
      staffHtml,
      /顧客ログイン管理・引き渡しシート（<span id="cls-count">/
    );
    const modalAt = staffHtml.indexOf('id="cls-modal"');
    const listAt = staffHtml.indexOf('id="cls-accounts"');
    const opsAt = staffHtml.indexOf('id="sf-ops-safety"');
    assert.ok(modalAt > opsAt, "modal stays out of the top scroll");
    assert.ok(listAt > modalAt, "account list stays inside the modal");
    assert.equal(customerHtml.includes("cls-open"), false);
    assert.equal(customerHtml.includes("cls-modal"), false);
    assert.equal(customerSecurity.includes("cls-open"), false);
    assert.equal(customerSecurity.includes("cls-modal"), false);
    assert.match(client, /CUSTOMER_ROLES = new Set\(\["owner", "viewer"\]\)/);
    assert.match(client, /🔑 PW再発行/);
    assert.match(client, /data-act="sheet"/);
    assert.match(client, /\/reissue/);
    assert.match(client, /function openModal/);
    assert.match(client, /\$\("cls-staff"\)/);
    assert.match(staffHtml, /id="cls-staff" hidden/);
    const css = fs.readFileSync(
      "public/css/features/security/customer-handover-sheet-v1.css",
      "utf8"
    );
    assert.match(css, /\.cls-row-actions\s*\{[^}]*grid-template-columns:\s*1fr 1fr/s);
    assert.match(css, /\.cls-modal\[hidden\]/);
  });
});
