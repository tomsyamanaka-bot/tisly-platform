/**
 * /var/tisly/ftp を秒間隔で見て、
 * 古い画像は1時間ごとに消す。
 */

import { config } from "../config.js";
import { deliverNvrFtpAlertV1 } from "./nvr-ftp-deliver-v1.js";
import {
  cleanupNvrSnapshotsV1,
  scanFtpInboxOnceV1,
} from "./nvr-ftp-ingest-v1.js";
import { getNvrSnapshotStoreV1 } from "./nvr-ftp-store-v1.js";
import {
  NVR_FTP_RETENTION_MS_V1,
  NVR_FTP_STABLE_MS_V1,
  defaultNvrFtpInboxDirV1,
  defaultNvrSnapshotDirV1,
  loadNvrFtpTenantsV1,
} from "./nvr-ftp-tenant-v1.js";

let started = false;
let scanning = false;

async function scanOnce(): Promise<void> {
  if (scanning) return;
  scanning = true;
  try {
    const store = await getNvrSnapshotStoreV1();
    const stored = await scanFtpInboxOnceV1({
      inboxDir: defaultNvrFtpInboxDirV1(),
      snapshotRoot: defaultNvrSnapshotDirV1(),
      publicBase: config.publicUrl,
      tenants: loadNvrFtpTenantsV1(),
      store,
      nowMs: Date.now(),
      stableMs: NVR_FTP_STABLE_MS_V1,
      notify: deliverNvrFtpAlertV1,
    });
    if (stored > 0) {
      console.log(`[nvr-ftp] stored ${stored}`);
    }
  } finally {
    scanning = false;
  }
}

function cleanupOnce(): void {
  void getNvrSnapshotStoreV1()
    .then((store) => {
      const removed = cleanupNvrSnapshotsV1({
        store,
        nowMs: Date.now(),
        retentionMs: NVR_FTP_RETENTION_MS_V1,
        snapshotRoot: defaultNvrSnapshotDirV1(),
      });
      if (removed > 0) {
        console.log(`[nvr-ftp] cleaned ${removed}`);
      }
    })
    .catch((err) => {
      console.error(
        "[nvr-ftp] cleanup",
        err instanceof Error ? err.message : err
      );
    });
}

export function startNvrFtpIngestV1(): void {
  if (started) return;
  started = true;
  const scanTimer = setInterval(() => {
    void scanOnce().catch((err) => {
      console.error(
        "[nvr-ftp] scan",
        err instanceof Error ? err.message : err
      );
    });
  }, 1000);
  scanTimer.unref?.();
  const cleanTimer = setInterval(cleanupOnce, 60 * 60 * 1000);
  cleanTimer.unref?.();
  cleanupOnce();
  void scanOnce().catch((err) => {
    console.error(
      "[nvr-ftp] scan",
      err instanceof Error ? err.message : err
    );
  });
  console.log(
    `[nvr-ftp] watching ${defaultNvrFtpInboxDirV1()} recursive`
  );
}
