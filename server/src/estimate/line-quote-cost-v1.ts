/**
 * LINE見積の文面と画像から明細を読む。
 * 売価はLINEの提示額を使い、
 * 原価はマスターの近い品目だけ付ける。
 * 一致しなければ原価は空のまま返す。
 * 画像そのものは見積へ残さない。
 */
import { parseLineImageGeminiJsonV1 } from "./line-image-gemini-vision-v1.js";
import {
  cleanEstimateLineNameV1,
  parseEstimateLineTextRowV1,
  parseEstimateLinesFromImageV1,
} from "./line-image-parse-v1.js";

export const LINE_QUOTE_TAX_EXCLUSIVE = "exclusive" as const;
export const LINE_QUOTE_TAX_INCLUSIVE = "inclusive" as const;

export type LineQuoteTaxModeV1 =
  | typeof LINE_QUOTE_TAX_EXCLUSIVE
  | typeof LINE_QUOTE_TAX_INCLUSIVE;

export interface LineQuoteDraftV1 {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
}

export interface LineQuoteCatalogItemV1 {
  no?: string;
  name: string;
  maker?: string;
  unit?: string;
  category?: string;
  costPrice?: number | null;
  recommendedVendor?: string;
  memo?: string;
}

export interface LineQuoteMatchedItemV1 {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
  costPrice: number | null;
  recommendedVendor: string;
  matchedMasterName: string;
  needsManualCost: boolean;
  lineProfit: number | null;
  lineRate: number | null;
  matchScore: number;
  /** exact は型番か品名の一致。similar は単語からの仮セット */
  matchKind: "exact" | "similar" | "none";
  /** 類似品のときだけ社内画面へ出す確認文。帳票には出さない */
  priceBasisLabel: string;
}

export interface LineQuotePreviewV1 {
  taxMode: LineQuoteTaxModeV1;
  presentedTotal: number;
  quoteExTax: number;
  tax: number;
  quoteInTax: number;
  items: LineQuoteMatchedItemV1[];
  warnings: string[];
}

const TAX_RATE = 0.1;

const UNIT_WORD =
  "台|個|本|式|枚|箇所|口|点|セット|m|ｍ|メートル";

const SKIP_LINE =
  /^(既読|未読|了解|ありがとうございます|おはよう|こんにちは|こんばんは)$/;

const TOTAL_LINE =
  /^(?:合計|税込合計|税込|総額|お見積額|見積合計|ご請求額)\s*[:：]?\s*(?:¥|￥)?\s*([\d,]+)\s*円?$/;

const HEADER_LINE =
  /^(?:小計|消費税|税抜|税込|品名|数量|単価|金額|備考|No\.?|型番)$/;

const SIGNALS: Array<{ id: string; weight: number; re: RegExp }> = [
  { id: "hv", weight: 90, re: /HV-?\d{2,}|H\.?\s*VIEW/i },
  { id: "nvr", weight: 80, re: /NVR\d*|レコーダ|録画機/i },
  { id: "hdd", weight: 80, re: /HDD|SKYHAWK|ハードディスク|WD\s*PURPLE/i },
  { id: "vvf", weight: 80, re: /VVF|ＶＶＦ/i },
  { id: "pf", weight: 70, re: /PF管|ＰＦ管|CD管/i },
  { id: "panel", weight: 70, re: /分電盤|配電盤/i },
  { id: "lan", weight: 60, re: /LANケーブル|CAT\s*[5-7]|UTP/i },
  { id: "camera", weight: 40, re: /カメラ/ },
  { id: "cvt", weight: 85, re: /CVT|ＣＶＴ/i },
  { id: "mfs", weight: 85, re: /MFS|ＭＦＳ/i },
  { id: "bqr", weight: 85, re: /BQR|ＢＱＲ/i },
  { id: "wtf", weight: 85, re: /WTF|ＷＴＦ/i },
  { id: "skyhawk", weight: 90, re: /SKYHAWK|スカイホーク/i },
];

/** 類似品を仮セットした行だけに出す社内バッジ */
export const SIMILAR_COST_BADGE_V1 =
  "🤖 類似品マスターから自動仮セット（要確認）";

export type CostMatchKindV1 = "exact" | "similar" | "none";

function roundYen(value: number): number {
  return Math.max(0, Math.round(Number(value) || 0));
}

function compactText(value: string): string {
  return String(value || "")
    .toUpperCase()
    .replace(/[\s　.．_]/g, "");
}

function normalizeUnit(raw: string): string {
  const key = String(raw || "").trim();
  if (!key || key === "セット") return "式";
  if (key === "ｍ" || key === "メートル" || /^m$/i.test(key)) return "m";
  return key;
}

/** 円・カンマ・通貨記号を外して整数にする */
function parsePriceToken(raw: string): number | null {
  const digits = String(raw || "").replace(/[¥￥円,\s]/g, "");
  if (!/^\d{2,9}$/.test(digits)) return null;
  const value = Number(digits);
  if (!Number.isFinite(value) || value < 10) return null;
  return Math.round(value);
}

function signalIds(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const signal of SIGNALS) {
    if (signal.re.test(text)) found.set(signal.id, signal.weight);
  }
  return found;
}

/** 型番らしい連続英数字を取り出す */
function modelTokens(text: string): string[] {
  const source = String(text || "").toUpperCase();
  const found = [
    ...(source.match(/[A-Z]{1,8}\d{0,4}(?:-[A-Z0-9]{2,})+/g) || []),
    ...(source.match(/[A-Z]{2,}\d{2,}[A-Z0-9-]*/g) || []),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of found) {
    const key = compactText(token);
    if (key.length < 5 || seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out;
}

function sizeTokens(text: string): string[] {
  const found = String(text || "").toUpperCase().match(/\d+(?:\.\d+)?TB/g) || [];
  return [...new Set(found.map((token) => token.replace(/\s/g, "")))];
}

/**
 * 税抜小計から消費税10%を足す。
 * 端数は円未満を四捨五入する。
 */
export function quoteFromExTaxV1(exTax: number): {
  ex: number;
  tax: number;
  inTax: number;
} {
  const ex = roundYen(exTax);
  const tax = Math.round(ex * TAX_RATE);
  return { ex, tax, inTax: ex + tax };
}

/**
 * 税込合計から、税込が一致する税抜を探す。
 * 見つからないときは内税の概算を返す。
 */
export function exTaxForInclusiveTotalV1(targetIn: number): number {
  const target = roundYen(targetIn);
  const guess = Math.round(target / 1.1);
  for (let delta = -40; delta <= 40; delta += 1) {
    const ex = guess + delta;
    if (ex < 0) continue;
    if (quoteFromExTaxV1(ex).inTax === target) return ex;
  }
  return Math.max(0, target - Math.round((target * 10) / 110));
}

function lineExAmount(item: { quantity: number; unitPrice: number }): number {
  return Math.round(item.quantity * item.unitPrice);
}

/**
 * 税込単価を税抜単価へ戻す。
 * 最後の行で税込合計が提示額と揃うよう調整する。
 */
export function applyInclusiveUnitPricesV1<T extends LineQuoteDraftV1>(
  items: T[],
  targetIn?: number | null
): { items: T[]; adjusted: boolean; presentedTotal: number } {
  const drafted = items.map((item) => ({
    ...item,
    unitPrice: Math.round(item.unitPrice / 1.1),
  }));
  const lineSum = items.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.unitPrice),
    0
  );
  const presented = choosePresentedTotal(lineSum, targetIn);
  const targetEx = exTaxForInclusiveTotalV1(presented);
  const adjusted = tuneUnitPricesToExTax(drafted, targetEx);
  return { items: drafted, adjusted, presentedTotal: presented };
}

function choosePresentedTotal(lineSum: number, targetIn?: number | null): number {
  const presented = targetIn == null ? 0 : roundYen(targetIn);
  if (!(presented > 0) || !(lineSum > 0)) return lineSum;
  if (presented < lineSum * 0.5 || presented > lineSum * 1.5) return lineSum;
  return presented;
}

/**
 * 整数単価のまま税抜合計を目標へ寄せる。
 * 数量1の行を優先して端数を吸収する。
 */
function tuneUnitPricesToExTax(
  items: Array<{ quantity: number; unitPrice: number }>,
  targetEx: number
): boolean {
  if (!items.length) return false;
  const current = () => items.reduce((sum, item) => sum + lineExAmount(item), 0);
  if (current() === targetEx) return true;
  const order = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      if (a.item.quantity === 1 && b.item.quantity !== 1) return -1;
      if (b.item.quantity === 1 && a.item.quantity !== 1) return 1;
      return b.index - a.index;
    });
  for (const entry of order) {
    const others = items.reduce(
      (sum, item, index) =>
        index === entry.index ? sum : sum + lineExAmount(item),
      0
    );
    const need = targetEx - others;
    if (!(entry.item.quantity > 0)) continue;
    const base = Math.round(need / entry.item.quantity);
    for (let delta = 0; delta <= 300; delta += 1) {
      const candidates = delta === 0 ? [base] : [base + delta, base - delta];
      for (const candidate of candidates) {
        if (candidate < 0) continue;
        entry.item.unitPrice = candidate;
        if (current() === targetEx) return true;
      }
    }
  }
  return current() === targetEx;
}

function parseQuantityTail(work: string): {
  name: string;
  quantity: number;
  unit: string;
} | null {
  const times = work.match(
    new RegExp(`^(.*?)\\s*[x×✕]\\s*(\\d+(?:\\.\\d+)?)\\s*(${UNIT_WORD})?\\s*$`, "i")
  );
  if (times) {
    return {
      name: times[1].trim(),
      quantity: Number(times[2]),
      unit: normalizeUnit(times[3] || "式"),
    };
  }
  const tail = work.match(
    new RegExp(`^(.*?)\\s+(\\d+(?:\\.\\d+)?)\\s*(${UNIT_WORD})\\s*$`, "i")
  );
  if (tail) {
    return {
      name: tail[1].trim(),
      quantity: Number(tail[2]),
      unit: normalizeUnit(tail[3]),
    };
  }
  return null;
}

/** 1行を品名・数量・単位・単価へ分ける */
export function parseLineQuoteRowV1(rawLine: string): LineQuoteDraftV1 | null {
  let work = String(rawLine || "")
    .replace(/[\u200b\ufeff]/g, "")
    .replace(/[・･]/g, " ")
    .replace(/^[\-*●○]\s*/, "")
    .replace(/^\d{1,2}[.\)、]\s*/, "")
    .trim();
  if (!work || work.length < 2) return null;
  if (SKIP_LINE.test(work) || HEADER_LINE.test(work)) return null;
  if (/^\d{1,2}:\d{2}$/.test(work)) return null;

  const timesPrice = work.match(
    new RegExp(
      `^(.+?)\\s+((?:¥|￥)\\s*[\\d,]+|[\\d,]{3,})\\s*円?\\s*[x×✕]\\s*(\\d+(?:\\.\\d+)?)\\s*(${UNIT_WORD})?\\s*$`,
      "i"
    )
  );
  if (timesPrice) {
    const unitPrice = parsePriceToken(timesPrice[2]);
    const name = cleanEstimateLineNameV1(timesPrice[1]);
    if (unitPrice == null || !name) return null;
    return {
      name,
      quantity: Number(timesPrice[3]) || 1,
      unit: normalizeUnit(timesPrice[4] || "式"),
      unitPrice,
    };
  }

  const price = work.match(/((?:¥|￥)\s*[\d,]+|[\d,]{3,})\s*円?\s*$/);
  if (price && price.index != null) {
    const unitPrice = parsePriceToken(price[1]);
    const head = parseQuantityTail(work.slice(0, price.index).trim());
    const name = cleanEstimateLineNameV1(head?.name || work.slice(0, price.index));
    if (unitPrice != null && name && name.length >= 2 && !HEADER_LINE.test(name)) {
      return {
        name,
        quantity: head?.quantity && head.quantity > 0 ? head.quantity : 1,
        unit: head?.unit || "式",
        unitPrice,
      };
    }
  }

  const fallback = parseEstimateLineTextRowV1(work);
  if (!fallback || !(fallback.unitPrice > 0)) return null;
  return {
    name: fallback.name,
    quantity: fallback.quantity || 1,
    unit: fallback.unit || "式",
    unitPrice: fallback.unitPrice,
  };
}

/** 複数行のLINE文から明細と提示合計を読む */
export function parseLineQuoteTextV1(text: string): {
  items: LineQuoteDraftV1[];
  presentedTotal: number | null;
} {
  const rows = String(text || "")
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((row) => row.trim())
    .filter(Boolean);
  const items: LineQuoteDraftV1[] = [];
  let presentedTotal: number | null = null;
  const seen = new Set<string>();
  for (const row of rows) {
    const total = row.match(TOTAL_LINE);
    if (total) {
      presentedTotal = parsePriceToken(total[1]);
      continue;
    }
    const parsed = parseLineQuoteRowV1(row);
    if (!parsed) continue;
    const key = `${parsed.name}|${parsed.quantity}|${parsed.unit}|${parsed.unitPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(parsed);
  }
  return { items, presentedTotal };
}

function diceScore(left: string, right: string): number {
  const a = compactText(left);
  const b = compactText(right);
  if (a.length < 2 || b.length < 2) return 0;
  const grams = (value: string) => {
    const set = new Set<string>();
    for (let i = 0; i < value.length - 1; i += 1) set.add(value.slice(i, i + 2));
    return set;
  };
  const ag = grams(a);
  const bg = grams(b);
  let hit = 0;
  for (const gram of ag) if (bg.has(gram)) hit += 1;
  return (2 * hit) / (ag.size + bg.size);
}

function hasModelHit(query: string, master: string): boolean {
  const masterCompact = compactText(master);
  const queryCompact = compactText(query);
  for (const token of modelTokens(query)) {
    const key = compactText(token);
    if (key.length >= 5 && masterCompact.includes(key)) return true;
    if (key.length >= 6 && masterCompact.includes(key.slice(0, 6))) return true;
  }
  for (const token of modelTokens(master)) {
    const key = compactText(token);
    if (key.length >= 5 && queryCompact.includes(key)) return true;
  }
  return false;
}

/**
 * 原価マスターから最も近い品目を選ぶ。
 * 型番を優先し、弱いキーワードだけでは紐付けない。
 */
export function scoreCostMasterMatchV1(
  queryName: string,
  item: LineQuoteCatalogItemV1
): number {
  const masterName = [item.name, item.maker, item.memo].filter(Boolean).join(" ");
  let score = 0;
  if (hasModelHit(queryName, masterName)) score += 130;
  const querySignals = signalIds(queryName);
  const masterSignals = signalIds(masterName);
  for (const [id, weight] of querySignals) {
    if (masterSignals.has(id)) score += weight;
  }
  const querySizes = new Set(sizeTokens(queryName));
  for (const size of sizeTokens(masterName)) {
    if (querySizes.has(size)) score += 35;
  }
  score += Math.round(diceScore(queryName, item.name || "") * 30);
  return score;
}

/** 渡辺パイプとネット通販の表示名へ寄せる */
export function normalizeRecommendedVendorV1(raw: string): string {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (/渡辺/.test(text)) return "渡辺パイプ";
  if (/ネット|通販|e431|amazon|楽天/i.test(text)) return "ネット通販";
  return text;
}

function economics(
  quantity: number,
  unitPrice: number,
  costPrice: number | null
): { amount: number; lineProfit: number | null; lineRate: number | null } {
  const amount = Math.round(quantity * unitPrice);
  if (costPrice == null) {
    return { amount, lineProfit: null, lineRate: null };
  }
  const lineProfit = amount - Math.round(quantity * costPrice);
  const lineRate =
    amount > 0 ? Math.round((lineProfit / amount) * 1000) / 10 : 0;
  return { amount, lineProfit, lineRate };
}

const MODEL_CODE_RES: RegExp[] = [
  /HV-?\d{2,}[A-Z0-9-]*/i,
  /H\.?\s*VIEW/i,
  /NVR[\s-]?\d{2,}[A-Z0-9-]*/i,
  /SKYHAWK|スカイホーク/i,
  /VVF[\s.\d-]*[A-Z0-9]*/i,
  /CVT[\s.\d-]*[A-Z0-9]*/i,
  /PF管[\s\d]*|ＰＦ管[\s\d]*/i,
  /MFS[\s-]?\d*|ＭＦＳ[\s-]?\d*/i,
  /BQR[\s-]?\d*|ＢＱＲ[\s-]?\d*/i,
  /WTF[\s-]?\d*|ＷＴＦ[\s-]?\d*/i,
];

interface KeywordRuleV1 {
  query: RegExp;
  item: RegExp;
  skipItem?: RegExp;
  prefer: RegExp[];
}

/** HDDを先に見て、録画機用ディスクをカメラへ取られないようにする */
const KEYWORD_RULES: KeywordRuleV1[] = [
  {
    query: /HDD|ハードディスク|SKYHAWK|スカイホーク/i,
    item: /HDD|ハードディスク|SKYHAWK|スカイホーク/i,
    prefer: [/監視カメラ用HDD/i, /SKYHAWK|スカイホーク/i, /HDD|ハードディスク/i],
  },
  {
    query: /レコーダー|録画機|NVR/i,
    item: /レコーダー|録画機|NVR/i,
    skipItem: /HDD|ハードディスク/i,
    prefer: [/防犯録画機/, /NVRビデオ/, /NVR|レコーダ|録画機/i],
  },
  {
    query: /カメラ|防犯カメラ|カラーカメラ/,
    item: /カメラ/,
    skipItem: /HDD|ハードディスク|レコーダ|録画機|NVR/i,
    prefer: [/フルカラー防犯カメラ/, /4K画質/, /H\.?\s*VIEW/i, /カメラ/],
  },
];

function masterBlob(item: LineQuoteCatalogItemV1): string {
  return [item.name, item.maker, item.memo, item.category].filter(Boolean).join(" ");
}

function positiveMasterCost(item: LineQuoteCatalogItemV1): boolean {
  const cost = Number(item.costPrice);
  return Number.isFinite(cost) && cost > 0;
}

/**
 * 型番コードが質問とマスターの両方にあるときだけ確定照合にし、
 * HVやVVFやPF管などの部分一致を、単語だけの類推より先に選ぶ。
 */
function sharedModelCode(query: string, master: string): boolean {
  if (hasModelHit(query, master)) return true;
  for (const re of MODEL_CODE_RES) {
    const q = query.match(re);
    const m = master.match(re);
    if (!q || !m) continue;
    const qk = compactText(q[0]);
    const mk = compactText(m[0]);
    if (qk.length < 3 || mk.length < 3) continue;
    if (qk.includes(mk) || mk.includes(qk)) return true;
    const width = Math.min(5, qk.length, mk.length);
    if (width >= 4 && qk.slice(0, width) === mk.slice(0, width)) return true;
  }
  return false;
}

function bestByScore(
  query: string,
  items: LineQuoteCatalogItemV1[]
): LineQuoteCatalogItemV1 | null {
  let best: LineQuoteCatalogItemV1 | null = null;
  let bestScore = -1;
  for (const item of items) {
    const score = scoreCostMasterMatchV1(query, item);
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

/**
 * カメラ・録画機・HDDの単語からマスターの単価候補を選ぶ。
 * 容量が書いてあれば同じ容量の行を優先し、違う容量は避ける。
 */
function inferSimilarMaster(
  query: string,
  catalog: LineQuoteCatalogItemV1[]
): LineQuoteCatalogItemV1 | null {
  const rule = KEYWORD_RULES.find((entry) => entry.query.test(query));
  if (!rule) return null;
  const pool = catalog.filter((item) => {
    const blob = masterBlob(item);
    if (!rule.item.test(blob)) return false;
    if (rule.skipItem && rule.skipItem.test(blob)) return false;
    return true;
  });
  if (!pool.length) return null;
  const sizes = sizeTokens(query);
  if (sizes.length) {
    const sized = pool.filter((item) =>
      sizeTokens(masterBlob(item)).some((size) => sizes.includes(size))
    );
    if (sized.length) return bestByScore(query, sized);
  }
  for (const prefer of rule.prefer) {
    const hits = pool.filter((item) => prefer.test(masterBlob(item)));
    if (hits.length) return bestByScore(query, hits);
  }
  return bestByScore(query, pool);
}

interface ResolvedCostMatchV1 {
  item: LineQuoteCatalogItemV1 | null;
  score: number;
  kind: CostMatchKindV1;
}

/**
 * 型番の部分一致を先に採用し、無いときだけ類似品を仮セットする。
 * どちらも無ければ原価は空のままにして、粗利100%にはしない。
 */
export function resolveCostMasterMatchV1(
  queryName: string,
  catalog: LineQuoteCatalogItemV1[]
): ResolvedCostMatchV1 {
  const rows = (catalog || []).filter(positiveMasterCost);
  const coded = rows.filter((item) => sharedModelCode(queryName, masterBlob(item)));
  if (coded.length) {
    const item = bestByScore(queryName, coded);
    return {
      item,
      score: item ? scoreCostMasterMatchV1(queryName, item) : 0,
      kind: "exact",
    };
  }
  const similar = inferSimilarMaster(queryName, rows);
  if (similar) {
    return {
      item: similar,
      score: scoreCostMasterMatchV1(queryName, similar),
      kind: "similar",
    };
  }
  let nameBest: LineQuoteCatalogItemV1 | null = null;
  let nameScore = 0;
  for (const item of rows) {
    const dice = diceScore(queryName, item.name || "");
    if (dice < 0.72) continue;
    const score = scoreCostMasterMatchV1(queryName, item);
    if (score >= nameScore) {
      nameBest = item;
      nameScore = score;
    }
  }
  if (nameBest) return { item: nameBest, score: nameScore, kind: "exact" };
  return { item: null, score: 0, kind: "none" };
}

/**
 * 抽出した明細へ原価を付ける。
 * 近い品目が無ければ原価nullのままにする。
 */
export function matchLineQuoteCostsV1(
  items: LineQuoteDraftV1[],
  catalog: LineQuoteCatalogItemV1[]
): LineQuoteMatchedItemV1[] {
  return items.map((item) => {
    const resolved = resolveCostMasterMatchV1(item.name, catalog || []);
    const masterCost = Number(resolved.item?.costPrice);
    const accepted =
      resolved.item != null &&
      resolved.kind !== "none" &&
      Number.isFinite(masterCost) &&
      masterCost > 0;
    const costPrice = accepted ? roundYen(masterCost) : null;
    const money = economics(item.quantity, item.unitPrice, costPrice);
    return {
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: roundYen(item.unitPrice),
      amount: money.amount,
      costPrice,
      recommendedVendor: accepted
        ? normalizeRecommendedVendorV1(resolved.item?.recommendedVendor || "")
        : "",
      matchedMasterName: accepted ? String(resolved.item?.name || "") : "",
      needsManualCost: !accepted,
      lineProfit: money.lineProfit,
      lineRate: money.lineRate,
      matchScore: accepted ? resolved.score : 0,
      matchKind: accepted ? resolved.kind : "none",
      priceBasisLabel:
        accepted && resolved.kind === "similar" ? SIMILAR_COST_BADGE_V1 : "",
    };
  });
}

export interface ExistingLineMatchInputV1 {
  name?: string;
  memo?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  costPrice?: number | null;
  staffCostOnly?: boolean;
}

export interface ExistingLineMatchV1 {
  index: number;
  applied: boolean;
  reason: "kept" | "empty" | "none" | "filled";
  costPrice?: number;
  recommendedVendor?: string;
  matchedMasterName?: string;
  matchKind?: CostMatchKindV1;
  priceBasisLabel?: string;
}

/**
 * 仕入原価が空欄か0円の行だけマスター単価を入れる。
 * すでに金額が入っている行と社内原価行は上書きしない。
 */
export function lineHasManualPurchaseCostV1(line: {
  costPrice?: number | null;
  staffCostOnly?: boolean;
}): boolean {
  if (line?.staffCostOnly) return true;
  if (line?.costPrice == null || (line.costPrice as unknown) === "") return false;
  const cost = Number(line.costPrice);
  return Number.isFinite(cost) && cost > 0;
}

export function matchExistingLinesV1(
  lines: ExistingLineMatchInputV1[],
  catalog: LineQuoteCatalogItemV1[]
): ExistingLineMatchV1[] {
  return (lines || []).map((line, index) => {
    if (lineHasManualPurchaseCostV1(line)) {
      return { index, applied: false, reason: "kept" };
    }
    const name = [line?.name, line?.memo]
      .map((part) => String(part || "").trim())
      .filter(Boolean)
      .join(" ");
    if (!name) return { index, applied: false, reason: "empty" };
    const matched = matchLineQuoteCostsV1(
      [
        {
          name,
          quantity: Number(line.quantity) > 0 ? Number(line.quantity) : 1,
          unit: String(line.unit || "式"),
          unitPrice: Number(line.unitPrice) || 0,
        },
      ],
      catalog
    )[0];
    if (!matched || matched.costPrice == null) {
      return { index, applied: false, reason: "none" };
    }
    return {
      index,
      applied: true,
      reason: "filled",
      costPrice: matched.costPrice,
      recommendedVendor: matched.recommendedVendor,
      matchedMasterName: matched.matchedMasterName,
      matchKind: matched.matchKind,
      priceBasisLabel: matched.priceBasisLabel,
    };
  });
}

function quoteTotals(items: LineQuoteMatchedItemV1[]): {
  quoteExTax: number;
  tax: number;
  quoteInTax: number;
} {
  const quote = quoteFromExTaxV1(
    items.reduce((sum, item) => sum + item.amount, 0)
  );
  return {
    quoteExTax: quote.ex,
    tax: quote.tax,
    quoteInTax: quote.inTax,
  };
}

/**
 * 文章の明細を税区分で整え、原価を照合する。
 * 税抜はそのまま、税込は税抜単価へ戻す。
 */
export function previewLineQuoteTextV1(input: {
  text?: string;
  taxMode?: LineQuoteTaxModeV1;
  catalog?: LineQuoteCatalogItemV1[];
  presentedTotal?: number | null;
}): LineQuotePreviewV1 {
  const parsed = parseLineQuoteTextV1(input.text || "");
  const taxMode =
    input.taxMode === LINE_QUOTE_TAX_INCLUSIVE
      ? LINE_QUOTE_TAX_INCLUSIVE
      : LINE_QUOTE_TAX_EXCLUSIVE;
  const warnings: string[] = [];
  let drafts = parsed.items;
  let presentedTotal = drafts.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.unitPrice),
    0
  );
  if (taxMode === LINE_QUOTE_TAX_INCLUSIVE) {
    const applied = applyInclusiveUnitPricesV1(
      drafts,
      input.presentedTotal ?? parsed.presentedTotal
    );
    drafts = applied.items;
    presentedTotal = applied.presentedTotal;
    if (!applied.adjusted && drafts.length) {
      warnings.push("税込合計を1円単位で一致させられませんでした");
    }
  } else if (parsed.presentedTotal != null) {
    presentedTotal = parsed.presentedTotal;
  }
  const items = matchLineQuoteCostsV1(drafts, input.catalog || []);
  if (!items.length) warnings.push("見積明細を抽出できませんでした");
  return {
    taxMode,
    presentedTotal,
    ...quoteTotals(items),
    items,
    warnings,
  };
}

export interface LineQuoteImageInputV1 {
  imageBase64?: string | null;
  fileName?: string | null;
  ocrText?: string | null;
  visionOverride?: {
    rawText?: string;
    items?: Array<{
      name: string;
      quantity?: number;
      unit?: string;
      unitPrice?: number;
      modelNumber?: string;
    }>;
  } | null;
}

function draftsFromVisionItems(
  items: Array<{ name?: string; quantity?: number; unit?: string; unitPrice?: number }>
): LineQuoteDraftV1[] {
  const out: LineQuoteDraftV1[] = [];
  for (const item of items || []) {
    const name = cleanEstimateLineNameV1(String(item?.name || ""));
    const unitPrice = roundYen(Number(item?.unitPrice) || 0);
    if (!name || !(unitPrice > 0)) continue;
    out.push({
      name,
      quantity: Number(item?.quantity) > 0 ? Number(item.quantity) : 1,
      unit: normalizeUnit(String(item?.unit || "式")),
      unitPrice,
    });
  }
  return out;
}

function mergeDrafts(groups: LineQuoteDraftV1[][]): LineQuoteDraftV1[] {
  const merged: LineQuoteDraftV1[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const item of group) {
      const key = `${item.name}|${item.quantity}|${item.unit}|${item.unitPrice}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * OpenAI Vision が設定されていれば画像を読む。
 * 鍵が無いときや失敗時は null を返し、文章解析へ戻す。
 */
export async function readOpenAiLineImageV1(
  imageBase64: string
): Promise<LineQuoteDraftV1[] | null> {
  const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey || !imageBase64) return null;
  const model = String(process.env.OPENAI_VISION_MODEL || "gpt-4o-mini").trim();
  const dataUrl = imageBase64.startsWith("data:")
    ? imageBase64
    : `data:image/jpeg;base64,${imageBase64}`;
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "LINE見積画像から品名・数量・単位・単価だけをJSONで返してください。推測で品目を足さないでください。",
              },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = body.choices?.[0]?.message?.content || "";
    const parsed = parseLineImageGeminiJsonV1(content);
    if (!parsed) return null;
    const fromItems = draftsFromVisionItems(parsed.items);
    if (fromItems.length) return fromItems;
    return parseLineQuoteTextV1(parsed.rawText).items;
  } catch (error) {
    console.error(
      "[line-quote-cost] OpenAI Vision failed",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

async function draftsFromImage(image: LineQuoteImageInputV1): Promise<{
  items: LineQuoteDraftV1[];
  warnings: string[];
}> {
  const warnings: string[] = [];
  if (image.visionOverride) {
    const fromItems = draftsFromVisionItems(image.visionOverride.items || []);
    const fromText = parseLineQuoteTextV1(image.visionOverride.rawText || "").items;
    return { items: fromItems.length ? fromItems : fromText, warnings };
  }
  const parsed = await parseEstimateLinesFromImageV1({
    imageBase64: image.imageBase64,
    fileName: image.fileName,
    ocrText: image.ocrText,
  });
  const fromVision = parsed.items
    .filter((item) => item.unitPrice > 0)
    .map((item) => ({
      name: item.name,
      quantity: item.quantity || 1,
      unit: item.unit || "式",
      unitPrice: item.unitPrice,
    }));
  if (fromVision.length) return { items: fromVision, warnings };
  if (image.imageBase64) {
    const openAiItems = await readOpenAiLineImageV1(image.imageBase64);
    if (openAiItems?.length) return { items: openAiItems, warnings };
  }
  if (image.ocrText) {
    return { items: parseLineQuoteTextV1(image.ocrText).items, warnings };
  }
  warnings.push("画像から見積明細を抽出できませんでした");
  return { items: [], warnings };
}

/**
 * 複数画像と貼り付け文をまとめて照合する。
 * 応答に画像データは含めない。
 */
export async function buildLineQuoteCostPreviewV1(input: {
  text?: string;
  taxMode?: LineQuoteTaxModeV1;
  catalog?: LineQuoteCatalogItemV1[];
  images?: LineQuoteImageInputV1[];
}): Promise<LineQuotePreviewV1> {
  const warnings: string[] = [];
  const groups: LineQuoteDraftV1[][] = [];
  const text = parseLineQuoteTextV1(input.text || "");
  if (text.items.length) groups.push(text.items);
  const images = (input.images || []).slice(0, 6);
  for (const image of images) {
    const read = await draftsFromImage(image);
    warnings.push(...read.warnings);
    if (read.items.length) groups.push(read.items);
  }
  const merged = mergeDrafts(groups);
  const preview = previewLineQuoteTextV1({
    text: "",
    taxMode: input.taxMode,
    catalog: input.catalog,
    presentedTotal: text.presentedTotal,
  });
  const taxMode = preview.taxMode;
  let drafts = merged;
  let presentedTotal = merged.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.unitPrice),
    0
  );
  let adjusted = true;
  if (taxMode === LINE_QUOTE_TAX_INCLUSIVE && drafts.length) {
    const applied = applyInclusiveUnitPricesV1(drafts, text.presentedTotal);
    drafts = applied.items;
    presentedTotal = applied.presentedTotal;
    adjusted = applied.adjusted;
  }
  const items = matchLineQuoteCostsV1(drafts, input.catalog || []);
  if (!items.length) warnings.push("見積明細を抽出できませんでした");
  if (!adjusted) warnings.push("税込合計を1円単位で一致させられませんでした");
  return {
    taxMode,
    presentedTotal,
    ...quoteTotals(items),
    items,
    warnings: [...new Set(warnings.filter(Boolean))],
  };
}
