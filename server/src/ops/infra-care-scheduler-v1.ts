/**
 * 毎日の世代バックアップと
 * SSL 期限チェック。
 * 死活監視の 15 秒ループには
 * 入れず、別タイマーで回す。
 */

import { sendWebPush } from "../notification/channels/web-push.js";
import {
  readInfraCareStatusV1,
  writeInfraCareStatusV1,
} from "./infra-care-status-v1.js";
import {
  jstDateKeyV1,
  persistentBackupDueV1,
  runPersistentGenerationBackupV1,
} from "./persistent-generation-backup-v1.js";
import {
  readTlsCertNotAfterV1,
  sslDaysRemainingV1,
  sslNeedsCriticalAlertV1,
  SSL_WATCH_HOST_V1,
} from "./ssl-cert-expiry-watch-v1.js";

let started = false;
let busy = false;

export function infraCareJobsEnabledV1(): boolean {
  if (process.env.NODE_ENV === "test") return false;
  if (process.env.TISLY_INFRA_CARE === "0") return false;
  return true;
}

/** SSL が 14 日以下なら社内 Push を 1 日 1 回 */
export async function notifySslExpiryIfNeededV1(input: {
  daysRemaining: number;
  notAfterIso: string;
  dateKey: string;
  lastAlertDateKey: string | null;
}): Promise<boolean> {
  if (!sslNeedsCriticalAlertV1(input.daysRemaining)) return false;
  if (input.lastAlertDateKey === input.dateKey) return false;
  const days = input.daysRemaining;
  const title =
    days < 0
      ? "【保守異常】tisly.jp の SSL 証明書が期限切れです"
      : `【保守異常】tisly.jp の SSL 証明書があと ${days} 日です`;
  const body =
    `証明書の期限は ${input.notAfterIso} です。` +
    "残り14日以下のため更新してください。";
  await sendWebPush({
    title,
    body,
    eventType: "ssl_cert_expiry",
    url: "/app/security",
    audience: "toms",
  });
  return true;
}

/** 期限を読み、状態を残し、必要なら警告する */
export async function runSslExpiryWatchOnceV1(
  now: Date = new Date(),
  readNotAfter: () => Promise<Date> = () =>
    readTlsCertNotAfterV1(SSL_WATCH_HOST_V1)
): Promise<void> {
  const dateKey = jstDateKeyV1(now);
  const current = readInfraCareStatusV1();
  if (current.sslDateKey === dateKey && current.sslCheckedAt) {
    return;
  }
  const notAfter = await readNotAfter();
  const days = sslDaysRemainingV1(notAfter.getTime(), now.getTime());
  const alert = sslNeedsCriticalAlertV1(days);
  let lastAlert = current.sslLastAlertDateKey;
  if (alert) {
    const sent = await notifySslExpiryIfNeededV1({
      daysRemaining: days,
      notAfterIso: notAfter.toISOString(),
      dateKey,
      lastAlertDateKey: current.sslLastAlertDateKey,
    });
    if (sent) lastAlert = dateKey;
  }
  writeInfraCareStatusV1({
    sslDateKey: dateKey,
    sslCheckedAt: now.toISOString(),
    sslNotAfter: notAfter.toISOString(),
    sslDaysRemaining: days,
    sslAlert: alert,
    sslLastAlertDateKey: lastAlert,
  });
}

/** 未実施の日次バックアップを 1 回行う */
export async function runDuePersistentBackupV1(
  now: Date = new Date()
): Promise<void> {
  const current = readInfraCareStatusV1();
  if (!persistentBackupDueV1(current.backupDateKey, now)) return;
  const result = await runPersistentGenerationBackupV1({ now });
  writeInfraCareStatusV1({
    backupDateKey: jstDateKeyV1(now),
    lastBackupAt: result.finishedAt,
    backupGenerationCount: result.generationCount,
    backupOk: result.ok,
  });
}

/** バックアップ判定と SSL 確認を 1 周する */
export async function runInfraCareTickV1(
  now: Date = new Date()
): Promise<void> {
  if (!infraCareJobsEnabledV1()) return;
  if (busy) return;
  busy = true;
  try {
    await runDuePersistentBackupV1(now);
  } catch (err) {
    console.warn(
      "[infra-care] backup",
      err instanceof Error ? err.message : err
    );
  }
  try {
    await runSslExpiryWatchOnceV1(now);
  } catch (err) {
    console.warn(
      "[infra-care] ssl",
      err instanceof Error ? err.message : err
    );
  } finally {
    busy = false;
  }
}

/** 起動 1 分後から 1 分間隔で判定する */
export function startInfraCareSchedulerV1(): void {
  if (started) return;
  if (!infraCareJobsEnabledV1()) return;
  started = true;
  const tick = () => {
    void runInfraCareTickV1();
  };
  setTimeout(tick, 60_000);
  setInterval(tick, 60_000);
  console.log("[infra-care] scheduler started (60s)");
}
