/**
 * 社内だけの工事粗利。
 * 税抜見積から資材・人工・諸経費を引く。
 * 帳票へはこの結果を渡さない。
 */
import { isLaborWorkItemNameV1 } from "../estimate/line-quote-cost-v1.js";
import { activeCablePurchaseYenV1 } from "../master/cable-meter-price-v1.js";
import type { EstimateCableUseV1 } from "./business-types.js";

export type MarginBandV1 = "high" | "standard" | "thin";

export interface MarginLineInputV1 {
  quantity?: number;
  unitPrice?: number;
  amount?: number;
  costPrice?: number | null;
  subcontractUnitPrice?: number | null;
  laborUnitPrice?: number | null;
  name?: string;
  recommendedVendor?: string | null;
  /** 売価に足さない社内原価行。未設定警告にはしない */
  staffCostOnly?: boolean;
  /** 取付や撤去など、部材原価を期待しない作業行 */
  laborWork?: boolean;
  costMatchKind?: string;
  priceSource?: string;
  /** 社内だけ。1m単価×使用m数。数量では掛けない */
  cableUses?: EstimateCableUseV1[];
}

export interface JobMarginInputV1 {
  items: MarginLineInputV1[];
  shuseiDiscount?: number;
  /** 明細に載せない人工・施工費 */
  laborCost?: number;
  /** 明細に載せない諸経費 */
  expenseCost?: number;
}

export interface JobMarginLineV1 {
  index: number;
  name: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  materialAmount: number;
  recommendedVendor: string;
  lineProfit: number;
  lineRate: number;
  band: MarginBandV1;
  /** 売価があるのに仕入・外注・人工がすべて空か0円 */
  unsetCost: boolean;
}

export interface JobMarginV1 {
  lineSubtotal: number;
  shuseiDiscount: number;
  quoteExTax: number;
  tax: number;
  quoteInTax: number;
  materialCost: number;
  laborCost: number;
  expenseCost: number;
  totalJobCost: number;
  grossProfit: number;
  grossProfitRate: number;
  band: MarginBandV1;
  bandLabel: string;
  /** 原価未設定、または作業原価が未入力の売価行がある */
  provisional: boolean;
  unsetCostCount: number;
  laborOpenCount?: number;
  /** 社内モニター上部に出す判定文。帳票には出さない */
  headline: string;
  lines: JobMarginLineV1[];
}

const TAX_RATE = 0.1;

/** お客様PDFに混ぜてはいけない社内語 */
export const INTERNAL_COST_LEAK_PATTERNS: RegExp[] = [
  /推奨仕入先/,
  /採用最安/,
  /手残り粗利/,
  /粗利率/,
  /社内原価/,
  /社内用：原価/,
  /社内用:原価/,
  /利益率モニター/,
  /原価マスター/,
  /渡辺パイプ卸/,
  /watanabePrice/i,
  /recommendedVendor/i,
  /suggestedQuotePrice/i,
  /costPrice/i,
  /laborUnitPrice/i,
  /subcontractUnitPrice/i,
  /仕入原価/,
  /原価未設定/,
  /利益率/,
  /粗利額/,
  /LINE画像/,
  /matchedMasterName/i,
  /needsManualCost/i,
  /staffCostOnly/i,
  /類似品マスター/,
  /自動仮セット/,
  /仮利益率/,
  /原価未入力/,
  /costMatchKind/i,
  /priceBasisLabel/i,
  /作業・工賃項目/,
  /部材原価なし/,
  /売価 未記載/,
  /作業・工賃の原価は任意/,
  /laborWork/i,
  /sellPriceUnstated/i,
  /使用ケーブル/,
  /1m単価/,
  /社内人工原価/,
  /使用m数/,
  /ケーブル原価/,
];

function finiteOrZero(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** 単価×数量を円の整数にする */
function yenTimesQty(unit: unknown, qty: number): number {
  return Math.round(finiteOrZero(unit) * qty);
}

/** 百分率は小数1桁。帯の判定もこの値 */
export function roundMarginRateV1(profit: number, base: number): number {
  if (!(base > 0) || !Number.isFinite(profit)) return 0;
  return Math.round((profit / base) * 1000) / 10;
}

/**
 * 35%以上は高収益、25%以上は標準、
 * それ未満は利益が薄い警告帯。
 */
export function marginBandV1(rate: number): MarginBandV1 {
  if (!Number.isFinite(rate) || rate < 25) return "thin";
  if (rate < 35) return "standard";
  return "high";
}

export function marginBandLabelV1(band: MarginBandV1): string {
  if (band === "high") return "適正・高収益";
  if (band === "standard") return "標準";
  return "利益薄・要見直し";
}

/**
 * 粗利35%の提出単価。
 * 売価に対する利益が35%になるよう原価を割る。
 */
export function suggestQuoteFromCostV1(cost: number): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  return Math.round(cost / 0.65);
}

function hasPositiveCostV1(value: unknown): boolean {
  if (value == null || value === "") return false;
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}

/**
 * 売価が1円以上なのに仕入原価と外注費と行の人工が空か0円のとき、
 * その行は原価未設定として緑の粗利100%表示にはしない。
 */
export function isUnsetJobCostLineV1(item: MarginLineInputV1): boolean {
  if (!item || item.staffCostOnly || isLaborWorkMarginLineV1(item)) return false;
  const unit = finiteOrZero(item.unitPrice);
  const amount = finiteOrZero(item.amount);
  if (unit < 1 && amount < 1) return false;
  if (activeCablePurchaseYenV1(item.cableUses) != null) return false;
  return (
    !hasPositiveCostV1(item.costPrice) &&
    !hasPositiveCostV1(item.subcontractUnitPrice) &&
    !hasPositiveCostV1(item.laborUnitPrice)
  );
}

/** 未設定行が残るあいだは仮利益率の警告文にする */
export function marginHeadlineV1(input: {
  quoteExTax: number;
  unsetCostCount: number;
  laborOpenCount?: number;
  grossProfitRate: number;
  band: MarginBandV1;
}): string {
  if (!(input.quoteExTax > 0)) return "明細を入れると粗利率を出します";
  if (input.unsetCostCount > 0) {
    return `原価未入力あり（仮利益率 ${input.grossProfitRate}%）`;
  }
  return marginBandLabelV1(input.band);
}

/** 作業行は部材の未設定警告にしない。品名の作業語でも判定する */
export function isLaborWorkMarginLineV1(item: MarginLineInputV1 | null | undefined): boolean {
  if (!item) return false;
  if (item.laborWork === true) return true;
  if (item.costMatchKind === "labor" || item.priceSource === "labor_work") return true;
  return isLaborWorkItemNameV1(String(item.name || ""));
}

/**
 * 手残りは税抜見積から総工事原価を引く。
 * 行の仕入・外注・人工は資材原価へ合算する。
 */
export function calcJobMarginV1(input: JobMarginInputV1): JobMarginV1 {
  const items = input.items || [];
  const lineSubtotal = items.reduce(
    (sum, item) => sum + finiteOrZero(item.amount),
    0
  );
  const shuseiDiscount = Math.max(0, Math.round(finiteOrZero(input.shuseiDiscount)));
  const quoteExTax = Math.max(0, lineSubtotal - shuseiDiscount);
  const tax = Math.round(quoteExTax * TAX_RATE);
  const quoteInTax = quoteExTax + tax;
  const laborCost = Math.max(0, Math.round(finiteOrZero(input.laborCost)));
  const expenseCost = Math.max(0, Math.round(finiteOrZero(input.expenseCost)));

  let materialCost = 0;
  let unsetCostCount = 0;
  let laborOpenCount = 0;
  const lines: JobMarginLineV1[] = items.map((item, index) => {
    const quantity = finiteOrZero(item.quantity);
    const amount = finiteOrZero(item.amount);
    const unsetCost = isUnsetJobCostLineV1(item);
    const laborOpen =
      isLaborWorkMarginLineV1(item) &&
      !unsetCost &&
      (finiteOrZero(item.unitPrice) >= 1 || amount >= 1) &&
      !hasPositiveCostV1(item.costPrice) &&
      !hasPositiveCostV1(item.subcontractUnitPrice) &&
      !hasPositiveCostV1(item.laborUnitPrice);
    if (unsetCost) unsetCostCount += 1;
    if (laborOpen) laborOpenCount += 1;
    const cableTotal = activeCablePurchaseYenV1(item.cableUses);
    const materialAmount =
      (cableTotal != null ? cableTotal : yenTimesQty(item.costPrice, quantity)) +
      yenTimesQty(item.subcontractUnitPrice, quantity) +
      yenTimesQty(item.laborUnitPrice, quantity);
    materialCost += materialAmount;
    const lineProfit = amount - materialAmount;
    const lineRate = roundMarginRateV1(lineProfit, amount);
    const band = marginBandV1(lineRate);
    return {
      index,
      name: String(item.name || ""),
      quantity,
      unitPrice: finiteOrZero(item.unitPrice),
      amount,
      materialAmount,
      recommendedVendor: String(item.recommendedVendor || ""),
      lineProfit,
      lineRate,
      band,
      unsetCost,
    };
  });

  const totalJobCost = materialCost + laborCost + expenseCost;
  const grossProfit = quoteExTax - totalJobCost;
  const grossProfitRate = roundMarginRateV1(grossProfit, quoteExTax);
  const band = marginBandV1(grossProfitRate);
  const provisional = unsetCostCount > 0 && quoteExTax > 0;
  const headline = marginHeadlineV1({
    quoteExTax,
    unsetCostCount,
    laborOpenCount,
    grossProfitRate,
    band,
  });
  return {
    lineSubtotal,
    shuseiDiscount,
    quoteExTax,
    tax,
    quoteInTax,
    materialCost,
    laborCost,
    expenseCost,
    totalJobCost,
    grossProfit,
    grossProfitRate,
    band,
    provisional,
    unsetCostCount,
    laborOpenCount,
    headline,
    bandLabel: headline,
    lines,
  };
}

/** 帳票HTMLに社内原価の語が残っていないか */
export function customerPdfCostLeaksV1(html: string): string[] {
  const text = String(html || "");
  const hits: string[] = [];
  for (const pattern of INTERNAL_COST_LEAK_PATTERNS) {
    if (pattern.test(text)) hits.push(pattern.source);
  }
  return hits;
}
