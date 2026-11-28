/**
 * tisly.jp の TLS 証明書期限。
 * 残り 14 日以下で社内だけへ
 * critical_maintenance を出す。
 * 秘密情報は返さない。
 */

import tls from "tls";

export const SSL_WATCH_HOST_V1 = "tisly.jp";
export const SSL_ALERT_WITHIN_DAYS_V1 = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 期限までの残日数。
 * 端数は切り捨て、過ぎていれば負。
 */
export function sslDaysRemainingV1(
  notAfterMs: number,
  nowMs: number
): number {
  return Math.floor((notAfterMs - nowMs) / DAY_MS);
}

/** 14 日以下なら保守異常として警告する */
export function sslNeedsCriticalAlertV1(daysRemaining: number): boolean {
  return (
    Number.isFinite(daysRemaining) &&
    daysRemaining <= SSL_ALERT_WITHIN_DAYS_V1
  );
}

/** ピア証明書の notAfter を読む */
export function readTlsCertNotAfterV1(
  host = SSL_WATCH_HOST_V1,
  port = 443,
  timeoutMs = 8000
): Promise<Date> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: host,
        timeout: timeoutMs,
      },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        const raw = cert?.valid_to;
        if (!raw) {
          reject(new Error("証明書の期限が読めません"));
          return;
        }
        const at = new Date(raw);
        if (Number.isNaN(at.getTime())) {
          reject(new Error("証明書の期限が不正です"));
          return;
        }
        resolve(at);
      }
    );
    socket.on("error", (err) => {
      reject(err);
    });
    socket.setTimeout(timeoutMs, () => {
      socket.destroy(new Error("TLSの確認がタイムアウトしました"));
    });
  });
}
