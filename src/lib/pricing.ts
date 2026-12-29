import { decideFulfillment, effectivePool, productPool, variantPool } from './inventory/fulfillment-decision';
import { prisma } from '@/lib/prisma';
import { PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { promotionEngine } from '@/lib/cart-promotions/engine';
import { legacyRuleVersionHash } from '@/lib/legacy-rule-version';
import { calculatePrice, type PriceAdjustment, type PromotionCandidate } from '@/lib/price-engine';
import { explicitBrandDiscount } from '@/lib/discount-brand-catalog';
import type { Prisma } from '@prisma/client';
import { CONFIRMED_TIER_DISCOUNT_RATES } from '@/lib/discount';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import {
  requiresBrandQuoteForProduct,
  requiresWrittenSupplierQuote,
  SUPPLIER_WRITTEN_QUOTE_REQUIRED,
  type BrandPricingPolicy,
} from '@/lib/supplier-quote-policy';
import { readApprovedSupplierQuote } from '@/lib/supplier-quote-review';
import { CustomerUnavailableProductError, isStorefrontProductVisible } from '@/lib/product-visibility';
import { isFormalMemberUser } from '@/lib/product-pricing';
import { isMissingRegistrationStageColumnError, REGISTRATION_STAGES } from '@/lib/registration-stage';

export { CustomerUnavailableProductError } from '@/lib/product-visibility';

const pricingVariantSelect = {
  id: true,
  isActive: true,
  catalogNumber: true,
  spec: true,
  price: true,
  originalPrice: true,
  promotionalPrice: true,
  minimumSalePrice: true,
  productId: true,
  packageType: true,
  shippingWeightKg: true,
  inventoryAccounts: variantPool,
} satisfies Prisma.ProductVariantSelect;

export const AMBIGUOUS_PRODUCT_CATALOG_NUMBER = 'AMBIGUOUS_PRODUCT_CATALOG_NUMBER';

export interface PriceLookupItem {
  inquiryItemId?: string | null;
  productId?: string | null;
  catalogNumber?: string | null;
  brand?: string | null;
  name: string;
  price: number;
  quantity?: number;
  variantId?: string | null;
  spec?: string | null;
  unit?: string | null;
  /**
   * 购物车促销标记（换购/赠品行）：服务端按原价计价、不叠加会员/品牌折扣与促销价，
   * 活动优惠由下单 API 统一按订单级负调整扣减（对应 cart-promotions 引擎）。
   */
  promoMark?: { ruleId: string; price?: number; choice?: string } | null;
}

export interface VerifiedItem {
  productId: string | null;
  catalogNumber: string | null;
  /** 数据库匹配到的品牌，用于服务端校验促销标记行。 */
  brand?: string | null;
  name: string;
  unitPrice: number;
  baseUnitPrice?: number;
  quantity: number;
  lineTotal: number;
  priceMismatch: boolean;
  clientPrice?: number;
  source: 'db' | 'fallback';
  /** Quote-required lines have no authoritative unit price yet. */
  quoteRequired?: boolean;
  variantId?: string | null;
  spec?: string | null;
  unit?: string | null;
  /** Product.category，优惠券品类范围用。 */
  category?: string | null;
  /** Product.subcategory，优惠券品类范围用。 */
  subcategory?: string | null;
  storageTemp?: string | null;
  shippingWeightKg?: number | null;
  packageType?: string | null;
  /** Trusted Promotion table identity if established; null does not imply no active restriction. */
  selectedPromotionId?: string | null;
  /** Internal occupancy for a complete unified allocation, including ordinary-priced qualifier units. */
  unifiedOccupiedPromotionId?: string | null;
  /** True only when this line's unit price came from the configured reference price activity. */
  referencePriceApplied?: boolean;
  /** Eligible product-level checkout line; used to detect newly effective target activity. */
  referencePriceEligible?: boolean;
  promotionIdentity?: import('@/lib/coupon-scope').CouponPromotionIdentity;
  promotionPricingEvidence?: CouponPromotionPricingEvidence;
  pricingAt?: string;
  /** 已下架或软删除的商品不参与优惠券范围。 */
  delisted?: boolean;
  available?: boolean | null;
  leadTime?: string | null;
  stockQuantity?: number | null;
  pricingSnapshot: string;
}

export type CouponPromotionPricingEvidence = {
  productId: string;
  variantId: string | null;
  pricedAt: string;
  identity: import('@/lib/coupon-scope').CouponPromotionIdentity;
  product: { price: number; originalPrice?: number | null; promotionalPrice: number | null; minimumSalePrice: number | null };
  variant: { price: number | null; originalPrice?: number | null; promotionalPrice: number | null; minimumSalePrice: number | null } | null;
  candidates: Array<{
    bindingId: string;
    productId: string;
    variantId: string | null;
    groupKey: string;
    promotion: { id: string; type: string; value: number; ruleDefinition: string | null; ruleVersion: number;
      status: string; startsAt: string; endsAt: string; priority: number; exclusive: boolean };
  }>;
  referencePricePromotionId?: string | null;
  referencePriceApplied?: boolean;
  referencePriceEligible?: boolean;
};

/** Optional, server-only opt-in. A malformed configured value disables application and makes identity unknown. */
function referencePricePromotionConfig(): { promotionId: string } | null | 'unknown' {
  const raw = process.env.REFERENCE_PRICE_PROMOTION_CONFIG;
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'unknown';
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length !== 1 || typeof record.promotionId !== 'string' || !record.promotionId.trim()) return 'unknown';
    return { promotionId: record.promotionId.trim() };
  } catch {
    return 'unknown';
  }
}

function promotionPricingEvidence(
  product: PricingProduct,
  variant: { id: string; productId: string; price: number; originalPrice: number | null; promotionalPrice: number | null; minimumSalePrice: number | null } | null,
  now: Date,
): CouponPromotionPricingEvidence {
  const variantId = variant?.id ?? null;
  return {
    productId: product.id,
    variantId,
    pricedAt: now.toISOString(),
    identity: { state: 'unknown' },
    product: { price: product.price, originalPrice: product.originalPrice, promotionalPrice: product.promotionalPrice, minimumSalePrice: product.minimumSalePrice },
    variant: variant ? { price: variant.price, originalPrice: variant.originalPrice, promotionalPrice: variant.promotionalPrice, minimumSalePrice: variant.minimumSalePrice } : null,
    candidates: product.promotionLinks
      .filter((link) => !link.variantId || link.variantId === variantId)
      .map((link) => ({
        bindingId: link.id,
        productId: link.productId,
        variantId: link.variantId,
        groupKey: link.groupKey,
        promotion: {
          id: link.promotion.id,
          type: link.promotion.type,
          value: link.promotion.value,
          ruleDefinition: link.promotion.ruleDefinition,
          ruleVersion: link.promotion.ruleVersion,
          status: link.promotion.status,
          startsAt: link.promotion.startsAt.toISOString(),
          endsAt: link.promotion.endsAt.toISOString(),
          priority: link.promotion.priority,
          exclusive: link.promotion.exclusive,
        },
      }))
      .sort((a, b) => a.bindingId.localeCompare(b.bindingId)),
    referencePricePromotionId: (() => {
      const config = referencePricePromotionConfig();
      return config === 'unknown' ? 'unknown' : config?.promotionId ?? null;
    })(),
  };
}

export type InventoryValidationError = 'PRODUCT_OUT_OF_STOCK' | 'INSUFFICIENT_STOCK';

/** Customer checkout rejects stale or unavailable stock snapshots. */
export function getVerifiedInventoryError(item: VerifiedItem): InventoryValidationError | null {
  if (item.available === false) return 'PRODUCT_OUT_OF_STOCK';
  if (item.stockQuantity != null && item.stockQuantity >= 0 && item.stockQuantity < item.quantity) {
    return 'INSUFFICIENT_STOCK';
  }
  return null;
}

export interface PricingContext {
  /** Set from the server-loaded inquiry, never accepted as a customer pricing override. */
  inquiryId?: string;
  /** Catalogue updates must not silently reuse the legacy lowest-price policy. */
  requireDiscountPriority?: boolean;
  /** Optional caller-owned transaction for a consistent checkout price snapshot. */
  db?: Prisma.TransactionClient;
  userId?: string | null;
  customerEmail?: string | null;
  now?: Date;
  manualAdjustments?: Record<string, PriceAdjustment>;
  allowManualAdjustment?: boolean;
  /** Admin-created orders may include hazardous SKUs; customer flows must not. */
  allowHazardousProducts?: boolean;
  /** Admin/quote flows may override formal-member check for loginOnly SKUs. */
  canViewLoginOnly?: boolean;
  /** Customer checkout must never persist a client-supplied price fallback. */
  allowClientFallback?: boolean;
  /** Checkout/order APIs require an explicit finite positive integer quantity. */
  strictQuantity?: boolean;
  /** Inquiry submission may preserve unresolved lines without pricing them. */
  allowQuoteRequired?: boolean;
  /** New storefront purchases require an offered product and an active package. */
  requireCatalogAvailability?: boolean;
}

export function discountPricingFailure(error: unknown): string | null {
  const messages: Record<string, string> = {
    BRAND_NOT_ACTIVE: '该品牌尚未启用，请先核对品牌资料',
    BRAND_DEFAULT_DISCOUNT_REQUIRED: '该品牌尚无已确认的适用折扣，请先预览并确认品牌默认折扣',
    BRAND_CATALOG_PRICE_REQUIRED: '商品或规格缺少有效目录价，请先核对目录价',
    SUPPLIER_WRITTEN_QUOTE_REQUIRED: '该销售包装须先人工发函并核验供应商书面回复，再继续报价',
    INVALID_SUPPLIER_QUOTE_POLICY: '品牌的人工询价门槛无效，请先核对已确认的品牌资料',
    SUPPLIER_QUOTE_REPLY_EXPIRED: '供应商书面报价已失效，请重新询价并核对回复',
    SUPPLIER_QUOTE_REVIEW_CHANGED: '询价内容或适用条件已变化，请重新核对供应商回复',
    SUPPLIER_QUOTE_CUSTOMER_PRICE_CHANGED: '客户售价与当前目录价和已确认的折扣规则不同，请重新核对报价',
    LEGACY_CUSTOMER_DISCOUNT_REVIEW_REQUIRED: '客户仍有旧版个人折扣，须核清适用品牌和授权后再报价',
    INVALID_CUSTOMER_BRAND_DISCOUNT: '客户品牌折扣数据无效，请先核对原记录',
    INVALID_DISCOUNT_RATE: '适用折扣数据无效，请先核对原记录',
    MANUAL_ADJUSTMENT_REQUIRES_QUOTE_REVIEW: '人工填写价格与当前目录价及折扣不一致，请重新核对报价',
    PROMOTION_REQUIRES_QUOTE_REVIEW: '该品牌的活动条件尚需核对，暂不能自动叠加活动价格',
    BRAND_DISCOUNT_PRICE_DRIFT: '目录价、品牌折扣或客户条件已变化，请刷新后重新确认',
    CATALOG_REPRICING_REQUIRES_REVIEW: '部分报价缺少可核验的商品或价格来源，请先核对原询价资料',
  };
  return error instanceof Error ? messages[error.message] ?? null : null;
}

export async function resolveBrandPricingPolicy(
  tx: { brand?: { findUnique?: Prisma.TransactionClient['brand']['findUnique'] } },
  product: { brand: string; brandRecordId: string | null },
): Promise<BrandPricingPolicy | null> {
  if (!tx.brand?.findUnique) return null;
  return tx.brand.findUnique({
    where: product.brandRecordId ? { id: product.brandRecordId } : { name: product.brand },
    select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
  });
}

/** Determine whether a brand policy requires inquiry/quote review for a product or SKU. */
export async function usesProtectedBrandPricing(
  tx: Prisma.TransactionClient,
  product: { brand: string; brandRecordId: string | null; originalPrice?: number | null; promotionalPrice?: number | null },
): Promise<boolean> {
  const brand = await resolveBrandPricingPolicy(tx, product);
  if (!brand) return false;
  if (product.originalPrice !== undefined || product.promotionalPrice !== undefined) {
    return requiresBrandQuoteForProduct(brand, product.originalPrice, product.promotionalPrice);
  }
  return brand.isActive === false || brand.defaultDiscountRate != null || brand.supplierQuoteRequiredAbove != null;
}

/** Check active brand policies inside the order/quote transaction, including a newly activated policy. */
export async function assertBrandDiscountPricesCurrent(
  tx: Prisma.TransactionClient, items: VerifiedItem[], context: PricingContext,
) {
  const canonical = items.map(item => ({ ...item }));
  const supplierLines = new Set<string>();
  const activeEntries = items.flatMap((item, index) =>
    item.source === 'db' && item.productId && !item.quoteRequired ? [{ item, index }] : []);
  if (!activeEntries.length) return canonical;

  const productSelect = { id: true, brand: true, brandRecordId: true, originalPrice: true, promotionalPrice: true } as const;
  const variantSelect = { id: true, originalPrice: true, promotionalPrice: true } as const;
  const uniqueProductIds = [...new Set(activeEntries.map(({ item }) => item.productId!))];
  const uniqueVariantIds = [...new Set(activeEntries.map(({ item }) => item.variantId).filter((id): id is string => Boolean(id)))];

  const canBatch = typeof tx.product?.findMany === 'function' && typeof tx.brand?.findMany === 'function';
  const productById = new Map<string, { id: string; brand: string; brandRecordId: string | null; originalPrice: number | null; promotionalPrice: number | null }>();
  if (canBatch) {
    const rows = await tx.product.findMany({ where: { id: { in: uniqueProductIds } }, select: productSelect });
    for (const row of rows) productById.set(row.id, row);
  }
  const variantById = new Map<string, { id: string; originalPrice: number | null; promotionalPrice: number | null }>();
  const canBatchVariants = canBatch && typeof tx.productVariant?.findMany === 'function';
  if (uniqueVariantIds.length && canBatchVariants) {
    const rows = await tx.productVariant.findMany({ where: { id: { in: uniqueVariantIds } }, select: variantSelect });
    for (const row of rows) variantById.set(row.id, row);
  }
  const brandById = new Map<string, BrandPricingPolicy>();
  const brandByName = new Map<string, BrandPricingPolicy>();
  if (canBatch && productById.size) {
    const brandIds = [...new Set([...productById.values()].map((p) => p.brandRecordId).filter((id): id is string => Boolean(id)))];
    const brandNames = [...new Set([...productById.values()].filter((p) => !p.brandRecordId && p.brand).map((p) => p.brand))];
    if (brandIds.length || brandNames.length) {
      const brandRows = await tx.brand.findMany({
        where: { OR: [...(brandIds.length ? [{ id: { in: brandIds } }] : []), ...(brandNames.length ? [{ name: { in: brandNames } }] : [])] },
        select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
      });
      for (const row of brandRows) {
        brandById.set(row.id, row);
        brandByName.set(row.name, row);
      }
    }
  }

  for (const { item, index } of activeEntries) {
    const expected = JSON.parse(item.pricingSnapshot) as Record<string, unknown>;
    if (context.inquiryId && expected.inquiryId && context.inquiryId !== expected.inquiryId) throw new Error('BRAND_DISCOUNT_PRICE_DRIFT');
    const product = canBatch
      ? productById.get(item.productId!) ?? null
      : await tx.product.findUnique({ where: { id: item.productId! }, select: productSelect });
    let brandPolicy: BrandPricingPolicy | null = null;
    if (product !== null) {
      brandPolicy = canBatch
        ? (product.brandRecordId ? brandById.get(product.brandRecordId) ?? null : brandByName.get(product.brand) ?? null)
        : await resolveBrandPricingPolicy(tx, product);
    }
    const variant = !item.variantId
      ? null
      : canBatchVariants
        ? variantById.get(item.variantId) ?? null
        : tx.productVariant?.findUnique
          ? await tx.productVariant.findUnique({ where: { id: item.variantId }, select: variantSelect })
          : null;
    const cataloguePrice = variant ? variant.originalPrice : product?.originalPrice;
    const promoPrice = variant ? variant.promotionalPrice : product?.promotionalPrice;
    const usesBrandPolicy = brandPolicy !== null && (brandPolicy.isActive === false
      || brandPolicy.defaultDiscountRate != null
      || brandPolicy.supplierQuoteRequiredAbove != null);
    if (typeof expected.unifiedPricingEvidenceHash === 'string') {
      if (brandPolicy !== null && (brandPolicy.isActive === false
        || requiresWrittenSupplierQuote(cataloguePrice, brandPolicy.supplierQuoteRequiredAbove))) {
        // Inactive brands and quantity/price-gated supplier replies cannot bypass quote verification.
        throw new Error('PROMOTION_REQUIRES_QUOTE_REVIEW');
      }
      if (brandPolicy?.defaultDiscountRate != null && requiresBrandQuoteForProduct(brandPolicy, cataloguePrice, promoPrice)) {
        throw new Error('BRAND_DISCOUNT_PRICE_DRIFT');
      }
      continue;
    }
    if (!usesBrandPolicy && expected.discountPolicy !== 'brand_priority' && expected.discountPolicy !== 'supplier_written_reply') continue;
    try {
      const current = await verifyAndPriceItems([{
        productId: item.productId, variantId: item.variantId, catalogNumber: item.catalogNumber,
        inquiryItemId: typeof expected.inquiryItemId === 'string' ? expected.inquiryItemId : undefined,
        name: item.name, price: item.unitPrice, quantity: item.quantity,
      }], { ...context, inquiryId: context.inquiryId ?? (typeof expected.inquiryId === 'string' ? expected.inquiryId : undefined),
        db: tx,
        requireDiscountPriority: Boolean(context.requireDiscountPriority || expected.discountPolicy === 'supplier_written_reply' || context.inquiryId || !brandPolicy?.defaultDiscountRate),
        allowClientFallback: false });
      const actual = current.verifiedItems[0];
      const snapshot = JSON.parse(actual.pricingSnapshot) as Record<string, unknown>;
      if (actual.unitPrice !== item.unitPrice || !expected.discountInputsHash
        || snapshot.discountInputsHash !== expected.discountInputsHash) throw new Error('BRAND_DISCOUNT_PRICE_DRIFT');
      // The server result decides which authority must be present. A caller's
      // category label or copied hash cannot turn these checks off.
      if (snapshot.discountPolicy === 'supplier_written_reply') {
        const scopeKey = JSON.stringify([snapshot.inquiryId, snapshot.inquiryItemId]);
        if (supplierLines.has(scopeKey) || (item.leadTime ?? null) !== (actual.leadTime ?? null)
          || ['discountPolicy', 'inquiryId', 'inquiryItemId', 'supplierQuoteReviewId', 'supplierQuoteReplyHash',
            'supplierQuoteValidUntil', 'customerSupplyConditions'].some(key => expected[key] !== snapshot[key])) {
          throw new Error('BRAND_DISCOUNT_PRICE_DRIFT');
        }
        supplierLines.add(scopeKey);
      }
      canonical[index] = { ...item, pricingSnapshot: actual.pricingSnapshot };
    } catch { throw new Error('BRAND_DISCOUNT_PRICE_DRIFT'); }
  }
  return canonical;
}

/** Compare every pricing-relevant Promotion binding and value inside the checkout transaction. */
export async function revalidateCouponPromotionEvidence(
  tx: Prisma.TransactionClient,
  evidence: CouponPromotionPricingEvidence[],
  transactionNow: Date,
): Promise<boolean> {
  for (const expected of evidence) {
    const pricedAt = new Date(expected.pricedAt);
    if (!Number.isFinite(pricedAt.getTime())) return false;
    const product = await tx.product.findUnique({
      where: { id: expected.productId },
      select: { id: true, price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true },
    });
    if (!product) return false;
    const variant = expected.variantId
      ? await tx.productVariant.findUnique({
        where: { id: expected.variantId },
        select: { id: true, productId: true, price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true },
      })
      : null;
    if (expected.variantId && (!variant || variant.productId !== expected.productId)) return false;
    const where = expected.variantId
      ? { productId: expected.productId, OR: [{ variantId: null }, { variantId: expected.variantId }] }
      : { productId: expected.productId, variantId: null };
    const bindings = await tx.promotionProduct.findMany({
      where,
      select: {
        id: true, productId: true, variantId: true, groupKey: true,
        promotion: { select: {
          id: true, type: true, value: true, ruleDefinition: true, ruleVersion: true,
          status: true, startsAt: true, endsAt: true, priority: true, exclusive: true,
        } },
      },
    });
    const currentReferenceConfig = referencePricePromotionConfig();
    const actual: CouponPromotionPricingEvidence = {
      productId: product.id,
      variantId: variant?.id ?? null,
      pricedAt: expected.pricedAt,
      identity: expected.identity,
      product: { price: product.price, ...(Object.hasOwn(expected.product, 'originalPrice') || currentReferenceConfig !== null
        ? { originalPrice: product.originalPrice } : {}), promotionalPrice: product.promotionalPrice, minimumSalePrice: product.minimumSalePrice },
      variant: variant ? { price: variant.price, ...(expected.variant && Object.hasOwn(expected.variant, 'originalPrice') ? { originalPrice: variant.originalPrice } : {}),
        promotionalPrice: variant.promotionalPrice, minimumSalePrice: variant.minimumSalePrice } : null,
      candidates: bindings.map((link) => ({
        bindingId: link.id,
        productId: link.productId,
        variantId: link.variantId,
        groupKey: link.groupKey,
        promotion: {
          id: link.promotion.id,
          type: link.promotion.type,
          value: link.promotion.value,
          ruleDefinition: link.promotion.ruleDefinition,
          ruleVersion: link.promotion.ruleVersion,
          status: link.promotion.status,
          startsAt: link.promotion.startsAt.toISOString(),
          endsAt: link.promotion.endsAt.toISOString(),
          priority: link.promotion.priority,
          exclusive: link.promotion.exclusive,
        },
      })).sort((a, b) => a.bindingId.localeCompare(b.bindingId)),
      ...(Object.hasOwn(expected, 'referencePricePromotionId') || currentReferenceConfig !== null
        ? { referencePricePromotionId: currentReferenceConfig === 'unknown' ? 'unknown' : currentReferenceConfig?.promotionId ?? null }
        : {}),
      ...(Object.hasOwn(expected, 'referencePriceApplied') ? { referencePriceApplied: expected.referencePriceApplied } : {}),
      ...(Object.hasOwn(expected, 'referencePriceEligible') ? { referencePriceEligible: expected.referencePriceEligible } : {}),
    };
    if (JSON.stringify(actual) !== JSON.stringify(expected)) return false;
    const candidatesAt = (at: Date) => actual.candidates
      .filter((candidate) => candidate.promotion.status === 'active'
        && new Date(candidate.promotion.startsAt) <= at
        && new Date(candidate.promotion.endsAt) > at);
    const activeAtPricing = candidatesAt(pricedAt);
    const activeAtTransaction = candidatesAt(transactionNow);
    if (JSON.stringify(activeAtPricing.map((candidate) => candidate.bindingId))
      !== JSON.stringify(activeAtTransaction.map((candidate) => candidate.bindingId))) return false;
    if (expected.identity.state === 'unknown') return false;
    if (expected.identity.state === 'static') {
      const identity = expected.identity;
      const matching = PROMOTION_RULES.filter((rule) => `legacy-cart:${rule.id}` === identity.ruleId);
      if (matching.length !== 1 || legacyRuleVersionHash(matching[0]) !== identity.versionHash
        || !promotionEngine.activeRules(matching, pricedAt).length
        || !promotionEngine.activeRules(matching, transactionNow).length) return false;
    }
    if (expected.referencePricePromotionId !== actual.referencePricePromotionId) return false;
    if (expected.referencePriceApplied && (currentReferenceConfig === null || currentReferenceConfig === 'unknown'
      || expected.referencePricePromotionId !== currentReferenceConfig.promotionId
      || !activeAtPricing.some((candidate) => candidate.promotion.id === currentReferenceConfig.promotionId)
      || !activeAtTransaction.some((candidate) => candidate.promotion.id === currentReferenceConfig.promotionId))) return false;
    if (expected.identity.state === 'knownnone' && activeAtPricing.length > 0) return false;
    if (expected.identity.state === 'restricted') {
      const winnerId = expected.identity.promotionId;
      if (!activeAtPricing.some((candidate) => candidate.promotion.id === winnerId)) return false;
    }
  }
  return true;
}

/** Revalidate reference-price rows independently of coupon identity, including unknown coupon scopes. */
export async function revalidateReferencePriceEvidence(
  tx: Prisma.TransactionClient,
  evidence: CouponPromotionPricingEvidence[],
  transactionNow: Date,
): Promise<boolean> {
  const config = referencePricePromotionConfig();
  // With the opt-in disabled, retain the prior behavior: only rows already priced
  // from the target activity need revalidation (and will fail closed if config vanished).
  const applicable = config === null
    ? evidence.filter((entry) => entry.referencePriceApplied === true)
    : evidence.filter((entry) => entry.referencePriceEligible === true || entry.referencePriceApplied === true);
  if (applicable.length === 0) return true;
  if (!config || config === 'unknown') return false;
  for (const expected of applicable) {
    if (expected.variantId !== null || expected.referencePricePromotionId !== config.promotionId) return false;
    const pricedAt = new Date(expected.pricedAt);
    if (!Number.isFinite(pricedAt.getTime())) return false;
    const product = await tx.product.findUnique({
      where: { id: expected.productId },
      select: { price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true },
    });
    if (!product || JSON.stringify({
      price: product.price, originalPrice: product.originalPrice,
      promotionalPrice: product.promotionalPrice, minimumSalePrice: product.minimumSalePrice,
    }) !== JSON.stringify(expected.product)) return false;
    const bindings = await tx.promotionProduct.findMany({
      where: { productId: expected.productId, variantId: null },
      select: {
        id: true, productId: true, variantId: true, groupKey: true,
        promotion: { select: {
          id: true, type: true, value: true, ruleDefinition: true, ruleVersion: true,
          status: true, startsAt: true, endsAt: true, priority: true, exclusive: true,
        } },
      },
    });
    const candidates = bindings.map((link) => ({
      bindingId: link.id, productId: link.productId, variantId: link.variantId, groupKey: link.groupKey,
      promotion: { ...link.promotion, startsAt: link.promotion.startsAt.toISOString(), endsAt: link.promotion.endsAt.toISOString() },
    })).sort((a, b) => a.bindingId.localeCompare(b.bindingId));
    if (JSON.stringify(candidates) !== JSON.stringify(expected.candidates)) return false;
    const activeBindingIdsAt = (at: Date) => candidates
      .filter((candidate) => candidate.promotion.status === 'active'
        && new Date(candidate.promotion.startsAt) <= at
        && new Date(candidate.promotion.endsAt) > at)
      .map((candidate) => candidate.bindingId);
    if (JSON.stringify(activeBindingIdsAt(pricedAt)) !== JSON.stringify(activeBindingIdsAt(transactionNow))) return false;
    const target = candidates.filter((candidate) => candidate.promotion.id === config.promotionId);
    const activeTargetsAt = (at: Date) => target.filter((candidate) => candidate.promotion.status === 'active'
      && new Date(candidate.promotion.startsAt) <= at && new Date(candidate.promotion.endsAt) > at);
    const appliesAt = (at: Date) => {
      const activeTargets = activeTargetsAt(at);
      return activeTargets.length === 1
        && activeTargets[0].variantId === null
        && activeTargets[0].promotion.type === 'discount_rate'
        && activeTargets[0].promotion.ruleDefinition === null
        && Number.isFinite(activeTargets[0].promotion.value)
        && activeTargets[0].promotion.value > 0 && activeTargets[0].promotion.value <= 1
        && typeof product.originalPrice === 'number' && product.originalPrice > 0;
    };
    // A target activity that is active but invalid would make checkout reject during
    // pricing; reject the transaction if it became invalid after the pricing snapshot.
    if ((activeTargetsAt(pricedAt).length > 0 && !appliesAt(pricedAt))
      || (activeTargetsAt(transactionNow).length > 0 && !appliesAt(transactionNow))) return false;
    const expectedApplied = expected.referencePriceApplied === true;
    if (appliesAt(pricedAt) !== expectedApplied || appliesAt(transactionNow) !== expectedApplied) return false;
  }
  return true;
}

const pricingProductSelect = {
  spec: true,
  id: true,
  catalogNumber: true,
  price: true,
  originalPrice: true,
  promotionalPrice: true,
  pricingMode: true,
  name: true,
  brand: true,
  brandRecordId: true,
  subBrand: true,
  minimumSalePrice: true,
  hazardous: true,
  loginOnly: true,
  category: true,
  subcategory: true,
  deletedAt: true,
  isListed: true,
  inStock: true,
  leadTime: true,
  storageTemp: true,
  shippingWeightKg: true,
  stockQuantity: true,
  inventoryAccounts: productPool,
  promotionLinks: { include: { promotion: true } },
} satisfies Prisma.ProductSelect;

type PricingProduct = Prisma.ProductGetPayload<{ select: typeof pricingProductSelect }>;

async function findProductByCatalogNumber(db: Prisma.TransactionClient, catalogNumber: string, brand?: string | null): Promise<PricingProduct | null> {
  const where = {
    catalogNumber,
    ...(brand ? { brand } : {}),
  };

  const products = await db.product.findMany({
    where,
    orderBy: { createdAt: 'asc' },
    take: brand ? 1 : 2,
    select: pricingProductSelect,
  });

  if (!brand && products.length > 1) {
    throw new Error(AMBIGUOUS_PRODUCT_CATALOG_NUMBER);
  }

  return products[0] ?? null;
}

async function findPricingProduct(db: Prisma.TransactionClient, item: PriceLookupItem): Promise<PricingProduct | null> {
  if (item.productId) {
    const productById = await db.product.findUnique({
      where: { id: item.productId },
      select: pricingProductSelect,
    }).catch(() => null);

    if (productById) return productById;
  }

  const catalogNumber = item.catalogNumber || item.productId;
  if (!catalogNumber) return null;

  return findProductByCatalogNumber(db, catalogNumber, item.brand);
}



/**
 * Verify and recompute item prices server-side.
 *
 * Strategy:
 *  1. Look up each item in the Product table by catalogNumber / productId
 *  2. Use DB price (preferring promotionalPrice when product.promotion is true)
 *  3. If product not in DB or price is 0, fall back to the client-supplied price
 *     (mark `priceMismatch: true` so admin can review)
 *  4. Compute line totals and the grand total
 *
 * Returns the verified items and the recomputed subtotal. The caller MUST
 * persist `verifiedSubtotal`, not the client-submitted `subtotal`.
 */
export async function verifyAndPriceItems(
  items: PriceLookupItem[],
  context: PricingContext = {},
): Promise<{ verifiedItems: VerifiedItem[]; verifiedSubtotal: number; mismatchedCount: number }> {
  const db = context.db ?? prisma;
  const verifiedItems: VerifiedItem[] = [];
  let verifiedSubtotal = 0;
  let mismatchedCount = 0;
  const now = context.now || new Date();
  let user: {
    id: string;
    email: string;
    tier: string;
    discountRate: number | null;
    brandDiscounts: string | null;
    isFrozen: boolean;
    isBlacklisted?: boolean;
    isNewUser?: boolean;
    approvalStatus?: string;
    registrationStage?: string | null;
  } | null = null;
  if (context.userId || context.customerEmail) {
    const where = context.userId ? { id: context.userId } : { email: context.customerEmail! };
    try {
      user = await db.user.findFirst({
        where,
        select: {
          id: true, email: true, tier: true, discountRate: true, brandDiscounts: true,
          isFrozen: true, isBlacklisted: true, isNewUser: true, approvalStatus: true, registrationStage: true,
        },
      });
    } catch (error) {
      if (!isMissingRegistrationStageColumnError(error)) {
        throw error;
      }
      user = await db.user.findFirst({
        where,
        select: {
          id: true, email: true, tier: true, discountRate: true, brandDiscounts: true,
          isFrozen: true, isBlacklisted: true, isNewUser: true, approvalStatus: true,
        },
      });
    }
  }
  const canViewLoginOnly = context.canViewLoginOnly ?? isFormalMemberUser(user);
  const allowMemberDiscount = Boolean(
    user
    && !user.isFrozen
    && user.registrationStage !== REGISTRATION_STAGES.EMAIL_VERIFIED
    && user.approvalStatus !== 'pending'
    && user.approvalStatus !== 'rejected',
  );

  for (const item of items) {
    if (context.strictQuantity && (typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || !Number.isInteger(item.quantity) || item.quantity <= 0)) {
      throw new Error('INVALID_QUANTITY');
    }
    const qty = context.strictQuantity ? item.quantity as number : (item.quantity && item.quantity > 0 ? item.quantity : 1);
    const lookupKey = item.catalogNumber || item.productId || item.variantId;

    let unitPrice: number | null = null;
    let matchedCatalog: string | null = null;
    let matchedProductId: string | null = null;
    let matchedBrand: string | null = null;
    let source: 'db' | 'fallback' = 'fallback';
    let quoteRequired = false;
    let referencePriceEligible = false;
    let available: boolean | null = null;
    let leadTime: string | null = null;
    let stockQuantity: number | null = null;
    let matchedVariantId: string | null = null;
    let baseUnitPrice: number | undefined;
    let matchedSpec: string | null = null;
    let matchedName: string | null = null;
    let matchedCategory: string | null = null;
    let matchedSubcategory: string | null = null;
    let matchedStorageTemp: string | null = null;
    let matchedShippingWeightKg: number | null = null;
    let matchedPackageType: string | null = null;
    let matchedDelisted = false;
    let selectedPromotionId: string | null = null;
    let promotionIdentity: import('@/lib/coupon-scope').CouponPromotionIdentity = { state: 'unknown' };
    let promotionEvidence: CouponPromotionPricingEvidence | undefined;
    let manualAdjustment: PriceAdjustment | undefined;
    let pricingSnapshot = '';

    if (lookupKey) {
      const directProduct = item.variantId ? null : await findPricingProduct(db, item);
      const variant = item.variantId
        ? await db.productVariant.findUnique({ where: { id: item.variantId }, select: pricingVariantSelect }).catch(() => null)
        : directProduct ? null : await db.productVariant.findFirst({
          where: { catalogNumber: lookupKey, ...(item.brand ? { product: { brand: item.brand } } : {}) },
          select: pricingVariantSelect,
        }).catch(() => null);
      if (item.variantId && !variant) throw new Error('PRODUCT_VARIANT_NOT_FOUND');
      const product = directProduct || await db.product.findFirst({
        where: variant
          ? { id: variant.productId }
          : { id: lookupKey },
        orderBy: { createdAt: 'asc' },
        select: pricingProductSelect,
      }).catch(() => null);
      if (product && variant) {
        if (variant.productId !== product.id) throw new Error('PRODUCT_VARIANT_MISMATCH');
        if (item.productId && item.productId !== product.id) throw new Error('PRODUCT_VARIANT_MISMATCH');
        if (item.catalogNumber && item.catalogNumber !== variant.catalogNumber) throw new Error('PRODUCT_CATALOG_MISMATCH');
      } else if (product && item.catalogNumber && item.catalogNumber !== product.catalogNumber) {
        throw new Error('PRODUCT_CATALOG_MISMATCH');
      }
      if (product && item.brand && item.brand !== product.brand) throw new Error('PRODUCT_BRAND_MISMATCH');
      const brandPolicy = product ? await db.brand.findUnique({
        where: product.brandRecordId ? { id: product.brandRecordId } : { name: product.brand },
        select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
      }) : null;
      const discountPriority = Boolean(context.requireDiscountPriority || brandPolicy?.defaultDiscountRate != null || brandPolicy?.supplierQuoteRequiredAbove != null);
      const cataloguePrice = variant ? variant.originalPrice : product?.originalPrice;
      const promoPrice = variant ? variant.promotionalPrice : product?.promotionalPrice;
      const supplierQuoteRequired = Boolean(product && requiresWrittenSupplierQuote(cataloguePrice, brandPolicy?.supplierQuoteRequiredAbove));
      const supplierQuote = supplierQuoteRequired && product && typeof cataloguePrice === 'number' && cataloguePrice > 0 ? await readApprovedSupplierQuote(db, {
        inquiryId: context.inquiryId, inquiryItemId: item.inquiryItemId, productId: product.id,
        variantId: variant?.id, quantity: qty, userId: user?.id ?? context.userId, customerEmail: context.customerEmail,
      }) : null;
      if (product && discountPriority && brandPolicy && !brandPolicy.isActive) throw new Error('BRAND_NOT_ACTIVE');
      const strictQuoteOnlyPolicy = Boolean(context.requireDiscountPriority || supplierQuoteRequired);
      if (product && strictQuoteOnlyPolicy && item.promoMark) throw new Error('PROMOTION_REQUIRES_QUOTE_REVIEW');
      const hasValidCataloguePrice = typeof cataloguePrice === 'number' && Number.isFinite(cataloguePrice) && cataloguePrice > 0;
      const hasBrandPromoOnlyFallback = Boolean(
        !context.requireDiscountPriority && !supplierQuoteRequired && brandPolicy?.defaultDiscountRate != null
        && !item.promoMark && typeof promoPrice === 'number' && Number.isFinite(promoPrice) && promoPrice > 0,
      );
      if (product && (discountPriority || brandPolicy?.supplierQuoteRequiredAbove != null)
        && !hasValidCataloguePrice && !hasBrandPromoOnlyFallback) {
        if (!context.allowQuoteRequired) throw new Error('BRAND_CATALOG_PRICE_REQUIRED');
        quoteRequired = true;
      }
      if (supplierQuoteRequired && !supplierQuote && !context.allowQuoteRequired) throw new Error(SUPPLIER_WRITTEN_QUOTE_REQUIRED);
      if (product) {
        matchedDelisted = product.deletedAt != null || !product.isListed;
        if (context.requireCatalogAvailability && !isStorefrontProductVisible(product, { canViewLoginOnly })) {
          throw new CustomerUnavailableProductError(product.catalogNumber, product.name);
        }
        if (product.hazardous && !context.allowHazardousProducts) {
          throw new CustomerUnavailableProductError(product.catalogNumber, product.name, false, true);
        }
        if (context.requireCatalogAvailability && variant?.isActive === false) {
          throw new CustomerUnavailableProductError(variant.catalogNumber, product.name, true);
        }
        matchedProductId = product.id;
        matchedCatalog = variant?.catalogNumber ?? product.catalogNumber;
        matchedBrand = product.brand;
        leadTime = product.leadTime;
        const account = variant?.inventoryAccounts?.[0] ?? product.inventoryAccounts?.[0];
        if (account) {
          const decision = decideFulfillment(effectivePool(account));
          available = decision.inStock;
          stockQuantity = decision.capacity;
          if (!decision.own) leadTime = account.supplierLeadTime ?? leadTime;
        } else {
          available = product.inStock;
          stockQuantity = product.stockQuantity < 0 ? null : product.stockQuantity;
        }
        matchedVariantId = variant?.id || null;
        matchedSpec = variant ? variant.spec : product.spec;
        matchedName = product.name;
        matchedCategory = product.category;
        matchedSubcategory = product.subcategory;
        matchedStorageTemp = product.storageTemp ?? null;
        matchedShippingWeightKg = variant?.shippingWeightKg ?? product.shippingWeightKg ?? null;
        matchedPackageType = variant?.packageType ?? null;
        promotionEvidence = promotionPricingEvidence(product, variant, now);
      }
      const adjustmentKey = variant?.id || variant?.catalogNumber || product?.catalogNumber || item.catalogNumber || item.productId || undefined;
      manualAdjustment = adjustmentKey
        ? context.manualAdjustments?.[adjustmentKey]
          ?? (item.catalogNumber ? context.manualAdjustments?.[item.catalogNumber] : undefined)
          ?? (item.productId ? context.manualAdjustments?.[item.productId] : undefined)
        : undefined;
      if (product && !supplierQuote && (supplierQuoteRequired || ((product.pricingMode === 'inquiry' || product.loginOnly) && !(manualAdjustment && context.allowManualAdjustment)))) {
        if (!context.allowQuoteRequired) throw new Error('PRODUCT_REQUIRES_INQUIRY');
        quoteRequired = true;
        pricingSnapshot = JSON.stringify({
          calculatedAt: now.toISOString(), productId: product.id, variantId: variant?.id || null,
          catalogNumber: variant?.catalogNumber || product.catalogNumber,
          status: 'quote_required', available, leadTime, stockQuantity,
          ...(supplierQuoteRequired ? { reason: SUPPLIER_WRITTEN_QUOTE_REQUIRED,
            cataloguePrice, supplierQuoteRequiredAbove: brandPolicy?.supplierQuoteRequiredAbove } : {}),
        });
      }
      if (product?.hazardous && !context.allowHazardousProducts) {
        throw new CustomerUnavailableProductError(product.catalogNumber, product.name, false, true);
      }
      const activePromotionLinks = product?.promotionLinks
          .filter((link) => (!link.variantId || link.variantId === variant?.id)
            && link.promotion.status === 'active'
            && link.promotion.startsAt <= now && link.promotion.endsAt > now) ?? [];
      if (!discountPriority && context.strictQuantity && !item.promoMark && activePromotionLinks.some((link) => {
        if (!link.promotion.ruleDefinition || (link.variantId ?? null) !== (variant?.id ?? null)) return false;
        try { return (JSON.parse(link.promotion.ruleDefinition) as { priceBasis?: unknown }).priceBasis === 'catalog'; }
        catch { return true; }
      })) throw new Error('PROMOTION_UNIFIED_RUNTIME_REQUIRED');
      const referenceConfig = discountPriority ? null : referencePricePromotionConfig();
      const configuredReferenceLinks = referenceConfig && referenceConfig !== 'unknown'
        ? activePromotionLinks.filter((link) => link.promotion.id === referenceConfig.promotionId)
        : [];
      const configuredReferenceLink = configuredReferenceLinks.length === 1 ? configuredReferenceLinks[0] : undefined;
      if (product && variant && !item.promoMark && configuredReferenceLinks.length > 0) {
        throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      }
      const inReferenceScope = Boolean(!discountPriority && product && !variant && !item.promoMark && !quoteRequired);
      referencePriceEligible = inReferenceScope;
      const referenceReady = Boolean(product && variant == null && configuredReferenceLinks.length === 1
          && configuredReferenceLink !== undefined && configuredReferenceLink.variantId == null && configuredReferenceLink.promotion.ruleDefinition == null
          && configuredReferenceLink.promotion.type === 'discount_rate'
          && Number.isFinite(configuredReferenceLink.promotion.value)
          && configuredReferenceLink.promotion.value > 0 && configuredReferenceLink.promotion.value <= 1
          && typeof product.originalPrice === 'number' && Number.isFinite(product.originalPrice) && product.originalPrice > 0);
      if (inReferenceScope && configuredReferenceLinks.length > 0 && !referenceReady) {
        throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      }
      const referenceApplies = inReferenceScope && referenceReady;
      if (promotionEvidence) {
        promotionEvidence = { ...promotionEvidence, referencePriceApplied: referenceApplies, referencePriceEligible: inReferenceScope };
      }
      const isPromoLine = Boolean(item.promoMark);
      const hasRegularBase = variant ? variant.price > 0 : Boolean(product && product.price > 0);
      const promoOnlyPrice = !quoteRequired && product && !referenceApplies && !isPromoLine
        && (!discountPriority || hasBrandPromoOnlyFallback)
        && (!hasRegularBase || (discountPriority && hasBrandPromoOnlyFallback))
        ? (variant
            ? (typeof variant.promotionalPrice === 'number' && Number.isFinite(variant.promotionalPrice) && variant.promotionalPrice > 0 ? variant.promotionalPrice : null)
            : (typeof product.promotionalPrice === 'number' && Number.isFinite(product.promotionalPrice) && product.promotionalPrice > 0 ? product.promotionalPrice : null))
        : null;
      if (!quoteRequired && product && (discountPriority || referenceApplies || hasRegularBase || promoOnlyPrice !== null)) {
        const activeDatabasePromotionIds = new Set(activePromotionLinks.map((link) => link.promotion.id));
        const allowPromotions = !supplierQuote && !context.requireDiscountPriority;
        const promotions: PromotionCandidate[] = allowPromotions ? activePromotionLinks.map((link) => ({
            id: link.promotion.id,
            name: link.promotion.name,
            type: referenceApplies && link === configuredReferenceLink ? 'fixed_price' : link.promotion.type as PromotionCandidate['type'],
            value: referenceApplies && link === configuredReferenceLink
              ? Math.round((product.originalPrice! * link.promotion.value + Number.EPSILON) * 100) / 100
              : link.promotion.value,
            priority: link.promotion.priority,
            exclusive: link.promotion.exclusive,
          })) : [];
        const syntheticPromotionIds = new Set<string>();
        // 固定促销价只适用于自身包装，主商品单价不能参与整箱等独立规格的比价。
        if (allowPromotions && !referenceApplies && !variant && product.promotionalPrice != null && product.promotionalPrice > 0) {
          syntheticPromotionIds.add('product-promotional-price');
          promotions.push({
            id: 'product-promotional-price',
            name: '商品促销价',
            type: 'fixed_price',
            value: product.promotionalPrice,
            priority: 0,
            exclusive: true,
          });
        }
        if (allowPromotions && variant?.promotionalPrice != null && variant.promotionalPrice > 0) {
          syntheticPromotionIds.add(`variant-promotional-price:${variant.id}`);
          promotions.push({
            id: `variant-promotional-price:${variant.id}`,
            name: '规格促销价',
            type: 'fixed_price',
            value: variant.promotionalPrice,
            priority: 0,
            exclusive: true,
          });
        }
        if (manualAdjustment && !context.allowManualAdjustment) throw new Error('MANUAL_PRICE_ADJUSTMENT_FORBIDDEN');
        // 促销标记行（换购/赠品）：按原价计价，不叠加会员/品牌折扣与促销价（优惠由下单 API 统一扣减）
        const usePromoOnlyFallback = !referenceApplies && !isPromoLine && promoOnlyPrice !== null
          && (!discountPriority || !hasValidCataloguePrice);
        const useBrandPriority = discountPriority && !usePromoOnlyFallback;
        const result = calculatePrice({
          ...(useBrandPriority ? { discountPolicy: 'brand_priority' as const, brandDefaultDiscountRate: brandPolicy?.defaultDiscountRate } : {}),
          basePrice: useBrandPriority ? cataloguePrice! : referenceApplies ? product.originalPrice! : usePromoOnlyFallback ? promoOnlyPrice! : product.price,
          variantPrice: useBrandPriority || referenceApplies || usePromoOnlyFallback ? null : variant?.price,
          tier: !isPromoLine && !usePromoOnlyFallback && allowMemberDiscount ? user?.tier : undefined,
          personalDiscountRate: !isPromoLine && !usePromoOnlyFallback && allowMemberDiscount ? user?.discountRate : null,
          brandDiscountRate: !isPromoLine && !usePromoOnlyFallback && allowMemberDiscount
            ? explicitBrandDiscount(user?.brandDiscounts, product.brand, product.subBrand, useBrandPriority)
            : null,
          promotions: isPromoLine ? [] : promotions,
          manualAdjustment: isPromoLine ? null : manualAdjustment,
          minimumSalePrice: isPromoLine ? undefined : (variant?.minimumSalePrice ?? product.minimumSalePrice),
        });
        // Promotion identity is trusted only when the exact server-loaded Promotion
        // candidate won pricing and no later override changed its effective price.
        const appliedPromotionId = result.appliedSource.startsWith('promotion:')
          ? result.appliedSource.slice('promotion:'.length)
          : '';
        if (appliedPromotionId && !result.minimumPriceApplied && !manualAdjustment
          && activeDatabasePromotionIds.has(appliedPromotionId)
          && !syntheticPromotionIds.has(appliedPromotionId)) {
          selectedPromotionId = appliedPromotionId;
        }
        promotionIdentity = referenceConfig === 'unknown' ? { state: 'unknown' } : selectedPromotionId
          ? { state: 'restricted', promotionId: selectedPromotionId }
          : activePromotionLinks.length === 0 && syntheticPromotionIds.size === 0
            && !manualAdjustment && !result.minimumPriceApplied
            ? { state: 'knownnone' }
            : { state: 'unknown' };
        if (promotionEvidence) promotionEvidence = { ...promotionEvidence, identity: promotionIdentity };
        if (supplierQuote && result.finalPrice !== supplierQuote.reply.customerUnitPrice) throw new Error('SUPPLIER_QUOTE_CUSTOMER_PRICE_CHANGED');
        if (supplierQuote) leadTime = supplierQuote.reply.leadTime;
        unitPrice = result.finalPrice;
        pricingSnapshot = JSON.stringify({
          calculatedAt: now.toISOString(), productId: product.id, variantId: variant?.id || null,
          catalogNumber: matchedCatalog, ...result, referencePriceApplied: referenceApplies,
          discountPolicy: supplierQuote ? 'supplier_written_reply' : discountPriority ? 'brand_priority' : 'legacy',
          ...(supplierQuote ? {
            inquiryId: context.inquiryId, inquiryItemId: item.inquiryItemId,
            supplierQuoteReviewId: supplierQuote.reviewId, supplierQuoteReplyHash: supplierQuote.replyHash,
            supplierQuoteValidUntil: supplierQuote.reply.validUntil,
            customerSupplyConditions: supplierQuote.reply.customerConditions,
          } : {}),
          discountInputsHash: pricingContentHash({
            productId: product.id, brand: product.brand, brandRecordId: product.brandRecordId, subBrand: product.subBrand,
            cataloguePrice, promotionalPrice: promoPrice ?? null, brandPolicy, tiers: CONFIRMED_TIER_DISCOUNT_RATES, user,
            appliedSource: result.appliedSource,
            ...(supplierQuote ? { supplierRequestHash: supplierQuote.requestHash,
              supplierReplyHash: supplierQuote.replyHash, quantity: qty } : {}),
            customerIdentity: user ? { id: user.id, email: user.email } : { email: context.customerEmail ?? null },
            policy: useBrandPriority ? 'brand_priority' : 'legacy',
          }),
          couponPromotionIdentity: promotionIdentity,
          couponPromotionPricingEvidence: promotionEvidence,
        });
        source = 'db';
      }
    }

    if (unitPrice == null && manualAdjustment && context.allowManualAdjustment && !context.requireDiscountPriority && !quoteRequired) {
      unitPrice = manualAdjustment.value;
      source = 'db';
      pricingSnapshot = JSON.stringify({ calculatedAt: now.toISOString(), finalPrice: unitPrice, appliedSource: 'admin_manual_quote' });
    }
    if (unitPrice == null) {
      if (context.allowQuoteRequired) {
        quoteRequired = true;
        unitPrice = 0;
        pricingSnapshot ||= JSON.stringify({
          calculatedAt: now.toISOString(), status: 'quote_required', available, leadTime, stockQuantity,
          clientReferencePrice: Number.isFinite(item.price) && item.price >= 0 ? item.price : null,
        });
      } else {
        if (context.allowClientFallback === false) throw new Error('CLIENT_FALLBACK_FORBIDDEN');
        if (!Number.isFinite(item.price) || item.price < 0) throw new Error('INVALID_FALLBACK_PRICE');
        unitPrice = item.price;
        mismatchedCount++;
        pricingSnapshot = JSON.stringify({
          calculatedAt: now.toISOString(), finalPrice: unitPrice, currency: 'CNY', appliedSource: 'fallback',
          minimumPriceApplied: false, steps: [{ stage: 'base', source: 'client_fallback', before: unitPrice, after: unitPrice, applied: true, reason: '产品价格未匹配，等待管理员审核' }],
        });
      }
    }

    const lineTotal = unitPrice * qty;
    if (!quoteRequired) verifiedSubtotal += lineTotal;

    verifiedItems.push({
      productId: matchedProductId ?? (context.requireCatalogAvailability && context.allowQuoteRequired ? null : item.productId || null),
      catalogNumber: matchedCatalog || item.catalogNumber || item.productId || null,
      brand: matchedBrand || item.brand || null,
      name: matchedName ?? item.name,
    unitPrice,
    baseUnitPrice,
      quantity: qty,
      lineTotal,
      priceMismatch: source === 'fallback',
      clientPrice: source === 'fallback' ? item.price : undefined,
      source,
      quoteRequired,
      variantId: matchedVariantId,
      spec: source === 'db' ? matchedSpec ?? null : item.spec ?? null,
      unit: item.unit ?? null,
      category: matchedCategory,
      subcategory: matchedSubcategory,
      storageTemp: matchedStorageTemp,
      shippingWeightKg: matchedShippingWeightKg,
      packageType: matchedPackageType,
      delisted: matchedDelisted,
      selectedPromotionId,
      promotionIdentity,
      promotionPricingEvidence: promotionEvidence,
      referencePriceApplied: promotionEvidence?.referencePriceApplied ?? false,
      referencePriceEligible,
      pricingAt: now.toISOString(),
      available,
      leadTime,
      stockQuantity,
      pricingSnapshot,
    });
  }

  return { verifiedItems, verifiedSubtotal, mismatchedCount };
}
