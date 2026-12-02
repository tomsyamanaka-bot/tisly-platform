/**
 * LINE見積APIは社内だけが呼べる。
 * 応答に画像データは戻さない。
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET = "test-jwt-line-quote-cost-v1";
process.env.CUSTOMER_DEMO_PASSWORD = "demo-remote-2026";
process.env.NODE_ENV = "test";
process.env.TISLY_DB_PATH = "./data/test-line-quote-cost-v1.db";
process.env.RATE_LIMIT_PROVIDER = "memory";
delete process.env.OPENAI_API_KEY;

const { default: request } = await import("supertest");
const { createApp } = await import("../src/app.js");
const { closeDatabase } = await import("../src/db/database.js");

const app = createApp();

async function surveyorLogin() {
  return request(app).post("/api/auth/customer/login").send({
    customerCode: "TOMS001",
    username: "toms001.surveyor",
    password: "demo-remote-2026",
  });
}

describe("LINE見積API", () => {
  let token = "";

  before(async () => {
    const login = await surveyorLogin();
    assert.equal(login.status, 200);
    token = login.body.token;
  });

  after(() => {
    closeDatabase();
  });

  it("未ログインは拒否する", async () => {
    const res = await request(app)
      .post("/api/estimate/parse-line-image")
      .send({ lineText: "カメラ 1台 1000円", taxMode: "exclusive" });
    assert.equal(res.status, 401);
  });

  it("文章から明細を返し画像は含めない", async () => {
    const lineText = "夜間カラーカメラ HV-800G2A5 4台 28,000円\n合計 112,000円";
    const res = await request(app)
      .post("/api/estimate/v1/parse-line-quote")
      .set("Authorization", `Bearer ${token}`)
      .send({ lineText, taxMode: "exclusive" });
    assert.equal(res.status, 200);
    assert.equal(res.body.staffOnly, true);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.items.length, 1);
    assert.equal(res.body.items[0].name, "夜間カラーカメラ HV-800G2A5");
    assert.equal(res.body.items[0].quantity, 4);
    assert.equal(res.body.items[0].unit, "台");
    assert.equal(res.body.items[0].unitPrice, 28000);
    assert.equal(Object.hasOwn(res.body, "imageBase64"), false);
    const raw = JSON.stringify(res.body);
    assert.equal(raw.includes("imageBase64"), false);
    const item = res.body.items[0];
    if (item.needsManualCost) {
      assert.equal(item.costPrice, null);
      assert.equal(item.lineRate, null);
    } else {
      assert.equal(typeof item.costPrice, "number");
      assert.ok(item.costPrice > 0);
    }
  });

  it("同じ入口を /api/estimate/parse-line-image でも受ける", async () => {
    const res = await request(app)
      .post("/api/estimate/parse-line-image")
      .set("Authorization", `Bearer ${token}`)
      .send({
        lineText: "存在しない特殊部材 ZZ-9999 1台 5,000円",
        taxMode: "inclusive",
      });
    assert.equal(res.status, 200);
    assert.equal(res.body.taxMode, "inclusive");
    assert.equal(res.body.items[0].needsManualCost, true);
    assert.equal(res.body.items[0].costPrice, null);
    assert.equal(res.body.quoteInTax, 5000);
  });
});
