/**
 * 検知スクショの台帳。
 * 画像本体は配信用ディレクトリに置く。
 */

import Database from "better-sqlite3";

export interface NvrSnapshotRowV1 {
  id: string;
  customerCode: string;
  securitySiteId: string;
  homeSiteId: string;
  displayName: string;
  filePath: string;
  viewToken: string;
  sourceName: string;
  bytes: number;
  createdAt: string;
  notifiedAt: string | null;
}

export interface NvrSnapshotStoreV1 {
  insert(row: NvrSnapshotRowV1): void;
  get(id: string): NvrSnapshotRowV1 | null;
  listRecent(limit: number): NvrSnapshotRowV1[];
  latestNotifiedAt(customerCode: string): string | null;
  markNotified(id: string, at: string): void;
  deleteOlderThan(iso: string): NvrSnapshotRowV1[];
}

const CREATE_SQL = `
  CREATE TABLE IF NOT EXISTS nvr_ftp_snapshots_v1 (
    id TEXT PRIMARY KEY,
    customer_code TEXT NOT NULL,
    security_site_id TEXT NOT NULL,
    home_site_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    view_token TEXT NOT NULL,
    source_name TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    notified_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_nvr_ftp_snap_customer
    ON nvr_ftp_snapshots_v1(customer_code, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_nvr_ftp_snap_created
    ON nvr_ftp_snapshots_v1(created_at DESC);
`;

function fromRow(row: Record<string, unknown>): NvrSnapshotRowV1 {
  return {
    id: String(row.id),
    customerCode: String(row.customer_code),
    securitySiteId: String(row.security_site_id),
    homeSiteId: String(row.home_site_id),
    displayName: String(row.display_name),
    filePath: String(row.file_path),
    viewToken: String(row.view_token),
    sourceName: String(row.source_name),
    bytes: Number(row.bytes) || 0,
    createdAt: String(row.created_at),
    notifiedAt: row.notified_at != null ? String(row.notified_at) : null,
  };
}

export function createMemoryNvrSnapshotStoreV1(): NvrSnapshotStoreV1 {
  const rows: NvrSnapshotRowV1[] = [];
  return {
    insert(row) {
      rows.unshift({ ...row });
    },
    get(id) {
      return rows.find((row) => row.id === id) ?? null;
    },
    listRecent(limit) {
      return rows
        .slice()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },
    latestNotifiedAt(customerCode) {
      const hits = rows
        .filter(
          (row) =>
            row.customerCode === customerCode && row.notifiedAt
        )
        .sort(
          (a, b) =>
            Date.parse(b.notifiedAt || "") - Date.parse(a.notifiedAt || "")
        );
      return hits[0]?.notifiedAt ?? null;
    },
    markNotified(id, at) {
      const row = rows.find((item) => item.id === id);
      if (row) row.notifiedAt = at;
    },
    deleteOlderThan(iso) {
      const cutoff = Date.parse(iso);
      const removed = rows.filter(
        (row) => Date.parse(row.createdAt) < cutoff
      );
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (Date.parse(rows[i].createdAt) < cutoff) rows.splice(i, 1);
      }
      return removed.map((row) => ({ ...row }));
    },
  };
}

export function createSqliteNvrSnapshotStoreV1(
  db: Database.Database
): NvrSnapshotStoreV1 {
  db.exec(CREATE_SQL);
  return {
    insert(row) {
      db.prepare(
        `INSERT INTO nvr_ftp_snapshots_v1 (
          id, customer_code, security_site_id, home_site_id,
          display_name, file_path, view_token, source_name,
          bytes, created_at, notified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        row.id,
        row.customerCode,
        row.securitySiteId,
        row.homeSiteId,
        row.displayName,
        row.filePath,
        row.viewToken,
        row.sourceName,
        row.bytes,
        row.createdAt,
        row.notifiedAt
      );
    },
    get(id) {
      const row = db
        .prepare(`SELECT * FROM nvr_ftp_snapshots_v1 WHERE id = ?`)
        .get(id) as Record<string, unknown> | undefined;
      return row ? fromRow(row) : null;
    },
    listRecent(limit) {
      const rows = db
        .prepare(
          `SELECT * FROM nvr_ftp_snapshots_v1
           ORDER BY created_at DESC LIMIT ?`
        )
        .all(limit) as Array<Record<string, unknown>>;
      return rows.map(fromRow);
    },
    latestNotifiedAt(customerCode) {
      const row = db
        .prepare(
          `SELECT notified_at FROM nvr_ftp_snapshots_v1
           WHERE customer_code = ? AND notified_at IS NOT NULL
           ORDER BY notified_at DESC LIMIT 1`
        )
        .get(customerCode) as { notified_at: string } | undefined;
      return row?.notified_at ?? null;
    },
    markNotified(id, at) {
      db.prepare(
        `UPDATE nvr_ftp_snapshots_v1 SET notified_at = ? WHERE id = ?`
      ).run(at, id);
    },
    deleteOlderThan(iso) {
      const rows = db
        .prepare(
          `SELECT * FROM nvr_ftp_snapshots_v1 WHERE created_at < ?`
        )
        .all(iso) as Array<Record<string, unknown>>;
      db.prepare(
        `DELETE FROM nvr_ftp_snapshots_v1 WHERE created_at < ?`
      ).run(iso);
      return rows.map(fromRow);
    },
  };
}

let singleton: NvrSnapshotStoreV1 | null = null;

export async function getNvrSnapshotStoreV1(): Promise<NvrSnapshotStoreV1> {
  if (!singleton) {
    const { getDatabase } = await import("../db/database.js");
    singleton = createSqliteNvrSnapshotStoreV1(getDatabase());
  }
  return singleton;
}
