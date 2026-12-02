/**
 * 現調略語の一括変換と、見積明細への引き渡し。
 * 既存の辞書ファイルは壊さず、帳票に原価を出さない。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeLineItems } from "../src/business/estimate-math.js";
import { renderEstimateHtml } from "../src/business/pdf/estimate-template.js";
import { matchExistingLinesV1 } from "../src/estimate/line-quote-cost-v1.js";
import {
  abbreviationLinesToEstimateItemsV1,
  canUseSurveyAbbreviationV1,
  convertSurveyAbbreviationsV1,
  createSurveyAbbreviationRuleV1,
  deleteSurveyAbbreviationRuleV1,
  loadSurveyAbbreviationRulesV1,
  updateSurveyAbbreviationRuleV1,
} from "../src/survey/survey-abbreviation-v1.js";

const SAMPLE = "カメラ3台 / レコーダー / 配管15m / 配線25m";
const EXPECTED = [
  "夜間カラーカメラ (HV-800G2A5) 3台",
  "レコーダー8ch (NVR301-16S3-P8) 1台",
  "PF2重管 15m",
  "LANケーブル 25m",
].join(" / ");

const CATALOG = [
  {
    name: "夜間カラーカメラ (HV-800G2A5)",
    costPrice: 17300,
    recommendedVendor: "テスト卸カメラ",
    unit: "台",
  },
  {
    name: "レコーダー8ch (NVR301-16S3-P8)",
    costPrice: 28000,
    recommendedVendor: "テスト卸録画",
    unit: "台",
  },
  {
    name: "PF2重管",
    costPrice: 180,
    recommendedVendor: "テスト卸配管",
    unit: "m",
  },
  {
    name: "LANケーブル",
    costPrice: 90,
    recommendedVendor: "テスト卸配線",
    unit: "m",
  },
];

describe("現調略語の一括変換", () => {
  it("スラッシュ区切りを正式名称と数量にする", () => {
    const converted = convertSurveyAbbreviationsV1(SAMPLE);
    assert.equal(converted.text, EXPECTED);
    assert.equal(converted.replacedCount, 4);
    assert.deepEqual(
      converted.lines.map((line) => [line.name, line.quantity, line.unit]),
      [
        ["夜間カラーカメラ (HV-800G2A5)", 3, "台"],
        ["レコーダー8ch (NVR301-16S3-P8)", 1, "台"],
        ["PF2重管", 15, "m"],
        ["LANケーブル", 25, "m"],
      ]
    );
  });

  it("全角数字と全角単位、メートル表記を半角へ揃える", () => {
    const converted = convertSurveyAbbreviationsV1(
      "カメラ３台、配管１５ｍ、配線１５メートル"
    );
    assert.equal(
      converted.text,
      "夜間カラーカメラ (HV-800G2A5) 3台、PF2重管 15m、LANケーブル 15m"
    );
    assert.equal(converted.lines[1].quantity, 15);
    assert.equal(converted.lines[1].unit, "m");
    assert.equal(converted.lines[2].quantity, 15);
  });

  it("長いトリガーを優先し、変換済みを二重に置換しない", () => {
    const once = convertSurveyAbbreviationsV1("防犯カメラ2台");
    assert.equal(once.lines.length, 1);
    assert.equal(once.lines[0].quantity, 2);
    assert.equal(once.text, "夜間カラーカメラ (HV-800G2A5) 2台");
    const twice = convertSurveyAbbreviationsV1(once.text);
    assert.equal(twice.text, once.text);
    assert.equal(twice.replacedCount, 0);
    assert.equal(twice.lines.length, 1);
  });

  it("音声の助詞と読点を残して数量だけ読む", () => {
    const converted = convertSurveyAbbreviationsV1(
      "カメラを3台とレコーダーと配管を15メートル"
    );
    assert.equal(
      converted.text,
      "夜間カラーカメラ (HV-800G2A5) 3台とレコーダー8ch (NVR301-16S3-P8) 1台とPF2重管 15m"
    );
    assert.equal(converted.lines.length, 3);
  });
});

describe("見積明細への引き渡し", () => {
  it("品名・数量・単位を残し、原価照合結果は帳票に出さない", () => {
    const converted = convertSurveyAbbreviationsV1(SAMPLE);
    const matches = matchExistingLinesV1(
      converted.lines.map((line) => ({
        name: line.costQuery,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: 0,
        costPrice: null,
      })),
      CATALOG
    );
    const items = abbreviationLinesToEstimateItemsV1(converted.lines, matches);
    const normalized = normalizeLineItems(items);
    assert.equal(normalized[0].name, "夜間カラーカメラ (HV-800G2A5)");
    assert.equal(normalized[0].quantity, 3);
    assert.equal(normalized[0].unit, "台");
    assert.equal(normalized[0].memo, "");
    assert.equal(normalized[2].name, "PF2重管");
    assert.equal(normalized[2].quantity, 15);
    assert.equal(normalized[2].unit, "m");
    assert.equal(normalized[0].costPrice, 17300);
    assert.equal(normalized[0].recommendedVendor, "テスト卸カメラ");
    assert.equal(items[0].name.includes("カメラ3台"), false);

    const html = renderEstimateHtml(
      {
        id: "p1",
        projectNo: "PRJ-ABBR",
        customerId: "c1",
        customerName: "略語テスト顧客",
        title: "現調部材",
        address: "東京都",
        phone: "",
        status: "estimate_created",
        surveySchedule: null,
        surveyMemo: "",
        surveyPhotos: [],
        estimateId: "e1",
        constructionSchedule: null,
        requiredMaterials: "",
        constructionMemo: "",
        constructionPhotos: [],
        completionReportId: null,
        invoiceId: null,
        paymentDueDate: null,
        paidDate: null,
        qnapBasePath: "",
        surveyProjectId: null,
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      } as never,
      {
        id: "e1",
        projectId: "p1",
        estimateNo: "261202-001",
        title: "現調部材",
        customerName: "略語テスト顧客",
        items: normalized,
        lineSubtotal: 0,
        shuseiDiscount: 0,
        shuseiDiscountMemo: "",
        subtotal: 0,
        tax: 0,
        total: 0,
        header: {
          addressee: "略語テスト顧客",
          subject: "現調部材",
          issueDate: "2026/12/02",
          estimateNo: "261202-001",
          staffName: "担当",
          workLocation: "東京都",
        },
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      } as never
    );
    assert.match(html, /夜間カラーカメラ/);
    assert.match(html, /PF2重管/);
    assert.equal(html.includes("略語辞書"), false);
    assert.equal(html.includes("略語を正式名称"), false);
    assert.equal(html.includes("テスト卸カメラ"), false);
    assert.equal(html.includes("17300"), false);
    assert.equal(html.includes("仕入原価"), false);
    assert.equal(html.includes("推奨仕入先"), false);
  });
});

describe("略語辞書の保存", () => {
  it("初回だけ定番を入れ、既存の追記と削除は残す", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-abbr-"));
    const filePath = path.join(dir, "dictionary-v1.json");
    try {
      const seeded = loadSurveyAbbreviationRulesV1(dir);
      assert.equal(seeded.length, 8);
      assert.equal(fs.existsSync(filePath), true);
      const updated = updateSurveyAbbreviationRuleV1(
        "preset-camera",
        {
          triggers: ["カメラ", "防犯カメラ", "カム"],
          formalName: "夜間カラーカメラ (HV-800G2A5)",
          defaultUnit: "台",
          masterKeyword: "HV-800G2A5",
        },
        dir
      );
      assert.ok(updated.triggers.includes("カム"));
      const created = createSurveyAbbreviationRuleV1(
        {
          triggers: "センサー,人感",
          formalName: "人感センサー",
          defaultUnit: "個",
        },
        dir
      );
      deleteSurveyAbbreviationRuleV1("preset-rp", dir);
      const again = loadSurveyAbbreviationRulesV1(dir);
      assert.equal(again.some((rule) => rule.id === "preset-rp"), false);
      assert.equal(again.some((rule) => rule.id === created.id), true);
      assert.equal(
        again.find((rule) => rule.id === "preset-camera")?.triggers.includes("カム"),
        true
      );
      const before = fs.readFileSync(filePath, "utf8");
      fs.writeFileSync(filePath, "{");
      const fallback = loadSurveyAbbreviationRulesV1(dir);
      assert.equal(fallback.length, 8);
      assert.equal(fs.readFileSync(filePath, "utf8"), "{");
      assert.throws(
        () =>
          updateSurveyAbbreviationRuleV1(
            "preset-camera",
            {
              triggers: ["カメラ"],
              formalName: "壊さない",
              defaultUnit: "台",
            },
            dir
          ),
        /保存しません/
      );
      assert.equal(fs.readFileSync(filePath, "utf8"), "{");
      assert.equal(before.includes("カム"), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("施主と閲覧者は使えず、現調担当は使える", () => {
    assert.equal(canUseSurveyAbbreviationV1("viewer"), false);
    assert.equal(canUseSurveyAbbreviationV1("customer"), false);
    assert.equal(canUseSurveyAbbreviationV1("owner"), false);
    assert.equal(canUseSurveyAbbreviationV1("surveyor"), true);
    assert.equal(canUseSurveyAbbreviationV1("super_admin"), true);
  });
});

describe("社内画面だけに出す", () => {
  it("現調と見積にボタンがあり、お客様画面には無い", () => {
    const publicDir = path.join(process.cwd(), "public");
    const survey = fs.readFileSync(path.join(publicDir, "survey-v1.html"), "utf8");
    const estimate = fs.readFileSync(path.join(publicDir, "estimate-v1.html"), "utf8");
    assert.match(survey, /略語を正式名称に一括変換/);
    assert.match(survey, /変換前に戻す/);
    assert.match(survey, /略語辞書を登録・編集/);
    assert.match(survey, /変換した部材で見積書を作成/);
    assert.match(estimate, /現調メモ・略語テキストから一括追加/);
    assert.match(estimate, /body\.customer-zone \.staff-cost-tools/);
    for (const fileName of [
      "customer-v1.html",
      "customer-project-v1.html",
      "customer-document-v1.html",
    ]) {
      const html = fs.readFileSync(path.join(publicDir, fileName), "utf8");
      assert.equal(html.includes("略語辞書"), false, fileName);
      assert.equal(html.includes("btn-abbr-convert"), false, fileName);
      assert.equal(html.includes("btn-abbr-paste-lines"), false, fileName);
    }
  });
});
