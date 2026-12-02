/**
 * 工事原価・仕入先の比較マスター。
 * 公開CSVが失敗しても見積画面は止めず、
 * 直前の成功分か主要部材の控えを返す。
 */

import { normalizeRole } from "../auth/roles.js";
import { suggestQuoteFromCostV1 } from "../business/internal-margin-v1.js";

export const COST_SHEET_ID_V1 = "176CJpw_zXOsGEUOX9od7Ug8Sf2scgdAKtOYChlcR-L4";

export const COST_SHEET_NAME_V1 = "原価・仕入比較マスター";

export const COST_SHEET_CSV_URL_V1 =
  "https://docs.google.com/spreadsheets/d/" +
  COST_SHEET_ID_V1 +
  "/gviz/tq?tqx=out:csv&sheet=" +
  encodeURIComponent(COST_SHEET_NAME_V1);

export const COST_SHEET_CATEGORIES_V1 = [
  "電線・ケーブル",
  "配管・ボックス",
  "盤・ブレーカー",
  "配線器具",
  "照明・誘導灯",
  "空調",
  "ポンプ",
  "通信・TV・アンテナ",
  "防犯カメラ",
  "防災・セキュリティ",
  "TiSLY・IoT",
] as const;

export type CostSheetSourceV1 = "sheet" | "cache" | "fallback";

export interface CostSheetItemV1 {
  no: string;
  category: string;
  name: string;
  maker: string;
  unit: string;
  watanabePrice: number | null;
  netPrice: number | null;
  recommendedVendor: string;
  costPrice: number | null;
  suggestedQuotePrice: number | null;
  memo: string;
}

export interface CostSheetLoadV1 {
  items: CostSheetItemV1[];
  source: CostSheetSourceV1;
  fetchedAt: string | null;
  stale: boolean;
  warning: string;
  sheetStatus: number | null;
}

export interface CostSheetQueryV1 {
  q?: string;
  category?: string;
}

interface CostSheetCacheV1 {
  items: CostSheetItemV1[];
  fetchedAt: string;
  fetchedAtMs: number;
}

const CACHE_TTL_MS = 10 * 60 * 1000;

const CATEGORY_MATCHERS: Array<{ label: string; test: RegExp }> = [
  { label: "電線・ケーブル", test: /電線|ケーブル|VVF|CV/ },
  { label: "配管・ボックス", test: /配管|ボックス|PF管|CD管/ },
  { label: "盤・ブレーカー", test: /ブレーカ|分電盤|^盤/ },
  { label: "配線器具", test: /配線器具|コンセント|スイッチ/ },
  { label: "照明・誘導灯", test: /照明|誘導灯|ダウンライト/ },
  { label: "空調", test: /空調|エアコン/ },
  { label: "ポンプ", test: /ポンプ/ },
  { label: "通信・TV・アンテナ", test: /アンテナ|同軸|テレビ|通信|\bLAN\b/ },
  { label: "防犯カメラ", test: /防犯|カメラ|NVR|レコーダー/ },
  { label: "防災・セキュリティ", test: /防災|火災|セキュリティ|感知器|マグネット/ },
  { label: "TiSLY・IoT", test: /TiSLY|ティーズリー|IoT|RP2350/i },
];

let memoryCache: CostSheetCacheV1 | null = null;

/** テストがキャッシュを空に戻す */
export function resetCostSheetCacheForTestsV1(): void {
  memoryCache = null;
}

/**
 * 見積を開く社内ロールだけ原価を読める。
 * 施主の owner と閲覧の viewer は拒否する。
 */
export function canReadCostSheetMasterV1(role: string | undefined): boolean {
  const name = normalizeRole(role || "viewer");
  if (name === "viewer" || name === "owner") return false;
  return (
    name === "surveyor" ||
    name === "maintenance" ||
    name === "installer" ||
    name === "manager" ||
    name === "admin" ||
    name === "super_admin"
  );
}

export function canonicalizeCostCategoryV1(raw: string): string {
  const text = String(raw || "").trim();
  if (!text) return "その他";
  const exact = COST_SHEET_CATEGORIES_V1.find((label) => label === text);
  if (exact) return exact;
  for (const rule of CATEGORY_MATCHERS) {
    if (rule.test.test(text)) return rule.label;
  }
  return text;
}

function seedItem(
  partial: Omit<CostSheetItemV1, "suggestedQuotePrice" | "memo"> & {
    memo?: string;
    suggestedQuotePrice?: number | null;
  }
): CostSheetItemV1 {
  const cost = partial.costPrice;
  const suggested =
    partial.suggestedQuotePrice != null
      ? partial.suggestedQuotePrice
      : cost != null
        ? suggestQuoteFromCostV1(cost)
        : null;
  return {
    ...partial,
    suggestedQuotePrice: suggested,
    memo: partial.memo || "控えマスター（シート未取得時の概算）",
  };
}

/**
 * 電材・防犯カメラ・TiSLYの控え。
 * シートが非公開でも明細追加が止まらない。
 */
export function fallbackCostSheetItemsV1(): CostSheetItemV1[] {
  return [
    seedItem({
      no: "FB-001",
      category: "電線・ケーブル",
      name: "VVF 1.6mm 2心",
      maker: "富士電線",
      unit: "m",
      watanabePrice: 78,
      netPrice: 62,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 62,
    }),
    seedItem({
      no: "FB-002",
      category: "電線・ケーブル",
      name: "VVF 2.0mm 3心",
      maker: "富士電線",
      unit: "m",
      watanabePrice: 168,
      netPrice: 149,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 149,
    }),
    seedItem({
      no: "FB-003",
      category: "配管・ボックス",
      name: "PF管 16",
      maker: "未来工業",
      unit: "m",
      watanabePrice: 92,
      netPrice: 110,
      recommendedVendor: "渡辺パイプ",
      costPrice: 92,
    }),
    seedItem({
      no: "FB-004",
      category: "配管・ボックス",
      name: "アウトレットボックス 浅型",
      maker: "未来工業",
      unit: "個",
      watanabePrice: 86,
      netPrice: 120,
      recommendedVendor: "渡辺パイプ",
      costPrice: 86,
    }),
    seedItem({
      no: "FB-005",
      category: "盤・ブレーカー",
      name: "漏電ブレーカ 2P1E 20A",
      maker: "パナソニック",
      unit: "個",
      watanabePrice: 4280,
      netPrice: 3980,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 3980,
    }),
    seedItem({
      no: "FB-006",
      category: "配線器具",
      name: "埋込コンセント 15A",
      maker: "パナソニック",
      unit: "個",
      watanabePrice: 320,
      netPrice: 280,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 280,
    }),
    seedItem({
      no: "FB-007",
      category: "照明・誘導灯",
      name: "LEDダウンライト 60形",
      maker: "オーデリック",
      unit: "台",
      watanabePrice: 2480,
      netPrice: 2680,
      recommendedVendor: "渡辺パイプ",
      costPrice: 2480,
    }),
    seedItem({
      no: "FB-008",
      category: "空調",
      name: "ルームエアコン 6畳",
      maker: "ダイキン",
      unit: "台",
      watanabePrice: 68000,
      netPrice: 72000,
      recommendedVendor: "渡辺パイプ",
      costPrice: 68000,
    }),
    seedItem({
      no: "FB-009",
      category: "ポンプ",
      name: "浅井戸ポンプ 150W",
      maker: "川本ポンプ",
      unit: "台",
      watanabePrice: 28600,
      netPrice: 31200,
      recommendedVendor: "渡辺パイプ",
      costPrice: 28600,
    }),
    seedItem({
      no: "FB-010",
      category: "通信・TV・アンテナ",
      name: "S-5C-FB 同軸ケーブル",
      maker: "日本アンテナ",
      unit: "m",
      watanabePrice: 98,
      netPrice: 86,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 86,
    }),
    seedItem({
      no: "FB-011",
      category: "防犯カメラ",
      name: "屋外バレット PoE カメラ",
      maker: "Hikvision",
      unit: "台",
      watanabePrice: 14800,
      netPrice: 9800,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 9800,
    }),
    seedItem({
      no: "FB-012",
      category: "防犯カメラ",
      name: "NVR 4ch PoE",
      maker: "Hikvision",
      unit: "台",
      watanabePrice: 24800,
      netPrice: 19800,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 19800,
    }),
    seedItem({
      no: "FB-013",
      category: "防災・セキュリティ",
      name: "住宅用火災警報器 煙式",
      maker: "パナソニック",
      unit: "個",
      watanabePrice: 2480,
      netPrice: 1980,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 1980,
    }),
    seedItem({
      no: "FB-014",
      category: "防災・セキュリティ",
      name: "マグネット開閉センサー",
      maker: "竹中エンジニアリング",
      unit: "個",
      watanabePrice: 1680,
      netPrice: 2100,
      recommendedVendor: "渡辺パイプ",
      costPrice: 1680,
    }),
    seedItem({
      no: "FB-015",
      category: "TiSLY・IoT",
      name: "TiSLY 警備基板 RP2350",
      maker: "TiSLY",
      unit: "台",
      watanabePrice: 12800,
      netPrice: 12800,
      recommendedVendor: "TiSLY在庫",
      costPrice: 12800,
    }),
    seedItem({
      no: "FB-016",
      category: "TiSLY・IoT",
      name: "TiSLY 人感 mmWave",
      maker: "TiSLY",
      unit: "台",
      watanabePrice: 4200,
      netPrice: 3800,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 3800,
    }),
  ];
}

/** 引用符と改行を含むCSVを行へ分解する */
export function parseCsvRowsV1(text: string): string[][] {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function parseYenV1(raw: string): number | null {
  const text = String(raw || "")
    .replace(/[０-９]/g, (digit) =>
      String.fromCharCode(digit.charCodeAt(0) - 0xfee0)
    )
    .replace(/[¥￥,\s円，]/g, "")
    .trim();
  if (!text || text === "-" || text === "—" || text === "－" || text === "未") {
    return null;
  }
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return Math.round(value);
}

function headerScore(key: string, header: string): number {
  const h = header.trim();
  if (!h) return 0;
  if (h.toLowerCase() === key.toLowerCase()) return 8;
  if (key === "no" && /^(no|番号|＃|#)$/i.test(h)) return 6;
  if (key === "suggestedQuotePrice" && /見積単価|粗利35|提出単価/.test(h)) return 7;
  if (key === "watanabePrice" && /渡辺/.test(h)) return 7;
  if (key === "netPrice" && /ネット/.test(h)) return 7;
  if (key === "recommendedVendor" && /推奨仕入|仕入先/.test(h)) return 7;
  if (key === "costPrice" && /採用最安|最安原価|原価/.test(h)) return 5;
  if (key === "category" && /カテゴリ|分類/.test(h)) return 5;
  if (key === "maker" && /メーカー|型番/.test(h)) return 5;
  if (key === "name" && /品名|品目|名称|規格/.test(h)) return 4;
  if (key === "unit" && /単位/.test(h)) return 4;
  if (key === "memo" && /備考|メモ/.test(h)) return 4;
  return 0;
}

const HEADER_KEYS = [
  "no",
  "category",
  "name",
  "maker",
  "unit",
  "watanabePrice",
  "netPrice",
  "recommendedVendor",
  "costPrice",
  "suggestedQuotePrice",
  "memo",
] as const;

function mapHeaders(headers: string[]): Map<string, number> {
  const pairs: Array<{ key: string; index: number; score: number }> = [];
  headers.forEach((header, index) => {
    for (const key of HEADER_KEYS) {
      const score = headerScore(key, header);
      if (score > 0) pairs.push({ key, index, score });
    }
  });
  pairs.sort((a, b) => b.score - a.score);
  const usedKeys = new Set<string>();
  const usedIndex = new Set<number>();
  const map = new Map<string, number>();
  for (const pair of pairs) {
    if (usedKeys.has(pair.key) || usedIndex.has(pair.index)) continue;
    usedKeys.add(pair.key);
    usedIndex.add(pair.index);
    map.set(pair.key, pair.index);
  }
  return map;
}

function looksLikeHeader(cells: string[]): boolean {
  const joined = cells.join(" ");
  return /品名|カテゴリ|原価|メーカー|単位|name|costPrice/i.test(joined);
}

function cell(row: string[], map: Map<string, number>, key: string): string {
  const index = map.get(key);
  if (index == null) return "";
  return row[index] ?? "";
}

function pickVendor(
  given: string,
  watanabe: number | null,
  net: number | null
): string {
  const text = given.trim();
  if (text) return text;
  if (watanabe != null && net != null) {
    return net < watanabe ? "ネット通販（e431/Amazon）" : "渡辺パイプ";
  }
  if (watanabe != null) return "渡辺パイプ";
  if (net != null) return "ネット通販（e431/Amazon）";
  return "";
}

/** ヘッダ名が揺れても原価行へ揃える */
export function parseCostSheetCsvV1(text: string): CostSheetItemV1[] {
  const rows = parseCsvRowsV1(text);
  let headerIndex = -1;
  for (let i = 0; i < Math.min(rows.length, 8); i += 1) {
    if (looksLikeHeader(rows[i])) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex < 0) return [];
  const map = mapHeaders(rows[headerIndex]);
  if (!map.has("name")) return [];
  const items: CostSheetItemV1[] = [];
  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const name = cell(row, map, "name").trim();
    if (!name) continue;
    const watanabePrice = parseYenV1(cell(row, map, "watanabePrice"));
    const netPrice = parseYenV1(cell(row, map, "netPrice"));
    let costPrice = parseYenV1(cell(row, map, "costPrice"));
    if (costPrice == null) {
      const prices = [watanabePrice, netPrice].filter(
        (value): value is number => value != null
      );
      costPrice = prices.length ? Math.min(...prices) : null;
    }
    let suggested = parseYenV1(cell(row, map, "suggestedQuotePrice"));
    if (suggested == null && costPrice != null) {
      suggested = suggestQuoteFromCostV1(costPrice);
    }
    items.push({
      no: cell(row, map, "no").trim() || String(items.length + 1),
      category: canonicalizeCostCategoryV1(cell(row, map, "category")),
      name,
      maker: cell(row, map, "maker").trim(),
      unit: cell(row, map, "unit").trim() || "式",
      watanabePrice,
      netPrice,
      recommendedVendor: pickVendor(
        cell(row, map, "recommendedVendor"),
        watanabePrice,
        netPrice
      ),
      costPrice,
      suggestedQuotePrice: suggested,
      memo: cell(row, map, "memo").trim(),
    });
  }
  return items;
}

export function queryCostSheetItemsV1(
  items: CostSheetItemV1[],
  query: CostSheetQueryV1 = {}
): CostSheetItemV1[] {
  const category = String(query.category || "").trim();
  const keyword = String(query.q || "").trim().toLowerCase();
  return items.filter((item) => {
    if (category && category !== "すべて" && item.category !== category) {
      return false;
    }
    if (!keyword) return true;
    const hay = [item.name, item.maker, item.memo, item.recommendedVendor, item.no]
      .join(" ")
      .toLowerCase();
    return hay.includes(keyword);
  });
}

export function listCostSheetCategoriesV1(items: CostSheetItemV1[]): string[] {
  const known = new Set<string>(COST_SHEET_CATEGORIES_V1);
  const extra = items
    .map((item) => item.category)
    .filter((category) => category && !known.has(category));
  return [...COST_SHEET_CATEGORIES_V1, ...Array.from(new Set(extra))];
}

function looksLikeCsv(text: string): boolean {
  const head = text.slice(0, 240).toLowerCase();
  if (head.includes("<html") || head.includes("<!doctype")) return false;
  return text.includes(",") || text.includes("\n");
}

function fallbackLoad(warning: string, status: number | null): CostSheetLoadV1 {
  return {
    items: fallbackCostSheetItemsV1(),
    source: "fallback",
    fetchedAt: null,
    stale: true,
    warning,
    sheetStatus: status,
  };
}

/**
 * 成功分だけメモリに残す。
 * 失敗時は控えを返し、前回の成功を消さない。
 */
export async function loadCostSheetItemsV1(opts?: {
  refresh?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  timeoutMs?: number;
}): Promise<CostSheetLoadV1> {
  const nowMs = opts?.nowMs ?? Date.now();
  const refresh = opts?.refresh === true;
  if (!refresh && memoryCache && nowMs - memoryCache.fetchedAtMs < CACHE_TTL_MS) {
    return {
      items: memoryCache.items,
      source: "cache",
      fetchedAt: memoryCache.fetchedAt,
      stale: false,
      warning: "",
      sheetStatus: 200,
    };
  }
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 8000;
  let status: number | null = null;
  try {
    const response = await fetchImpl(COST_SHEET_CSV_URL_V1, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "text/csv,text/plain,*/*" },
      redirect: "follow",
    });
    status = response.status;
    if (!response.ok) {
      throw new Error(`sheet status ${response.status}`);
    }
    const text = await response.text();
    if (!looksLikeCsv(text)) {
      throw new Error("sheet body is not csv");
    }
    const items = parseCostSheetCsvV1(text);
    if (!items.length) throw new Error("sheet csv has no items");
    const fetchedAt = new Date(nowMs).toISOString();
    memoryCache = { items, fetchedAt, fetchedAtMs: nowMs };
    return {
      items,
      source: "sheet",
      fetchedAt,
      stale: false,
      warning: "",
      sheetStatus: status,
    };
  } catch {
    if (memoryCache) {
      return {
        items: memoryCache.items,
        source: "cache",
        fetchedAt: memoryCache.fetchedAt,
        stale: true,
        warning: "最新の取得に失敗したため、直前の原価マスターを返しています。",
        sheetStatus: status,
      };
    }
    return fallbackLoad(
      "スプレッドシートを取得できなかったため、控えの主要部材を返しています。",
      status
    );
  }
}
