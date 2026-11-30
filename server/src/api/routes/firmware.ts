/**
 * RP2350 の OTA API。配信は1物件だけ。
 * GET  /api/firmware/:siteId/version
 * GET  /api/firmware/:siteId/script
 * POST /api/firmware/:siteId/deploy
 * POST /api/firmware/ota
 * POST /api/devices/firmware/ota
 */

import { Router, type Request, type Response } from "express";
import {
  deployTislyOtaFirmwareV1,
  getTislyOtaScriptV1,
  getTislyOtaVersionV1,
  listTislyOtaCatalogV1,
  resolveTislyOtaSiteKeyV1,
  type TislyOtaChannelV1,
  type TislyOtaSiteKeyV1,
} from "../../firmware/tisly-rp2350-ota-v1.js";

export const firmwareRouter = Router();
/* /api/devices より先にマウントする別名 */
export const firmwareDevicesOtaRouter = Router();

function parseChannel(raw: unknown): TislyOtaChannelV1 {
  return String(raw ?? "").trim() === "staging"
    ? "staging"
    : "production";
}

function firstParam(raw: unknown): string {
  if (Array.isArray(raw)) return String(raw[0] ?? "").trim();
  return String(raw ?? "").trim();
}

function flagOn(value: unknown): boolean {
  return (
    value === true || value === "true" || value === 1 || value === "1"
  );
}

function textList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item ?? "").trim())
      .filter((item) => item.length > 0);
  }
  if (value == null || typeof value === "object") return [];
  const text = String(value).trim();
  return text ? [text] : [];
}

function firstText(value: unknown): string {
  return textList(value)[0] ?? "";
}

function isBulkLabel(value: string): boolean {
  const key = value.trim().toLowerCase();
  return (
    key === "all" ||
    key === "*" ||
    key === "core" ||
    key === "all-sites" ||
    key === "broadcast"
  );
}

/**
 * 一括フラグ、全現場キー、複数の物件IDは、
 * 確認が付いていても配信しない。
 */
function hasBulkIntent(
  body: Record<string, unknown>,
  labels: string[]
): boolean {
  if (
    flagOn(body.allSites) ||
    flagOn(body.broadcast) ||
    flagOn(body.all_sites) ||
    flagOn(body.all)
  ) {
    return true;
  }
  const scope = String(body.scope ?? body.mode ?? body.target ?? "")
    .trim()
    .toLowerCase();
  if (scope && isBulkLabel(scope)) return true;
  const multi =
    (Array.isArray(body.siteId) && textList(body.siteId).length > 1) ||
    (Array.isArray(body.currentSiteId) &&
      textList(body.currentSiteId).length > 1) ||
    (Array.isArray(body.tenantId) && textList(body.tenantId).length > 1) ||
    (Array.isArray(body.siteIds) && textList(body.siteIds).length > 0);
  if (multi) return true;
  return labels.some((label) => {
    if (!label || !isBulkLabel(label)) return false;
    return true;
  });
}

function respondFirmwareDeploy(req: Request, res: Response): void {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const routeSite = firstParam(req.params.siteId);
  const querySite = firstText(req.query.siteId);
  const preferredRaw =
    firstText(body.currentSiteId) ||
    firstText(body.siteId) ||
    firstText(body.tenantId);
  /* 一括フラグか全現場キー、複数の物件IDは、
   * 確認が付いていても 400 で拒否する。
   */
  if (hasBulkIntent(body, [routeSite, querySite, preferredRaw])) {
    res.status(400).json({
      ok: false,
      error: "all-sites deploy is disabled",
    });
    return;
  }
  const preferred = preferredRaw
    ? resolveTislyOtaSiteKeyV1(preferredRaw)
    : null;
  const routeKey = routeSite ? resolveTislyOtaSiteKeyV1(routeSite) : null;
  const queryKey =
    !preferredRaw && !routeSite && querySite
      ? resolveTislyOtaSiteKeyV1(querySite)
      : null;
  /* 配信先は1物件だけ。選択中のIDを
   * パスより優先し、未指定は 400 にする。
   */
  let siteKey: TislyOtaSiteKeyV1 | null = null;
  if (preferred && preferred !== "all") {
    siteKey = preferred;
  } else if (!preferredRaw && routeKey && routeKey !== "all") {
    siteKey = routeKey;
  } else if (queryKey && queryKey !== "all") {
    siteKey = queryKey;
  }
  if (!siteKey) {
    const provided = Boolean(preferredRaw || routeSite || querySite);
    if (!provided) {
      res.status(400).json({
        ok: false,
        error: "single siteId is required",
      });
      return;
    }
    res.status(404).json({ ok: false, error: "unknown firmware site" });
    return;
  }
  const channel = parseChannel(body.channel ?? req.query.channel);
  /* 本番は、画面の確認を受けた
   * 1物件のリクエストだけ通す。
   */
  if (channel === "production" && body.confirmProduction !== true) {
    res.status(409).json({
      ok: false,
      error: "production confirm required",
    });
    return;
  }
  const result = deployTislyOtaFirmwareV1({
    siteKey,
    channel,
    force: body.force === true,
  });
  res.json(result);
}

firmwareRouter.get("/catalog", (req, res) => {
  const channel = parseChannel(req.query.channel);
  res.setHeader("Cache-Control", "no-store");
  res.json(listTislyOtaCatalogV1(channel));
});

firmwareRouter.get("/:siteId/version", (req, res) => {
  const resolved = resolveTislyOtaSiteKeyV1(req.params.siteId);
  res.setHeader("Cache-Control", "no-store");
  if (!resolved) {
    res.status(404).json({ ok: false, error: "unknown firmware site" });
    return;
  }
  const channel = parseChannel(req.query.channel);
  if (resolved === "all") {
    res.json(listTislyOtaCatalogV1(channel));
    return;
  }
  const payload = getTislyOtaVersionV1({
    siteKey: resolved,
    channel,
    deviceId: String(req.query.deviceId ?? "").trim() || null,
    reportedVersion:
      String(
        req.query.firmware_version ?? req.query.version ?? ""
      ).trim() || null,
    otaEngine: String(req.query.ota_engine ?? "").trim() || null,
  });
  res.json(payload);
});

firmwareRouter.get("/:siteId/script", (req, res) => {
  const resolved = resolveTislyOtaSiteKeyV1(req.params.siteId);
  res.setHeader("Cache-Control", "no-store");
  if (!resolved || resolved === "all") {
    res.status(400).json({
      ok: false,
      error: "siteId must be a specific site",
    });
    return;
  }
  const name = String(req.query.name ?? req.query.file ?? "main.py");
  const script = getTislyOtaScriptV1({
    siteKey: resolved,
    name,
    channel: parseChannel(req.query.channel),
  });
  if (!script) {
    res.status(404).json({ ok: false, error: "unknown script name" });
    return;
  }
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Encoding", "identity");
  res.setHeader(
    "Content-Length",
    String(Buffer.byteLength(script.body, "utf8"))
  );
  res.setHeader("X-Firmware-Name", script.name);
  res.setHeader("X-Firmware-Checksum", script.checksum);
  res.send(script.body);
});

firmwareRouter.post("/ota", (req, res) => {
  respondFirmwareDeploy(req, res);
});

firmwareRouter.post("/:siteId/deploy", (req, res) => {
  respondFirmwareDeploy(req, res);
});

firmwareDevicesOtaRouter.post("/ota", (req, res) => {
  respondFirmwareDeploy(req, res);
});
