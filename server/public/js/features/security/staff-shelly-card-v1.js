/**
 * 社内の /app では、選択中の物件ごとに
 * Shelly連携カードを必ず1枚だけ出す。
 * 本番、デモ、アーカイブ、オフラインでも隠さない。
 * お客様の /customer では枚数を0にする。
 */

/**
 * 描画する枚数。契約モジュールや通信状態は見ない。
 * 社内で物件が選ばれていれば、常に1を返す。
 */
export function staffShellyCardCountV1(input = {}) {
  const surface = String(input.surface || "staff");
  if (surface === "customer") return 0;
  const siteId = String(input.siteId || "").trim();
  if (!siteId) return 0;
  return 1;
}

function $(doc, id) {
  return doc.getElementById ? doc.getElementById(id) : null;
}

/**
 * フロアシェルや非表示の親に入っていたら、
 * 作業中通知の直下へ戻して1枚に揃える。
 */
function trapped(host) {
  let node = host.parentElement;
  while (node && node !== host.ownerDocument?.body) {
    if (node.hidden) return true;
    if (node.classList?.contains("sf-soc-shell")) return true;
    node = node.parentElement;
  }
  return false;
}

/**
 * 社内画面のカードを開き、重複があれば1枚へ戻す。
 * お客様画面ではホストごと隠す。
 */
export function pinStaffShellyCard(doc = document) {
  const body = doc.body;
  const host = $(doc, "sf-shelly-host");
  if (!host || !body) return 0;
  if (body.classList?.contains("sf-customer")) {
    host.hidden = true;
    return 0;
  }
  const extras = [...doc.querySelectorAll("#sf-shelly-host")].slice(1);
  for (const extra of extras) extra.remove();
  host.hidden = false;
  host.removeAttribute("hidden");
  host.setAttribute("aria-hidden", "false");
  if (host.style) host.style.removeProperty("display");
  const link = $(doc, "sf-shelly-link");
  if (link) {
    link.hidden = false;
    link.removeAttribute("hidden");
    link.removeAttribute("aria-hidden");
    link.open = true;
  }
  const anchor = $(doc, "sf-staff-notify");
  const shell = doc.querySelector?.(".sf-soc-shell");
  if (trapped(host)) {
    if (anchor) anchor.insertAdjacentElement("afterend", host);
    else if (shell) shell.insertAdjacentElement("beforebegin", host);
  }
  return doc.querySelectorAll("#sf-shelly-host").length;
}
