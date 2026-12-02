import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { calcTotals, normalizeLineItems } from "../src/business/estimate-math.js";
import {
  calcJobMarginV1,
  customerPdfCostLeaksV1,
  isUnsetJobCostLineV1,
  suggestQuoteFromCostV1,
} from "../src/business/internal-margin-v1.js";
import { summarizeJobMarginV1 } from "../public/js/estimate-cost-margin-v1.js";
import { itemsToTomsLines } from "../src/business/toms-document-format.js";
import { renderEstimateHtml } from "../src/business/pdf/estimate-template.js";
import { renderInvoiceHtml } from "../src/business/pdf/invoice-template.js";
import { buildTomsEstimateLineShareTextV1 } from "../src/estimate/toms-estimate-history-store-v1.js";
import {
  canReadCostSheetMasterV1,
  costSheetCsvUrlsV1,
  fallbackCostSheetItemsV1,
  loadCostSheetItemsV1,
  parseCostSheetCsvV1,
  resetCostSheetCacheForTestsV1,
} from "../src/master/cost-sheet-master-v1.js";

const SECRET_VENDOR = "E431秘密仕入";
const SECRET_COST = 654321;
const SECRET_LABOR = 246801;

const project = {
  id: "p1",
  projectNo: "PRJ-2026-0099",
  customerId: "c1",
  customerName: "テスト顧客",
  title: "防犯カメラ工事",
  address: "茨城県守谷市",
  phone: "",
  status: "estimate_created",
  surveySchedule: null,
  surveyMemo: `社内原価は${SECRET_COST}円\n保証は機器1年`,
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
  createdAt: "2026-06-13T00:00:00.000Z",
  updatedAt: "2026-06-13T00:00:00.000Z",
} as const;

function leakLine() {
  return normalizeLineItems([
    {
      name: "屋外防犯カメラ",
      memo: `推奨仕入先: ${SECRET_VENDOR}`,
      unit: "台",
      quantity: 1,
      unitPrice: 88000,
      amount: 88000,
      costPrice: SECRET_COST,
      recommendedVendor: SECRET_VENDOR,
      subcontractUnitPrice: 111,
      laborUnitPrice: 222,
    },
  ])[0];
}

function estimateWithLeak() {
  const item = leakLine();
  return {
    id: "e1",
    projectId: "p1",
    estimateNo: "260613-001",
    title: "防犯カメラ工事",
    customerName: project.customerName,
    items: [item],
    lineSubtotal: 88000,
    shuseiDiscount: 0,
    shuseiDiscountMemo: "",
    subtotal: 88000,
    tax: 8800,
    total: 96800,
    internalCost: SECRET_COST,
    grossProfit: 1,
    grossProfitRate: 1,
    laborCost: SECRET_LABOR,
    expenseCost: 13579,
    header: {
      addressee: project.customerName,
      subject: "防犯カメラ工事",
      issueDate: "2026/06/14",
      estimateNo: "260613-001",
      staffName: "山中 智紀",
      workLocation: project.address,
    },
    pdfPath: null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

describe("社内粗利", () => {
  it("資材・行の人工・まとめ人工・諸経費から手残りを出す", () => {
    const margin = calcJobMarginV1({
      items: [
        {
          name: "部材",
          quantity: 2,
          unitPrice: 1000,
          amount: 2000,
          costPrice: 650,
          subcontractUnitPrice: 0,
          laborUnitPrice: 0,
        },
      ],
      laborCost: 200,
      expenseCost: 100,
    });
    assert.equal(margin.materialCost, 1300);
    assert.equal(margin.laborCost, 200);
    assert.equal(margin.expenseCost, 100);
    assert.equal(margin.totalJobCost, 1600);
    assert.equal(margin.quoteExTax, 2000);
    assert.equal(margin.quoteInTax, 2200);
    assert.equal(margin.grossProfit, 400);
    assert.equal(margin.grossProfitRate, 20);
    assert.equal(margin.band, "thin");
  });

  it("行の人工は資材原価に含める", () => {
    const margin = calcJobMarginV1({
      items: [
        {
          quantity: 2,
          unitPrice: 1000,
          amount: 2000,
          costPrice: 650,
          laborUnitPrice: 50,
        },
      ],
    });
    assert.equal(margin.materialCost, 1400);
    assert.equal(margin.lines[0].lineProfit, 600);
  });

  it("粗利率の帯は35%と25%で分かれる", () => {
    const bandForCost = (cost: number) =>
      calcJobMarginV1({
        items: [{ quantity: 1, unitPrice: 100000, amount: 100000, costPrice: cost }],
      }).band;
    assert.equal(bandForCost(65000), "high");
    assert.equal(bandForCost(65100), "standard");
    assert.equal(bandForCost(75000), "standard");
    assert.equal(bandForCost(75100), "thin");
  });

  it("既存の原価だけの合計は変えない", () => {
    const items = normalizeLineItems([
      { name: "A", quantity: 2, unitPrice: 10000, costPrice: 5000 },
      { name: "B", quantity: 1, unitPrice: 5000, costPrice: 3000 },
    ]);
    const totals = calcTotals(items);
    assert.equal(totals.internalCost, 13000);
    assert.equal(totals.grossProfit, 12000);
    assert.equal(items[0].costPrice, 5000);
  });

  it("粗利35%の見積単価は原価÷0.65", () => {
    assert.equal(suggestQuoteFromCostV1(650), 1000);
  });

  it("原価が空欄か0円の売価行は100%の確定利益にしない", () => {
    const blank = calcJobMarginV1({
      items: [
        {
          name: "カラーカメラ",
          quantity: 1,
          unitPrice: 30000,
          amount: 30000,
          costPrice: 0,
          subcontractUnitPrice: 0,
          laborUnitPrice: 0,
        },
      ],
    });
    assert.equal(isUnsetJobCostLineV1(blank.lines[0] ? {
      name: "カラーカメラ",
      unitPrice: 30000,
      amount: 30000,
      costPrice: null,
    } : {}), true);
    assert.equal(blank.lines[0].unsetCost, true);
    assert.equal(blank.provisional, true);
    assert.equal(blank.headline, "原価未入力あり（仮利益率 100%）");
    assert.equal(blank.headline.includes("適正"), false);

    const screen = summarizeJobMarginV1({
      lines: [
        {
          name: "カラーカメラ",
          quantity: 1,
          unitPrice: 30000,
          amount: 30000,
          costPrice: 0,
          subcontractUnitPrice: "",
          laborUnitPrice: null,
        },
      ],
      discount: 0,
      jobLabor: 0,
      jobExpense: 0,
    });
    assert.equal(screen.rows[0].unsetCost, true);
    assert.equal(screen.rows[0].lineRate, null);
    assert.equal(screen.rows[0].band.id, "unset");
    assert.match(screen.rows[0].warningText, /原価未設定/);
    assert.equal(screen.headline, "原価未入力あり（仮利益率 100%）");
    assert.equal(screen.headline.includes("適正・高収益"), false);

    const ready = summarizeJobMarginV1({
      lines: [
        {
          name: "部材",
          quantity: 1,
          unitPrice: 100000,
          amount: 100000,
          costPrice: 60000,
          subcontractUnitPrice: 0,
          laborUnitPrice: 0,
        },
      ],
      discount: 0,
      jobLabor: 0,
      jobExpense: 0,
    });
    assert.equal(ready.provisional, false);
    assert.equal(ready.headline, "適正・高収益");
    assert.equal(ready.rows[0].band.id, "high");
  });

  it("外注費だけ入っている行は原価未設定にしない", () => {
    const margin = calcJobMarginV1({
      items: [
        {
          name: "外注工事",
          quantity: 1,
          unitPrice: 10000,
          amount: 10000,
          costPrice: 0,
          subcontractUnitPrice: 4000,
          laborUnitPrice: 0,
        },
      ],
    });
    assert.equal(margin.lines[0].unsetCost, false);
    assert.equal(margin.provisional, false);
    assert.equal(margin.materialCost, 4000);
  });
});

describe("帳票から原価を除外", () => {
  it("見積と請求のHTMLに原価・仕入先・粗利を出さない", () => {
    const estimate = estimateWithLeak();
    const estimateHtml = renderEstimateHtml(project as any, estimate as any);
    const invoice = {
      id: "i1",
      projectId: "p1",
      invoiceNo: "INV-1",
      customerName: project.customerName,
      title: "防犯カメラ工事",
      items: estimate.items,
      subtotal: 88000,
      tax: 8800,
      total: 96800,
      paymentDueDate: "2026-07-31",
      bankInfo: "テスト銀行 普通 1234567",
      pdfPath: null,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
    const invoiceHtml = renderInvoiceHtml(
      project as any,
      invoice as any,
      estimate as any
    );
    for (const html of [estimateHtml, invoiceHtml]) {
      assert.equal(customerPdfCostLeaksV1(html).join(","), "");
      assert.equal(html.includes(SECRET_VENDOR), false);
      assert.equal(html.includes("類似品マスター"), false);
      assert.equal(html.includes("仮利益率"), false);
      assert.equal(html.includes("原価未入力"), false);
      assert.equal(html.includes(String(SECRET_COST)), false);
      assert.equal(html.includes(String(SECRET_LABOR)), false);
      assert.match(html, /屋外防犯カメラ/);
      assert.match(html, /88,000|88000/);
      assert.match(html, /保証は機器1年/);
    }
  });

  it("明細の社内メモ行は帳票の摘要から落ちる", () => {
    const lines = itemsToTomsLines([leakLine()]);
    assert.equal(lines[0].description.includes(SECRET_VENDOR), false);
    assert.match(lines[0].description, /屋外防犯カメラ/);
    assert.equal("recommendedVendor" in lines[0], false);
  });

  it("LINE共有文に仕入先を混ぜない", () => {
    const text = buildTomsEstimateLineShareTextV1({
      customerName: "テスト顧客",
      subject: "防犯",
      items: [
        {
          name: `屋外防犯カメラ\n推奨仕入先: ${SECRET_VENDOR}`,
          unit: "台",
          quantity: 1,
          unitPrice: 88000,
          amount: 88000,
        },
      ],
      subtotal: 88000,
      tax: 8800,
      total: 96800,
    });
    assert.match(text, /屋外防犯カメラ/);
    assert.equal(text.includes(SECRET_VENDOR), false);
    assert.equal(text.includes("粗利率"), false);
  });
});

describe("原価マスターCSV", () => {
  it("日本語ヘッダと引用符を行へ分解する", () => {
    const csv = [
      "番号,カテゴリ,品名・規格,メーカー・型番,単位,渡辺パイプ卸単価,ネット最安単価,推奨仕入先,採用最安原価,見積単価目安,備考",
      `1,防犯カメラ,"屋外カメラ, PoE",Hikvision,台,"12,000",9800,${SECRET_VENDOR},9800,15077,テスト`,
    ].join("\n");
    const items = parseCostSheetCsvV1(csv);
    assert.equal(items.length, 1);
    assert.equal(items[0].name, "屋外カメラ, PoE");
    assert.equal(items[0].category, "防犯カメラ");
    assert.equal(items[0].watanabePrice, 12000);
    assert.equal(items[0].costPrice, 9800);
    assert.equal(items[0].suggestedQuotePrice, 15077);
    assert.equal(items[0].recommendedVendor, SECRET_VENDOR);
  });

  it("取得失敗でも控えの部材を返し、成功分は消さない", async () => {
    resetCostSheetCacheForTestsV1();
    const csv =
      "name,category,unit,costPrice,suggestedQuotePrice,recommendedVendor\n" +
      "テスト部材,防犯カメラ,台,650,1000,渡辺パイプ\n";
    const ok = await loadCostSheetItemsV1({
      refresh: true,
      fetchImpl: (async () =>
        new Response(csv, { status: 200 })) as typeof fetch,
    });
    assert.equal(ok.source, "sheet");
    assert.equal(ok.items[0].name, "テスト部材");

    const failed = await loadCostSheetItemsV1({
      refresh: true,
      fetchImpl: (async () => {
        throw new Error("offline");
      }) as typeof fetch,
    });
    assert.equal(failed.source, "cache");
    assert.equal(failed.items[0].name, "テスト部材");

    resetCostSheetCacheForTestsV1();
    const fallback = await loadCostSheetItemsV1({
      refresh: true,
      fetchImpl: (async () => new Response("no", { status: 401 })) as typeof fetch,
    });
    assert.equal(fallback.source, "fallback");
    assert.ok(fallback.items.some((item) => item.category === "防犯カメラ"));
    assert.ok(fallback.items.some((item) => item.category === "TiSLY・IoT"));
    assert.ok(fallback.items.some((item) => item.category === "電線・ケーブル"));
    assert.ok(fallback.warning.length > 0);
  });

  it("日本語シート名は符号化し、HTMLのときは内蔵部材へ戻す", async () => {
    const urls = costSheetCsvUrlsV1();
    assert.equal(urls[0].includes(encodeURIComponent("原価・仕入比較マスター")), true);
    assert.equal(urls[0].includes("原価・仕入比較マスター"), false);
    assert.match(urls[1], /export\?format=csv$/);
    const seeded = fallbackCostSheetItemsV1();
    assert.equal(
      seeded.find((item) => item.name.includes("フルカラー防犯カメラ"))?.costPrice,
      17300
    );
    assert.equal(
      seeded.find((item) => item.name.includes("NVRビデオレコーダー"))?.costPrice,
      19475
    );
    assert.equal(seeded.find((item) => item.name.includes("SkyHawk"))?.costPrice, 25800);

    resetCostSheetCacheForTestsV1();
    const html = "<!doctype html><html><body>sign in</body></html>";
    const csv =
      "name,category,unit,costPrice,suggestedQuotePrice\n" +
      "二番目の部材,防犯カメラ,台,17300,26615\n";
    const recovered = await loadCostSheetItemsV1({
      refresh: true,
      fetchImpl: (async (url: string) => {
        if (String(url).includes("export?format=csv")) {
          return new Response(csv, { status: 200, headers: { "content-type": "text/csv" } });
        }
        return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      }) as typeof fetch,
    });
    assert.equal(recovered.source, "sheet");
    assert.equal(recovered.htmlRejected, false);
    assert.equal(recovered.items[0].name, "二番目の部材");

    resetCostSheetCacheForTestsV1();
    const blocked = await loadCostSheetItemsV1({
      refresh: true,
      fetchImpl: (async () =>
        new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        })) as typeof fetch,
    });
    assert.equal(blocked.source, "fallback");
    assert.equal(blocked.htmlRejected, true);
    assert.match(blocked.warning, /HTML/);
    assert.ok(blocked.items.some((item) => item.costPrice === 17300));
    assert.ok(blocked.items.some((item) => item.category === "TiSLY・IoT"));
  });

  it("見積と領収のHTMLに類似品バッジと原価を出さない", () => {
    const estimate = estimateWithLeak();
    estimate.items[0].memo = "🤖 類似品マスターから自動仮セット（要確認）";
    estimate.items[0].costMatchKind = "similar";
    (estimate.items[0] as { matchedMasterName?: string }).matchedMasterName =
      "H.View 4K画質 フルカラー防犯カメラ";
    const receipt = renderEstimateHtml(project as any, estimate as any, { mode: "receipt" });
    assert.equal(receipt.includes("類似品マスター"), false);
    assert.equal(receipt.includes(String(SECRET_COST)), false);
    assert.equal(receipt.includes("仮利益率"), false);
    assert.match(receipt, /領収/);
    assert.match(receipt, /屋外防犯カメラ/);
  });

  it("見積画面に一括照合ボタンがあり、お客様画面のHTMLには無い", () => {
    const html = fs.readFileSync(new URL("../public/estimate-v1.html", import.meta.url), "utf8");
    assert.match(html, /btn-match-current-lines/);
    assert.match(html, /現在の明細を原価マスターと自動照合/);
    assert.match(html, /body\.customer-zone \.staff-cost-tools/);
    const customer = fs.readFileSync(new URL("../public/customer-v1.html", import.meta.url), "utf8");
    assert.equal(customer.includes("btn-match-current-lines"), false);
    assert.equal(customer.includes("原価未入力あり"), false);
  });

  it("施主と閲覧者は原価マスターを読めない", () => {
    assert.equal(canReadCostSheetMasterV1("viewer"), false);
    assert.equal(canReadCostSheetMasterV1("owner"), false);
    assert.equal(canReadCostSheetMasterV1("surveyor"), true);
    assert.equal(canReadCostSheetMasterV1("super_admin"), true);
  });
});
