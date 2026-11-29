/**
 * 社内の顧客ログイン再発行と
 * 引き渡しシートの仕様を末尾へ足す。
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

export const CUSTOMER_HANDOVER_MODULE_SEED_IDS = [
  "kn-seed-customer-handover-login-001",
] as const;

export const CUSTOMER_HANDOVER_CARD_IDS = [
  "OPS-CUSTOMER-HANDOVER-LOGIN-001",
] as const;

const TITLE =
  "【顧客運用DX】社内/app 顧客パスワード再発行・家族アカウント追加・引き渡しシート仕様";

const TAGS = [
  "#顧客管理",
  "#パスワード再発行",
  "#家族アカウント",
  "#引き渡しシート",
  "#3点認証",
  "#TiSLY_Core",
];

const SUMMARY = [
  "社内の /app だけで、選択中物件の顧客パスワード再発行と家族アカウント追加ができる。",
  "平文は発行した応答の一度だけ。入口URLは https://tisly.jp/customer 固定。",
  "お客様画面には管理機能を出さない。既存のログインはそのまま残す。",
].join("");

const BODY = [
  "【場所】",
  "社内 Security（/app/security）の",
  "物件ドロップダウンに連動する。",
  "お客様の /customer には出さない。",
  "",
  "【再発行】",
  "0/O と 1/l/I を除いた10〜12桁。",
  "指定があればそのパスワード。",
  "保存は既存の scrypt ハッシュ。",
  "平文は応答の一度だけ。",
  "",
  "【家族】",
  "同じ顧客コードへ別のログインID。",
  "3点認証で自邸だけ入れる。",
  "停止と削除は該当IDだけ。",
  "主契約者の最後の1件は削除しない。",
  "",
  "【引き渡しシート】",
  "A4一枚。印刷時はシートだけ。",
  "QRは https://tisly.jp/customer 。",
  "クエリは付けない。",
  "iPhone と Android の追加手順と",
  "LINEへ貼る文面を同じ画面に出す。",
  "",
  "【開き方】",
  "アカウント一覧は常時出さない。",
  "システム管理のボタン1つで",
  "モーダルを開く。右上で閉じる。",
  "お客様用を上に出し、",
  "社内ロールは折りたたむ。",
  "操作ボタンは2列に並べる。",
].join("\n");

export function getCustomerHandoverModuleSeedItemsV1() {
  return [
    {
      id: CUSTOMER_HANDOVER_MODULE_SEED_IDS[0],
      title: TITLE,
      summary: SUMMARY,
      body: BODY,
      genre: "IOT関連",
      tags: [...TAGS],
      pdf_url: null,
      createdAt: "2026-11-29T06:00:00.000Z",
    },
  ];
}

export function getCustomerHandoverCardSeedInputsV1(): KnowledgeCardInputV1[] {
  return [
    {
      id: CUSTOMER_HANDOVER_CARD_IDS[0],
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

export function seedCustomerHandoverKnowledgeCardsV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  for (const input of getCustomerHandoverCardSeedInputsV1()) {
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
  const missing = CUSTOMER_HANDOVER_CARD_IDS.some((id) => !indexed.has(id));
  if (created.length > 0 || missing) {
    rebuildKnowledgeSearchIndexV1();
  }
  return created;
}
