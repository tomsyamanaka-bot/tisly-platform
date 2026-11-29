import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-handover-kn-"));
process.env.NODE_ENV = "test";
process.env.KNOWLEDGE_MODULE_DATA_DIR = dataDir;
process.env.KNOWLEDGE_MODULE_UPLOAD_DIR = path.join(dataDir, "uploads");

const { listKnowledgeModuleItemsV1 } = await import(
  "../src/knowledge/knowledge-module-v1.js"
);
const { CUSTOMER_HANDOVER_MODULE_SEED_IDS } = await import(
  "../src/knowledge/knowledge-customer-handover-seed-v1.js"
);

after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("customer handover knowledge seed", () => {
  it("appends the handover card without dropping older cards", () => {
    const listed = listKnowledgeModuleItemsV1();
    const card = listed.find(
      (item) => item.id === CUSTOMER_HANDOVER_MODULE_SEED_IDS[0]
    );
    assert.ok(card);
    assert.equal(
      card?.title,
      "【顧客運用DX】社内/app 顧客パスワード再発行・家族アカウント追加・引き渡しシート仕様"
    );
    for (const tag of [
      "#顧客管理",
      "#パスワード再発行",
      "#家族アカウント",
      "#引き渡しシート",
      "#3点認証",
      "#TiSLY_Core",
    ]) {
      assert.ok(card?.tags.includes(tag), tag);
    }
    assert.match(String(card?.body), /https:\/\/tisly\.jp\/customer/);
    assert.doesNotMatch(String(card?.body), /siteId=/);
    assert.ok(listed.some((item) => item.id === "kn-seed-lan-flap-reboot-001"));
    assert.ok(
      listed.some((item) => item.id === "kn-seed-uiux-design-standard-001")
    );
  });
});
