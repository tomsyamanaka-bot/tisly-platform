/**
 * 心拍が無いあいだも、15分正常を見る。
 * 1分ごと。テスト中は起動しない。
 */

import { listOpsSiteGroupsV1 } from "./home-ops-safety-v1.js";
import { reconcileChatterProtectAllV1 } from "./home-chatter-protect-v1.js";
import { readChatterLiveLevelsV1 } from "./home-chatter-protect-live-v1.js";

let started = false;

export function runChatterProtectSweepOnceV1(nowMs: number = Date.now()): void {
  const levelsBySite: Record<string, Record<number, boolean> | null> = {};
  for (const group of listOpsSiteGroupsV1()) {
    levelsBySite[group.key] = readChatterLiveLevelsV1(group.key);
  }
  reconcileChatterProtectAllV1({
    nowMs,
    levelsBySite,
    honorHealthReboot: true,
  });
}

export function startChatterProtectSweepV1(): void {
  if (started) return;
  if (process.env.NODE_ENV === "test") return;
  if (process.env.TISLY_CHATTER_SWEEP === "0") return;
  started = true;
  const tick = () => {
    try {
      runChatterProtectSweepOnceV1();
    } catch (err) {
      console.error(
        "[chatter-protect] sweep",
        err instanceof Error ? err.message : err
      );
    }
  };
  tick();
  const timer = setInterval(tick, 60_000);
  if (typeof timer.unref === "function") timer.unref();
}
