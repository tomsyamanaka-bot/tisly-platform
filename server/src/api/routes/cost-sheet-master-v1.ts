/**
 * 社内専用の原価マスターAPI。
 * お客様画面と帳票にはこのJSONを出さない。
 * GET /api/master/cost-items
 */

import { Router } from "express";
import { requireAuth, type AuthedRequest } from "../../auth/auth-middleware.js";
import {
  canReadCostSheetMasterV1,
  listCostSheetCategoriesV1,
  loadCostSheetItemsV1,
  queryCostSheetItemsV1,
} from "../../master/cost-sheet-master-v1.js";

export const costSheetMasterV1Router = Router();

const auth = [requireAuth("surveyor")] as const;

costSheetMasterV1Router.get("/cost-items", ...auth, async (req: AuthedRequest, res) => {
  if (!canReadCostSheetMasterV1(req.admin?.role)) {
    res.status(403).json({ ok: false, error: "社内専用です" });
    return;
  }
  const refresh = req.query.refresh === "1" || req.query.sync === "1";
  const loaded = await loadCostSheetItemsV1({ refresh });
  const items = queryCostSheetItemsV1(loaded.items, {
    q: String(req.query.q ?? ""),
    category: String(req.query.category ?? ""),
  });
  res.json({
    ok: true,
    staffOnly: true,
    source: loaded.source,
    fetchedAt: loaded.fetchedAt,
    stale: loaded.stale,
    warning: loaded.warning,
    sheetStatus: loaded.sheetStatus,
    htmlRejected: loaded.htmlRejected === true,
    categories: listCostSheetCategoriesV1(loaded.items),
    count: items.length,
    items,
  });
});
