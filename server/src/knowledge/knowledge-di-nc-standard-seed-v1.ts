/**
 * DI基本B接点（NC）の施工メモを末尾へ足す。
 * 既存カードは消さない。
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

export const DI_NC_STANDARD_MODULE_SEED_IDS = [
  "kn-seed-di-nc-standard-001",
] as const;

export const DI_NC_STANDARD_CARD_IDS = [
  "OPS-DI-NC-STANDARD-001",
] as const;

const TITLE =
  "RP2350 DIセンサー基本仕様（B接点NC標準・断線検知とLEDの見方）";

const SUMMARY = [
  "防犯センサーは断線検知のため、基本は B接点（NC）で配線する。",
  "正常待機では基板DIのLEDが点灯し、反応や断線で消灯する。",
  "A接点（NO）の機器を繋ぐ端子だけ、台帳と設定へ NO を明示する。",
].join("");

const TAGS = [
  "#DI",
  "#B接点",
  "#NC",
  "#断線検知",
  "#RP2350",
  "#施工",
  "#TiSLY_Core",
];

const BODY = [
  "【配線】",
  "赤外線ビームや防犯センサーは、",
  "線が切れたときに分かる B接点（NC）を基本にする。",
  "押しボタン、インターホン連動、",
  "一部のフロートスイッチなど、",
  "A接点しか出ない機器だけ NO にする。",
  "",
  "【基板LEDの見方】",
  "正常待機（誰もいない、線も生きている）は LED 点灯。",
  "人が横切ったとき、または線が切れたときは LED 消灯。",
  "点灯したままを検知と読まない。",
  "",
  "【設定】",
  "端子ごとに contact_type を NC か NO で書く。",
  "書いていないときの初期値は NC。",
  "台帳と設定の両方に、NO の端子だけ理由が分かるように残す。",
  "すでに NO と書いてある端子は、この標準では消さない。",
  "",
  "【保護】",
  "チャタリング保護へ渡すのは、生のLEDではなく、",
  "接点を揃えたあとの検知状態だけ。",
  "NC で点灯のまま15秒を超えても、張り付きには入らない。",
].join("\n");

export function getDiNcStandardModuleSeedItemsV1() {
  return [
    {
      id: DI_NC_STANDARD_MODULE_SEED_IDS[0],
      title: TITLE,
      summary: SUMMARY,
      body: BODY,
      genre: "IOT関連",
      tags: [...TAGS],
      pdf_url: null,
      createdAt: "2026-12-05T06:00:00.000Z",
    },
  ];
}

export function getDiNcStandardCardSeedInputsV1(): KnowledgeCardInputV1[] {
  return [
    {
      id: DI_NC_STANDARD_CARD_IDS[0],
      title: TITLE,
      category: "IOT関連",
      tags: [...TAGS],
      summary: `${SUMMARY}\n\n${BODY}`,
      body: BODY,
      files: [],
      updatedAt: "2026-12-05",
      sourceType: "manual",
      qnapSyncStatus: "pending",
    },
  ];
}

export function seedDiNcStandardKnowledgeCardsV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  for (const input of getDiNcStandardCardSeedInputsV1()) {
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
  const indexed = new Set(index.entries.map((entry) => entry.id));
  const missing = DI_NC_STANDARD_CARD_IDS.some((id) => !indexed.has(id));
  if (created.length > 0 || missing) {
    rebuildKnowledgeSearchIndexV1();
  }
  return created;
}
