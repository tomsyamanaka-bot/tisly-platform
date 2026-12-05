/**
 * 検知スクショの一覧と本体。
 * 施主は自邸以外を 403 にする。
 */

import fs from "fs";
import path from "path";
import { Router } from "express";
import { resolveAnySession } from "../../auth/customer-auth.js";
import {
  customerMayViewNvrTenantV1,
  decideNvrFileAccessV1,
  defaultNvrSnapshotDirV1,
  loadNvrFtpTenantsV1,
  tenantForCustomerCodeV1,
} from "../../nvr/nvr-ftp-tenant-v1.js";
import { getNvrSnapshotStoreV1 } from "../../nvr/nvr-ftp-store-v1.js";
import {
  isPathInsideRootV1,
  tokenMatchesV1,
} from "../../nvr/nvr-ftp-ingest-v1.js";

export const nvrFtpRouter = Router();

function bearerToken(header: string | undefined): string | undefined {
  if (!header?.startsWith("Bearer ")) return undefined;
  const token = header.slice(7).trim();
  return token || undefined;
}

function viewerOf(header: string | undefined): {
  scope: "customer" | "platform" | "anonymous";
  code: string | null;
} {
  const session = resolveAnySession(bearerToken(header));
  if (!session) return { scope: "anonymous", code: null };
  if (session.scope === "customer") {
    return {
      scope: "customer",
      code: session.customerCode || null,
    };
  }
  return { scope: "platform", code: null };
}

nvrFtpRouter.get("/snapshots", async (req, res) => {
  const viewer = viewerOf(req.header("authorization"));
  if (viewer.scope === "anonymous") {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }
  const tenants = loadNvrFtpTenantsV1();
  const siteId = String(req.query.siteId ?? "").trim();
  const store = await getNvrSnapshotStoreV1();
  const rows = store.listRecent(80).filter((row) => {
    const tenant = tenantForCustomerCodeV1(tenants, row.customerCode);
    if (viewer.scope === "customer") {
      if (!tenant || !customerMayViewNvrTenantV1(viewer.code, tenant)) {
        return false;
      }
    }
    if (!siteId) return true;
    return (
      row.securitySiteId === siteId ||
      row.homeSiteId === siteId ||
      row.customerCode === siteId
    );
  });
  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    items: rows.slice(0, 12).map((row) => ({
      id: row.id,
      at: row.createdAt,
      label: row.displayName,
      sourceName: row.sourceName,
      customerCode: row.customerCode,
      securitySiteId: row.securitySiteId,
      imagePath: `/api/nvr-ftp/v1/file/${row.id}`,
    })),
  });
});

nvrFtpRouter.get("/file/:id", async (req, res) => {
  const id = String(req.params.id || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    res.status(404).json({ ok: false, error: "Not found" });
    return;
  }
  const store = await getNvrSnapshotStoreV1();
  const row = store.get(id);
  if (!row) {
    res.status(404).json({ ok: false, error: "Not found" });
    return;
  }
  const tenants = loadNvrFtpTenantsV1();
  const tenant = tenantForCustomerCodeV1(tenants, row.customerCode);
  const viewer = viewerOf(req.header("authorization"));
  const given = String(req.query.k ?? "");
  const decision = decideNvrFileAccessV1({
    viewerScope: viewer.scope,
    viewerCode: viewer.code,
    tenant,
    tokenOk: tokenMatchesV1(given, row.viewToken),
    fetchDest: req.header("sec-fetch-dest") ?? null,
  });
  if (!decision.ok) {
    res.status(decision.status).json({ ok: false, error: "Forbidden" });
    return;
  }
  const root = defaultNvrSnapshotDirV1();
  if (!isPathInsideRootV1(row.filePath, root) || !fs.existsSync(row.filePath)) {
    res.status(404).json({ ok: false, error: "Not found" });
    return;
  }
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.sendFile(path.resolve(row.filePath));
});
