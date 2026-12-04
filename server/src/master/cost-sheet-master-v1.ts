/**
 * 工事原価・仕入先の比較マスター。
 * 公開CSVが失敗しても見積画面は止めず、
 * 直前の成功分か主要部材の控えを返す。
 */

import { normalizeRole } from "../auth/roles.js";
import { suggestQuoteFromCostV1 } from "../business/internal-margin-v1.js";
import { normalizeCableCostItemV1 } from "./cable-meter-price-v1.js";

export const COST_SHEET_ID_V1 = "176CJpw_zXOsGEUOX9od7Ug8Sf2scgdAKtOYChlcR-L4";

export const COST_SHEET_NAME_V1 = "原価・仕入比較マスター";

/**
 * 日本語シート名は一度だけ符号化し、gvizの次にCSV書出を試す。
 * 二重に符号化するとシート名がずれて品目が空になる。
 */
export function costSheetCsvUrlsV1(): string[] {
  const sheet = encodeURIComponent(COST_SHEET_NAME_V1);
  const id = COST_SHEET_ID_V1;
  return [
    `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${sheet}`,
    `https://docs.google.com/spreadsheets/d/${id}/export?format=csv`,
  ];
}

export const COST_SHEET_CSV_URL_V1 = costSheetCsvUrlsV1()[0];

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
  /** CSVではなくログインHTMLが返ったときtrue */
  htmlRejected: boolean;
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
    seedItem({
      no: "FB-017",
      category: "防犯カメラ",
      name: "H.View 4K画質 フルカラー防犯カメラ",
      maker: "H.View",
      unit: "台",
      watanabePrice: 19800,
      netPrice: 17300,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 17300,
    }),
    seedItem({
      no: "FB-018",
      category: "防犯カメラ",
      name: "H.View 防犯録画機 NVRビデオレコーダー",
      maker: "H.View",
      unit: "台",
      watanabePrice: 22800,
      netPrice: 19475,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 19475,
    }),
    seedItem({
      no: "FB-019",
      category: "防犯カメラ",
      name: "監視カメラ用HDD Seagate SkyHawk",
      maker: "Seagate",
      unit: "台",
      watanabePrice: 27800,
      netPrice: 25800,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 25800,
    }),
    seedItem({
      no: "FB-020",
      category: "電線・ケーブル",
      name: "CVT 2sq 2心",
      maker: "富士電線",
      unit: "m",
      watanabePrice: 180,
      netPrice: 150,
      recommendedVendor: "渡辺パイプ",
      costPrice: 150,
    }),
    seedItem({
      no: "FB-021",
      category: "配管・ボックス",
      name: "MFS 露出ボックス",
      maker: "未来工業",
      unit: "個",
      watanabePrice: 160,
      netPrice: 140,
      recommendedVendor: "渡辺パイプ",
      costPrice: 140,
    }),
    seedItem({
      no: "FB-022",
      category: "盤・ブレーカー",
      name: "BQR 分岐ブレーカ 20A",
      maker: "パナソニック",
      unit: "個",
      watanabePrice: 980,
      netPrice: 860,
      recommendedVendor: "渡辺パイプ",
      costPrice: 860,
    }),
    seedItem({
      no: "FB-023",
      category: "配線器具",
      name: "WTF 埋込スイッチ",
      maker: "パナソニック",
      unit: "個",
      watanabePrice: 420,
      netPrice: 360,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 360,
    }),
    seedItem({
      no: "FB-024",
      category: "電線・ケーブル",
      name: "絶縁ビニルシースケーブル VVF 2.0×2C",
      maker: "富士電線",
      unit: "m",
      watanabePrice: 218,
      netPrice: 218,
      recommendedVendor: "渡辺パイプ",
      costPrice: 218,
    }),
    seedItem({
      no: "FB-025",
      category: "電線・ケーブル",
      name: "屋外用 Cat6 LANケーブル",
      maker: "日本製線",
      unit: "m",
      watanabePrice: 98,
      netPrice: 98,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 98,
    }),
    seedItem({
      no: "FB-026",
      category: "電線・ケーブル",
      name: "支持線付 Cat.5e",
      maker: "日本製線",
      unit: "m",
      watanabePrice: 116,
      netPrice: 116,
      recommendedVendor: "渡辺パイプ",
      costPrice: 116,
    }),
    seedItem({
      no: "FB-027",
      category: "通信・TV・アンテナ",
      name: "同軸 S-5C-FB-AL",
      maker: "日本アンテナ",
      unit: "m",
      watanabePrice: 49,
      netPrice: 49,
      recommendedVendor: "ネット通販（e431/Amazon）",
      costPrice: 49,
    }),
    seedItem({
      no: "FB-028",
      category: "電線・ケーブル",
      name: "CVT 14×3C",
      maker: "富士電線",
      unit: "m",
      watanabePrice: 1379,
      netPrice: 1379,
      recommendedVendor: "渡辺パイプ",
      costPrice: 1379,
    }),
  ].map((item) => normalizeCableCostItemV1(item));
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
    items.push(
      normalizeCableCostItemV1({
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
      })
    );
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

/**
 * ログイン画面のHTMLと、品目行のあるCSVを見分ける。
 * 制限付きシートは200でもHTMLを返すのでCSVにしない。
 */
export function classifyCostSheetBodyV1(
  text: string,
  contentType = ""
): "csv" | "html" | "empty" {
  const head = `${contentType}\n${String(text || "").slice(0, 500)}`.toLowerCase();
  if (
    head.includes("<html") ||
    head.includes("<!doctype") ||
    head.includes("accounts.google.com")
  ) {
    return "html";
  }
  const body = String(text || "");
  if (!body.trim()) return "empty";
  if (!body.includes(",") && !body.includes("\n")) return "empty";
  return "csv";
}

function fallbackLoad(
  warning: string,
  status: number | null,
  htmlRejected: boolean
): CostSheetLoadV1 {
  return {
    items: fallbackCostSheetItemsV1(),
    source: "fallback",
    fetchedAt: null,
    stale: true,
    warning,
    sheetStatus: status,
    htmlRejected,
  };
}

async function readSheetAttemptV1(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number
): Promise<{ status: number; kind: "csv" | "html" | "empty" | "error"; text: string }> {
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "text/csv,text/plain,*/*" },
      redirect: "follow",
    });
    const text = await response.text();
    const type = response.headers.get("content-type") || "";
    const kind = classifyCostSheetBodyV1(text, type);
    if (!response.ok) {
      return { status: response.status, kind: kind === "csv" ? "error" : kind, text };
    }
    return { status: response.status, kind, text };
  } catch {
    return { status: 0, kind: "error", text: "" };
  }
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
      items: memoryCache.items.map((item) => normalizeCableCostItemV1(item)),
      source: "cache",
      fetchedAt: memoryCache.fetchedAt,
      stale: false,
      warning: "",
      sheetStatus: 200,
      htmlRejected: false,
    };
  }
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 8000;
  let status: number | null = null;
  let sawHtml = false;
  for (const url of costSheetCsvUrlsV1()) {
    const attempt = await readSheetAttemptV1(fetchImpl, url, timeoutMs);
    if (attempt.status) status = attempt.status;
    if (attempt.kind === "html") {
      sawHtml = true;
      continue;
    }
    if (attempt.kind !== "csv") continue;
    const items = parseCostSheetCsvV1(attempt.text).map((item) =>
      normalizeCableCostItemV1(item)
    );
    if (!items.length) continue;
    const fetchedAt = new Date(nowMs).toISOString();
    memoryCache = { items, fetchedAt, fetchedAtMs: nowMs };
    return {
      items,
      source: "sheet",
      fetchedAt,
      stale: false,
      warning: "",
      sheetStatus: attempt.status || status,
      htmlRejected: false,
    };
  }
  if (memoryCache) {
    return {
      items: memoryCache.items.map((item) => normalizeCableCostItemV1(item)),
      source: "cache",
      fetchedAt: memoryCache.fetchedAt,
      stale: true,
      warning: sawHtml
        ? "スプレッドシートが制限付きでHTMLを返しました。直前の原価マスターで照合を続けます。"
        : "最新の取得に失敗したため、直前の原価マスターを返しています。",
      sheetStatus: status,
      htmlRejected: sawHtml,
    };
  }
  return fallbackLoad(
    sawHtml
      ? "スプレッドシートが制限付きでHTMLを返しました。内蔵の主要部材で照合を続けます。"
      : "スプレッドシートを取得できなかったため、控えの主要部材を返しています。",
    status,
    sawHtml
  );
}
