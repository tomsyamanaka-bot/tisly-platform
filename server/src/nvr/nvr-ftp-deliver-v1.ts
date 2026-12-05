/**
 * 検知画像を警報・履歴・Push へ足す。
 * 15秒以内の連写は呼び出し側で止める。
 */

import { v4 as uuid } from "uuid";
import { getDatabase } from "../db/database.js";
import { recordSystemLogV1 } from "../home/home-system-log-v1.js";
import { sendWebPush } from "../notification/channels/web-push.js";
import { recordNvrFtpSecurityAlarmV1 } from "../security-floor/security-floor-soc-v1.js";
import { insertCustomerNotificationV1 } from "../shared/customer/customer-notifications-v1.js";
import type { NvrFtpNotifyEventV1 } from "./nvr-ftp-ingest-v1.js";

function jstClock(iso: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(new Date(iso));
    const pick = (type: string) =>
      parts.find((part) => part.type === type)?.value || "";
    const hour = pick("hour") === "24" ? "00" : pick("hour");
    return `${hour}:${pick("minute")}:${pick("second")}`;
  } catch {
    return "";
  }
}

export async function deliverNvrFtpAlertV1(
  event: NvrFtpNotifyEventV1
): Promise<void> {
  const clock = jstClock(event.createdAt);
  const title = `${event.displayName}：カメラ検知`;
  const body = clock
    ? `H.VIEWから検知画像が届きました（${clock}）`
    : "H.VIEWから検知画像が届きました";
  try {
    recordNvrFtpSecurityAlarmV1({
      securitySiteId: event.securitySiteId,
      message: "H.VIEW 検知画像",
      imagePath: event.appPath,
      at: event.createdAt,
    });
  } catch (err) {
    console.error(
      "[nvr-ftp] alarm log",
      err instanceof Error ? err.message : err
    );
  }
  try {
    recordSystemLogV1({
      siteId: event.homeSiteId,
      category: "sensor_alert",
      message: "H.VIEW 検知画像",
      createdAt: event.createdAt,
      detail: {
        kind: "nvr_ftp",
        imagePath: event.appPath,
        snapshotId: event.id,
        customerCode: event.customerCode,
        sourceName: event.sourceName,
      },
    });
  } catch (err) {
    console.error(
      "[nvr-ftp] system log",
      err instanceof Error ? err.message : err
    );
  }
  try {
    insertCustomerNotificationV1({
      customerCode: event.customerCode,
      kind: "alert",
      severity: "danger",
      title,
      body,
      href: "/customer/security",
      propertyId: event.securitySiteId,
      imagePath: event.appPath,
      dedupeKey: `nvr-ftp:${event.id}`,
    });
  } catch (err) {
    console.error(
      "[nvr-ftp] customer notice",
      err instanceof Error ? err.message : err
    );
  }
  let pushOk = false;
  let pushError: string | null = null;
  try {
    const result = await sendWebPush({
      title,
      body,
      eventType: "home_security_nvr_ftp",
      deviceId: event.homeSiteId,
      url: "/customer/security",
      image: event.pushUrl,
      audience: "all",
      data: {
        siteId: event.securitySiteId,
        propertyId: event.securitySiteId,
        homeSiteId: event.homeSiteId,
        securitySiteId: event.securitySiteId,
        customerCode: event.customerCode,
        severity: "alarm",
        imagePath: event.appPath,
        snapshotId: event.id,
      },
    });
    pushOk = Boolean(result.success);
    pushError = result.error ?? null;
  } catch (err) {
    pushError = err instanceof Error ? err.message : String(err);
    console.error("[nvr-ftp] push", pushError);
  }
  try {
    const db = getDatabase();
    db.prepare(
      `INSERT INTO notification_logs (
        id, user_id, device_id, event_type, channel,
        title, body, payload_json, status, sent_at, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuid(),
      "home-security",
      event.homeSiteId,
      "home_security_nvr_ftp",
      "web_push",
      title,
      body,
      JSON.stringify({
        imagePath: event.appPath,
        snapshotId: event.id,
        customerCode: event.customerCode,
        securitySiteId: event.securitySiteId,
      }),
      pushOk ? "sent" : "failed",
      pushOk ? event.createdAt : null,
      pushError
    );
  } catch (err) {
    console.error(
      "[nvr-ftp] notification_logs",
      err instanceof Error ? err.message : err
    );
  }
}
