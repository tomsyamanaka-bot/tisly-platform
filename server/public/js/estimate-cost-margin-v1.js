/**
 * 見積画面の社内原価と粗利。
 * お客様の画面と帳票には出さない。
 * 税抜見積から総工事原価を引いて手残りを出す。
 * 計算式は server の internal-margin-v1 と同じ。
 */

const COST_LEAK_RE =
  /推奨仕入先|採用最安|手残り粗利|粗利率|社内原価|利益率|原価未設定|粗利額|仕入原価|LINE画像|原価マスター|渡辺パイプ卸|watanabePrice|recommendedVendor|suggestedQuotePrice|costPrice|laborUnitPrice|subcontractUnitPrice|matchedMasterName|needsManualCost|staffCostOnly/i;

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
  const rows = items.map((line, index) => {
    const quantity = money(line.quantity);
    const amount = money(line.amount);
    const unsetCost = isUnsetCostLine(line);
    if (unsetCost) unsetCostCount += 1;
    const materialAmount = unsetCost
      ? 0
      : yenTimesQty(line.costPrice, quantity) +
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
      lineProfit: unsetCost ? null : lineProfit,
      lineRate: unsetCost ? null : lineRate,
      band: unsetCost ? { id: "unset", label: "原価未設定" } : band,
      unsetCost,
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
  };
}

function numAttr(value) {
  if (value == null || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : "";
}

/**
 * 売価があるのに仕入原価が空の行。
 * 0円と空欄は分け、空欄は未設定にする。
 */
export function isUnsetCostLine(line) {
  if (!line || line.staffCostOnly) return false;
  if (!String(line.name || "").trim()) return false;
  if (!(Number(line.unitPrice) > 0)) return false;
  if (line.needsManualCost === true) return true;
  return line.costPrice == null || line.costPrice === "";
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
    <p class="cost-unset-badge" data-cost-warn ${isUnsetCostLine(line) ? "" : "hidden"}>⚠️ 原価未設定（仕入原価を入力してください）</p>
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
      line.needsManualCost = Boolean(
        String(line.name || "").trim() && Number(line.unitPrice) > 0 && !line.staffCostOnly
      );
    } else {
      line.costPrice = money(raw);
      line.needsManualCost = false;
    }
  }
  const warn = row.querySelector("[data-cost-warn]");
  if (warn) warn.hidden = !isUnsetCostLine(line);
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
  return "🔴";
}

/** 社内モニターの数字だけを描き直す */
export function renderStaffMarginV1(summary) {
  const summaryEl = $("internal-margin-summary");
  const linesEl = $("internal-margin-lines");
  if (!summaryEl || !linesEl || isCustomerCostSurface()) return;
  const quiet = summary.quoteExTax <= 0;
  const provisional = Number(summary.unsetCostCount) > 0;
  const band = quiet
    ? { id: "idle", label: "明細を入れると粗利率を出します" }
    : provisional
      ? { id: "unset", label: "原価未設定あり・利益率は未確定" }
      : summary.band;
  summaryEl.innerHTML = `
    <div class="margin-band margin-band-${band.id}">
      ${quiet ? "" : bandMark(band)} ${escapeHtml(band.label)}
      ${quiet || provisional ? "" : `<strong>${summary.grossProfitRate}%</strong>`}
    </div>
    <div class="margin-metrics">
      <div><span>お客様見積（税抜）</span><strong>${yen(summary.quoteExTax)}</strong></div>
      <div><span>お客様見積（税込）</span><strong>${yen(summary.quoteInTax)}</strong></div>
      <div><span>資材・機器原価合計</span><strong>${yen(summary.materialCost)}</strong></div>
      <div><span>人工・施工原価</span><strong>${yen(summary.laborCost)}</strong></div>
      <div><span>諸経費</span><strong>${yen(summary.expenseCost)}</strong></div>
      <div><span>総工事原価</span><strong>${yen(summary.totalJobCost)}</strong></div>
      <div><span>手残り粗利額</span><strong>${provisional ? "未確定" : yen(summary.grossProfit)}</strong></div>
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
          const thin = row.band.id === "thin" ? " is-thin" : "";
          return `<div class="margin-line-row${thin}" role="row">
            <span>${escapeHtml(row.label)}</span>
            <span>${yen(row.materialAmount)}</span>
            <span>${escapeHtml(row.recommendedVendor || "—")}</span>
            <span>${row.unsetCost ? "⚠️ 原価未設定" : `${yen(row.lineProfit)}（${row.lineRate}%）`}</span>
          </div>`;
        })
        .join("")}
    </div>
  `;
}

function statusText(data) {
  if (!data) return "";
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
export function mountEstimateCostToolsV1({ getToken, toast, onAddLine, onRecalc }) {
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
      toast(data.source === "sheet" ? "単価マスターを更新しました" : statusText(data));
      renderCategories();
      refreshList();
    } catch (error) {
      toast(error.message || "同期に失敗しました");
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
