/**
 * バックアップと SSL 監視の
 * 最新結果。画面と health が読む。
 * 認証キーやパスの秘密は持たない。
 */

import fs from "fs";
import path from "path";
import { writeJsonAtomicV1 } from "./atomic-json-v1.js";
import {
  PERSISTENT_BACKUP_RETAIN_V1,
} from "./persistent-generation-backup-v1.js";
import { SSL_WATCH_HOST_V1 } from "./ssl-cert-expiry-watch-v1.js";

export interface InfraCareStatusV1 {
  backupDateKey: string | null;
  lastBackupAt: string | null;
  backupGenerationCount: number;
  backupOk: boolean;
  sslDateKey: string | null;
  sslCheckedAt: string | null;
  sslNotAfter: string | null;
  sslDaysRemaining: number | null;
  sslAlert: boolean;
  sslLastAlertDateKey: string | null;
}

export interface InfraCarePublicV1 {
  lastBackupAt: string | null;
  backupGenerationCount: number;
  backupRetain: number;
  backupOk: boolean;
  sslHost: string;
  sslDaysRemaining: number | null;
  sslNotAfter: string | null;
  sslCheckedAt: string | null;
  sslAlert: boolean;
}

const EMPTY: InfraCareStatusV1 = {
  backupDateKey: null,
  lastBackupAt: null,
  backupGenerationCount: 0,
  backupOk: false,
  sslDateKey: null,
  sslCheckedAt: null,
  sslNotAfter: null,
  sslDaysRemaining: null,
  sslAlert: false,
  sslLastAlertDateKey: null,
};

function statusPath(): string {
  const custom = String(
    process.env.TISLY_INFRA_CARE_STATUS ?? ""
  ).trim();
  if (custom) return custom;
  return path.join(
    process.cwd(),
    "data",
    "infra-care",
    "status-v1.json"
  );
}

export function readInfraCareStatusV1(): InfraCareStatusV1 {
  try {
    const raw = fs.readFileSync(statusPath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<InfraCareStatusV1>;
    return { ...EMPTY, ...parsed };
  } catch {
    return { ...EMPTY };
  }
}

export function writeInfraCareStatusV1(
  patch: Partial<InfraCareStatusV1>
): InfraCareStatusV1 {
  const next = { ...readInfraCareStatusV1(), ...patch };
  writeJsonAtomicV1(statusPath(), next);
  return next;
}

/** /api/health と社内画面向け。秘密は含めない */
export function infraCarePublicViewV1(): InfraCarePublicV1 {
  const status = readInfraCareStatusV1();
  return {
    lastBackupAt: status.lastBackupAt,
    backupGenerationCount: status.backupGenerationCount,
    backupRetain: PERSISTENT_BACKUP_RETAIN_V1,
    backupOk: status.backupOk,
    sslHost: SSL_WATCH_HOST_V1,
    sslDaysRemaining: status.sslDaysRemaining,
    sslNotAfter: status.sslNotAfter,
    sslCheckedAt: status.sslCheckedAt,
    sslAlert: status.sslAlert,
  };
}
