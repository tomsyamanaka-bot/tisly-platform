/**
 * 連続チャタリングの自動保護を末尾へ足す。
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

export const CHATTER_PROTECT_MODULE_SEED_IDS = [
  "kn-seed-chatter-protect-001",
] as const;

export const CHATTER_PROTECT_CARD_IDS = ["OPS-CHATTER-PROTECT-001"] as const;

const TITLE =
  "【自動保護】連続チャタリングのサイレント退避と社内メンテナンス通知";

const SUMMARY =
  "RP2350が10分に5回の捨て揺れ、または15秒の張り付きを見ると、センサー連動のリレーを止める。社内の /app だけへ1回知らせ、お客様の Push は出さない。15分正常で戻る。2026-12-05追記。起動15秒は数えない。1回目5分、再発15分、連続60分。30分静かなら段階は0。";

const TAGS = [
  "#チャタリング",
  "#自動保護",
  "#サイレント退避",
  "#社内通知",
  "#RP2350",
  "#TiSLY_Core",
];

const BODY = [
  "デバウンス時間は変えない。豊島邸は100ms、他現場の標準は50ms。",
  "数えるのは、デバウンスで確定する前に消えた揺れだけ。",
  "15秒ONのままなら張り付きとして退避する。",
  "退避中はセンサー連動のリレーとお客様へのセンサーPushを止める。",
  "手動操作と板橋自宅の電気錠は残す。",
  "社内Pushは「【TiSLY保守】メンテナンス推奨（自動保護発動）」。同じ退避は1回。",
  "社内履歴は「🔧 要メンテナンス（自動保護発動中）」。",
  "社内画面は「🔧 要メンテナンス（連続チャタリング保護中・15分正常で自動復帰）」。",
  "お客様画面は「🛡️ 自動保護モード中（TOMS保守センターへ点検連携済み）」。通知音は鳴らさない。",
  "15分、揺れも張り付きも無いと復帰し、次の退避からまた1回送れる。",
  "外部の天気APIは使わない。",
  "2026-12-05追記。起動から15秒は電源ノイズを数えない。",
  "停止は1回目5分、復帰後30分以内の再発は15分、その次は60分。",
  "60分の段では社内へ「連続チャタリング（要点検）」を1回送る。",
  "再検知では復帰時刻を延ばさない。30分静かなら段階を0に戻す。",
  "社内カードは「段階1/3・5分で自動復帰」のように出す。",
].join("\n");

export function getChatterProtectModuleSeedItemsV1() {
  return [
    {
      id: CHATTER_PROTECT_MODULE_SEED_IDS[0],
      title: TITLE,
      summary: SUMMARY,
      body: BODY,
      genre: "IOT関連",
      tags: [...TAGS],
      pdf_url: null,
      createdAt: "2026-11-30T03:00:00.000Z",
    },
  ];
}

export function getChatterProtectCardSeedInputsV1(): KnowledgeCardInputV1[] {
  return [
    {
      id: CHATTER_PROTECT_CARD_IDS[0],
      title: TITLE,
      category: "IOT関連",
      tags: [...TAGS],
      summary: `${SUMMARY}\n\n${BODY}`,
      body: BODY,
      files: [],
      updatedAt: "2026-11-30",
      sourceType: "manual",
      qnapSyncStatus: "pending",
    },
  ];
}

export function seedChatterProtectKnowledgeCardsV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  for (const input of getChatterProtectCardSeedInputsV1()) {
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
  const missing = CHATTER_PROTECT_CARD_IDS.some((id) => !indexed.has(id));
  if (created.length > 0 || missing) {
    rebuildKnowledgeSearchIndexV1();
  }
  return created;
}
