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

function tokenStillValidV1(token) {
  const value = String(token || "").trim();
  if (!value) return "";
  const payload = decodeTokenPayloadV1(value);
  if (!payload || payload.exp == null || payload.exp === "") return value;
  const expMs = Number(payload.exp) * 1000;
  if (!Number.isFinite(expMs)) return value;
  if (expMs <= Date.now() + 5000) return "";
  return value;
}

/**
 * 検知画像を読む鍵。
 * 社内の鍵があればそれを使う。
 * /app に施主ログインしか無いときは、自邸分を読む施主の鍵を残す。
 */
export function nvrSnapshotTokenV1(input) {
  const surface = input?.surface === "customer" ? "customer" : "staff";
  const cleaned = {
    staff: tokenStillValidV1(input?.staff),
    customer: tokenStillValidV1(input?.customer),
    legacyAdmin: tokenStillValidV1(input?.legacyAdmin),
    legacySession: tokenStillValidV1(input?.legacySession),
  };
  if (surface === "customer") {
    return pickRealmTokenV1({ surface: "customer", ...cleaned });
  }
  const staff = pickRealmTokenV1({ surface: "staff", ...cleaned });
  if (staff) return staff;
  return pickRealmTokenV1({ surface: "customer", ...cleaned });
}

/**
 * その画面の API に載せる Bearer。
 * 社内画面は社内鍵を先に使う。
 * 社内鍵が無いときは、ログインした顧客鍵を消さない。
 * どちらも無い迷子の鍵だけ外す。
 */
export function resolveSurfaceAuthorizationV1(input) {
  const surface =
    input?.surface === "customer"
      ? "customer"
      : input?.surface === "staff"
        ? "staff"
        : "unknown";
  const existing = String(input?.existing || "");
  const staff = String(input?.staff || "");
  const customer = String(input?.customer || "");
  const wanted = surface === "customer" ? customer : staff || customer;
  if (surface !== "staff" && surface !== "customer") {
    return existing || wanted;
  }
  const existingRealm = String(input?.existingRealm || "");
  if (wanted && existingRealm !== surface) return wanted;
  if (!wanted && existing && existingRealm !== surface) return "";
  if (!existing && wanted) return wanted;
  return existing;
}

/** 社内画面で社内鍵が無いとき、検知画像APIの施主鍵は外さない */
export function keepCustomerBearerOnStaffNvrV1(input) {
  const surface = input?.surface === "staff" ? "staff" : "";
  const url = String(input?.url || "");
  const wanted = String(input?.wanted || "");
  const existingRealm = String(input?.existingRealm || "");
  return (
    surface === "staff" &&
    url.includes("/api/nvr-ftp/v1/") &&
    !wanted &&
    existingRealm === "customer"
  );
}
