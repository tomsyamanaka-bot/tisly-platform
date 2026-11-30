/**
 * 画面の死活。サーバーの isHeartbeatUiOnlineV1 と同じ。
 * 上部バッジと全物件サマリーが、この11分を共有する。
 * 5分周期の隙間では、赤のオフラインにしない。
 */

/** 5分×2回に、通信の余裕60秒を足した窓 */
export const HEARTBEAT_UI_ONLINE_MS = 11 * 60 * 1000;

export const HEARTBEAT_UI_OK_LABEL = "🟢 オンライン（正常）";

export const HEARTBEAT_UI_LOST_LABEL = "🔴 オフライン（異常）";

/**
 * 最終心拍から11分未満なら正常。
 * 時刻が無い、または読めないときは異常。
 */
export function isHeartbeatUiOnline(iso, now = Date.now()) {
  if (!iso) return false;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return false;
  return now - at < HEARTBEAT_UI_ONLINE_MS;
}

/** バッジとサマリーで、同じ正常・異常の文言を返す */
export function heartbeatUiStatusLabel(online) {
  return online ? HEARTBEAT_UI_OK_LABEL : HEARTBEAT_UI_LOST_LABEL;
}
