/**
 * 全物件の信号機。判定だけをまとめる。
 * 実機の版と保存設定は変えない。
 * お客様画面には出さない。
 */

import {
  OPS_CABINET_CAUTION_C_V1,
  OPS_CABINET_DANGER_C_V1,
  cabinetViewV1,
  listOpsSiteGroupsV1,
  maintenanceRemainingMinV1,
  sensorFloodActiveV1,
} from "./home-ops-safety-v1.js";
import { deviceHealthViewV1 } from "./home-device-health-v1.js";
import { readItabashiHeartbeatV1 } from "./home-itabashi-comm-v1.js";
import { listToyoshimaHeartbeatAtsV1 } from "./home-toyoshima-security-v1.js";
import { buildRyugasakiStatusV1 } from "./home-ryugasaki-security-v1.js";
import { buildKeepRisingStatusV1 } from "./home-keeprising-security-v1.js";
import {
  readTislyFirmwareBoardV1,
  type TislyOtaSiteKeyV1,
} from "../firmware/tisly-rp2350-ota-v1.js";
import {
  siteLifecycleOfV1,
  unitFeedsSiteSignalV1,
  unitPresenceV1,
  watchedHeartbeatSlotsV1,
  type SiteLifecycleStatusV1,
  type UnitPresenceV1,
} from "./site-lifecycle-v1.js";

export type SiteHealthLevelV1 = "critical" | "warning" | "ok";

export interface SiteSignalFactsV1 {
  offline: boolean;
  offlineAgeMs: number | null;
  maintenance: boolean;
  maintenanceRemainingMin: number | null;
  cabinetTempC: number | null;
  wdtFrequent: boolean;
  sensorFlood: boolean;
  firmwareMismatch: boolean;
}

export interface SiteSignalRowV1 {
  siteId: string;
  securitySiteId: string;
  displayName: string;
  customerCode: string;
  healthLevel: SiteHealthLevelV1;
  statusLabel: string;
  boardTempC: number | null;
  uptimeSec: number | null;
  uptimeLabel: string;
  runningVersion: string | null;
  latestVersion: string | null;
  versionsMatch: boolean | null;
  lastHeartbeatAt: string | null;
  lifecycleStatus: SiteLifecycleStatusV1;
}

const RANK: Record<SiteHealthLevelV1, number> = {
  critical: 0,
  warning: 1,
  ok: 2,
};

const SITE_META: Record<
  string,
  {
    customerCode: string;
    securitySiteId: string;
    otaKey: TislyOtaSiteKeyV1;
  }
> = {
  "HOME-JP-ITABASHI-LIVE": {
    customerCode: "TOMS001",
    securitySiteId: "SEC-JP-ITABASHI-LIVE",
    otaKey: "itabashi",
  },
  "HOME-JP-TOYOSHIMA": {
    customerCode: "TOYOSHIMA001",
    securitySiteId: "SEC-JP-TOYOSHIMA-001",
    otaKey: "toyoshima",
  },
  "HOME-JP-RYUGASAKI": {
    customerCode: "WASHMATE001",
    securitySiteId: "SEC-JP-RYUGASAKI-001",
    otaKey: "ryugasaki",
  },
  "HOME-JP-KEEPRISING": {
    customerCode: "KEEPRISING001",
    securitySiteId: "SEC-JP-KEEPRISING-001",
    otaKey: "keeprising",
  },
};

function tempText(tempC: number): string {
  return `${tempC.toFixed(1)}℃`;
}

function ageText(ageMs: number): string {
  const min = Math.max(1, Math.round(ageMs / 60_000));
  if (min < 60) return `${min}分`;
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  if (rest === 0) return `${hours}時間`;
  return `${hours}時間${rest}分`;
}

/** 異常、注意、正常の順で短い文言を決める。 */
export function classifySiteSignalV1(facts: SiteSignalFactsV1): {
  healthLevel: SiteHealthLevelV1;
  statusLabel: string;
} {
  const temp = facts.cabinetTempC;
  const hot =
    temp != null && temp >= OPS_CABINET_DANGER_C_V1;
  const warm =
    temp != null &&
    temp >= OPS_CABINET_CAUTION_C_V1 &&
    temp < OPS_CABINET_DANGER_C_V1;
  const lost = facts.offline && !facts.maintenance;
  if (lost || hot || facts.wdtFrequent || facts.sensorFlood) {
    if (lost) {
      const span =
        facts.offlineAgeMs == null
          ? "未受信"
          : ageText(facts.offlineAgeMs);
      return {
        healthLevel: "critical",
        statusLabel: `🔴 オフライン ${span}`,
      };
    }
    if (hot && temp != null) {
      return {
        healthLevel: "critical",
        statusLabel: `🔴 高温警報 ${tempText(temp)}`,
      };
    }
    if (facts.wdtFrequent) {
      return {
        healthLevel: "critical",
        statusLabel: "🔴 再起動が続いています",
      };
    }
    return {
      healthLevel: "critical",
      statusLabel: "🔴 センサー連続発報",
    };
  }
  if (facts.maintenance || warm || facts.firmwareMismatch) {
    if (facts.maintenance) {
      const left = facts.maintenanceRemainingMin ?? 1;
      return {
        healthLevel: "warning",
        statusLabel: `🟡 点検中 残り${left}分`,
      };
    }
    if (warm && temp != null) {
      return {
        healthLevel: "warning",
        statusLabel: `🟡 高温注意 ${tempText(temp)}`,
      };
    }
    return {
      healthLevel: "warning",
      statusLabel: "🟡 OTA更新待機",
    };
  }
  return { healthLevel: "ok", statusLabel: "オンライン" };
}

function lifeBucket(status: string | undefined): number {
  if (status === "demo") return 1;
  if (status === "archived") return 2;
  return 0;
}

export function sortSiteSignalsV1<
  T extends {
    healthLevel: SiteHealthLevelV1;
    displayName: string;
    lifecycleStatus?: string;
  }
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const life = lifeBucket(a.lifecycleStatus) - lifeBucket(b.lifecycleStatus);
    if (life !== 0) return life;
    const rank = RANK[a.healthLevel] - RANK[b.healthLevel];
    if (rank !== 0) return rank;
    return a.displayName.localeCompare(b.displayName, "ja");
  });
}

interface SignalPulseSlotV1 {
  id: string;
  presence: UnitPresenceV1 | "unknown";
  at: string | null;
  tempC: number | null;
}

/**
 * 詳細画面と同じ最終心拍を、ユニットごとに並べる。
 * 温度は設置済みの実測だけを物件の代表値にする。
 */
function heartbeatSlotsOf(siteId: string): SignalPulseSlotV1[] {
  if (siteId === "HOME-JP-ITABASHI-LIVE") {
    const row = readItabashiHeartbeatV1();
    return [
      {
        id: "main",
        presence: unitPresenceV1(siteId, "main"),
        at: row.lastHeartbeatAt,
        tempC: row.boardTempC,
      },
    ];
  }
  if (siteId === "HOME-JP-TOYOSHIMA") {
    const rows = listToyoshimaHeartbeatAtsV1();
    return [
      {
        id: "main",
        presence: unitPresenceV1(siteId, "main"),
        at: rows[0]?.at ?? null,
        tempC: rows[0]?.tempC ?? null,
      },
      {
        id: "detached",
        presence: unitPresenceV1(siteId, "detached"),
        at: rows[1]?.at ?? null,
        tempC: rows[1]?.tempC ?? null,
      },
    ];
  }
  if (siteId === "HOME-JP-RYUGASAKI") {
    const row = buildRyugasakiStatusV1();
    return [
      {
        id: "main",
        presence: unitPresenceV1(siteId, "main"),
        at: row.lastHeartbeatAt,
        tempC: row.boardTempC,
      },
    ];
  }
  if (siteId === "HOME-JP-KEEPRISING") {
    const row = buildKeepRisingStatusV1();
    return [
      {
        id: "main",
        presence: unitPresenceV1(siteId, "main"),
        at: row.lastHeartbeatAt,
        tempC: row.boardTempC,
      },
    ];
  }
  return [
    {
      id: "main",
      presence: "unknown",
      at: null,
      tempC: null,
    },
  ];
}

function watchedTempC(slots: SignalPulseSlotV1[]): number | null {
  const temps = slots
    .filter((slot) =>
      unitFeedsSiteSignalV1({
        id: slot.id,
        presence: slot.presence,
      })
    )
    .map((slot) => slot.tempC)
    .filter((n): n is number => n != null);
  if (!temps.length) return null;
  return Math.max(...temps);
}

type FirmwareBoardV1 = {
  runningVersion: string | null;
  latestVersion: string | null;
  versionsMatch: boolean | null;
};

/** テストだけ配信版の差分を固定する。未設定なら本番の読取。 */
let firmwareOverrideForTest: FirmwareBoardV1 | undefined;

export function setSiteSignalFirmwareForTestV1(
  row: FirmwareBoardV1 | null
): void {
  firmwareOverrideForTest = row ?? {
    runningVersion: null,
    latestVersion: null,
    versionsMatch: null,
  };
}

export function clearSiteSignalFirmwareForTestV1(): void {
  firmwareOverrideForTest = undefined;
}

function emptyFirmware(): FirmwareBoardV1 {
  return {
    runningVersion: null,
    latestVersion: null,
    versionsMatch: null,
  };
}

function firmwareOf(otaKey: TislyOtaSiteKeyV1 | null): FirmwareBoardV1 {
  if (firmwareOverrideForTest) return firmwareOverrideForTest;
  if (!otaKey) return emptyFirmware();
  try {
    return readTislyFirmwareBoardV1(otaKey);
  } catch {
    return emptyFirmware();
  }
}

/** 登録現場を信号機の順で返す。 */
export function buildSiteSignalBoardV1(nowMs: number = Date.now()): {
  ok: true;
  generatedAt: string;
  counts: { critical: number; warning: number; ok: number; total: number };
  sites: SiteSignalRowV1[];
} {
  const rows: SiteSignalRowV1[] = [];
  for (const group of listOpsSiteGroupsV1()) {
    const life = siteLifecycleOfV1(group.key);
    if (!life || life.lifecycleStatus === "deleted") continue;
    const meta = SITE_META[group.key];
    let slots: SignalPulseSlotV1[] = [
      {
        id: "main",
        presence: "unknown",
        at: null,
        tempC: null,
      },
    ];
    try {
      slots = heartbeatSlotsOf(group.key);
    } catch {
      slots = [
        {
          id: "main",
          presence: "unknown",
          at: null,
          tempC: null,
        },
      ];
    }
    const link = watchedHeartbeatSlotsV1(slots, nowMs);
    const cabinet = cabinetViewV1(group.key).tempC;
    const temp = cabinet ?? watchedTempC(slots);
    const health = deviceHealthViewV1(group.key, nowMs);
    const remain = maintenanceRemainingMinV1(group.key, nowMs);
    const fw = firmwareOf(meta?.otaKey ?? null);
    const judged = classifySiteSignalV1({
      offline: link.offline,
      offlineAgeMs: link.ageMs,
      maintenance: remain != null,
      maintenanceRemainingMin: remain,
      cabinetTempC: temp,
      wdtFrequent: health.wdtFrequent,
      sensorFlood: sensorFloodActiveV1(group.key, nowMs),
      firmwareMismatch: fw.versionsMatch === false,
    });
    rows.push({
      siteId: group.key,
      securitySiteId: meta?.securitySiteId ?? group.key,
      displayName: group.name,
      customerCode: meta?.customerCode ?? "",
      healthLevel: judged.healthLevel,
      statusLabel: judged.statusLabel,
      boardTempC: temp,
      uptimeSec: health.uptimeSec,
      uptimeLabel: health.uptimeLabel,
      runningVersion: fw.runningVersion,
      latestVersion: fw.latestVersion,
      versionsMatch: fw.versionsMatch,
      lastHeartbeatAt: link.latest,
      lifecycleStatus: life.lifecycleStatus,
    });
  }
  const sites = sortSiteSignalsV1(rows);
  const counted = sites.filter((row) => row.lifecycleStatus === "active");
  const counts = {
    critical: 0,
    warning: 0,
    ok: 0,
    total: counted.length,
  };
  for (const row of counted) counts[row.healthLevel] += 1;
  return {
    ok: true,
    generatedAt: new Date(nowMs).toISOString(),
    counts,
    sites,
  };
}
