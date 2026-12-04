export const BUSINESS_PROJECT_STATUSES = [
  "new",
  "survey_scheduled",
  "survey_done",
  "estimate_created",
  "estimate_sent",
  "construction_scheduled",
  "construction_done",
  "completion_report_created",
  "invoice_created",
  "invoice_sent",
  "partial_paid",
  "paid",
  "closed",
  /** @deprecated Phase521 legacy — normalizeProjectStatus で正規化 */
  "estimate_sent_to_owner",
  "accepted",
  "invoice_sent_to_owner",
  "payment_scheduled",
  "archived",
] as const;

export type BusinessProjectStatus = (typeof BUSINESS_PROJECT_STATUSES)[number];

export const CUSTOMER_TYPES = ["individual", "company", "management_company"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const PRICING_CATEGORIES = [
  "lan",
  "camera",
  "ap",
  "outlet",
  "lighting",
  "aircon",
  "intercom",
  "other",
] as const;
export type PricingCategory = (typeof PRICING_CATEGORIES)[number];

export const CALENDAR_DRAFT_TYPES = ["survey", "construction", "payment"] as const;
export type CalendarDraftType = (typeof CALENDAR_DRAFT_TYPES)[number];

export const MAIL_DRAFT_TYPES = [
  "estimate_ready",
  "completion_ready",
  "invoice_ready",
  /** legacy */
  "estimate_to_owner",
  "invoice_and_report_to_owner",
] as const;
export type MailDraftType = (typeof MAIL_DRAFT_TYPES)[number];

export const PRICING_SCOPE_TYPES = ["customer", "contractor", "work_item", "standard"] as const;
export type PricingScopeType = (typeof PRICING_SCOPE_TYPES)[number];

export interface PricingRule {
  id: string;
  scopeType: PricingScopeType;
  scopeRef: string | null;
  workCategory: PricingCategory | string;
  name: string;
  unit: string;
  unitPrice: number;
  costPrice: number;
  taxType: string;
  memo: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_MAIL_TO = "toms.yamanaka@gmail.com";

export interface SurveySchedule {
  date?: string;
  startTime?: string;
  endTime?: string;
  memo?: string;
}

export interface ConstructionSchedule {
  date?: string;
  startTime?: string;
  endTime?: string;
}

export interface BusinessPhoto {
  id: string;
  fileName: string;
  urlPath: string;
  caption?: string;
  takenAt?: string;
}

export interface BusinessProject {
  id: string;
  projectNo: string;
  customerId: string;
  customerName: string;
  title: string;
  address: string;
  phone: string;
  status: BusinessProjectStatus;
  surveySchedule: SurveySchedule | null;
  surveyMemo: string;
  surveyPhotos: BusinessPhoto[];
  estimateId: string | null;
  constructionSchedule: ConstructionSchedule | null;
  requiredMaterials: string;
  constructionMemo: string;
  constructionPhotos: BusinessPhoto[];
  completionReportId: string | null;
  invoiceId: string | null;
  paymentDueDate: string | null;
  paidDate: string | null;
  qnapBasePath: string;
  surveyProjectId: string | null;
  municipality: string;
  assignee: string;
  /** 将来 QNAP 連携用 — 例: /案件/MO-26-0616-001/ */
  qnapFolderPath: string;
  /** 将来 QNAP 連携用 — pending | synced | error */
  qnapSyncStatus: string;
  standaloneDocKind: "estimate" | "invoice" | null;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  type: CustomerType;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  pricingTierId: string | null;
  paymentTerms: string;
  invoiceClosingDay: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerPriceRuleSummary {
  ruleName: string;
  costMultiplier: number;
  laborMultiplier: number;
  discountPolicyMemo: string;
}

export interface PricingItem {
  id: string;
  category: PricingCategory;
  name: string;
  unit: string;
  defaultUnitPrice: number;
  costPrice: number;
  taxType: string;
  memo: string;
}

export interface PricingTier {
  id: string;
  name: string;
  customerId: string | null;
  items: PricingItem[];
  createdAt: string;
  updatedAt: string;
}

/** 社内だけ。ケーブルの1m単価と使用m数 */
export interface EstimateCableUseV1 {
  itemNo?: string;
  name: string;
  unitPricePerM: number;
  meters: number;
  vendor?: string;
}

export interface EstimateLineItem {
  id: string;
  category: PricingCategory | string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  costPrice?: number;
  /** 社内だけ。選択ケーブルのm数原価。帳票には出さない */
  cableUses?: EstimateCableUseV1[];
  /** 社内のみ。外注費の単価。帳票には出さない */
  subcontractUnitPrice?: number;
  /** 社内のみ。行の人工原価。帳票には出さない */
  laborUnitPrice?: number;
  /** 社内のみ。推奨仕入先。帳票には出さない */
  recommendedVendor?: string;
  /** 品名とは別に控えるメーカー型番 */
  maker?: string;
  /** 原価マスターの行番号。帳票には出さない */
  costMasterNo?: string;
  memo?: string;
  fromAiCandidate?: boolean;
  /** マスター連携時の価格根拠 */
  priceSource?: string;
  /** 将来の発注連携対象フラグ */
  orderTarget?: boolean;
  /** 社内だけ。原価未入力の警告に使う */
  needsManualCost?: boolean;
  /** 社内だけ。売価に足さず原価だけ計上する */
  staffCostOnly?: boolean;
  /** LINE見積の読込で作った明細 */
  fromLineQuote?: boolean;
  /** 社内だけ。型番一致、類似品、作業のどれか */
  costMatchKind?: string;
  /** 社内だけ。照合したマスター品名。帳票には出さない */
  matchedMasterName?: string;
  /** 社内だけ。取付や撤去など部材原価を付けない行 */
  laborWork?: boolean;
  /** 社内だけ。LINEに円が無く売価を空のままにした行 */
  sellPriceUnstated?: boolean;
}

export interface Estimate {
  id: string;
  projectId: string;
  estimateNo: string;
  customerName: string;
  title: string;
  items: EstimateLineItem[];
  lineSubtotal?: number;
  priceRuleName?: string;
  priceRuleCostMultiplier?: number | null;
  priceRuleLaborMultiplier?: number | null;
  applyPriceRule?: boolean;
  shuseiDiscount: number;
  shuseiDiscountMemo: string;
  subtotal: number;
  tax: number;
  total: number;
  internalCost: number;
  grossProfit: number;
  grossProfitRate: number;
  /** 社内のみ。明細に載せない人工・施工費 */
  laborCost?: number;
  /** 社内のみ。明細に載せない諸経費 */
  expenseCost?: number;
  pdfPath: string | null;
  header?: import("./toms-document-format.js").TomsEstimateHeader | null;
  createdAt: string;
  updatedAt: string;
}

export interface Invoice {
  id: string;
  projectId: string;
  invoiceNo: string;
  customerName: string;
  title: string;
  items: EstimateLineItem[];
  subtotal: number;
  tax: number;
  total: number;
  paymentDueDate: string | null;
  bankInfo: string;
  estimateRefNo?: string | null;
  pdfPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompletionReport {
  id: string;
  projectId: string;
  title: string;
  beforePhotos: BusinessPhoto[];
  afterPhotos: BusinessPhoto[];
  workMemo: string;
  pdfPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarDraft {
  id: string;
  projectId: string;
  type: CalendarDraftType;
  title: string;
  start: string;
  end: string;
  location: string;
  description: string;
  status: "draft" | "synced";
  createdAt: string;
}

export interface MailDraft {
  id: string;
  projectId: string;
  type: MailDraftType;
  to: string;
  subject: string;
  body: string;
  attachmentPaths: string[];
  status: "draft" | "sent";
  createdAt: string;
}

export interface QnapSavePlan {
  id: string;
  projectId: string;
  basePath: string;
  folders: string[];
  files: Array<{ label: string; path: string }>;
  status: "planned" | "synced";
  createdAt: string;
}

export interface AiEstimateCandidate {
  id: string;
  projectId: string;
  source: "survey_ai" | "manual";
  recommended: Record<string, unknown>;
  applied: boolean;
  createdAt: string;
}
