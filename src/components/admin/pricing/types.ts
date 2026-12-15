import type { PricingAdjustmentRowError, PricingAdjustmentSheetMetadata } from '@/lib/pricing-adjustment-import';
import type { CatalogPriceItem, FilePriceField, PriceAdjustmentRequest } from '@/lib/pricing-adjustment-rules';

export const PRICING_API = '/api/admin/pricing-adjustments';
export const PRICE_LABELS = {
  originalPrice: '目录价',
  price: '市场价',
  costPrice: '进货价',
  minimumSalePrice: '最低成交价',
} satisfies Record<FilePriceField, string>;
export const RISK_LABELS: Readonly<Record<string, string>> = {
  PRICE_EXCEEDS_ORIGINAL: '市场价高于目录价',
  BELOW_MINIMUM_SALE_PRICE: '市场价低于最低成交价',
  LARGE_PRICE_SWING: '价格变动超过 30%',
  ZERO_OR_NEGATIVE_PRICE: '价格为零或负数',
  ACTIVE_PROMOTION_CONFLICT: '与进行中的促销冲突',
};

export type PriceField = FilePriceField;
export type PriceSnapshot = Partial<Record<PriceField, number | null>>;
export type PricingMode = 'import' | 'rule';
export type MetaStatus = 'loading' | 'ready' | 'error';
export type PlanFilter = 'all' | 'changed' | 'warnings' | 'unmatched' | 'review';
export type SheetDetails = Partial<PricingAdjustmentSheetMetadata> & {
  wide?: boolean;
  rowErrors?: PricingAdjustmentRowError[];
};

export type PricingMeta = {
  brands: string[];
  categories: string[];
  specs: string[];
  activePromotionCount: number;
  canReadCostPrice: boolean;
  canEditCostPrice: boolean;
};

type CatalogIdentity = {
  id: string;
  catalogNumber: string;
  brand?: string;
  spec?: string | null;
  productName?: string;
};

type PriceChange = {
  changedFields: PriceField[];
  beforePrices: PriceSnapshot;
  afterPrices: PriceSnapshot;
  warnings: string[];
};

export type ReviewItem = CatalogIdentity & {
  status: 'review';
  fields: CatalogPriceItem;
  importedName?: string;
};

export type PlanItem = (CatalogIdentity & { status: 'changed'; manuallyResolved: boolean } & PriceChange)
  | ReviewItem
  | (CatalogIdentity & { status: 'unmatched' | 'unchanged' | 'inquiry' | 'missing'; importedName?: string });

type Page = { page: number; pageSize: number; total: number };

export type PlanPreview = Page & SheetDetails & {
  planId: string;
  mode: PricingMode;
  expiresAt: string;
  items: PlanItem[];
  matchedCount: number;
  changedCount: number;
  unmatchedCount: number;
  reviewCount: number;
  riskSummary: Record<string, number>;
  hasCostPriceChanges: boolean;
  pageHasCostPriceChanges: boolean;
};

export type BatchStatus = 'applying' | 'applied' | 'partially_rolled_back' | 'rolled_back' | 'failed';
export type BatchSummary = {
  id: string;
  mode: PricingMode;
  status: BatchStatus;
  reason: string;
  scopeSummary: Partial<Omit<PriceAdjustmentRequest, 'catalogItems' | 'catalogNumbers'>> & {
    catalogCount?: number;
    selectedSheet?: string;
  };
  totalItems: number;
  appliedItems: number;
  rolledBackItems: number;
  createdById: string;
  createdByEmail: string | null;
  createdAt: string;
  rolledBackReason?: string | null;
  riskSummary: Record<string, number>;
};

export type BatchList = Page & { batches: BatchSummary[] };
export type BatchDetail = Page & {
  batch: BatchSummary;
  items: (CatalogIdentity & PriceChange & { status: 'applied' | 'rolled_back'; manuallyResolved: boolean })[];
};

export type ApplyReceipt = {
  batchId: string;
  status: 'applying' | 'applied';
  appliedItems: number;
  totalItems: number;
  nextChunkIndex: number | null;
};

export type DriftedPrice = {
  sku: string;
  field: PriceField;
  expectedAfter: number | null;
  currentLive: number | null;
};

export type RollbackReceipt = {
  batchId: string;
  status: 'partially_rolled_back' | 'rolled_back';
  rolledBackItems: number;
  updatedCount: number;
  drifted: DriftedPrice[];
};

export type PricingApiError = SheetDetails & { error?: string; code?: string; sku?: string; field?: PriceField; drifted?: DriftedPrice[] };
