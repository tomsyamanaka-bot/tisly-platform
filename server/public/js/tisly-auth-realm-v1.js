/**
 * 社内とお客様のトークンを分ける。
 * 同じブラウザでも、画面ごとに送る鍵を変える。
 * お客様の鍵を /app の API へは付けない。
 */

export const STAFF_TOKEN_KEY = "tisly_staff_token";
export const CUSTOMER_TOKEN_KEY = "tisly_customer_token";
export const LEGACY_ADMIN_TOKEN_KEY = "tisly_admin_token";
export const LEGACY_SESSION_TOKEN_KEY = "tisly_token";

const STAFF_ROLES = new Set([
  "admin",
  "super_admin",
  "manager",
  "installer",
  "maintenance",
  "surveyor",
]);

const CUSTOMER_ROLES = new Set([
  "owner",
  "viewer",
  "customer",
  "family",
]);

export function decodeTokenPayloadV1(token) {
  const part = String(token || "").split(".")[1] || "";
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json =
      typeof atob === "function"
        ? atob(pad)
        : Buffer.from(pad, "base64").toString("utf8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** staff / customer / unknown。試験トークンは顧客。 */
export function tokenRealmV1(token) {
  const value = String(token || "").trim();
  if (!value) return "unknown";
  if (value === "tester-token-2026") return "customer";
  const payload = decodeTokenPayloadV1(value);
  if (!payload) return "unknown";
  const scope = String(payload.scope || "").trim().toLowerCase();
  const role = String(payload.role || "").trim().toLowerCase();
  if (scope === "customer" || CUSTOMER_ROLES.has(role)) return "customer";
  if (scope === "platform" || STAFF_ROLES.has(role)) return "staff";
  return "unknown";
}

export function surfaceFromPathV1(path) {
  const text = String(path || "");
  if (text === "/customer" || text.startsWith("/customer/")) {
    return "customer";
  }
  if (
    text === "/app" ||
    text.startsWith("/app/") ||
    text === "/security-v1" ||
    text.startsWith("/security-v1")
  ) {
    return "staff";
  }
  return "unknown";
}

/**
 * その画面の鍵だけ返す。
 * 顧客画面に社内鍵は出さない。
 * 社内画面に顧客鍵は出さない。
 */
export function pickRealmTokenV1(input) {
  const surface = input?.surface === "customer" ? "customer" : "staff";
  const staff = String(input?.staff || "");
  const customer = String(input?.customer || "");
  const legacyAdmin = String(input?.legacyAdmin || "");
  const legacySession = String(input?.legacySession || "");
  if (surface === "customer") {
    if (tokenRealmV1(customer) === "customer") return customer;
    if (tokenRealmV1(legacySession) === "customer") return legacySession;
    if (tokenRealmV1(legacyAdmin) === "customer") return legacyAdmin;
    return "";
  }
  if (tokenRealmV1(staff) === "staff") return staff;
  if (tokenRealmV1(legacyAdmin) === "staff") return legacyAdmin;
  if (tokenRealmV1(legacySession) === "staff") return legacySession;
  return "";
}
