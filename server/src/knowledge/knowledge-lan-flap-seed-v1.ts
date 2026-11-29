/**
 * 5分周期のあいだのLAN瞬断と、
 * 短時間再起動の社内仕様を末尾へ足す。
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

export const LAN_FLAP_MODULE_SEED_IDS = [
  "kn-seed-lan-flap-reboot-001",
] as const;

export const LAN_FLAP_CARD_IDS = ["OPS-LAN-FLAP-REBOOT-001"] as const;

const TITLE =
  "【死活監視強化】5分周期内のLAN瞬断即時報告・短時間再起動自動検知仕様（社内/app専用）";

const SUMMARY =
  "W5500のリンクが10秒以上切れて戻ったら、次の5分心拍を待たず社内履歴へ残す。30秒以上だけ社内Push。稼働秒が戻った再起動も社内だけに残し、OTA更新は通知しない。";

const TAGS = [
  "#死活監視",
  "#LAN瞬断",
  "#再起動検知",
  "#W5500",
  "#社内専用",
  "#TiSLY_Core",
];

const BODY = [
  "リンク断の開始時刻はメモリだけ。Flashへは書かない。",
  "10秒以上の復帰は lan_flap と切断秒を即時に送る。",
  "社内履歴は「LAN瞬断・復帰（切断：〇〇秒）」。",
  "30秒以上だけ社内Push。15分は同じ物件へ出さない。",
  "点検中は履歴だけ残し、Pushは出さない。",
  "稼働秒が前回より減ったら短時間再起動。",
  "理由がOTA更新の再起動は履歴だけ。",
  "お客様の /customer には出さない。",
].join("\n");

export function getLanFlapModuleSeedItemsV1() {
  return [
    {
      id: LAN_FLAP_MODULE_SEED_IDS[0],
      title: TITLE,
      summary: SUMMARY,
      body: BODY,
      genre: "IOT関連",
      tags: [...TAGS],
      pdf_url: null,
      createdAt: "2026-11-29T01:00:00.000Z",
    },
  ];
}

export function getLanFlapCardSeedInputsV1(): KnowledgeCardInputV1[] {
  return [
    {
      id: LAN_FLAP_CARD_IDS[0],
      title: TITLE,
      category: "IOT関連",
      tags: [...TAGS],
      summary: `${SUMMARY}\n\n${BODY}`,
      body: BODY,
      files: [],
      updatedAt: "2026-11-29",
      sourceType: "manual",
      qnapSyncStatus: "pending",
    },
  ];
}

export function seedLanFlapKnowledgeCardsV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  for (const input of getLanFlapCardSeedInputsV1()) {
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
  const missing = LAN_FLAP_CARD_IDS.some((id) => !indexed.has(id));
  if (created.length > 0 || missing) {
    rebuildKnowledgeSearchIndexV1();
  }
  return created;
}
