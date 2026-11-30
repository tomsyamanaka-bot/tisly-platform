/**
 * 自動保護のバッジ。
 * 社内とお客様で文言を分ける。音は出さない。
 */

import { resolveSecuritySiteId } from "../../customer-tenant-session-v1.js";

const STAFF_BADGE =
  "🔧 要メンテナンス（連続チャタリング保護中・15分正常で自動復帰）";
const CUSTOMER_BADGE =
  "🛡️ 自動保護モード中（TOMS保守センターへ点検連携済み）";

function customerView() {
  return document.body.classList.contains("sf-customer");
}

function selectedSiteId() {
  if (customerView()) {
    return String(resolveSecuritySiteId() || "").trim();
  }
  return String(
    document.getElementById("sf-site-select")?.value || ""
  ).trim();
}

function paintHost(active, text, names) {
  const host = document.getElementById("sf-chatter-protect");
  if (!host) return;
  host.hidden = !active;
  const label = host.querySelector("[data-chatter-label]");
  const sensors = host.querySelector("[data-chatter-sensors]");
  if (label) label.textContent = active ? text : "";
  if (sensors) sensors.textContent = active ? names : "";
}

function paintInline(active, text, names) {
  document.querySelectorAll("[data-chatter-inline]").forEach((node) => {
    node.remove();
  });
  if (!active) return;
  const line = names ? `${text}（${names}）` : text;
  for (const id of ["ts-di-card", "sf-pro-di-list"]) {
    const node = document.getElementById(id);
    if (!node) continue;
    const badge = document.createElement("p");
    badge.className = customerView()
      ? "sf-chatter-badge is-customer"
      : "sf-chatter-badge is-staff";
    badge.setAttribute("data-chatter-inline", "1");
    badge.textContent = line;
    node.prepend(badge);
  }
}

async function refreshChatterProtectBadge() {
  const siteId = selectedSiteId();
  if (!siteId) {
    paintHost(false, "", "");
    paintInline(false, "", "");
    return;
  }
  let data = null;
  try {
    const res = await fetch(
      `/api/home/v1/chatter-protect?siteId=${encodeURIComponent(siteId)}`,
      { cache: "no-store", credentials: "same-origin" }
    );
    if (res.ok) data = await res.json();
  } catch {
    data = null;
  }
  const active = Boolean(data?.active);
  const text = customerView()
    ? String(data?.customerBadge || CUSTOMER_BADGE)
    : String(data?.staffBadge || STAFF_BADGE);
  const names = (data?.sensors || [])
    .map((row) => String(row?.sensorName || "").trim())
    .filter(Boolean)
    .join(" / ");
  paintHost(active, text, names);
  paintInline(active, text, names);
}

function bind() {
  document.getElementById("sf-site-select")?.addEventListener("change", () => {
    void refreshChatterProtectBadge();
  });
  window.setInterval(() => {
    void refreshChatterProtectBadge();
  }, 15000);
  void refreshChatterProtectBadge();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bind);
} else {
  bind();
}
