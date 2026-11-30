/**
 * 社内画面の Shelly 5秒再起動を通す判定。
 * お客様画面と施主・家族ロールは拒否する。
 */

export const SHELLY_CUSTOMER_BLOCK_MESSAGE_V1 =
  "お客様画面からは電源再起動を送れません";

/** 社内の /app で電源操作してよいロール */
const STAFF_SHELLY_ROLES_V1 = new Set([
  "admin",
  "super_admin",
  "manager",
  "installer",
  "maintenance",
  "surveyor",
]);

/** 施主と家族。画面が社内でも電源は切らない */
const CUSTOMER_SHELLY_ROLES_V1 = new Set([
  "owner",
  "viewer",
  "customer",
]);

export type ShellyRebootSurfaceV1 = "customer" | "staff" | "unknown";

function pathnameOf(referer: string): string {
  const raw = String(referer || "").trim();
  if (!raw) return "";
  try {
    return new URL(raw, "https://tisly.jp").pathname || "";
  } catch {
    return "";
  }
}

function isCustomerPath(path: string): boolean {
  return path === "/customer" || path.startsWith("/customer/");
}

function isStaffPath(path: string): boolean {
  return (
    path === "/app" ||
    path.startsWith("/app/") ||
    path === "/security-v1" ||
    path === "/security-v1.html" ||
    path.startsWith("/security-v1/")
  );
}

/**
 * 参照元のパスを先に見る。
 * お客様画面はヘッダで社内に見せない。
 */
export function shellyRebootSurfaceFromRequestV1(input?: {
  surfaceHeader?: string | null;
  referer?: string | null;
}): ShellyRebootSurfaceV1 {
  const path = pathnameOf(String(input?.referer || ""));
  if (isCustomerPath(path)) return "customer";
  if (isStaffPath(path)) return "staff";
  const header = String(input?.surfaceHeader || "")
    .trim()
    .toLowerCase();
  if (header === "customer" || header === "client") return "customer";
  if (header === "staff" || header === "app" || header === "platform") {
    return "staff";
  }
  return "unknown";
}

export function shellyRoleMayRebootV1(role: string | null | undefined): boolean {
  return STAFF_SHELLY_ROLES_V1.has(String(role || "").trim().toLowerCase());
}

/**
 * 拒否するときはお客様向けの文言。
 * 通すときは null。トークン無しの社内画面は従来どおり。
 */
export function shellyColdRebootBlockedReasonV1(input: {
  hasSession: boolean;
  scope?: string | null;
  role?: string | null;
  surface: ShellyRebootSurfaceV1;
}): string | null {
  if (input.surface === "customer") {
    return SHELLY_CUSTOMER_BLOCK_MESSAGE_V1;
  }
  if (!input.hasSession) return null;
  const scope = String(input.scope || "").trim().toLowerCase();
  if (scope === "platform") return null;
  const role = String(input.role || "").trim().toLowerCase();
  if (shellyRoleMayRebootV1(role)) return null;
  if (
    scope === "customer" ||
    CUSTOMER_SHELLY_ROLES_V1.has(role) ||
    !role
  ) {
    return SHELLY_CUSTOMER_BLOCK_MESSAGE_V1;
  }
  return SHELLY_CUSTOMER_BLOCK_MESSAGE_V1;
}
