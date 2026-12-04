import type { EstimateLineItem, PricingItem } from "./business-types.js";
import { calcJobMarginV1 } from "./internal-margin-v1.js";
import { sanitizeCableUsesV1 } from "../master/cable-meter-price-v1.js";
import { v4 as uuid } from "uuid";

export function lineAmount(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice);
}

export interface CalcTotalsOptions {
  shuseiDiscount?: number;
  /** 明細に載せない人工・施工費 */
  laborCost?: number;
  /** 明細に載せない諸経費 */
  expenseCost?: number;
}

export function calcTotals(
  items: EstimateLineItem[],
  opts?: CalcTotalsOptions
): {
  lineSubtotal: number;
  shuseiDiscount: number;
  subtotal: number;
  tax: number;
  total: number;
  internalCost: number;
  grossProfit: number;
  grossProfitRate: number;
} {
  const margin = calcJobMarginV1({
    items,
    shuseiDiscount: opts?.shuseiDiscount,
    laborCost: opts?.laborCost,
    expenseCost: opts?.expenseCost,
  });
  return {
    lineSubtotal: margin.lineSubtotal,
    shuseiDiscount: margin.shuseiDiscount,
    subtotal: margin.quoteExTax,
    tax: margin.tax,
    total: margin.quoteInTax,
    internalCost: margin.totalJobCost,
    grossProfit: margin.grossProfit,
    grossProfitRate: margin.grossProfitRate,
  };
}

function optionalNumber(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function optionalText(value: unknown): string | undefined {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text || undefined;
}

export function normalizeLineItems(
  raw: Array<Partial<EstimateLineItem>>
): EstimateLineItem[] {
  return raw.map((r) => {
    const qty = Number(r.quantity ?? 1);
    const staffCostOnly = r.staffCostOnly === true;
    const needsManualCost = r.needsManualCost === true;
    const unitPrice = staffCostOnly ? 0 : Number(r.unitPrice ?? 0);
    const cableUses = sanitizeCableUsesV1(r.cableUses);
    const item: EstimateLineItem = {
      id: r.id ?? uuid(),
      category: r.category ?? "other",
      name: r.name ?? "項目",
      unit: r.unit ?? "式",
      quantity: qty,
      unitPrice,
      amount: staffCostOnly ? 0 : (r.amount ?? lineAmount(qty, unitPrice)),
      costPrice:
        needsManualCost && (r.costPrice == null || r.costPrice === ("" as unknown))
          ? undefined
          : r.costPrice != null
            ? Number(r.costPrice)
            : undefined,
      needsManualCost,
      staffCostOnly,
      fromLineQuote: r.fromLineQuote === true,
      subcontractUnitPrice: optionalNumber(r.subcontractUnitPrice),
      laborUnitPrice: optionalNumber(r.laborUnitPrice),
      recommendedVendor: optionalText(r.recommendedVendor),
      maker: optionalText(r.maker),
      costMasterNo: optionalText(r.costMasterNo),
      memo: r.memo,
      fromAiCandidate: r.fromAiCandidate,
      priceSource: optionalText(r.priceSource),
      matchedMasterName: optionalText(r.matchedMasterName),
      costMatchKind:
        r.costMatchKind === "similar" ||
        r.costMatchKind === "exact" ||
        r.costMatchKind === "labor"
          ? r.costMatchKind
          : undefined,
      laborWork: r.laborWork === true || r.costMatchKind === "labor",
      sellPriceUnstated:
        r.sellPriceUnstated === true && !(Number(r.unitPrice) > 0),
      orderTarget: r.orderTarget === true,
    };
    if (cableUses) item.cableUses = cableUses;
    return item;
  });
}

export function applyPricingTierToItems(
  items: Array<{ category?: string; name: string; unit?: string; quantity: number }>,
  pricingItems: PricingItem[]
): EstimateLineItem[] {
  return items.map((row) => {
    const match =
      pricingItems.find(
        (p) => p.name === row.name || (row.category && p.category === row.category)
      ) ?? pricingItems.find((p) => p.category === (row.category ?? "other"));
    const unitPrice = match?.defaultUnitPrice ?? 0;
    const costPrice = match?.costPrice ?? 0;
    const qty = row.quantity;
    return {
      id: uuid(),
      category: (row.category as EstimateLineItem["category"]) ?? match?.category ?? "other",
      name: row.name,
      unit: row.unit ?? match?.unit ?? "式",
      quantity: qty,
      unitPrice,
      amount: lineAmount(qty, unitPrice),
      costPrice,
      memo: match?.memo,
    };
  });
}

export function aiRecommendedToDraftLines(
  recommended: Record<string, unknown>,
  pricingItems: PricingItem[]
): EstimateLineItem[] {
  const rows: Array<{ category: string; name: string; unit: string; quantity: number }> = [];
  const cameras = recommended.cameras as Array<{ type?: string; qty?: number }> | undefined;
  if (cameras?.length) {
    for (const c of cameras) {
      rows.push({
        category: "camera",
        name: `防犯カメラ ${c.type ?? ""}`.trim(),
        unit: "台",
        quantity: c.qty ?? 1,
      });
    }
  }
  const sensors = recommended.sensors as Array<{ type?: string; qty?: number }> | undefined;
  if (sensors?.length) {
    for (const s of sensors) {
      rows.push({
        category: "other",
        name: `センサー ${s.type ?? ""}`.trim(),
        unit: "個",
        quantity: s.qty ?? 1,
      });
    }
  }
  const lights = recommended.lights as Array<{ type?: string; qty?: number }> | undefined;
  if (lights?.length) {
    for (const l of lights) {
      rows.push({
        category: "lighting",
        name: `照明制御 ${l.type ?? ""}`.trim(),
        unit: "台",
        quantity: l.qty ?? 1,
      });
    }
  }
  const sell = Number(recommended.estimatedSellJpy ?? 0);
  if (rows.length === 0 && sell > 0) {
    rows.push({ category: "other", name: "工事一式（AI候補）", unit: "式", quantity: 1 });
  }
  const lines = applyPricingTierToItems(rows, pricingItems);
  if (sell > 0 && lines.length === 1 && lines[0].amount === 0) {
    lines[0].unitPrice = sell;
    lines[0].amount = sell;
    lines[0].fromAiCandidate = true;
  } else {
    for (const line of lines) line.fromAiCandidate = true;
  }
  return lines;
}
