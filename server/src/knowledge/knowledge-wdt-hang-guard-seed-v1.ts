/**
 * RP2350 の WDT ハング根絶
 * （既存保護・末尾追記）
 */

import type {
  KnowledgeCardInputV1,
  KnowledgeCardV1,
} from "./knowledge-types.js";
import {
  getKnowledgeCardV1,
  loadKnowledgeSearchIndexV1,
  rebuildKnowledgeSearchIndexV1,
  saveKnowledgeCardV1,
} from "./knowledge-store-v1.js";

export interface WdtHangGuardModuleSeedItemV1 {
  id: string;
  title: string;
  summary: string;
  body: string;
  genre: string;
  tags: string[];
  pdf_url: string | null;
  createdAt: string;
}

export const WDT_HANG_GUARD_MODULE_SEED_IDS = [
  "kn-seed-wdt-hang-guard-001",
] as const;

export const WDT_HANG_GUARD_CARD_IDS = ["OPS-WDT-HANG-GUARD-001"] as const;

const SEED_CREATED_AT = "2026-11-27T00:00:00.000Z";
const SEED_UPDATED_AT = "2026-11-27";

const TITLE =
  "【安定化標準】RP2350 WDTハング根絶仕様（3秒タイムアウト・DNSキャッシュ・ソケット完全解放・分割sleep）";

const TAGS = [
  "#WDT対策",
  "#通信安定化",
  "#W5500",
  "#RP2350",
  "#全物件標準",
  "#TiSLY_Core",
];

const SUMMARY =
  "無人時間帯に数時間おきに発生するWDT強制リセットを防ぐため、0.5秒刻みの給餌付きsleep、全通信3秒タイムアウト＆finallyソケット解放＋GC、接続先DNSのメモリキャッシュ、NTP同期の短タイムアウト化を全物件標準テンプレートへ統合した安定化仕様。";

const BODY = [
  "【待ち】",
  "1秒以上の sleep は使わない。400ms ごとにウォッチドッグへ給餌する。",
  "",
  "【通信】",
  "HTTP と NTP は 3 秒で切る。終わったらソケットを閉じ、GC する。",
  "接続先の DNS はメモリに 6 時間残す。通信失敗が 3 回続いたときだけ引き直す。",
  "Flash へは書かない。",
  "",
  "【時刻】",
  "NTP は起動時と 6 時間ごと。失敗しても、いまの時計でリレー判定を続ける。",
  "9 時間は基板の時計へ足さない。評価のときだけ 32400 秒を足す。",
].join("\n");

type Def = {
  moduleId: (typeof WDT_HANG_GUARD_MODULE_SEED_IDS)[number];
  cardId: (typeof WDT_HANG_GUARD_CARD_IDS)[number];
  title: string;
  tags: string[];
  summary: string;
  body: string;
  genre: string;
  category: string;
};

const DEFS: Def[] = [
  {
    moduleId: "kn-seed-wdt-hang-guard-001",
    cardId: "OPS-WDT-HANG-GUARD-001",
    title: TITLE,
    tags: TAGS,
    genre: "IOT関連",
    category: "IOT関連",
    summary: SUMMARY,
    body: BODY,
  },
];

export function getWdtHangGuardModuleSeedItemsV1(): WdtHangGuardModuleSeedItemV1[] {
  return DEFS.map((d) => ({
    id: d.moduleId,
    title: d.title,
    summary: d.summary,
    body: d.body,
    genre: d.genre,
    tags: [...d.tags],
    pdf_url: null,
    createdAt: SEED_CREATED_AT,
  }));
}

export function getWdtHangGuardCardSeedInputsV1(): KnowledgeCardInputV1[] {
  return DEFS.map((d) => ({
    id: d.cardId,
    title: d.title,
    category: d.category,
    tags: [...d.tags],
    summary: `${d.summary}\n\n${d.body}`,
    body: d.body,
    files: [],
    updatedAt: SEED_UPDATED_AT,
    sourceType: "manual" as const,
    qnapSyncStatus: "pending" as const,
  }));
}

export function seedWdtHangGuardKnowledgeCardsV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  for (const input of getWdtHangGuardCardSeedInputsV1()) {
    const existing = getKnowledgeCardV1(input.id!);
    if (
      existing &&
      existing.title === input.title &&
      existing.summary === input.summary &&
      existing.body === input.body &&
      JSON.stringify(existing.tags) === JSON.stringify(input.tags)
    ) {
      continue;
    }
    created.push(saveKnowledgeCardV1(input, { skipQnapQueue: true }));
  }
  const index = loadKnowledgeSearchIndexV1();
  const indexed = new Set(index.entries.map((e) => e.id));
  const missing = WDT_HANG_GUARD_CARD_IDS.some((id) => !indexed.has(id));
  if (created.length > 0 || missing) {
    rebuildKnowledgeSearchIndexV1();
  }
  return created;
}
