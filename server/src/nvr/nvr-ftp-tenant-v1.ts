/**
 * H.VIEW の FTP 着信を現場へ結び付ける。
 * 既定は板橋自宅。台帳 JSON は追記だけ。
 */

import fs from "fs";

export interface NvrFtpTenantV1 {
  tenantCode: string;
  ftpUser: string;
  customerCode: string;
  homeSiteId: string;
  securitySiteId: string;
  displayName: string;
  allowCustomerCodes: string[];
}

export const NVR_FTP_COOLDOWN_MS_V1 = 15_000;
export const NVR_FTP_STABLE_MS_V1 = 1_200;
export const NVR_FTP_RETENTION_MS_V1 = 14 * 24 * 60 * 60 * 1000;
export const NVR_FTP_MAX_BYTES_V1 = 12 * 1024 * 1024;

const ITABASHI_TENANT_V1: NvrFtpTenantV1 = {
  tenantCode: "TOMS001",
  ftpUser: "toms001",
  customerCode: "TOMS001",
  homeSiteId: "HOME-JP-ITABASHI-LIVE",
  securitySiteId: "SEC-JP-ITABASHI-LIVE",
  displayName: "板橋自宅",
  allowCustomerCodes: ["TOMS001", "HOME001", "TESTER001"],
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function upper(value: unknown): string {
  const code = clean(value).toUpperCase();
  return code === "TOSHIMA001" ? "TOYOSHIMA001" : code;
}

function asTenant(raw: unknown): NvrFtpTenantV1 | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const tenantCode = upper(row.tenantCode);
  const customerCode = upper(row.customerCode || tenantCode);
  const homeSiteId = clean(row.homeSiteId);
  const securitySiteId = clean(row.securitySiteId);
  const ftpUser = clean(row.ftpUser).toLowerCase();
  const displayName = clean(row.displayName) || tenantCode;
  if (!tenantCode || !customerCode || !homeSiteId || !securitySiteId || !ftpUser) {
    return null;
  }
  const allow = new Set<string>([tenantCode, customerCode]);
  const listed = Array.isArray(row.allowCustomerCodes)
    ? row.allowCustomerCodes
    : [];
  for (const item of listed) {
    const code = upper(item);
    if (code) allow.add(code);
  }
  return {
    tenantCode,
    ftpUser,
    customerCode,
    homeSiteId,
    securitySiteId,
    displayName,
    allowCustomerCodes: [...allow],
  };
}

export function defaultNvrFtpInboxDirV1(): string {
  return clean(process.env.TISLY_FTP_INBOX) || "/var/tisly/ftp";
}

export function defaultNvrSnapshotDirV1(): string {
  return clean(process.env.TISLY_NVR_SNAPSHOT_DIR) || "/var/tisly/nvr-snapshots";
}

export function defaultNvrTenantFileV1(): string {
  return (
    clean(process.env.TISLY_NVR_TENANTS_FILE) ||
    `${defaultNvrFtpInboxDirV1()}/tenants.json`
  );
}

/** 組込の板橋自宅に、台帳の現場を足す */
export function loadNvrFtpTenantsV1(filePath?: string): NvrFtpTenantV1[] {
  const map = new Map<string, NvrFtpTenantV1>();
  map.set(ITABASHI_TENANT_V1.tenantCode, {
    ...ITABASHI_TENANT_V1,
    allowCustomerCodes: [...ITABASHI_TENANT_V1.allowCustomerCodes],
  });
  const file = filePath ?? defaultNvrTenantFileV1();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
      tenants?: unknown[];
    };
    for (const item of parsed.tenants ?? []) {
      const tenant = asTenant(item);
      if (!tenant) continue;
      const prev = map.get(tenant.tenantCode);
      if (!prev) {
        map.set(tenant.tenantCode, tenant);
        continue;
      }
      const allow = new Set([
        ...prev.allowCustomerCodes,
        ...tenant.allowCustomerCodes,
      ]);
      map.set(tenant.tenantCode, {
        ...prev,
        ...tenant,
        allowCustomerCodes: [...allow],
      });
    }
  } catch {
    /* 台帳が無い間は板橋自宅だけ */
  }
  return [...map.values()];
}

export function findNvrFtpTenantV1(
  tenants: readonly NvrFtpTenantV1[],
  tenantCode: string
): NvrFtpTenantV1 | null {
  const code = upper(tenantCode);
  return tenants.find((t) => t.tenantCode === code) ?? null;
}

export function tenantForCustomerCodeV1(
  tenants: readonly NvrFtpTenantV1[],
  customerCode: string
): NvrFtpTenantV1 | null {
  const code = upper(customerCode);
  return (
    tenants.find(
      (t) => t.customerCode === code || t.tenantCode === code
    ) ?? null
  );
}

/** 施主は自邸の許可コードだけ通す */
export function customerMayViewNvrTenantV1(
  viewerCode: string | null | undefined,
  tenant: NvrFtpTenantV1
): boolean {
  const code = upper(viewerCode);
  if (!code) return false;
  return tenant.allowCustomerCodes.some((item) => upper(item) === code);
}

export type NvrViewerScopeV1 = "customer" | "platform" | "anonymous";

export function decideNvrFileAccessV1(input: {
  viewerScope: NvrViewerScopeV1;
  viewerCode: string | null;
  tenant: NvrFtpTenantV1 | null;
  tokenOk: boolean;
  fetchDest: string | null;
}): { ok: boolean; status: number } {
  if (input.viewerScope === "platform") {
    return { ok: true, status: 200 };
  }
  if (input.viewerScope === "customer") {
    if (
      input.tenant &&
      customerMayViewNvrTenantV1(input.viewerCode, input.tenant)
    ) {
      return { ok: true, status: 200 };
    }
    return { ok: false, status: 403 };
  }
  if (!input.tokenOk) return { ok: false, status: 401 };
  /* ロック画面はトークン付き URL をそのまま取る */
  return { ok: true, status: 200 };
}
