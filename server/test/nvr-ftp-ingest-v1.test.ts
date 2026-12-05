/**
 * H.VIEW の FTP 着信。
 * 隔離、クールダウン、14日削除を見る。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import {
  cleanupNvrSnapshotsV1,
  hasJpegMagicV1,
  ingestStableJpegV1,
  isNvrJpegNameV1,
  noteFtpFileStabilityV1,
  scanFtpInboxOnceV1,
} from "../src/nvr/nvr-ftp-ingest-v1.js";
import { createMemoryNvrSnapshotStoreV1, createSqliteNvrSnapshotStoreV1 } from "../src/nvr/nvr-ftp-store-v1.js";
import {
  customerMayViewNvrTenantV1,
  decideNvrFileAccessV1,
  loadNvrFtpTenantsV1,
} from "../src/nvr/nvr-ftp-tenant-v1.js";
import {
  keepCustomerBearerOnStaffNvrV1,
  nvrSnapshotTokenV1,
  resolveSurfaceAuthorizationV1,
} from "../public/js/tisly-auth-realm-v1.js";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function tenants() {
  return loadNvrFtpTenantsV1(path.join(os.tmpdir(), "tisly-nvr-missing.json"));
}

describe("nvr ftp ingest", () => {
  it("accepts jpeg names and magic", () => {
    assert.equal(isNvrJpegNameV1("cam.JPG"), true);
    assert.equal(isNvrJpegNameV1("cam.jpeg"), true);
    assert.equal(isNvrJpegNameV1("image.JPEG"), true);
    assert.equal(isNvrJpegNameV1(".cam.jpg"), false);
    assert.equal(isNvrJpegNameV1("cam.tmp"), false);
    assert.equal(hasJpegMagicV1(jpeg), true);
    assert.equal(hasJpegMagicV1(Buffer.from("nope")), false);
  });

  it("keeps itabashi private from other homes", () => {
    const tenant = tenants()[0];
    assert.equal(tenant.tenantCode, "TOMS001");
    assert.equal(customerMayViewNvrTenantV1("TOMS001", tenant), true);
    assert.equal(customerMayViewNvrTenantV1("TESTER001", tenant), true);
    assert.equal(customerMayViewNvrTenantV1("TOYOSHIMA001", tenant), false);
    assert.deepEqual(
      decideNvrFileAccessV1({
        viewerScope: "customer",
        viewerCode: "TOYOSHIMA001",
        tenant,
        tokenOk: true,
        fetchDest: "image",
      }),
      { ok: false, status: 403 }
    );
    assert.deepEqual(
      decideNvrFileAccessV1({
        viewerScope: "customer",
        viewerCode: "TOMS001",
        tenant,
        tokenOk: false,
        fetchDest: "image",
      }),
      { ok: true, status: 200 }
    );
    assert.deepEqual(
      decideNvrFileAccessV1({
        viewerScope: "anonymous",
        viewerCode: null,
        tenant,
        tokenOk: true,
        fetchDest: "document",
      }),
      { ok: true, status: 200 }
    );
    assert.deepEqual(
      decideNvrFileAccessV1({
        viewerScope: "anonymous",
        viewerCode: null,
        tenant,
        tokenOk: false,
        fetchDest: "image",
      }),
      { ok: false, status: 401 }
    );
    assert.deepEqual(
      decideNvrFileAccessV1({
        viewerScope: "anonymous",
        viewerCode: null,
        tenant,
        tokenOk: true,
        fetchDest: "image",
      }),
      { ok: true, status: 200 }
    );
    assert.deepEqual(
      decideNvrFileAccessV1({
        viewerScope: "platform",
        viewerCode: null,
        tenant,
        tokenOk: false,
        fetchDest: "document",
      }),
      { ok: true, status: 200 }
    );
  });

  it("moves a stable jpeg and cools down pushes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-nvr-"));
    const inbox = path.join(dir, "ftp");
    const snaps = path.join(dir, "snaps");
    const home = path.join(inbox, "TOMS001");
    fs.mkdirSync(home, { recursive: true });
    const store = createMemoryNvrSnapshotStoreV1();
    const calls: string[] = [];
    const notify = async (event: { id: string }) => {
      calls.push(event.id);
    };
    fs.writeFileSync(path.join(home, "a.jpg"), jpeg);
    const firstWait = await scanFtpInboxOnceV1({
      inboxDir: inbox,
      snapshotRoot: snaps,
      publicBase: "https://tisly.jp",
      tenants: tenants(),
      store,
      nowMs: 1_000,
      stableMs: 1_000,
      notify,
    });
    assert.equal(firstWait, 0);
    const first = await scanFtpInboxOnceV1({
      inboxDir: inbox,
      snapshotRoot: snaps,
      publicBase: "https://tisly.jp",
      tenants: tenants(),
      store,
      nowMs: 2_500,
      stableMs: 1_000,
      notify,
    });
    assert.equal(first, 1);
    assert.equal(calls.length, 1);
    assert.equal(fs.existsSync(path.join(home, "a.jpg")), false);
    const saved = fs.readdirSync(path.join(snaps, "TOMS001"));
    assert.match(saved[0], /^[0-9a-f-]{36}\.jpg$/i);

    fs.writeFileSync(path.join(home, "b.jpg"), jpeg);
    const secondOpts = {
      inboxDir: inbox,
      snapshotRoot: snaps,
      publicBase: "https://tisly.jp",
      tenants: tenants(),
      store,
      nowMs: 3_000,
      stableMs: 0,
      notify,
    };
    await scanFtpInboxOnceV1(secondOpts);
    await scanFtpInboxOnceV1(secondOpts);
    assert.equal(calls.length, 1);
    assert.equal(store.listRecent(10).length, 2);

    fs.writeFileSync(path.join(home, "c.jpg"), jpeg);
    const thirdOpts = {
      ...secondOpts,
      nowMs: 20_000,
    };
    await scanFtpInboxOnceV1(thirdOpts);
    await scanFtpInboxOnceV1(thirdOpts);
    assert.equal(calls.length, 2);
  });

  it("ingests nested uppercase H.VIEW jpegs", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-nvr-nest-"));
    const inbox = path.join(dir, "ftp");
    const nested = path.join(inbox, "TOMS001", "20261205", "D1");
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, "image.JPG"), jpeg);
    fs.writeFileSync(path.join(nested, "photo.JPEG"), jpeg);
    fs.writeFileSync(path.join(nested, "readme.txt"), Buffer.from("keep"));
    const store = createMemoryNvrSnapshotStoreV1();
    const calls: string[] = [];
    const opts = {
      inboxDir: inbox,
      snapshotRoot: path.join(dir, "snaps"),
      publicBase: "https://tisly.jp",
      tenants: tenants(),
      store,
      nowMs: 5_000,
      stableMs: 0,
      notify: async (event: { id: string }) => {
        calls.push(event.id);
      },
    };
    assert.equal(await scanFtpInboxOnceV1(opts), 0);
    const stored = await scanFtpInboxOnceV1(opts);
    assert.equal(stored, 2);
    assert.equal(calls.length, 1);
    assert.equal(fs.existsSync(path.join(nested, "image.JPG")), false);
    assert.equal(fs.existsSync(path.join(nested, "photo.JPEG")), false);
    assert.equal(fs.readFileSync(path.join(nested, "readme.txt"), "utf8"), "keep");
    assert.equal(store.listRecent(10).length, 2);
  });

  it("leaves non-jpeg files in the inbox", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-nvr-txt-"));
    const home = path.join(dir, "ftp", "TOMS001");
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, "note.jpg");
    fs.writeFileSync(file, Buffer.from("not-a-jpeg"));
    const store = createMemoryNvrSnapshotStoreV1();
    const result = await ingestStableJpegV1({
      tenant: tenants()[0],
      sourcePath: file,
      nowMs: Date.now(),
      store,
      snapshotRoot: path.join(dir, "snaps"),
      publicBase: "https://tisly.jp",
    });
    assert.equal(result, null);
    assert.equal(fs.existsSync(file), true);
  });

  it("deletes snapshots older than 14 days", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tisly-nvr-old-"));
    const store = createMemoryNvrSnapshotStoreV1();
    const file = path.join(dir, "old.jpg");
    fs.writeFileSync(file, jpeg);
    const old = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
    store.insert({
      id: "11111111-1111-1111-1111-111111111111",
      customerCode: "TOMS001",
      securitySiteId: "SEC-JP-ITABASHI-LIVE",
      homeSiteId: "HOME-JP-ITABASHI-LIVE",
      displayName: "板橋自宅",
      filePath: file,
      viewToken: "tok",
      sourceName: "old.jpg",
      bytes: jpeg.length,
      createdAt: old,
      notifiedAt: old,
    });
    const removed = cleanupNvrSnapshotsV1({
      store,
      nowMs: Date.now(),
      retentionMs: 14 * 24 * 60 * 60 * 1000,
      snapshotRoot: dir,
    });
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(file), false);
    assert.equal(store.listRecent(10).length, 0);
  });

  it("waits until the upload size stops changing", () => {
    const state = new Map<string, { size: number; since: number }>();
    assert.equal(noteFtpFileStabilityV1(state, "a.jpg", 10, 1000, 1000), "wait");
    assert.equal(noteFtpFileStabilityV1(state, "a.jpg", 20, 1100, 1000), "wait");
    assert.equal(noteFtpFileStabilityV1(state, "a.jpg", 20, 1500, 1000), "wait");
    assert.equal(noteFtpFileStabilityV1(state, "a.jpg", 20, 2200, 1000), "ready");
  });

  it("stores rows in sqlite", () => {
    const db = new Database(":memory:");
    const store = createSqliteNvrSnapshotStoreV1(db);
    store.insert({
      id: "22222222-2222-2222-2222-222222222222",
      customerCode: "TOMS001",
      securitySiteId: "SEC-JP-ITABASHI-LIVE",
      homeSiteId: "HOME-JP-ITABASHI-LIVE",
      displayName: "板橋自宅",
      filePath: "/tmp/a.jpg",
      viewToken: "secret",
      sourceName: "a.jpg",
      bytes: 4,
      createdAt: "2026-12-05T00:00:00.000Z",
      notifiedAt: null,
    });
    assert.equal(store.get("22222222-2222-2222-2222-222222222222")?.customerCode, "TOMS001");
    store.markNotified("22222222-2222-2222-2222-222222222222", "2026-12-05T00:00:01.000Z");
    assert.equal(
      store.latestNotifiedAt("TOMS001"),
      "2026-12-05T00:00:01.000Z"
    );
    db.close();
  });

  it("keeps the ftp setup script free of a saved password", () => {
    const root = path.resolve(process.cwd(), "..");
    const setup = fs.readFileSync(path.join(root, "scripts/setup-tisly-vsftpd.sh"), "utf8");
    const add = fs.readFileSync(path.join(root, "scripts/add_ftp_tenant.sh"), "utf8");
    const parents = fs.readFileSync(path.join(root, "scripts/tisly-ftp-parents.c"), "utf8");
    assert.match(setup, /listen_port=55221/);
    assert.match(setup, /pasv_min_port=40000/);
    assert.match(setup, /pasv_max_port=40100/);
    assert.match(setup, /chroot_local_user=YES/);
    assert.match(setup, /local_umask=022/);
    assert.match(setup, /idle_session_timeout=7200/);
    assert.match(setup, /connect_from_port_20=YES/);
    assert.match(setup, /xferlog_file=\/var\/log\/vsftpd\.log/);
    assert.doesNotMatch(setup, /log_ftp_protocol=YES/);
    assert.match(setup, /install-tisly-ftp-parents\.sh/);
    assert.match(parents, /geteuid/);
    assert.match(parents, /ENOENT/);
    assert.match(setup, /toms001/);
    assert.match(add, /TOMS001/);
    assert.match(add, /CRED_FILE/);
    assert.doesNotMatch(setup, /FTP_PASSWORD=/);
    assert.doesNotMatch(add, /password123/i);
  });

  it("uses a customer login on /app for snapshot reads", () => {
    const future = Math.floor(Date.now() / 1000) + 3600;
    const past = Math.floor(Date.now() / 1000) - 3600;
    const encode = (payload: Record<string, unknown>) => {
      const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
      return `h.${body}.s`;
    };
    const staff = encode({ scope: "platform", role: "admin", exp: future });
    const customer = encode({ scope: "customer", role: "owner", exp: future });
    const expiredStaff = encode({ scope: "platform", role: "admin", exp: past });
    assert.equal(
      nvrSnapshotTokenV1({
        surface: "staff",
        staff: "",
        customer,
        legacyAdmin: customer,
        legacySession: "",
      }),
      customer
    );
    assert.equal(
      nvrSnapshotTokenV1({
        surface: "staff",
        staff,
        customer,
        legacyAdmin: customer,
        legacySession: customer,
      }),
      staff
    );
    assert.equal(
      nvrSnapshotTokenV1({
        surface: "staff",
        staff: expiredStaff,
        customer,
        legacyAdmin: expiredStaff,
        legacySession: "",
      }),
      customer
    );
    assert.equal(
      keepCustomerBearerOnStaffNvrV1({
        surface: "staff",
        url: "/api/nvr-ftp/v1/snapshots?siteId=SEC-JP-ITABASHI-LIVE",
        wanted: "",
        existingRealm: "customer",
      }),
      true
    );
    assert.equal(
      keepCustomerBearerOnStaffNvrV1({
        surface: "staff",
        url: "/api/home/v1/chatter-protect/release",
        wanted: "",
        existingRealm: "customer",
      }),
      false
    );
  });

  it("keeps the logged-in customer token on /app when no staff token exists", () => {
    const customer = "customer-session-token";
    const staff = "staff-session-token";
    assert.equal(
      resolveSurfaceAuthorizationV1({
        surface: "staff",
        existing: customer,
        existingRealm: "customer",
        staff: "",
        customer,
      }),
      customer
    );
    assert.equal(
      resolveSurfaceAuthorizationV1({
        surface: "staff",
        existing: customer,
        existingRealm: "customer",
        staff,
        customer,
      }),
      staff
    );
    assert.equal(
      resolveSurfaceAuthorizationV1({
        surface: "staff",
        existing: "stray",
        existingRealm: "customer",
        staff: "",
        customer: "",
      }),
      ""
    );
    assert.equal(
      resolveSurfaceAuthorizationV1({
        surface: "customer",
        existing: customer,
        existingRealm: "customer",
        staff,
        customer,
      }),
      customer
    );
  });
});
