import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { enqueueBackgroundTask } from '@/lib/background-tasks';
import { invalidateProductFilters } from '@/lib/product-filter-cache';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { isPriceAdjustmentApprovalHash, priceAdjustmentApprovalHash } from '@/lib/pricing-adjustment-approval';
import { brandDiscountImpactProducts, findPricingQuoteImpact, type PricingQuoteImpact } from '@/lib/pricing-adjustment-impact';
import { CONFIRMED_TIER_DISCOUNT_RATES } from '@/lib/discount';
import { repriceQuotesAfterCatalogChange } from '@/lib/quote-catalog-repricing';
import {
  parseBrandDefaultDiscountRequest,
  type BrandDefaultDiscountRequest,
  type CatalogNameReviewItem,
} from '@/lib/pricing-adjustment-rules';
export { parseBrandDefaultDiscountRequest, type BrandDefaultDiscountRequest };

export type PriceAdjustmentSample = {
  productId: string;
  variantId: string | null;
  brand: string;
  catalogNumber: string;
  name: string;
  currentPrice: number | null;
  nextPrice: number;
  floored: boolean;
  fieldLabel?: string;
};

const CATALOG_CHUNK = 400;
const PLAN_TTL_MS = 60 * 60 * 1000;
const PLAN_STORE_LIMIT = 8 * 1024 * 1024;

export class PriceAdjustmentPlanMissingError extends Error {
  constructor() {
    super('请先生成调价预览，再确认执行');
    this.name = 'PriceAdjustmentPlanMissingError';
  }
}

export class PriceAdjustmentApprovalChangedError extends Error {
  constructor() {
    super('确认内容与当前预览不一致，请重新查看预览后确认');
    this.name = 'PriceAdjustmentApprovalChangedError';
  }
}

export type PriceAdjustmentPreview = {
  brandDefaultChange?: {
    brandId: string;
    brandName: string;
    beforeRate: number | null;
    afterRate: number;
    beforeQuoteLimit?: number | null;
    afterQuoteLimit?: number | null;
  };
  approvalHash?: string;
  quoteImpact?: { quoteCount: number; pendingOrderCount: number };
  matchedCount: number;
  changeCount: number;
  skippedInquiryCount: number;
  skippedUnchangedCount: number;
  skippedMissingCount: number;
  flooredCount: number;
  unmatchedCatalogs: string[];
  reviewCount: number;
  reviewItems: CatalogNameReviewItem[];
  samples: PriceAdjustmentSample[];
};

type PricedRecord = {
  id: string;
  catalogNumber: string;
  spec?: string | null;
  price: number;
  originalPrice: number | null;
  promotionalPrice: number | null;
  costPrice: number | null;
  minimumSalePrice: number | null;
};

type LoadedProduct = PricedRecord & {
  name: string;
  brand: string;
  pricingMode: string;
  variants: Array<PricedRecord & { spec: string }>;
};

export const catalogRecordPriceSelect = {
  id: true,
  name: true,
  brand: true,
  brandRecordId: true,
  catalogNumber: true,
  pricingMode: true,
  price: true,
  originalPrice: true,
  promotionalPrice: true,
  costPrice: true,
  minimumSalePrice: true,
  variants: {
    select: {
      id: true,
      catalogNumber: true,
      spec: true,
      price: true,
      originalPrice: true,
      promotionalPrice: true,
      costPrice: true,
      minimumSalePrice: true,
    },
  },
} satisfies Prisma.ProductSelect;

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function previewCatalogRecordPrice(
  product: LoadedProduct,
  variantId: string | null,
  price: number,
) {
  const record = variantId ? product.variants.find((variant) => variant.id === variantId) : product;
  if (!record || !Number.isFinite(price) || price < 0 || price > 1_000_000_000) return null;
  const current = record.price;
  const rounded = roundMoney(price);
  const minimumSalePrice = record.minimumSalePrice;
  const floored = minimumSalePrice != null && Number.isFinite(minimumSalePrice) && rounded + 1e-9 < minimumSalePrice;
  const nextPrice = floored ? roundMoney(minimumSalePrice) : rounded;
  if (current !== null && Math.abs(current - nextPrice) < 0.001) {
    return { currentPrice: current, nextPrice: current, floored: false, changed: false };
  }
  return { currentPrice: current, nextPrice, floored, changed: true };
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
}

function planCacheKey(approvalHash: string): string {
  return `price-adjustment-plan:${approvalHash}`;
}

type FrozenBrandPlan = {
  preview: PriceAdjustmentPreview;
  changes: Array<{ productId: string; catalogNumber: string; brand?: string }>;
  impact?: PricingQuoteImpact;
  source?: unknown;
};

async function sourceSnapshot(
  changes: Array<{ productId: string }>,
  db: Prisma.TransactionClient = prisma,
  targetBrandId?: string,
) {
  const rows = [];
  for (const ids of chunk([...new Set(changes.map((change) => change.productId))].sort(), CATALOG_CHUNK)) {
    rows.push(...await db.product.findMany({
      where: { id: { in: ids } },
      orderBy: { id: 'asc' },
      select: {
        ...catalogRecordPriceSelect,
        deletedAt: true,
        updatedAt: true,
        variants: { ...catalogRecordPriceSelect.variants, orderBy: { id: 'asc' } },
      },
    }));
  }
  const brandIds = [...new Set([...(targetBrandId ? [targetBrandId] : []), ...rows.flatMap((row) => (row.brandRecordId ? [row.brandRecordId] : []))])];
  const brandNames = [...new Set(rows.filter((row) => !row.brandRecordId).map((row) => row.brand))];
  const brands = await db.brand.findMany({
    where: { OR: [{ id: { in: brandIds } }, { name: { in: brandNames } }] },
    orderBy: { id: 'asc' },
    select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true, updatedAt: true },
  });
  return { products: rows, brands, tiers: CONFIRMED_TIER_DISCOUNT_RATES, discountPolicyVersion: 1 };
}

function assertDisplayedBrandSource(
  preview: PriceAdjustmentPreview,
  source: Awaited<ReturnType<typeof sourceSnapshot>>,
) {
  const displayed = preview.brandDefaultChange;
  if (!displayed) return;
  const actual = source.brands.find((brand) => brand.id === displayed.brandId);
  if (
    !actual?.isActive
    || actual.name !== displayed.brandName
    || actual.defaultDiscountRate !== displayed.beforeRate
    || (actual.supplierQuoteRequiredAbove ?? null) !== (displayed.beforeQuoteLimit ?? null)
  ) {
    throw new PriceAdjustmentApprovalChangedError();
  }
}

async function affectedBrandProducts(preview: PriceAdjustmentPreview, db: Prisma.TransactionClient = prisma) {
  const change = preview.brandDefaultChange;
  if (!change || (change.beforeRate === change.afterRate && (change.beforeQuoteLimit ?? null) === (change.afterQuoteLimit ?? null))) {
    return [];
  }
  return brandDiscountImpactProducts(change.brandId, change.brandName, db);
}

async function readFrozenBrandPlan(approvalHash: string): Promise<FrozenBrandPlan | null> {
  if (!isPriceAdjustmentApprovalHash(approvalHash)) return null;
  const raw = await getEphemeralStore().get(planCacheKey(approvalHash));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FrozenBrandPlan>;
    if (!parsed.preview || !Array.isArray(parsed.changes)) return null;
    return { preview: parsed.preview, changes: parsed.changes, impact: parsed.impact, source: parsed.source };
  } catch {
    return null;
  }
}

async function writeFrozenBrandPlan(
  request: BrandDefaultDiscountRequest,
  basePreview: PriceAdjustmentPreview,
): Promise<PriceAdjustmentPreview> {
  const products = await affectedBrandProducts(basePreview);
  const impact = await findPricingQuoteImpact(products);
  const source = await sourceSnapshot(products, prisma, basePreview.brandDefaultChange?.brandId);
  assertDisplayedBrandSource(basePreview, source);
  const unboundPreview = { ...basePreview };
  delete unboundPreview.approvalHash;
  const preview = { ...unboundPreview, quoteImpact: { quoteCount: impact.quoteIds.length, pendingOrderCount: impact.pendingOrderIds.length } };
  const approvalHash = priceAdjustmentApprovalHash(request, { preview, changes: [], impact, source });
  const boundPreview = { ...preview, approvalHash };
  const raw = JSON.stringify({ preview: boundPreview, changes: [], impact, source });
  if (raw.length > PLAN_STORE_LIMIT) {
    throw new Error('PREVIEW_PLAN_TOO_LARGE');
  }
  await getEphemeralStore().set(planCacheKey(approvalHash), raw, PLAN_TTL_MS);
  return boundPreview;
}

export async function previewBrandDefaultDiscount(request: BrandDefaultDiscountRequest): Promise<PriceAdjustmentPreview> {
  const brand = await prisma.brand.findUnique({ where: { name: request.brand } });
  if (!brand?.isActive) throw new Error('BRAND_NOT_ACTIVE');
  const rate = request.brandDefaultDiscountRate;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0 || rate > 1) throw new Error('INVALID_DISCOUNT_RATE');
  const beforeQuoteLimit = brand.supplierQuoteRequiredAbove ?? null;
  const afterQuoteLimit = request.supplierQuoteRequiredAbove === undefined ? beforeQuoteLimit : request.supplierQuoteRequiredAbove;
  if (afterQuoteLimit !== null && (!Number.isFinite(afterQuoteLimit) || afterQuoteLimit <= 0 || afterQuoteLimit > 1_000_000_000)) {
    throw new Error('INVALID_SUPPLIER_QUOTE_POLICY');
  }
  const changeCount = Number(brand.defaultDiscountRate !== rate) + Number(beforeQuoteLimit !== afterQuoteLimit);
  return writeFrozenBrandPlan(request, {
    brandDefaultChange: {
      brandId: brand.id,
      brandName: brand.name,
      beforeRate: brand.defaultDiscountRate,
      afterRate: rate,
      beforeQuoteLimit,
      afterQuoteLimit,
    },
    matchedCount: 1,
    changeCount,
    skippedUnchangedCount: changeCount ? 0 : 1,
    skippedInquiryCount: 0,
    skippedMissingCount: 0,
    flooredCount: 0,
    unmatchedCatalogs: [],
    reviewCount: 0,
    reviewItems: [],
    samples: [],
  });
}

export async function readPriceAdjustmentDetails(approvalHash: string, offset: number) {
  const plan = await readFrozenBrandPlan(approvalHash);
  if (!plan) return null;
  const brandChange = plan.preview.brandDefaultChange;
  if (!brandChange) return { approvalHash, offset, total: 0, rows: [] };
  const rows: Array<{
    productId: string;
    variantId: null;
    brand: string;
    catalogNumber: string;
    name: string;
    field: string;
    unit: 'rate' | 'money';
    before: number | null;
    after: number | null;
  }> = brandChange.beforeRate === brandChange.afterRate
    ? []
    : [{
      productId: brandChange.brandId,
      variantId: null,
      brand: brandChange.brandName,
      catalogNumber: '全品牌',
      name: brandChange.brandName,
      field: '全店默认折扣',
      unit: 'rate',
      before: brandChange.beforeRate,
      after: brandChange.afterRate,
    }];
  if ((brandChange.beforeQuoteLimit ?? null) !== (brandChange.afterQuoteLimit ?? null)) {
    rows.push({
      productId: brandChange.brandId,
      variantId: null,
      brand: brandChange.brandName,
      catalogNumber: '单个销售包装',
      name: brandChange.brandName,
      field: '目录价超过此金额先核验供应商书面回复',
      unit: 'money',
      before: brandChange.beforeQuoteLimit ?? null,
      after: brandChange.afterQuoteLimit ?? null,
    });
  }
  return { approvalHash, offset, total: rows.length, rows: rows.slice(offset, offset + 100) };
}

export async function applyBrandDefaultDiscount(
  request: BrandDefaultDiscountRequest,
  actor: { id: string; email: string },
): Promise<PriceAdjustmentPreview & { updatedCount: number; repricedQuotes: Awaited<ReturnType<typeof repriceQuotesAfterCatalogChange>> }> {
  const planned = await readFrozenBrandPlan(request.approvalHash ?? '');
  if (!planned) throw new PriceAdjustmentPlanMissingError();
  const { approvalHash, ...preview } = planned.preview;
  if (
    !isPriceAdjustmentApprovalHash(request.approvalHash)
    || request.approvalHash !== approvalHash
    || approvalHash !== priceAdjustmentApprovalHash(request, { preview, changes: planned.changes, impact: planned.impact, source: planned.source })
  ) {
    throw new PriceAdjustmentApprovalChangedError();
  }
  const result = await prisma.$transaction(async (tx) => {
    const dedupeKey = `pricing-apply:${approvalHash}`;
    const prior = await tx.backgroundTask.findUnique({ where: { dedupeKey } });
    if (prior?.status === 'succeeded' && prior.result) {
      return { ...JSON.parse(prior.result), updatedCount: 0 };
    }
    const products = await affectedBrandProducts(planned.preview, tx);
    const currentSource = await sourceSnapshot(products, tx, planned.preview.brandDefaultChange?.brandId);
    assertDisplayedBrandSource(planned.preview, currentSource);
    const currentImpact = await findPricingQuoteImpact(products, tx);
    if (
      priceAdjustmentApprovalHash(request, planned.source) !== priceAdjustmentApprovalHash(request, currentSource)
      || priceAdjustmentApprovalHash(request, planned.impact) !== priceAdjustmentApprovalHash(request, currentImpact)
    ) {
      throw new PriceAdjustmentApprovalChangedError();
    }
    let updatedCount = 0;
    const brandChange = planned.preview.brandDefaultChange;
    if (
      brandChange
      && (brandChange.beforeRate !== brandChange.afterRate || (brandChange.beforeQuoteLimit ?? null) !== (brandChange.afterQuoteLimit ?? null))
    ) {
      await tx.brand.update({
        where: { id: brandChange.brandId },
        data: {
          defaultDiscountRate: brandChange.afterRate,
          ...(brandChange.afterQuoteLimit !== undefined ? { supplierQuoteRequiredAbove: brandChange.afterQuoteLimit } : {}),
        },
      });
      updatedCount = 1;
    }
    const repricedQuotes = await repriceQuotesAfterCatalogChange(tx, {
      impact: currentImpact,
      changes: products,
      approvalHash,
      actor,
    });
    await writeAuditLog({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'pricing.bulk_adjusted',
      resource: 'pricing',
      targetType: 'Brand',
      targetId: brandChange?.brandId ?? request.brand,
      before: {
        matchedCount: planned.preview.matchedCount,
        ...(brandChange ? { defaultDiscountRate: brandChange.beforeRate, supplierQuoteRequiredAbove: brandChange.beforeQuoteLimit } : {}),
      },
      after: {
        updatedCount,
        changeCount: planned.preview.changeCount,
        priceField: request.priceField,
        mode: request.mode,
        approvalHash,
        repricedQuotes,
        ...(brandChange ? { defaultDiscountRate: brandChange.afterRate, supplierQuoteRequiredAbove: brandChange.afterQuoteLimit } : {}),
      },
      reason: request.reason,
    }, tx);
    const completed = { ...planned.preview, updatedCount, repricedQuotes };
    await tx.backgroundTask.create({
      data: {
        type: 'pricing.apply',
        status: 'succeeded',
        dedupeKey,
        completedAt: new Date(),
        payload: JSON.stringify({ approvalHash, actorId: actor.id }),
        result: JSON.stringify(completed),
      },
    });
    return completed;
  }, { timeout: 60_000 });

  invalidateProductFilters();
  try {
    await enqueueBackgroundTask('search.index_update', { source: 'admin-pricing-adjust' }, {
      priority: -5,
      dedupeKey: `search-index-update:${Math.floor(Date.now() / 60000)}`,
    });
  } catch (error) {
    console.error('[pricing-adjustment] search index enqueue failed', error);
  }

  return result;
}
