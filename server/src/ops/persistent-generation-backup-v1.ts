/**
 * 永続データ（JSON と SQLite）の
 * 世代バックアップ。
 * JST 3 時以降にその日の 1 回を作り、
 * 直近 14 世代だけ残す。
 * 認証キーや .env はコピーしない。
 */

import fs from "fs";
import path from "path";

export const PERSISTENT_BACKUP_RETAIN_V1 = 14;
export const PERSISTENT_BACKUP_HOUR_JST_V1 = 3;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface PersistentBackupResultV1 {
  ok: boolean;
  backupDir: string;
  copied: string[];
  deleted: string[];
  errors: string[];
  finishedAt: string;
  generationCount: number;
}

export interface PersistentBackupOptionsV1 {
  dataDir?: string;
  dbFile?: string | null;
  backupRoot?: string;
  now?: Date;
  retain?: number;
  knowledgeCardsDir?: string | null;
}

/** JST の日付キー（YYYY-MM-DD） */
export function jstDateKeyV1(now: Date = new Date()): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${jst.getUTCFullYear()}-` +
    `${p(jst.getUTCMonth() + 1)}-${p(jst.getUTCDate())}`
  );
}

/** JST の時（0〜23） */
export function jstHourV1(now: Date = new Date()): number {
  return new Date(now.getTime() + JST_OFFSET_MS).getUTCHours();
}

/**
 * その日のバックアップがまだで、
 * JST 3 時を過ぎていれば実行する。
 */
export function persistentBackupDueV1(
  lastDateKey: string | null,
  now: Date = new Date()
): boolean {
  if (jstHourV1(now) < PERSISTENT_BACKUP_HOUR_JST_V1) {
    return false;
  }
  return lastDateKey !== jstDateKeyV1(now);
}

/** 世代フォルダ名。コロンは使わない */
export function backupGenerationStampV1(now: Date = new Date()): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    `${jst.getUTCFullYear()}${p(jst.getUTCMonth() + 1)}` +
    `${p(jst.getUTCDate())}-` +
    `${p(jst.getUTCHours())}${p(jst.getUTCMinutes())}` +
    `${p(jst.getUTCSeconds())}-` +
    `${p(jst.getUTCMilliseconds(), 3)}`
  );
}

/** 古い世代を消し、残した名前を返す */
export function pruneBackupGenerationsV1(
  backupRoot: string,
  retain = PERSISTENT_BACKUP_RETAIN_V1
): string[] {
  if (!fs.existsSync(backupRoot)) return [];
  const names = fs
    .readdirSync(backupRoot, { withFileTypes: true })
    .filter((ent) => ent.isDirectory())
    .map((ent) => ent.name)
    .sort();
  const extra = names.length - retain;
  if (extra <= 0) return [];
  const deleted: string[] = [];
  for (const name of names.slice(0, extra)) {
    fs.rmSync(path.join(backupRoot, name), {
      recursive: true,
      force: true,
    });
    deleted.push(name);
  }
  return deleted;
}

function listTopLevelJson(dataDir: string): string[] {
  if (!fs.existsSync(dataDir)) return [];
  return fs
    .readdirSync(dataDir, { withFileTypes: true })
    .filter(
      (ent) =>
        ent.isFile() &&
        ent.name.endsWith(".json") &&
        !ent.name.startsWith("test-")
    )
    .map((ent) => path.join(dataDir, ent.name));
}

async function copyEntry(src: string, dest: string): Promise<void> {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.cpSync(src, dest, { recursive: true });
    return;
  }
  if (src.toLowerCase().endsWith(".db")) {
    try {
      const dbMod = await import("../db/database.js");
      if (path.resolve(dbMod.getDbPath()) === path.resolve(src)) {
        await dbMod.getDatabase().backup(dest);
        return;
      }
    } catch {
      /* ライブ DB でなければ通常コピー */
    }
  }
  fs.copyFileSync(src, dest);
}

/**
 * 顧客設定・ライフサイクル・
 * SQLite（Push 購読とイベント）を
 * 世代ディレクトリへコピーする。
 */
export async function runPersistentGenerationBackupV1(
  options: PersistentBackupOptionsV1 = {}
): Promise<PersistentBackupResultV1> {
  const now = options.now ?? new Date();
  const dataDir =
    options.dataDir ?? path.join(process.cwd(), "data");
  const backupRoot =
    options.backupRoot ??
    path.join(dataDir, "persistent-backups");
  const retain = options.retain ?? PERSISTENT_BACKUP_RETAIN_V1;
  const stamp = backupGenerationStampV1(now);
  const backupDir = path.join(backupRoot, stamp);
  fs.mkdirSync(backupDir, { recursive: true });

  const copied: string[] = [];
  const errors: string[] = [];
  const sources: { src: string; dest: string }[] = [];

  for (const file of listTopLevelJson(dataDir)) {
    sources.push({
      src: file,
      dest: path.join(backupDir, "json", path.basename(file)),
    });
  }

  const cards =
    options.knowledgeCardsDir === undefined
      ? path.join(dataDir, "knowledge", "KnowledgeCards")
      : options.knowledgeCardsDir;
  if (cards && fs.existsSync(cards)) {
    sources.push({
      src: cards,
      dest: path.join(backupDir, "knowledge-cards"),
    });
  }

  let dbFile = options.dbFile;
  if (dbFile === undefined) {
    try {
      const { config } = await import("../config.js");
      dbFile = config.dbPath;
    } catch {
      dbFile = null;
    }
  }
  if (dbFile && fs.existsSync(dbFile)) {
    sources.push({
      src: dbFile,
      dest: path.join(backupDir, "database", path.basename(dbFile)),
    });
  }

  for (const item of sources) {
    try {
      await copyEntry(item.src, item.dest);
      copied.push(path.relative(backupDir, item.dest));
    } catch (err) {
      errors.push(
        `${item.src}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  const finishedAt = new Date().toISOString();
  const manifest = {
    finishedAt,
    retain,
    copied,
    errors,
    note: "secrets such as .env are not included",
  };
  fs.mkdirSync(backupDir, { recursive: true });
  const { writeJsonAtomicV1 } = await import("./atomic-json-v1.js");
  writeJsonAtomicV1(
    path.join(backupDir, "manifest.json"),
    manifest
  );
  copied.push("manifest.json");

  const deleted = pruneBackupGenerationsV1(backupRoot, retain);
  const generationCount = fs
    .readdirSync(backupRoot, { withFileTypes: true })
    .filter((ent) => ent.isDirectory()).length;

  return {
    ok: errors.length === 0,
    backupDir,
    copied,
    deleted,
    errors,
    finishedAt,
    generationCount,
  };
}
