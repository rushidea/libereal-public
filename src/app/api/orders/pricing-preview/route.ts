import { NextRequest, NextResponse } from 'next/server';
import { requireActiveSession } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { AMBIGUOUS_PRODUCT_CATALOG_NUMBER, assertBrandDiscountPricesCurrent, CustomerUnavailableProductError, discountPricingFailure, getVerifiedInventoryError, resolveBrandPricingPolicy, verifyAndPriceItems } from '@/lib/pricing';
import { requiresBrandQuoteForProduct } from '@/lib/supplier-quote-policy';
import { explicitBrandDiscount } from '@/lib/discount-brand-catalog';
import { hasValidPromoPrice } from '@/lib/cart-promotions/matching';
import { calculateCheckoutSettlementAdjustments } from '@/lib/checkout-fees';
import { loadShippingItemsMetadata } from '@/lib/checkout-shipping-loader';
import { isThirdPartyPaymentMethod } from '@/data/payment-methods';
import { calculateOrderAmounts } from '@/lib/order-domain';
import { previewPointsRedeem } from '@/lib/points-checkout-service';
import { normalizePointsIntent } from '@/lib/points-checkout';
import {
  buildDualWalletAdjustments,
  buildDualWalletPreviewLines,
  buildDualWalletRevisionPoints,
  parseDualWalletCheckoutIntent,
  resolveCartPromoGroupIds,
  resolveCouponInScopeFlags,
  resolveUnifiedPromoGroupIds,
  toCustomerSafeDualWalletSummary,
  validateDualWalletPaymentCompatibility,
} from '@/lib/points-dual-wallet-checkout';
import { previewDualWalletCheckout } from '@/lib/points-dual-wallet-service';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';
import { computePromoAdjustments, hasExceededSelectionAddonQuota, hasMisbrandedEligibleAddonMain, validateAddonPromotionLines, validateGiftPromotionLines } from '@/lib/cart-promotions/service';
import type { CartLine } from '@/lib/cart-promotions/types';
import { buildCheckoutRevision } from '@/lib/checkout-revision';
import { customerVisiblePricingSnapshot } from '@/lib/commerce-records';
import { unifiedPromotionRuntimeEnabled } from '@/lib/unified-promotion-config';
import { buildCouponRule } from '@/lib/coupon-service';
import { formatCouponScopeLabel } from '@/lib/coupon-scope';
import { requireOrganizationPermission } from '@/lib/organization-service';
import type { Prisma } from '@prisma/client';
import type { VerifiedItem, PriceLookupItem, CouponPromotionPricingEvidence } from '@/lib/pricing';
import { createUnifiedPricingSnapshot, resolveUnifiedPricingIdentities, resolveUnifiedPricingSources, type BrandPolicyRow, type UnifiedPricingIdentity, type UnifiedPricingSnapshot, type UnifiedPricingUserRow } from '@/lib/unified-pricing-snapshot';
import type { CartPromotionPlan } from '@/lib/cart-promotions/cart-pricing-view';
import { allocateUnifiedBandsToSources } from '@/lib/unified-price-band-sources';
import { INVALID_PROMOTION_PREFERENCE, parsePromotionPreference, PROMOTION_PREFERENCE_UNAVAILABLE } from '@/lib/cart-promotions/promotion-preference';

type UnifiedPreviewDependencies = {
  ready: boolean;
  client: typeof prisma;
  createSnapshot: typeof createUnifiedPricingSnapshot;
  resolveIdentities: typeof resolveUnifiedPricingIdentities;
};

class PricingInventoryError extends Error {
  readonly code: 'UNIFIED_PRODUCT_OUT_OF_STOCK' | 'UNIFIED_INSUFFICIENT_STOCK';
  readonly catalogNumber: string;
  readonly productName: string;
  readonly stockQuantity: number | null;
  readonly requestedQuantity: number;

  constructor(params: {
    code: 'UNIFIED_PRODUCT_OUT_OF_STOCK' | 'UNIFIED_INSUFFICIENT_STOCK';
    catalogNumber: string;
    productName: string;
    stockQuantity: number | null;
    requestedQuantity: number;
  }) {
    super(params.code);
    this.name = 'PricingInventoryError';
    this.code = params.code;
    this.catalogNumber = params.catalogNumber;
    this.productName = params.productName;
    this.stockQuantity = params.stockQuantity;
    this.requestedQuantity = params.requestedQuantity;
  }
}

function unifiedCampaignOverlapsLegacyDiscounts(items: VerifiedItem[], discounts: Record<string, number>): boolean {
  return items.some((item, index) => Boolean((item as VerifiedItem & { unifiedOccupiedPromotionId?: string | null }).unifiedOccupiedPromotionId
    ?? item.selectedPromotionId) && (discounts[String(index)] ?? 0) > 0);
}

function promotionIdentityFor(snapshot: UnifiedPricingSnapshot, productId: string, variantId: string | null, promotionId: string | null) {
  if (promotionId && snapshot.evidence.promotions.some((promotion) => promotion.id === promotionId)) {
    return { state: 'restricted' as const, promotionId };
  }
  // Preserve static rule identity separately from database Promotion IDs.
  if (promotionId?.startsWith('legacy-cart:')) {
    const rule = snapshot.evidence.legacyCartPromotions.find((entry) => entry.id === promotionId);
    if (!rule) throw new Error('UNIFIED_PRICING_PROMOTION_INCOMPLETE');
    return { state: 'static' as const, ruleId: rule.id, versionHash: rule.versionHash };
  }
  const product = snapshot.evidence.products.find((item) => item.id === productId);
  const variant = product?.variants.find((item) => item && typeof item === 'object' && 'id' in item && item.id === variantId) as { promotionalPrice?: number | null } | undefined;
  const syntheticPrice = (product?.promotionalPrice ?? 0) > 0 || (variant?.promotionalPrice ?? 0) > 0;
  const activeBinding = snapshot.evidence.promotions.some((promotion) => promotion.status === 'active'
    && Date.parse(promotion.startsAt) <= Date.parse(snapshot.evidence.at)
    && Date.parse(promotion.endsAt) > Date.parse(snapshot.evidence.at)
    && promotion.bindings.some((binding) => binding.productId === productId
      && (binding.variantId === variantId || binding.variantId === null)));
  return !syntheticPrice && !activeBinding ? { state: 'knownnone' as const } : { state: 'unknown' as const };
}

function couponEvidenceFor(snapshot: UnifiedPricingSnapshot, productId: string, variantId: string | null, identity: ReturnType<typeof promotionIdentityFor>): CouponPromotionPricingEvidence {
  const product = snapshot.evidence.products.find((item) => item.id === productId)!;
  if (typeof product.price !== 'number' || !Number.isFinite(product.price)) throw new Error('UNIFIED_COUPON_EVIDENCE_UNSUPPORTED');
  const variant = product.variants.find((item) => item && typeof item === 'object' && 'id' in item && item.id === variantId) as { id: string; price: number | null; promotionalPrice: number | null; minimumSalePrice: number | null } | undefined;
  const links = product.promotionLinks as Array<{ id: string; productId: string; variantId: string | null; groupKey: string; promotionId: string }>;
  return {
    productId, variantId, pricedAt: snapshot.evidence.at, identity,
    product: { price: product.price, originalPrice: product.originalPrice, promotionalPrice: product.promotionalPrice, minimumSalePrice: product.minimumSalePrice },
    variant: variant ? { price: variant.price, promotionalPrice: variant.promotionalPrice, minimumSalePrice: variant.minimumSalePrice } : null,
    candidates: links.filter((link) => link.variantId === null || link.variantId === variantId).map((link) => {
      const promotion = snapshot.evidence.promotions.find((entry) => entry.id === link.promotionId);
      if (!promotion) throw new Error('UNIFIED_PRICING_PROMOTION_INCOMPLETE');
      return { bindingId: link.id, productId: link.productId, variantId: link.variantId, groupKey: link.groupKey,
        promotion: { id: promotion.id, type: promotion.type, value: promotion.value, ruleDefinition: promotion.ruleDefinition,
          ruleVersion: promotion.ruleVersion, status: promotion.status, startsAt: promotion.startsAt, endsAt: promotion.endsAt,
          priority: promotion.priority, exclusive: promotion.exclusive } };
    }).sort((a, b) => a.bindingId.localeCompare(b.bindingId)),
    ...(snapshot.evidence.referencePricePromotionId ? { referencePricePromotionId: snapshot.evidence.referencePricePromotionId,
      referencePriceEligible: variantId === null,
      referencePriceApplied: identity.state === 'restricted' && identity.promotionId === snapshot.evidence.referencePricePromotionId } : {}),
  };
}

async function unifiedVerifiedItems(
  client: typeof prisma,
  createSnapshot: typeof createUnifiedPricingSnapshot,
  resolveIdentities: typeof resolveUnifiedPricingIdentities,
  rawItems: PriceLookupItem[],
  userId: string,
  excludedPromotionIds?: string[],
  classifyMixedCart = false,
): Promise<{
  verifiedItems: VerifiedItem[];
  displayItems?: Array<Omit<VerifiedItem, 'unitPrice'> & { unitPrice: number | null }>;
  verifiedSubtotal: number;
  mismatchedCount: number;
  multiLinePromotionIds: Set<string>;
  spotIndices: number[];
  inquiryIndices: number[];
  alternativePlans?: CartPromotionPlan[];
  effectiveRawItems: PriceLookupItem[];
}> {
  const now = new Date();
  return client.$transaction(async (tx) => {
    const lookupLines = rawItems.map((item) => ({ productId: item.productId, catalogNumber: item.catalogNumber, variantId: item.variantId, brand: item.brand, quantity: item.quantity! }));
    const useFastSources = resolveIdentities === resolveUnifiedPricingIdentities;
    const resolvedSources = useFastSources
      ? await resolveUnifiedPricingSources(tx as Prisma.TransactionClient, lookupLines)
      : null;
    const identities: UnifiedPricingIdentity[] = resolvedSources
      ? resolvedSources.map(({ identity }) => identity)
      : (await resolveIdentities(tx as Prisma.TransactionClient, { lines: lookupLines })).items;

    let spotIndices = identities.map((_, index) => index);
    const inquirySet = new Set<number>();
    let uncertain: Set<string> | undefined;
    let preloadedUser: UnifiedPricingUserRow | null | undefined;
    let preloadedBrandRows: BrandPolicyRow[] | undefined;

    if (classifyMixedCart && resolvedSources) {
      const uniqueProducts = [...new Map(resolvedSources.map(({ product }) => [product.id, product])).values()];
      const brandIds = [...new Set(uniqueProducts.map((product) => product.brandRecordId).filter((id): id is string => Boolean(id)))];
      const brandNames = [...new Set(uniqueProducts.filter((product) => !product.brandRecordId && product.brand).map((product) => product.brand))];
      const [user, loadedBrandRows] = await Promise.all([
        userId && tx.user?.findUnique
          ? tx.user.findUnique({ where: { id: userId }, select: { tier: true, discountRate: true, brandDiscounts: true, isFrozen: true } }) as Promise<UnifiedPricingUserRow | null>
          : Promise.resolve(null),
        (brandIds.length || brandNames.length) && tx.brand?.findMany
          ? tx.brand.findMany({
            where: { OR: [...(brandIds.length ? [{ id: { in: brandIds } }] : []), ...(brandNames.length ? [{ name: { in: brandNames } }] : [])] },
            select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
          }) as Promise<BrandPolicyRow[]>
          : Promise.resolve<BrandPolicyRow[]>([]),
      ]);
      preloadedUser = userId && !tx.user?.findUnique ? undefined : user;
      const brandById = new Map(loadedBrandRows.map((row) => [row.id, row]));
      const brandByName = new Map(loadedBrandRows.map((row) => [row.name, row]));
      const brandRows: BrandPolicyRow[] = [...loadedBrandRows];
      const canBatchBrands = Boolean(tx.brand?.findMany);
      uncertain = new Set<string>();
      for (const [index, { identity: item, product, variant }] of resolvedSources.entries()) {
        const cataloguePrice = variant ? variant.originalPrice : product.originalPrice;
        const promo = variant ? variant.promotionalPrice : product.promotionalPrice;
        let brandPolicy: BrandPolicyRow | null = product.brandRecordId
          ? brandById.get(product.brandRecordId) ?? null
          : brandByName.get(product.brand) ?? null;
        if (!canBatchBrands && !brandPolicy) {
          const fetched = await resolveBrandPricingPolicy(tx as Prisma.TransactionClient, product);
          if (fetched) {
            const normalized: BrandPolicyRow = {
              id: fetched.id ?? (product.brandRecordId ?? product.brand),
              name: fetched.name ?? product.brand,
              isActive: fetched.isActive ?? true,
              defaultDiscountRate: fetched.defaultDiscountRate ?? null,
              supplierQuoteRequiredAbove: fetched.supplierQuoteRequiredAbove ?? null,
            };
            brandPolicy = normalized;
            brandById.set(normalized.id, normalized);
            brandByName.set(normalized.name, normalized);
            brandRows.push(normalized);
          }
        }
        const hasUnresolvedLegacyScalar = Boolean(
          brandPolicy?.defaultDiscountRate != null
          && user && !user.isFrozen && user.discountRate != null
          && explicitBrandDiscount(user.brandDiscounts, product.brand, product.subBrand, false) == null,
        );
        const requiresQuote = product.pricingMode === 'inquiry'
          || hasUnresolvedLegacyScalar
          || (brandPolicy !== null && requiresBrandQuoteForProduct(brandPolicy, cataloguePrice, promo));
        if (requiresQuote) { inquirySet.add(index); continue; }
        const base = variant ? variant.price : product.price;
        const hasBrandDefaultBase = Boolean(brandPolicy?.defaultDiscountRate != null && hasValidPromoPrice(cataloguePrice));
        const hasPromoFallback = !rawItems[index]?.promoMark && hasValidPromoPrice(promo);
        if (!hasValidPromoPrice(base) && !hasBrandDefaultBase && !hasPromoFallback) uncertain.add(item.id);
      }
      preloadedBrandRows = brandRows;
      spotIndices = identities.flatMap((_, index) => inquirySet.has(index) ? [] : [index]);
    }

    const runSnapshotForIndices = (indices: number[], optionalCoverage?: ReadonlySet<string>) =>
      createSnapshot(tx as Prisma.TransactionClient, {
        lines: indices.map((sourceIdx) => ({
          productId: identities[sourceIdx].productId,
          variantId: identities[sourceIdx].variantId,
          quantity: identities[sourceIdx].quantity,
          promoMark: rawItems[sourceIdx]?.promoMark ?? null,
        })),
        userId,
        now,
        ...(excludedPromotionIds ? { excludedPromotionIds } : {}),
        ...(classifyMixedCart ? { includeCartView: true } : {}),
        ...(optionalCoverage ? { optionalCoverage } : {}),
        ...(resolvedSources ? {
          preloaded: {
            resolvedSources: indices.map((sourceIdx) => resolvedSources[sourceIdx]),
            ...(preloadedUser !== undefined ? { user: preloadedUser } : {}),
            ...(preloadedBrandRows !== undefined ? { brandRows: preloadedBrandRows } : {}),
          },
        } : {}),
      });

    const checkAggregateStock = (indices: number[]) => {
      const grouped = new Map<string, {
        quantity: number;
        available: boolean;
        stockQuantity: number | null;
        catalogNumber: string;
        productName: string;
      }>();
      for (const sourceIdx of indices) {
        const identity = identities[sourceIdx];
        const entry = grouped.get(identity.id) ?? {
          quantity: 0,
          available: identity.available,
          stockQuantity: identity.stockQuantity,
          catalogNumber: identity.catalogNumber,
          productName: identity.name,
        };
        entry.quantity += identity.quantity;
        if (!Number.isSafeInteger(entry.quantity)) throw new Error('INVALID_QUANTITY');
        grouped.set(identity.id, entry);
      }
      for (const group of grouped.values()) {
        if (!group.available) {
          throw new PricingInventoryError({
            code: 'UNIFIED_PRODUCT_OUT_OF_STOCK',
            catalogNumber: group.catalogNumber,
            productName: group.productName,
            stockQuantity: group.stockQuantity,
            requestedQuantity: group.quantity,
          });
        }
        if (group.stockQuantity != null && group.stockQuantity >= 0 && group.stockQuantity < group.quantity) {
          throw new PricingInventoryError({
            code: 'UNIFIED_INSUFFICIENT_STOCK',
            catalogNumber: group.catalogNumber,
            productName: group.productName,
            stockQuantity: group.stockQuantity,
            requestedQuantity: group.quantity,
          });
        }
      }
    };
    if (!classifyMixedCart) checkAggregateStock(spotIndices);

    let snapshot = spotIndices.length ? await runSnapshotForIndices(spotIndices, uncertain) : null;
    if (classifyMixedCart && snapshot?.omittedSkuKeys?.length) {
      const omitted = new Set(snapshot.omittedSkuKeys);
      for (const index of spotIndices) {
        if (omitted.has(identities[index].id)) inquirySet.add(index);
      }
      spotIndices = spotIndices.filter((index) => !inquirySet.has(index));
      snapshot = spotIndices.length ? await runSnapshotForIndices(spotIndices) : null;
    }

    const inquiryIndices = [...inquirySet].sort((a, b) => a - b);
    if (!snapshot) {
      if (excludedPromotionIds?.length) throw new Error(PROMOTION_PREFERENCE_UNAVAILABLE);
      return {
        verifiedItems: [],
        displayItems: [],
        verifiedSubtotal: 0,
        mismatchedCount: 0,
        multiLinePromotionIds: new Set<string>(),
        spotIndices: [],
        inquiryIndices,
        alternativePlans: [],
        effectiveRawItems: [],
      };
    }

    const effectiveRawItems = spotIndices.map((idx) => rawItems[idx]);
    const effectiveIdentities = spotIndices.map((idx) => identities[idx]);
    const grouped = new Map<string, { productId: string; variantId: string | null; quantity: number; sourceIndexes: number[] }>();
    effectiveIdentities.forEach((identity, index) => {
      const entry = grouped.get(identity.id) ?? { productId: identity.productId, variantId: identity.variantId, quantity: 0, sourceIndexes: [] };
      entry.quantity += identity.quantity;
      if (!Number.isSafeInteger(entry.quantity)) throw new Error('INVALID_QUANTITY');
      entry.sourceIndexes.push(index);
      grouped.set(identity.id, entry);
    });
    if (classifyMixedCart) checkAggregateStock(spotIndices);
    const groups = [...grouped.entries()];
    const resultBySku = new Map(snapshot.pricing.lines.map((line) => [JSON.stringify([line.productId, line.variantId]), line]));
    const productById = new Map(snapshot.evidence.products.map((product) => [product.id, product]));
    const rows: Array<{ item: VerifiedItem & { sourceIndex: number }; sourceIndex: number }> = [];
    let verifiedSubtotalCents = BigInt(0);
    for (const [skuKey, group] of groups) {
      const result = resultBySku.get(skuKey);
      const sourceIdentity = effectiveIdentities[group.sourceIndexes[0]];
      if (!result || result.quantity !== group.quantity || !Number.isSafeInteger(result.totalAfterCents) || result.totalAfterCents < 0) throw new Error('INVALID_PROMOTION_PLAN');
      const product = productById.get(group.productId);
      if (!product) throw new Error('UNIFIED_PRICING_PRODUCT_NOT_FOUND');
      const ordinaryCents = snapshot.evidence.ordinaryUnitPricesCents[group.sourceIndexes[0]] ?? null;
      const nativePriceBands = (result as typeof result & { priceBands?: Array<{ quantity: number; unitCents: number; source: 'ordinary' | 'promotion'; sourceLineId?: string }> }).priceBands;
      const bands = nativePriceBands ?? (result.promotionId === null && ordinaryCents !== null
        && group.sourceIndexes.every((index) => snapshot.evidence.ordinaryUnitPricesCents[index] === ordinaryCents)
        && ordinaryCents * group.quantity === result.totalAfterCents
        ? [{ quantity: group.quantity, unitCents: ordinaryCents, source: 'ordinary' as const }]
        : null);
      if (!bands || bands.some((band) => !Number.isSafeInteger(band.quantity) || band.quantity <= 0
        || !Number.isSafeInteger(band.unitCents) || band.unitCents < 0
        || !['ordinary', 'promotion'].includes(band.source))) throw new Error('UNIFIED_PRICE_BANDS_UNSUPPORTED');
      const bandsQuantity = bands.reduce((sum, band) => sum + BigInt(band.quantity), BigInt(0));
      const bandsTotalCents = bands.reduce((sum, band) => sum + BigInt(band.quantity) * BigInt(band.unitCents), BigInt(0));
      if (bandsQuantity !== BigInt(group.quantity)
        || bandsTotalCents !== BigInt(result.totalAfterCents) || bandsTotalCents > BigInt(Number.MAX_SAFE_INTEGER)
        || bands.some((band) => band.source === 'promotion' && !result.promotionId)) {
        throw new Error('UNIFIED_PRICE_BANDS_UNSUPPORTED');
      }
      verifiedSubtotalCents += bandsTotalCents;
      if (verifiedSubtotalCents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_PROMOTION_AMOUNT');
      const allocations = allocateUnifiedBandsToSources(bands, group.sourceIndexes.map((sourceIndex) => {
        const mark = effectiveRawItems[sourceIndex]?.promoMark;
        return { sourceIndex, quantity: effectiveIdentities[sourceIndex].quantity,
          semantics: JSON.stringify([effectiveIdentities[sourceIndex].id, snapshot.evidence.ordinaryUnitPricesCents[sourceIndex] ?? null,
            mark?.ruleId ?? null, mark?.price ?? null, effectiveRawItems[sourceIndex]?.unit ?? null]) };
      }));
      for (const { sourceIndex, band, quantity } of allocations) {
          const unitPrice = band.unitCents / 100;
          const rowTotalCents = BigInt(band.unitCents) * BigInt(quantity);
          if (rowTotalCents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_PROMOTION_AMOUNT');
          const bandPromotionId = band.source === 'promotion' ? result.promotionId : null;
          const identityPromotionId = result.occupiedPromotionId?.startsWith('legacy-cart:') ? result.occupiedPromotionId : bandPromotionId;
          const selectedIdentity = promotionIdentityFor(snapshot, group.productId, group.variantId, identityPromotionId);
          const evidence = couponEvidenceFor(snapshot, group.productId, group.variantId, selectedIdentity);
          rows.push({ sourceIndex, item: {
            productId: sourceIdentity.productId, catalogNumber: sourceIdentity.catalogNumber, brand: sourceIdentity.brand,
            name: sourceIdentity.name, unitPrice,
            baseUnitPrice: snapshot.evidence.ordinaryUnitPricesCents[sourceIndex] == null ? undefined : snapshot.evidence.ordinaryUnitPricesCents[sourceIndex]! / 100,
            quantity, lineTotal: Number(rowTotalCents) / 100, priceMismatch: false, source: 'db',
            variantId: sourceIdentity.variantId, spec: sourceIdentity.spec, unit: effectiveRawItems[sourceIndex]?.unit ?? null,
            category: sourceIdentity.category, subcategory: sourceIdentity.subcategory, selectedPromotionId: bandPromotionId,
            unifiedOccupiedPromotionId: result.occupiedPromotionId,
            promotionIdentity: selectedIdentity, promotionPricingEvidence: evidence, pricingAt: snapshot.evidence.at,
            referencePriceEligible: Boolean(snapshot.evidence.referencePricePromotionId && group.variantId === null),
            referencePriceApplied: Boolean(snapshot.evidence.referencePricePromotionId && selectedIdentity.state === 'restricted' && selectedIdentity.promotionId === snapshot.evidence.referencePricePromotionId),
            delisted: sourceIdentity.deletedAt !== null, available: sourceIdentity.available, leadTime: sourceIdentity.leadTime,
            stockQuantity: sourceIdentity.stockQuantity,
            sourceIndex,
            pricingSnapshot: JSON.stringify({ calculatedAt: snapshot.evidence.at, finalPrice: unitPrice,
              appliedSource: bandPromotionId ? `promotion:${bandPromotionId}` : 'unified_ordinary_price',
              unifiedPricingEvidenceHash: snapshot.evidenceHash, unifiedLineTotalCents: result.totalAfterCents,
              couponPromotionIdentity: selectedIdentity, couponPromotionPricingEvidence: evidence,
              referencePricePromotionId: snapshot.evidence.referencePricePromotionId, referencePriceApplied: evidence.referencePriceApplied,
              referencePriceEligible: evidence.referencePriceEligible }),
          } });
      }
    }
    rows.sort((a, b) => a.sourceIndex - b.sourceIndex || b.item.unitPrice - a.item.unitPrice);
    await assertBrandDiscountPricesCurrent(tx, rows.map((entry) => entry.item), { userId });
    const displayItems = effectiveIdentities.map((identity, sourceIndex) => {
      const sourceRows = rows.filter((entry) => entry.sourceIndex === sourceIndex).map((entry) => entry.item);
      const lineTotalCents = sourceRows.reduce((sum, item) => sum + BigInt(Math.round(item.lineTotal * 100)), BigInt(0));
      const lineTotal = Number(lineTotalCents) / 100;
      const distinctPrices = new Set(sourceRows.map((item) => item.unitPrice));
      return { ...sourceRows[0], quantity: identity.quantity, unitPrice: distinctPrices.size === 1 ? sourceRows[0].unitPrice : null, lineTotal };
    });
    const multiLinePromotionIds = new Set<string>();
    for (const promotion of snapshot.evidence.promotions) {
      let multiGroup = false;
      try {
        const def = typeof promotion.ruleDefinition === 'string'
          ? JSON.parse(promotion.ruleDefinition) as { groups?: unknown[] }
          : (promotion.ruleDefinition as { groups?: unknown[] } | null);
        if (Array.isArray(def?.groups) && def.groups.length > 1) multiGroup = true;
      } catch { /* ignore malformed ruleDefinition */ }
      if (multiGroup || ['bundle', 'gift', 'addon', 'buy_n_get_m'].includes(promotion.type)) {
        multiLinePromotionIds.add(promotion.id);
      }
    }
    for (const rule of snapshot.evidence.legacyCartPromotions ?? []) {
      if (['gift', 'addon', 'bundle', 'buy_n_get_m'].includes(rule.type)) {
        multiLinePromotionIds.add(rule.id);
      }
    }
    return {
      verifiedItems: rows.map((entry) => entry.item),
      displayItems,
      verifiedSubtotal: Number(verifiedSubtotalCents) / 100,
      mismatchedCount: 0,
      multiLinePromotionIds,
      spotIndices,
      inquiryIndices,
      alternativePlans: snapshot.cartView?.alternativePlans ?? [],
      effectiveRawItems,
    };
  });
}

async function post(req: NextRequest, dependencies: UnifiedPreviewDependencies) {
  const activeUser = await requireActiveSession();
  if (activeUser instanceof NextResponse) return activeUser;
  const session = { user: activeUser };

  let body: {
    items?: unknown;
    paymentMethod?: string;
    addressId?: unknown;
    addressText?: unknown;
    personalPoints?: unknown;
    groupPoints?: unknown;
    groupId?: unknown;
    pointsMode?: unknown;
    requestedRebatePoints?: unknown;
    requestedCashWalletCents?: unknown;
    walletSource?: unknown;
    useGroupWallets?: unknown;
    organizationId?: unknown;
    couponCode?: unknown;
    promotionPreference?: unknown;
    classifyMixedCart?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
  }

  try {
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: 'items must be a non-empty array' }, { status: 400 });
    }
    const promotionPreference = parsePromotionPreference(body.promotionPreference);
    if (promotionPreference && !dependencies.ready) throw new Error('PROMOTION_UNIFIED_RUNTIME_REQUIRED');
    if (body.organizationId !== undefined && body.organizationId !== null && body.organizationId !== '') {
      if (typeof body.organizationId !== 'string') return NextResponse.json({ error: '组织信息无效' }, { status: 400 });
      try {
        await requireOrganizationPermission(session.user.id as string, body.organizationId, 'organization.pricing.read');
      } catch {
        return NextResponse.json({ error: '组织价格查看权限不足' }, { status: 403 });
      }
    }

    const classifyMixedCart = body.classifyMixedCart === true;
    const priced = dependencies.ready
      ? await unifiedVerifiedItems(dependencies.client, dependencies.createSnapshot, dependencies.resolveIdentities,
        body.items as PriceLookupItem[], session.user.id as string, promotionPreference?.excludedPromotionIds, classifyMixedCart)
      : await verifyAndPriceItems(body.items, { userId: session.user.id as string, allowClientFallback: false, strictQuantity: true, requireCatalogAvailability: true });

    const mixedMeta = classifyMixedCart && 'spotIndices' in priced && Array.isArray(priced.spotIndices) && 'inquiryIndices' in priced && Array.isArray(priced.inquiryIndices)
      ? {
        spotIndices: priced.spotIndices as number[],
        inquiryIndices: priced.inquiryIndices as number[],
        alternativePlans: 'alternativePlans' in priced && Array.isArray(priced.alternativePlans) ? priced.alternativePlans as CartPromotionPlan[] : [],
      }
      : null;

    if (mixedMeta && mixedMeta.spotIndices.length === 0) {
      return NextResponse.json({
        subtotal: 0,
        promotionDiscount: 0,
        promotionAdjustments: [],
        adjustmentTotal: 0,
        adjustments: [],
        shipping: null,
        coupon: null,
        couponError: null,
        couponScopeLabel: null,
        totalBeforePoints: 0,
        points: null,
        total: 0,
        checkoutRevision: '',
        items: [],
        spotIndices: [],
        inquiryIndices: mixedMeta.inquiryIndices,
        alternativePlans: [],
      });
    }

    const unavailableItem = priced.verifiedItems.find((item) => getVerifiedInventoryError(item));
    if (unavailableItem) {
      const inventoryError = getVerifiedInventoryError(unavailableItem);
      const label = unavailableItem.catalogNumber
        ? `${unavailableItem.catalogNumber}${unavailableItem.name ? `（${unavailableItem.name}）` : ''}`
        : unavailableItem.name || '所选商品';
      return NextResponse.json({
        error: inventoryError === 'INSUFFICIENT_STOCK'
          ? `${label}库存不足${unavailableItem.stockQuantity != null && unavailableItem.stockQuantity >= 0 ? `：当前库存 ${unavailableItem.stockQuantity}，已选 ${unavailableItem.quantity}` : ''}，请返回购物车调整数量后重试`
          : `${label}当前缺货，请返回购物车移除后重试`,
        code: inventoryError,
        catalogNumber: unavailableItem.catalogNumber,
        ...(inventoryError === 'INSUFFICIENT_STOCK' ? { stockQuantity: unavailableItem.stockQuantity, requestedQuantity: unavailableItem.quantity } : {}),
      }, { status: 409 });
    }

    // 购物车活动评估（与 /api/orders 同源），优惠金额并入调整、平台费按优惠后成交价计算
    const effectiveRawItems = ('effectiveRawItems' in priced ? priced.effectiveRawItems : body.items) as Array<{ brand?: string | null; promoMark?: { ruleId: string; price?: number } | null }>;
    const sourceIndices = (priced.verifiedItems as Array<VerifiedItem & { sourceIndex?: number }>).map((item, index) => item.sourceIndex ?? index);
    const promoLines: CartLine[] = priced.verifiedItems.map((vi, idx) => {
      const raw = effectiveRawItems[sourceIndices[idx]];
      return {
        product: {
          id: vi.productId ?? '',
          variantId: vi.variantId || undefined,
          selectedPromotionId: vi.selectedPromotionId ?? null,
          promotionIdentity: vi.promotionIdentity ?? { state: 'unknown' },
          promotionPricingEvidence: vi.promotionPricingEvidence,
          brand: vi.brand ?? raw?.brand ?? '',
          catalogNumber: vi.catalogNumber ?? '',
          name: vi.name ?? '',
          price: vi.unitPrice,
          spec: vi.spec ?? null,
          serverVerified: vi.source === 'db',
          category: vi.category ?? undefined,
          subcategory: vi.subcategory ?? undefined,
          delisted: vi.delisted === true,
        },
        quantity: vi.quantity,
        isQuickOrder: false,
        promoMark: raw?.promoMark ?? null,
      };
    });

    const promoComputation = dependencies.ready
      ? { evals: [], adjustments: [], discountTotal: 0, lineDiscounts: {}, linePromotionLabels: {}, issues: [] }
      : computePromoAdjustments(promoLines, new Date());
    if (dependencies.ready && unifiedCampaignOverlapsLegacyDiscounts(priced.verifiedItems, promoComputation.lineDiscounts)) {
      return NextResponse.json({ error: '促销规则存在重复优惠，请刷新后重新确认', code: 'UNIFIED_LEGACY_PROMOTION_OVERLAP' }, { status: 409 });
    }
    if (!dependencies.ready) {
    const addonValidationError = validateAddonPromotionLines(promoLines, promoComputation.evals);
    if (hasMisbrandedEligibleAddonMain(promoLines, promoComputation.evals)) {
      return NextResponse.json({ error: '换购商品不符合活动范围，请刷新购物车后再试' }, { status: 400 });
    }
    const exceededOptionSelectionQuota = hasExceededSelectionAddonQuota(promoLines, promoComputation.evals);
    if (addonValidationError && (exceededOptionSelectionQuota || !['ADDON_NOT_TRIGGERED', 'ADDON_QUOTA_EXCEEDED'].includes(addonValidationError))) {
      const messages: Record<typeof addonValidationError, string> = {
        PROMOTION_NOT_FOUND: '促销活动不存在或已结束，请刷新购物车后再试',
        ADDON_NOT_TRIGGERED: '主品数量未达到换购门槛，请核对购物车',
        ADDON_QUOTA_EXCEEDED: '换购额度不足，请核对主品数量',
        ADDON_PRODUCT_INVALID: '换购商品不符合活动范围，请刷新购物车后再试',
        ADDON_PRICE_INVALID: '换购价格校验失败，请刷新后重试',
      };
      return NextResponse.json({ error: messages[addonValidationError] }, { status: 400 });
    }
    const giftValidationError = validateGiftPromotionLines(promoLines, promoComputation.evals);
    if (giftValidationError) {
      return NextResponse.json({ error: '赠品促销资格无效，请刷新购物车后再试', code: giftValidationError }, { status: 400 });
    }
    }
    const { adjustments: promoAdjustments, discountTotal: promoDiscountTotal } = promoComputation;

    // ── 优惠券（落地 5）：满减/无门槛券，服务端重新评估（防前端改价）──
    let couponAdjustment: { type: string; label: string; amount: number; reason: string | null; scopeLabel: string } | null = null;
    let couponRuleConfig: import('@/lib/cart-promotions/types').CouponRuleConfig | undefined;
    let couponError: string | null = null;
    let couponScopeLabel: string | null = null;
    const couponCode = typeof body.couponCode === 'string' && body.couponCode.trim() ? body.couponCode.trim() : '';
    if (couponCode) {
      const rule = await buildCouponRule(couponCode);
      if (!rule) {
        couponError = '优惠券不存在或不可用';
      } else {
        couponRuleConfig = rule.config;
        couponScopeLabel = formatCouponScopeLabel(rule.config.scope ?? { type: 'all' });
        // 券门槛基于范围内商品小计（不含券本身优惠，已下架商品不计入）
        const couponEval = promoComputation.evals.find(
          (e) => e.rule.id === `coupon:${couponCode}`,
        );
        // 若引擎未评估（如未注入规则），手动评估：校验授权/门槛后计算
        const evalResult = couponEval
          ?? (await import('@/lib/cart-promotions/engine')).promotionEngine.evaluateAll(
            promoLines,
            [rule.config],
            new Date(),
          )[0];
        if (evalResult?.triggered && evalResult.adjustments[0]) {
          couponAdjustment = {
            type: 'coupon',
            label: rule.config.name,
            amount: -evalResult.adjustments[0].amount,
            reason: `券码 ${couponCode}${rule.config.stackable ? '（可叠加）' : ''} · ${couponScopeLabel}`,
            scopeLabel: couponScopeLabel,
          };
        } else if (evalResult?.details && typeof evalResult.details.couponAmount === 'number' && evalResult.details.couponAmount === 0) {
          // 门槛不足/待授权等：透出具体原因
          couponError = evalResult.summary.replace(/^.*?：/, '');
        } else {
          couponError = '优惠券暂不可用';
        }
      }
    }

    const promoDiscountTotalWithCoupon = promoDiscountTotal + (couponAdjustment ? -couponAdjustment.amount : 0);
    const netMerchandise = Math.max(0, Math.round((priced.verifiedSubtotal - promoDiscountTotalWithCoupon + Number.EPSILON) * 100) / 100);
    let resolvedAddressText = typeof body.addressText === 'string' ? body.addressText.trim() : '';
    if (typeof body.addressId === 'string' && body.addressId.trim() && prisma.address?.findFirst) {
      const savedAddress = await prisma.address.findFirst({
        where: { id: body.addressId.trim(), userId: session.user.id as string },
        select: { address: true },
      }).catch(() => null);
      if (savedAddress?.address) resolvedAddressText = savedAddress.address;
    }
    const shippingItems = await loadShippingItemsMetadata(
      dependencies.client,
      priced.verifiedItems.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        name: item.name,
        spec: item.spec,
        salesUnit: item.unit,
        category: item.category,
        subcategory: item.subcategory,
        storageTemp: item.storageTemp,
        shippingWeightKg: item.shippingWeightKg,
        packageType: item.packageType,
      })),
    );
    const checkoutSettlement = calculateCheckoutSettlementAdjustments({
      netMerchandise,
      isThirdPartyPayment: isThirdPartyPaymentMethod(body.paymentMethod || ''),
      addressText: resolvedAddressText,
      items: shippingItems,
    });
    const adjustments = checkoutSettlement.adjustments;
    const allAdjustments = [
      ...adjustments,
      ...promoAdjustments,
      ...(couponAdjustment ? [couponAdjustment] : []),
    ];
    const amounts = calculateOrderAmounts(
      priced.verifiedItems.map((item) => ({ unitPrice: item.unitPrice, quantity: item.quantity })),
      allAdjustments,
    );

    const dualIntent = parseDualWalletCheckoutIntent(body);
    if (!dualIntent.ok) {
      return NextResponse.json({ error: dualIntent.error }, { status: 400 });
    }

    let pointsBreakdown = null;
    let dualWalletSummary: ReturnType<typeof toCustomerSafeDualWalletSummary> | null = null;
    let pointsRevisionValue: { personalPoints: number; groupPoints: number; pointsDiscount: number } | null = null;
    let pointsAdjustments: Array<{ type: string; amount: number; label?: string; reason?: string | null }> = [];
    let payable = amounts.total;

    if (dualIntent.mode === 'dual_wallet') {
      const paymentCompat = validateDualWalletPaymentCompatibility(body.paymentMethod, dualIntent.requestedCashWalletCents);
      if (!paymentCompat.ok) {
        return NextResponse.json({ error: paymentCompat.error, code: paymentCompat.code }, { status: 400 });
      }
      const multiLinePromotionIds = 'multiLinePromotionIds' in priced
        ? (priced.multiLinePromotionIds as Set<string>)
        : undefined;
      const promoGroupIds = dependencies.ready
        ? resolveUnifiedPromoGroupIds(priced.verifiedItems, promoLines, multiLinePromotionIds)
        : resolveCartPromoGroupIds(promoLines, promoComputation.evals);
      const couponInScope = couponAdjustment ? resolveCouponInScopeFlags(promoLines, couponRuleConfig) : undefined;
      const dualLines = buildDualWalletPreviewLines({
        items: priced.verifiedItems,
        lineDiscounts: promoComputation.lineDiscounts,
        promoGroupIds,
        couponDiscountYuan: couponAdjustment ? -couponAdjustment.amount : 0,
        couponInScope,
      });
      const preview = await previewDualWalletCheckout(prisma, {
        userId: session.user.id as string,
        policy: getActivePointsTierPolicy(),
        lines: dualLines,
        requestedRebatePoints: dualIntent.requestedRebatePoints,
        requestedCashWalletCents: dualIntent.requestedCashWalletCents,
        walletSource: dualIntent.walletSource,
        useGroupWallets: dualIntent.useGroupWallets,
      });
      if (!preview.ok) {
        return NextResponse.json({ error: preview.error }, { status: 400 });
      }
      dualWalletSummary = toCustomerSafeDualWalletSummary(preview.allocation);
      pointsAdjustments = buildDualWalletAdjustments(preview.allocation);
      pointsRevisionValue = buildDualWalletRevisionPoints(preview.allocation);
      payable = Math.max(
        0,
        Math.round(
          amounts.total * 100
          - preview.allocation.totals.redeemedRebatePoints
          - preview.allocation.totals.cashWalletCentsUsed,
        ) / 100,
      );
    } else {
      const intent = normalizePointsIntent({
        personalPoints: body.personalPoints,
        groupPoints: body.groupPoints,
        groupId: body.groupId,
      });

      if (intent.personalPoints > 0 || intent.groupPoints > 0) {
        const preview = await previewPointsRedeem(prisma, session.user.id as string, amounts.total, intent);
        if (!preview.ok) {
          return NextResponse.json({ error: preview.error }, { status: 400 });
        }
        pointsBreakdown = preview.breakdown;
      }

      if (pointsBreakdown && pointsBreakdown.pointsDiscount > 0) {
        pointsAdjustments = [{ type: 'points_redeem', amount: -pointsBreakdown.pointsDiscount }];
      }
      pointsRevisionValue = pointsBreakdown;
      payable = pointsBreakdown?.payableAfterPoints ?? amounts.total;
    }

    const previewAdjustments = [...allAdjustments, ...pointsAdjustments];
    const previewDisplayItems = (priced as typeof priced & {
      displayItems?: Array<Omit<VerifiedItem, 'unitPrice'> & { unitPrice: number | null }>;
    }).displayItems;

    return NextResponse.json({
      subtotal: amounts.subtotal,
      promotionDiscount: promoDiscountTotal,
      promotionAdjustments: promoAdjustments,
      adjustmentTotal: amounts.adjustmentTotal,
      // Keep cart-promotion adjustments in the preview so checkout can explain
      // the authoritative total without recomputing discounts in the browser.
      adjustments: previewAdjustments,
      shipping: checkoutSettlement.shipping,
      coupon: couponAdjustment,
      couponError,
      couponScopeLabel,
      totalBeforePoints: amounts.total,
      points: pointsBreakdown,
      ...(dualWalletSummary ? { dualWallet: dualWalletSummary } : {}),
      ...(mixedMeta ? {
        spotIndices: mixedMeta.spotIndices,
        inquiryIndices: mixedMeta.inquiryIndices,
        alternativePlans: mixedMeta.alternativePlans ?? [],
      } : {}),
      total: payable,
      checkoutRevision: buildCheckoutRevision({ items: priced.verifiedItems, adjustments: previewAdjustments, total: payable, points: pointsRevisionValue }),
      items: (previewDisplayItems ?? priced.verifiedItems).map((item, sourceIndex) => {
        const rowIndexes = sourceIndices.map((lineSourceIndex, rowIndex) => lineSourceIndex === sourceIndex ? rowIndex : -1).filter((rowIndex) => rowIndex >= 0);
        const promotionDiscount = rowIndexes.reduce((sum, rowIndex) => sum + (promoComputation.lineDiscounts[String(rowIndex)] ?? 0), 0);
        const promotionLabels = [...new Set(rowIndexes.flatMap((rowIndex) => promoComputation.linePromotionLabels[String(rowIndex)] ?? []))];
        const sourceRows = rowIndexes.map((rowIndex) => priced.verifiedItems[rowIndex]);
        const hasComparableBase = dependencies.ready && sourceRows.some((row) => row.selectedPromotionId)
          && sourceRows.every((row) => typeof row.baseUnitPrice === 'number' && row.baseUnitPrice > 0);
        const includedPromotionDiscount = hasComparableBase ? Math.max(0, Math.round(sourceRows.reduce((sum, row) =>
          sum + (row.baseUnitPrice! - row.unitPrice) * row.quantity * 100, 0)) / 100) : 0;
        const originalUnitPrice = hasComparableBase && sourceRows.every((row) => row.baseUnitPrice === sourceRows[0].baseUnitPrice)
          ? sourceRows[0].baseUnitPrice : null;
        const priceTiers = rowIndexes.map((rowIndex) => priced.verifiedItems[rowIndex]).reduce<Array<{ unitPrice: number; quantity: number }>>((tiers, line) => {
          const existing = tiers.find((tier) => tier.unitPrice === line.unitPrice);
          if (existing) existing.quantity += line.quantity;
          else tiers.push({ unitPrice: line.unitPrice, quantity: line.quantity });
          return tiers;
        }, []);
        return {
          productId: item.productId, catalogNumber: item.catalogNumber, unitPrice: item.unitPrice,
          ...(previewDisplayItems ? { priceTiers } : {}),
          quantity: item.quantity, lineTotal: item.lineTotal,
          finalUnitPrice: item.unitPrice == null ? null : item.unitPrice - promotionDiscount / Math.max(1, item.quantity),
          finalLineTotal: item.lineTotal - promotionDiscount, promotionDiscount, promotionLabels,
          ...(dependencies.ready ? { includedPromotionDiscount, originalUnitPrice } : {}),
          available: item.available, leadTime: item.leadTime, stockQuantity: item.stockQuantity,
          pricingSnapshot: customerVisiblePricingSnapshot(item.pricingSnapshot),
        };
      }),
    });
  } catch (error) {
    const discountError = discountPricingFailure(error);
    if (discountError) return NextResponse.json({ error: discountError }, { status: 409 });
    if (error instanceof CustomerUnavailableProductError) {
      return NextResponse.json(
        {
          error: error.isHazardous ? error.customerMessage : `${error.productName} 或所选规格当前不可购买`,
          catalogNumber: error.catalogNumber,
          ...(error.isHazardous ? { code: 'HAZARDOUS_PRODUCT_UNAVAILABLE' } : {}),
        },
        { status: 400 },
      );
    }
    const message = error instanceof Error ? error.message : '';
    if (message === 'HAZARDOUS_PRODUCT_UNAVAILABLE') {
      return NextResponse.json({ error: '该产品无法订购，请联系客服', code: 'HAZARDOUS_PRODUCT_UNAVAILABLE' }, { status: 400 });
    }
    if (message === INVALID_PROMOTION_PREFERENCE) return NextResponse.json({ error: '优惠方案格式无效', code: message }, { status: 400 });
    if (message === PROMOTION_PREFERENCE_UNAVAILABLE) return NextResponse.json({ error: '所选优惠方案已不可用，请刷新后重新选择', code: message }, { status: 409 });
    if (message === 'PROMOTION_UNIFIED_RUNTIME_REQUIRED') return NextResponse.json({ error: '促销定价暂不可用，请稍后重试', code: message }, { status: 503 });
    if (message === 'UNIFIED_PROMO_MARK_UNSUPPORTED' || message === 'UNIFIED_PROMO_MARK_INVALID' || message === 'UNIFIED_REFERENCE_PRICE_PRICING_UNSUPPORTED'
      || message === 'UNIFIED_REFERENCE_PRICE_CONFIG_INVALID' || message === 'UNIFIED_PRICE_BANDS_UNSUPPORTED'
      || message === 'UNIFIED_COUPON_EVIDENCE_UNSUPPORTED' || message === 'REFERENCE_PRICE_PROMOTION_INVALID'
      || message === 'PROMOTION_ENUMERATION_LIMIT' || message === 'PROMOTION_SOLVER_LIMIT'
      || message === 'UNIFIED_PROMOTION_ID_COLLISION' || message.startsWith('UNIFIED_STATIC_')
      || message.startsWith('ADDON_') || message.startsWith('GIFT_')) {
      return NextResponse.json({ error: '当前促销组合需要重新确认', code: message }, { status: 409 });
    }
    if (message === 'PROMOTION_PRICE_COVERAGE_REQUIRED') return NextResponse.json({ error: '部分商品没有可用价格，请询价或重新确认促销', code: message }, { status: 409 });
    if (error instanceof PricingInventoryError) {
      const label = error.catalogNumber
        ? `${error.catalogNumber}${error.productName ? `（${error.productName}）` : ''}`
        : error.productName || '所选商品';
      if (error.code === 'UNIFIED_INSUFFICIENT_STOCK') {
        return NextResponse.json({
          error: `${label}库存不足：当前库存 ${error.stockQuantity}，已选 ${error.requestedQuantity}，请返回购物车调整数量后重试`,
          code: 'INSUFFICIENT_STOCK',
          catalogNumber: error.catalogNumber,
          stockQuantity: error.stockQuantity,
          requestedQuantity: error.requestedQuantity,
        }, { status: 409 });
      }
      return NextResponse.json({
        error: `${label}当前缺货，请返回购物车移除后重试`,
        code: 'PRODUCT_OUT_OF_STOCK',
        catalogNumber: error.catalogNumber,
      }, { status: 409 });
    }
    if (message === 'UNIFIED_INSUFFICIENT_STOCK') return NextResponse.json({ error: '库存不足，请刷新购物车后重试', code: 'INSUFFICIENT_STOCK' }, { status: 409 });
    if (message === 'UNIFIED_PRODUCT_OUT_OF_STOCK') return NextResponse.json({ error: '商品当前缺货，请刷新购物车后重试', code: 'PRODUCT_OUT_OF_STOCK' }, { status: 409 });
    if (message === 'PRODUCT_REQUIRES_INQUIRY' || message === 'INVALID_FALLBACK_PRICE' || message === 'CLIENT_FALLBACK_FORBIDDEN' || message === 'INVALID_QUANTITY' || message === 'INVALID_ITEM_QUANTITY' || message === 'PRODUCT_VARIANT_NOT_FOUND' || message === 'PRODUCT_VARIANT_MISMATCH' || message === 'PRODUCT_CATALOG_MISMATCH' || message === 'PRODUCT_BRAND_MISMATCH' || message === AMBIGUOUS_PRODUCT_CATALOG_NUMBER) {
      return NextResponse.json({ error: '部分商品价格需要重新确认' }, { status: 400 });
    }
    console.error('[orders/pricing-preview POST] error:', error);
    return NextResponse.json({ error: '价格计算失败' }, { status: 500 });
  }
}

const productionPost = (req: NextRequest) => post(req, { ready: unifiedPromotionRuntimeEnabled(), client: prisma,
  createSnapshot: createUnifiedPricingSnapshot, resolveIdentities: resolveUnifiedPricingIdentities });
export const POST = Object.assign(productionPost, {
  forTest: (req: NextRequest, dependencies: Omit<UnifiedPreviewDependencies, 'ready'>) => post(req, { ...dependencies, ready: true }),
});
