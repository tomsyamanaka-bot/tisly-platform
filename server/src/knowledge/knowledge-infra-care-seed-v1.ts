/**
 * VPS 世代バックアップ・SSL 期限・
 * Shelly コールドリブートの仕様。
 * 既存ナレッジは消さず末尾へ足す。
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

export interface InfraCareModuleSeedItemV1 {
  id: string;
  title: string;
  summary: string;
  body: string;
  genre: string;
  tags: string[];
  pdf_url: string | null;
  createdAt: string;
}

export const INFRA_CARE_MODULE_SEED_IDS = [
  "kn-seed-infra-care-backup-ssl-shelly-001",
] as const;

export const INFRA_CARE_CARD_IDS = [
  "OPS-INFRA-CARE-BACKUP-SSL-SHELLY-001",
] as const;

const SEED_CREATED_AT = "2026-11-28T04:00:00.000Z";
const SEED_UPDATED_AT = "2026-11-28";

const TITLE =
  "【保守インフラ標準】VPS自動世代バックアップ・SSL期限監視・Shellyコールドリブート連携仕様";

const TAGS = [
  "#バックアップ",
  "#SSL監視",
  "#Shelly",
  "#コールドリブート",
  "#インフラ保守",
  "#TiSLY_Core",
];

const SUMMARY = [
  "顧客設定と SQLite を JST 3時以降に",
  "14世代まで自動で残す。",
  "tisly.jp の証明書が14日以下なら",
  "社内だけへ保守異常を出す。",
  "物件ごとの Shelly は OFF を5秒タイマーで送り、",
  "30分ロックと最大2回で再投入を止める。",
].join("");

const BODY = [
  "【バックアップ】",
  "対象は data 直下の JSON、",
  "ナレッジカード、SQLite。",
  ".env と認証キーはコピーしない。",
  "保存は一時ファイルから rename。",
  "古い世代は 14 を超えた分だけ消す。",
  "",
  "【SSL】",
  "1日1回 tisly.jp の期限を見る。",
  "残り14日以下は critical_maintenance。",
  "Push は社内（audience=toms）だけ。",
  "日時と残日数は /app と /api/health。",
  "",
  "【Shelly】",
  "物件ごとに連携 ON、デバイスID、",
  "サーバ URI、チャネルを保存する。",
  "認証キーは環境変数かマスク保存。",
  "画面では **** だけ出す。",
  "途絶が10分30秒を超えたら",
  "Cloud v2 の switch へ JSON で",
  "on=false と toggle_after=5 を送る。",
  "失敗した理由はトーストとログへ出す。",
  "その後30分は再キックしない。",
  "同一途絶の自動は最大2回。",
  "手動ボタンは /app の選択中物件だけ。",
  "未設定は「Shelly未連携」。",
  "お客様の /customer には出さない。",
].join("\n");

type Def = {
  moduleId: (typeof INFRA_CARE_MODULE_SEED_IDS)[number];
  cardId: (typeof INFRA_CARE_CARD_IDS)[number];
  title: string;
  tags: string[];
  summary: string;
  body: string;
  genre: string;
  category: string;
};

const DEFS: Def[] = [
  {
    moduleId: "kn-seed-infra-care-backup-ssl-shelly-001",
    cardId: "OPS-INFRA-CARE-BACKUP-SSL-SHELLY-001",
    title: TITLE,
    tags: TAGS,
    genre: "IOT関連",
    category: "IOT関連",
    summary: SUMMARY,
    body: BODY,
  },
];

export function getInfraCareModuleSeedItemsV1(): InfraCareModuleSeedItemV1[] {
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

export function getInfraCareCardSeedInputsV1(): KnowledgeCardInputV1[] {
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

export function seedInfraCareKnowledgeCardsV1(): KnowledgeCardV1[] {
  const created: KnowledgeCardV1[] = [];
  for (const input of getInfraCareCardSeedInputsV1()) {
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
  const missing = INFRA_CARE_CARD_IDS.some((id) => !indexed.has(id));
  if (created.length > 0 || missing) {
    rebuildKnowledgeSearchIndexV1();
  }
  return created;
}
