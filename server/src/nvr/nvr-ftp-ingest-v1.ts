/**
 * FTP に着いた JPEG の書き込み完了を見て、
 * UUID 名へ移してから通知可否を決める。
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  NVR_FTP_COOLDOWN_MS_V1,
  NVR_FTP_MAX_BYTES_V1,
  type NvrFtpTenantV1,
} from "./nvr-ftp-tenant-v1.js";
import type {
  NvrSnapshotRowV1,
  NvrSnapshotStoreV1,
} from "./nvr-ftp-store-v1.js";

export interface NvrFtpNotifyEventV1 {
  id: string;
  customerCode: string;
  homeSiteId: string;
  securitySiteId: string;
  displayName: string;
  createdAt: string;
  appPath: string;
  pushUrl: string;
  sourceName: string;
}

export interface NvrFtpIngestResultV1 {
  id: string;
  stored: boolean;
  notified: boolean;
  appPath: string;
  pushUrl: string;
  row: NvrSnapshotRowV1;
}

const stableState = new Map<string, { size: number; since: number }>();
const scanNotes = new Set<string>();

/** 同じ経路のログは一度だけ出す。 */
function noteScanV1(level: "log" | "error", line: string): void {
  if (scanNotes.has(line)) return;
  if (scanNotes.size > 4000) scanNotes.clear();
  scanNotes.add(line);
  if (level === "error") console.error(line);
  else console.log(line);
}

export function isNvrJpegNameV1(name: string): boolean {
  const base = path.basename(name);
  if (!base || base.startsWith(".")) return false;
  return /\.jpe?g$/i.test(base);
}

export function hasJpegMagicV1(buf: Buffer): boolean {
  return (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  );
}

export function isPathInsideRootV1(filePath: string, root: string): boolean {
  const file = path.resolve(filePath);
  const base = path.resolve(root);
  const rel = path.relative(base, file);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function buildNvrAppPathV1(id: string): string {
  return `/api/nvr-ftp/v1/file/${id}`;
}

export function buildNvrPushUrlV1(
  publicBase: string,
  id: string,
  token: string
): string {
  const root = publicBase.replace(/\/$/, "");
  const query = new URLSearchParams({ k: token });
  return `${root}/api/nvr-ftp/v1/file/${id}?${query.toString()}`;
}

export function tokenMatchesV1(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** サイズが止まってから安定待ちを満たす */
export function noteFtpFileStabilityV1(
  state: Map<string, { size: number; since: number }>,
  filePath: string,
  size: number,
  nowMs: number,
  stableMs: number
): "wait" | "ready" {
  if (size <= 0) {
    state.delete(filePath);
    return "wait";
  }
  const prev = state.get(filePath);
  if (!prev || prev.size !== size) {
    state.set(filePath, { size, since: nowMs });
    return "wait";
  }
  if (nowMs - prev.since >= stableMs) return "ready";
  return "wait";
}

export function cooldownOpenV1(
  lastNotifiedAt: string | null,
  nowMs: number,
  cooldownMs = NVR_FTP_COOLDOWN_MS_V1
): boolean {
  if (!lastNotifiedAt) return true;
  const last = Date.parse(lastNotifiedAt);
  if (!Number.isFinite(last)) return true;
  return nowMs - last >= cooldownMs;
}

function moveIntoSnapshotV1(source: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(source, dest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "EXDEV") throw err;
    fs.copyFileSync(source, dest);
    fs.unlinkSync(source);
  }
  try {
    fs.chmodSync(dest, 0o640);
  } catch {
    /* Windows では権限を変えない */
  }
}

export async function ingestStableJpegV1(input: {
  tenant: NvrFtpTenantV1;
  sourcePath: string;
  nowMs: number;
  store: NvrSnapshotStoreV1;
  snapshotRoot: string;
  publicBase: string;
  cooldownMs?: number;
  notify?: (event: NvrFtpNotifyEventV1) => Promise<void>;
}): Promise<NvrFtpIngestResultV1 | null> {
  const head = Buffer.alloc(3);
  const fd = fs.openSync(input.sourcePath, "r");
  try {
    fs.readSync(fd, head, 0, 3, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (!hasJpegMagicV1(head)) return null;
  const bytes = fs.statSync(input.sourcePath).size;
  if (bytes <= 0 || bytes > NVR_FTP_MAX_BYTES_V1) return null;
  const id = crypto.randomUUID();
  const viewToken = crypto.randomBytes(24).toString("hex");
  const dest = path.join(
    input.snapshotRoot,
    input.tenant.customerCode,
    `${id}.jpg`
  );
  moveIntoSnapshotV1(input.sourcePath, dest);
  const createdAt = new Date(input.nowMs).toISOString();
  const appPath = buildNvrAppPathV1(id);
  const pushUrl = buildNvrPushUrlV1(input.publicBase, id, viewToken);
  const row: NvrSnapshotRowV1 = {
    id,
    customerCode: input.tenant.customerCode,
    securitySiteId: input.tenant.securitySiteId,
    homeSiteId: input.tenant.homeSiteId,
    displayName: input.tenant.displayName,
    filePath: dest,
    viewToken,
    sourceName: path.basename(input.sourcePath),
    bytes,
    createdAt,
    notifiedAt: null,
  };
  input.store.insert(row);
  const cooldownMs = input.cooldownMs ?? NVR_FTP_COOLDOWN_MS_V1;
  const open = cooldownOpenV1(
    input.store.latestNotifiedAt(input.tenant.customerCode),
    input.nowMs,
    cooldownMs
  );
  if (open && input.notify) {
    await input.notify({
      id,
      customerCode: input.tenant.customerCode,
      homeSiteId: input.tenant.homeSiteId,
      securitySiteId: input.tenant.securitySiteId,
      displayName: input.tenant.displayName,
      createdAt,
      appPath,
      pushUrl,
      sourceName: row.sourceName,
    });
    input.store.markNotified(id, createdAt);
    row.notifiedAt = createdAt;
  }
  return {
    id,
    stored: true,
    notified: Boolean(open && input.notify),
    appPath,
    pushUrl,
    row,
  };
}

/**
 * リンクは辿らない。
 * 種別不明のときは lstat で見る。
 */
function classifyFtpEntryV1(
  dirent: fs.Dirent,
  full: string
): "dir" | "file" | "skip" {
  if (dirent.isSymbolicLink()) return "skip";
  if (dirent.isDirectory()) return "dir";
  if (dirent.isFile()) return "file";
  try {
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink()) return "skip";
    if (st.isDirectory()) return "dir";
    if (st.isFile()) return "file";
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    noteScanV1("error", `[nvr-ftp] stat failed ${full} ${code}`);
  }
  return "skip";
}

/**
 * 現場フォルダの配下を再帰で全部見る。
 * jpg と jpeg は大文字でも拾う。
 * 読めない経路は一度だけログに残す。
 */
function walkJpegsV1(dir: string, out: string[]): void {
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    noteScanV1("error", `[nvr-ftp] readdir failed ${dir} ${code}`);
    return;
  }
  for (const ent of entries) {
    if (!ent.name || ent.name.startsWith(".")) continue;
    const full = path.join(dir, ent.name);
    const kind = classifyFtpEntryV1(ent, full);
    if (kind === "dir") {
      noteScanV1("log", `[nvr-ftp] subdir ${full}`);
      walkJpegsV1(full, out);
      continue;
    }
    if (kind !== "file") continue;
    if (!isNvrJpegNameV1(ent.name)) {
      noteScanV1("log", `[nvr-ftp] ignore ${full}`);
      continue;
    }
    noteScanV1("log", `[nvr-ftp] seen ${full}`);
    out.push(full);
  }
}

export async function scanFtpInboxOnceV1(input: {
  inboxDir: string;
  snapshotRoot: string;
  publicBase: string;
  tenants: readonly NvrFtpTenantV1[];
  store: NvrSnapshotStoreV1;
  nowMs: number;
  stableMs: number;
  maxBytes?: number;
  notify?: (event: NvrFtpNotifyEventV1) => Promise<void>;
}): Promise<number> {
  const maxBytes = input.maxBytes ?? NVR_FTP_MAX_BYTES_V1;
  if (!fs.existsSync(input.inboxDir)) return 0;
  let stored = 0;
  for (const tenant of input.tenants) {
    const dir = path.join(input.inboxDir, tenant.tenantCode);
    if (!fs.existsSync(dir)) continue;
    const files: string[] = [];
    walkJpegsV1(dir, files);
    for (const file of files) {
      let size = 0;
      try {
        size = fs.statSync(file).size;
      } catch {
        stableState.delete(file);
        continue;
      }
      if (size > maxBytes) {
        try {
          fs.renameSync(file, `${file}.oversize`);
        } catch {
          /* 次回もう一度 */
        }
        stableState.delete(file);
        continue;
      }
      const flag = noteFtpFileStabilityV1(
        stableState,
        file,
        size,
        input.nowMs,
        input.stableMs
      );
      if (flag !== "ready") continue;
      let again = size;
      try {
        again = fs.statSync(file).size;
      } catch {
        stableState.delete(file);
        continue;
      }
      if (again !== size) {
        noteFtpFileStabilityV1(
          stableState,
          file,
          again,
          input.nowMs,
          input.stableMs
        );
        continue;
      }
      try {
        const result = await ingestStableJpegV1({
          tenant,
          sourcePath: file,
          nowMs: input.nowMs,
          store: input.store,
          snapshotRoot: input.snapshotRoot,
          publicBase: input.publicBase,
          notify: input.notify,
        });
        stableState.delete(file);
        if (result?.stored) stored += 1;
      } catch (err) {
        console.error(
          "[nvr-ftp] ingest failed",
          tenant.tenantCode,
          err instanceof Error ? err.message : err
        );
      }
    }
  }
  return stored;
}

export function cleanupNvrSnapshotsV1(input: {
  store: NvrSnapshotStoreV1;
  nowMs: number;
  retentionMs: number;
  snapshotRoot: string;
}): number {
  const cutoff = new Date(input.nowMs - input.retentionMs).toISOString();
  const removed = input.store.deleteOlderThan(cutoff);
  for (const row of removed) {
    if (!isPathInsideRootV1(row.filePath, input.snapshotRoot)) continue;
    try {
      fs.unlinkSync(row.filePath);
    } catch {
      /* ファイルが先に無い */
    }
  }
  return removed.length;
}
