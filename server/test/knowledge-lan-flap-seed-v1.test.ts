import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-lan-flap-"));
process.env.NODE_ENV = "test";
process.env.KNOWLEDGE_MODULE_DATA_DIR = dataDir;
process.env.KNOWLEDGE_MODULE_UPLOAD_DIR = path.join(dataDir, "uploads");

const { listKnowledgeModuleItemsV1 } = await import(
  "../src/knowledge/knowledge-module-v1.js"
);
const { LAN_FLAP_MODULE_SEED_IDS } = await import(
  "../src/knowledge/knowledge-lan-flap-seed-v1.js"
);

after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("lan flap knowledge seed", () => {
  it("appends the staff-only card without dropping older cards", () => {
    const listed = listKnowledgeModuleItemsV1();
    const card = listed.find(
      (item) => item.id === LAN_FLAP_MODULE_SEED_IDS[0]
    );
    assert.ok(card);
    assert.equal(
      card?.title,
      "【死活監視強化】5分周期内のLAN瞬断即時報告・短時間再起動自動検知仕様（社内/app専用）"
    );
    for (const tag of [
      "#死活監視",
      "#LAN瞬断",
      "#再起動検知",
      "#W5500",
      "#社内専用",
      "#TiSLY_Core",
    ]) {
      assert.ok(card?.tags.includes(tag), tag);
    }
    assert.ok(listed.some((item) => item.id === "kn-seed-site-signal-001"));
    assert.ok(
      listed.some((item) => item.id === "kn-seed-infra-care-backup-ssl-shelly-001")
    );
  });
});
