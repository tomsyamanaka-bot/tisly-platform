/**
 * LINE見積の読込API。
 * 社内ロールだけが原価と利益率を受け取れる。
 * 画像本体は保存せず、応答にも戻さない。
 */
import { Router, type Response } from "express";
import { requireAuth, type AuthedRequest } from "../../auth/auth-middleware.js";
import { buildLineQuoteCostPreviewV1, matchExistingLinesV1 } from "../../estimate/line-quote-cost-v1.js";
import type { ExistingLineMatchInputV1, LineQuoteImageInputV1 } from "../../estimate/line-quote-cost-v1.js";
import {
  canReadCostSheetMasterV1,
  loadCostSheetItemsV1,
} from "../../master/cost-sheet-master-v1.js";

export const lineQuoteCostV1Router = Router();

const auth = [requireAuth("surveyor")] as const;

interface LineQuoteBodyV1 {
  lineText?: string;
  text?: string;
  ocrText?: string;
  taxMode?: string;
  fileName?: string;
  imageBase64?: string;
  images?: LineQuoteImageInputV1[];
  visionOverride?: LineQuoteImageInputV1["visionOverride"];
}

/** 社内画面からのLINE見積解析 */
export async function handleLineQuoteParseV1(
  req: AuthedRequest,
  res: Response
): Promise<void> {
  if (!canReadCostSheetMasterV1(req.admin?.role)) {
    res.status(403).json({ ok: false, error: "社内専用です" });
    return;
  }
  try {
    const body = (req.body || {}) as LineQuoteBodyV1;
    const loaded = await loadCostSheetItemsV1();
    const images = Array.isArray(body.images) ? body.images.slice(0, 6) : [];
    if (body.imageBase64 || body.visionOverride) {
      images.unshift({
        imageBase64: body.imageBase64,
        fileName: body.fileName,
        visionOverride: body.visionOverride,
      });
    }
    const preview = await buildLineQuoteCostPreviewV1({
      text: String(body.lineText || body.text || body.ocrText || ""),
      taxMode: body.taxMode === "inclusive" ? "inclusive" : "exclusive",
      catalog: loaded.items,
      images,
    });
    res.json({
      ok: true,
      staffOnly: true,
      catalogSource: loaded.source,
      taxMode: preview.taxMode,
      presentedTotal: preview.presentedTotal,
      quoteExTax: preview.quoteExTax,
      tax: preview.tax,
      quoteInTax: preview.quoteInTax,
      items: preview.items,
      warnings: preview.warnings,
    });
  } catch (error) {
    console.error(
      "[line-quote-cost] parse failed",
      error instanceof Error ? error.message : error
    );
    res.status(400).json({
      ok: false,
      error: "解析エラーが発生しました。時間をおいて再試行してください。",
    });
  }
}

/**
 * 画面上の明細名だけを照合し、空欄の仕入原価へ単価を返す。
 * 見積本文の保存はせず、手入力済みの原価は結果に残さない。
 */
export async function handleMatchExistingLinesV1(
  req: AuthedRequest,
  res: Response
): Promise<void> {
  if (!canReadCostSheetMasterV1(req.admin?.role)) {
    res.status(403).json({ ok: false, error: "社内専用です" });
    return;
  }
  try {
    const body = (req.body || {}) as { lines?: ExistingLineMatchInputV1[]; refresh?: boolean };
    const lines = Array.isArray(body.lines) ? body.lines.slice(0, 300) : [];
    const loaded = await loadCostSheetItemsV1({ refresh: body.refresh === true });
    const matches = matchExistingLinesV1(lines, loaded.items);
    res.json({
      ok: true,
      staffOnly: true,
      source: loaded.source,
      warning: loaded.warning,
      htmlRejected: loaded.htmlRejected === true,
      count: loaded.items.length,
      matches,
    });
  } catch (error) {
    console.error(
      "[line-quote-cost] match failed",
      error instanceof Error ? error.message : error
    );
    res.status(400).json({
      ok: false,
      error: "原価照合に失敗しました。時間をおいて再試行してください。",
    });
  }
}

lineQuoteCostV1Router.post("/parse-line-image", ...auth, (req, res) => {
  handleLineQuoteParseV1(req, res).catch(() => {
    res.status(400).json({
      ok: false,
      error: "解析エラーが発生しました。時間をおいて再試行してください。",
    });
  });
});
