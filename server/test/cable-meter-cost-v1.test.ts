/**
 * 施工費の初期名と、ケーブルの1m単価。
 * 帳票には社内のケーブル原価を出さない。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { normalizeLineItems } from "../src/business/estimate-math.js";
import {
  calcJobMarginV1,
  customerPdfCostLeaksV1,
} from "../src/business/internal-margin-v1.js";
import { renderEstimateHtml } from "../src/business/pdf/estimate-template.js";
import { renderInvoiceHtml } from "../src/business/pdf/invoice-template.js";
import { buildTomsEstimateLineShareTextV1 } from "../src/estimate/toms-estimate-history-store-v1.js";
import {
  fallbackCostSheetItemsV1,
  parseCostSheetCsvV1,
} from "../src/master/cost-sheet-master-v1.js";
import {
  normalizeCableCostItemV1,
  packMetersFromNameV1,
} from "../src/master/cable-meter-price-v1.js";
import { staffQuickCostLine } from "../public/js/estimate-line-quote-v1.js";
import {
  applyCableUsesToLineV1,
  cableChoiceLabelV1,
  normalizeCableMasterItemV1,
  setStaffCostCatalogForTestsV1,
  staffLineCostHtml,
  summarizeJobMarginV1,
} from "../public/js/estimate-cost-margin-v1.js";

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
  createdAt: "2026-12-04T00:00:00.000Z",
  updatedAt: "2026-12-04T00:00:00.000Z",
} as const;

describe("施工費の名称", () => {
  it("追加ボタンと初期項目名は施工費", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "public/estimate-v1.html"), "utf8");
    const line = staffQuickCostLine("labor");
    assert.match(html, /＋ 施工費を追加/);
    assert.equal(html.includes("工事人工・施工手間を追加"), false);
    assert.match(html, /社内人工原価（自社・職人手間コスト）/);
    assert.match(html, /お客様への請求『施工費』とは別に、自社・外注の施工人件費原価を入力してください/);
    assert.equal(line.name, "施工費");
    assert.equal(line.staffCostOnly, true);
    assert.equal(line.laborWork, true);
    assert.equal(line.unit, "式");
    assert.equal(line.costPrice, null);
  });
});

describe("ケーブルの1m単価", () => {
  it("箱表記は指定m数で切り上げて1m単価にする", () => {
    const csv = [
      "番号,カテゴリ,品名・規格,単位,採用最安原価",
      "1,電線・ケーブル,屋外用 Cat6 LANケーブル (100m),巻,9800",
      "2,電線・ケーブル,支持線付 Cat.5e (200m巻),巻,23200",
      "3,通信・TV・アンテナ,同軸 S-5C-FB-AL (300m箱),箱,14700",
      "4,電線・ケーブル,CVT 14×3C (250m箱),巻,344750",
      "5,電線・ケーブル,絶縁ビニルシースケーブル VVF 2.0×2C (100m),巻,21800",
      "6,電線・ケーブル,CVT 14×3C,m,1379",
      "7,電線・ケーブル,屋外用 Cat6 LANケーブル（100m）,巻,9800",
      "8,電線・ケーブル,LANケーブル (100m),巻,1000",
      "9,盤・ブレーカー,漏電ブレーカ (100m),個,5000",
    ].join("\n");
    const items = parseCostSheetCsvV1(csv);
    assert.equal(items[0].costPrice, 98);
    assert.equal(items[0].unit, "m");
    assert.equal(items[1].costPrice, 116);
    assert.equal(items[2].costPrice, 49);
    assert.equal(items[3].costPrice, 1379);
    assert.equal(items[4].costPrice, 218);
    assert.equal(items[5].costPrice, 1379);
    assert.equal(items[6].costPrice, 98);
    assert.equal(items[7].costPrice, 1000);
    assert.equal(items[8].costPrice, 5000);
    assert.equal(items[8].unit, "個");
    assert.equal(packMetersFromNameV1("支持線付 Cat.5e (200m巻)"), 200);

    const screen = normalizeCableMasterItemV1({
      name: "屋外用 Cat6 LANケーブル (100m)",
      category: "電線・ケーブル",
      unit: "巻",
      costPrice: 9800,
    });
    assert.equal(screen.costPrice, 98);
    assert.equal(cableChoiceLabelV1(screen), "屋外用 Cat6 LANケーブル (¥98/m)");
    const kept = normalizeCableCostItemV1({
      name: "CVT 14×3C",
      category: "電線・ケーブル",
      unit: "m",
      costPrice: 1379,
    });
    assert.equal(kept.costPrice, 1379);
  });

  it("控えマスターは例示した1m単価を持つ", () => {
    const seeded = fallbackCostSheetItemsV1();
    assert.equal(
      seeded.find((item) => item.name.includes("VVF 2.0×2C"))?.costPrice,
      218
    );
    assert.equal(seeded.find((item) => item.name.includes("屋外用 Cat6"))?.costPrice, 98);
    assert.equal(seeded.find((item) => item.name.includes("支持線付 Cat.5e"))?.costPrice, 116);
    assert.equal(seeded.find((item) => item.name.includes("S-5C-FB-AL"))?.costPrice, 49);
    assert.equal(seeded.find((item) => item.name.includes("CVT 14×3C"))?.costPrice, 1379);
    assert.equal(seeded.find((item) => item.name.includes("フルカラー防犯カメラ"))?.costPrice, 17300);
  });

  it("98円/m × 25m は仕入原価2450円になり、複数本は合算する", () => {
    const one = applyCableUsesToLineV1(
      {
        name: "通信用幹線ケーブル(施工費込み)",
        quantity: 2,
        unitPrice: 30000,
        amount: 60000,
        costPrice: 12000,
      },
      [
        {
          name: "屋外用 Cat6 LANケーブル",
          unitPricePerM: 98,
          meters: 25,
          vendor: "ネット通販（e431/Amazon）",
        },
      ]
    );
    assert.equal(one.costPrice, 2450);
    assert.equal(one.recommendedVendor, "ネット通販（e431/Amazon）");
    const both = applyCableUsesToLineV1(
      { name: "LANケーブル", quantity: 1, unitPrice: 8000, amount: 8000, costPrice: null },
      [
        { name: "屋外用 Cat6 LANケーブル", unitPricePerM: 98, meters: 25, vendor: "ネット通販" },
        { name: "絶縁ビニルシースケーブル VVF 2.0×2C", unitPricePerM: 218, meters: 10, vendor: "渡辺パイプ" },
      ]
    );
    assert.equal(both.costPrice, 4630);
    assert.equal(both.recommendedVendor, "ネット通販 / 渡辺パイプ");
    const kept = applyCableUsesToLineV1(
      { name: "施工費", quantity: 1, unitPrice: 20000, amount: 20000, costPrice: 8000 },
      [{ name: "屋外用 Cat6 LANケーブル", unitPricePerM: 98, meters: 25, vendor: "ネット通販" }]
    );
    assert.equal(kept.costPrice, 8000);

    setStaffCostCatalogForTestsV1([
      {
        no: "FB-025",
        category: "電線・ケーブル",
        name: "屋外用 Cat6 LANケーブル",
        unit: "m",
        costPrice: 98,
        recommendedVendor: "ネット通販（e431/Amazon）",
      },
    ]);
    const html = staffLineCostHtml(
      {
        name: "通信用幹線ケーブル(施工費込み)",
        cableUses: [
          {
            itemNo: "FB-025",
            name: "屋外用 Cat6 LANケーブル",
            unitPricePerM: 98,
            meters: 25,
            vendor: "ネット通販（e431/Amazon）",
          },
        ],
      },
      0
    );
    assert.match(html, /使用ケーブル原価計算（1m単価・社内用）/);
    assert.match(html, /屋外用 Cat6 LANケーブル \(¥98\/m\)/);
    assert.match(html, /2,450円/);
    assert.match(html, /＋ ケーブルを追加/);
    const hidden = staffLineCostHtml({ name: "施工費", unitPrice: 20000 }, 1);
    assert.match(hidden, /data-cable-box hidden/);
  });
});

describe("作業費が0円でも部材原価が埋まれば粗利は確定", () => {
  it("施工費と取付費と配線は未確定にしない", () => {
    const items = [
      {
        name: "カラーカメラ",
        quantity: 1,
        unitPrice: 30000,
        amount: 30000,
        costPrice: 18000,
      },
      { name: "施工費", quantity: 1, unitPrice: 20000, amount: 20000, costPrice: 0 },
      { name: "カメラ取付費", quantity: 1, unitPrice: 5000, amount: 5000, costPrice: 0 },
      { name: "配線", quantity: 1, unitPrice: 8000, amount: 8000, costPrice: 0 },
    ];
    const margin = calcJobMarginV1({ items, laborCost: 10000, expenseCost: 0 });
    assert.equal(margin.provisional, false);
    assert.equal(margin.materialCost, 18000);
    assert.equal(margin.grossProfit, 35000);
    assert.equal(margin.grossProfitRate, 55.6);
    assert.equal(margin.headline.includes("仮利益率"), false);
    assert.equal(margin.headline.includes("未確定"), false);

    const screen = summarizeJobMarginV1({
      lines: items,
      discount: 0,
      jobLabor: 10000,
      jobExpense: 0,
    });
    assert.equal(screen.provisional, false);
    assert.equal(screen.grossProfit, 35000);
    assert.equal(screen.grossProfitRate, 55.6);
    assert.equal(screen.rows[1].lineRate, 100);

    const open = calcJobMarginV1({
      items: [{ name: "カラーカメラ", quantity: 1, unitPrice: 30000, amount: 30000, costPrice: 0 }],
    });
    assert.equal(open.provisional, true);

    const cable = calcJobMarginV1({
      items: [
        {
          name: "通信用幹線ケーブル(施工費込み)",
          quantity: 2,
          unitPrice: 30000,
          amount: 60000,
          costPrice: 2450,
          cableUses: [
            { name: "屋外用 Cat6 LANケーブル", unitPricePerM: 98, meters: 25, vendor: "ネット通販" },
          ],
        },
      ],
    });
    assert.equal(cable.materialCost, 2450);
    assert.equal(cable.provisional, false);
  });
});

describe("帳票にケーブル原価を出さない", () => {
  it("見積と請求と領収書と共有文から社内のm単価を落とす", () => {
    const items = normalizeLineItems([
      {
        name: "通信用幹線ケーブル(施工費込み)",
        quantity: 1,
        unit: "式",
        unitPrice: 30000,
        amount: 30000,
        costPrice: 2450,
        recommendedVendor: "ネット通販（e431/Amazon）",
        cableUses: [
          {
            name: "屋外用 Cat6 LANケーブル",
            unitPricePerM: 98,
            meters: 25,
            vendor: "ネット通販（e431/Amazon）",
          },
        ],
      },
      {
        name: "施工費",
        quantity: 1,
        unit: "式",
        unitPrice: 20000,
        amount: 20000,
        costPrice: 0,
        staffCostOnly: false,
      },
      {
        name: "施工費",
        quantity: 1,
        unit: "式",
        unitPrice: 50000,
        amount: 50000,
        costPrice: 28000,
        staffCostOnly: true,
      },
    ]);
    assert.equal(items[0].costPrice, 2450);
    assert.equal(items[0].cableUses?.[0].meters, 25);
    assert.equal(items[2].unitPrice, 0);
    assert.equal(items[2].staffCostOnly, true);
    const plain = normalizeLineItems([
      { name: "既存カメラ", quantity: 1, unitPrice: 10000, costPrice: 5000 },
    ]);
    assert.equal(plain[0].costPrice, 5000);
    assert.equal("cableUses" in plain[0], false);

    const estimate = {
      id: "e1",
      projectId: "p1",
      estimateNo: "261204-001",
      title: "防犯カメラ工事",
      customerName: project.customerName,
      items,
      lineSubtotal: 50000,
      shuseiDiscount: 0,
      shuseiDiscountMemo: "",
      subtotal: 50000,
      tax: 5000,
      total: 55000,
      internalCost: 2450,
      grossProfit: 1,
      grossProfitRate: 1,
      laborCost: 8000,
      expenseCost: 0,
      header: {
        addressee: project.customerName,
        subject: "防犯カメラ工事",
        issueDate: "2026/12/04",
        estimateNo: "261204-001",
        staffName: "山中",
        workLocation: project.address,
      },
      pdfPath: null,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
    const invoiceHtml = renderInvoiceHtml(
      project as never,
      {
        id: "i1",
        projectId: "p1",
        invoiceNo: "INV-1",
        customerName: project.customerName,
        title: estimate.title,
        items,
        subtotal: 50000,
        tax: 5000,
        total: 55000,
        paymentDueDate: "2026-12-31",
        bankInfo: "テスト銀行 普通 1234567",
        pdfPath: null,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      } as never,
      estimate as never
    );
    const estimateHtml = renderEstimateHtml(project as never, estimate as never);
    const receiptHtml = renderEstimateHtml(project as never, estimate as never, { mode: "receipt" });
    for (const html of [estimateHtml, invoiceHtml, receiptHtml]) {
      assert.deepEqual(customerPdfCostLeaksV1(html), []);
      assert.match(html, /通信用幹線ケーブル/);
      assert.match(html, /施工費/);
      assert.match(html, /30,000|30000/);
      assert.equal(html.includes("2450"), false);
      assert.equal(html.includes("2,450"), false);
      assert.equal(html.includes("98/m"), false);
      assert.equal(html.includes("使用ケーブル"), false);
      assert.equal(html.includes("1m単価"), false);
      assert.equal(html.includes("社内人工原価"), false);
      assert.equal(html.includes("使用m数"), false);
      assert.equal(html.includes("仕入原価"), false);
      assert.equal(html.includes("ネット通販"), false);
      assert.equal(html.includes("50000"), false);
    }
    const share = buildTomsEstimateLineShareTextV1({
      customerName: "テスト顧客",
      subject: "防犯",
      items: [
        { name: "施工費", quantity: 1, unit: "式", unitPrice: 20000, amount: 20000 },
        { name: "施工費", quantity: 1, unit: "式", unitPrice: 0, amount: 0 },
        { name: "工事人工・施工手間", quantity: 1, unit: "人工", unitPrice: 0, amount: 0 },
      ],
    });
    assert.equal(share.includes("20,000") || share.includes("20000"), true);
    assert.equal(share.split("施工費").length - 1, 1);
    assert.equal(share.includes("工事人工"), false);
  });
});
