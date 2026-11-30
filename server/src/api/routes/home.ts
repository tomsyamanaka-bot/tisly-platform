/**
 * TiSLY HOME 住設統合 API
 * GET  /api/home/v1/sites
 * GET  /api/home/v1/customer?siteId=
 * GET  /api/home/v1/operator
 * GET  /api/home/v1/quick-switch
 * GET  /api/home/v1/control-logs?siteId=
 * GET  /api/home/v1/intercom-events?siteId=
 * GET  /api/home/v1/doorphone/snapshot?siteId=
 * POST /api/home/v1/doorphone/control
 * GET  /api/home/v1/switchbot-status
 * GET  /api/home/v1/switchbot-devices
 * POST /api/home/v1/control
 */

import { Router } from "express";
import {
  buildHomeCustomerDashboardV1,
  buildHomeOperatorDashboardV1,
  buildHomeQuickSwitchV1,
} from "../../home/home-dashboard-v1.js";
import {
  buildHomeCustomerFacingDashboardV1,
  buildHomeCustomerSiteOptionsV1,
  customerFacingDashboardOrQuietV1,
  sanitizeHomeCustomerDashboardV1,
} from "../../home/home-customer-facing-v1.js";
import { buildHomeCustomerMgmtViewV1 } from "../../home/home-customer-mgmt-v1.js";
import {
  isLiveControlledSiteIdV1,
  viewerMayUseLiveHardwareV1,
} from "../../shared/customer/review-sandbox-v1.js";
import {
  customerTenantFromTokenV1,
  resolveAnySession,
} from "../../auth/customer-auth.js";
import {
  shellyColdRebootBlockedReasonV1,
  shellyRebootSurfaceFromRequestV1,
} from "../../home/shelly-reboot-guard-v1.js";
import {
  registerHomeSiteV1,
  updateHomeSiteRegistryV1,
} from "../../home/home-customer-registry-v1.js";
import {
  applyHomeControlV1,
  type HomeControlTargetV1,
} from "../../home/home-control-v1.js";
import {
  findHomeSiteV1,
  HOME_ITABASHI_LIVE_SITE_ID_V1,
  listHomeSitesV1,
} from "../../home/home-sites-v1.js";
import {
  applyHomeDoorphoneControlV1,
  buildDoorphoneSnapshotSvgV1,
  buildDoorphoneViewExtrasV1,
  getDoorphoneSiteOrThrow,
} from "../../home/home-doorphone-v1.js";
import {
  ensureHomeSeedV1,
  listHomeControlLogsV1,
  listHomeIntercomEventsV1,
  listHomeSiteRowsV1,
  recordHomeAccessLogV1,
  recordHomeControlLogV1,
  recordHomeIntercomEventV1,
} from "../../home/home-store-v1.js";
import {
  syncHomeDefaultLockFromSwitchBotV1,
  syncHomeSwitchBotDevicesV1,
} from "../../home/home-switchbot-sync-v1.js";
import {
  cancelBathScheduleV1,
  createBathDailyScheduleV1,
  createBathDelayScheduleV1,
  createBathOnceScheduleV1,
  listBathSchedulesV1,
  VALID_DELAY_MINUTES,
} from "../../home/home-bath-schedule-v1.js";
import { recordSystemLogV1 } from "../../home/home-system-log-v1.js";
import { buildSiteSignalBoardV1 } from "../../home/site-signal-board-v1.js";
import {
  addSiteUnitV1,
  deleteSiteLifecycleV1,
  deleteSiteUnitV1,
  listSiteLifecyclesV1,
  setSiteLifecycleV1,
  setUnitPresenceV1,
} from "../../home/site-lifecycle-v1.js";
import {
  applyHomeSceneV1,
  listHomeScenesV1,
  type HomeSceneIdV1,
} from "../../home/home-scene-v1.js";
import {
  buildHomeActivityTimelineV1,
  buildHomeSecurityStatsV1,
} from "../../home/home-security-stats-v1.js";
import {
  buildHomeSecurityFirmwareRulesV1,
  deliveredLightScheduleV1,
  getHomeSecurityRulesV1,
  homeGuardModeLabelJaV1,
  updateHomeSecurityRulesV1,
  type HomeDi1LightModeV1,
  type HomeDi2Light100vModeV1,
  type HomeDi2LightModeV1,
  type HomeDi2StandaloneLightModeV1,
  type HomeGuardModeV1,
  type HomeNotifyModeV1,
  type HomeSecurityModeV1,
} from "../../home/home-security-rules-v1.js";
import { buildTenantSettingSummaryForSiteV1 } from "../../shared/customer/tenant-setting-summary-v1.js";
import {
  buildHomeSecurityNotifyPolicyV1,
  processHomeSecurityEventV1,
} from "../../home/home-security-notify-v1.js";
import {
  applyCustomerSecurityModeV1,
  getCustomerSecurityModeV1,
  isCustomerSecurityModeV1,
  type CustomerSecurityModeV1,
} from "../../home/home-customer-security-mode-v1.js";
import {
  buildMonthlySecurityReportHtmlV1,
  buildMonthlySecurityReportV1,
} from "../../home/home-monthly-security-report-v1.js";
import {
  addHomeFieldPhotoV1,
  deleteHomeFieldPhotoV1,
  listHomeFieldPhotosV1,
  syncHomeFieldPhotosToQnapV1,
} from "../../home/home-field-photos-v1.js";
import {
  listHardwareTestOutputsV1,
  listHardwareDiStatusV1,
  pulseHardwareOutputV1,
  shellyColdPowerCycleV1,
  softRebootRp2350V1,
  triggerHardwareDiTestV1,
} from "../../home/home-hardware-pro-v1.js";
import {
  buildShellyLocalWatchdogScriptV1,
  getHomeShellyFailsafeV1,
  maskHomeShellyFailsafeV1,
  updateHomeShellyFailsafeV1,
} from "../../home/home-shelly-failsafe-v1.js";
import {
  cabinetViewV1,
  clearMaintenanceV1,
  maintenanceViewV1,
  opsSiteDisplayNameV1,
  startMaintenanceV1,
} from "../../home/home-ops-safety-v1.js";
import {
  chatterProtectViewV1,
  chatterReleaseBlockedReasonV1,
  reconcileChatterProtectV1,
  releaseChatterProtectForSiteV1,
} from "../../home/home-chatter-protect-v1.js";
import { readChatterLiveLevelsV1 } from "../../home/home-chatter-protect-live-v1.js";
import { applyChatterProtectV1 } from "../../home/home-chatter-protect-apply-v1.js";
import { deviceHealthViewV1 } from "../../home/home-device-health-v1.js";
import {
  setStaffCriticalEnabledV1,
  setStaffNormalAlwaysV1,
  setStaffTempNotifyV1,
  staffNotifyViewV1,
} from "../../notification/staff-notify-policy-v1.js";
import { adoptStaffPushEndpointV1 } from "../../notification/channels/web-push.js";
import {
  applyToyoshimaBulkLightsV1,
  applyToyoshimaManualControlV1,
  buildToyoshimaActivityReportV1,
  buildToyoshimaSecurityDashboardV1,
  buildToyoshimaStatusSsotV1,
  clearToyoshimaAlarmsV1,
  HOME_JP_TOYOSHIMA_SITE_ID_V1,
  isToyoshimaSecuritySiteIdV1,
  processToyoshimaSecurityEventV1,
  recordToyoshimaHeartbeatV1,
  recordToyoshimaModeChangeV1,
  SEC_JP_TOYOSHIMA_SITE_ID_V1,
  sendToyoshimaTestNotifyV1,
  syncToyoshimaConfigToFirmwareV1,
  updateToyoshimaNotifyModeV1,
} from "../../home/home-toyoshima-security-v1.js";
import {
  consumeOrWaitToyoshimaDeviceCommandV1,
  consumeToyoshimaDeviceCommandV1,
  parseToyoshimaCommandWaitMsV1,
  serializeToyoshimaDeviceCommandV1,
} from "../../home/home-toyoshima-command-queue-v1.js";
import {
  getToyoshimaOpsConfigV1,
  updateToyoshimaOpsConfigV1,
} from "../../home/home-toyoshima-ops-config-v1.js";
import {
  buildItabashiStatusSsotV1,
  recordItabashiHeartbeatV1,
  setItabashiHeartbeatWatchV1,
} from "../../home/home-itabashi-comm-v1.js";
import {
  getMatrixLidarSnapshotV1,
  ingestMatrixLidarFrameV1,
} from "../../home/home-matrix-lidar-v1.js";
import {
  getItabashiMmwaveStatusV1,
  holdSecondsFromBodyV1,
  ingestItabashiMmwaveEventV1,
  noteItabashiMmwaveDiagV1,
  itabashiMmwaveFirmwareExtraV1,
  saveItabashiMmwaveDwellSecV1,
  sendItabashiMmwaveTestPushV1,
} from "../../home/home-itabashi-mmwave-v1.js";
import { registerRyugasakiSecurityRoutesV1 } from "./ryugasaki-security-v1.js";
import { registerKeepRisingSecurityRoutesV1 } from "./keeprising-security-v1.js";
import {
  extractTislyKittingFromHeartbeatV1,
  recordTislyOtaDeviceFirmwareV1,
} from "../../firmware/tisly-rp2350-ota-v1.js";
import {
  getCustomerTenantBindingsV1,
  resolveCloudStreamUrlV1,
  upsertCustomerTenantBindingsV1,
} from "../../shared/customer/customer-tenant-bindings-v1.js";
import {
  buildSwitchBotHomeStatusV1,
  listSwitchBotDevicesV1,
} from "../../home/switchbot_client.js";

export const homeRouter = Router();

const CONTROL_TARGETS_V1: HomeControlTargetV1[] = [
  "circuit",
  "bath",
  "aircon",
  "lock",
  "intercom",
  "security_light",
  "iot",
];

/** 社内の信号機一覧。お客様 API とは分ける。 */
homeRouter.get("/sites/summary", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(buildSiteSignalBoardV1());
});

/** 社内の物件状態と子機。お客様画面からは呼ばない。 */
homeRouter.get("/sites/lifecycle", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, sites: listSiteLifecyclesV1() });
});

homeRouter.post("/sites/lifecycle", (req, res) => {
  const body = (req.body ?? {}) as {
    siteId?: string;
    lifecycleStatus?: "active" | "demo" | "archived";
  };
  const status = body.lifecycleStatus;
  if (status !== "active" && status !== "demo" && status !== "archived") {
    res.status(400).json({ ok: false, message: "状態を選べません" });
    return;
  }
  const result = setSiteLifecycleV1(String(body.siteId || ""), status);
  res.status(result.ok ? 200 : 400).json(result);
});

homeRouter.post("/sites/lifecycle/delete", (req, res) => {
  const body = (req.body ?? {}) as { siteId?: string; confirm?: string };
  const result = deleteSiteLifecycleV1(
    String(body.siteId || ""),
    String(body.confirm || "")
  );
  res.status(result.ok ? 200 : 400).json(result);
});

homeRouter.post("/sites/units", (req, res) => {
  const body = (req.body ?? {}) as {
    siteId?: string;
    action?: string;
    unitId?: string;
    name?: string;
    kind?: "rp2350" | "modbus";
    modbusId?: string | null;
    presence?: "active" | "planned";
    role?: "parent" | "child";
  };
  const siteId = String(body.siteId || "");
  const action = String(body.action || "");
  const result =
    action === "add"
      ? addSiteUnitV1(siteId, {
          name: String(body.name || ""),
          kind: body.kind,
          modbusId: body.modbusId,
          presence: body.presence,
          role: body.role,
        })
      : action === "presence"
        ? setUnitPresenceV1(
            siteId,
            String(body.unitId || ""),
            body.presence === "active" ? "active" : "planned"
          )
        : action === "delete"
          ? deleteSiteUnitV1(siteId, String(body.unitId || ""))
          : { ok: false, message: "操作が分かりません" };
  res.status(result.ok ? 200 : 400).json(result);
});

/** 物件一覧（SaaS 契約情報つき） */
homeRouter.get("/sites", (_req, res) => {
  ensureHomeSeedV1();
  const sites = listHomeSitesV1().map((s) => ({
    id: s.id,
    displayName: s.displayName,
    addressLabel: s.addressLabel,
    kind: s.kind,
    tenantId: s.tenantId,
    countryCode: s.countryCode,
    currency: s.currency,
    voltageSpec: s.voltageSpec,
    planCode: s.planCode,
    planStatus: s.planStatus,
    monthlyFee: s.monthlyFee,
  }));
  res.json({ ok: true, sites, saasRows: listHomeSiteRowsV1() });
});

function homeBearerV1(req: { header: (name: string) => string | undefined }): string {
  const auth = req.header("authorization") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
}

function noStoreHomeCustomerV1(res: { setHeader: (k: string, v: string) => void }): void {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
}

/** お客様（住まい）向け — 自邸1件に固定 */
homeRouter.get("/customer-sites", (req, res) => {
  noStoreHomeCustomerV1(res);
  const includeLive = viewerMayUseLiveHardwareV1(req);
  let sites = buildHomeCustomerSiteOptionsV1().filter(
    (site) => includeLive || !isLiveControlledSiteIdV1(site.id)
  );
  const profile = customerTenantFromTokenV1(homeBearerV1(req));
  if (profile) {
    const own = sites.filter((site) => site.id === profile.homeSiteId);
    sites = own.length
      ? own
      : [
          {
            id: profile.homeSiteId,
            displayName: profile.displayName,
            statusEmoji: "🏠",
            statusLabel: "ご契約",
          },
        ];
  }
  res.json({
    ok: true,
    sites,
    reviewSandbox: !includeLive,
    locked: Boolean(profile),
  });
});

/** お客様（住まい）向け — 内部情報を除外したダッシュボード */
homeRouter.get("/customer", async (req, res) => {
  noStoreHomeCustomerV1(res);
  const profile = customerTenantFromTokenV1(homeBearerV1(req));
  const requestedRaw = String(req.query.siteId ?? "").trim() || null;
  const requested = profile ? profile.homeSiteId : requestedRaw;
  const includeLive = viewerMayUseLiveHardwareV1(req);
  const blockedLive =
    Boolean(requested) &&
    !includeLive &&
    isLiveControlledSiteIdV1(requested);
  const siteId = blockedLive ? null : requested;
  try {
    await syncHomeSwitchBotDevicesV1(siteId);
  } catch {
    // モック継続
  }
  const dashboard = profile
    ? customerFacingDashboardOrQuietV1(siteId, profile.displayName)
    : buildHomeCustomerFacingDashboardV1(siteId);
  res.json({
    ok: true,
    dashboard,
    reviewSandbox: !includeLive,
    liveSiteBlocked: blockedLive,
  });
});

/** 社内「顧客を見る」 — TiSLY HOME 契約物件のみ */
homeRouter.get("/customer-mgmt", (_req, res) => {
  res.json({ ok: true, view: buildHomeCustomerMgmtViewV1() });
});

/** 社内「顧客を見る」 — 新規物件登録 */
homeRouter.post("/customer-mgmt/sites", (req, res) => {
  try {
    const site = registerHomeSiteV1({
      displayName: req.body?.displayName ?? req.body?.display_name,
      addressLabel: req.body?.addressLabel ?? req.body?.address,
      planCode: req.body?.planCode ?? req.body?.plan_code,
      contactName: req.body?.contactName ?? req.body?.contact_name,
      contactPhone: req.body?.contactPhone ?? req.body?.contact_phone,
      contactEmail: req.body?.contactEmail ?? req.body?.contact_email,
      customerCode: req.body?.customerCode ?? req.body?.customer_code,
      registrationSource: "manual",
    });
    res.status(201).json({ ok: true, site, view: buildHomeCustomerMgmtViewV1() });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: String((error as Error).message),
    });
  }
});

/** 社内「顧客を見る」 — 物件更新 */
homeRouter.patch("/customer-mgmt/sites/:siteId", (req, res) => {
  const siteId = String(req.params.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId が必要です" });
    return;
  }
  try {
    const site = updateHomeSiteRegistryV1(siteId, {
      displayName: req.body?.displayName ?? req.body?.display_name,
      addressLabel: req.body?.addressLabel ?? req.body?.address,
      planCode: req.body?.planCode ?? req.body?.plan_code,
      contactName: req.body?.contactName ?? req.body?.contact_name,
      contactPhone: req.body?.contactPhone ?? req.body?.contact_phone,
      contactEmail: req.body?.contactEmail ?? req.body?.contact_email,
      planStatus: req.body?.planStatus ?? req.body?.plan_status,
    });
    res.json({ ok: true, site, view: buildHomeCustomerMgmtViewV1() });
  } catch (error) {
    const message = String((error as Error).message);
    res.status(message.includes("見つかりません") ? 404 : 400).json({
      ok: false,
      error: message,
    });
  }
});

/** 社内・事業者向け */
homeRouter.get("/operator", async (req, res) => {
  try {
    await syncHomeDefaultLockFromSwitchBotV1();
  } catch {
    // モック継続
  }
  const includeLive = viewerMayUseLiveHardwareV1(req);
  const full = buildHomeOperatorDashboardV1();
  const sites = includeLive
    ? full.sites
    : full.sites.filter((site) => !isLiveControlledSiteIdV1(site.siteId));
  const dashboard = includeLive
    ? full
    : {
        ...full,
        sites,
        totalSites: sites.length,
        overloadCount: sites.filter((site) => site.ct.level !== "normal").length,
        securityAlertCount: sites.filter(
          (site) => site.status === "security_alert"
        ).length,
        bathRunningCount: sites.filter(
          (site) =>
            site.bath.fillState === "filling" || site.bath.reheating
        ).length,
        airconRunningCount: sites.reduce(
          (sum, site) => sum + site.activeAirconCount,
          0
        ),
        intercomRingingCount: sites.filter((site) => site.intercomRinging)
          .length,
      };
  res.json({ ok: true, dashboard, reviewSandbox: !includeLive });
});

/** どの画面からでも呼べる切り替え用 */
homeRouter.get("/quick-switch", (req, res) => {
  const includeLive = viewerMayUseLiveHardwareV1(req);
  const items = buildHomeQuickSwitchV1().filter(
    (item) => includeLive || !isLiveControlledSiteIdV1(item.siteId)
  );
  res.json({ ok: true, items, reviewSandbox: !includeLive });
});

/**
 * SwitchBot 連携ステータス
 * `.env` に資格情報が入っていれば本番 VPS でも自動で real になる。
 */
homeRouter.get("/switchbot-status", (_req, res) => {
  res.json({ ok: true, switchbot: buildSwitchBotHomeStatusV1() });
});

/** SwitchBot デバイス一覧（社内確認用・資格情報は返さない） */
homeRouter.get("/switchbot-devices", async (_req, res) => {
  const status = buildSwitchBotHomeStatusV1();
  if (status.mode === "mock") {
    res.json({ ok: true, switchbot: status, devices: [] });
    return;
  }
  try {
    const result = await listSwitchBotDevicesV1();
    res.json({
      ok: result.ok,
      switchbot: status,
      devices: result.data ?? [],
      error: result.error,
    });
  } catch {
    res.json({
      ok: false,
      switchbot: status,
      devices: [],
      error: "SwitchBot デバイス一覧の取得に失敗しました",
    });
  }
});

/** 操作ログ（社内確認用） */
homeRouter.get("/control-logs", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId が必要です" });
    return;
  }
  const limit = Number(req.query.limit ?? 20);
  res.json({
    ok: true,
    siteId,
    logs: listHomeControlLogsV1(siteId, limit),
  });
});

/** 風呂予約・遅延実行一覧 */
homeRouter.get("/bath-schedules", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId が必要です" });
    return;
  }
  res.json({
    ok: true,
    siteId,
    delayOptions: VALID_DELAY_MINUTES,
    schedules: listBathSchedulesV1(siteId),
  });
});

/** 風呂予約・遅延実行の作成 */
homeRouter.post("/bath-schedules", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const kind = String(req.body?.kind ?? "").trim();
  const actor = req.body?.actor ? String(req.body.actor) : "app";
  if (!siteId || !kind) {
    res.status(400).json({
      ok: false,
      error: "siteId · kind が必要です",
    });
    return;
  }
  try {
    let schedule;
    if (kind === "delay") {
      schedule = createBathDelayScheduleV1({
        siteId,
        delayMinutes: Number(req.body?.delayMinutes),
        actor,
      });
    } else if (kind === "daily") {
      schedule = createBathDailyScheduleV1({
        siteId,
        dailyTime: String(req.body?.dailyTime ?? ""),
        actor,
      });
    } else if (kind === "once") {
      schedule = createBathOnceScheduleV1({
        siteId,
        runAt: String(req.body?.runAt ?? ""),
        actor,
      });
    } else {
      res.status(400).json({ ok: false, error: "未対応の kind です" });
      return;
    }
    res.status(201).json({ ok: true, schedule });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: String((error as Error).message),
    });
  }
});

/** 風呂予約キャンセル */
homeRouter.delete("/bath-schedules/:scheduleId", (req, res) => {
  const siteId = String(req.query.siteId ?? req.body?.siteId ?? "").trim();
  const scheduleId = Number(req.params.scheduleId);
  const actor = req.body?.actor ? String(req.body.actor) : "app";
  if (!siteId || !Number.isFinite(scheduleId)) {
    res.status(400).json({
      ok: false,
      error: "siteId · scheduleId が必要です",
    });
    return;
  }
  const cancelled = cancelBathScheduleV1({ siteId, scheduleId, actor });
  if (!cancelled) {
    res.status(404).json({ ok: false, error: "予約が見つかりません" });
    return;
  }
  res.json({ ok: true, siteId, scheduleId });
});

/** インターホン来客履歴 */
homeRouter.get("/intercom-events", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId が必要です" });
    return;
  }
  const limit = Number(req.query.limit ?? 20);
  res.json({
    ok: true,
    siteId,
    events: listHomeIntercomEventsV1(siteId, limit),
  });
});

/** ドアホン玄関スナップショット（SVG モック / 実機は将来 RTSP キャプチャ） */
homeRouter.get("/doorphone/snapshot", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId が必要です" });
    return;
  }
  const site = findHomeSiteV1(siteId);
  if (!site) {
    res.status(404).json({ ok: false, error: "物件が見つかりません" });
    return;
  }
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(buildDoorphoneSnapshotSvgV1(site));
});

/** ドアホン拡張操作（mic / speaker / snapshot / record） */
homeRouter.post("/doorphone/control", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const action = String(req.body?.action ?? "").trim();
  if (!siteId || !action) {
    res.status(400).json({
      ok: false,
      error: "siteId · action が必要です",
    });
    return;
  }
  let site;
  try {
    site = getDoorphoneSiteOrThrow(siteId);
  } catch (err) {
    res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : "物件が見つかりません",
    });
    return;
  }
  const result = applyHomeDoorphoneControlV1(
    site,
    action,
    req.body?.value
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json({
    ...result,
    siteId,
    intercom: buildDoorphoneViewExtrasV1(site),
  });
});

/**
 * ワンタップ制御
 * body: { siteId, target, action, deviceKey?, value?, actor? }
 */
homeRouter.post("/control", async (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const target = String(req.body?.target ?? "").trim();
  const action = String(req.body?.action ?? "").trim();
  const deviceKey = req.body?.deviceKey
    ? String(req.body.deviceKey)
    : null;
  const actor = req.body?.actor ? String(req.body.actor) : null;

  if (!siteId || !target || !action) {
    res.status(400).json({
      ok: false,
      error: "siteId · target · action が必要です",
    });
    return;
  }
  if (!CONTROL_TARGETS_V1.includes(target as HomeControlTargetV1)) {
    res.status(400).json({
      ok: false,
      error: "未対応の制御対象です",
    });
    return;
  }

  let result;
  try {
    result = await applyHomeControlV1({
      siteId,
      target: target as HomeControlTargetV1,
      action,
      deviceKey,
      value: req.body?.value,
      actor,
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "制御に失敗しました";
    res.status(500).json({ ok: false, error: msg });
    return;
  }

  const site = findHomeSiteV1(siteId);
  recordHomeControlLogV1({
    siteId,
    tenantId: site.tenantId,
    deviceKind: target,
    deviceKey,
    action,
    value: req.body?.value,
    actor,
    result: result.ok ? "ok" : "error",
  });

  if (!result.ok) {
    res.status(400).json({
      ok: false,
      error: result.error,
      statusCode: result.statusCode,
      switchBotMessage: result.switchBotMessage,
      message: result.error,
    });
    return;
  }

  // 風呂 auto_fill は bath-state 側で記録済み
  // 防犯ライトは home-security-light 側で記録済み
  if (
    !(target === "bath" && action === "auto_fill") &&
    target !== "security_light"
  ) {
    recordSystemLogV1({
      siteId,
      tenantId: site.tenantId,
      category: "manual_control",
      message: `${site.displayName}: ${result.message ?? "操作しました"}`,
      detail: { target, action, deviceKey },
      actor: actor ?? "app",
    });
  }

  // インターホン操作は来客イベントに残す
  if (target === "intercom") {
    const latest = site.intercom.visitors[0];
    recordHomeIntercomEventV1({
      siteId,
      tenantId: site.tenantId,
      deviceKey: site.intercom.deviceKey,
      eventType: action,
      visitorLabel: latest?.label ?? "",
      handledAs: latest?.handledAs ?? "",
      actor,
      occurredAt: latest?.occurredAt,
    });
  }

  // 施錠・解錠は入退室ログにも残す
  if (target === "lock" || action === "unlock_door") {
    const latest = site.lock.accessLog[0];
    if (latest) {
      recordHomeAccessLogV1({
        siteId,
        tenantId: site.tenantId,
        credentialType: latest.credentialType,
        holderName: latest.holderName,
        action: latest.action,
        occurredAt: latest.occurredAt,
      });
    }
  }

  const audience = String(req.body?.audience ?? "").trim();
  const fullDashboard = buildHomeCustomerDashboardV1(siteId);
  const dashboard =
    audience === "customer"
      ? sanitizeHomeCustomerDashboardV1(fullDashboard)
      : fullDashboard;

  res.json({
    ok: true,
    message: result.message,
    siteId,
    target,
    action,
    deviceKey,
    dashboard,
    bypassSchedule: result.bypassSchedule === true,
  });
});

const SCENE_IDS: HomeSceneIdV1[] = ["away", "welcome", "goodnight"];

/** 選択中テナントの設定を日本語で返す（読取のみ） */
homeRouter.get("/setting-summary", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const summary = buildTenantSettingSummaryForSiteV1(siteId);
  if (!summary) {
    res.status(404).json({ ok: false, error: "site not found" });
    return;
  }
  res.json(summary);
});

/** 防犯ルール取得 */
homeRouter.get("/security-rules", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const site = findHomeSiteV1(siteId);
  if (site.id !== siteId) {
    res.status(404).json({ ok: false, error: "site not found" });
    return;
  }
  const rules = getHomeSecurityRulesV1(siteId);
  const delivered = deliveredLightScheduleV1(rules);
  res.json({
    ok: true,
    rules: {
      ...rules,
      guardModeLabel: homeGuardModeLabelJaV1(rules.guardMode),
      astroPreview: delivered.astro,
      deliveredScheduleStart: delivered.scheduleStart,
      deliveredScheduleEnd: delivered.scheduleEnd,
    },
    notifyPolicy: buildHomeSecurityNotifyPolicyV1(rules),
  });
});

/** 防犯ルール PATCH 本体（PUT/POST 共通） */
function applyHomeSecurityRulesPatchV1(
  siteId: string,
  body: Record<string, unknown>,
  actor: string
) {
  const rules = updateHomeSecurityRulesV1(siteId, {
    guardMode: body?.guardMode as HomeGuardModeV1 | undefined,
    scheduleStart: body?.scheduleStart as string | undefined,
    scheduleEnd: body?.scheduleEnd as string | undefined,
    lightingDurationSec: body?.lightingDurationSec as number | undefined,
    di1DurationSec: body?.di1DurationSec as number | undefined,
    di1LightMode: body?.di1LightMode as HomeDi1LightModeV1 | undefined,
    perimeterTimeoutSec: body?.perimeterTimeoutSec as number | undefined,
    di2LightMode: body?.di2LightMode as HomeDi2LightModeV1 | undefined,
    di2Light100vMode: body?.di2Light100vMode as
      | HomeDi2Light100vModeV1
      | undefined,
    di2AlertDurationSec: body?.di2AlertDurationSec as number | undefined,
    di2StandaloneDurationSec: body?.di2StandaloneDurationSec as
      | number
      | undefined,
    di2Standalone24vMode: body?.di2Standalone24vMode as
      | HomeDi2StandaloneLightModeV1
      | undefined,
    di2Standalone100vMode: body?.di2Standalone100vMode as
      | HomeDi2StandaloneLightModeV1
      | undefined,
    notifyDi1SilentLogOnly: body?.notifyDi1SilentLogOnly as
      | boolean
      | undefined,
    notifyDi2InstantPush: body?.notifyDi2InstantPush as boolean | undefined,
    notifyDi1Mode: body?.notifyDi1Mode as HomeNotifyModeV1 | undefined,
    notifyStagedMode: body?.notifyStagedMode as HomeNotifyModeV1 | undefined,
    notifyDi2Mode: body?.notifyDi2Mode as HomeNotifyModeV1 | undefined,
    securityPausedUntil: body?.securityPausedUntil as string | null | undefined,
    customerSecurityMode: body?.customerSecurityMode as
      | CustomerSecurityModeV1
      | undefined,
    patliteThreatEnabled: body?.patliteThreatEnabled as boolean | undefined,
    securityMode: body?.securityMode as HomeSecurityModeV1 | undefined,
    flashDurationSec: body?.flashDurationSec as number | undefined,
    flashEnabled: body?.flashEnabled as boolean | undefined,
    forceRelayTest: (body?.forceRelayTest ?? body?.force_relay_test) as
      | boolean
      | undefined,
    notifyMainFarMode: body?.notifyMainFarMode as
      | HomeNotifyModeV1
      | undefined,
    notifyMainNearMode: body?.notifyMainNearMode as
      | HomeNotifyModeV1
      | undefined,
    diConfirmMs: body?.diConfirmMs as number | undefined,
    debounceDi1Ms: body?.debounceDi1Ms as number | undefined,
    debounceDi2Ms: body?.debounceDi2Ms as number | undefined,
    debounceBeamMs: body?.debounceBeamMs as number | undefined,
    lightingScheduleMode: body?.lightingScheduleMode as
      | "manual"
      | "astronomical"
      | undefined,
    timezoneOffsetSec: body?.timezoneOffsetSec as number | undefined,
    sunsetOffsetMin: body?.sunsetOffsetMin as number | undefined,
    sunriseOffsetMin: body?.sunriseOffsetMin as number | undefined,
  });
  const delivered = deliveredLightScheduleV1(rules);
  recordSystemLogV1({
    siteId,
    category: "manual_control",
    message: "防犯ルール設定を更新",
    detail: {
      guardMode: rules.guardMode,
      scheduleStart: rules.scheduleStart,
      scheduleEnd: rules.scheduleEnd,
      lightingScheduleMode: delivered.mode,
      deliveredScheduleStart: delivered.scheduleStart,
      deliveredScheduleEnd: delivered.scheduleEnd,
    },
    actor,
  });
  return rules;
}

/** 防犯ルール更新（merge） */
homeRouter.put("/security-rules", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const site = findHomeSiteV1(siteId);
  if (site.id !== siteId) {
    res.status(404).json({ ok: false, error: "site not found" });
    return;
  }
  const rules = applyHomeSecurityRulesPatchV1(
    siteId,
    req.body ?? {},
    String(req.body?.actor ?? "app")
  );
  const toyoshima = isToyoshimaSecuritySiteIdV1(siteId);
  const delivered = deliveredLightScheduleV1(rules);
  res.json({
    ok: true,
    rules: {
      ...rules,
      guardModeLabel: homeGuardModeLabelJaV1(rules.guardMode),
      astroPreview: delivered.astro,
      deliveredScheduleStart: delivered.scheduleStart,
      deliveredScheduleEnd: delivered.scheduleEnd,
    },
    notifyPolicy: buildHomeSecurityNotifyPolicyV1(rules),
    dashboard: toyoshima
      ? buildToyoshimaSecurityDashboardV1(siteId)
      : undefined,
  });
});

/**
 * 顧客ワンタップ警戒モード取得
 * GET /api/home/v1/security/mode?siteId=
 */
homeRouter.get("/security/mode", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    const current = getCustomerSecurityModeV1(siteId);
    res.json({
      ok: true,
      siteId,
      mode: current.mode,
      modeLabel: current.modeLabel,
      options: current.options,
      rules: {
        ...current.rules,
        guardModeLabel: homeGuardModeLabelJaV1(current.rules.guardMode),
      },
      dashboard: isToyoshimaSecuritySiteIdV1(siteId)
        ? buildToyoshimaSecurityDashboardV1(siteId)
        : undefined,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * 顧客ワンタップ警戒モード保存
 * POST /api/home/v1/security/mode
 */
homeRouter.post("/security/mode", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const mode = String(req.body?.mode ?? "").trim();
  if (!siteId || !isCustomerSecurityModeV1(mode)) {
    res.status(400).json({
      ok: false,
      error: "siteId と mode(away|home|disarmed) が必要です",
    });
    return;
  }
  try {
    const result = applyCustomerSecurityModeV1({
      siteId,
      mode,
      actor: String(req.body?.actor ?? "customer-portal"),
    });
    if (isToyoshimaSecuritySiteIdV1(siteId)) {
      recordToyoshimaModeChangeV1(result.modeLabel);
      syncToyoshimaConfigToFirmwareV1(siteId);
    }
    res.json({
      ok: true,
      siteId,
      mode: result.mode,
      modeLabel: result.modeLabel,
      rules: {
        ...result.rules,
        guardModeLabel: homeGuardModeLabelJaV1(result.rules.guardMode),
      },
      dashboard: isToyoshimaSecuritySiteIdV1(siteId)
        ? buildToyoshimaSecurityDashboardV1(siteId)
        : undefined,
      firmware: isToyoshimaSecuritySiteIdV1(siteId)
        ? buildHomeSecurityFirmwareRulesV1(siteId)
        : undefined,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * 月次セキュリティ安心レポート
 * GET /api/home/v1/security/monthly-report
 */
homeRouter.get("/security/monthly-report", (req, res) => {
  const siteId = String(
    req.query.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
  ).trim();
  const yearMonth = String(req.query.yearMonth ?? "").trim() || null;
  const format = String(req.query.format ?? "json").trim();
  const report = buildMonthlySecurityReportV1({ siteId, yearMonth });
  if (format === "pdf" || format === "html") {
    const html = buildMonthlySecurityReportHtmlV1(report);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="tisly-monthly-security-${report.yearMonth}.html"`
    );
    res.send(html);
    return;
  }
  res.json({ ok: true, report });
});

/**
 * 接点強制テスト — 出力一覧
 * GET /api/home/v1/hardware/test-outputs?siteId=
 */
homeRouter.get("/hardware/test-outputs", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    findHomeSiteV1(siteId);
    res.json({
      ok: true,
      siteId,
      outputs: listHardwareTestOutputsV1(siteId),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * 接点強制テスト — 1秒ワンショット
 * POST /api/home/v1/hardware/test-pulse
 */
homeRouter.post("/hardware/test-pulse", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    const result = pulseHardwareOutputV1({
      siteId,
      outputId: req.body?.outputId,
      channel: req.body?.channel,
      building: req.body?.building,
      durationMs: req.body?.durationMs,
      actor: String(req.body?.actor ?? "operator-pro"),
    });
    if (isToyoshimaSecuritySiteIdV1(siteId)) {
      syncToyoshimaConfigToFirmwareV1(siteId);
    }
    res.json({ siteId, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * RP2350 ソフト再起動
 * POST /api/home/v1/hardware/soft-reboot
 */
homeRouter.post("/hardware/soft-reboot", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    const result = softRebootRp2350V1({
      siteId,
      actor: String(req.body?.actor ?? "operator-pro"),
    });
    res.json({ siteId, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Shelly コールドリブート（5秒OFF→ON）
 * POST /api/home/v1/hardware/shelly-cold-reboot
 * 画面の dryRun 指定は受け取らない。
 * 連携ONで必須項目が揃えば実送信する。
 */
homeRouter.post("/hardware/shelly-cold-reboot", async (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  /* お客様画面と施主・家族ロールは電源を切らない。
     /app の社内ロールは、顧客スコープでも通す。 */
  const bearer = String(req.header("authorization") || "");
  const token = bearer.startsWith("Bearer ") ? bearer.slice(7).trim() : "";
  const session = token ? resolveAnySession(token) : null;
  const blocked = shellyColdRebootBlockedReasonV1({
    hasSession: Boolean(session),
    scope: session && "scope" in session ? session.scope : null,
    role: session?.role ?? null,
    surface: shellyRebootSurfaceFromRequestV1({
      surfaceHeader: req.header("x-tisly-surface"),
      referer: req.header("referer"),
    }),
  });
  if (blocked) {
    res.status(403).json({ ok: false, error: blocked });
    return;
  }
  try {
    findHomeSiteV1(siteId);
    const result = await shellyColdPowerCycleV1({
      siteId,
      actor: String(req.body?.actor ?? "operator-pro"),
    });
    res.json({ siteId, ...result });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * 電源フェイルセーフ設定（Shelly連動）
 * GET /api/home/v1/hardware/shelly-failsafe?siteId=
 */
homeRouter.get("/hardware/shelly-failsafe", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    findHomeSiteV1(siteId);
    const cfg = getHomeShellyFailsafeV1(siteId);
    res.json({
      ok: true,
      siteId: cfg.siteId || siteId,
      failsafe: maskHomeShellyFailsafeV1(cfg),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * GET /api/home/v1/ops-safety?siteId=
 * 社内画面の点検残り時間と温度バッジ。
 */
homeRouter.get("/chatter-protect", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  /* 状態を返す前に、15分正常と再起動を反映する */
  reconcileChatterProtectV1({
    siteId,
    levels: readChatterLiveLevelsV1(siteId),
    honorHealthReboot: true,
  });
  const view = chatterProtectViewV1(siteId);
  res.json({
    ok: true,
    siteId,
    siteName: opsSiteDisplayNameV1(siteId),
    active: view.active,
    staffBadge: view.staffBadge,
    customerBadge: view.customerBadge,
    logLabel: view.logLabel,
    sensors: view.sensors,
    customerPush: false,
  });
});

/**
 * 社内画面だけの手動解除。
 * お客様画面と顧客アカウントは拒否する。
 */
homeRouter.post("/chatter-protect/release", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const bearer = String(req.header("authorization") || "");
  const token = bearer.startsWith("Bearer ")
    ? bearer.slice(7).trim()
    : "";
  const session = token ? resolveAnySession(token) : null;
  const blocked = chatterReleaseBlockedReasonV1({
    hasSession: Boolean(session),
    scope: session && "scope" in session ? session.scope : null,
    role: session?.role ?? null,
    surface: shellyRebootSurfaceFromRequestV1({
      surfaceHeader: req.header("x-tisly-surface"),
      referer: req.header("referer"),
    }),
  });
  if (blocked) {
    res.status(403).json({ ok: false, error: blocked });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  const view = releaseChatterProtectForSiteV1(siteId);
  res.json({
    ok: true,
    released: true,
    siteId,
    siteName: opsSiteDisplayNameV1(siteId),
    active: view.active,
    staffBadge: view.staffBadge,
    customerBadge: view.customerBadge,
    logLabel: view.logLabel,
    sensors: view.sensors,
    customerPush: false,
  });
});

homeRouter.post("/chatter-protect", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const siteId = String(body.siteId ?? "").trim();
  const phase = String(body.phase ?? "").trim();
  const di = Number(body.di);
  if (!siteId || !phase) {
    res.status(400).json({ ok: false, error: "siteId and phase required" });
    return;
  }
  const result = await applyChatterProtectV1({
    siteId,
    di,
    sensorName: String(body.sensorName ?? ""),
    phase,
    reason: String(body.reason ?? ""),
  });
  res.json(result);
});

homeRouter.get("/ops-safety", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const maintenance = maintenanceViewV1(siteId);
  const cabinet = cabinetViewV1(siteId);
  res.json({
    ok: true,
    siteId,
    siteName: opsSiteDisplayNameV1(siteId),
    maintenance,
    cabinet,
    health: deviceHealthViewV1(siteId),
    notify: staffNotifyViewV1(siteId),
  });
});

/**
 * POST /api/home/v1/staff-notify
 * 作業タイマー、常時受信、保守異常の切替。
 */
homeRouter.post("/staff-notify", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const kind = String(req.body?.kind ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    let notify: ReturnType<typeof staffNotifyViewV1>;
    if (kind === "temp") {
      notify = setStaffTempNotifyV1(siteId, Number(req.body?.minutes));
    } else if (kind === "critical") {
      notify = setStaffCriticalEnabledV1(
        siteId,
        Boolean(req.body?.enabled)
      );
    } else if (kind === "normalAlways") {
      const raw = req.body?.value;
      const value = raw === null || raw === "default" ? null : Boolean(raw);
      notify = setStaffNormalAlwaysV1(siteId, value);
    } else if (kind === "sync") {
      notify = staffNotifyViewV1(siteId);
    } else {
      res.status(400).json({ ok: false, error: "kind required" });
      return;
    }
    const endpoint = String(req.body?.endpoint ?? "").trim();
    const shadow = endpoint
      ? adoptStaffPushEndpointV1(endpoint)
      : { removed: 0, adopted: false };
    res.json({
      ok: true,
      siteId,
      siteName: opsSiteDisplayNameV1(siteId),
      maintenance: maintenanceViewV1(siteId),
      cabinet: cabinetViewV1(siteId),
      health: deviceHealthViewV1(siteId),
      notify,
      shadowRemoved: shadow.removed,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "invalid",
    });
  }
});

/**
 * POST /api/home/v1/ops-safety/maintenance
 * minutes は 30 / 120 / 240。0 は今すぐ解除。
 */
homeRouter.post("/ops-safety/maintenance", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const minutes = Number(req.body?.minutes);
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    const maintenance =
      minutes === 0
        ? clearMaintenanceV1(siteId)
        : startMaintenanceV1(siteId, minutes);
    res.json({
      ok: true,
      siteId,
      siteName: opsSiteDisplayNameV1(siteId),
      maintenance,
      cabinet: cabinetViewV1(siteId),
      health: deviceHealthViewV1(siteId),
      notify: staffNotifyViewV1(siteId),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "invalid minutes",
    });
  }
});

/**
 * PUT /api/home/v1/hardware/shelly-failsafe
 */
homeRouter.put("/hardware/shelly-failsafe", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    findHomeSiteV1(siteId);
    const authKeyRaw = req.body?.shellyAuthKey;
    const patch: {
      autoRebootEnabled?: boolean;
      shellyEnabled?: boolean;
      shellyHost?: string;
      shellyServerUri?: string;
      shellyCloudId?: string;
      shellyDeviceId?: string;
      shellyChannel?: number;
      shellyAuthKey?: string;
      cooldownMinutes?: number;
    } = {
      autoRebootEnabled:
        req.body?.autoRebootEnabled !== undefined
          ? Boolean(req.body.autoRebootEnabled)
          : undefined,
      shellyEnabled:
        req.body?.shellyEnabled !== undefined
          ? Boolean(req.body.shellyEnabled)
          : undefined,
      shellyHost:
        req.body?.shellyHost !== undefined
          ? String(req.body.shellyHost)
          : undefined,
      shellyServerUri:
        req.body?.shellyServerUri !== undefined
          ? String(req.body.shellyServerUri)
          : undefined,
      shellyCloudId:
        req.body?.shellyCloudId !== undefined
          ? String(req.body.shellyCloudId)
          : undefined,
      shellyDeviceId:
        req.body?.shellyDeviceId !== undefined
          ? String(req.body.shellyDeviceId)
          : undefined,
      shellyChannel:
        req.body?.shellyChannel !== undefined
          ? Number(req.body.shellyChannel)
          : undefined,
      cooldownMinutes:
        req.body?.cooldownMinutes !== undefined
          ? Number(req.body.cooldownMinutes)
          : undefined,
    };
    /* 空文字はキー未変更（マスク表示の再保存対策） */
    if (typeof authKeyRaw === "string" && authKeyRaw.trim()) {
      patch.shellyAuthKey = authKeyRaw.trim();
    }
    const cfg = updateHomeShellyFailsafeV1(siteId, patch);
    res.json({
      ok: true,
      siteId: cfg.siteId || siteId,
      failsafe: maskHomeShellyFailsafeV1(cfg),
      message: "Shelly連携を保存しました",
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Shelly ローカル自律監視スクリプト
 * GET /api/home/v1/hardware/shelly-watchdog-script?siteId=
 */
homeRouter.get("/hardware/shelly-watchdog-script", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  const cfg = siteId ? getHomeShellyFailsafeV1(siteId) : null;
  const targetUrl =
    String(req.query.targetUrl ?? "").trim() ||
    (cfg?.shellyHost
      ? `http://${cfg.shellyHost.replace(/^https?:\/\//, "").split("/")[0]}/`
      : "http://192.168.1.50/");
  /* 監視対象は RP2350 側 URL（クエリで上書き可） */
  const rpTarget =
    String(req.query.rpTargetUrl ?? "").trim() ||
    "http://192.168.1.50/";
  const script = buildShellyLocalWatchdogScriptV1({
    targetUrl: rpTarget || targetUrl,
  });
  res.type("text/plain; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="tisly-shelly-auto-reboot-watchdog.js"'
  );
  res.send(script);
});

/**
 * DI 入力状態（リアルタイム）
 * GET /api/home/v1/hardware/di-status?siteId=
 */
homeRouter.get("/hardware/di-status", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    findHomeSiteV1(siteId);
    res.json({
      ok: true,
      siteId,
      channels: listHardwareDiStatusV1(siteId),
      polledAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * DI 擬似発報（ソフトウェア強制テスト）
 * POST /api/home/v1/hardware/test-di-trigger
 */
homeRouter.post("/hardware/test-di-trigger", async (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    const result = await triggerHardwareDiTestV1({
      siteId,
      diId: req.body?.diId,
      building: req.body?.building,
      di: req.body?.di,
      actor: String(req.body?.actor ?? "operator-pro"),
    });
    if (isToyoshimaSecuritySiteIdV1(siteId)) {
      syncToyoshimaConfigToFirmwareV1(siteId);
    }
    res.json({ siteId, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** 現場施工写真一覧 GET /api/home/v1/field-photos */
homeRouter.get("/field-photos", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    res.json({
      ok: true,
      siteId,
      photos: listHomeFieldPhotosV1(siteId),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** 現場施工写真アップロード POST /api/home/v1/field-photos */
homeRouter.post("/field-photos", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const imageBase64 = String(req.body?.imageBase64 ?? "").trim();
  if (!siteId || !imageBase64) {
    res.status(400).json({
      ok: false,
      error: "siteId と imageBase64 が必要です",
    });
    return;
  }
  try {
    const photo = addHomeFieldPhotoV1({
      siteId,
      category: req.body?.category,
      title: req.body?.title,
      imageBase64,
      fileName: req.body?.fileName,
      actor: String(req.body?.actor ?? "operator-pro"),
    });
    res.json({ ok: true, photo });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** 現場施工写真削除 DELETE /api/home/v1/field-photos/:photoId */
homeRouter.delete("/field-photos/:photoId", (req, res) => {
  const siteId = String(req.query.siteId ?? req.body?.siteId ?? "").trim();
  const photoId = String(req.params.photoId ?? "").trim();
  if (!siteId || !photoId) {
    res.status(400).json({ ok: false, error: "siteId と photoId が必要です" });
    return;
  }
  try {
    const ok = deleteHomeFieldPhotoV1(siteId, photoId);
    res.json({ ok, deleted: ok });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * 現場写真 QNAP 同期トリガー
 * POST /api/home/v1/field-photos/qnap-sync
 */
homeRouter.post("/field-photos/qnap-sync", async (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  try {
    const result = await syncHomeFieldPhotosToQnapV1(siteId);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** RP2350 DI 検知イベント（heartbeat 以外の明示 POST） */
homeRouter.post("/security/event", async (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const site = findHomeSiteV1(siteId);
  if (site.id !== siteId) {
    res.status(404).json({ ok: false, error: "site not found" });
    return;
  }
  const di = Number(req.body?.di ?? req.body?.input);
  if (di !== 1 && di !== 2) {
    res.status(400).json({ ok: false, error: "di must be 1 or 2" });
    return;
  }
  try {
    const result = await processHomeSecurityEventV1({
      siteId,
      di,
      pattern: req.body?.pattern as string | undefined,
    });
    res.json({
      ok: true,
      siteId,
      di,
      pattern: result.pattern,
      pushSent: result.pushSent,
      notifyPolicy: buildHomeSecurityNotifyPolicyV1(
        getHomeSecurityRulesV1(siteId)
      ),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** TiSLY Security 遠隔設定反映（RP2350 ポーリング連動） */
homeRouter.post("/security/config", (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const site = findHomeSiteV1(siteId);
  if (site.id !== siteId) {
    res.status(404).json({ ok: false, error: "site not found" });
    return;
  }
  const rules = applyHomeSecurityRulesPatchV1(
    siteId,
    req.body ?? {},
    String(req.body?.actor ?? "security-v1")
  );
  const delivered = deliveredLightScheduleV1(rules);
  res.json({
    ok: true,
    message: "実機へ設定を反映しました",
    rules: {
      ...rules,
      guardModeLabel: homeGuardModeLabelJaV1(rules.guardMode),
      astroPreview: delivered.astro,
      deliveredScheduleStart: delivered.scheduleStart,
      deliveredScheduleEnd: delivered.scheduleEnd,
    },
    notifyPolicy: buildHomeSecurityNotifyPolicyV1(rules),
    firmware: buildHomeSecurityFirmwareRulesV1(siteId),
  });
});

/** RP2350 向け防犯ルール JSON（ポーリング同期） */
homeRouter.get("/security-rules/firmware", (req, res) => {
  const siteId =
    String(req.query.siteId ?? "HOME-JP-ITABASHI-LIVE").trim();
  const token = String(
    req.headers["x-remote-test-token"] ?? ""
  ).trim();
  const expected = String(process.env.REMOTE_TEST_TOKEN ?? "").trim();
  if (expected && token !== expected) {
    res.status(403).json({ ok: false, error: "forbidden" });
    return;
  }
  const rules = buildHomeSecurityFirmwareRulesV1(siteId);
  const mmwave = itabashiMmwaveFirmwareExtraV1(siteId);
  res.json({
    ok: true,
    rules: mmwave ? { ...rules, ...mmwave } : rules,
  });
});

/** ワンタップ一括シーン */
homeRouter.post("/scene", async (req, res) => {
  const siteId = String(req.body?.siteId ?? "").trim();
  const scene = String(req.body?.scene ?? "").trim() as HomeSceneIdV1;
  if (!siteId || !SCENE_IDS.includes(scene)) {
    res.status(400).json({
      ok: false,
      error: "siteId and scene (away|welcome|goodnight) required",
    });
    return;
  }
  const result = await applyHomeSceneV1({
    siteId,
    scene,
    actor: req.body?.actor,
  });
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  const fullDashboard = buildHomeCustomerDashboardV1(siteId);
  const dashboard = sanitizeHomeCustomerDashboardV1(fullDashboard);
  res.json({ ...result, dashboard });
});

/** シーン一覧 */
homeRouter.get("/scenes", (_req, res) => {
  res.json({ ok: true, scenes: listHomeScenesV1() });
});

/** 防犯統計ダッシュボード */
homeRouter.get("/security-stats", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim();
  if (!siteId) {
    res.status(400).json({ ok: false, error: "siteId required" });
    return;
  }
  const days = Number(req.query.days ?? 7);
  res.json({
    ok: true,
    stats: buildHomeSecurityStatsV1({ siteId, days }),
  });
});

/** アクティビティタイムライン */
homeRouter.get("/activity-timeline", (req, res) => {
  const siteId = String(req.query.siteId ?? "").trim() || null;
  const limit = Number(req.query.limit ?? 50);
  const timeline = buildHomeActivityTimelineV1({ siteId, limit });
  res.json({ ok: true, timeline });
});

/** 豊島邸 Security ダッシュボード */
function registerToyoshimaHomeRoutes(prefix: string): void {
  homeRouter.get(`${prefix}/command`, async (req, res) => {
    /* 豊島実機の専用命令キュー
     * waitMs で長待ちし即時届ける */
    const token = String(
      req.headers["x-remote-test-token"] ?? ""
    ).trim();
    const expected = String(process.env.REMOTE_TEST_TOKEN ?? "").trim();
    if (expected && token !== expected) {
      res.status(403).json({ ok: false, error: "forbidden" });
      return;
    }
    const deviceId = String(
      req.query.deviceId ?? req.query.building ?? "main"
    ).trim();
    const waitMs = parseToyoshimaCommandWaitMsV1(req.query.waitMs);
    const command =
      waitMs > 0
        ? await consumeOrWaitToyoshimaDeviceCommandV1(deviceId, waitMs)
        : consumeToyoshimaDeviceCommandV1(deviceId);
    res.json(serializeToyoshimaDeviceCommandV1(command));
  });

  homeRouter.get(`${prefix}/dashboard`, (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    const siteId = String(req.query.siteId ?? SEC_JP_TOYOSHIMA_SITE_ID_V1).trim();
    if (!isToyoshimaSecuritySiteIdV1(siteId)) {
      res.status(404).json({ ok: false, error: "豊島邸サイトではありません" });
      return;
    }
    res.json({
      ok: true,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
      status: buildToyoshimaStatusSsotV1(),
    });
  });

  /**
   * 豊島邸稼働ステータス SSOT
   * /customer と /app が同じ値を読む
   */
  homeRouter.get(`${prefix}/status`, (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    const siteId = String(
      req.query.siteId ?? SEC_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    if (!isToyoshimaSecuritySiteIdV1(siteId)) {
      res.status(404).json({ ok: false, error: "豊島邸サイトではありません" });
      return;
    }
    const status = buildToyoshimaStatusSsotV1();
    res.json({
      ok: true,
      siteId,
      ...status,
    });
  });

  homeRouter.post(`${prefix}/event`, async (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const building = String(req.body?.building ?? "").trim();
    if (building !== "main" && building !== "detached") {
      res.status(400).json({
        ok: false,
        error: "building must be main or detached",
      });
      return;
    }
    const di = Number(req.body?.di);
    if (di !== 1 && di !== 2) {
      res.status(400).json({ ok: false, error: "di must be 1 or 2" });
      return;
    }
    try {
      console.log(
        `[toyoshima] POST /event building=${building} di=${di}` +
          ` siteId=${siteId} deviceId=${String(req.body?.deviceId ?? "")}` +
          ` message=${String(req.body?.message ?? "")}`
      );
      const result = await processToyoshimaSecurityEventV1({
        siteId,
        building: building as "main" | "detached",
        di,
        deviceId: req.body?.deviceId as string | undefined,
        source: "event",
      });
      console.log(
        `[toyoshima] POST /event done pushSent=${result.pushSent}` +
          ` sensorLabel=${result.sensorLabel}`
      );
      res.json({
        ...result,
        ok: true,
        accepted: true,
        dashboard: buildToyoshimaSecurityDashboardV1(siteId),
      });
    } catch (err) {
      /* 実機は 2.5s で切る。受理済みなら 200 を返す */
      console.error("[toyoshima] POST /event failed:", err);
      res.status(200).json({
        ok: true,
        accepted: true,
        pushSent: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  homeRouter.post(`${prefix}/control`, (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const building = String(req.body?.building ?? "").trim();
    if (building !== "main" && building !== "detached") {
      res.status(400).json({
        ok: false,
        error: "building must be main or detached",
      });
      return;
    }
    const action = String(req.body?.action ?? "").trim();
    const result = applyToyoshimaManualControlV1({
      siteId,
      building: building as "main" | "detached",
      action: action as
        | "do1_on"
        | "do1_off"
        | "do2_on"
        | "do2_off"
        | "do3_on"
        | "do3_off"
        | "patlite_test",
      actor: String(req.body?.actor ?? "app"),
    });
    if (!result.ok) {
      res.status(400).json({ ok: false, error: "未対応の操作です" });
      return;
    }
    res.json({
      ok: true,
      queued: true,
      command: action,
      pipeline: "immediate",
      building: result.state,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
    });
  });

  homeRouter.post(`${prefix}/heartbeat`, async (req, res) => {
    const building = String(req.body?.building ?? "").trim();
    if (building !== "main" && building !== "detached") {
      res.status(400).json({
        ok: false,
        error: "building must be main or detached",
      });
      return;
    }
    try {
      await recordToyoshimaHeartbeatV1({
        siteId: String(req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1),
        building: building as "main" | "detached",
        deviceId: req.body?.deviceId as string | undefined,
        boardTemp: req.body?.board_temp ?? req.body?.boardTemp,
        inputStates:
          req.body?.inputStates ??
          req.body?.input_states ??
          req.body?.inputs,
        uptimeSec: req.body?.uptime_sec ?? req.body?.uptimeSec,
        resetReason: req.body?.reset_reason ?? req.body?.resetReason,
        doLimitCuts: req.body?.do_limit_cuts ?? req.body?.doLimitCuts,
        disconnectSec:
          req.body?.disconnect_sec ?? req.body?.disconnectSec,
      });
      const firmwareVersion = String(
        req.body?.firmware_version ??
          req.body?.otaVersion ??
          req.body?.firmware ??
          ""
      ).trim();
      const kitting = extractTislyKittingFromHeartbeatV1(req.body);
      const ota = recordTislyOtaDeviceFirmwareV1({
        siteKey: "toyoshima",
        deviceId: String(req.body?.deviceId ?? building),
        building,
        firmwareVersion: firmwareVersion || null,
        shippable: kitting.shippable,
        rgbStatus: kitting.rgbStatus,
        selfTest: kitting.selfTest,
        otaEngine:
          String(
            req.body?.ota_engine ?? req.body?.otaEngine ?? ""
          ).trim() || null,
      });
      const dashSite = String(
        req.body?.siteId ?? SEC_JP_TOYOSHIMA_SITE_ID_V1
      ).trim();
      const dashboard = buildToyoshimaSecurityDashboardV1(dashSite);
      const lastHb =
        dashboard.commHealth?.lastHeartbeatAt || new Date().toISOString();
      const lastHeartbeatLabelJst = new Date(lastHb).toLocaleString("ja-JP", {
        timeZone: "Asia/Tokyo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      /* heartbeat 応答に手動命令を同梱する
       * ポーリング待ちを待たず実機へ届ける */
      const piggyback = consumeToyoshimaDeviceCommandV1(
        String(req.body?.deviceId ?? building)
      );
      const commandJson = serializeToyoshimaDeviceCommandV1(piggyback);
      /* 実機は応答全体をメモリに載せる。画面用の大きな JSON は付けない */
      res.json({
        ok: true,
        status: "ONLINE",
        building,
        lastHeartbeatAt: lastHb,
        lastHeartbeatLabelJst,
        onlineSummary: dashboard.commHealth?.onlineSummary,
        has_ota_update: ota.has_ota_update,
        update_required: ota.update_required,
        firmware_latest: ota.version,
        updateUrl: ota.updateUrl,
        scriptBaseUrl: ota.scriptBaseUrl,
        ota: {
          siteId: ota.siteId,
          version: ota.version,
          has_ota_update: ota.has_ota_update,
          update_required: ota.update_required,
          force: ota.force,
          updateUrl: ota.updateUrl,
          scriptBaseUrl: ota.scriptBaseUrl,
          files: ota.files,
          checksums: ota.checksums,
          skipFiles: ota.skipFiles,
          downloads: ota.downloads,
        },
        command: commandJson.command,
        channels: commandJson.channels,
        bypassSchedule: commandJson.bypassSchedule,
        forceRelayTest: commandJson.forceRelayTest,
        durationMs: commandJson.durationMs,
        queuedAt: commandJson.queuedAt,
        pipeline: commandJson.pipeline,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  homeRouter.post(`${prefix}/sync-config`, (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const homeId = HOME_JP_TOYOSHIMA_SITE_ID_V1;
    const firmware = syncToyoshimaConfigToFirmwareV1(siteId);
    const rules = getHomeSecurityRulesV1(homeId);
    res.json({
      ok: true,
      message: "主装置・子機へ設定を反映しました",
      firmware,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
      rules: {
        ...rules,
        guardModeLabel: homeGuardModeLabelJaV1(rules.guardMode),
      },
    });
  });

  /** 豊島邸運用設定（ハートビート監視等）取得 */
  homeRouter.get(`${prefix}/config`, (req, res) => {
    const siteId = String(
      req.query.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const config = getToyoshimaOpsConfigV1(siteId);
    res.json({
      ok: true,
      config,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
    });
  });

  /** 豊島邸運用設定を即時保存 */
  homeRouter.put(`${prefix}/config`, (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const patch: { heartbeatWatchEnabled?: boolean } = {};
    if (req.body?.heartbeatWatchEnabled !== undefined) {
      patch.heartbeatWatchEnabled = Boolean(req.body.heartbeatWatchEnabled);
    }
    const config = updateToyoshimaOpsConfigV1(siteId, patch);
    res.json({
      ok: true,
      message: config.heartbeatWatchEnabled
        ? "ハートビート死活監視を有効にしました"
        : "ハートビート死活監視を一時停止しました",
      config,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
    });
  });

  /** Guard Viewer / EZCloud 共有リンク取得（豊島邸） */
  homeRouter.get(`${prefix}/cloud-stream`, (_req, res) => {
    const code = "TOYOSHIMA001";
    const bindings = getCustomerTenantBindingsV1(code);
    const cloudStreamUrl = resolveCloudStreamUrlV1(bindings);
    res.json({
      ok: true,
      customerCode: code,
      cloudStreamUrl,
      shareUrl: bindings.shareUrl ?? cloudStreamUrl,
      nvrAppOpenUrl: bindings.nvrAppOpenUrl ?? null,
      embedReady: Boolean(cloudStreamUrl),
    });
  });

  /** Guard Viewer / EZCloud 共有リンク保存（豊島邸） */
  homeRouter.put(`${prefix}/cloud-stream`, (req, res) => {
    const code = "TOYOSHIMA001";
    const body = req.body ?? {};
    const patch: {
      customerCode: string;
      cloudStreamUrl?: string | null;
      shareUrl?: string | null;
      nvrAppOpenUrl?: string | null;
    } = { customerCode: code };
    if (body.cloudStreamUrl !== undefined) {
      patch.cloudStreamUrl = String(body.cloudStreamUrl ?? "").trim() || null;
    }
    if (body.shareUrl !== undefined) {
      patch.shareUrl = String(body.shareUrl ?? "").trim() || null;
    }
    if (body.nvrAppOpenUrl !== undefined) {
      patch.nvrAppOpenUrl = String(body.nvrAppOpenUrl ?? "").trim() || null;
    }
    // cloud と share を揃える（片側のみ更新時）
    if (
      patch.cloudStreamUrl !== undefined &&
      body.shareUrl === undefined
    ) {
      patch.shareUrl = patch.cloudStreamUrl;
    }
    if (
      patch.shareUrl !== undefined &&
      body.cloudStreamUrl === undefined &&
      patch.cloudStreamUrl === undefined
    ) {
      patch.cloudStreamUrl = patch.shareUrl;
    }
    const bindings = upsertCustomerTenantBindingsV1(patch);
    const cloudStreamUrl = resolveCloudStreamUrlV1(bindings);
    res.json({
      ok: true,
      message: cloudStreamUrl
        ? "クラウド共有リンクを保存しました"
        : "クラウド共有リンクをクリアしました",
      customerCode: code,
      cloudStreamUrl,
      shareUrl: bindings.shareUrl ?? cloudStreamUrl,
      nvrAppOpenUrl: bindings.nvrAppOpenUrl ?? null,
      embedReady: Boolean(cloudStreamUrl),
    });
  });

  homeRouter.post(`${prefix}/bulk-lights`, (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const action = req.body?.action === "off" ? "off" : "on";
    const durationRaw = req.body?.durationSec;
    const durationSec =
      durationRaw != null && Number.isFinite(Number(durationRaw))
        ? Number(durationRaw)
        : undefined;
    const result = applyToyoshimaBulkLightsV1({
      siteId,
      action,
      durationSec,
      actor: String(req.body?.actor ?? "customer-portal"),
    });
    res.json({
      ok: true,
      queued: true,
      command: action === "on" ? "bulk_on" : "bulk_off",
      channels: [1, 2, 3],
      pipeline: "immediate",
      action,
      durationSec: result.durationSec,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
    });
  });

  homeRouter.post(`${prefix}/alarm-clear`, (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    clearToyoshimaAlarmsV1({
      siteId,
      actor: String(req.body?.actor ?? "customer-portal"),
    });
    res.json({
      ok: true,
      dashboard: buildToyoshimaSecurityDashboardV1(siteId),
    });
  });

  homeRouter.put(`${prefix}/notify-mode`, (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    const sensorId = String(req.body?.sensorId ?? "").trim();
    const mode = String(req.body?.mode ?? "").trim();
    if (
      sensorId !== "detached_road" &&
      sensorId !== "detached_path" &&
      sensorId !== "main_beam" &&
      sensorId !== "main_beam_far" &&
      sensorId !== "main_beam_near"
    ) {
      res.status(400).json({ ok: false, error: "sensorId invalid" });
      return;
    }
    try {
      updateToyoshimaNotifyModeV1({
        siteId,
        sensorId,
        mode: mode as "critical" | "silent" | "off",
        actor: String(req.body?.actor ?? "customer-portal"),
      });
      res.json({
        ok: true,
        dashboard: buildToyoshimaSecurityDashboardV1(siteId),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  homeRouter.post(`${prefix}/test-notify`, async (req, res) => {
    const siteId = String(
      req.body?.siteId ?? HOME_JP_TOYOSHIMA_SITE_ID_V1
    ).trim();
    try {
      const result = await sendToyoshimaTestNotifyV1(siteId);
      res.json({
        ...result,
        dashboard: buildToyoshimaSecurityDashboardV1(siteId),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  homeRouter.get(`${prefix}/report`, (req, res) => {
    const siteId = String(req.query.siteId ?? SEC_JP_TOYOSHIMA_SITE_ID_V1).trim();
    const format = String(req.query.format ?? "text").trim();
    const includeStaff = String(req.query.staff ?? "") === "1";
    const body = buildToyoshimaActivityReportV1(siteId, {
      includeStaff,
    });
    if (format === "json") {
      res.json({
        ok: true,
        report: body,
        dashboard: buildToyoshimaSecurityDashboardV1(siteId),
      });
      return;
    }
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="toyoshima-security-report.txt"'
    );
    res.send(body);
  });
}

registerToyoshimaHomeRoutes("/toyoshima");
registerToyoshimaHomeRoutes("/toshima");

function noStoreItabashi(res: { setHeader: (k: string, v: string) => void }): void {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
}

/** 板橋自宅 通信ステータス SSOT */
homeRouter.get("/itabashi/status", (_req, res) => {
  noStoreItabashi(res);
  res.json(buildItabashiStatusSsotV1());
});

/**
 * 疑似 / 実機ハートビート
 * 既存の板橋 DI/DO は触らない
 */
homeRouter.post("/itabashi/lidar", (req, res) => {
  noStoreItabashi(res);
  const token = String(req.headers["x-remote-test-token"] ?? "").trim();
  const expected = String(process.env.REMOTE_TEST_TOKEN ?? "").trim();
  if (expected && token !== expected) {
    res.status(403).json({ ok: false, error: "forbidden" });
    return;
  }
  const result = ingestMatrixLidarFrameV1({
    siteId: req.body?.siteId,
    deviceId: req.body?.deviceId,
    matrix: req.body?.matrix,
  });
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json({
    ok: true,
    changed: result.changed,
    snapshot: result.snapshot,
  });
});

homeRouter.post("/itabashi/mmwave", async (req, res) => {
  const token = String(req.headers["x-remote-test-token"] ?? "").trim();
  const expected = String(process.env.REMOTE_TEST_TOKEN ?? "").trim();
  if (expected && token !== expected) {
    res.status(403).json({ ok: false, error: "forbidden" });
    return;
  }
  noStoreItabashi(res);
  const body = (req.body ?? {}) as {
    siteId?: string;
    deviceId?: string;
    sensor_id?: string;
    sensorId?: string;
    event?: string;
    label?: string;
  };
  const result = await ingestItabashiMmwaveEventV1(body);
  res.json(result);
});

homeRouter.get("/itabashi/mmwave", (req, res) => {
  noStoreItabashi(res);
  const siteId = String(req.query.siteId ?? "").trim();
  res.json(getItabashiMmwaveStatusV1(siteId || undefined));
});

homeRouter.post("/itabashi/mmwave/dwell", (req, res) => {
  noStoreItabashi(res);
  const body = (req.body ?? {}) as {
    dwellSec?: unknown;
    mmwaveHoldSeconds?: unknown;
    holdSec?: unknown;
    siteId?: string;
  };
  const sec = holdSecondsFromBodyV1(body);
  res.json(saveItabashiMmwaveDwellSecV1(sec, body.siteId));
});

homeRouter.post("/itabashi/mmwave/test", async (req, res) => {
  noStoreItabashi(res);
  const siteId = String(req.body?.siteId ?? "").trim();
  const result = await sendItabashiMmwaveTestPushV1(siteId || undefined);
  res.json(result);
});

homeRouter.get("/itabashi/lidar", (req, res) => {
  noStoreItabashi(res);
  const siteId = String(req.query.siteId ?? "HOME-JP-ITABASHI-LIVE").trim();
  res.json({
    ok: true,
    snapshot: getMatrixLidarSnapshotV1(siteId),
  });
});

homeRouter.post("/itabashi/heartbeat", (req, res) => {
  noStoreItabashi(res);
  const status = recordItabashiHeartbeatV1({
    boardTemp: req.body?.board_temp ?? req.body?.boardTemp ?? 36.2,
    deviceId: String(
      req.body?.deviceId ?? "rp2350-itabashi-main-01"
    ).trim(),
    uptimeSec: req.body?.uptime_sec ?? req.body?.uptimeSec,
    resetReason: req.body?.reset_reason ?? req.body?.resetReason,
    doLimitCuts: req.body?.do_limit_cuts ?? req.body?.doLimitCuts,
    disconnectSec: req.body?.disconnect_sec ?? req.body?.disconnectSec,
    inputStates:
      req.body?.inputStates ??
      req.body?.input_states ??
      req.body?.inputs,
  });
  noteItabashiMmwaveDiagV1({
    firmwareVersion:
      req.body?.firmwareVersion ??
      req.body?.firmware_version ??
      req.body?.firmware,
    gpio44: req.body?.gpio44,
    gpio44Level: req.body?.gpio44Level,
    gpio44Error: req.body?.gpio44Error,
  });
  const mmwave = getItabashiMmwaveStatusV1(HOME_ITABASHI_LIVE_SITE_ID_V1);
  res.json({
    ok: true,
    message: "最新の接続状態を取得しました",
    status,
    siteId: HOME_ITABASHI_LIVE_SITE_ID_V1,
    mmwaveHoldSeconds: mmwave.mmwaveHoldSeconds,
    mmwaveDwellSec: mmwave.dwellSec,
  });
});

homeRouter.get("/itabashi/config", (_req, res) => {
  noStoreItabashi(res);
  const status = buildItabashiStatusSsotV1();
  res.json({
    ok: true,
    config: {
      heartbeatWatchEnabled: status.heartbeatWatchEnabled,
    },
    status,
  });
});

registerRyugasakiSecurityRoutesV1(homeRouter);
registerKeepRisingSecurityRoutesV1(homeRouter);

homeRouter.put("/itabashi/config", (req, res) => {
  noStoreItabashi(res);
  const enabled =
    req.body?.heartbeatWatchEnabled === undefined
      ? true
      : Boolean(req.body.heartbeatWatchEnabled);
  const status = setItabashiHeartbeatWatchV1(enabled);
  res.json({
    ok: true,
    message: status.heartbeatWatchEnabled
      ? "ハートビート死活監視を有効化しました"
      : "ハートビート死活監視を一時停止しました",
    config: {
      heartbeatWatchEnabled: status.heartbeatWatchEnabled,
    },
    status,
  });
});
