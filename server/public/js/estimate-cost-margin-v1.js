/**
 * 見積画面の社内原価と粗利。
 * お客様の画面と帳票には出さない。
 * 税抜見積から総工事原価を引いて手残りを出す。
 * 計算式は server の internal-margin-v1 と同じ。
 */

const COST_LEAK_RE =
  /推奨仕入先|採用最安|手残り粗利|粗利率|社内原価|利益率|原価未設定|原価未入力|仮利益率|類似品マスター|自動仮セット|粗利額|仕入原価|LINE画像|原価マスター|渡辺パイプ卸|作業・工賃項目|部材原価なし|売価 未記載|作業・工賃の原価は任意|watanabePrice|recommendedVendor|suggestedQuotePrice|costPrice|laborUnitPrice|subcontractUnitPrice|matchedMasterName|needsManualCost|staffCostOnly|costMatchKind|priceBasisLabel|laborWork|sellPriceUnstated/i;

export const UNSET_COST_BADGE = "⚠️ 原価未設定（仕入原価を入力してください）";
export const SIMILAR_COST_BADGE = "🤖 類似品マスターから自動仮セット（要確認）";
export const LABOR_WORK_BADGE = "🛠 作業・工賃項目（部材原価なし）";
export const UNSTATED_SELL_LABEL = "売価 未記載（手入力またはマスター売価を適用）";

/** サーバーの作業語と同じ。末尾の費も作業行にする */
const LABOR_WORK_WORDS = [
  "取り付け",
  "取り外し",
  "諸経費",
  "取付",
  "撤去",
  "調整",
  "配線",
  "施工",
  "工事",
  "手間",
  "人工",
  "設定",
  "調査",
  "養生",
  "処分",
  "運搬",
  "出張",
];

export function isLaborWorkNameV1(name) {
  const core = String(name || "")
    .replace(/[\s　]/g, "")
    .replace(/[。．.、]+$/g, "");
  if (!core) return false;
  if (core.endsWith("費")) return true;
  return LABOR_WORK_WORDS.some((word) => core.includes(word));
}

export function isLaborWorkLine(line) {
  if (!line) return false;
  if (line.laborWork === true) return true;
  if (line.costMatchKind === "labor" || line.priceSource === "labor_work") return true;
  return isLaborWorkNameV1(line.name);
}

let catalog = [];
let selectedCategory = "すべて";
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

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function roundMoney(value) {
  return Math.max(0, Math.round(money(value)));
}

function yenTimesQty(unit, qty) {
  return Math.round(money(unit) * money(qty));
}

/** お客様向けの品名から社内語の行を落とす */
export function publicCustomerLineName(name) {
  return String(name || "")
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => line && !COST_LEAK_RE.test(line))
    .join(" ");
}

export function isCustomerCostSurface() {
  const path = String(location.pathname || "");
  return path === "/customer" || path.startsWith("/customer/");
}

export function marginBandV1(rate) {
  if (!Number.isFinite(rate) || rate < 25) {
    return { id: "thin", label: "利益薄・要見直し" };
  }
  if (rate < 35) return { id: "standard", label: "標準" };
  return { id: "high", label: "適正・高収益" };
}

function roundRate(profit, base) {
  if (!(base > 0) || !Number.isFinite(profit)) return 0;
  return Math.round((profit / base) * 1000) / 10;
}

/**
 * 行の仕入・外注・人工は資材原価。
 * まとめの人工と諸経費は案件側で足す。
 */
export function summarizeJobMarginV1({ lines, discount, jobLabor, jobExpense }) {
  const items = lines || [];
  const lineSubtotal = items.reduce((sum, line) => sum + money(line.amount), 0);
  const shuseiDiscount = roundMoney(discount);
  const quoteExTax = Math.max(0, lineSubtotal - shuseiDiscount);
  const tax = Math.round(quoteExTax * 0.1);
  const quoteInTax = quoteExTax + tax;
  const laborCost = roundMoney(jobLabor);
  const expenseCost = roundMoney(jobExpense);
  let materialCost = 0;
  let unsetCostCount = 0;
  let laborOpenCount = 0;
  const rows = items.map((line, index) => {
    const quantity = money(line.quantity);
    const amount = money(line.amount);
    const unsetCost = isUnsetCostLine(line);
    const laborOpen =
      isLaborWorkLine(line) &&
      !unsetCost &&
      ((Number.isFinite(Number(line.unitPrice)) && Number(line.unitPrice) >= 1) ||
        (Number.isFinite(amount) && amount >= 1)) &&
      !hasPositiveCost(line.costPrice) &&
      !hasPositiveCost(line.subcontractUnitPrice) &&
      !hasPositiveCost(line.laborUnitPrice);
    if (unsetCost) unsetCostCount += 1;
    if (laborOpen) laborOpenCount += 1;
    const materialAmount =
      yenTimesQty(line.costPrice, quantity) +
      yenTimesQty(line.subcontractUnitPrice, quantity) +
      yenTimesQty(line.laborUnitPrice, quantity);
    materialCost += materialAmount;
    const lineProfit = amount - materialAmount;
    const lineRate = roundRate(lineProfit, amount);
    const band = marginBandV1(lineRate);
    const label = [line.name, line.memo].filter(Boolean).join(" / ");
    return {
      index,
      label: label || "（品名未入力）",
      quantity,
      amount,
      materialAmount,
      recommendedVendor: String(line.recommendedVendor || ""),
      lineProfit: unsetCost || laborOpen ? null : lineProfit,
      lineRate: unsetCost || laborOpen ? null : lineRate,
      band: unsetCost
        ? { id: "unset", label: "原価未設定" }
        : laborOpen
          ? { id: "labor", label: "作業・工賃" }
          : band,
      warningText: unsetCost ? UNSET_COST_BADGE : laborOpen ? LABOR_WORK_BADGE : "",
      unsetCost,
      laborOpen,
      visible: Boolean(String(line.name || "").trim() || amount || materialAmount),
    };
  });
  const totalJobCost = materialCost + laborCost + expenseCost;
  const grossProfit = quoteExTax - totalJobCost;
  const grossProfitRate = roundRate(grossProfit, quoteExTax);
  const band = marginBandV1(grossProfitRate);
  return {
    lineSubtotal,
    shuseiDiscount,
    quoteExTax,
    tax,
    quoteInTax,
    materialCost,
    laborCost,
    expenseCost,
    totalJobCost,
    grossProfit,
    grossProfitRate,
    band,
    rows,
    unsetCostCount,
    laborOpenCount,
    laborOpen: laborOpenCount > 0 && unsetCostCount === 0 && quoteExTax > 0,
    provisional: (unsetCostCount > 0 || laborOpenCount > 0) && quoteExTax > 0,
    headline:
      quoteExTax <= 0
        ? "明細を入れると粗利率を出します"
        : unsetCostCount > 0
          ? `原価未入力あり（仮利益率 ${grossProfitRate}%）`
          : laborOpenCount > 0
            ? `作業・工賃の原価は任意です（仮利益率 ${grossProfitRate}%）`
            : band.label,
  };
}

function numAttr(value) {
  if (value == null || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : "";
}

function hasPositiveCost(value) {
  if (value == null || value === "") return false;
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}

/**
 * 売価が1円以上なのに仕入原価と外注費と行の人工が空か0円のとき、
 * その行は原価未設定として緑の粗利100%表示にはしない。
 */
export function isUnsetCostLine(line) {
  if (!line || line.staffCostOnly || isLaborWorkLine(line)) return false;
  const unit = Number(line.unitPrice);
  const amount = Number(line.amount);
  const sell =
    (Number.isFinite(unit) && unit >= 1) || (Number.isFinite(amount) && amount >= 1);
  if (!sell) return false;
  return (
    !hasPositiveCost(line.costPrice) &&
    !hasPositiveCost(line.subcontractUnitPrice) &&
    !hasPositiveCost(line.laborUnitPrice)
  );
}

function isSimilarCostLine(line) {
  return line?.costMatchKind === "similar" || line?.priceSource === "similar_master";
}

/** 明細カードの社内原価欄。お客様画面では空 */
export function staffLineCostHtml(line, index) {
  if (isCustomerCostSurface()) return "";
  return `<div class="staff-cost-fields">
    <p class="staff-cost-caption">社内原価（お客様の帳票には出ません）</p>
    <div class="staff-cost-grid">
      <label>仕入原価
        <input type="number" min="0" class="cost-input" data-idx="${index}" value="${numAttr(line.costPrice)}" inputmode="numeric" />
      </label>
      <label>外注費
        <input type="number" min="0" class="subcontract-input" data-idx="${index}" value="${numAttr(line.subcontractUnitPrice)}" inputmode="numeric" />
      </label>
      <label>行の人工
        <input type="number" min="0" class="labor-unit-input" data-idx="${index}" value="${numAttr(line.laborUnitPrice)}" inputmode="numeric" />
      </label>
      <label>単位
        <input type="text" class="unit-input" data-idx="${index}" value="${escapeHtml(line.unit || "式")}" />
      </label>
    </div>
    <label class="staff-vendor-label">推奨仕入先（社内）
      <input type="text" class="vendor-input" data-idx="${index}" value="${escapeHtml(line.recommendedVendor || "")}" placeholder="渡辺パイプ / ネット通販" />
    </label>
    <p class="cost-labor-badge" data-labor-badge ${isLaborWorkLine(line) && !hasPositiveCost(line.costPrice) && !hasPositiveCost(line.subcontractUnitPrice) && !hasPositiveCost(line.laborUnitPrice) ? "" : "hidden"}>${LABOR_WORK_BADGE}</p>
    <p class="cost-unset-badge" data-cost-warn ${isUnsetCostLine(line) ? "" : "hidden"}>${UNSET_COST_BADGE}</p>
    ${isSimilarCostLine(line) && !isLaborWorkLine(line) && !isUnsetCostLine(line) ? `<p class="cost-similar-badge">${SIMILAR_COST_BADGE}</p>` : ""}
    ${line.staffCostOnly ? `<p class="cost-staff-only">社内原価のみ（帳票には出ません）</p>` : ""}
  </div>`;
}

/** 入力中の社内原価を明細オブジェクトへ戻す */
export function readStaffLineFields(row, line) {
  if (!row || !line || isCustomerCostSurface()) return;
  const cost = row.querySelector(".cost-input");
  if (cost) {
    const raw = String(cost.value ?? "").trim();
    if (raw === "") {
      line.costPrice = null;
      line.needsManualCost =
        !isLaborWorkLine(line) &&
        Boolean(String(line.name || "").trim() && Number(line.unitPrice) > 0 && !line.staffCostOnly);
    } else {
      line.costPrice = money(raw);
      line.needsManualCost = false;
    }
  }
  const warn = row.querySelector("[data-cost-warn]");
  if (warn) warn.hidden = !isUnsetCostLine(line);
  const laborBadge = row.querySelector("[data-labor-badge]");
  if (laborBadge) {
    laborBadge.hidden = !(
      isLaborWorkLine(line) &&
      !hasPositiveCost(line.costPrice) &&
      !hasPositiveCost(line.subcontractUnitPrice) &&
      !hasPositiveCost(line.laborUnitPrice)
    );
  }
  const sub = row.querySelector(".subcontract-input");
  if (sub) line.subcontractUnitPrice = money(sub.value);
  const labor = row.querySelector(".labor-unit-input");
  if (labor) line.laborUnitPrice = money(labor.value);
  const unit = row.querySelector(".unit-input");
  if (unit) line.unit = unit.value.trim() || "式";
  const vendor = row.querySelector(".vendor-input");
  if (vendor) line.recommendedVendor = vendor.value.trim();
}

export function readJobCostInputs() {
  return {
    laborCost: roundMoney($("job-labor-cost")?.value),
    expenseCost: roundMoney($("job-expense-cost")?.value),
  };
}

export function setJobCostInputs(estimate) {
  const labor = $("job-labor-cost");
  const expense = $("job-expense-cost");
  if (labor && document.activeElement !== labor) {
    labor.value = String(estimate?.laborCost ?? 0);
  }
  if (expense && document.activeElement !== expense) {
    expense.value = String(estimate?.expenseCost ?? 0);
  }
}

function bandMark(band) {
  if (band.id === "high") return "🟢";
  if (band.id === "standard") return "🟡";
  if (band.id === "unset") return "⚠️";
  if (band.id === "labor") return "🛠";
  return "🔴";
}

/** 社内モニターの数字だけを描き直す */
export function renderStaffMarginV1(summary) {
  const summaryEl = $("internal-margin-summary");
  const linesEl = $("internal-margin-lines");
  if (!summaryEl || !linesEl || isCustomerCostSurface()) return;
  const quiet = summary.quoteExTax <= 0;
  const provisional = Number(summary.unsetCostCount) > 0;
  const laborHold = summary.laborOpen === true && !provisional;
  const band = quiet
    ? { id: "idle", label: summary.headline || "明細を入れると粗利率を出します" }
    : laborHold
      ? { id: "labor", label: summary.headline || "作業・工賃の原価は任意です" }
      : provisional
        ? {
            id: "unset",
            label: summary.headline || `原価未入力あり（仮利益率 ${summary.grossProfitRate}%）`,
          }
        : summary.band;
  summaryEl.innerHTML = `
    <div class="margin-band margin-band-${band.id}">
      ${quiet ? "" : bandMark(band)} ${escapeHtml(band.label)}
      ${quiet || provisional || laborHold ? "" : `<strong>${summary.grossProfitRate}%</strong>`}
    </div>
    <div class="margin-metrics">
      <div><span>お客様見積（税抜）</span><strong>${yen(summary.quoteExTax)}</strong></div>
      <div><span>お客様見積（税込）</span><strong>${yen(summary.quoteInTax)}</strong></div>
      <div><span>資材・機器原価合計</span><strong>${yen(summary.materialCost)}</strong></div>
      <div><span>人工・施工原価</span><strong>${yen(summary.laborCost)}</strong></div>
      <div><span>諸経費</span><strong>${yen(summary.expenseCost)}</strong></div>
      <div><span>総工事原価</span><strong>${yen(summary.totalJobCost)}</strong></div>
      <div><span>手残り粗利額</span><strong>${provisional || laborHold ? "未確定" : yen(summary.grossProfit)}</strong></div>
    </div>
    <p class="section-hint">粗利率は出精値引き後の税抜見積が基準です。行の仕入・外注・人工は資材原価に入ります。</p>
  `;
  const rows = summary.rows.filter((row) => row.visible);
  if (!rows.length) {
    linesEl.innerHTML = `<p class="section-hint">明細がまだありません。</p>`;
    return;
  }
  linesEl.innerHTML = `
    <div class="margin-line-table" role="table">
      <div class="margin-line-head" role="row">
        <span>品名</span><span>原価</span><span>仕入先</span><span>粗利</span>
      </div>
      ${rows
        .map((row) => {
          const tone = row.unsetCost
            ? " is-unset"
            : row.laborOpen
              ? " is-labor"
              : row.band.id === "thin"
                ? " is-thin"
                : "";
          const profit = row.unsetCost || row.laborOpen
            ? escapeHtml(row.warningText || (row.laborOpen ? LABOR_WORK_BADGE : UNSET_COST_BADGE))
            : `${yen(row.lineProfit)}（${row.lineRate}%）`;
          return `<div class="margin-line-row${tone}" role="row">
            <span>${escapeHtml(row.label)}</span>
            <span>${yen(row.materialAmount)}</span>
            <span>${escapeHtml(row.recommendedVendor || "—")}</span>
            <span>${profit}</span>
          </div>`;
        })
        .join("")}
    </div>
  `;
}

function statusText(data) {
  if (!data) return "";
  if (data.htmlRejected) {
    return (
      data.warning ||
      "スプレッドシートが制限付きでHTMLを返したため、CSVを取得できませんでした。内蔵の主要部材で照合を続けます。"
    );
  }
  if (data.source === "sheet") return "スプレッドシートの最新を読み込みました。";
  if (data.source === "cache") {
    return data.warning || "直前に取得した原価マスターを表示しています。";
  }
  return data.warning || "控えの主要部材を表示しています。";
}

function renderCategories() {
  const host = $("cost-master-categories");
  if (!host) return;
  const names = ["すべて", ...new Set(catalog.map((item) => item.category).filter(Boolean))];
  host.innerHTML = names
    .map(
      (name) =>
        `<button type="button" class="cost-cat-chip${name === selectedCategory ? " is-on" : ""}" data-category="${escapeHtml(name)}">${escapeHtml(name)}</button>`
    )
    .join("");
}

function filteredCatalog() {
  const q = String($("cost-master-query")?.value || "").trim().toLowerCase();
  return catalog.filter((item) => {
    if (selectedCategory !== "すべて" && item.category !== selectedCategory) return false;
    if (!q) return true;
    return [item.name, item.maker, item.memo, item.recommendedVendor, item.no]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

function renderResults(onAddLine) {
  const host = $("cost-master-results");
  if (!host) return;
  const items = filteredCatalog();
  if (!items.length) {
    host.innerHTML = `<p class="section-hint">該当する部材がありません。</p>`;
    return;
  }
  host.innerHTML = items
    .map((item, index) => {
      const quote = Number(item.suggestedQuotePrice) || 0;
      const cost = Number(item.costPrice) || 0;
      return `<button type="button" class="cost-item-btn" data-cost-index="${index}">
        <span class="cost-item-cat">${escapeHtml(item.category || "その他")}</span>
        <span class="cost-item-name">${escapeHtml(item.name)}</span>
        <span class="cost-item-maker">${escapeHtml(item.maker || "")}</span>
        <span class="cost-item-meta">原価 ${yen(cost)} → 見積目安 ${yen(quote)} / ${escapeHtml(item.unit || "式")}</span>
        <span class="cost-item-vendor">${escapeHtml(item.recommendedVendor || "")}</span>
      </button>`;
    })
    .join("");
  host.querySelectorAll(".cost-item-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const visible = filteredCatalog();
      const item = visible[Number(btn.dataset.costIndex)];
      if (!item) return;
      onAddLine(lineFromCostItem(item));
    });
  });
}

function lineFromCostItem(item) {
  const name = String(item.name || "").trim();
  const maker = String(item.maker || "").trim();
  const description = maker && !name.includes(maker) ? `${name}\n${maker}` : name;
  const unitPrice = Number(item.suggestedQuotePrice) || 0;
  return {
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    category: item.category || "other",
    name: description,
    memo: "",
    unit: item.unit || "式",
    quantity: 1,
    unitPrice,
    amount: Math.round(unitPrice),
    costPrice: Number(item.costPrice) || 0,
    subcontractUnitPrice: 0,
    laborUnitPrice: 0,
    recommendedVendor: String(item.recommendedVendor || ""),
    maker,
    costMasterNo: String(item.no || ""),
    priceSource: "cost_sheet_35",
    orderTarget: false,
  };
}

async function loadCatalog(getToken, refresh) {
  const token = getToken();
  const url = `/api/master/cost-items${refresh ? "?refresh=1" : ""}`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Authorization: token ? `Bearer ${token}` : "",
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || "原価マスターを取得できません");
    error.status = res.status;
    throw error;
  }
  catalog = Array.isArray(data.items) ? data.items : [];
  return data;
}

function openModal() {
  $("cost-master-modal")?.classList.remove("hidden");
}

function closeModal() {
  $("cost-master-modal")?.classList.add("hidden");
}

/**
 * 原価マスターのモーダルと同期ボタンを結ぶ。
 * お客様のパスでは取得も表示もしない。
 */
export function mountEstimateCostToolsV1({ getToken, toast, onAddLine, onRecalc, onMatchCurrentLines }) {
  if (mounted) return;
  mounted = true;
  if (isCustomerCostSurface()) {
    document.body.classList.add("customer-zone");
    return;
  }
  const refreshList = () => renderResults(onAddLine);
  $("btn-open-cost-master")?.addEventListener("click", async () => {
    openModal();
    if (catalog.length) {
      renderCategories();
      refreshList();
      return;
    }
    try {
      const data = await loadCatalog(getToken, false);
      if ($("cost-master-sync-status")) {
        $("cost-master-sync-status").textContent = statusText(data);
      }
      renderCategories();
      refreshList();
    } catch (error) {
      toast(error.message || "原価マスターを取得できません");
    }
  });
  $("btn-sync-cost-master")?.addEventListener("click", async () => {
    try {
      if ($("cost-master-sync-status")) {
        $("cost-master-sync-status").textContent = "原価マスターを同期しています…";
      }
      const data = await loadCatalog(getToken, true);
      if ($("cost-master-sync-status")) {
        $("cost-master-sync-status").textContent = statusText(data);
      }
      if (data.htmlRejected) {
        toast(statusText(data));
      } else {
        toast(data.source === "sheet" ? "単価マスターを更新しました" : statusText(data));
      }
      renderCategories();
      refreshList();
    } catch (error) {
      toast(error.message || "同期に失敗しました");
    }
  });
  $("btn-match-current-lines")?.addEventListener("click", async () => {
    const button = $("btn-match-current-lines");
    if (button) button.disabled = true;
    try {
      await onMatchCurrentLines?.();
    } catch (error) {
      toast(error?.message || "原価の自動照合に失敗しました");
    } finally {
      if (button) button.disabled = false;
    }
  });
  $("btn-close-cost-master")?.addEventListener("click", closeModal);
  $("cost-master-modal")?.addEventListener("click", (event) => {
    if (event.target === $("cost-master-modal")) closeModal();
  });
  $("cost-master-query")?.addEventListener("input", refreshList);
  $("cost-master-categories")?.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-category]");
    if (!chip) return;
    selectedCategory = chip.dataset.category || "すべて";
    renderCategories();
    refreshList();
  });
  $("btn-toggle-margin")?.addEventListener("click", () => {
    const body = $("internal-margin-body");
    if (!body) return;
    const hidden = body.classList.toggle("hidden");
    $("btn-toggle-margin").setAttribute("aria-expanded", hidden ? "false" : "true");
  });
  const recalc = () => onRecalc?.();
  $("job-labor-cost")?.addEventListener("input", recalc);
  $("job-expense-cost")?.addEventListener("input", recalc);
}
