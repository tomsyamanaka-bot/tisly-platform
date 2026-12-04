/**
 * LINE見積スクショの読込モーダル。
 * 画像と貼り付け文の両方を受け、
 * 税抜か税込かを選んでから明細へ入れる。
 * 原価と利益率は社内画面だけに出す。
 */

let taxMode = "exclusive";
let preview = null;
let pickedFiles = [];
let mounted = false;

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function yen(value) {
  return `¥${Number(value || 0).toLocaleString("ja-JP")}`;
}

function isCustomerSurface() {
  const path = String(location.pathname || "");
  return path === "/customer" || path.startsWith("/customer/");
}

/** 施工費と雑材の社内原価行。売価を入れると帳票へ出る */
export function staffQuickCostLine(kind) {
  if (kind === "misc") {
    return {
      category: "other",
      name: "ケーブル・配管・雑材一式",
      memo: "",
      unit: "式",
      quantity: 1,
      unitPrice: 0,
      amount: 0,
      costPrice: 8000,
      subcontractUnitPrice: 0,
      laborUnitPrice: 0,
      recommendedVendor: "",
      needsManualCost: false,
      staffCostOnly: true,
      fromLineQuote: false,
      orderTarget: false,
    };
  }
  return {
    category: "other",
    name: "施工費",
    memo: "",
    unit: "式",
    quantity: 1,
    unitPrice: 0,
    amount: 0,
    costPrice: null,
    subcontractUnitPrice: 0,
    laborUnitPrice: 0,
    recommendedVendor: "",
    needsManualCost: false,
    staffCostOnly: true,
    laborWork: true,
    fromLineQuote: false,
    orderTarget: false,
  };
}

function setTaxMode(next) {
  taxMode = next === "inclusive" ? "inclusive" : "exclusive";
  $("btn-tax-exclusive")?.classList.toggle("is-tax-on", taxMode === "exclusive");
  $("btn-tax-inclusive")?.classList.toggle("is-tax-on", taxMode === "inclusive");
}

function openModal() {
  $("line-quote-modal")?.classList.remove("hidden");
}

function closeModal() {
  $("line-quote-modal")?.classList.add("hidden");
}

function fileLabel() {
  const el = $("line-quote-file-label");
  if (!el) return;
  if (!pickedFiles.length) {
    el.textContent = "画像は未選択です。文章だけでも読み込めます。";
    return;
  }
  const names = pickedFiles.map((file) => file.name || "image").slice(0, 4);
  const more = pickedFiles.length > 4 ? ` ほか${pickedFiles.length - 4}枚` : "";
  el.textContent = `${pickedFiles.length}枚を選択中: ${names.join("、")}${more}`;
}

function previewCard(item) {
  const labor = item.laborWork === true || item.matchKind === "labor";
  const unstated = item.sellPriceUnstated === true;
  const unset = !labor && (item.needsManualCost || item.costPrice == null);
  const similar = !labor && !unset && item.matchKind === "similar";
  const profit = labor
    ? "🛠 作業・工賃項目（部材原価なし）"
    : unset
      ? "⚠️ 原価未設定（仕入原価を入力してください）"
      : `粗利 ${yen(item.lineProfit)} / 利益率 ${item.lineRate}%`;
  const sell = unstated
    ? "売価 未記載（手入力またはマスター売価を適用）"
    : `売価 ${yen(item.unitPrice)}`;
  const vendor = item.recommendedVendor ? `仕入先 ${item.recommendedVendor}` : "仕入先 未照合";
  const master = item.matchedMasterName ? `照合 ${item.matchedMasterName}` : "原価マスター未一致";
  const basis = similar ? "🤖 類似品マスターから自動仮セット（要確認）" : "";
  const profitClass = labor ? "cost-labor-badge" : unset ? "cost-unset-badge" : "";
  return `<article class="line-quote-preview-card">
    <strong>${escapeHtml(item.name)}</strong>
    <p>${escapeHtml(item.quantity)}${escapeHtml(item.unit || "式")} / ${escapeHtml(sell)}</p>
    <p>${labor || unset ? "仕入原価 未設定" : `仕入原価 ${yen(item.costPrice)}`}</p>
    <p>${escapeHtml(vendor)}</p>
    <p>${escapeHtml(master)}</p>
    <p class="${profitClass}">${escapeHtml(profit)}</p>
    ${basis ? `<p class="cost-similar-badge">${escapeHtml(basis)}</p>` : ""}
  </article>`;
}

function renderPreview(data) {
  const host = $("line-quote-preview");
  if (!host) return;
  const items = data?.items || [];
  if (!items.length) {
    host.innerHTML = `<p class="section-hint">${escapeHtml((data?.warnings || [])[0] || "明細を抽出できませんでした")}</p>`;
    return;
  }
  const mode = data.taxMode === "inclusive" ? "税込として逆算" : "税抜のまま";
  const warns = (data.warnings || [])
    .map((warning) => `<p class="section-hint">${escapeHtml(warning)}</p>`)
    .join("");
  host.innerHTML = `
    <p class="section-hint">${escapeHtml(mode)} / 税抜 ${yen(data.quoteExTax)} / 税 ${yen(data.tax)} / 税込 ${yen(data.quoteInTax)}</p>
    ${warns}
    ${items.map(previewCard).join("")}
  `;
}

function toEstimateLine(item) {
  const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
  const unitPrice = Math.round(Number(item.unitPrice) || 0);
  const labor = item.laborWork === true || item.matchKind === "labor";
  const unstated = item.sellPriceUnstated === true && !(unitPrice > 0);
  const unset = !labor && (item.needsManualCost === true || item.costPrice == null);
  return {
    category: "other",
    name: String(item.name || "").trim(),
    memo: "",
    unit: String(item.unit || "式"),
    quantity,
    unitPrice,
    amount: Math.round(quantity * unitPrice),
    costPrice: labor || unset ? null : Math.round(Number(item.costPrice) || 0),
    subcontractUnitPrice: 0,
    laborUnitPrice: 0,
    recommendedVendor: labor || unset ? "" : String(item.recommendedVendor || ""),
    matchedMasterName: labor || unset ? "" : String(item.matchedMasterName || ""),
    costMatchKind: labor ? "labor" : unset ? "" : String(item.matchKind || ""),
    priceSource: labor
      ? "labor_work"
      : unset
        ? ""
        : item.matchKind === "similar"
          ? "similar_master"
          : "cost_sheet_exact",
    needsManualCost: labor ? false : unset,
    laborWork: labor,
    sellPriceUnstated: unstated,
    staffCostOnly: false,
    fromLineQuote: true,
    orderTarget: false,
  };
}

async function filesToImages(fileToBase64) {
  const images = [];
  for (const file of pickedFiles.slice(0, 6)) {
    const imageBase64 = await fileToBase64(file);
    if (!imageBase64) continue;
    images.push({
      imageBase64,
      fileName: file.name || "line-quote.jpg",
    });
  }
  return images;
}

/**
 * 読込ボタンと反映ボタンを結ぶ。
 * お客様の画面ではモーダルを開かない。
 */
export function mountLineQuoteToolsV1({ api, toast, fileToBase64, onApply, onAddQuick }) {
  if (mounted) return;
  mounted = true;
  if (isCustomerSurface()) return;

  $("btn-open-line-quote")?.addEventListener("click", () => {
    openModal();
  });
  $("btn-close-line-quote")?.addEventListener("click", closeModal);
  $("line-quote-modal")?.addEventListener("click", (event) => {
    if (event.target === $("line-quote-modal")) closeModal();
  });
  $("btn-tax-exclusive")?.addEventListener("click", () => setTaxMode("exclusive"));
  $("btn-tax-inclusive")?.addEventListener("click", () => setTaxMode("inclusive"));
  $("btn-line-quote-pick")?.addEventListener("click", () => {
    $("line-quote-files")?.click();
  });
  $("line-quote-files")?.addEventListener("change", (event) => {
    pickedFiles = [...(event.target?.files || [])];
    fileLabel();
  });
  $("btn-line-quote-read")?.addEventListener("click", async () => {
    const button = $("btn-line-quote-read");
    if (button) button.disabled = true;
    try {
      const images = await filesToImages(fileToBase64);
      const lineText = String($("line-quote-text")?.value || "");
      if (!images.length && !lineText.trim()) {
        toast("画像を選ぶか、LINEの文章を貼り付けてください");
        return;
      }
      const data = await api("/parse-line-quote", {
        method: "POST",
        body: JSON.stringify({ lineText, taxMode, images }),
        label: "LINE見積読込",
        timeoutMs: 60000,
      });
      preview = data;
      renderPreview(data);
      if (!(data.items || []).length) {
        toast((data.warnings || [])[0] || "明細を抽出できませんでした");
      }
    } catch (error) {
      toast(error?.message || "解析エラーが発生しました。時間をおいて再試行してください。");
    } finally {
      if (button) button.disabled = false;
    }
  });
  $("btn-line-quote-append")?.addEventListener("click", () => {
    const items = (preview?.items || []).map(toEstimateLine).filter((item) => item.name);
    if (!items.length) {
      toast("先に読み込んでプレビューしてください");
      return;
    }
    onApply(items, "append");
    closeModal();
  });
  $("btn-line-quote-replace")?.addEventListener("click", () => {
    const items = (preview?.items || []).map(toEstimateLine).filter((item) => item.name);
    if (!items.length) {
      toast("先に読み込んでプレビューしてください");
      return;
    }
    onApply(items, "replace");
    closeModal();
  });
  $("btn-add-labor-cost")?.addEventListener("click", () => {
    onAddQuick(staffQuickCostLine("labor"));
  });
  $("btn-add-misc-cost")?.addEventListener("click", () => {
    onAddQuick(staffQuickCostLine("misc"));
  });
  fileLabel();
}
