/**
 * 社内の現調略語。変換と辞書の編集。
 * お客様画面では呼ばない。帳票にも出さない。
 * 見積へ渡す品名は正式名称だけにする。
 */

const API = "/api/master/abbreviations";

export const SURVEY_ABBR_ESTIMATE_KEY = "tisly.surveyAbbrEstimate.v1";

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

function authHeaders(token) {
  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: token ? `Bearer ${token}` : "",
  };
}

async function readJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || "略語辞書を処理できません");
    error.status = res.status;
    throw error;
  }
  return data;
}

export async function convertSurveyAbbreviationsV1(token, text) {
  const res = await fetch(`${API}/convert`, {
    method: "POST",
    cache: "no-store",
    headers: authHeaders(token),
    body: JSON.stringify({ text: String(text ?? "") }),
  });
  return readJson(res);
}

async function listRules(token) {
  const res = await fetch(API, {
    cache: "no-store",
    headers: authHeaders(token),
  });
  const data = await readJson(res);
  return Array.isArray(data.rules) ? data.rules : [];
}

async function saveRule(token, rule, id) {
  const res = await fetch(id ? `${API}/${encodeURIComponent(id)}` : API, {
    method: id ? "PATCH" : "POST",
    cache: "no-store",
    headers: authHeaders(token),
    body: JSON.stringify(rule),
  });
  return readJson(res);
}

async function removeRule(token, id) {
  const res = await fetch(`${API}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    cache: "no-store",
    headers: authHeaders(token),
  });
  return readJson(res);
}

function splitTriggers(value) {
  return String(value ?? "")
    .split(/[,、，]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function rulePayloadFromForm() {
  return {
    triggers: splitTriggers($("abbr-triggers")?.value),
    formalName: $("abbr-formal")?.value?.trim() || "",
    defaultUnit: $("abbr-unit")?.value?.trim() || "式",
    masterKeyword: $("abbr-keyword")?.value?.trim() || "",
  };
}

function fillRuleForm(rule) {
  if ($("abbr-triggers")) {
    $("abbr-triggers").value = (rule?.triggers || []).join(", ");
  }
  if ($("abbr-formal")) $("abbr-formal").value = rule?.formalName || "";
  if ($("abbr-unit")) $("abbr-unit").value = rule?.defaultUnit || "式";
  if ($("abbr-keyword")) $("abbr-keyword").value = rule?.masterKeyword || "";
}

function renderRuleCards(rules, editingId) {
  const host = $("abbr-rule-list");
  if (!host) return;
  if (!rules.length) {
    host.innerHTML = '<p class="section-hint">まだ略語がありません</p>';
    return;
  }
  host.innerHTML = rules
    .map(
      (rule) => `<article class="abbr-rule-card${
        rule.id === editingId ? " is-on" : ""
      }" data-rule-id="${escapeHtml(rule.id)}">
        <strong>${escapeHtml((rule.triggers || []).join(" / "))}</strong>
        <span>${escapeHtml(rule.formalName)}</span>
        <small>単位 ${escapeHtml(rule.defaultUnit || "式")}</small>
        <button type="button" class="abbr-secondary" data-edit-rule="${escapeHtml(rule.id)}">この略語を編集</button>
      </article>`
    )
    .join("");
}

/**
 * 現調メモの変換、戻す、辞書、見積へ渡す。
 * メモ本文以外の現調データは書き換えない。
 */
export function mountSurveyAbbreviationToolsV1({
  getToken,
  getMemo,
  setMemo,
  persistMemo,
  toast,
  getHandoff,
  navigate,
}) {
  const convertButton = $("btn-abbr-convert");
  const undoButton = $("btn-abbr-undo");
  const dictButton = $("btn-abbr-dict");
  const estimateButton = $("btn-abbr-to-estimate");
  if (!convertButton) return;
  let undoText = null;
  let editingId = "";
  let rules = [];

  const status = (message) => {
    const el = $("abbr-convert-status");
    if (el) el.textContent = message || "";
  };
  const preview = (message) => {
    const el = $("abbr-convert-preview");
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("hidden", !message);
  };

  function setEditing(id) {
    editingId = id || "";
    const save = $("btn-abbr-save");
    const remove = $("btn-abbr-delete");
    if (save) save.textContent = editingId ? "この略語を更新" : "略語を追加";
    remove?.classList.toggle("hidden", !editingId);
  }

  async function refreshRules() {
    rules = await listRules(getToken());
    renderRuleCards(rules, editingId);
  }

  convertButton.addEventListener("click", async () => {
    const before = getMemo();
    convertButton.disabled = true;
    try {
      const result = await convertSurveyAbbreviationsV1(getToken(), before);
      if (!result.lines?.length) {
        status("変換できる略語がありませんでした");
        preview("");
        return;
      }
      if (result.text !== before) {
        undoText = before;
        setMemo(result.text);
        undoButton?.classList.remove("hidden");
        await persistMemo?.();
      }
      preview(result.text);
      status(`${result.lines.length}件を正式名称にしました`);
    } catch (error) {
      toast?.(error.message || "変換に失敗しました");
    } finally {
      convertButton.disabled = false;
    }
  });

  undoButton?.addEventListener("click", async () => {
    if (undoText == null) return;
    const previous = undoText;
    undoText = null;
    setMemo(previous);
    undoButton.classList.add("hidden");
    preview("");
    status("変換前のメモに戻しました");
    try {
      await persistMemo?.();
    } catch (error) {
      toast?.(error.message || "メモを戻せませんでした");
    }
  });

  dictButton?.addEventListener("click", async () => {
    $("abbr-dict-modal")?.classList.remove("hidden");
    try {
      await refreshRules();
    } catch (error) {
      toast?.(error.message || "辞書を取得できません");
    }
  });

  $("btn-abbr-dict-close")?.addEventListener("click", () => {
    $("abbr-dict-modal")?.classList.add("hidden");
  });
  $("abbr-dict-modal")?.addEventListener("click", (event) => {
    if (event.target === $("abbr-dict-modal")) {
      $("abbr-dict-modal").classList.add("hidden");
    }
  });

  $("abbr-rule-list")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-edit-rule]");
    if (!button) return;
    const rule = rules.find((item) => item.id === button.dataset.editRule);
    if (!rule) return;
    setEditing(rule.id);
    fillRuleForm(rule);
    renderRuleCards(rules, editingId);
  });

  $("btn-abbr-save")?.addEventListener("click", async () => {
    const button = $("btn-abbr-save");
    if (button) button.disabled = true;
    try {
      await saveRule(getToken(), rulePayloadFromForm(), editingId);
      setEditing("");
      fillRuleForm(null);
      await refreshRules();
      toast?.("略語を保存しました");
    } catch (error) {
      toast?.(error.message || "略語を保存できません");
    } finally {
      if (button) button.disabled = false;
    }
  });

  $("btn-abbr-delete")?.addEventListener("click", async () => {
    if (!editingId) return;
    const button = $("btn-abbr-delete");
    if (button) button.disabled = true;
    try {
      await removeRule(getToken(), editingId);
      setEditing("");
      fillRuleForm(null);
      await refreshRules();
      toast?.("略語を削除しました");
    } catch (error) {
      toast?.(error.message || "略語を削除できません");
    } finally {
      if (button) button.disabled = false;
    }
  });

  $("btn-abbr-cancel-edit")?.addEventListener("click", () => {
    setEditing("");
    fillRuleForm(null);
    renderRuleCards(rules, "");
  });

  estimateButton?.addEventListener("click", async () => {
    estimateButton.disabled = true;
    try {
      const before = getMemo();
      const result = await convertSurveyAbbreviationsV1(getToken(), before);
      if (!result.lines?.length) {
        toast?.("変換できる略語がありませんでした");
        return;
      }
      if (result.text !== before) {
        undoText = before;
        setMemo(result.text);
        undoButton?.classList.remove("hidden");
        preview(result.text);
        await persistMemo?.();
      }
      const handoff = getHandoff?.() || {};
      sessionStorage.setItem(
        SURVEY_ABBR_ESTIMATE_KEY,
        JSON.stringify({
          addressee: handoff.addressee || "お客様",
          subject: handoff.subject || "現調部材見積",
          workLocation: handoff.workLocation || "",
          staffName: handoff.staffName || "",
          lines: result.lines.map((line) => ({
            name: line.name,
            quantity: line.quantity,
            unit: line.unit,
            masterKeyword: line.masterKeyword || "",
            costQuery: line.costQuery || line.name,
          })),
        })
      );
      navigate?.("/estimate-v1?surveyAbbr=1");
    } catch (error) {
      toast?.(error.message || "見積へ渡せませんでした");
    } finally {
      estimateButton.disabled = false;
    }
  });
}

/**
 * 見積明細の上から、現調メモを変換して足す。
 * いまある明細は消さず、末尾へ追加する。
 */
export function mountEstimateAbbreviationPasteV1({ getToken, toast, onApply }) {
  const openButton = $("btn-abbr-paste-lines");
  if (!openButton) return;
  const modal = $("abbr-paste-modal");
  openButton.addEventListener("click", () => {
    modal?.classList.remove("hidden");
    $("abbr-paste-text")?.focus();
  });
  $("btn-abbr-paste-close")?.addEventListener("click", () => {
    modal?.classList.add("hidden");
  });
  modal?.addEventListener("click", (event) => {
    if (event.target === modal) modal.classList.add("hidden");
  });
  $("btn-abbr-paste-apply")?.addEventListener("click", async () => {
    const button = $("btn-abbr-paste-apply");
    const text = $("abbr-paste-text")?.value || "";
    if (button) button.disabled = true;
    try {
      const result = await convertSurveyAbbreviationsV1(getToken(), text);
      const previewEl = $("abbr-paste-preview");
      if (previewEl) previewEl.textContent = result.text || "";
      if (!result.lines?.length) {
        toast?.("変換できる略語がありませんでした");
        return;
      }
      await onApply?.(result);
      modal?.classList.add("hidden");
    } catch (error) {
      toast?.(error.message || "明細へ追加できません");
    } finally {
      if (button) button.disabled = false;
    }
  });
}
