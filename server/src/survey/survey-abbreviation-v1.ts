/**
 * 現調略語を正式名称と数量へ変える。
 * 辞書ファイルが既にあるときは上書きしない。
 * お客様の帳票にはこの辞書を出さない。
 */
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { normalizeRole } from "../auth/roles.js";

export interface SurveyAbbreviationRuleV1 {
  id: string;
  triggers: string[];
  formalName: string;
  defaultUnit: string;
  masterKeyword: string;
}

export interface SurveyAbbreviationLineV1 {
  name: string;
  quantity: number;
  unit: string;
  masterKeyword: string;
  /** 原価照合だけに使う。見積の品名には入れない */
  costQuery: string;
}

export interface SurveyAbbreviationConvertResultV1 {
  text: string;
  lines: SurveyAbbreviationLineV1[];
  replacedCount: number;
}

export interface SurveyAbbreviationCostHitV1 {
  index: number;
  applied?: boolean;
  costPrice?: number;
  recommendedVendor?: string;
  matchKind?: string;
  matchedMasterName?: string;
}

export interface SurveyAbbreviationEstimateItemV1 {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
  category: "other";
  memo: string;
  costPrice?: number;
  recommendedVendor?: string;
  needsManualCost: boolean;
  costMatchKind?: string;
  matchedMasterName?: string;
  priceSource?: string;
}

interface StoreFileV1 {
  version: 1;
  seeded: boolean;
  rules: SurveyAbbreviationRuleV1[];
}

type StoreReadV1 =
  | { kind: "missing" }
  | { kind: "ok"; data: StoreFileV1 }
  | { kind: "broken" };

const MAX_RULES = 200;
const MAX_TRIGGERS = 12;
const MAX_TEXT = 20000;

/** 初回だけ入れる現場の定番略語。既存ファイルは触らない */
export const SURVEY_ABBREVIATION_PRESETS_V1: SurveyAbbreviationRuleV1[] =
  [
    {
      id: "preset-camera",
      triggers: ["カメラ", "防犯カメラ"],
      formalName: "夜間カラーカメラ (HV-800G2A5)",
      defaultUnit: "台",
      masterKeyword: "HV-800G2A5",
    },
    {
      id: "preset-nvr",
      triggers: ["レコーダー", "NVR", "録画機"],
      formalName: "レコーダー8ch (NVR301-16S3-P8)",
      defaultUnit: "台",
      masterKeyword: "NVR301-16S3-P8",
    },
    {
      id: "preset-hdd",
      triggers: ["HDD", "ハードディスク"],
      formalName: "レコーダー用HDD 3TB",
      defaultUnit: "台",
      masterKeyword: "HDD 3TB",
    },
    {
      id: "preset-pf",
      triggers: ["配管", "PF", "PF管"],
      formalName: "PF2重管",
      defaultUnit: "m",
      masterKeyword: "PF2重管",
    },
    {
      id: "preset-lan",
      triggers: ["配線", "ラン", "LAN"],
      formalName: "LANケーブル",
      defaultUnit: "m",
      masterKeyword: "LANケーブル",
    },
    {
      id: "preset-vvf",
      triggers: ["VVF", "2ミリ", "2.0"],
      formalName: "VVFケーブル 2.0×2C",
      defaultUnit: "m",
      masterKeyword: "VVF 2.0",
    },
    {
      id: "preset-wb",
      triggers: ["ボックス", "ウオル"],
      formalName: "ウオルボックス (WB-3AOJ)",
      defaultUnit: "個",
      masterKeyword: "WB-3AOJ",
    },
    {
      id: "preset-rp",
      triggers: ["RP", "主装置"],
      formalName: "TiSLY主装置 (RP2350 8ch)",
      defaultUnit: "台",
      masterKeyword: "RP2350",
    },
  ];

const UNIT_PATTERN =
  "台|個|本|式|枚|箇所|口|点|セット|m";

/** 施主と閲覧者は辞書を読めない。社内の現調だけ */
export function canUseSurveyAbbreviationV1(
  role: string | undefined
): boolean {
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

export function surveyAbbreviationDirV1(dir?: string): string {
  const custom = String(
    dir ?? process.env.SURVEY_ABBREVIATION_DATA_DIR ?? ""
  ).trim();
  return custom
    ? path.resolve(custom)
    : path.join(process.cwd(), "data", "survey-abbreviations");
}

function dictionaryPath(dir?: string): string {
  return path.join(surveyAbbreviationDirV1(dir), "dictionary-v1.json");
}

function clonePresets(): SurveyAbbreviationRuleV1[] {
  return SURVEY_ABBREVIATION_PRESETS_V1.map((rule) => ({
    ...rule,
    triggers: [...rule.triggers],
  }));
}

function readStore(dir?: string): StoreReadV1 {
  const filePath = dictionaryPath(dir);
  if (!fs.existsSync(filePath)) return { kind: "missing" };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as StoreFileV1;
    if (!parsed || !Array.isArray(parsed.rules)) return { kind: "broken" };
    return {
      kind: "ok",
      data: {
        version: 1,
        seeded: parsed.seeded !== false,
        rules: parsed.rules.map(normalizeStoredRule).filter(
          (rule): rule is SurveyAbbreviationRuleV1 => rule != null
        ),
      },
    };
  } catch {
    return { kind: "broken" };
  }
}

function writeStore(data: StoreFileV1, dir?: string): void {
  const filePath = dictionaryPath(dir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
}

function normalizeStoredRule(raw: unknown): SurveyAbbreviationRuleV1 | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<SurveyAbbreviationRuleV1>;
  const id = String(row.id ?? "").trim();
  const formalName = normalizeLabel(row.formalName);
  const triggers = normalizeTriggers(row.triggers);
  if (!id || !formalName || !triggers.length) return null;
  return {
    id,
    triggers,
    formalName,
    defaultUnit: canonUnit(String(row.defaultUnit ?? "")) || "式",
    masterKeyword: normalizeLabel(row.masterKeyword).slice(0, 80),
  };
}

/** 読めないファイルは残し、無いときだけ定番を書く */
export function loadSurveyAbbreviationRulesV1(
  dir?: string
): SurveyAbbreviationRuleV1[] {
  const current = readStore(dir);
  if (current.kind === "broken") return clonePresets();
  if (current.kind === "ok") return current.data.rules;
  const seeded: StoreFileV1 = {
    version: 1,
    seeded: true,
    rules: clonePresets(),
  };
  writeStore(seeded, dir);
  return seeded.rules;
}

function assertWritable(dir?: string): StoreFileV1 {
  const current = readStore(dir);
  if (current.kind === "broken") {
    throw new Error("略語辞書を読めないため保存しません");
  }
  if (current.kind === "ok") return current.data;
  return { version: 1, seeded: true, rules: clonePresets() };
}

export function createSurveyAbbreviationRuleV1(
  input: unknown,
  dir?: string
): SurveyAbbreviationRuleV1 {
  const store = assertWritable(dir);
  if (store.rules.length >= MAX_RULES) {
    throw new Error("略語辞書がいっぱいです");
  }
  const rule = sanitizeInput(input, randomUUID());
  store.rules.push(rule);
  writeStore({ version: 1, seeded: true, rules: store.rules }, dir);
  return rule;
}

export function updateSurveyAbbreviationRuleV1(
  id: string,
  input: unknown,
  dir?: string
): SurveyAbbreviationRuleV1 {
  const store = assertWritable(dir);
  const index = store.rules.findIndex((rule) => rule.id === id);
  if (index < 0) throw new Error("rule not found");
  const next = sanitizeInput(input, id);
  store.rules[index] = next;
  writeStore({ version: 1, seeded: true, rules: store.rules }, dir);
  return next;
}

export function deleteSurveyAbbreviationRuleV1(
  id: string,
  dir?: string
): void {
  const store = assertWritable(dir);
  const next = store.rules.filter((rule) => rule.id !== id);
  if (next.length === store.rules.length) throw new Error("rule not found");
  writeStore({ version: 1, seeded: true, rules: next }, dir);
}

function sanitizeInput(input: unknown, id: string): SurveyAbbreviationRuleV1 {
  const body = (input ?? {}) as Record<string, unknown>;
  const formalName = normalizeLabel(body.formalName);
  const triggers = normalizeTriggers(body.triggers);
  if (!formalName) throw new Error("正式名称を入力してください");
  if (!triggers.length) throw new Error("略語を1つ以上入れてください");
  return {
    id,
    triggers,
    formalName,
    defaultUnit: canonUnit(String(body.defaultUnit ?? "")) || "式",
    masterKeyword: normalizeLabel(body.masterKeyword).slice(0, 80),
  };
}

function normalizeTriggers(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : String(raw ?? "").split(/[,、，]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const text = normalizeLabel(item).slice(0, 40);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= MAX_TRIGGERS) break;
  }
  return out;
}

function normalizeLabel(raw: unknown): string {
  return String(raw ?? "").normalize("NFKC").trim();
}

/** 全角数字と全角のｍ、メートル表記を揃える */
export function normalizeSurveyMemoV1(raw: string): string {
  const text = String(raw ?? "").normalize("NFKC").replace(/\r\n/g, "\n");
  return text.replace(
    /(\d+(?:\.\d+)?)[ \t　]*(?:メートル|メーター)/g,
    "$1m"
  );
}

function canonUnit(raw: string): string {
  const key = normalizeLabel(raw);
  if (!key) return "";
  if (key === "セット") return "式";
  if (
    key === "メートル" ||
    key === "メーター" ||
    key.toLowerCase() === "m"
  ) {
    return "m";
  }
  return key.slice(0, 8);
}

function formatQty(value: number): string {
  if (!Number.isFinite(value)) return "1";
  const rounded = Math.round(value * 1000) / 1000;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-9) {
    return String(Math.round(rounded));
  }
  return String(rounded);
}

function formatItem(name: string, quantity: number, unit: string): string {
  return `${name} ${formatQty(quantity)}${unit}`;
}

function costQueryOf(name: string, keyword: string): string {
  const key = keyword.trim();
  if (!key || name.includes(key)) return name;
  return `${name} ${key}`.trim();
}

interface RangeV1 {
  start: number;
  end: number;
}

interface HitV1 {
  start: number;
  end: number;
  rule: SurveyAbbreviationRuleV1;
  quantity: number;
  unit: string;
  replace: boolean;
}

function overlaps(ranges: RangeV1[], start: number, end: number): boolean {
  return ranges.some((range) => start < range.end && end > range.start);
}

function leftBoundary(source: string, index: number): boolean {
  if (index <= 0) return true;
  const ch = source[index - 1];
  if (/[をがはのにへと\s　、,，/／・。．.!！?？\n\r]/.test(ch)) return true;
  return !/[A-Za-z0-9.ぁ-んァ-ヶー一-龯]/.test(ch);
}

function wordContinues(source: string, index: number): boolean {
  const ch = source[index] || "";
  if (!ch) return false;
  return !/[をがはのにへと\s　、,，/／・。．.!！?？\n\r]/.test(ch);
}

function segmentEdge(ch: string): boolean {
  return !ch || /[\s　、,，/／・。．.!！?？\n\rと]/.test(ch);
}

function readQuantity(
  source: string,
  index: number,
  allowBare: boolean
): { quantity: number; unit: string | null; end: number } | null {
  const rest = source.slice(index);
  const matched = rest.match(
    new RegExp(
      `^[\\s　]*[をがはのにへ]?[\\s　]*(\\d+(?:\\.\\d+)?)[\\s　]*(${UNIT_PATTERN})?`
    )
  );
  if (!matched) return null;
  const unit = matched[2] ? canonUnit(matched[2]) : null;
  const after = rest.slice(matched[0].length);
  if (!unit) {
    if (!allowBare) return null;
    if (after && !segmentEdge(after[0])) return null;
  }
  const quantity = Number(matched[1]);
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  return { quantity, unit, end: index + matched[0].length };
}

function findIndices(haystack: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  const hasAscii = /[A-Za-z]/.test(needle);
  const source = hasAscii ? haystack.toLowerCase() : haystack;
  const token = hasAscii ? needle.toLowerCase() : needle;
  let from = 0;
  while (from < source.length) {
    const index = source.indexOf(token, from);
    if (index < 0) break;
    out.push(index);
    from = index + 1;
  }
  return out;
}

/**
 * 長いトリガーから取り、取った範囲は再度置換しない。
 * 数量が無ければ 1 と、その略語の標準単位にする。
 */
export function convertSurveyAbbreviationsV1(
  raw: string,
  rulesInput?: SurveyAbbreviationRuleV1[]
): SurveyAbbreviationConvertResultV1 {
  const source = normalizeSurveyMemoV1(raw).slice(0, MAX_TEXT);
  const sourceRules = rulesInput ?? clonePresets();
  const rules = sourceRules
    .map(normalizeStoredRule)
    .filter((rule): rule is SurveyAbbreviationRuleV1 => rule != null);
  const occupied: RangeV1[] = [];
  const hits: HitV1[] = [];

  const formals = [...rules].sort(
    (a, b) => b.formalName.length - a.formalName.length
  );
  for (const rule of formals) {
    if (!rule.formalName) continue;
    for (const index of findIndices(source, rule.formalName)) {
      const nameEnd = index + rule.formalName.length;
      if (overlaps(occupied, index, nameEnd)) continue;
      const qty = readQuantity(source, nameEnd, true);
      const end = qty ? qty.end : nameEnd;
      if (overlaps(occupied, index, end)) continue;
      occupied.push({ start: index, end });
      const ownSegment =
        segmentEdge(index > 0 ? source[index - 1] : "") &&
        segmentEdge(source[end] || "");
      if (!qty && !ownSegment) continue;
      hits.push({
        start: index,
        end,
        rule,
        quantity: qty?.quantity ?? 1,
        unit: qty?.unit || rule.defaultUnit || "式",
        replace: false,
      });
    }
  }

  const triggers = rules
    .flatMap((rule) =>
      rule.triggers.map((trigger) => ({ rule, trigger }))
    )
    .sort((a, b) => b.trigger.length - a.trigger.length);

  for (const entry of triggers) {
    for (const index of findIndices(source, entry.trigger)) {
      const trigEnd = index + entry.trigger.length;
      if (!leftBoundary(source, index)) continue;
      if (overlaps(occupied, index, trigEnd)) continue;
      const latinOrNumber = /[A-Za-z0-9]/.test(entry.trigger);
      const qty = readQuantity(source, trigEnd, !latinOrNumber);
      if (!qty && wordContinues(source, trigEnd)) continue;
      const end = qty ? qty.end : trigEnd;
      if (overlaps(occupied, index, end)) continue;
      occupied.push({ start: index, end });
      hits.push({
        start: index,
        end,
        rule: entry.rule,
        quantity: qty?.quantity ?? 1,
        unit: qty?.unit || entry.rule.defaultUnit || "式",
        replace: true,
      });
    }
  }

  hits.sort((a, b) => a.start - b.start);
  let text = "";
  let cursor = 0;
  const lines: SurveyAbbreviationLineV1[] = [];
  let replacedCount = 0;
  for (const hit of hits) {
    if (hit.start < cursor) continue;
    text += source.slice(cursor, hit.start);
    const rendered = formatItem(hit.rule.formalName, hit.quantity, hit.unit);
    text += hit.replace ? rendered : source.slice(hit.start, hit.end);
    if (hit.replace) replacedCount += 1;
    lines.push({
      name: hit.rule.formalName,
      quantity: hit.quantity,
      unit: hit.unit,
      masterKeyword: hit.rule.masterKeyword,
      costQuery: costQueryOf(hit.rule.formalName, hit.rule.masterKeyword),
    });
    cursor = hit.end;
  }
  text += source.slice(cursor);
  return { text, lines, replacedCount };
}

/**
 * 変換結果を見積明細へ写す。
 * 品名は正式名称だけ残し、略語そのものは入れない。
 * 原価と仕入先は空欄の行にだけ載せる。
 */
export function abbreviationLinesToEstimateItemsV1(
  lines: SurveyAbbreviationLineV1[],
  matches: SurveyAbbreviationCostHitV1[] = []
): SurveyAbbreviationEstimateItemV1[] {
  return (lines || [])
    .map((line, index) => {
      const name = String(line?.name || "").trim();
      if (!name) return null;
      const hit = matches.find(
        (row) => row.index === index && row.applied === true && row.costPrice != null
      );
      const quantity = Number(line.quantity) > 0 ? Number(line.quantity) : 1;
      const item: SurveyAbbreviationEstimateItemV1 = {
        name,
        quantity,
        unit: line.unit || "式",
        unitPrice: 0,
        amount: 0,
        category: "other",
        memo: "",
        needsManualCost: !hit,
      };
      if (hit) {
        item.costPrice = Number(hit.costPrice);
        item.recommendedVendor = String(hit.recommendedVendor || "");
        item.costMatchKind = hit.matchKind;
        item.matchedMasterName = hit.matchedMasterName || "";
        item.priceSource =
          hit.matchKind === "similar" ? "similar_master" : "cost_sheet_exact";
        item.needsManualCost = false;
      }
      return item;
    })
    .filter((item): item is SurveyAbbreviationEstimateItemV1 => item != null);
}
