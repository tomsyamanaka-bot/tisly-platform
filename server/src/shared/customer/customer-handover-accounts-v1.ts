/**
 * 社内の引き渡し用アカウント管理。
 * 平文パスワードは発行と再発行の
 * API応答で一度だけ返し、一覧では返さない。
 * 既存のハッシュと認証方式は壊さない。
 */

import { randomBytes } from "crypto";
import { v4 as uuid } from "uuid";
import { hashPassword } from "../../auth/password.js";
import { getCustomerByCode } from "../../customer/customer-store.js";
import { getDatabase } from "../../db/database.js";
import { logAudit } from "../../provisioning/audit-log.js";
import { CUSTOMER_PORTAL_ENTRY_URL_V1 } from "./customer-login-credentials-v1.js";

/** 0/O と 1/l/I を除いた読みやすい文字 */
const READABLE_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

const USERNAME_RE = /^[a-z][a-z0-9._-]{1,31}$/;

export const HANDOVER_PORTAL_URL_V1 = CUSTOMER_PORTAL_ENTRY_URL_V1;

export interface HandoverAccountV1 {
  id: string;
  username: string;
  displayName: string;
  role: string;
  status: string;
  primary: boolean;
}

export interface HandoverDirectoryV1 {
  customerCode: string;
  customerName: string;
  portalUrl: string;
  accounts: HandoverAccountV1[];
}

export interface HandoverIssuedV1 {
  customerCode: string;
  customerName: string;
  portalUrl: string;
  username: string;
  displayName: string;
  role: string;
  accountStatus: string;
  password: string;
  passwordShownOnce: true;
  lineText: string;
}

interface UserRow {
  id: string;
  username: string;
  role: string;
  status: string;
  display_name: string | null;
  password_hash: string;
}

function normalizeCode(raw: string): string {
  return String(raw ?? "").trim().toUpperCase();
}

function normalizeUsername(raw: string): string {
  return String(raw ?? "").trim().toLowerCase();
}

function normalizeDisplayName(raw: string): string {
  const name = String(raw ?? "")
    .replace(/[\r\n\0]/g, "")
    .trim();
  if ([...name].length > 40) {
    throw new Error("メモ名は40文字以内です");
  }
  return name;
}

function assertUsername(username: string): void {
  if (!USERNAME_RE.test(username)) {
    throw new Error(
      "ログインIDは英字から始まる2〜32文字です"
    );
  }
}

function isPrimaryRole(role: string): boolean {
  return (
    role === "owner" ||
    role === "admin" ||
    role === "super_admin"
  );
}

function randomReadableChar(): string {
  const span = READABLE_ALPHABET.length;
  const limit = 256 - (256 % span);
  for (;;) {
    const n = randomBytes(1)[0];
    if (n < limit) return READABLE_ALPHABET[n % span];
  }
}

/**
 * 10〜12桁の英数字を作る。
 * 読みにくい文字は入れず、英字と数字を必ず1つずつ含む。
 */
export function generateReadablePasswordV1(length = 12): string {
  const size = Math.max(10, Math.min(12, Math.floor(length) || 12));
  const letters = READABLE_ALPHABET.replace(/[2-9]/g, "");
  const digits = "23456789";
  for (let attempt = 0; attempt < 24; attempt += 1) {
    let pw = "";
    for (let i = 0; i < size; i += 1) {
      pw += randomReadableChar();
    }
    if (
      [...pw].some((ch) => letters.includes(ch)) &&
      [...pw].some((ch) => digits.includes(ch))
    ) {
      return pw;
    }
  }
  return `A2${Array.from({ length: size - 2 }, randomReadableChar).join("")}`;
}

function resolvePassword(raw: string | undefined): string {
  const requested = String(raw ?? "").trim();
  const password = requested || generateReadablePasswordV1();
  if (password.length < 8 || password.length > 64) {
    throw new Error("パスワードは8〜64文字です");
  }
  if (/[\r\n\0]/.test(password)) {
    throw new Error("パスワードに使えない文字があります");
  }
  return password;
}

/** メモ名列が無い既存DBへ、壊さず1列だけ足す */
function ensureDisplayNameColumn(): void {
  const db = getDatabase();
  const cols = db.prepare("PRAGMA table_info(customer_users)").all() as Array<{
    name: string;
  }>;
  if (!cols.some((col) => col.name === "display_name")) {
    db.exec("ALTER TABLE customer_users ADD COLUMN display_name TEXT");
  }
}

function loadCustomer(customerCode: string) {
  const code = normalizeCode(customerCode);
  if (!/^[A-Z0-9]{3,16}$/.test(code)) {
    throw new Error("顧客コードが不正です");
  }
  const customer = getCustomerByCode(code);
  if (!customer) throw new Error("顧客が見つかりません");
  return customer;
}

function loadUsers(customerId: string): UserRow[] {
  return getDatabase()
    .prepare(
      `SELECT id, username, role, status,
              display_name, password_hash
       FROM customer_users
       WHERE customer_id = ? AND status != 'deleted'
       ORDER BY username`
    )
    .all(customerId) as UserRow[];
}

function findUser(customerId: string, username: string): UserRow | undefined {
  return getDatabase()
    .prepare(
      `SELECT id, username, role, status,
              display_name, password_hash
       FROM customer_users
       WHERE customer_id = ? AND username = ? COLLATE NOCASE`
    )
    .get(customerId, username) as UserRow | undefined;
}

function toPublic(row: UserRow): HandoverAccountV1 {
  return {
    id: row.id,
    username: row.username,
    displayName: String(row.display_name ?? ""),
    role: row.role,
    status: row.status,
    primary: isPrimaryRole(row.role),
  };
}

function directoryOf(customerCode: string): HandoverDirectoryV1 {
  const customer = loadCustomer(customerCode);
  const accounts = loadUsers(customer.customer_id)
    .map(toPublic)
    .sort((a, b) => {
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      if (a.role === "owner" && b.role !== "owner") return -1;
      if (b.role === "owner" && a.role !== "owner") return 1;
      return a.username.localeCompare(b.username);
    });
  return {
    customerCode: customer.customer_code.toUpperCase(),
    customerName: customer.customer_name,
    portalUrl: HANDOVER_PORTAL_URL_V1,
    accounts,
  };
}

/**
 * LINEへ貼る案内文。URLは固定で、
 * クエリは付けない。
 */
export function buildHandoverLineTextV1(input: {
  siteName: string;
  customerCode: string;
  username: string;
  displayName?: string;
  password: string | null;
}): string {
  const pw =
    input.password && input.password.length > 0
      ? input.password
      : "設定済み（再発行すると表示されます）";
  const memo = input.displayName
    ? `\nメモ: ${input.displayName}`
    : "";
  return [
    "TiSLY ご利用開始のご案内",
    "",
    `物件: ${input.siteName}`,
    `ログインURL: ${HANDOVER_PORTAL_URL_V1}`,
    `顧客コード: ${input.customerCode}`,
    `ログインID: ${input.username}${memo}`,
    `パスワード: ${pw}`,
    "",
    "【iPhone】Safariで開く → 共有 → ホーム画面に追加 → 通知を許可",
    "【Android】Chromeで開く → メニュー → ホーム画面に追加 → 通知を許可",
    "",
    "ご不明な点は株式会社TOMSまでご連絡ください。",
  ].join("\n");
}

function issuedFrom(
  directory: HandoverDirectoryV1,
  account: HandoverAccountV1,
  password: string
): HandoverIssuedV1 {
  return {
    customerCode: directory.customerCode,
    customerName: directory.customerName,
    portalUrl: directory.portalUrl,
    username: account.username,
    displayName: account.displayName,
    role: account.role,
    accountStatus: account.status,
    password,
    passwordShownOnce: true,
    lineText: buildHandoverLineTextV1({
      siteName: directory.customerName,
      customerCode: directory.customerCode,
      username: account.username,
      displayName: account.displayName,
      password,
    }),
  };
}

function auditSafe(input: {
  tenantId: string;
  actorLabel?: string;
  action: string;
  targetId: string;
  details: Record<string, unknown>;
}): void {
  try {
    logAudit({
      tenantId: input.tenantId,
      actorLabel: input.actorLabel ?? "handover-sheet",
      action: input.action,
      targetType: "customer_user",
      targetId: input.targetId,
      details: input.details,
    });
  } catch {
    /* 監査の失敗でパスワード更新を
       巻き戻さない。平文は記録しない。 */
  }
}

export function listHandoverAccountsV1(
  customerCode: string
): HandoverDirectoryV1 {
  ensureDisplayNameColumn();
  const directory = directoryOf(customerCode);
  return directory;
}

/**
 * 指定が空なら自動発行する。
 * ハッシュだけを保存し、平文は戻り値に一度だけ載せる。
 */
export function reissueHandoverPasswordV1(input: {
  customerCode: string;
  username: string;
  password?: string;
  actorLabel?: string;
}): HandoverIssuedV1 {
  ensureDisplayNameColumn();
  const customer = loadCustomer(input.customerCode);
  const username = normalizeUsername(input.username);
  assertUsername(username);
  const password = resolvePassword(input.password);
  const hash = hashPassword(password);
  const db = getDatabase();
  const updated = db.transaction(() => {
    const row = findUser(customer.customer_id, username);
    if (!row || row.status === "deleted") {
      throw new Error("ユーザーが見つかりません");
    }
    db.prepare(
      `UPDATE customer_users
       SET password_hash = ?,
           failed_login_count = 0,
           locked_until = NULL,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(hash, row.id);
    auditSafe({
      tenantId: customer.customer_id,
      actorLabel: input.actorLabel,
      action: "customer.password_reissue",
      targetId: row.id,
      details: {
        customerCode: customer.customer_code,
        username: row.username,
      },
    });
    return row.username;
  })();
  const directory = directoryOf(customer.customer_code);
  const account = directory.accounts.find((row) => row.username === updated);
  if (!account) throw new Error("再発行後の読込に失敗しました");
  return issuedFrom(directory, account, password);
}

/**
 * 同じ顧客コードへ家族IDを足す。
 * 既存の主契約者行は上書きしない。
 */
export function addFamilyHandoverAccountV1(input: {
  customerCode: string;
  username: string;
  displayName?: string;
  password?: string;
  actorLabel?: string;
}): HandoverIssuedV1 {
  ensureDisplayNameColumn();
  const customer = loadCustomer(input.customerCode);
  const username = normalizeUsername(input.username);
  assertUsername(username);
  const displayName = normalizeDisplayName(input.displayName ?? "");
  const password = resolvePassword(input.password);
  const hash = hashPassword(password);
  const db = getDatabase();
  db.transaction(() => {
    const existing = findUser(customer.customer_id, username);
    if (existing && existing.status !== "deleted") {
      throw new Error("このログインIDは既にあります");
    }
    if (existing) {
      const role = isPrimaryRole(existing.role) ? existing.role : "viewer";
      db.prepare(
        `UPDATE customer_users
         SET password_hash = ?,
             role = ?,
             status = 'active',
             display_name = ?,
             failed_login_count = 0,
             locked_until = NULL,
             disabled_at = NULL,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(hash, role, displayName, existing.id);
      auditSafe({
        tenantId: customer.customer_id,
        actorLabel: input.actorLabel,
        action: "customer.family_restore",
        targetId: existing.id,
        details: {
          customerCode: customer.customer_code,
          username,
        },
      });
      return;
    }
    const id = `cu-${customer.customer_code.toLowerCase()}-fam-${uuid().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO customer_users
         (id, customer_id, username, password_hash, role, status,
          display_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'viewer', 'active', ?, datetime('now'), datetime('now'))`
    ).run(id, customer.customer_id, username, hash, displayName);
    auditSafe({
      tenantId: customer.customer_id,
      actorLabel: input.actorLabel,
      action: "customer.family_add",
      targetId: id,
      details: {
        customerCode: customer.customer_code,
        username,
      },
    });
  })();
  const directory = directoryOf(customer.customer_code);
  const account = directory.accounts.find((row) => row.username === username);
  if (!account) throw new Error("追加後の読込に失敗しました");
  return issuedFrom(directory, account, password);
}

function assertCanChangeStatus(rows: UserRow[], target: UserRow, next: string): void {
  if (next !== "suspended" && next !== "deleted") return;
  const others = rows.filter((row) => row.id !== target.id);
  if (next === "deleted" && others.length === 0) {
    throw new Error("最後のログインは削除できません");
  }
  if (!isPrimaryRole(target.role)) return;
  const activeLeft = others.filter(
    (row) => isPrimaryRole(row.role) && row.status === "active"
  );
  const primaryLeft = others.filter((row) => isPrimaryRole(row.role));
  if (next === "deleted" && primaryLeft.length === 0) {
    throw new Error("主契約者の最後の1件は削除できません");
  }
  if (next === "deleted" && activeLeft.length === 0) {
    throw new Error("主契約者の最後の1件は削除できません");
  }
  if (
    next === "suspended" &&
    target.status === "active" &&
    activeLeft.length === 0
  ) {
    throw new Error("主契約者の最後の1件は停止できません");
  }
}

export function setHandoverAccountStatusV1(input: {
  customerCode: string;
  username: string;
  status: "active" | "suspended";
  actorLabel?: string;
}): HandoverAccountV1 {
  ensureDisplayNameColumn();
  const customer = loadCustomer(input.customerCode);
  const username = normalizeUsername(input.username);
  const next = input.status === "suspended" ? "suspended" : "active";
  const db = getDatabase();
  const saved = db.transaction(() => {
    const rows = loadUsers(customer.customer_id);
    const target = rows.find(
      (row) => row.username.toLowerCase() === username
    );
    if (!target) throw new Error("ユーザーが見つかりません");
    assertCanChangeStatus(rows, target, next);
    db.prepare(
      `UPDATE customer_users
       SET status = ?,
           disabled_at = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      next,
      next === "suspended" ? new Date().toISOString() : null,
      target.id
    );
    auditSafe({
      tenantId: customer.customer_id,
      actorLabel: input.actorLabel,
      action: "customer.account_status",
      targetId: target.id,
      details: {
        customerCode: customer.customer_code,
        username: target.username,
        status: next,
      },
    });
    return target.id;
  })();
  const account = directoryOf(customer.customer_code).accounts.find(
    (row) => row.id === saved
  );
  if (!account) throw new Error("状態の更新後に読めませんでした");
  return account;
}

export function deleteHandoverAccountV1(input: {
  customerCode: string;
  username: string;
  actorLabel?: string;
}): { ok: true; username: string } {
  ensureDisplayNameColumn();
  const customer = loadCustomer(input.customerCode);
  const username = normalizeUsername(input.username);
  const db = getDatabase();
  const removed = db.transaction(() => {
    const rows = loadUsers(customer.customer_id);
    const target = rows.find(
      (row) => row.username.toLowerCase() === username
    );
    if (!target) throw new Error("ユーザーが見つかりません");
    assertCanChangeStatus(rows, target, "deleted");
    db.prepare(
      `UPDATE customer_users
       SET status = 'deleted',
           disabled_at = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(new Date().toISOString(), target.id);
    auditSafe({
      tenantId: customer.customer_id,
      actorLabel: input.actorLabel,
      action: "customer.account_delete",
      targetId: target.id,
      details: {
        customerCode: customer.customer_code,
        username: target.username,
      },
    });
    return target.username;
  })();
  return { ok: true, username: removed };
}
