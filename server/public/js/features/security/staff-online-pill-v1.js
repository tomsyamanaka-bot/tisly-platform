/**
 * 社内ヘッダーの接続バッジ。
 * 文言と丸の色を同じ状態にする。
 */

import {
  HEARTBEAT_UI_LOST_LABEL,
  HEARTBEAT_UI_OK_LABEL,
} from "./heartbeat-ui-online-v1.js";

/**
 * online は緑、offline は赤、
 * 未確認と注意は黄。
 */
export function staffOnlineToneV1(input) {
  if (!input || input.caution === true) return "caution";
  if (input.online === true) return "online";
  if (input.confirmed === false || input.online == null) {
    return "caution";
  }
  return "offline";
}

export function staffOnlinePillModelV1(input) {
  const tone = input?.tone || staffOnlineToneV1(input);
  if (tone === "online") {
    return {
      tone: "online",
      text: HEARTBEAT_UI_OK_LABEL,
      className: "is-online",
    };
  }
  if (tone === "caution") {
    return {
      tone: "caution",
      text: "🟡 未確認",
      className: "is-caution",
    };
  }
  return {
    tone: "offline",
    text: HEARTBEAT_UI_LOST_LABEL,
    className: "is-offline",
  };
}

/** クラスを付け替えて、緑のまま残さない。 */
export function paintStaffOnlinePill(el, input) {
  if (!el) return null;
  const model = staffOnlinePillModelV1(input);
  el.textContent = model.text;
  el.classList.remove(
    "is-online",
    "is-offline",
    "is-caution",
    "is-alert"
  );
  el.classList.add(model.className);
  return model;
}
