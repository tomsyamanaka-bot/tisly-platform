/**
 * 画面と定期確認が使う、いまの DI。
 * 検知中だけ保護の自動解除を止める。
 * 実機のファームはここでは変えない。
 */

import { canonicalOpsSiteKeyV1 } from "./home-ops-safety-v1.js";
import { toyoshimaChatterDiLevelsV1 } from "./home-toyoshima-security-v1.js";
import { keepRisingChatterDiLevelsV1 } from "./home-keeprising-security-v1.js";
import { ryugasakiChatterDiLevelsV1 } from "./home-ryugasaki-security-v1.js";
import { getRemoteTestStatus } from "../remote-test/remote-test-state.js";

export function readChatterLiveLevelsV1(
  siteId: string
): Record<number, boolean> | null {
  const key = canonicalOpsSiteKeyV1(siteId);
  try {
    if (key === "HOME-JP-TOYOSHIMA") {
      return toyoshimaChatterDiLevelsV1();
    }
    if (key === "HOME-JP-KEEPRISING") {
      return keepRisingChatterDiLevelsV1();
    }
    if (key === "HOME-JP-RYUGASAKI") {
      return ryugasakiChatterDiLevelsV1();
    }
    if (key === "HOME-JP-ITABASHI-LIVE") {
      const inputs = getRemoteTestStatus().inputStates || {};
      const levels: Record<number, boolean> = {};
      for (const [name, value] of Object.entries(inputs)) {
        const di = Number(name);
        if (!Number.isFinite(di)) continue;
        levels[di] = value === "on";
      }
      return levels;
    }
  } catch {
    return null;
  }
  return null;
}
