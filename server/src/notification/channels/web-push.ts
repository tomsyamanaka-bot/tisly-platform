import webpush from "web-push";
import { v4 as uuid } from "uuid";
import { config } from "../../config.js";
import { getDatabase } from "../../db/database.js";
import type { NotificationPayload } from "../types.js";
import type { DeliveryResult, WebPushAttemptResult } from "../types.js";
import {
  CUSTOMER_PUSH_USER_ID_V1,
  TOMS_OPS_PUSH_USER_ID_V1,
  isCustomerPushUserV1,
  isTomsOpsPushUserV1,
} from "../../home/home-board-temp-alert-v1.js";
import {
  explicitPushSiteIdV1,
  keepRisingCustomerPushRowV1,
  normalizePushScopeV1,
  pushPropertyKeysV1,
  pushRowMatchesPropertyScopeV1,
  type PushSubscriptionScopeV1,
} from "../push-property-scope-v1.js";
import {
  isStaffNotifyFocusUserV1,
  loadEnabledStaffFocusMapV1,
  readStaffNotifyFocusV1,
  saveStaffNotifyFocusV1,
} from "../staff-notify-focus-v1.js";
import { decideStaffNotifyV1 } from "../staff-notify-policy-v1.js";

let vapidConfiguredLogged = false;

function endpointTail(endpoint: string, n = 48): string {
  if (!endpoint) return "";
  return endpoint.length <= n ? endpoint : endpoint.slice(-n);
}

function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "unknown-host";
  }
}

/** HTTP ステータスを人間可読ラベルへ（ログ / API 用） */
export function webPushStatusLabel(statusCode?: number): string {
  if (statusCode == null) return "unknown";
  const known: Record<number, string> = {
    201: "201 Created",
    400: "400 Bad Request",
    401: "401 Unauthorized",
    403: "403 Forbidden",
    404: "404 Not Found",
    410: "410 Gone / Expired",
    413: "413 Payload Too Large",
    429: "429 Too Many Requests",
  };
  return known[statusCode] ?? String(statusCode);
}

function formatWebPushError(err: unknown): string {
  if (!err || typeof err !== "object") {
    return err instanceof Error ? err.message : String(err);
  }
  const e = err as {
    message?: string;
    statusCode?: number;
    body?: string | Buffer;
    endpoint?: string;
  };
  const parts: string[] = [];
  if (e.statusCode != null) parts.push(webPushStatusLabel(e.statusCode));
  if (e.message) parts.push(e.message);
  if (e.body) {
    const body =
      typeof e.body === "string"
        ? e.body
        : Buffer.isBuffer(e.body)
          ? e.body.toString("utf8")
          : String(e.body);
    if (body.trim()) parts.push(`body=${body.slice(0, 300)}`);
  }
  if (e.endpoint) parts.push(`endpoint=${e.endpoint.slice(0, 80)}`);
  return parts.length ? parts.join(" | ") : String(err);
}

function isVapidHeaderError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("vapid") ||
    m.includes("unauthorized") ||
    m.includes("jwt") ||
    m.includes("invalid authentication")
  );
}

export function configureWebPush(): void {
  if (!config.vapid.publicKey || !config.vapid.privateKey) {
    if (!vapidConfiguredLogged) {
      console.warn(
        "[web-push] VAPID keys not configured — set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY"
      );
      vapidConfiguredLogged = true;
    }
    return;
  }
  webpush.setVapidDetails(
    config.vapid.subject,
    config.vapid.publicKey,
    config.vapid.privateKey
  );
  if (!vapidConfiguredLogged) {
    console.log(
      `[web-push] VAPID configured subject=${config.vapid.subject} publicKeyLen=${config.vapid.publicKey.length}`
    );
    vapidConfiguredLogged = true;
  }
}

export function isVapidConfigured(): boolean {
  return !!(config.vapid.publicKey && config.vapid.privateKey);
}

function rowMatchesAudienceV1(
  userId: string | undefined,
  audience?: NotificationPayload["audience"]
): boolean {
  if (!audience || audience === "all") return true;
  const id = String(userId || "");
  if (audience === "toms") return isTomsOpsPushUserV1(id);
  if (audience === "customer") return isCustomerPushUserV1(id);
  return true;
}

function isKeepRisingPushTargetV1(siteId: string | null | undefined): boolean {
  return pushPropertyKeysV1(siteId).has("SEC-JP-KEEPRISING-001");
}

function pushRowIsStaffV1(
  userId: string | undefined,
  audience?: NotificationPayload["audience"]
): boolean {
  if (audience === "customer") return false;
  if (audience === "toms") return true;
  const id = String(userId || "");
  return isTomsOpsPushUserV1(id) || isStaffNotifyFocusUserV1(id);
}

function pushUserIsStaffV1(userId: string | undefined): boolean {
  const id = String(userId || "");
  if (isCustomerPushUserV1(id)) return false;
  return isTomsOpsPushUserV1(id) || isStaffNotifyFocusUserV1(id);
}

type PushTokenRowV1 = {
  id: string;
  endpoint: string;
  keys_json: string;
  user_id?: string;
  site_id?: string | null;
  property_id?: string | null;
  customer_code?: string | null;
};

function endpointClaimedByStaffV1(
  endpoint: string,
  rows: PushTokenRowV1[],
  focus: Map<string, unknown>
): boolean {
  if (rows.some((row) => pushUserIsStaffV1(row.user_id))) return true;
  return focus.has(endpoint);
}

function loadActiveWebPushRows(
  db: ReturnType<typeof getDatabase>,
  userId?: string,
  audience?: NotificationPayload["audience"],
  targetSiteId?: string
): Array<{
  id: string;
  endpoint: string;
  keys_json: string;
  staff: boolean;
}> {
  const tokenSql = `SELECT id, endpoint, keys_json, user_id, site_id, property_id, customer_code
     FROM notification_tokens
     WHERE channel = 'web_push' AND active = 1`;
  const tokens = (
    userId
      ? db.prepare(`${tokenSql} AND user_id = ?`).all(userId)
      : db.prepare(tokenSql).all()
  ) as Array<{
    id: string;
    endpoint: string;
    keys_json: string;
    user_id?: string;
    site_id?: string | null;
    property_id?: string | null;
    customer_code?: string | null;
  }>;

  let extras: Array<{
    id: string;
    endpoint: string;
    keys_json: string;
    user_id?: string;
    site_id?: string | null;
    property_id?: string | null;
    customer_code?: string | null;
  }> = [];
  try {
    const extraSql = `SELECT id, endpoint, keys_json, user_id, site_id, property_id, customer_code
       FROM pwa_subscriptions
       WHERE active = 1`;
    extras = (
      userId
        ? db.prepare(`${extraSql} AND user_id = ?`).all(userId)
        : db.prepare(extraSql).all()
    ) as Array<{
      id: string;
      endpoint: string;
      keys_json: string;
      user_id?: string;
      site_id?: string | null;
      property_id?: string | null;
      customer_code?: string | null;
    }>;
  } catch (err) {
    console.warn(
      "[web-push] pwa_subscriptions read skipped:",
      err instanceof Error ? err.message : String(err)
    );
  }

  const byEndpoint = new Map<
    string,
    { id: string; endpoint: string; keys_json: string; staff: boolean }
  >();
  const staffFocus = loadEnabledStaffFocusMapV1();
  const grouped = new Map<string, PushTokenRowV1[]>();
  for (const row of [...tokens, ...extras]) {
    if (!row?.endpoint) continue;
    const list = grouped.get(row.endpoint);
    if (list) list.push(row);
    else grouped.set(row.endpoint, [row]);
  }
  const keepRisingCustomer =
    audience === "customer" && isKeepRisingPushTargetV1(targetSiteId);
  for (const [endpoint, rows] of grouped) {
    const claimed = endpointClaimedByStaffV1(endpoint, rows, staffFocus);
    if (
      claimed &&
      rows.some((row) => isCustomerPushUserV1(String(row.user_id || "")))
    ) {
      adoptStaffPushEndpointV1(endpoint);
    }
    /* 社内端末に残った施主購読は、
       顧客向け送信でも使わない。 */
    if (audience === "customer" && claimed) continue;
    if (keepRisingCustomer && !claimed) {
      const customerRow = rows.find((row) =>
        keepRisingCustomerPushRowV1(row)
      );
      if (customerRow) {
        byEndpoint.set(endpoint, {
          id: customerRow.id,
          endpoint: customerRow.endpoint,
          keys_json: customerRow.keys_json,
          staff: false,
        });
        continue;
      }
    }
    if (claimed) {
      const staffRow =
        rows.find(
          (row) =>
            pushUserIsStaffV1(row.user_id) &&
            rowMatchesAudienceV1(row.user_id, audience) &&
            pushRowMatchesPropertyScopeV1(row, targetSiteId)
        ) ??
        rows.find((row) =>
          pushRowMatchesPropertyScopeV1(row, targetSiteId)
        );
      if (staffRow && rowMatchesAudienceV1(staffRow.user_id, audience)) {
        byEndpoint.set(endpoint, {
          id: staffRow.id,
          endpoint: staffRow.endpoint,
          keys_json: staffRow.keys_json,
          staff: true,
        });
      } else if (
        staffRow &&
        !pushUserIsStaffV1(staffRow.user_id) &&
        audience !== "toms"
      ) {
        /* 施主IDのまま残った社内端末は、
           社内ポリシーで止める。 */
        byEndpoint.set(endpoint, {
          id: staffRow.id,
          endpoint: staffRow.endpoint,
          keys_json: staffRow.keys_json,
          staff: true,
        });
      }
      continue;
    }
    const deliverable = rows.find(
      (row) =>
        rowMatchesAudienceV1(row.user_id, audience) &&
        pushRowMatchesPropertyScopeV1(row, targetSiteId)
    );
    if (deliverable) {
      byEndpoint.set(endpoint, {
        id: deliverable.id,
        endpoint: deliverable.endpoint,
        keys_json: deliverable.keys_json,
        staff: pushRowIsStaffV1(deliverable.user_id, audience),
      });
    }
  }
  return [...byEndpoint.values()];
}

/**
 * Web Push 送信。
 * userId 省略時は全アクティブ端末へ配信（セキュリティ/通知テスト用）。
 */
export async function sendWebPush(
  payload: NotificationPayload,
  userId?: string
): Promise<DeliveryResult> {
  if (!config.vapid.publicKey || !config.vapid.privateKey) {
    console.error("[web-push] send aborted: VAPID keys not configured", {
      hasPublic: !!config.vapid.publicKey,
      hasPrivate: !!config.vapid.privateKey,
      subject: config.vapid.subject,
    });
    return {
      channel: "web_push",
      success: false,
      error: "VAPID keys not configured",
      sent: 0,
      attempted: 0,
      attempts: [],
    };
  }
  configureWebPush();
  let db;
  try {
    db = getDatabase();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[web-push] database unavailable:", msg);
    return {
      channel: "web_push",
      success: false,
      error: msg,
      sent: 0,
      attempted: 0,
      attempts: [],
    };
  }
  const targetSiteId = explicitPushSiteIdV1(payload);
  const tokens = loadActiveWebPushRows(
    db,
    userId,
    payload.audience,
    targetSiteId
  );

  if (!tokens.length) {
    console.error(
      "Push Send Error: Subscription invalid" +
        (userId ? ` for user_id=${userId}` : " (no active subscriptions)")
    );
    console.warn(
      `[web-push] No active subscriptions found` +
        (userId ? ` for user_id=${userId}` : " (all users)")
    );
    return {
      channel: "web_push",
      success: false,
      error: "Subscription invalid",
      sent: 0,
      attempted: 0,
      attempts: [],
    };
  }

  const staffPlan = decideStaffNotifyV1({
    siteId: targetSiteId,
    eventType: payload.eventType,
    title: payload.title,
  });
  const targets = tokens.filter((row) => !row.staff || staffPlan.deliver);
  if (!targets.length) {
    console.log(
      `[web-push] staff policy skipped site=${targetSiteId || "-"}` +
        ` event=${payload.eventType}`
    );
    return {
      channel: "web_push",
      success: true,
      sent: 0,
      attempted: 0,
      attempts: [],
    };
  }

  console.log(
    `[web-push] sending title="${payload.title}" subscriptionCount=${targets.length}` +
      (userId ? ` userId=${userId}` : " (all active)")
  );

  let sent = 0;
  let lastError: string | undefined;
  const attempts: WebPushAttemptResult[] = [];

  for (const row of targets) {
    const message = JSON.stringify({
      title: row.staff ? staffPlan.title : payload.title,
      body: payload.body,
      eventType: payload.eventType,
      deviceId: payload.deviceId,
      url:
        payload.eventType === "home_security_nvr_ftp" && row.staff
          ? "/app/security"
          : payload.url ?? "/app/notifications",
      icon: payload.icon,
      badge: payload.badge,
      image: payload.image,
      audience: payload.audience,
      data: payload.data,
    });
    const host = endpointHost(row.endpoint);
    const tail = endpointTail(row.endpoint);
    try {
      const keys = JSON.parse(row.keys_json);
      if (!keys?.p256dh || !keys?.auth) {
        throw new Error("subscription keys missing p256dh/auth");
      }
      const response = await webpush.sendNotification(
        { endpoint: row.endpoint, keys },
        message
      );
      const statusCode =
        (response as { statusCode?: number } | undefined)?.statusCode ?? 201;
      const statusLabel = webPushStatusLabel(statusCode);
      sent++;
      attempts.push({
        id: row.id,
        endpointTail: tail,
        endpointHost: host,
        success: true,
        statusCode,
        statusLabel,
      });
      console.log(
        `[web-push] attempt ok id=${row.id} host=${host} status=${statusLabel} endpoint=…${tail}`
      );
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const statusLabel = webPushStatusLabel(statusCode);
      lastError = formatWebPushError(err);
      if (isVapidHeaderError(lastError)) {
        lastError = `VAPID header error: ${lastError}`;
      }
      attempts.push({
        id: row.id,
        endpointTail: tail,
        endpointHost: host,
        success: false,
        statusCode,
        statusLabel,
        error: lastError,
      });
      console.error(
        `[web-push] attempt fail id=${row.id} host=${host} status=${statusLabel} endpoint=…${tail}:`,
        lastError
      );
      if (
        statusCode === 410 ||
        statusCode === 404 ||
        String(lastError).includes("410") ||
        String(lastError).includes("404")
      ) {
        db.prepare(
          "UPDATE notification_tokens SET active = 0, updated_at = datetime('now') WHERE id = ?"
        ).run(row.id);
        db.prepare(
          "UPDATE pwa_subscriptions SET active = 0, updated_at = datetime('now') WHERE endpoint = ?"
        ).run(row.endpoint);
        console.warn(
          `[web-push] deactivated expired subscription id=${row.id} (${statusLabel})`
        );
      }
    }
  }

  const result: DeliveryResult = {
    channel: "web_push",
    success: sent > 0,
    error: sent > 0 ? undefined : lastError ?? "All subscriptions failed",
    sent,
    attempted: tokens.length,
    attempts,
  };
  console.log(
    `[web-push] result success=${result.success} sent=${sent}/${tokens.length}` +
      (result.error ? ` error=${result.error}` : "")
  );
  return result;
}

export function countPushSubscriptions(userId?: string): number {
  let db;
  try {
    db = getDatabase();
  } catch {
    return 0;
  }
  if (userId) {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS n FROM notification_tokens WHERE channel = 'web_push' AND active = 1 AND user_id = ?`
      )
      .get(userId) as { n: number };
    return row.n;
  }
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM notification_tokens WHERE channel = 'web_push' AND active = 1`
    )
    .get() as { n: number };
  return row.n;
}

function ensurePushUserExists(userId: string): void {
  const db = getDatabase();
  const row = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (row) return;
  if (userId === "remote-test") {
    db.prepare(
      `INSERT INTO users (id, email, display_name, role) VALUES (?, ?, ?, ?)`
    ).run("remote-test", "remote-test@tisly.jp", "TiSLY Remote Test", "viewer");
    return;
  }
  if (userId === "home-security") {
    db.prepare(
      `INSERT INTO users (id, email, display_name, role) VALUES (?, ?, ?, ?)`
    ).run(
      "home-security",
      "home-security@tisly.jp",
      "TiSLY Home Security",
      "viewer"
    );
    return;
  }
  if (userId === "admin-default") {
    db.prepare(
      `INSERT INTO users (id, email, display_name, role) VALUES (?, ?, ?, ?)`
    ).run("admin-default", "admin@tisly.jp", "TiSLY Admin", "admin");
    return;
  }
  if (userId === TOMS_OPS_PUSH_USER_ID_V1) {
    db.prepare(
      `INSERT INTO users (id, email, display_name, role) VALUES (?, ?, ?, ?)`
    ).run(
      TOMS_OPS_PUSH_USER_ID_V1,
      "toms-ops@tisly.jp",
      "TiSLY TOMS Ops",
      "admin"
    );
    return;
  }
  if (userId === CUSTOMER_PUSH_USER_ID_V1) {
    db.prepare(
      `INSERT INTO users (id, email, display_name, role) VALUES (?, ?, ?, ?)`
    ).run(
      CUSTOMER_PUSH_USER_ID_V1,
      "customer-security@tisly.jp",
      "TiSLY Customer Security",
      "viewer"
    );
  }
}

function rememberStaffEndpointV1(endpoint: string): void {
  const key = String(endpoint || "").trim();
  if (!key || readStaffNotifyFocusV1(key)) return;
  saveStaffNotifyFocusV1({
    endpoint: key,
    enabled: false,
    siteId: "",
  });
}

/**
 * 同じ endpoint の施主購読だけを消す。
 * 別端末の顧客購読は残す。
 * 社内の行が無ければ1本に統合する。
 */
export function adoptStaffPushEndpointV1(endpoint: string): {
  removed: number;
  adopted: boolean;
} {
  const key = String(endpoint || "").trim();
  if (!key) return { removed: 0, adopted: false };
  const db = getDatabase();
  ensurePushUserExists(TOMS_OPS_PUSH_USER_ID_V1);
  let removed = 0;
  let adopted = false;
  const tokens = db
    .prepare(
      `SELECT id, user_id, active FROM notification_tokens
       WHERE channel = 'web_push' AND endpoint = ?`
    )
    .all(key) as Array<{ id: string; user_id: string; active: number }>;
  const staffToken = tokens.find(
    (row) => pushUserIsStaffV1(row.user_id) && Number(row.active) !== 0
  );
  const customerTokens = tokens.filter((row) =>
    isCustomerPushUserV1(row.user_id)
  );
  if (staffToken) {
    for (const row of customerTokens) {
      if (Number(row.active) === 0) continue;
      db.prepare(
        `UPDATE notification_tokens
         SET active = 0, updated_at = datetime('now') WHERE id = ?`
      ).run(row.id);
      removed += 1;
    }
  } else if (customerTokens.length) {
    const keep = customerTokens[0];
    db.prepare(
      `UPDATE notification_tokens
       SET user_id = ?, site_id = NULL, property_id = NULL,
           customer_code = NULL, active = 1,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(TOMS_OPS_PUSH_USER_ID_V1, keep.id);
    adopted = true;
    removed += 1;
    for (const row of customerTokens.slice(1)) {
      db.prepare(
        `UPDATE notification_tokens
         SET active = 0, updated_at = datetime('now') WHERE id = ?`
      ).run(row.id);
      removed += 1;
    }
  }
  const pwa = db
    .prepare(
      `SELECT id, user_id, active FROM pwa_subscriptions WHERE endpoint = ?`
    )
    .all(key) as Array<{ id: string; user_id: string; active: number }>;
  const customerPwa = pwa.filter((row) => isCustomerPushUserV1(row.user_id));
  for (const row of customerPwa) {
    db.prepare(
      `UPDATE pwa_subscriptions
       SET user_id = ?, site_id = NULL, property_id = NULL,
           customer_code = NULL, active = 1,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(TOMS_OPS_PUSH_USER_ID_V1, row.id);
    removed += 1;
    adopted = true;
  }
  if (removed > 0 || adopted) rememberStaffEndpointV1(key);
  return { removed, adopted };
}

/**
 * PushSubscription を DB に保存（同一 endpoint は upsert）。
 */
export function savePushSubscription(
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  deviceId?: string,
  scope?: PushSubscriptionScopeV1 | null
): string {
  if (!subscription?.endpoint) {
    throw new Error("subscription.endpoint required");
  }
  if (!subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    throw new Error("subscription.keys.p256dh and auth required");
  }
  /* 社内で使った端末は、顧客テストの
     再購読でも施主ルートへ戻さない。 */
  let detachCustomerScope = false;
  if (
    isCustomerPushUserV1(userId) &&
    readStaffNotifyFocusV1(subscription.endpoint)
  ) {
    userId = TOMS_OPS_PUSH_USER_ID_V1;
    scope = null;
    detachCustomerScope = true;
  }

  const db = getDatabase();
  ensurePushUserExists(userId);
  const keysJson = JSON.stringify(subscription.keys);
  const bound = normalizePushScopeV1(scope);

  const existing = db
    .prepare(
      `SELECT id FROM notification_tokens WHERE channel = 'web_push' AND endpoint = ?`
    )
    .get(subscription.endpoint) as { id: string } | undefined;

  let id: string;
  if (existing?.id) {
    id = existing.id;
    db.prepare(
      `UPDATE notification_tokens
       SET user_id = ?, device_id = COALESCE(?, device_id), token = ?, keys_json = ?,
           site_id = COALESCE(?, site_id),
           property_id = COALESCE(?, property_id),
           customer_code = COALESCE(?, customer_code),
           active = 1, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      userId,
      deviceId ?? null,
      subscription.endpoint,
      keysJson,
      bound.siteId,
      bound.propertyId,
      bound.customerCode,
      id
    );
  } else {
    id = uuid();
    db.prepare(
      `INSERT INTO notification_tokens (
         id, user_id, device_id, channel, token, endpoint, keys_json, active,
         site_id, property_id, customer_code
       )
       VALUES (?, ?, ?, 'web_push', ?, ?, ?, 1, ?, ?, ?)`
    ).run(
      id,
      userId,
      deviceId ?? null,
      subscription.endpoint,
      subscription.endpoint,
      keysJson,
      bound.siteId,
      bound.propertyId,
      bound.customerCode
    );
  }

  db.prepare(
    `INSERT INTO pwa_subscriptions (
       id, user_id, endpoint, keys_json, active, site_id, property_id, customer_code
     )
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       keys_json = excluded.keys_json,
       site_id = COALESCE(excluded.site_id, pwa_subscriptions.site_id),
       property_id = COALESCE(excluded.property_id, pwa_subscriptions.property_id),
       customer_code = COALESCE(excluded.customer_code, pwa_subscriptions.customer_code),
       active = 1,
       updated_at = datetime('now')`
  ).run(
    id,
    userId,
    subscription.endpoint,
    keysJson,
    bound.siteId,
    bound.propertyId,
    bound.customerCode
  );

  console.log(
    `[web-push] subscription saved userId=${userId} site=${bound.siteId || "-"} property=${bound.propertyId || "-"} customer=${bound.customerCode || "-"} id=${id} endpoint=${subscription.endpoint.slice(0, 64)}…`
  );
  if (detachCustomerScope) {
    db.prepare(
      `UPDATE notification_tokens
       SET site_id = NULL, property_id = NULL, customer_code = NULL
       WHERE id = ?`
    ).run(id);
    db.prepare(
      `UPDATE pwa_subscriptions
       SET site_id = NULL, property_id = NULL, customer_code = NULL
       WHERE endpoint = ?`
    ).run(subscription.endpoint);
  }
  if (pushUserIsStaffV1(userId)) {
    rememberStaffEndpointV1(subscription.endpoint);
    adoptStaffPushEndpointV1(subscription.endpoint);
  }
  return id;
}
