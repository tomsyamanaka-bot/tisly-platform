/**
 * 社内向けの手動バックアップと
 * 保守状態の参照。
 * requireAdminAuth の下に載せる。
 * 顧客 API には出さない。
 */

import { Router } from "express";
import { infraCarePublicViewV1 } from "../../ops/infra-care-status-v1.js";
import { writeInfraCareStatusV1 } from "../../ops/infra-care-status-v1.js";
import {
  jstDateKeyV1,
  runPersistentGenerationBackupV1,
} from "../../ops/persistent-generation-backup-v1.js";

export const infraCareRouter = Router();

infraCareRouter.get("/status", (_req, res) => {
  res.json({ ok: true, infraCare: infraCarePublicViewV1() });
});

infraCareRouter.post("/backup", async (_req, res) => {
  try {
    const result = await runPersistentGenerationBackupV1();
    writeInfraCareStatusV1({
      backupDateKey: jstDateKeyV1(new Date()),
      lastBackupAt: result.finishedAt,
      backupGenerationCount: result.generationCount,
      backupOk: result.ok,
    });
    res.json({
      ok: result.ok,
      copied: result.copied.length,
      deleted: result.deleted,
      errors: result.errors,
      infraCare: infraCarePublicViewV1(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
