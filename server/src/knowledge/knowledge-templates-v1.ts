/** TiSLY Knowledge — PLC / RP テンプレート v1 */

import fs from "fs";
import path from "path";
import { getKnowledgeFolderPath } from "./knowledge-paths-v1.js";
import { getKnowledgeCardV1, saveKnowledgeCardV1 } from "./knowledge-store-v1.js";
import {
  PLC_TEMPLATE_META_V1,
  PLC_TEMPLATE_TOPICS_V1,
  RP_TEMPLATE_TOPICS_V1,
  type KnowledgeCardV1,
} from "./knowledge-types.js";
import { seedFabFinishKnowledgeCardsV1 } from "./knowledge-fab-finish-seed-v1.js";
import { seedEcoWaterPhKnowledgeCardsV1 } from "./knowledge-eco-water-ph-seed-v1.js";
import { seedEcoWaterFieldKnowledgeCardsV1 } from "./knowledge-eco-water-field-seed-v1.js";
import { seedSecurityFloorKnowledgeCardsV1 } from "./knowledge-security-floor-seed-v1.js";
import { seedOpsInsightKnowledgeCardsV1 } from "./knowledge-ops-insight-seed-v1.js";
import { seedSecurityStreamKnowledgeCardsV1 } from "./knowledge-security-stream-seed-v1.js";
import { seedVoiceCallKnowledgeCardsV1 } from "./knowledge-voice-call-seed-v1.js";
import { seedFactoryStlKnowledgeCardsV1 } from "./knowledge-factory-stl-seed-v1.js";
import { seedRevopointScanKnowledgeCardsV1 } from "./knowledge-revopoint-scan-seed-v1.js";
import { seedHybrid3dStoreKnowledgeCardsV1 } from "./knowledge-hybrid-3d-store-seed-v1.js";
import { seedParametric3dKnowledgeCardsV1 } from "./knowledge-parametric-3d-seed-v1.js";
import { seedFactoryDxPart1KnowledgeCardsV1 } from "./knowledge-factory-dx-part1-seed-v1.js";
import { seedFactoryDxPart2KnowledgeCardsV1 } from "./knowledge-factory-dx-part2-seed-v1.js";
import { seedIrBeamMountKnowledgeCardsV1 } from "./knowledge-ir-beam-mount-seed-v1.js";
import { seedRj45BeamHousingKnowledgeCardsV1 } from "./knowledge-rj45-beam-housing-seed-v1.js";
import { seedSmartIntercomKnowledgeCardsV1 } from "./knowledge-smart-intercom-seed-v1.js";
import { seedHomeIntercomKnowledgeCardsV1 } from "./knowledge-home-intercom-seed-v1.js";
import { seedTextTo3dKnowledgeCardsV1 } from "./knowledge-text-to-3d-seed-v1.js";
import { seedMultiAngleSketchKnowledgeCardsV1 } from "./knowledge-multi-angle-sketch-seed-v1.js";
import { seedRp2350CoverKnowledgeCardsV1 } from "./knowledge-rp2350-cover-seed-v1.js";
import { seedFieldDx3dKnowledgeCardsV1 } from "./knowledge-field-dx-3d-seed-v1.js";
import { seedTopDownOrientKnowledgeCardsV1 } from "./knowledge-top-down-orient-seed-v1.js";
import { seedPartOffsetOrientKnowledgeCardsV1 } from "./knowledge-part-offset-orient-seed-v1.js";
import { seedAttendanceNfcKnowledgeCardsV1 } from "./knowledge-attendance-nfc-seed-v1.js";
import { seedRs485ModbusStandardKnowledgeCardsV1 } from "./knowledge-rs485-modbus-standard-seed-v1.js";
import { seedCustomerDevicesKnowledgeCardsV1 } from "./knowledge-customer-devices-seed-v1.js";
import { seedHeartbeatCloneKnowledgeCardsV1 } from "./knowledge-heartbeat-clone-seed-v1.js";
import { seedStatusRefreshKnowledgeCardsV1 } from "./knowledge-status-refresh-seed-v1.js";
import { seedShellyFailsafeKnowledgeCardsV1 } from "./knowledge-shelly-failsafe-seed-v1.js";
import { seedGuardViewerEmbedKnowledgeCardsV1 } from "./knowledge-guard-viewer-embed-seed-v1.js";
import { seedPwaTenantSkeletonKnowledgeCardsV1 } from "./knowledge-pwa-tenant-skeleton-seed-v1.js";
import { seedHbRetryShellyLockKnowledgeCardsV1 } from "./knowledge-hb-retry-shelly-lock-seed-v1.js";
import { seedRp2350OtaStandardKnowledgeCardsV1 } from "./knowledge-rp2350-ota-standard-seed-v1.js";
import { seedRp2350RgbKittingKnowledgeCardsV1 } from "./knowledge-rp2350-rgb-kitting-seed-v1.js";
import { seedHwKittingSurgeKnowledgeCardsV1 } from "./knowledge-hw-kitting-surge-seed-v1.js";
import { seedLeakageCurrentStandardKnowledgeCardsV1 } from "./knowledge-leakage-current-standard-seed-v1.js";
import { seedUiuxDesignStandardKnowledgeCardsV1 } from "./knowledge-uiux-design-standard-seed-v1.js";
import { seedMatrixLidarHeatmapKnowledgeCardsV1 } from "./knowledge-matrix-lidar-heatmap-seed-v1.js";
import { seedMmwaveGpio44KnowledgeCardsV1 } from "./knowledge-mmwave-gpio44-seed-v1.js";
import { seedWdtHangGuardKnowledgeCardsV1 } from "./knowledge-wdt-hang-guard-seed-v1.js";
import { seedInfraCareKnowledgeCardsV1 } from "./knowledge-infra-care-seed-v1.js";
import { seedLanFlapKnowledgeCardsV1 } from "./knowledge-lan-flap-seed-v1.js";
import { seedChatterProtectKnowledgeCardsV1 } from "./knowledge-chatter-protect-seed-v1.js";
import { seedCustomerHandoverKnowledgeCardsV1 } from "./knowledge-customer-handover-seed-v1.js";
import { seedDiNcStandardKnowledgeCardsV1 } from "./knowledge-di-nc-standard-seed-v1.js";
import { seedDeployOtaKnowledgeCardsV1 } from "./knowledge-deploy-ota-seed-v1.js";
import { seedOpsSafetyKnowledgeCardsV1 } from "./knowledge-ops-safety-seed-v1.js";
import { seedDoGuardKnowledgeCardsV1 } from "./knowledge-do-guard-seed-v1.js";
import { seedStaffNotifyKnowledgeCardsV1 } from "./knowledge-staff-notify-seed-v1.js";
import { seedRp2350BaselineKnowledgeCardsV1 } from "./knowledge-rp2350-baseline-seed-v1.js";
import { seedAstroRecoveryKnowledgeCardsV1 } from "./knowledge-astro-recovery-seed-v1.js";
import { seedSiteSignalKnowledgeCardsV1 } from "./knowledge-site-signal-seed-v1.js";
import { seedSiteLifecycleKnowledgeCardsV1 } from "./knowledge-site-lifecycle-seed-v1.js";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const PLC_TOPIC_SLUG: Record<(typeof PLC_TEMPLATE_TOPICS_V1)[number], string> = {
  自己保持: "SELF-HOLD",
  非常停止: "E-STOP",
  点滅: "BLINK",
  タイマー: "TIMER",
  インターロック: "INTERLOCK",
  順序制御: "SEQUENCE",
};

const RP_TOPIC_SLUG: Record<(typeof RP_TEMPLATE_TOPICS_V1)[number], string> = {
  RP2350: "RP2350",
  ESP32: "ESP32",
  配線例: "WIRING",
  回路図: "SCHEMATIC",
  設定例: "CONFIG",
};

function buildPlcSummary(topic: (typeof PLC_TEMPLATE_TOPICS_V1)[number]): string {
  const meta = PLC_TEMPLATE_META_V1[topic];
  return [
    `PLC ${topic} の GX Works3 向け標準テンプレート。`,
    `ラダー: ${meta.ladder}`,
    `用途: ${meta.usage}`,
    `注意点: ${meta.cautions}`,
  ].join("\n");
}

function buildLadderMarkdown(topic: (typeof PLC_TEMPLATE_TOPICS_V1)[number], slug: string): string {
  const meta = PLC_TEMPLATE_META_V1[topic];
  return `# PLC ${topic} — GX Works3 テンプレート

## ラダー説明
${meta.ladder}

## 用途
${meta.usage}

## 注意点
${meta.cautions}

## 関連ファイル
- Ladder/${slug.toLowerCase()}-template.md
- PLC/Templates/（MotherShip 同期）

TiSLY Knowledge — keyword search v1
`;
}

function ensureTemplatePlaceholder(folder: "PLC" | "RP" | "Ladder", fileName: string, content?: string): void {
  const dir = getKnowledgeFolderPath(folder === "Ladder" ? "Ladder" : folder);
  const filePath = path.join(dir, fileName);
  if (!fs.existsSync(filePath) || content) {
    fs.writeFileSync(filePath, content ?? `# ${fileName}\n\nTiSLY Knowledge template placeholder.\n`, "utf8");
  }
}

export function seedPlcKnowledgeTemplatesV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  PLC_TEMPLATE_TOPICS_V1.forEach((topic) => {
    const slug = PLC_TOPIC_SLUG[topic];
    const id = `PLC-${slug}-001`;
    const fileName = `${slug.toLowerCase()}-template.md`;
    const summary = buildPlcSummary(topic);
    ensureTemplatePlaceholder("Ladder", fileName, buildLadderMarkdown(topic, slug));

    const existing = getKnowledgeCardV1(id);
    if (existing) {
      if (!existing.summary.includes("用途:") || !existing.summary.includes("ラダー:")) {
        saveKnowledgeCardV1({
          ...existing,
          summary,
          tags: [...new Set([...(existing.tags ?? []), "PLC", topic, "テンプレート", "GX Works3"])],
          updatedAt: todayIsoDate(),
        });
      }
      return;
    }

    created.push(
      saveKnowledgeCardV1({
        id,
        title: `PLC ${topic}`,
        category: "PLC",
        tags: ["PLC", topic, "テンプレート", "GX Works3"],
        summary,
        files: [`Ladder/${fileName}`],
        updatedAt: todayIsoDate(),
        sourceType: "plc-template",
      })
    );
  });
  return created;
}

export function seedRpKnowledgeTemplatesV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  RP_TEMPLATE_TOPICS_V1.forEach((topic) => {
    const slug = RP_TOPIC_SLUG[topic];
    const id = `RP-${slug}-001`;
    if (getKnowledgeCardV1(id)) return;
    const fileName = `${slug.toLowerCase()}-example.md`;
    ensureTemplatePlaceholder("RP", fileName);
    created.push(
      saveKnowledgeCardV1({
        id,
        title: `${topic} ナレッジ`,
        category: "TiSLY",
        tags: ["RP", "ESP", topic, "PlatformIO"],
        summary: `${topic} の配線・設定・回路図ナレッジ。RP2350 / ESP 系テンプレート。`,
        files: [`RP/${fileName}`],
        updatedAt: todayIsoDate(),
        sourceType: "rp-template",
      })
    );
  });
  return created;
}

export function ensureKnowledgeLibraryTemplatesV1(): {
  plcCreated: number;
  rpCreated: number;
  fabFinishCreated: number;
  ecoWaterPhCreated: number;
  ecoWaterFieldCreated: number;
  securityFloorCreated: number;
  opsInsightCreated: number;
  securityStreamCreated: number;
  voiceCallCreated: number;
  factoryStlCreated: number;
  revopointScanCreated: number;
  hybrid3dStoreCreated: number;
  parametric3dCreated: number;
  factoryDxPart1Created: number;
  factoryDxPart2Created: number;
  irBeamMountCreated: number;
  rj45BeamHousingCreated: number;
  smartIntercomCreated: number;
  homeIntercomCreated: number;
  textTo3dCreated: number;
  multiAngleSketchCreated: number;
  rp2350CoverCreated: number;
  fieldDx3dCreated: number;
  topDownOrientCreated: number;
  partOffsetOrientCreated: number;
  attendanceNfcCreated: number;
  rs485ModbusStandardCreated: number;
  customerDevicesCreated: number;
  heartbeatCloneCreated: number;
  statusRefreshCreated: number;
  shellyFailsafeCreated: number;
  guardViewerEmbedCreated: number;
  pwaTenantSkeletonCreated: number;
  hbRetryShellyLockCreated: number;
  rp2350OtaStandardCreated: number;
  rp2350RgbKittingCreated: number;
  hwKittingSurgeCreated: number;
  leakageCurrentStandardCreated: number;
  uiuxDesignStandardCreated: number;
  matrixLidarHeatmapCreated: number;
  mmwaveGpio44Created: number;
  deployOtaCreated: number;
  opsSafetyCreated: number;
  doGuardCreated: number;
  staffNotifyCreated: number;
  rp2350BaselineCreated: number;
  astroRecoveryCreated: number;
  siteSignalCreated: number;
  siteLifecycleCreated: number;
  wdtHangGuardCreated: number;
  infraCareCreated: number;
  lanFlapCreated: number;
  chatterProtectCreated: number;
  customerHandoverCreated: number;
  diNcStandardCreated: number;
} {
  const plc = seedPlcKnowledgeTemplatesV1();
  const rp = seedRpKnowledgeTemplatesV1();
  const fab = seedFabFinishKnowledgeCardsV1();
  const ecoWaterPh = seedEcoWaterPhKnowledgeCardsV1();
  const ecoWaterField = seedEcoWaterFieldKnowledgeCardsV1();
  const securityFloor = seedSecurityFloorKnowledgeCardsV1();
  const opsInsight = seedOpsInsightKnowledgeCardsV1();
  const securityStream = seedSecurityStreamKnowledgeCardsV1();
  const voiceCall = seedVoiceCallKnowledgeCardsV1();
  const factoryStl = seedFactoryStlKnowledgeCardsV1();
  const revopointScan = seedRevopointScanKnowledgeCardsV1();
  const hybrid3dStore = seedHybrid3dStoreKnowledgeCardsV1();
  const parametric3d = seedParametric3dKnowledgeCardsV1();
  const factoryDxPart1 = seedFactoryDxPart1KnowledgeCardsV1();
  const factoryDxPart2 = seedFactoryDxPart2KnowledgeCardsV1();
  const irBeamMount = seedIrBeamMountKnowledgeCardsV1();
  const rj45BeamHousing = seedRj45BeamHousingKnowledgeCardsV1();
  const smartIntercom = seedSmartIntercomKnowledgeCardsV1();
  const homeIntercom = seedHomeIntercomKnowledgeCardsV1();
  const textTo3d = seedTextTo3dKnowledgeCardsV1();
  const multiAngleSketch = seedMultiAngleSketchKnowledgeCardsV1();
  const rp2350Cover = seedRp2350CoverKnowledgeCardsV1();
  const fieldDx3d = seedFieldDx3dKnowledgeCardsV1();
  const topDownOrient = seedTopDownOrientKnowledgeCardsV1();
  const partOffsetOrient = seedPartOffsetOrientKnowledgeCardsV1();
  const attendanceNfc = seedAttendanceNfcKnowledgeCardsV1();
  const rs485ModbusStandard = seedRs485ModbusStandardKnowledgeCardsV1();
  const customerDevices = seedCustomerDevicesKnowledgeCardsV1();
  const heartbeatClone = seedHeartbeatCloneKnowledgeCardsV1();
  const statusRefresh = seedStatusRefreshKnowledgeCardsV1();
  const shellyFailsafe = seedShellyFailsafeKnowledgeCardsV1();
  const guardViewerEmbed = seedGuardViewerEmbedKnowledgeCardsV1();
  const pwaTenantSkeleton = seedPwaTenantSkeletonKnowledgeCardsV1();
  const hbRetryShellyLock = seedHbRetryShellyLockKnowledgeCardsV1();
  const rp2350OtaStandard = seedRp2350OtaStandardKnowledgeCardsV1();
  const rp2350RgbKitting = seedRp2350RgbKittingKnowledgeCardsV1();
  const hwKittingSurge = seedHwKittingSurgeKnowledgeCardsV1();
  const leakageCurrentStandard = seedLeakageCurrentStandardKnowledgeCardsV1();
  const uiuxDesignStandard = seedUiuxDesignStandardKnowledgeCardsV1();
  const matrixLidarHeatmap = seedMatrixLidarHeatmapKnowledgeCardsV1();
  const mmwaveGpio44 = seedMmwaveGpio44KnowledgeCardsV1();
  const wdtHangGuard = seedWdtHangGuardKnowledgeCardsV1();
  const infraCare = seedInfraCareKnowledgeCardsV1();
  const lanFlap = seedLanFlapKnowledgeCardsV1();
  const chatterProtect = seedChatterProtectKnowledgeCardsV1();
  const customerHandover = seedCustomerHandoverKnowledgeCardsV1();
  const diNcStandard = seedDiNcStandardKnowledgeCardsV1();
  const deployOta = seedDeployOtaKnowledgeCardsV1();
  const opsSafety = seedOpsSafetyKnowledgeCardsV1();
  const doGuard = seedDoGuardKnowledgeCardsV1();
  const staffNotify = seedStaffNotifyKnowledgeCardsV1();
  const rp2350Baseline = seedRp2350BaselineKnowledgeCardsV1();
  const astroRecovery = seedAstroRecoveryKnowledgeCardsV1();
  const siteSignal = seedSiteSignalKnowledgeCardsV1();
  const siteLifecycle = seedSiteLifecycleKnowledgeCardsV1();
  return {
    plcCreated: plc.length,
    rpCreated: rp.length,
    fabFinishCreated: fab.length,
    ecoWaterPhCreated: ecoWaterPh.length,
    ecoWaterFieldCreated: ecoWaterField.length,
    securityFloorCreated: securityFloor.length,
    opsInsightCreated: opsInsight.length,
    securityStreamCreated: securityStream.length,
    voiceCallCreated: voiceCall.length,
    factoryStlCreated: factoryStl.length,
    revopointScanCreated: revopointScan.length,
    hybrid3dStoreCreated: hybrid3dStore.length,
    parametric3dCreated: parametric3d.length,
    factoryDxPart1Created: factoryDxPart1.length,
    factoryDxPart2Created: factoryDxPart2.length,
    irBeamMountCreated: irBeamMount.length,
    rj45BeamHousingCreated: rj45BeamHousing.length,
    smartIntercomCreated: smartIntercom.length,
    homeIntercomCreated: homeIntercom.length,
    textTo3dCreated: textTo3d.length,
    multiAngleSketchCreated: multiAngleSketch.length,
    rp2350CoverCreated: rp2350Cover.length,
    fieldDx3dCreated: fieldDx3d.length,
    topDownOrientCreated: topDownOrient.length,
    partOffsetOrientCreated: partOffsetOrient.length,
    attendanceNfcCreated: attendanceNfc.length,
    rs485ModbusStandardCreated: rs485ModbusStandard.length,
    customerDevicesCreated: customerDevices.length,
    heartbeatCloneCreated: heartbeatClone.length,
    statusRefreshCreated: statusRefresh.length,
    shellyFailsafeCreated: shellyFailsafe.length,
    guardViewerEmbedCreated: guardViewerEmbed.length,
    pwaTenantSkeletonCreated: pwaTenantSkeleton.length,
    hbRetryShellyLockCreated: hbRetryShellyLock.length,
    rp2350OtaStandardCreated: rp2350OtaStandard.length,
    rp2350RgbKittingCreated: rp2350RgbKitting.length,
    hwKittingSurgeCreated: hwKittingSurge.length,
    leakageCurrentStandardCreated: leakageCurrentStandard.length,
    uiuxDesignStandardCreated: uiuxDesignStandard.length,
    matrixLidarHeatmapCreated: matrixLidarHeatmap.length,
    mmwaveGpio44Created: mmwaveGpio44.length,
    deployOtaCreated: deployOta.length,
    opsSafetyCreated: opsSafety.length,
    doGuardCreated: doGuard.length,
    staffNotifyCreated: staffNotify.length,
    rp2350BaselineCreated: rp2350Baseline.length,
    astroRecoveryCreated: astroRecovery.length,
    siteSignalCreated: siteSignal.length,
    siteLifecycleCreated: siteLifecycle.length,
    wdtHangGuardCreated: wdtHangGuard.length,
    infraCareCreated: infraCare.length,
    lanFlapCreated: lanFlap.length,
    chatterProtectCreated: chatterProtect.length,
    customerHandoverCreated: customerHandover.length,
    diNcStandardCreated: diNcStandard.length,
  };
}
