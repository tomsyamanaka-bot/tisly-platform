/**
 * 電線・ケーブルは箱や巻の価格を、
 * 記載されたm数で割って1m単価に揃える。
 * 見積の仕入原価へ足す金額は社内だけ。
 */
import type { EstimateCableUseV1 } from "../business/business-types.js";

export interface CablePriceItemV1 {
  name?: string;
  category?: string;
  unit?: string;
  watanabePrice?: number | null;
  netPrice?: number | null;
  costPrice?: number | null;
  suggestedQuotePrice?: number | null;
}

/** 箱単価とみなす境界。1,000円ちょうどは割らない */
const BOX_PRICE_OVER_YEN = 1000;

/**
 * 全角の英字を半角へ寄せてから、
 * LAN や VVF や CV の文字を探す。
 */
function foldAsciiV1(value: string): string {
  return String(value || "").replace(/[Ａ-Ｚａ-ｚ]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
  );
}

/**
 * 明細名にケーブル系の語があるかを見る。
 * 施工費だけの行は対象にしない。
 */
export function isCableEstimateLineNameV1(name: string): boolean {
  const text = foldAsciiV1(name);
  if (/ケーブル|同軸/.test(text)) return true;
  if (/VVF|CVT|LAN/i.test(text)) return true;
  if (/(^|[^A-Za-z])CV([^A-Za-z]|$)/i.test(text)) return true;
  return false;
}

/**
 * 原価マスターの長尺線材かを判定する。
 * 電線管や取付費の行は箱割りしない。
 */
export function isLengthCableMasterItemV1(item: CablePriceItemV1 | null | undefined): boolean {
  const name = foldAsciiV1(item?.name || "");
  const category = String(item?.category || "");
  if (/電線管/.test(name)) return false;
  if (category === "電線・ケーブル") return true;
  if (/ケーブル|同軸|VVF|CVT|LAN|Cat\.?\s*[5-7]/i.test(name)) return true;
  if (/(^|[^A-Za-z])CV([^A-Za-z]|$)/i.test(name)) return true;
  if (/電線/.test(name)) return true;
  return false;
}

/**
 * (100m) や 200m巻、250m箱、300m箱から
 * 割るための長さを取り出す。無いときは0。
 */
export function packMetersFromNameV1(name: string): number {
  const text = foldAsciiV1(name);
  const boxed = text.match(/[（(]\s*(\d+(?:\.\d+)?)\s*m\s*(?:巻|箱)?\s*[）)]/i);
  const roll = text.match(/(\d+(?:\.\d+)?)\s*m\s*(?:巻|箱)/i);
  const raw = boxed?.[1] || roll?.[1] || "";
  const meters = Number(raw);
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  return meters;
}

/** 1,000円を超える箱価格だけ切り上げで割る */
export function perMeterFromBoxPriceV1(price: number | null | undefined, meters: number): number | null {
  if (price == null) return null;
  const value = Number(price);
  if (!Number.isFinite(value)) return null;
  if (!(meters > 0) || !(value > BOX_PRICE_OVER_YEN)) return Math.round(value);
  return Math.ceil(value / meters);
}

/** 粗利35%の見積目安。internal-margin と同じ式 */
function suggestedFromMeterCostV1(cost: number): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  return Math.round(cost / 0.65);
}

/**
 * 長尺線の単価を1mあたりへ正規化する。
 * すでに1m単価の行は金額を変えない。
 */
export function normalizeCableCostItemV1<T extends CablePriceItemV1>(item: T): T {
  if (!isLengthCableMasterItemV1(item)) return item;
  const meters = packMetersFromNameV1(String(item.name || ""));
  const unit = String(item.unit || "");
  if (!(meters > 0)) {
    if (unit === "m" || unit === "") return item;
    if (/^(巻|箱|ｍ|M)$/i.test(unit)) return { ...item, unit: "m" };
    return item;
  }
  const watanabePrice = perMeterFromBoxPriceV1(item.watanabePrice, meters);
  const netPrice = perMeterFromBoxPriceV1(item.netPrice, meters);
  const costPrice = perMeterFromBoxPriceV1(item.costPrice, meters);
  const changed =
    watanabePrice !== item.watanabePrice ||
    netPrice !== item.netPrice ||
    costPrice !== item.costPrice;
  if (!changed && unit === "m") return item;
  const cost = costPrice ?? item.costPrice ?? null;
  const suggested =
    changed && cost != null ? suggestedFromMeterCostV1(Number(cost)) : item.suggestedQuotePrice;
  return {
    ...item,
    unit: "m",
    watanabePrice,
    netPrice,
    costPrice,
    suggestedQuotePrice: suggested ?? null,
  };
}

/**
 * 選んだケーブルの1m単価×m数を合計する。
 * 未選択の行は仕入原価を上書きしない。
 */
export function activeCablePurchaseYenV1(
  uses: EstimateCableUseV1[] | null | undefined
): number | null {
  if (!Array.isArray(uses) || !uses.length) return null;
  let any = false;
  let sum = 0;
  for (const row of uses) {
    const price = Number(row?.unitPricePerM);
    const meters = Number(row?.meters);
    if (!(price > 0) || !(meters > 0)) continue;
    any = true;
    sum += Math.round(price * meters);
  }
  return any ? sum : null;
}

/**
 * 保存済みのケーブル行だけ残す。
 * 空の下書き行は既存原価を壊さない。
 */
export function sanitizeCableUsesV1(raw: unknown): EstimateCableUseV1[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const uses: EstimateCableUseV1[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const name = String(rec.name || "").trim();
    const itemNo = String(rec.itemNo || "").trim();
    if (!name && !itemNo) continue;
    const unitPricePerM = Number(rec.unitPricePerM);
    const meters = Number(rec.meters);
    const vendor = String(rec.vendor || "").trim();
    uses.push({
      itemNo: itemNo || undefined,
      name,
      unitPricePerM: Number.isFinite(unitPricePerM) ? unitPricePerM : 0,
      meters: Number.isFinite(meters) ? meters : 0,
      vendor: vendor || undefined,
    });
  }
  return uses.length ? uses : undefined;
}
