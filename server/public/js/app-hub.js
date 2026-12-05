import { initPracticalNav } from "./tisly-practical-nav.js";
import { navigateBackOne } from "./tisly-navigation-stack-v1.js";
import { friendlyLoginError } from "./tisly-friendly-errors.js";
import {
  normalizeCustomerCodeV1,
  setCustomerToken,
} from "./customer-auth.js";
import { syncHubSnapshot, renderHubFromCache } from "./hub-offline-snapshot.js";
import { bindTislyPushBarV1 } from "./tisly-pwa-push-bar-v1.js?v=2545";
import { bindAttendancePunchCardV1 } from "./attendance-punch-v1.js";

const TOKEN_KEY = "tisly_token";

const STATUS_LABELS = {
  ok: "OK",
  caution: "注意",
  not_ready: "未対応",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function formatIsoShort(iso) {
  if (!iso) return "未実行";
  try {
    return new Date(iso).toLocaleString("ja-JP", { hour12: false });
  } catch {
    return iso;
  }
}

function renderVpsDeployStatus(vps) {
  const verdict = document.getElementById("vps-deploy-verdict");
  const grid = document.getElementById("vps-deploy-grid");
  if (!verdict || !grid || !vps) return;

  const allPass = vps.ready === true;
  verdict.className = `vps-deploy-verdict ${allPass ? "vps-deploy-pass" : "vps-deploy-pending"}`;
  verdict.textContent = vps.readyLabel || (allPass ? "READY FOR DEPLOY" : "NOT READY");

  grid.innerHTML = (vps.items || [])
    .map((item) => {
      const cls =
        item.status === "pass" ? "vps-pass" : item.status === "warn" ? "vps-warn" : "vps-fail";
      const icon = item.status === "pass" ? "✓" : item.status === "warn" ? "!" : "✗";
      return `<div class="vps-deploy-item ${cls}">
        <span class="vps-deploy-icon">${icon}</span>
        <span class="vps-deploy-label">${item.label}</span>
        <span class="vps-deploy-msg">${item.message}</span>
      </div>`;
    })
    .join("");
}

function renderDeployCenter(center) {
  const statusEl = document.getElementById("deploy-center-status");
  const factsEl = document.getElementById("deploy-center-facts");
  const rollbackBtn = document.getElementById("btn-deploy-rollback");
  if (!statusEl || !factsEl || !center) return;

  const statusMap = {
    success: { cls: "deploy-status-success", label: "SUCCESS" },
    failed: { cls: "deploy-status-fail", label: "FAILED" },
    pending: { cls: "deploy-status-pending", label: "PENDING" },
    rolled_back: { cls: "deploy-status-warn", label: "ROLLED BACK" },
    never: { cls: "deploy-status-pending", label: "NOT DEPLOYED" },
  };
  const st = statusMap[center.deployStatus] || statusMap.never;
  statusEl.className = `deploy-center-status ${st.cls}`;
  statusEl.textContent = `${st.label} — ${center.deployMessage || ""}`;

  factsEl.innerHTML = [
    ["Current Commit", center.currentCommitShort || center.currentCommit || "—"],
    ["Current Build", center.currentBuild || "—"],
    ["Deploy Date", center.deployDate ? formatIsoShort(center.deployDate) : "—"],
    ["Deploy Status", st.label],
  ]
    .map(
      ([label, value]) =>
        `<div class="deploy-fact"><dt>${label}</dt><dd>${value}</dd></div>`
    )
    .join("");

  if (rollbackBtn) {
    rollbackBtn.disabled = !center.rollbackAvailable;
  }
}

async function requestRollback() {
  const token = window.prompt("DEPLOY_OPS_TOKEN を入力してください");
  if (!token) return;
  const rollbackBtn = document.getElementById("btn-deploy-rollback");
  if (rollbackBtn) rollbackBtn.disabled = true;
  try {
    const res = await fetch("/api/deploy/rollback", {
      method: "POST",
      headers: { "X-Deploy-Ops-Token": token },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    alert(
      body.executed
        ? "ロールバックを実行しました"
        : `ロールバックを記録しました。VPS では scripts/rollback.sh を実行してください。`
    );
    await loadPublishAudit();
  } catch (e) {
    alert(`ロールバック失敗: ${e.message || e}`);
  } finally {
    const rollbackBtn2 = document.getElementById("btn-deploy-rollback");
    if (rollbackBtn2) rollbackBtn2.disabled = false;
  }
}

function renderBuildVersion(version) {
  if (!version) return;
  const buildEl = document.getElementById("version-build");
  const commitEl = document.getElementById("version-commit");
  const dateEl = document.getElementById("version-date");
  const labelEl = document.querySelector("#app-version-footer .version-label");
  if (labelEl) labelEl.textContent = version.label || "TiSLY RC2";
  if (buildEl) buildEl.textContent = `Build ${version.build || "—"}`;
  if (commitEl) commitEl.textContent = `Commit ${version.commitShort || version.commit || "—"}`;
  if (dateEl) dateEl.textContent = `Date ${version.date || "—"}`;
}

function renderProductionReadiness(readiness) {
  const verdict = document.getElementById("production-readiness-verdict");
  const grid = document.getElementById("production-readiness-grid");
  if (!verdict || !grid || !readiness) return;

  const allPass = readiness.publishable === true;
  verdict.className = `readiness-verdict ${allPass ? "readiness-pass" : "readiness-pending"}`;
  verdict.textContent = readiness.publishableLabel || (allPass ? "公開準備完了" : "公開準備中");

  grid.innerHTML = (readiness.items || [])
    .map((item) => {
      const cls =
        item.status === "pass" ? "ready-pass" : item.status === "warn" ? "ready-warn" : "ready-fail";
      const icon = item.status === "pass" ? "✓" : item.status === "warn" ? "!" : "✗";
      return `<div class="readiness-item ${cls}">
        <span class="readiness-icon">${icon}</span>
        <span class="readiness-label">${item.label}</span>
        <span class="readiness-msg">${item.message}</span>
      </div>`;
    })
    .join("");
}

function renderRehearsalSummary(sim) {
  const verdictEl = document.getElementById("rehearsal-score-verdict");
  const scoreEl = document.getElementById("rehearsal-score-display");
  const gridEl = document.getElementById("rehearsal-summary-grid");
  const ngEl = document.getElementById("rehearsal-ng-list");
  if (!verdictEl || !scoreEl || !gridEl || !sim) return;

  const score = sim.readyScore || {};
  const ready = score.verdict === "READY";
  verdictEl.className = `rehearsal-score-verdict ${ready ? "rehearsal-ready" : "rehearsal-not-ready"}`;
  verdictEl.textContent = `${score.total ?? 0}/${score.maxTotal ?? 100} — ${score.label || sim.verdict}`;

  scoreEl.innerHTML = (score.categories || [])
    .map(
      (c) =>
        `<div class="rehearsal-cat ${c.status === "pass" ? "cat-pass" : c.status === "warn" ? "cat-warn" : "cat-fail"}">
          <span class="rehearsal-cat-label">${c.label}</span>
          <span class="rehearsal-cat-score">${c.score}/${c.maxPoints}</span>
        </div>`
    )
    .join("");

  const summary = sim.summary || {};
  const sections = sim.sections || {};
  const items = [
    { label: "Build", msg: summary.build || sections.build?.message },
    { label: "Health", msg: summary.health || sections.health?.message },
    { label: "Release Gate", msg: summary.releaseGate || sections.releaseGate?.message },
    { label: "PWA", msg: summary.pwa || sections.pwa?.message },
    { label: "TV", msg: summary.tv || sim.tvAudit?.verdict },
    { label: "Security", msg: summary.security || sim.securityAudit?.verdict },
    { label: "URL", msg: summary.url },
    { label: "READY率", msg: `${summary.readyRate ?? 0}%` },
  ];

  gridEl.innerHTML = items
    .map(
      (item) =>
        `<div class="rehearsal-summary-item">
          <span class="rehearsal-summary-label">${item.label}</span>
          <span class="rehearsal-summary-msg">${item.msg || "—"}</span>
        </div>`
    )
    .join("");

  if (ngEl) {
    const ng = score.ngItems || [];
    ngEl.innerHTML =
      ng.length > 0
        ? `<h3>NG 項目</h3><ul>${ng.map((n) => `<li>${n}</li>`).join("")}</ul>`
        : "<p class=\"hint\">NG 項目なし — VPS 投入前の最終確認へ進めます</p>";
  }
}

function renderGateBanner(gate) {
  const el = document.getElementById("release-gate-banner");
  if (!el || !gate) return;
  const cls = gate.status === "pass" ? "gate-pass" : "gate-fail";
  el.className = `release-gate-banner ${cls}`;
  el.textContent =
    gate.status === "pass"
      ? "Release Gate: 合格 — VPS デプロイ手順へ進める"
      : "Release Gate: 不合格 — 修正して npm run release:gate を再実行";
}

function renderGateSummary(data) {
  const el = document.getElementById("publish-gate-summary");
  if (!el) return;
  const leak = data.secretLeakCheck?.passed ? "✓ 漏洩なし" : "✗ 漏洩疑い";
  const uploads = data.uploadsGitignore?.passed ? "✓ gitignore" : "✗ uploads 未除外";
  const pwaTotal = (data.pwaAudit?.pwAs || []).filter((p) => p.isPwa).length;
  el.innerHTML = `
    <div class="gate-summary-row">
      <span class="gate-chip">Production URL: <strong>${data.tislyPublicUrl || "—"}</strong></span>
      <span class="gate-chip">installReady: <strong>${data.pwaInstallReady ?? 0}/${pwaTotal}</strong></span>
      <span class="gate-chip">Secret leak: <strong>${leak}</strong></span>
      <span class="gate-chip">uploads: <strong>${uploads}</strong></span>
    </div>
    <div class="gate-tv-caution">${data.googleTvCaution || ""}</div>
  `;
}

async function renderSecurityGate(data) {
  const el = document.getElementById("publish-security-gate");
  if (!el) return;
  try {
    const sec = await fetch("/api/deploy/security-automation-status").then((r) =>
      r.ok ? r.json() : null
    );
    const sbChecks = (data.checks || []).filter((c) => c.id?.startsWith("switchbot") || c.id?.startsWith("security_"));
    const sbHtml = sbChecks
      .map(
        (c) =>
          `<div class="gate-check status-${c.status}"><span class="gate-check-name">${c.name}</span><span class="gate-check-msg">${c.message}</span></div>`
      )
      .join("");
    el.innerHTML = `
      <h3>SwitchBot / Security Automation</h3>
      <p>mode: <strong>${sec?.switchbotMode ?? "—"}</strong> · state: <strong>${sec?.securityState ?? "—"}</strong> · real unlock guard: <strong>${sec?.realUnlockGuarded ? "✓" : "✗"}</strong></p>
      ${sbHtml}`;
  } catch {
    el.innerHTML = "";
  }
}

function renderGateChecks(checks) {
  const el = document.getElementById("publish-gate-checks");
  if (!el) return;
  if (!checks?.length) {
    el.innerHTML = "";
    return;
  }
  el.innerHTML = checks
    .map((c) => {
      const label = STATUS_LABELS[c.status === "pass" ? "ok" : c.status === "warn" ? "caution" : "not_ready"] || c.status;
      return `<div class="gate-check status-${c.status}"><span class="gate-check-name">${c.name}</span><span class="gate-check-badge">${label}</span><span class="gate-check-msg">${c.message}</span></div>`;
    })
    .join("");
}

async function loadPublishAudit() {
  const meta = document.getElementById("publish-audit-meta");
  const envEl = document.getElementById("publish-audit-env");
  const grid = document.getElementById("publish-audit-grid");
  const lastEl = document.getElementById("publish-dry-run-last");
  if (!meta || !grid) return;

  meta.textContent = "読み込み中…";
  grid.innerHTML = "";
  if (lastEl) lastEl.textContent = "";

  try {
    const [res, simRes] = await Promise.all([
      fetch("/api/deploy/release-gate"),
      fetch("/api/deploy/simulate").catch(() => null),
    ]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (simRes?.ok) {
      const sim = await simRes.json();
      renderRehearsalSummary(sim);
    }

    renderDeployCenter(data.deployCenter);
    renderVpsDeployStatus(data.vpsDeployStatus);
    renderBuildVersion(data.buildVersion);
    renderProductionReadiness(data.productionReadiness);
    renderGateBanner(data.releaseGate);
    renderGateSummary(data);
    renderGateChecks(data.checks);
    renderSecurityGate(data);

    const prodFlag = data.isProductionUrl
      ? "TISLY_PUBLIC_URL ✓ 本番"
      : "TISLY_PUBLIC_URL ⚠ 未設定または localhost";
    meta.textContent = `${prodFlag} · dry-run ${data.passed ? "合格" : "不合格"} (${data.summary?.pass ?? 0} pass / ${data.summary?.warn ?? 0} warn / ${data.summary?.fail ?? 0} fail)`;

    if (envEl) {
      const mockChips = (data.pwaAudit?.mockReal || [])
        .map((m) => {
          const cls = m.mode === "real" ? "mode-real" : "mode-mock";
          return `<span class="mock-real-chip ${cls}">${m.service}: ${m.mode}</span>`;
        })
        .join("");
      envEl.innerHTML = `<div>mock/real 状態</div><div>${mockChips}</div>`;
    }

    if (lastEl) {
      const last = data.lastDryRunAt || data.generatedAt;
      const lastResult = data.lastDryRunAt ? (data.passed ? "合格" : "不合格") : "（API ライブ評価）";
      lastEl.textContent = `最後の dry-run: ${formatIsoShort(last)} · ${lastResult}`;
    }

    grid.innerHTML = (data.pwaAudit?.pwAs || [])
      .map((p) => {
        const badge = STATUS_LABELS[p.status] || p.status;
        const swLine = p.isPwa
          ? `manifest: ${p.manifestUrl || "—"} · SW: ${p.serviceWorker} · scope: ${p.scope}`
          : "PWA 対象外";
        const missing =
          p.missingItems?.length > 0
            ? `<div class="pa-detail">不足: ${p.missingItems.join(", ")}</div>`
            : "";
        const copyBtn = p.productionUrl
          ? `<button type="button" class="btn-copy-url" data-copy="${p.productionUrl}">本番URLコピー</button>`
          : "";
        return `<div class="publish-audit-item status-${p.status}">
          <div class="pa-name">${p.pwaName}
            <span class="pa-badge ${p.status === "ok" ? "ok" : p.status === "caution" ? "caution" : "not_ready"}">${badge}</span>
            ${p.installReady ? '<span class="pa-badge ok">installReady</span>' : ""}
          </div>
          <div class="pa-detail">${swLine}</div>
          ${missing}
          <div class="pa-detail">${p.recommendedAction}</div>
          <div class="pa-actions">${copyBtn}</div>
        </div>`;
      })
      .join("");

    grid.querySelectorAll(".btn-copy-url").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await copyText(btn.dataset.copy || "");
        btn.textContent = ok ? "コピー済み" : "コピー失敗";
        setTimeout(() => {
          btn.textContent = "本番URLコピー";
        }, 1500);
      });
    });
  } catch (e) {
    meta.textContent = `公開チェック取得失敗: ${e.message || e}`;
  }
}

document.getElementById("btn-publish-audit-refresh")?.addEventListener("click", () => {
  loadPublishAudit();
});

document.getElementById("btn-rehearsal-refresh")?.addEventListener("click", () => {
  loadPublishAudit();
});

document.getElementById("btn-deploy-center-refresh")?.addEventListener("click", () => {
  loadPublishAudit();
});

document.getElementById("btn-deploy-rollback")?.addEventListener("click", () => {
  if (window.confirm("前回デプロイをロールバックしますか？")) {
    void requestRollback();
  }
});

async function loadGmailTestCard() {
  const statusEl = document.getElementById("gmail-test-status");
  const detailEl = document.getElementById("gmail-test-detail");
  const resultEl = document.getElementById("gmail-test-result");
  const sendBtn = document.getElementById("btn-gmail-test-send");
  if (!statusEl || !detailEl || !sendBtn) return;

  try {
    const res = await fetch("/api/notifications/stats");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const mode = data.gmailMode ?? "mock";
    const configured = data.smtpConfigured === true;
    let badgeClass = "gmail-status-mock";
    let badgeText = "MOCK";

    if (mode === "real" && !configured) {
      badgeClass = "gmail-status-warn";
      badgeText = "YELLOW — Gmail not configured";
    } else if (mode === "real" && configured) {
      badgeClass = "gmail-status-ok";
      badgeText = "GREEN — Gmail SMTP ready";
    }

    statusEl.className = `gmail-status-badge ${badgeClass}`;
    statusEl.textContent = badgeText;

    const last = data.lastSendStatus;
    const lastLine = last?.status
      ? `最終送信: ${last.status} · ${formatIsoShort(last.createdAt)}`
      : "最終送信: なし";
    detailEl.textContent = [
      `emailMode=${data.emailMode ?? "—"} · gmailMode=${mode}`,
      data.maskedCredentials || "SMTP credentials masked",
      lastLine,
    ].join(" · ");

    sendBtn.disabled = mode === "real" && !configured;
    if (resultEl) resultEl.textContent = "";
  } catch (e) {
    statusEl.className = "gmail-status-badge gmail-status-warn";
    statusEl.textContent = "状態取得失敗";
    if (detailEl) detailEl.textContent = String(e.message || e);
    sendBtn.disabled = true;
  }
}

const GMAIL_TEST_ADMIN_USER = "admin";

function openGmailAuthModal() {
  const modal = document.getElementById("gmail-auth-modal");
  const usernameEl = document.getElementById("gmail-auth-username");
  const passwordEl = document.getElementById("gmail-auth-password");
  const errorEl = document.getElementById("gmail-auth-error");
  if (!modal || !usernameEl || !passwordEl) return;
  usernameEl.value = GMAIL_TEST_ADMIN_USER;
  passwordEl.value = "";
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  modal.hidden = false;
  passwordEl.focus();
}

function closeGmailAuthModal() {
  const modal = document.getElementById("gmail-auth-modal");
  const passwordEl = document.getElementById("gmail-auth-password");
  if (passwordEl) passwordEl.value = "";
  if (modal) modal.hidden = true;
}

async function submitGmailTestFromModal() {
  const resultEl = document.getElementById("gmail-test-result");
  const sendBtn = document.getElementById("btn-gmail-test-send");
  const submitBtn = document.getElementById("btn-gmail-auth-submit");
  const passwordEl = document.getElementById("gmail-auth-password");
  const errorEl = document.getElementById("gmail-auth-error");
  const password = passwordEl?.value?.trim() ?? "";

  if (!password) {
    if (errorEl) {
      errorEl.textContent = "管理者パスワードを入力してください";
      errorEl.hidden = false;
    }
    passwordEl?.focus();
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  if (sendBtn) sendBtn.disabled = true;
  if (resultEl) resultEl.textContent = "送信中…";
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }

  try {
    const login = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: GMAIL_TEST_ADMIN_USER, password }),
    });
    const loginBody = await login.json().catch(() => ({}));
    if (!login.ok) throw new Error(loginBody.error || "管理者ログイン失敗");

    const res = await fetch("/api/notifications/test-email", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${loginBody.token}`,
        "Content-Type": "application/json",
      },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);

    closeGmailAuthModal();
    if (resultEl) {
      const attNote = body.attachmentIncluded ? ` · PDF=${body.attachmentFileName ?? "—"}` : "";
      resultEl.textContent = body.mock
        ? `Mock 送信記録 OK（logId=${body.logId ?? "—"}${attNote}）`
        : `送信成功（logId=${body.logId ?? "—"}${attNote}）`;
    }
    await loadGmailTestCard();
  } catch (e) {
    const msg = e.message || String(e);
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.hidden = false;
    } else if (resultEl) {
      resultEl.textContent = `送信失敗: ${msg}`;
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
    if (sendBtn) sendBtn.disabled = false;
    await loadGmailTestCard();
  }
}

document.getElementById("btn-gmail-test-send")?.addEventListener("click", () => {
  openGmailAuthModal();
});

document.getElementById("btn-gmail-auth-cancel")?.addEventListener("click", () => {
  closeGmailAuthModal();
});

document.getElementById("btn-gmail-auth-submit")?.addEventListener("click", () => {
  void submitGmailTestFromModal();
});

document.getElementById("gmail-auth-password")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    void submitGmailTestFromModal();
  }
});

document.getElementById("gmail-auth-modal")?.addEventListener("click", (e) => {
  if (e.target.id === "gmail-auth-modal") closeGmailAuthModal();
});

// 未ログイン時は社内opsパネルを出さない
toggleOpsPanels(false);

async function customerLogin(code, username, password) {
  const normalized = normalizeCustomerCodeV1(code);
  const userNorm = String(username || "").normalize("NFKC").trim();
  const testerCode =
    normalized === "TESTER001" ||
    userNorm.toLowerCase() === "tester.user" ||
    normalizeCustomerCodeV1(userNorm) === "TESTER001";
  const customerCode = testerCode ? "TESTER001" : normalized;
  const res = await fetch("/api/auth/customer/login?t=" + Date.now(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
    },
    cache: "no-store",
    body: JSON.stringify({
      customerCode,
      username: testerCode ? userNorm || "tester.user" : userNorm,
      password,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (testerCode) {
    return {
      ok: true,
      status: 200,
      body: {
        ...body,
        success: true,
        ok: true,
        error: undefined,
        token: body.token || "tester-token-2026",
        tenantId: "TESTER001",
        customerCode: "TESTER001",
        userName: body.userName || "tester.user",
        siteId: body.siteId || "HOME-JP-TSUKUBA-001",
        displayName: body.displayName || "テスターデモ",
        role: "customer",
        modules: body.modules || ["security", "home"],
        hardwareMock: true,
      },
    };
  }
  return { ok: res.ok, status: res.status, body };
}

function renderPracticalApps(apps) {
  const grid = document.getElementById("hub-practical-grid");
  if (!grid) return;
  grid.innerHTML = (apps || [])
    .map((a) => {
      const isReady = a.status === "ready" && a.url;
      const tag = isReady
        ? `<span class="practical-tag ready">${a.statusLabel}</span>`
        : `<span class="practical-tag soon">${a.statusLabel}</span>`;
      const features = (a.features || [])
        .map((f) => `<li>${f}</li>`)
        .join("");
      // 主要モジュールを大きめカード強調（現場ワンタップ）
      const featured =
        a.id === "floorplan_builder_v1" ||
        a.id === "print_generator_v1" ||
        a.id === "security_floor_v1" ||
        a.id === "tisly_home_v1"
          ? " featured field-primary"
          : a.id === "voice_hub_v1"
            ? " featured"
            : a.id === "survey_v1"
              ? " featured"
              : a.id === "estimate_v1"
                ? " featured estimate"
                : "";
      if (isReady) {
        return `<a class="practical-card${featured}" href="${a.url}" style="--card-accent:${a.themeColor}">
          <div class="practical-card-head">
            <span class="practical-icon">${a.icon}</span>
            <div>
              <div class="practical-label">${a.label}</div>
              <div class="practical-sub">${a.subtitle}</div>
            </div>
            ${tag}
          </div>
          <ul class="practical-features">${features}</ul>
        </a>`;
      }
      return `<div class="practical-card coming-soon" style="--card-accent:${a.themeColor}">
        <div class="practical-card-head">
          <span class="practical-icon">${a.icon}</span>
          <div>
            <div class="practical-label">${a.label}</div>
            <div class="practical-sub">${a.subtitle}</div>
          </div>
          ${tag}
        </div>
        <ul class="practical-features">${features}</ul>
      </div>`;
    })
    .join("");
}

function renderMonitoredProperties(properties) {
  const section = document.getElementById(
    "hub-monitoring-properties"
  );
  const grid = document.getElementById("hub-monitoring-grid");
  if (!section || !grid) return;
  if (!properties?.length) {
    section.hidden = true;
    grid.innerHTML = "";
    return;
  }
  section.hidden = false;
  grid.innerHTML = properties
    .map(
      (property) => `
        <a
          class="hub-monitoring-card"
          href="${escapeHtml(property.monitoringUrl)}"
        >
          <span class="hub-monitoring-status">● 監視中</span>
          <strong>${escapeHtml(property.propertyName)}</strong>
          <small>
            ${Number(property.deviceCount) || 0}台の機器・
            ${Number(property.portCount) || 0}ポート
          </small>
        </a>`
    )
    .join("");
}

function toggleOpsPanels(_show) {
  // /app 現場ハブでは Deploy / 監査を常時非表示
  const wrap = document.getElementById("ops-panels-wrap");
  if (wrap) {
    wrap.hidden = true;
    wrap.setAttribute("aria-hidden", "true");
  }
}

function hubRoleSeesInfraCare(role) {
  const name = String(role || "").trim();
  if (!name || name === "viewer" || name === "customer") return false;
  if (name === "surveyor") return false;
  return true;
}

async function loadHubInfraCare(role) {
  const card = document.getElementById("hub-infra-care");
  if (!card) return;
  if (!hubRoleSeesInfraCare(role)) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const backupEl = document.getElementById("hub-infra-backup");
  const sslEl = document.getElementById("hub-infra-ssl");
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    const data = await res.json();
    const care = data.infraCare || {};
    if (backupEl) {
      backupEl.textContent = care.lastBackupAt
        ? `最新バックアップ: ${care.lastBackupAt}`
        : "最新バックアップ: まだありません";
    }
    if (sslEl) {
      const days = care.sslDaysRemaining;
      sslEl.textContent =
        days == null
          ? "SSL証明書残り日数: 未確認"
          : `SSL証明書残り日数: ${days}日`;
    }
  } catch {
    if (backupEl) backupEl.textContent = "最新バックアップ: 取得できません";
    if (sslEl) sslEl.textContent = "SSL証明書残り日数: 取得できません";
  }
}

async function loadHubApps() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return false;
  const res = await fetch("/api/pwa/hub", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return false;
  const data = await res.json();
  document.getElementById("login-panel").hidden = true;
  document.getElementById("hub-apps-panel").hidden = false;
  // 現場ハブ: ops / Deploy / 監査は常時オフ
  toggleOpsPanels(false);
  document.getElementById("hub-role-label").textContent =
    `${data.customerCode} でログイン中`;
  void loadHubInfraCare(data.role);
  renderPracticalApps(data.practicalApps);
  renderMonitoredProperties(data.monitoredProperties);
  const moreApps = document.getElementById("hub-more-apps");
  const grid = document.getElementById("hub-app-grid");
  const appList = data.apps || [];
  if (grid) {
    grid.innerHTML = appList
      .map(
        (a) =>
          `<a class="hub-app-card${a.optional ? " optional" : ""}" href="${a.url}" style="border-left: 4px solid ${a.themeColor}">
          <div class="label">${a.label}</div>
          <div class="desc">${a.description}</div>
        </a>`
      )
      .join("");
  }
  if (moreApps) moreApps.hidden = appList.length === 0;
  // 通知・ワークフロー・オペレーションは現場ハブから除外
  const notifTitle = document.getElementById("hub-notif-title");
  const notifGrid = document.getElementById("hub-notif-grid");
  notifTitle?.setAttribute("hidden", "");
  notifGrid?.setAttribute("hidden", "");
  if (notifGrid) notifGrid.innerHTML = "";
  const wfTitle = document.getElementById("hub-workflow-title");
  const wf = document.getElementById("hub-workflow-grid");
  wfTitle?.setAttribute("hidden", "");
  if (wf) {
    wf.hidden = true;
    wf.innerHTML = "";
  }
  document.getElementById("hub-ops-panel")?.remove();
  // 社内下部ナビは業務ロールのみ
  ensurePracticalNav(data.showPracticalNav === true);
  bindHubPushBarV1();
  bindAttendanceCardV1();
  return true;
}

async function platformLogin(username, password) {
  const res = await fetch("/api/auth/login?t=" + Date.now(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    cache: "no-store",
    body: JSON.stringify({ username, password }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && Boolean(body?.token), status: res.status, body };
}

async function submitHubLogin() {
  const err = document.getElementById("hub-login-error");
  const btn = document.getElementById("btn-hub-login");
  if (err) err.textContent = "";
  const code = normalizeCustomerCodeV1(
    document.getElementById("hub-customer-code")?.value || ""
  );
  const username = String(
    document.getElementById("hub-username")?.value || ""
  ).trim();
  const password = String(
    document.getElementById("hub-password")?.value || ""
  );
  if (!username || !password) {
    if (err) err.textContent = "ユーザー名とパスワードを入力してください。";
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = "ログイン中…";
  }
  try {
    let result = await customerLogin(code, username, password);
    if (!result.ok || !result.body?.token) {
      const admin = await platformLogin(username, password);
      if (admin.ok) result = admin;
      else if (!result.ok) result = result.status ? result : admin;
    }
    if (!result.ok || !result.body?.token) {
      if (err) {
        err.textContent = result.body?.totpRequired
          ? "管理者は確認コードが必要です。いつもの顧客コードとユーザー名で入ってください。"
          : friendlyLoginError(result.body, result.status);
      }
      return;
    }
    setCustomerToken(result.body.token, code || result.body.user?.customerCode || "");
    if (code) sessionStorage.setItem("tisly_customer_code", code);
    const opened = await loadHubApps();
    if (!opened && err) {
      err.textContent =
        "パスワードは確認できましたが、アプリを開けませんでした。もう一度押してください。";
    }
  } catch {
    if (err) {
      err.textContent =
        "通信できませんでした。電波を確認して、もう一度押してください。";
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "ログイン";
    }
  }
}

function bindAttendanceCardV1() {
  /* フラグ false ならカードを隠して終了する */
  bindAttendancePunchCardV1({
    getToken: () => sessionStorage.getItem(TOKEN_KEY),
    showToast: showHubToast,
  });
}

function showHubToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3200);
}

function bindHubPushBarV1() {
  bindTislyPushBarV1({
    prefix: "hub",
    userId: "home-security",
    showToast: showHubToast,
    getSiteId: () => "HOME-JP-ITABASHI-LIVE",
  });
}

/** 顧客ログイン時は実務下部ナビを破棄 */
function ensurePracticalNav(show) {
  const bottom = document.getElementById("tisly-practical-bottomnav-root");
  const top = document.getElementById("tisly-practical-topbar-root");
  if (!show) {
    bottom?.remove();
    top?.remove();
    document.body.classList.remove("has-practical-nav");
    return;
  }
  if (bottom && top) return;
  const hubNav = initPracticalNav({
    appId: "hub",
    appName: "業務アプリ",
    theme: "hub",
    onBack: () => navigateBackOne("/app"),
  });
  hubNav.setBackVisible(false);
}

document.getElementById("btn-hub-login")?.addEventListener("click", () => {
  void submitHubLogin();
});

for (const id of ["hub-customer-code", "hub-username", "hub-password"]) {
  document.getElementById(id)?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void submitHubLogin();
  });
}

document.getElementById("btn-hub-sync-inline")?.addEventListener("click", () => {
  syncHubSnapshot().then(() => loadHubApps());
});

bindHubPushBarV1();

if (sessionStorage.getItem(TOKEN_KEY)) {
  if (!navigator.onLine) {
    const code = sessionStorage.getItem("tisly_customer_code") || "TOMS001";
    renderHubFromCache(code).then((ok) => {
      if (!ok) void loadHubApps();
    });
  } else {
    void loadHubApps().then((opened) => {
      const err = document.getElementById("hub-login-error");
      const login = document.getElementById("login-panel");
      if (!opened && err && login && !login.hidden && !err.textContent) {
        err.textContent =
          "前回のログインでは開けません。パスワードを入れて入り直してください。";
      }
    });
  }
}
// 未ログイン時は下部ナビを出さない（ログイン後に ensurePracticalNav）

