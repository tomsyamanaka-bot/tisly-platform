/**
 * LINE見積の読込、税込逆算、原価照合。
 * 帳票と共有文に原価が出ないことも確認する。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { normalizeLineItems } from "../src/business/estimate-math.js";
import {
  customerPdfCostLeaksV1,
} from "../src/business/internal-margin-v1.js";
import { itemsToTomsLines } from "../src/business/toms-document-format.js";
import { renderEstimateHtml } from "../src/business/pdf/estimate-template.js";
import { renderInvoiceHtml } from "../src/business/pdf/invoice-template.js";
import { buildTomsEstimateLineShareTextV1 } from "../src/estimate/toms-estimate-history-store-v1.js";
import {
  applyInclusiveUnitPricesV1,
  matchExistingLinesV1,
  matchLineQuoteCostsV1,
  parseLineQuoteTextV1,
  previewLineQuoteTextV1,
  quoteFromExTaxV1,
  LABOR_WORK_BADGE_V1,
  SIMILAR_COST_BADGE_V1,
  UNSTATED_SELL_LABEL_V1,
} from "../src/estimate/line-quote-cost-v1.js";

const SAMPLE = [
  "田中",
  "12:34",
  "夜間カラーカメラ HV-800G2A5 4台 28,000円",
  "レコーダー8ch NVR301-16S3-P8 1台 ¥45,000",
  "レコーダー用HDD 3TB 1台 12,800",
  "既読",
].join("\n");

const CATALOG = [
  {
    no: "C-1",
    name: "夜間カラーカメラ HV-800G2A5",
    maker: "H.View",
    unit: "台",
    costPrice: 18000,
    recommendedVendor: "ネット通販（e431/Amazon）",
  },
  {
    no: "C-2",
    name: "レコーダー 8ch NVR301-16S3-P8",
    maker: "Hikvision",
    unit: "台",
    costPrice: 32000,
    recommendedVendor: "渡辺パイプ",
  },
  {
    no: "C-3",
    name: "監視用HDD 3TB SkyHawk",
    maker: "Seagate",
    unit: "台",
    costPrice: 9800,
    recommendedVendor: "ネット通販",
  },
  {
    no: "C-4",
    name: "VVF 2.0mm 3心",
    unit: "m",
    costPrice: 149,
    recommendedVendor: "ネット通販（e431/Amazon）",
  },
  {
    no: "C-5",
    name: "PF管 16",
    unit: "m",
    costPrice: 92,
    recommendedVendor: "渡辺パイプ",
  },
  {
    no: "C-6",
    name: "住宅用分電盤",
    unit: "面",
    costPrice: 12800,
    recommendedVendor: "渡辺パイプ",
  },
];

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
  surveyMemo: "保証は機器1年",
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

describe("LINE見積の文面", () => {
  it("トークの雑音を除いて品目を読む", () => {
    const parsed = parseLineQuoteTextV1(SAMPLE);
    assert.equal(parsed.items.length, 3);
    assert.equal(parsed.items[0].name, "夜間カラーカメラ HV-800G2A5");
    assert.equal(parsed.items[0].quantity, 4);
    assert.equal(parsed.items[0].unit, "台");
    assert.equal(parsed.items[0].unitPrice, 28000);
    assert.equal(parsed.items[1].unitPrice, 45000);
    assert.equal(parsed.items[2].name.includes("HDD"), true);
    assert.equal(parsed.items[2].quantity, 1);
  });

  it("税抜はそのまま消費税を足す", () => {
    const preview = previewLineQuoteTextV1({
      text: SAMPLE,
      taxMode: "exclusive",
      catalog: CATALOG,
    });
    const ex = 28000 * 4 + 45000 + 12800;
    const quote = quoteFromExTaxV1(ex);
    assert.equal(preview.quoteExTax, quote.ex);
    assert.equal(preview.tax, quote.tax);
    assert.equal(preview.quoteInTax, quote.inTax);
    assert.equal(preview.items[0].unitPrice, 28000);
  });

  it("税込は税抜へ戻し税込合計を提示額へ合わせる", () => {
    const preview = previewLineQuoteTextV1({
      text: "夜間カラーカメラ HV-800G2A5 4台 28,000円\nレコーダー8ch NVR301-16S3-P8 1台 45,000円",
      taxMode: "inclusive",
      catalog: CATALOG,
    });
    const presented = 28000 * 4 + 45000;
    assert.equal(preview.presentedTotal, presented);
    assert.equal(preview.quoteInTax, presented);
    assert.equal(preview.items[0].unitPrice, Math.round(28000 / 1.1));
    assert.ok(preview.items[1].unitPrice > 0);
    assert.equal(preview.items[1].unitPrice === 45000, false);
  });

  it("端数調整の関数は税込合計を一致させる", () => {
    const applied = applyInclusiveUnitPricesV1(
      [
        { name: "カメラ", quantity: 4, unit: "台", unitPrice: 28000 },
        { name: "レコーダー", quantity: 1, unit: "台", unitPrice: 45000 },
      ],
      null
    );
    const ex = applied.items.reduce(
      (sum, item) => sum + Math.round(item.quantity * item.unitPrice),
      0
    );
    assert.equal(quoteFromExTaxV1(ex).inTax, applied.presentedTotal);
    assert.equal(applied.adjusted, true);
  });

  it("2行ペアの実例は9行で、作業行にカメラ原価を混ぜない", () => {
    const text = [
      "防犯カメラ　4台",
      "レコーダー1台",
      "HDD 3TB",
      "",
      "室内カメラ",
      "配線　　　20,000円",
      "屋外カメラ　3台",
      "配線　　　30,000円×3台",
      "カメラ取付費",
      "20,000円×4台",
      "画角調整費",
      "5,000円×4台",
      "",
      "通信用幹線ケーブル(施工費込み)",
      "30,000円",
      "",
      "カメラ撤去費",
      "5,000円×4台",
    ].join("\n");
    const catalog = [
      {
        name: "H.View 4K画質 フルカラー防犯カメラ",
        maker: "H.View",
        costPrice: 17300,
        suggestedQuotePrice: 35000,
        recommendedVendor: "ネット通販",
      },
      {
        name: "H.View 防犯録画機 NVRビデオレコーダー",
        maker: "H.View",
        costPrice: 19475,
        suggestedQuotePrice: 85000,
        recommendedVendor: "ネット通販",
      },
      {
        name: "監視用HDD 3TB",
        maker: "Seagate",
        costPrice: 25800,
        suggestedQuotePrice: 40000,
        recommendedVendor: "ネット通販",
      },
      {
        name: "通信用幹線ケーブル",
        costPrice: 99999,
        suggestedQuotePrice: 120000,
        recommendedVendor: "渡辺パイプ",
      },
    ];
    const preview = previewLineQuoteTextV1({
      text,
      taxMode: "exclusive",
      catalog,
    });
    assert.equal(preview.items.length, 9);
    const expectRows = [
      ["防犯カメラ", 4, "台", 0, 17300],
      ["レコーダー", 1, "台", 0, 19475],
      ["HDD 3TB", 1, "台", 0, 25800],
      ["室内カメラ 配線", 1, "式", 20000, null],
      ["屋外カメラ 配線", 3, "台", 30000, null],
      ["カメラ取付費", 4, "台", 20000, null],
      ["画角調整費", 4, "台", 5000, null],
      ["通信用幹線ケーブル(施工費込み)", 1, "式", 30000, null],
      ["カメラ撤去費", 4, "台", 5000, null],
    ] as const;
    expectRows.forEach((row, index) => {
      const item = preview.items[index];
      assert.equal(item.name, row[0], `name ${index}`);
      assert.equal(item.quantity, row[1], `qty ${index}`);
      assert.equal(item.unit, row[2], `unit ${index}`);
      assert.equal(item.unitPrice, row[3], `price ${index}`);
      assert.equal(item.costPrice, row[4], `cost ${index}`);
    });
    const sell = preview.items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0
    );
    const cost = preview.items.reduce(
      (sum, item) => sum + item.quantity * (item.costPrice ?? 0),
      0
    );
    assert.equal(sell, 260000);
    assert.equal(preview.quoteExTax, 260000);
    assert.equal(cost, 114475);
    assert.equal(preview.items.some((item) => item.name === "配線"), false);
    assert.equal(preview.items.filter((item) => item.name === "室内カメラ 配線").length, 1);
    for (const item of preview.items.slice(0, 3)) {
      assert.equal(item.sellPriceUnstated, true);
      assert.equal(item.unitPrice === 35000, false);
      assert.equal(item.unitPrice === 85000, false);
      assert.equal(item.priceBasisLabel, SIMILAR_COST_BADGE_V1);
    }
    assert.equal(preview.items[0].matchedMasterName.includes("フルカラー防犯カメラ"), true);
    for (const item of preview.items.slice(3)) {
      assert.equal(item.laborWork, true);
      assert.equal(item.matchKind, "labor");
      assert.equal(item.costPrice, null);
      assert.equal(item.needsManualCost, false);
      assert.equal(item.priceBasisLabel, LABOR_WORK_BADGE_V1);
      assert.equal(item.priceBasisLabel === UNSTATED_SELL_LABEL_V1, false);
    }
    const matched = matchExistingLinesV1(
      [{ name: "カメラ撤去費", quantity: 4, unit: "台", unitPrice: 5000, costPrice: null }],
      catalog
    );
    assert.equal(matched[0].applied, false);
    assert.equal(matched[0].reason, "labor");
    assert.equal(matched[0].costPrice, undefined);
  });
});

describe("原価マスターの照合", () => {
  it("型番とキーワードで原価と仕入先を付ける", () => {
    const preview = previewLineQuoteTextV1({
      text: SAMPLE,
      taxMode: "exclusive",
      catalog: CATALOG,
    });
    const camera = preview.items[0];
    assert.equal(camera.costPrice, 18000);
    assert.equal(camera.recommendedVendor, "ネット通販");
    assert.equal(camera.matchedMasterName, "夜間カラーカメラ HV-800G2A5");
    assert.equal(camera.needsManualCost, false);
    assert.equal(camera.lineProfit, 28000 * 4 - 18000 * 4);
    const nvr = preview.items[1];
    assert.equal(nvr.costPrice, 32000);
    assert.equal(nvr.recommendedVendor, "渡辺パイプ");
    const hdd = preview.items[2];
    assert.equal(hdd.costPrice, 9800);
    assert.equal(hdd.matchedMasterName.includes("SkyHawk"), true);
  });

  it("ケーブルと配管と分電盤も近い品目へ付く", () => {
    const items = matchLineQuoteCostsV1(
      [
        { name: "VVF2.0-3C", quantity: 50, unit: "m", unitPrice: 300 },
        { name: "PF管 16", quantity: 20, unit: "m", unitPrice: 200 },
        { name: "住宅用分電盤", quantity: 1, unit: "面", unitPrice: 28000 },
      ],
      CATALOG
    );
    assert.equal(items[0].costPrice, 149);
    assert.equal(items[1].costPrice, 92);
    assert.equal(items[1].recommendedVendor, "渡辺パイプ");
    assert.equal(items[2].costPrice, 12800);
  });

  it("型番が無いカメラと録画機とHDDは類似品を仮セットする", () => {
    const catalog = [
      ...CATALOG,
      {
        name: "H.View 4K画質 フルカラー防犯カメラ",
        maker: "H.View",
        costPrice: 17300,
        recommendedVendor: "ネット通販",
      },
      {
        name: "H.View 防犯録画機 NVRビデオレコーダー",
        maker: "H.View",
        costPrice: 19475,
        recommendedVendor: "ネット通販",
      },
      {
        name: "監視カメラ用HDD Seagate SkyHawk",
        maker: "Seagate",
        costPrice: 25800,
        recommendedVendor: "ネット通販",
      },
    ];
    const items = matchLineQuoteCostsV1(
      [
        { name: "屋外カラーカメラ", quantity: 2, unit: "台", unitPrice: 30000 },
        { name: "録画機 8台用", quantity: 1, unit: "台", unitPrice: 40000 },
        { name: "ハードディスク", quantity: 1, unit: "台", unitPrice: 28000 },
        { name: "CVTケーブル 2sq", quantity: 10, unit: "m", unitPrice: 400 },
      ],
      [
        ...catalog,
        { name: "CVT 2sq 2心", costPrice: 150, recommendedVendor: "渡辺パイプ" },
      ]
    );
    assert.equal(items[0].costPrice, 17300);
    assert.equal(items[0].matchKind, "similar");
    assert.equal(items[0].priceBasisLabel, SIMILAR_COST_BADGE_V1);
    assert.equal(items[1].costPrice, 19475);
    assert.equal(items[1].matchKind, "similar");
    assert.equal(items[2].costPrice, 25800);
    assert.equal(items[2].matchedMasterName.includes("SkyHawk"), true);
    assert.equal(items[3].costPrice, 150);
    assert.equal(items[3].matchKind, "exact");
    assert.equal(items[3].priceBasisLabel, "");
    const codes = matchLineQuoteCostsV1(
      [
        { name: "MFS-16 ボックス", quantity: 1, unit: "個", unitPrice: 500 },
        { name: "BQR820 ブレーカ", quantity: 1, unit: "個", unitPrice: 2000 },
        { name: "WTF137 スイッチ", quantity: 1, unit: "個", unitPrice: 800 },
      ],
      [
        { name: "MFS 露出ボックス", costPrice: 140, recommendedVendor: "渡辺パイプ" },
        { name: "BQR 分岐ブレーカ 20A", costPrice: 860, recommendedVendor: "渡辺パイプ" },
        { name: "WTF 埋込スイッチ", costPrice: 360, recommendedVendor: "ネット通販" },
      ]
    );
    assert.equal(codes[0].costPrice, 140);
    assert.equal(codes[0].matchKind, "exact");
    assert.equal(codes[1].costPrice, 860);
    assert.equal(codes[2].costPrice, 360);
    assert.equal(codes[2].priceBasisLabel, "");
  });

  it("型番がある行は類似品の仮単価より型番一致を優先する", () => {
    const items = matchLineQuoteCostsV1(
      [{ name: "夜間カラーカメラ HV-800G2A5", quantity: 1, unit: "台", unitPrice: 28000 }],
      [
        ...CATALOG,
        {
          name: "H.View 4K画質 フルカラー防犯カメラ",
          maker: "H.View",
          costPrice: 17300,
          recommendedVendor: "ネット通販",
        },
      ]
    );
    assert.equal(items[0].costPrice, 18000);
    assert.equal(items[0].matchKind, "exact");
    assert.equal(items[0].priceBasisLabel, "");
  });

  it("空欄の明細だけ一括照合し、手入力の原価は残す", () => {
    const catalog = [
      {
        name: "H.View 4K画質 フルカラー防犯カメラ",
        maker: "H.View",
        costPrice: 17300,
        recommendedVendor: "ネット通販（e431/Amazon）",
      },
    ];
    const matched = matchExistingLinesV1(
      [
        { name: "カラーカメラ", unitPrice: 30000, quantity: 1, costPrice: null },
        { name: "手入力カメラ", unitPrice: 30000, quantity: 1, costPrice: 12000 },
        { name: "未入力カメラ", unitPrice: 28000, quantity: 2, costPrice: 0 },
        { name: "工事人工・施工手間", unitPrice: 0, costPrice: 28000, staffCostOnly: true },
      ],
      catalog
    );
    assert.equal(matched[0].applied, true);
    assert.equal(matched[0].costPrice, 17300);
    assert.equal(matched[0].recommendedVendor, "ネット通販");
    assert.equal(matched[0].matchKind, "similar");
    assert.equal(matched[1].applied, false);
    assert.equal(matched[1].reason, "kept");
    assert.equal(matched[1].costPrice, undefined);
    assert.equal(matched[2].applied, true);
    assert.equal(matched[2].costPrice, 17300);
    assert.equal(matched[3].applied, false);
    assert.equal(matched[3].reason, "kept");
  });

  it("一致しない品目は原価を0円にしない", () => {
    const items = matchLineQuoteCostsV1(
      [{ name: "存在しない特殊部材 ZZ-9999", quantity: 1, unit: "台", unitPrice: 5000 }],
      CATALOG
    );
    assert.equal(items[0].costPrice, null);
    assert.equal(items[0].needsManualCost, true);
    assert.equal(items[0].lineRate, null);
    assert.equal(items[0].recommendedVendor, "");
  });
});

describe("見積画面", () => {
  it("LINE読込と原価追加のボタンがある", () => {
    const html = fs.readFileSync(
      path.join(process.cwd(), "public/estimate-v1.html"),
      "utf8"
    );
    const js = fs.readFileSync(
      path.join(process.cwd(), "public/js/estimate-line-quote-v1.js"),
      "utf8"
    );
    assert.match(html, /btn-open-line-quote/);
    assert.match(html, /LINE金額を【税抜】として扱う/);
    assert.match(html, /LINE金額を【税込】として扱う/);
    assert.match(html, /btn-add-labor-cost/);
    assert.match(html, /btn-add-misc-cost/);
    assert.match(html, /line-quote-files/);
    assert.match(js, /parse-line-quote/);
    assert.match(js, /staffCostOnly: true/);
    assert.match(js, /作業・工賃項目（部材原価なし）/);
    assert.match(js, /売価 未記載（手入力またはマスター売価を適用）/);
    assert.match(html, /cost-labor-badge/);
    assert.match(html, /sell-unstated-badge/);
  });
});

describe("帳票と共有文", () => {
  it("社内原価行と原価語を見積・請求に出さない", () => {
    const items = normalizeLineItems([
      {
        name: "夜間カラーカメラ HV-800G2A5",
        quantity: 4,
        unit: "台",
        unitPrice: 28000,
        costPrice: 18000,
        recommendedVendor: "ネット通販",
        needsManualCost: false,
      },
      {
        name: "工事人工・施工手間",
        quantity: 1,
        unit: "人工",
        unitPrice: 50000,
        costPrice: 28000,
        staffCostOnly: true,
      },
      {
        name: "カメラ撤去費",
        quantity: 4,
        unit: "台",
        unitPrice: 5000,
        costPrice: null,
        laborWork: true,
        memo: "🛠 作業・工賃項目（部材原価なし）",
      },
    ]);
    assert.equal(items[1].unitPrice, 0);
    assert.equal(items[1].amount, 0);
    assert.equal(items[1].staffCostOnly, true);
    const lines = itemsToTomsLines(items);
    assert.equal(lines.length, 2);
    assert.equal(lines.some((line) => line.description.includes("工事人工")), false);
    assert.equal(lines.some((line) => line.description.includes("作業・工賃")), false);
    assert.equal(lines.some((line) => line.description.includes("カメラ撤去費")), true);
    const estimate = {
      id: "e1",
      projectId: "p1",
      estimateNo: "260613-001",
      title: "防犯カメラ工事",
      customerName: project.customerName,
      items,
      lineSubtotal: 112000,
      shuseiDiscount: 0,
      shuseiDiscountMemo: "",
      subtotal: 112000,
      tax: 11200,
      total: 123200,
      internalCost: 100000,
      grossProfit: 12000,
      grossProfitRate: 10.7,
      laborCost: 28000,
      expenseCost: 0,
      header: {
        addressee: project.customerName,
        subject: "防犯カメラ工事",
        issueDate: "2026/06/14",
        estimateNo: "260613-001",
        staffName: "山中",
        workLocation: project.address,
      },
      pdfPath: null,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
    const estimateHtml = renderEstimateHtml(project as never, estimate as never);
    const invoiceHtml = renderInvoiceHtml(
      project as never,
      {
        id: "i1",
        projectId: "p1",
        invoiceNo: "INV-1",
        customerName: project.customerName,
        title: estimate.title,
        items,
        subtotal: estimate.subtotal,
        tax: estimate.tax,
        total: estimate.total,
        paymentDueDate: "2026-07-31",
        bankInfo: "テスト銀行 普通 1234567",
        pdfPath: null,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      } as never,
      estimate as never
    );
    const receiptHtml = renderEstimateHtml(project as never, estimate as never, {
      mode: "receipt",
    });
    for (const html of [estimateHtml, invoiceHtml, receiptHtml]) {
      assert.deepEqual(customerPdfCostLeaksV1(html), []);
      assert.equal(html.includes("工事人工"), false);
      assert.equal(html.includes("18000"), false);
      assert.equal(html.includes("ネット通販"), false);
      assert.equal(html.includes("利益率"), false);
      assert.equal(html.includes("仕入原価"), false);
      assert.equal(html.includes("作業・工賃項目"), false);
      assert.equal(html.includes("売価 未記載"), false);
      assert.equal(html.includes("部材原価なし"), false);
    }
    const share = buildTomsEstimateLineShareTextV1({
      customerName: "テスト顧客",
      subject: "防犯",
      items: [
        { name: "夜間カラーカメラ HV-800G2A5", quantity: 4, unit: "台", unitPrice: 28000, amount: 112000 },
        { name: "工事人工・施工手間", quantity: 1, unit: "人工", unitPrice: 0, amount: 0 },
        { name: "推奨仕入先: 渡辺パイプ", quantity: 1, unit: "式", unitPrice: 1000, amount: 1000 },
      ],
    });
    assert.equal(share.includes("工事人工"), false);
    assert.equal(share.includes("推奨仕入先"), false);
    assert.equal(share.includes("渡辺パイプ"), false);
    assert.equal(share.includes("夜間カラーカメラ"), true);
  });
});
