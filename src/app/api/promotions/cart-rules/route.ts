import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import {
  activePromotionIdsForProducts,
  legacyPromotionDefinition,
  resolveUnifiedPricingSources,
  type BrandPolicyRow,
  type ResolvedUnifiedPricingSource,
  type UnifiedPricingClient,
  type UnifiedPricingRequestLine,
} from '@/lib/unified-pricing-snapshot';
import {
  parsePromotionDefinition,
  type PromotionDefinition,
  type PromotionSkuBinding,
} from '@/data/promotion-foundation';
import { requiresBrandQuoteForProduct, requiresWrittenSupplierQuote } from '@/lib/supplier-quote-policy';
import { optionalCatalogReferenceCents } from '@/lib/promotion-catalog-pricing';
import { hasValidPromoPrice, matchesCatalogRule } from '@/lib/cart-promotions/matching';
import { PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import { catalogOfferTargetCents } from '@/lib/cart-promotions/strategies/stack-discount';
import type { StackDiscountRuleConfig } from '@/lib/cart-promotions/types';
import { promotionError } from '@/lib/promotion-repository';

export type CartRuleSkuMeta = {
  inputIndex: number;
  skuKey: string;
  productId: string | null;
  variantId: string | null;
  catalogNumber: string | null;
  brand: string | null;
  pricingStatus: 'priced' | 'inquiry' | 'unavailable';
  /** Public reference unit price in cents (no member-specific discount, brand discount, or price floor). */
  publicUnitPriceCents: number | null;
  /** Public catalog reference price in cents, included when valid for public catalog-percentage rules. */
  catalogReferenceCents: number | null;
  inStock: boolean;
  stockQuantity: number | null;
  reason?: string;
};

export type CartRuleCampaign = {
  id: string;
  name: string;
  version: number;
  priority: number;
  exclusive: boolean;
  startsAt: string;
  endsAt: string;
  definition: PromotionDefinition;
  /** Bindings relevant to this cart plus at most one placeholder witness per absent groupKey. */
  bindings: PromotionSkuBinding[];
  /** True when the original DB promotion had no ruleDefinition (legacy direct-price campaign). */
  isLegacy?: boolean;
};

export type CartRulePack = {
  fetchedAt: string;
  skus: CartRuleSkuMeta[];
  campaigns: CartRuleCampaign[];
  staticCatalogOfferTargets?: Record<string, Record<string, number>>;
};

type CartRulesDependencies = {
  client: UnifiedPricingClient;
  now?: () => Date;
};

function toCents(price: number): number | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  const value = Math.round((price + Number.EPSILON) * 100);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function referencePricePromotionId(): string | null {
  const raw = process.env.REFERENCE_PRICE_PROMOTION_CONFIG;
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const config = value as Record<string, unknown>;
    return typeof config.promotionId === 'string' && config.promotionId.trim() ? config.promotionId.trim() : null;
  } catch {
    return null;
  }
}

function errorToReason(code: string): string {
  switch (code) {
    case 'HAZARDOUS_PRODUCT_UNAVAILABLE':
      return '该商品属于管制或危化品，暂不支持在线选购';
    case 'PRODUCT_VARIANT_NOT_FOUND':
    case 'PRODUCT_VARIANT_MISMATCH':
    case 'PRODUCT_CATALOG_MISMATCH':
    case 'PRODUCT_BRAND_MISMATCH':
    case 'UNIFIED_PRICING_PRODUCT_NOT_FOUND':
    case 'AMBIGUOUS_PRODUCT_CATALOG_NUMBER':
      return '该商品或规格信息已更新，请移除后重新添加';
    default:
      return '该商品当前暂不可购买';
  }
}

function publicReferenceUnitCents(
  source: ResolvedUnifiedPricingSource,
): number | null {
  const { product, variant } = source;
  const base = variant ? variant.price : product.price;
  const promo = variant ? variant.promotionalPrice : product.promotionalPrice;
  const baseCents = hasValidPromoPrice(base) ? toCents(base) : null;
  const promoCents = hasValidPromoPrice(promo) ? toCents(promo) : null;
  if (baseCents !== null && promoCents !== null) return Math.min(baseCents, promoCents);
  return baseCents ?? promoCents;
}

const WITNESS_PREFIX = '__cart_rule_witness__:';

async function resolveItemSourcesResilient(
  client: UnifiedPricingClient,
  lines: UnifiedPricingRequestLine[],
): Promise<Array<{ ok: true; source: ResolvedUnifiedPricingSource } | { ok: false; code: string }>> {
  try {
    const resolved = await resolveUnifiedPricingSources(client, lines);
    return resolved.map((source) => ({ ok: true as const, source }));
  } catch (batchError) {
    const code = batchError instanceof Error ? batchError.message : '';
    const perItemErrors = new Set([
      'HAZARDOUS_PRODUCT_UNAVAILABLE',
      'PRODUCT_VARIANT_NOT_FOUND',
      'PRODUCT_VARIANT_MISMATCH',
      'PRODUCT_CATALOG_MISMATCH',
      'PRODUCT_BRAND_MISMATCH',
      'UNIFIED_PRICING_PRODUCT_NOT_FOUND',
      'AMBIGUOUS_PRODUCT_CATALOG_NUMBER',
    ]);
    if (!perItemErrors.has(code)) throw batchError;
    return Promise.all(
      lines.map(async (line) => {
        try {
          const [source] = await resolveUnifiedPricingSources(client, [line]);
          return { ok: true as const, source };
        } catch (itemError) {
          const itemCode = itemError instanceof Error ? itemError.message : 'UNAVAILABLE';
          return { ok: false as const, code: itemCode };
        }
      }),
    );
  }
}

async function post(req: NextRequest, dependencies: CartRulesDependencies) {
  const startedAt = performance.now();
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const requests = await getEphemeralStore().increment(`promotion-cart-rules:${ip}:${Math.floor(Date.now() / 60000)}`, 60000);
    if (requests > 120) return NextResponse.json({ error: '请求较频繁，请稍后重试' }, { status: 429 });

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const envelope = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    const rawItems = envelope ? envelope.items : body;
    if (!Array.isArray(rawItems) || rawItems.length > 200) {
      return NextResponse.json({ error: '商品列表无效' }, { status: 400 });
    }

    const now = dependencies.now ? dependencies.now() : new Date();
    if (!rawItems.length) {
      const emptyPack: CartRulePack = { fetchedAt: now.toISOString(), skus: [], campaigns: [] };
      return NextResponse.json(emptyPack, { headers: { 'Cache-Control': 'no-store' } });
    }

    const lines: UnifiedPricingRequestLine[] = rawItems.map((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('INVALID_PROMOTION_INPUT');
      const item = raw as Record<string, unknown>;
      return {
        productId: typeof item.productId === 'string' && item.productId.trim() ? item.productId.trim() : null,
        variantId: typeof item.variantId === 'string' && item.variantId.trim() ? item.variantId.trim() : null,
        catalogNumber: typeof item.catalogNumber === 'string' && item.catalogNumber.trim() ? item.catalogNumber.trim() : null,
        brand: typeof item.brand === 'string' && item.brand.trim() ? item.brand.trim() : null,
        quantity: 1,
      };
    });

    const resolveStart = performance.now();
    const outcomes = await resolveItemSourcesResilient(dependencies.client, lines);
    const validSources = outcomes.flatMap((outcome) => (outcome.ok ? [outcome.source] : []));
    const uniqueProducts = [...new Map(validSources.map(({ product }) => [product.id, product])).values()];

    const brandIds = [...new Set(uniqueProducts.map((p) => p.brandRecordId).filter((id): id is string => Boolean(id)))];
    const brandNames = [...new Set(uniqueProducts.filter((p) => !p.brandRecordId && p.brand).map((p) => p.brand))];
    const brandById = new Map<string, BrandPolicyRow>();
    const brandByName = new Map<string, BrandPolicyRow>();
    if ((brandIds.length || brandNames.length) && typeof dependencies.client.brand?.findMany === 'function') {
      const rows = await dependencies.client.brand.findMany({
        where: { OR: [...(brandIds.length ? [{ id: { in: brandIds } }] : []), ...(brandNames.length ? [{ name: { in: brandNames } }] : [])] },
        select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
      }) as BrandPolicyRow[];
      for (const row of rows) {
        brandById.set(row.id, row);
        brandByName.set(row.name, row);
      }
    }

    const activeProductIds = uniqueProducts
      .filter((product) => !product.deletedAt && !product.hazardous && product.pricingMode !== 'inquiry')
      .map((product) => product.id);
    const promotionIds = activeProductIds.length && typeof dependencies.client.$queryRaw === 'function'
      ? await activePromotionIdsForProducts(dependencies.client, activeProductIds, now)
      : [];
    const internalRefPromoId = referencePricePromotionId();
    const visiblePromotionIds = internalRefPromoId
      ? promotionIds.filter((id) => id !== internalRefPromoId)
      : promotionIds;

    const promotionRows = visiblePromotionIds.length && typeof dependencies.client.promotion?.findMany === 'function'
      ? await dependencies.client.promotion.findMany({
        where: { id: { in: visiblePromotionIds }, status: 'active' },
        take: 201,
        select: {
          id: true,
          name: true,
          type: true,
          value: true,
          status: true,
          startsAt: true,
          endsAt: true,
          priority: true,
          exclusive: true,
          ruleDefinition: true,
          ruleVersion: true,
          // Fetch only bindings for products in this cart; absent groups get one placeholder witness below.
          products: {
            where: { productId: { in: activeProductIds } },
            select: { productId: true, variantId: true, groupKey: true },
          },
        },
      })
      : [];

    const campaigns: CartRuleCampaign[] = [];
    const catalogCoveredSkuKeys = new Set<string>();
    const activeVariantIdsByProduct = new Map<string, Set<string>>();
    for (const source of validSources) {
      if (!source.variant) continue;
      const set = activeVariantIdsByProduct.get(source.product.id) ?? new Set<string>();
      set.add(source.variant.id);
      activeVariantIdsByProduct.set(source.product.id, set);
    }

    for (const row of promotionRows) {
      const startsAt = new Date(row.startsAt);
      const endsAt = new Date(row.endsAt);
      if (row.status !== 'active' || startsAt > now || endsAt <= now) continue;
      let definition: PromotionDefinition;
      let isLegacy = false;
      try {
        if (row.ruleDefinition == null) {
          definition = legacyPromotionDefinition(row.type, row.value);
          isLegacy = true;
        } else {
          definition = parsePromotionDefinition(JSON.parse(row.ruleDefinition));
        }
      } catch {
        continue;
      }

      const bindingMap = new Map<string, PromotionSkuBinding>();
      const coveredGroups = new Set<string>();
      for (const b of row.products) {
        const groupKey = isLegacy ? 'benefit' : b.groupKey;
        const binding: PromotionSkuBinding = { productId: b.productId, variantId: b.variantId, groupKey };
        bindingMap.set(JSON.stringify([binding.productId, binding.variantId]), binding);
        coveredGroups.add(groupKey);
        if (isLegacy && b.variantId === null) {
          const variantIds = activeVariantIdsByProduct.get(b.productId);
          if (variantIds) {
            for (const variantId of variantIds) {
              const vKey = JSON.stringify([b.productId, variantId]);
              if (!bindingMap.has(vKey)) {
                bindingMap.set(vKey, { productId: b.productId, variantId, groupKey: 'benefit' });
              }
            }
          }
        }
      }
      if (!bindingMap.size) continue;
      if (definition.priceBasis === 'catalog') {
        for (const key of bindingMap.keys()) catalogCoveredSkuKeys.add(key);
      }
      for (const group of definition.groups) {
        if (!coveredGroups.has(group.key)) {
          const witness: PromotionSkuBinding = {
            productId: `${WITNESS_PREFIX}${row.id}:${group.key}`,
            variantId: null,
            groupKey: group.key,
          };
          bindingMap.set(JSON.stringify([witness.productId, witness.variantId]), witness);
        }
      }
      campaigns.push({
        id: row.id,
        name: row.name,
        version: row.ruleVersion,
        priority: row.priority,
        exclusive: row.exclusive,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        definition,
        bindings: [...bindingMap.values()],
        ...(isLegacy ? { isLegacy: true } : {}),
      });
    }

    const activeCatalogRules = PROMOTION_RULES.filter(
      (rule): rule is StackDiscountRuleConfig =>
        rule.type === 'stack-discount' && rule.discountBasis === 'catalog-price' && getRuleLifecycle(rule, now) === 'active',
    );
    const staticCatalogOfferTargets: Record<string, Record<string, number>> = {};

    const skus: CartRuleSkuMeta[] = outcomes.map((outcome, inputIndex) => {
      const requested = lines[inputIndex];
      if (!outcome.ok) {
        return {
          inputIndex,
          skuKey: JSON.stringify([requested.productId ?? null, requested.variantId ?? null, requested.catalogNumber ?? null]),
          productId: requested.productId ?? null,
          variantId: requested.variantId ?? null,
          catalogNumber: requested.catalogNumber ?? null,
          brand: requested.brand ?? null,
          pricingStatus: 'unavailable',
          publicUnitPriceCents: null,
          catalogReferenceCents: null,
          inStock: false,
          stockQuantity: null,
          reason: errorToReason(outcome.code),
        };
      }
      const { identity, product, variant } = outcome.source;
      const brandPolicy = product.brandRecordId
        ? brandById.get(product.brandRecordId) ?? null
        : brandByName.get(product.brand) ?? null;
      const cataloguePrice = variant ? variant.originalPrice : product.originalPrice;
      const promoPrice = variant ? variant.promotionalPrice : product.promotionalPrice;

      if (identity.deletedAt || product.hazardous) {
        return {
          inputIndex,
          skuKey: identity.id,
          productId: identity.productId,
          variantId: identity.variantId,
          catalogNumber: identity.catalogNumber,
          brand: identity.brand,
          pricingStatus: 'unavailable',
          publicUnitPriceCents: null,
          catalogReferenceCents: null,
          inStock: false,
          stockQuantity: identity.stockQuantity,
          reason: '该商品暂不可购买或已下架',
        };
      }

      const requiresQuote =
        product.pricingMode === 'inquiry'
        || (brandPolicy !== null && (
          brandPolicy.isActive === false
          || requiresWrittenSupplierQuote(cataloguePrice, brandPolicy.supplierQuoteRequiredAbove)
          || requiresBrandQuoteForProduct(brandPolicy, cataloguePrice, promoPrice)
        ));

      const publicUnitCents = requiresQuote ? null : publicReferenceUnitCents(outcome.source);
      const catalogRefCents = requiresQuote ? null : optionalCatalogReferenceCents(cataloguePrice);
      const hasCatalogCoverage = catalogCoveredSkuKeys.has(identity.id) && catalogRefCents !== null;
      const pricingStatus: CartRuleSkuMeta['pricingStatus'] =
        requiresQuote || (publicUnitCents === null && !hasCatalogCoverage)
          ? 'inquiry'
          : 'priced';

      if (pricingStatus === 'priced' && activeCatalogRules.length && catalogRefCents !== null && publicUnitCents !== null) {
        for (const rule of activeCatalogRules) {
          if (!matchesCatalogRule(identity, rule)) continue;
          // Public preview never reads or applies minimumSalePrice.
          const target = catalogOfferTargetCents(rule.discountRate, catalogRefCents, null);
          if (target !== null && target < publicUnitCents) {
            (staticCatalogOfferTargets[identity.id] ??= {})[rule.id] = target;
          }
        }
      }

      return {
        inputIndex,
        skuKey: identity.id,
        productId: identity.productId,
        variantId: identity.variantId,
        catalogNumber: identity.catalogNumber,
        brand: identity.brand,
        pricingStatus,
        publicUnitPriceCents: pricingStatus === 'priced' ? publicUnitCents : null,
        catalogReferenceCents: pricingStatus === 'priced' && (hasCatalogCoverage || activeCatalogRules.length > 0)
          ? catalogRefCents
          : null,
        inStock: identity.available,
        stockQuantity: identity.stockQuantity,
      };
    });

    const resolveMs = performance.now() - resolveStart;
    const totalMs = performance.now() - startedAt;
    const payload: CartRulePack = {
      fetchedAt: now.toISOString(),
      skus,
      campaigns,
      ...(Object.keys(staticCatalogOfferTargets).length ? { staticCatalogOfferTargets } : {}),
    };
    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'no-store',
        'Server-Timing': `resolve;dur=${resolveMs.toFixed(1)}, total;dur=${totalMs.toFixed(1)}`,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_PROMOTION_INPUT') {
      return NextResponse.json({ error: '商品列表格式无效' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    const failure = promotionError(error);
    if (failure.status >= 500) console.error('[promotion cart-rules]', error);
    return NextResponse.json({ error: failure.error }, { status: failure.status, headers: { 'Cache-Control': 'no-store' } });
  }
}

const productionPost = (req: NextRequest) => post(req, { client: prisma });
export const POST = Object.assign(productionPost, {
  forTest: (req: NextRequest, dependencies: CartRulesDependencies) => post(req, dependencies),
});
