import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-chatter-release-v1";
process.env.NODE_ENV = "test";
process.env.RATE_LIMIT_PROVIDER = "memory";
process.env.TISLY_DB_PATH = "./data/test-chatter-release-v1.db";
process.env.TISLY_CHATTER_SWEEP = "0";

const { default: request } = await import("supertest");
const { createApp } = await import("../src/app.js");
const { closeDatabase, getDatabase } = await import("../src/db/database.js");
const { signToken } = await import("../src/auth/jwt.js");
const {
  CHATTER_STAFF_TITLE_V1,
  chatterProtectViewV1,
  ingestChatterProtectV1,
  resetChatterProtectForTestV1,
} = await import("../src/home/home-chatter-protect-v1.js");
const { pickRealmTokenV1 } = await import(
  "../public/js/tisly-auth-realm-v1.js"
);
const { resetDeviceHealthForTestV1 } = await import(
  "../src/home/home-device-health-v1.js"
);

const app = createApp();
const TOYO = "HOME-JP-TOYOSHIMA";
const ITABASHI = "HOME-JP-ITABASHI-LIVE";

function staffToken(): string {
  return signToken({
    sub: "staff-chatter-release",
    username: "tisly-staff",
    role: "admin",
    scope: "platform",
  }).token;
}

function customerToken(): string {
  const row = getDatabase()
    .prepare(
      `SELECT customer_id FROM customers
       WHERE customer_code = ? COLLATE NOCASE`
    )
    .get("TOYOSHIMA001") as { customer_id: string } | undefined;
  assert.ok(row?.customer_id, "TOYOSHIMA001 の顧客行が必要");
  return signToken({
    sub: "cu-toyoshima-owner",
    username: "toyoshima001.owner",
    role: "owner",
    customerId: row.customer_id,
    customerCode: "TOYOSHIMA001",
    scope: "customer",
  }).token;
}

function armBoth(nowMs: number): void {
  resetChatterProtectForTestV1();
  resetDeviceHealthForTestV1();
  ingestChatterProtectV1({
    siteId: TOYO,
    di: 1,
    sensorName: "赤外線ビーム（遠）",
    phase: "enter",
    nowMs,
  });
  ingestChatterProtectV1({
    siteId: TOYO,
    di: 2,
    sensorName: "赤外線ビーム（近）",
    phase: "enter",
    nowMs,
  });
  ingestChatterProtectV1({
    siteId: ITABASHI,
    di: 1,
    sensorName: "駐車場センサー",
    phase: "enter",
    nowMs,
  });
}

describe("chatter protect staff release API", () => {
  after(() => {
    closeDatabase();
    try {
      fs.unlinkSync(path.resolve("data/test-chatter-release-v1.db"));
    } catch {
      /* テストDBは残さなくてよい */
    }
  });

  it("clears a quiet site from status and leaves the other site", async () => {
    const now = Date.now();
    armBoth(now - 16 * 60 * 1000);
    ingestChatterProtectV1({
      siteId: ITABASHI,
      di: 1,
      sensorName: "駐車場センサー",
      phase: "enter",
      nowMs: now,
    });
    const res = await request(app)
      .get("/api/home/v1/chatter-protect")
      .query({ siteId: "SEC-JP-TOYOSHIMA-001" });
    assert.equal(res.status, 200);
    assert.equal(res.body.active, false);
    assert.deepEqual(res.body.sensors, []);
    assert.equal(chatterProtectViewV1(ITABASHI).active, true);
  });

  it("lets staff release one site and rejects customer accounts", async () => {
    armBoth(Date.now());
    const body = { siteId: "SEC-JP-TOYOSHIMA-001" };
    const customer = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Authorization", `Bearer ${customerToken()}`)
      .set("Referer", "https://tisly.jp/customer")
      .send(body);
    assert.equal(customer.status, 403);
    assert.match(String(customer.body.error), /お客様画面/);
    assert.equal(chatterProtectViewV1(TOYO).active, true);

    const spoofed = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Authorization", `Bearer ${customerToken()}`)
      .set("Referer", "https://tisly.jp/app/security")
      .set("X-Tisly-Surface", "staff")
      .send(body);
    assert.equal(spoofed.status, 403);
    assert.equal(chatterProtectViewV1(TOYO).active, true);

    const anon = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Referer", "https://tisly.jp/app/security")
      .send(body);
    assert.equal(anon.status, 403);

    const fromCustomerPage = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Authorization", `Bearer ${staffToken()}`)
      .set("Referer", "https://tisly.jp/customer")
      .send(body);
    assert.equal(fromCustomerPage.status, 403);
    assert.equal(chatterProtectViewV1(TOYO).active, true);

    const staff = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Authorization", `Bearer ${staffToken()}`)
      .set("Referer", "https://tisly.jp/app/security")
      .set("X-Tisly-Surface", "staff")
      .send(body);
    assert.equal(staff.status, 200);
    assert.equal(staff.body.released, true);
    assert.equal(staff.body.active, false);
    assert.equal(chatterProtectViewV1(TOYO).sensors.length, 0);
    assert.equal(chatterProtectViewV1(ITABASHI).active, true);
    assert.equal(chatterProtectViewV1(ITABASHI).sensors[0]?.di, 1);
  });

  it("releases from /app with the staff token while a customer token remains", async () => {
    armBoth(Date.now());
    const staff = staffToken();
    const customer = customerToken();
    const picked = pickRealmTokenV1({
      surface: "staff",
      staff,
      customer,
      legacyAdmin: customer,
      legacySession: customer,
    });
    assert.equal(picked, staff);
    assert.equal(
      pickRealmTokenV1({
        surface: "customer",
        staff,
        customer,
        legacyAdmin: staff,
        legacySession: staff,
      }),
      customer
    );
    const denied = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Authorization", `Bearer ${customer}`)
      .set("X-Tisly-Surface", "customer")
      .set("Referer", "https://tisly.jp/customer")
      .send({ siteId: ITABASHI });
    assert.equal(denied.status, 403);
    const ok = await request(app)
      .post("/api/home/v1/chatter-protect/release")
      .set("Authorization", `Bearer ${picked}`)
      .set("X-Tisly-Surface", "staff")
      .set("Referer", "https://tisly.jp/app/security")
      .send({ siteId: ITABASHI });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.active, false);
    const next = ingestChatterProtectV1({
      siteId: ITABASHI,
      di: 1,
      sensorName: "駐車場センサー",
      phase: "enter",
      nowMs: Date.now(),
    });
    assert.equal(next.staffPush?.title, CHATTER_STAFF_TITLE_V1);
    assert.match(chatterProtectViewV1(ITABASHI).staffBadge, /段階1\/3/);
  });
});
