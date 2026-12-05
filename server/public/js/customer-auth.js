/** Shared customer session helpers — Phase 2081–2120 */

import { DEFAULT_FETCH_TIMEOUT_MS, fetchJson } from "./tisly-fetch-v1.js";
import {
  CUSTOMER_TOKEN_KEY,
  STAFF_TOKEN_KEY,
  pickRealmTokenV1,
  resolveSurfaceAuthorizationV1,
  surfaceFromPathV1,
  tokenRealmV1,
} from "./tisly-auth-realm-v1.js";

function keepCustomerBearerOnStaffNvrV1(input) {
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

const ADMIN_TOKEN_KEY = "tisly_admin_token";
const SESSION_TOKEN_KEY = "tisly_token";
const CUSTOMER_CODE_KEY = "tisly_customer_code";
const CUSTOMER_ENTRY = "/customer";

export function customerCodeFromPath() {
  const stored =
    sessionStorage.getItem(CUSTOMER_CODE_KEY) ||
    localStorage.getItem(CUSTOMER_CODE_KEY);
  if (stored) return stored.toUpperCase();
  const m = location.pathname.match(/\/customer\/([^/]+)/i);
  return m ? m[1].toUpperCase() : "";
}

function currentSurface() {
  if (typeof location === "undefined") return "unknown";
  return surfaceFromPathV1(location.pathname || "");
}

function readKey(storage, key) {
  try {
    return storage.getItem(key) || "";
  } catch {
    return "";
  }
}

function tokenForSurface(surface) {
  const customer =
    readKey(
      typeof localStorage !== "undefined" ? localStorage : null,
      CUSTOMER_TOKEN_KEY
    ) ||
    readKey(
      typeof sessionStorage !== "undefined" ? sessionStorage : null,
      CUSTOMER_TOKEN_KEY
    );
  return pickRealmTokenV1({
    surface: surface === "customer" ? "customer" : "staff",
    staff: usableTokenV1(
      readKey(
        typeof localStorage !== "undefined" ? localStorage : null,
        STAFF_TOKEN_KEY
      )
    ),
    customer: usableTokenV1(customer),
    legacyAdmin: usableTokenV1(
      readKey(
        typeof localStorage !== "undefined" ? localStorage : null,
        ADMIN_TOKEN_KEY
      )
    ),
    legacySession: usableTokenV1(
      readKey(
        typeof sessionStorage !== "undefined" ? sessionStorage : null,
        SESSION_TOKEN_KEY
      )
    ),
  });
}

/**
 * お客様画面では施主セッションを優先する。
 * 同じブラウザに残った社内トークンを先に送ると、
 * 期限切れの Bearer が実機操作をテストモードへ落とす。
 */
/** JWT の期限切れ。形式が違うトークンは残す。 */
function jwtExpiredV1(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return false;
  try {
    let body = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (body.length % 4) body += "=";
    const payload = JSON.parse(atob(body));
    if (!payload || !payload.exp) return false;
    return Number(payload.exp) * 1000 <= Date.now() + 5000;
  } catch {
    return false;
  }
}

function usableTokenV1(token) {
  const value = String(token || "");
  if (!value || jwtExpiredV1(value)) return "";
  return value;
}

export function getCustomerToken() {
  const surface = currentSurface();
  /* お客様画面は施主の鍵だけ。
     社内画面は社内鍵を先に使い、無ければログインした鍵を残す。 */
  if (surface === "customer") return tokenForSurface("customer");
  /* 社内鍵が無い /app は、いまログインした顧客鍵で入る */
  if (surface === "staff") {
    return tokenForSurface("staff") || tokenForSurface("customer");
  }
  return tokenForSurface("staff") || tokenForSurface("customer");
}

/** 直前のトークンと違う、まだ有効な同じ画面の鍵 */
export function alternateSessionTokenV1(sent) {
  const used = String(sent || "").replace(/^Bearer\s+/i, "");
  const surface = currentSurface();
  const next =
    surface === "customer"
      ? tokenForSurface("customer")
      : tokenForSurface("staff");
  if (next && next !== used) return next;
  return "";
}

/** 通った鍵を、その種類の保存へ揃える。 */
export function adoptTislySessionTokenV1(token) {
  const value = usableTokenV1(token);
  if (!value) return;
  setCustomerToken(value);
}

const LIVE_OWNER_CODES_V1 = new Set([
  "TOMS001",
  "HOME001",
  "TOYOSHIMA001",
  "TOSHIMA001",
  "WASHMATE001",
  "KEEPRISING001",
  "RISING001",
]);

/** 全角英数・空白・ハイフンを顧客コード比較用に揃える */
export function normalizeCustomerCodeV1(raw) {
  const nfkc = String(raw || "")
    .normalize("NFKC")
    .trim()
    .toUpperCase();
  const compact = nfkc.replace(/[\s_-]+/g, "");
  if (compact === "TESTER001") return "TESTER001";
  if (compact === "TOSHIMA001") return "TOYOSHIMA001";
  return nfkc.replace(/\s+/g, "");
}

export function isLivePropertyIdV1(id) {
  const s = String(id || "").toUpperCase();
  if (!s) return false;
  return (
    s.includes("ITABASHI-LIVE") ||
    s.includes("TOYOSHIMA") ||
    s.includes("TOSHIMA") ||
    s.includes("RYUGASAKI") ||
    s.includes("WASHMATE") ||
    s.includes("KEEPRISING")
  );
}

/** 施主・社内トークンがあるときだけ実機物件を出す */
export function viewerMayUseLiveHardwareV1() {
  const token = getCustomerToken();
  if (!token || token === "tester-token-2026") return false;
  const code = normalizeCustomerCodeV1(
    sessionStorage.getItem(CUSTOMER_CODE_KEY) ||
      localStorage.getItem(CUSTOMER_CODE_KEY) ||
      ""
  );
  if (!code) return true;
  if (code === "TESTER001") return false;
  return LIVE_OWNER_CODES_V1.has(code);
}

/** HOME / Security 制御 API に載せるセッションヘッダ */
export function getTislySessionHeadersV1(extra) {
  const headers = { ...(extra || {}) };
  const token = getCustomerToken();
  const code = customerCodeFromPath();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (code && currentSurface() !== "staff") {
    headers["X-Tisly-Customer-Code"] = code;
  }
  return headers;
}

try {
  if (typeof window !== "undefined" && !window.__TISLY_FETCH_PATCHED) {
    window.__TISLY_FETCH_PATCHED = true;
    window.getTislySessionHeadersV1 = getTislySessionHeadersV1;
    const origFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input?.url || "";
      const sameOriginApi =
        url.startsWith("/api/") || url.includes("://tisly.jp/api/");
      if (!sameOriginApi) return origFetch(input, init);
      const headers = new Headers(init?.headers || undefined);
      const path =
        typeof location !== "undefined" ? location.pathname || "" : "";
      const surface = surfaceFromPathV1(path);
      const staffToken = tokenForSurface("staff");
      const customerToken = tokenForSurface("customer");
      const existing = String(headers.get("Authorization") || "").replace(
        /^Bearer\s+/i,
        ""
      );
      const existingRealm = tokenRealmV1(existing);
      /* 社内鍵があればそれを使う。
         無ければログインした顧客鍵を残す。消すと /app に入れない。
         検知画像は、社内鍵が無い施主ログインを残す。 */
      const keepNvrCustomer = keepCustomerBearerOnStaffNvrV1({
        surface,
        url,
        wanted: staffToken,
        existingRealm,
      });
      if (surface === "staff" || surface === "customer") {
        if (!keepNvrCustomer) {
          const next = resolveSurfaceAuthorizationV1({
            surface,
            existing,
            existingRealm,
            staff: staffToken,
            customer: customerToken,
          });
          if (next) headers.set("Authorization", `Bearer ${next}`);
          else headers.delete("Authorization");
        }
        headers.set("X-Tisly-Surface", surface);
      } else if (!headers.has("Authorization") && (staffToken || customerToken)) {
        headers.set(
          "Authorization",
          `Bearer ${staffToken || customerToken}`
        );
      }
      if (
        surface !== "staff" &&
        !headers.has("X-Tisly-Customer-Code")
      ) {
        const code = customerCodeFromPath();
        if (code) headers.set("X-Tisly-Customer-Code", code);
      }
      return origFetch(input, { ...(init || {}), headers });
    };
  }
} catch {
  /* ignore */
}

export function setCustomerToken(token, customerCode) {
  if (!token) return;
  const realm = tokenRealmV1(token);
  if (realm === "staff") {
    localStorage.setItem(STAFF_TOKEN_KEY, token);
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    return;
  }
  localStorage.setItem(CUSTOMER_TOKEN_KEY, token);
  sessionStorage.setItem(CUSTOMER_TOKEN_KEY, token);
  /* 社内鍵が残っているときは、古い鍵を上書きしない。 */
  if (tokenRealmV1(localStorage.getItem(ADMIN_TOKEN_KEY) || "") !== "staff") {
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
  }
  if (
    tokenRealmV1(sessionStorage.getItem(SESSION_TOKEN_KEY) || "") !== "staff"
  ) {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
  }
  if (customerCode) {
    const code = customerCode.toUpperCase();
    sessionStorage.setItem(CUSTOMER_CODE_KEY, code);
    localStorage.setItem(CUSTOMER_CODE_KEY, code);
  }
}

export function clearCustomerToken() {
  localStorage.removeItem(CUSTOMER_TOKEN_KEY);
  sessionStorage.removeItem(CUSTOMER_TOKEN_KEY);
  if (tokenRealmV1(localStorage.getItem(ADMIN_TOKEN_KEY) || "") !== "staff") {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  }
  if (
    tokenRealmV1(sessionStorage.getItem(SESSION_TOKEN_KEY) || "") !== "staff"
  ) {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  }
  sessionStorage.removeItem(CUSTOMER_CODE_KEY);
  localStorage.removeItem(CUSTOMER_CODE_KEY);
}

export async function fetchCustomerSession() {
  const token = getCustomerToken();
  if (!token) return null;
  try {
    return await fetchJson(
      "/api/pwa/hub",
      {
        headers: { Authorization: `Bearer ${token}` },
        label: "ログイン確認",
      },
      DEFAULT_FETCH_TIMEOUT_MS
    );
  } catch {
    return null;
  }
}

export function redirectToPortalLogin(_customerCode, returnPath) {
  const ret = returnPath || location.pathname + location.search;
  const q = new URLSearchParams({ login: "required" });
  if (
    ret &&
    ret !== CUSTOMER_ENTRY &&
    !ret.startsWith(`${CUSTOMER_ENTRY}?`)
  ) {
    q.set("return", ret);
  }
  location.replace(`${CUSTOMER_ENTRY}?${q}`);
}

export async function requireCustomerLogin(customerCode) {
  const code = (customerCode || customerCodeFromPath()).toUpperCase();
  if (!getCustomerToken()) {
    redirectToPortalLogin(code);
    return null;
  }
  const session = await fetchCustomerSession();
  if (!session) {
    clearCustomerToken();
    redirectToPortalLogin(code);
    return null;
  }
  if (
    code &&
    session.customerCode &&
    session.customerCode.toUpperCase() !== code
  ) {
    redirectToPortalLogin(code);
    return null;
  }
  return session;
}

export async function requireInstallAccess(customerCode) {
  const session = await requireCustomerLogin(customerCode);
  if (!session) return null;
  const allowed = ["installer", "owner", "admin", "super_admin"];
  if (!allowed.includes(session.role)) {
    alert("施工 PWA は installer / owner / admin のみ利用できます");
    redirectToPortalLogin(customerCode || session.customerCode);
    return null;
  }
  return session;
}
