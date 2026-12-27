import { createHash } from 'node:crypto';
import { calculatePrice, type PromotionCandidate } from '@/lib/price-engine';
import { resolveBrandPricingPolicy } from '@/lib/pricing';
import { computeBrandDefaultPrice, requiresBrandQuoteForProduct, requiresWrittenSupplierQuote, type BrandPricingPolicy } from '@/lib/supplier-quote-policy';
import { explicitBrandDiscount, lookupBrandDiscountRate } from '@/lib/discount-brand-catalog';
import { parsePromotionDefinition, promotionSkuKey, validatePromotionBindings, type PromotionSkuBinding } from '@/data/promotion-foundation';
import type { BoundPromotion } from '@/data/promotion-calculation';
import { prepareUnifiedPromotionPricing, type calculateUnifiedPromotionPricing } from '@/lib/unified-promotion-pricing';
import type { CandidateCartLine } from '@/lib/promotion-candidate-enumerator';
import type { QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';
import { buildUnifiedLegacyPromotionCandidates, type UnifiedLegacyRuleEvidence, type UnifiedLegacySourceLine } from '@/lib/cart-promotions/service';
import { legacyRuleCanonicalHash } from '@/lib/legacy-rule-version';
import { PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import { optionalCatalogReferenceCents } from '@/lib/promotion-catalog-pricing';
import { lookupFixedPrice } from '@/lib/cart-promotions/strategies/fixed-price';
import { catalogOfferTargetCents } from '@/lib/cart-promotions/strategies/stack-discount';
import type { StackDiscountRuleConfig } from '@/lib/cart-promotions/types';
import { hasValidPromoPrice, isAddonProduct, matchesCatalogRule } from '@/lib/cart-promotions/matching';
import type { CartPricingView } from '@/lib/cart-promotions/cart-pricing-view';
import { parsePromotionPreference } from '@/lib/cart-promotions/promotion-preference';
import { selectCartPromotionPlan } from '@/lib/cart-promotions/unified-cart-pricing-view';
import { promotionTimestamp } from '@/lib/promotion-timestamp-sql';
import { Prisma, type PrismaClient } from '@prisma/client';

/** Real Prisma client or transaction client; callers can inject the same tx used by order writes. */
export type UnifiedPricingClient = PrismaClient | Prisma.TransactionClient;

const variantSourceSelect = {
  id: true, productId: true, catalogNumber: true, spec: true, price: true, originalPrice: true, promotionalPrice: true,
  minimumSalePrice: true, inventoryAccounts: { select: { availableQuantity: true }, take: 1 },
} as const satisfies Prisma.ProductVariantSelect;
const productBaseSelect = {
  spec: true,
  id: true, catalogNumber: true, name: true, brand: true, brandRecordId: true, subBrand: true, category: true, subcategory: true,
  deletedAt: true, pricingMode: true, inStock: true, stockQuantity: true, leadTime: true, hazardous: true,
  price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true,
} as const satisfies Prisma.ProductSelect;
const productSourceSelect = {
  ...productBaseSelect,
  variants: { select: variantSourceSelect },
} as const satisfies Prisma.ProductSelect;
type ProductBaseSource = Prisma.ProductGetPayload<{ select: typeof productBaseSelect }>;
type ProductSource = Prisma.ProductGetPayload<{ select: typeof productSourceSelect }>;
type VariantSource = ProductSource['variants'][number];
export type BrandPolicyRow = {
  id: string; name: string; isActive: boolean; defaultDiscountRate: number | null; supplierQuoteRequiredAbove: number | null;
};
export type UnifiedPricingUserRow = {
  tier: string; discountRate: number | null; brandDiscounts: string | null; isFrozen: boolean;
};
const promotionSourceSelect = {
  id: true, name: true, type: true, value: true, status: true, startsAt: true, endsAt: true,
  priority: true, exclusive: true, ruleDefinition: true, ruleVersion: true,
  products: { select: { id: true, productId: true, variantId: true, groupKey: true } },
} as const satisfies Prisma.PromotionSelect;
type PromotionSource = Prisma.PromotionGetPayload<{ select: typeof promotionSourceSelect }>;
type PromotionLinkSource = PromotionSource['products'][number] & { promotionId: string };
function promotionBindings(rows: PromotionSource['products'], groupOverride?: string): PromotionSkuBinding[] {
  return rows.map((binding) => ({ productId: binding.productId, variantId: binding.variantId, groupKey: groupOverride ?? binding.groupKey }));
}

export async function activePromotionIdsForProducts(client: UnifiedPricingClient, productIds: string[], now: Date) {
  const instant = now.getTime();
  const rows = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT p.id FROM Promotion p
    WHERE p.status = 'active'
      AND ${promotionTimestamp(Prisma.sql`p.startsAt`)} <= ${instant}
      AND ${promotionTimestamp(Prisma.sql`p.endsAt`)} > ${instant}
      AND EXISTS (
        SELECT 1 FROM PromotionProduct pp WHERE pp.promotionId = p.id AND pp.productId IN (${Prisma.join(productIds)})
      )
    LIMIT 201
  `);
  if (rows.length > 200) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  return rows.map(({ id }) => id);
}

export type UnifiedPricingRequestLine = { productId?: string | null; catalogNumber?: string | null; variantId?: string | null; brand?: string | null; quantity: number;
  promoMark?: { ruleId: string; price?: number; choice?: string } | null };
export type UnifiedPricingIdentity = {
  id: string; productId: string; variantId: string | null; quantity: number;
  catalogNumber: string; name: string; brand: string; category: string | null; subcategory: string | null;
  deletedAt: string | null; pricingMode: string; available: boolean; stockQuantity: number | null; leadTime: string | null; spec: string | null;
  referencePriceApplied?: boolean;
  hasProductPromotionalPrice?: boolean;
};
export type ResolvedUnifiedPricingSource = { identity: UnifiedPricingIdentity; product: ProductSource; variant: VariantSource | null };
type ResolvedSourceLine = ResolvedUnifiedPricingSource;
export type UnifiedPricingEvidence = {
  at: string;
  userId: string | null;
  referencePricePromotionId: string | null;
  items: UnifiedPricingIdentity[];
  products: Array<{ id: string; pricingMode: string; price: number | null; promotionalPrice: number | null; minimumSalePrice: number | null; originalPrice: number | null; brand: string; subBrand: string | null; variants: unknown[]; promotionLinks: unknown[] }>;
  user: unknown;
  brandPolicies: Array<{ id: string; name: string; isActive: boolean; defaultDiscountRate: number | null; supplierQuoteRequiredAbove: number | null }>;
  promotions: Array<{ id: string; name: string; type: string; value: number; status: string; startsAt: string; endsAt: string; priority: number; exclusive: boolean; ruleDefinition: string | null; ruleVersion: number; bindings: Array<{ bindingId: string; productId: string; variantId: string | null; groupKey: string }> }>;
  campaigns: BoundPromotion[];
  legacyCartPromotions: Array<Omit<UnifiedLegacyRuleEvidence, 'canonicalConfig'> & { versionHash: string }>;
  legacyCartCandidates: QualifiedPlanCandidate[];
  legacyPromotions: Array<{ skuKey: string; id: string; type: string; value: number; priority: number; exclusive: boolean; status: string; startsAt: string; endsAt: string; version: number; bindings: Array<{ productId: string; variantId: string | null; groupKey: string }> }>;
  lines: CandidateCartLine[];
  ordinaryUnitPricesCents: Array<number | null>;
  excludedPromotionIds?: string[];
};
export type UnifiedPricingSnapshot = {
  items: UnifiedPricingIdentity[];
  evidence: UnifiedPricingEvidence;
  evidenceHash: string;
  pricing: ReturnType<typeof calculateUnifiedPromotionPricing>;
  cartView?: CartPricingView;
  omittedSkuKeys?: string[];
  unitPriceAllocations: Array<{ productId: string; variantId: string | null; quantity: number; ordinaryUnitPriceCents: number | null; reconstructable: boolean; priceBands: Array<{ quantity: number; unitPriceCents: number; promotionId: string | null; sourceLineId?: string }> | null }>;
};

function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
}

async function loadCandidateProducts(client: UnifiedPricingClient, selectors: UnifiedPricingRequestLine[]): Promise<ProductSource[]> {
  const variantIds = [...new Set(selectors.map((line) => line.variantId).filter((id): id is string => Boolean(id)))];
  const productIds = [...new Set(selectors.map((line) => line.productId).filter((id): id is string => Boolean(id)))];

  // Minimal unit-test mocks may only stub product.findMany; keep the nested query strictly for that fallback.
  if (typeof client.productVariant?.findMany !== 'function') {
    const ors: Prisma.ProductWhereInput[] = [];
    for (const line of selectors) {
      if (line.productId) ors.push({ id: line.productId });
      if (line.catalogNumber) {
        ors.push({ catalogNumber: line.catalogNumber });
        ors.push({ variants: { some: { catalogNumber: line.catalogNumber } } });
      }
      if (line.variantId) ors.push({ variants: { some: { id: line.variantId } } });
    }
    const variantCatalogNumbers = [...new Set(selectors.filter((line) => line.variantId !== null)
      .map((line) => line.catalogNumber).filter((number): number is string => Boolean(number)))];
    const selectForVariants = (variantConditions: Prisma.ProductVariantWhereInput[]) => ({
      ...productSourceSelect,
      variants: { where: variantConditions.length ? { OR: variantConditions } : { id: { in: [] } }, take: 201, select: variantSourceSelect },
    });
    let products = await client.product.findMany({ where: { OR: ors }, take: 201,
      select: selectForVariants([...(variantIds.length ? [{ id: { in: variantIds } }] : []), ...(variantCatalogNumbers.length ? [{ catalogNumber: { in: variantCatalogNumbers } }] : [])]) });
    const fallbackNumbers = [...new Set(selectors.filter((line) => line.productId && !line.catalogNumber && !products.some((product) => product.id === line.productId))
      .map((line) => line.productId!))];
    if (fallbackNumbers.length) {
      const fallbackRows = await client.product.findMany({ where: { OR: [
        { catalogNumber: { in: fallbackNumbers } }, { variants: { some: { catalogNumber: { in: fallbackNumbers } } } },
      ] }, take: 201, select: selectForVariants([...(variantIds.length ? [{ id: { in: variantIds } }] : []), { catalogNumber: { in: fallbackNumbers } }]) });
      products = [...new Map([...products, ...fallbackRows].map((product) => [product.id, product])).values()];
    }
    return products;
  }

  // Indexed batch queries: avoid giant OR + EXISTS (variants.some) which causes SQLite full-table scans.
  const productById = new Map<string, ProductBaseSource>();
  const variantById = new Map<string, VariantSource>();
  const addProducts = (rows: ProductBaseSource[]) => {
    for (const row of rows) {
      if (!productById.has(row.id)) productById.set(row.id, row);
    }
  };
  const addVariants = (rows: VariantSource[]) => {
    for (const row of rows) {
      if (!variantById.has(row.id)) variantById.set(row.id, row);
    }
  };

  const [directProducts, directVariants] = await Promise.all([
    productIds.length
      ? client.product.findMany({ where: { id: { in: productIds } }, take: 201, select: productBaseSelect })
      : Promise.resolve([] as ProductBaseSource[]),
    variantIds.length
      ? client.productVariant.findMany({ where: { id: { in: variantIds } }, take: 201, select: variantSourceSelect })
      : Promise.resolve([] as VariantSource[]),
  ]);
  addProducts(directProducts);
  addVariants(directVariants);

  // Determine which lines still require catalog-number lookup (either no direct productId match,
  // or variant lookup failed and brand diagnostic may need catalog matches).
  const productCatalogLookups = new Set<string>();
  const variantCatalogLookups = new Set<string>();
  for (const line of selectors) {
    const hasDirectProduct = Boolean(line.productId && productById.has(line.productId));
    const hasDirectVariant = Boolean(line.variantId && variantById.has(line.variantId));
    if (line.variantId) {
      if (!hasDirectVariant && line.catalogNumber && line.brand) {
        productCatalogLookups.add(line.catalogNumber);
        variantCatalogLookups.add(line.catalogNumber);
      }
      continue;
    }
    if (hasDirectProduct) continue;
    const lookupNumber = line.catalogNumber ?? line.productId ?? null;
    if (!lookupNumber) continue;
    productCatalogLookups.add(lookupNumber);
    if (line.variantId !== null) variantCatalogLookups.add(lookupNumber);
  }

  const [catalogProducts, catalogVariants] = await Promise.all([
    productCatalogLookups.size
      ? client.product.findMany({ where: { catalogNumber: { in: [...productCatalogLookups] } }, take: 201, select: productBaseSelect })
      : Promise.resolve([] as ProductBaseSource[]),
    variantCatalogLookups.size
      ? client.productVariant.findMany({ where: { catalogNumber: { in: [...variantCatalogLookups] } }, take: 201, select: variantSourceSelect })
      : Promise.resolve([] as VariantSource[]),
  ]);
  addProducts(catalogProducts);
  addVariants(catalogVariants);

  const missingParentIds = [...new Set([...variantById.values()]
    .map((variant) => variant.productId)
    .filter((productId) => !productById.has(productId)))];
  if (missingParentIds.length) {
    const parentProducts = await client.product.findMany({
      where: { id: { in: missingParentIds } },
      take: 201,
      select: productBaseSelect,
    });
    addProducts(parentProducts);
  }

  const variantsByProduct = new Map<string, VariantSource[]>();
  for (const variant of variantById.values()) {
    const list = variantsByProduct.get(variant.productId) ?? [];
    list.push(variant);
    variantsByProduct.set(variant.productId, list);
  }

  return [...productById.values()].map((product) => ({
    ...product,
    variants: variantsByProduct.get(product.id) ?? [],
  }));
}

async function resolveSources(client: UnifiedPricingClient, lines: UnifiedPricingRequestLine[]): Promise<ResolvedSourceLine[]> {
  if (!Array.isArray(lines) || !lines.length || lines.length > 200) throw new Error('INVALID_UNIFIED_PRICING_REQUEST');
  const selectors = lines.map((line) => ({ ...line }));
  for (const line of selectors) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error('INVALID_QUANTITY');
    if (!line.productId && !line.catalogNumber && !line.variantId) throw new Error('INVALID_UNIFIED_PRICING_IDENTITY');
  }
  const products = await loadCandidateProducts(client, selectors);
  if (products.length > 200 || products.some((product) => (product.variants ?? []).length > 200)) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  const resolved = selectors.map((input) => {
    let candidates: Array<{ product: ProductSource; variant: VariantSource | null }> = [];
    if (input.variantId) {
      candidates = products.flatMap((product) => product.variants.filter((variant) => variant.id === input.variantId).map((variant) => ({ product, variant })));
    } else if (input.productId) {
      const product = products.find((row) => row.id === input.productId);
      if (product) {
        // Match legacy pricing semantics: a productId without a non-null variantId addresses the product row.
        candidates = [{ product, variant: null }];
      } else {
        const fallbackCatalogNumber = input.catalogNumber ?? input.productId;
        const productMatches = products.filter((row) => row.catalogNumber === fallbackCatalogNumber);
        candidates = productMatches.length ? productMatches.map((product) => ({ product, variant: null }))
          : products.flatMap((row) => input.variantId === null ? [] : row.variants.filter((variant) => variant.catalogNumber === fallbackCatalogNumber).map((variant) => ({ product: row, variant })));
      }
    } else if (input.catalogNumber) {
      candidates = products.flatMap((product) => [
        ...(product.catalogNumber === input.catalogNumber ? [{ product, variant: null }] : []),
        ...(input.variantId === null ? [] : product.variants.filter((variant) => variant.catalogNumber === input.catalogNumber).map((variant) => ({ product, variant }))),
      ]);
    }
    const directProduct = input.productId ? products.find((row) => row.id === input.productId) : null;
    if (input.productId && directProduct) candidates = candidates.filter(({ product }) => product.id === input.productId);
    const expectedCatalogNumber = input.catalogNumber ?? (input.productId && !directProduct ? input.productId : null);
    if (expectedCatalogNumber) candidates = candidates.filter(({ product, variant }) => (variant?.catalogNumber ?? product.catalogNumber) === expectedCatalogNumber);
    if (input.brand) candidates = candidates.filter(({ product }) => product.brand === input.brand);
    const unique = new Map(candidates.map((candidate) => [JSON.stringify([candidate.product.id, candidate.variant?.id ?? null]), candidate]));
    const matches = [...unique.values()];
    if (!matches.length) {
      const directProduct = input.productId ? products.find((row) => row.id === input.productId) : null;
      if (directProduct && input.catalogNumber && directProduct.catalogNumber !== input.catalogNumber) throw new Error('PRODUCT_CATALOG_MISMATCH');
      if (input.brand) {
        const withoutBrand = products.some((product) => {
          if (input.productId && product.id !== input.productId) return false;
          if (input.variantId) return product.variants.some((variant) => variant.id === input.variantId
            && (!input.catalogNumber || variant.catalogNumber === input.catalogNumber));
          if (!input.catalogNumber) return true;
          return product.catalogNumber === input.catalogNumber || product.variants.some((variant) => variant.catalogNumber === input.catalogNumber);
        });
        if (withoutBrand) throw new Error('PRODUCT_BRAND_MISMATCH');
      }
      if (input.variantId && input.productId && products.some((product) => product.id === input.productId)) throw new Error('PRODUCT_VARIANT_MISMATCH');
      if (input.variantId) throw new Error('PRODUCT_VARIANT_NOT_FOUND');
      if (input.productId) throw new Error('UNIFIED_PRICING_PRODUCT_NOT_FOUND');
      throw new Error('UNIFIED_PRICING_PRODUCT_NOT_FOUND');
    }
    if (matches.length > 1) throw new Error('AMBIGUOUS_PRODUCT_CATALOG_NUMBER');
    const { product, variant } = matches[0];
    if (input.variantId && (!variant || variant.productId !== product.id)) throw new Error('PRODUCT_VARIANT_MISMATCH');
    if (product.hazardous) throw new Error('HAZARDOUS_PRODUCT_UNAVAILABLE');
    const stockQuantity = variant?.inventoryAccounts?.[0]?.availableQuantity ?? product.stockQuantity ?? null;
    const identity: UnifiedPricingIdentity = { id: JSON.stringify([product.id, variant?.id ?? null]), productId: product.id, variantId: variant?.id ?? null,
      quantity: input.quantity, catalogNumber: variant?.catalogNumber ?? product.catalogNumber, name: product.name, brand: product.brand,
      category: product.category ?? null, subcategory: product.subcategory ?? null, deletedAt: product.deletedAt instanceof Date ? product.deletedAt.toISOString() : product.deletedAt ?? null,
      pricingMode: product.pricingMode, available: product.inStock, stockQuantity, leadTime: product.leadTime ?? null,
      spec: (variant ? variant.spec : product.spec) ?? null,
      ...(hasValidPromoPrice(product.promotionalPrice) || hasValidPromoPrice(variant?.promotionalPrice) ? { hasProductPromotionalPrice: true } : {}) };
    return { identity, product, variant };
  });
  return resolved;
}

/** Resolve client-supplied SKU selectors to full transaction-read source rows for reuse within the same tx. */
export async function resolveUnifiedPricingSources(client: UnifiedPricingClient, lines: UnifiedPricingRequestLine[]): Promise<ResolvedUnifiedPricingSource[]> {
  return resolveSources(client, lines);
}

/** Resolve client-supplied SKU selectors to transaction-read identity and safety metadata. */
export async function resolveUnifiedPricingIdentities(client: UnifiedPricingClient, request: { lines: UnifiedPricingRequestLine[] }): Promise<{ items: UnifiedPricingIdentity[] }> {
  return { items: (await resolveSources(client, request.lines)).map(({ identity }) => identity) };
}

/** Legacy cart fallback receives applicable public targets, never a source price floor or a member price. */
export async function resolveCartCatalogOfferTargets(client: UnifiedPricingClient,
  resolved: Array<{ id: string; productId: string; variantId: string | null }>, now: Date, showVariantPrices: boolean) {
  const rules = PROMOTION_RULES.filter((rule): rule is StackDiscountRuleConfig => rule.type === 'stack-discount'
    && rule.discountBasis === 'catalog-price' && getRuleLifecycle(rule, now) === 'active');
  const selected = resolved.filter((line) => line.productId && (!line.variantId || showVariantPrices));
  const targets: Record<string, Record<string, number>> = {};
  if (!rules.length || !selected.length) return targets;
  const sources = await resolveSources(client, selected.map((line) => ({ ...line, quantity: 1 })));
  const policies = new Map<string, BrandPricingPolicy | null>();
  for (const [index, { identity, product, variant }] of sources.entries()) {
    if (identity.deletedAt || product.hazardous || identity.pricingMode === 'inquiry') continue;
    const matching = rules.filter((rule) => matchesCatalogRule(identity, rule));
    if (!matching.length) continue;
    const key = JSON.stringify([product.brandRecordId, product.brand]);
    if (!policies.has(key)) policies.set(key, await resolveBrandPricingPolicy(client, product));
    const policy = policies.get(key);
    const referenceRaw = variant ? variant.originalPrice : product.originalPrice;
    const promoRaw = variant ? variant.promotionalPrice : product.promotionalPrice;
    if (requiresBrandQuoteForProduct(policy, referenceRaw, promoRaw)) continue;
    const brandDefault = policy?.defaultDiscountRate != null ? computeBrandDefaultPrice(referenceRaw, policy.defaultDiscountRate) : null;
    const ordinaryRaw = policy?.defaultDiscountRate != null
      ? (brandDefault ?? (variant ? variant.price : product.price))
      : (variant ? variant.price : product.price);
    const ordinary = optionalCatalogReferenceCents(ordinaryRaw)
      ?? (hasValidPromoPrice(promoRaw) ? optionalCatalogReferenceCents(promoRaw) : null);
    if (!ordinary) continue;
    const reference = optionalCatalogReferenceCents(referenceRaw);
    const minimum = optionalCatalogReferenceCents(variant?.minimumSalePrice ?? product.minimumSalePrice);
    for (const rule of matching) {
      const target = catalogOfferTargetCents(rule.discountRate, reference, minimum);
      if (target !== null && target < ordinary) (targets[selected[index].id] ??= {})[rule.id] = target;
    }
  }
  return targets;
}
function validPrice(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n) && n > 0; }
function cents(n: number): number { const result = Math.round((n + Number.EPSILON) * 100); if (!Number.isSafeInteger(result) || result <= 0) throw new Error('INVALID_PROMOTION_PLAN_CART'); return result; }
function promotionStatus(value: unknown): BoundPromotion['status'] {
  if (value !== 'draft' && value !== 'active' && value !== 'paused' && value !== 'ended') throw new Error('UNIFIED_PRICING_PROMOTION_INCOMPLETE');
  return value;
}
function referencePricePromotionId(): string | null {
  const raw = process.env.REFERENCE_PRICE_PROMOTION_CONFIG;
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    const config = value as Record<string, unknown>;
    if (Object.keys(config).length !== 1 || typeof config.promotionId !== 'string' || !config.promotionId.trim()) throw new Error();
    return config.promotionId.trim();
  } catch { throw new Error('UNIFIED_REFERENCE_PRICE_CONFIG_INVALID'); }
}
function exactDecimalScale(value: number, places: number): number | null {
  if (!Number.isFinite(value)) return null;
  const [mantissa, exponentText = '0'] = value.toString().toLowerCase().split('e');
  const exponent = Number(exponentText);
  const negative = mantissa.startsWith('-');
  const unsigned = negative ? mantissa.slice(1) : mantissa;
  const decimalPlaces = unsigned.split('.')[1]?.length ?? 0;
  const digitsText = unsigned.replace('.', '');
  let digits = BigInt(digitsText || '0');
  const power = exponent - decimalPlaces + places;
  if (power >= 0) digits *= BigInt(10) ** BigInt(power);
  else {
    const divisor = BigInt(10) ** BigInt(-power);
    if (digits % divisor !== BigInt(0)) return null;
    digits /= divisor;
  }
  if (negative) digits = -digits;
  const result = Number(digits);
  return Number.isSafeInteger(result) ? result : null;
}
export function legacyPromotionDefinition(type: string, value: number): BoundPromotion['definition'] {
  return legacyDefinition(type, value);
}

function legacyDefinition(type: string, value: number): BoundPromotion['definition'] {
  let benefit: BoundPromotion['definition']['benefit'];
  const fixedCents = exactDecimalScale(value, 2);
  const rateBasisPoints = exactDecimalScale(value, 4);
  if (type === 'fixed_price' && validPrice(value) && fixedCents != null && fixedCents > 0) benefit = { kind: 'fixed-price', unitPriceCents: fixedCents };
  else if (type === 'discount_rate' && value > 0 && value <= 1 && rateBasisPoints != null) benefit = { kind: 'percentage', basisPoints: rateBasisPoints };
  else if (type === 'amount_off' && Number.isFinite(value) && value >= 0 && fixedCents != null) benefit = { kind: 'amount-off', amountCents: fixedCents };
  else throw new Error('UNIFIED_PRICING_LEGACY_PROMOTION_UNSUPPORTED');
  return parsePromotionDefinition({ schemaVersion: 1, template: 'direct-price', groups: [{ key: 'benefit', role: 'benefit', unit: 'each', quantity: 1 }], benefit,
    repeat: true, partialBenefit: false, maxApplications: null });
}

/**
 * Loads the complete product/variant, user pricing profile and promotion binding graph
 * through the injected client (pass a Prisma transaction client when snapshotting in a transaction).
 * No request-supplied price or variant inheritance is accepted.
 */
export async function createUnifiedPricingSnapshot(client: UnifiedPricingClient, request: {
  lines: UnifiedPricingRequestLine[]; userId?: string | null; now?: Date;
  /** Server-loaded candidate only; never populate this from an HTTP payload. */
  previewCampaign?: BoundPromotion;
  /** Preview-only, server-resolved identities with no ordinary price. */
  optionalCoverage?: ReadonlySet<string>;
  excludedPromotionIds?: string[];
  includeCartView?: boolean;
  /** Reuse transaction-local rows already fetched by the caller to eliminate duplicate DB reads. */
  preloaded?: {
    resolvedSources?: ResolvedUnifiedPricingSource[];
    user?: UnifiedPricingUserRow | null;
    brandRows?: BrandPolicyRow[];
  };
  /** Skip recursive canonical JSON serialization, SHA-256 hashing, and unitPriceAllocations on cart previews. */
  skipEvidenceHash?: boolean;
}): Promise<UnifiedPricingSnapshot> {
  const now = request.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new Error('INVALID_UNIFIED_PRICING_REQUEST');
  const excludedPromotionIds = request.excludedPromotionIds === undefined ? undefined
    : parsePromotionPreference({ excludedPromotionIds: request.excludedPromotionIds })?.excludedPromotionIds;
  const resolvedSources = request.preloaded?.resolvedSources && request.preloaded.resolvedSources.length === request.lines.length
    ? request.preloaded.resolvedSources
    : await resolveSources(client, request.lines);
  const requestedQuantityBySku = new Map<string, number>();
  for (const { identity } of resolvedSources) {
    const next = (requestedQuantityBySku.get(identity.id) ?? 0) + identity.quantity;
    if (!Number.isSafeInteger(next)) throw new Error('INVALID_PROMOTION_AMOUNT');
    requestedQuantityBySku.set(identity.id, next);
  }
  const products = [...new Map(resolvedSources.map(({ product }) => [product.id, product])).values()];
  const brandIds = [...new Set(products.map((product) => product.brandRecordId).filter((id): id is string => Boolean(id)))];
  const brandNames = [...new Set(products.filter((product) => !product.brandRecordId && product.brand).map((product) => product.brand))];
  const hasPreloadedUser = Boolean(request.preloaded && 'user' in request.preloaded);
  const hasPreloadedBrands = request.preloaded?.brandRows !== undefined;
  const [user, brandRows] = await Promise.all([
    hasPreloadedUser
      ? Promise.resolve(request.preloaded!.user ?? null)
      : request.userId ? client.user.findUnique({ where: { id: request.userId }, select: { tier: true, discountRate: true, brandDiscounts: true, isFrozen: true } }) : Promise.resolve(null),
    hasPreloadedBrands
      ? Promise.resolve(request.preloaded!.brandRows!)
      : (brandIds.length || brandNames.length) && client.brand?.findMany
        ? client.brand.findMany({
          where: { OR: [...(brandIds.length ? [{ id: { in: brandIds } }] : []), ...(brandNames.length ? [{ name: { in: brandNames } }] : [])] },
          select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
        })
        : Promise.resolve([]),
  ]);
  const brandById = new Map(brandRows.map((row) => [row.id, row]));
  const brandByName = new Map(brandRows.map((row) => [row.name, row]));
  if (request.userId && !user) throw new Error('UNIFIED_PRICING_USER_NOT_FOUND');
  const promotionIds = await activePromotionIdsForProducts(client, products.map(({ id }) => id), now);
  const promotionRows = promotionIds.length ? await client.promotion.findMany({ where: { id: { in: promotionIds }, status: 'active' }, take: 201,
    select: { ...promotionSourceSelect, products: { take: 2001, select: promotionSourceSelect.products.select } } }) : [];
  if (promotionRows.length > 200 || promotionRows.some((promotion) => promotion.products.length > 2000)) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  const promotionById = new Map(promotionRows.map((p) => [p.id, p]));
  const promotionLinksByProduct = new Map<string, PromotionLinkSource[]>(products.map(({ id }) => [id, []]));
  for (const promotion of promotionRows) {
    for (const binding of promotion.products) {
      const links = promotionLinksByProduct.get(binding.productId);
      if (!links) continue;
      if (links.length >= 2000) throw new Error('PROMOTION_ENUMERATION_LIMIT');
      links.push({ ...binding, promotionId: promotion.id });
    }
  }
  const referencePromotionId = referencePricePromotionId();
  const lockedActivities = new Set<string>(referencePromotionId ? [referencePromotionId] : []);
  const markedSources = new Set<string>();
  const bound = new Map<string, BoundPromotion>();
  const ordinaryUnitPricesCents: Array<number | null> = [];
  const legacyPromotions: UnifiedPricingEvidence['legacyPromotions'] = [];
  const mirroredPriceRules = PROMOTION_RULES.filter((rule) => rule.type === 'fixed-price' && rule.mirrorsProductPromotionalPrice
    && getRuleLifecycle(rule, now) === 'active');
  const lines: CandidateCartLine[] = request.lines.map((requested, index) => {
    const { identity, product, variant } = resolvedSources[index];
    const key = identity.id;
    if (product.pricingMode === 'inquiry') throw new Error('PRODUCT_REQUIRES_INQUIRY');
    const brandPolicy = product.brandRecordId
      ? brandById.get(product.brandRecordId) ?? null
      : brandByName.get(product.brand) ?? null;
    if (brandPolicy && brandPolicy.isActive === false) throw new Error('BRAND_NOT_ACTIVE');
    const cataloguePrice = variant ? variant.originalPrice : product.originalPrice;
    if (requiresWrittenSupplierQuote(cataloguePrice, brandPolicy?.supplierQuoteRequiredAbove)) {
      throw new Error('SUPPLIER_WRITTEN_QUOTE_REQUIRED');
    }
    const usesBrandPriority = brandPolicy?.defaultDiscountRate != null;
    const promotionLinks = promotionLinksByProduct.get(product.id) ?? [];
    const referenceLinks = !usesBrandPriority && referencePromotionId ? promotionLinks.filter((link) => link.promotionId === referencePromotionId
      && (link.variantId == null || link.variantId === (variant?.id ?? null))
      && promotionById.get(link.promotionId)?.status === 'active'
      && new Date(promotionById.get(link.promotionId)!.startsAt) <= now && new Date(promotionById.get(link.promotionId)!.endsAt) > now) : [];
    let referencePriceApplied = false;
    if (referenceLinks.length) {
      if (variant || referenceLinks.length !== 1) throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      const referencePromotion = promotionById.get(referencePromotionId!);
      if (!referencePromotion || referenceLinks[0].variantId != null || referencePromotion.ruleDefinition != null
        || referencePromotion.type !== 'discount_rate' || !Number.isFinite(referencePromotion.value)
        || referencePromotion.value <= 0 || referencePromotion.value > 1 || !validPrice(product.originalPrice)) {
        throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      }
      referencePriceApplied = true;
    }
    const basePrice = referencePriceApplied ? product.originalPrice : variant ? variant.price : product.price;
    const hasBasePrice = hasValidPromoPrice(basePrice);
    const hasCataloguePrice = validPrice(cataloguePrice);
    const promotions: PromotionCandidate[] = [];
    const matchingMirrors = mirroredPriceRules.filter((rule) => rule.type === 'fixed-price'
      && matchesCatalogRule(identity, rule)
      && lookupFixedPrice(rule, { product: identity }) === product.promotionalPrice);
    for (const rule of matchingMirrors) lockedActivities.add(`legacy-cart:${rule.id}`);
    if (!referencePriceApplied && !matchingMirrors.length && validPrice(product.promotionalPrice)) promotions.push({ id: 'product-promotional-price', name: '商品促销价', type: 'fixed_price', value: product.promotionalPrice, priority: 0, exclusive: true });
    if (variant && validPrice(variant.promotionalPrice)) promotions.push({ id: `variant-promotional-price:${variant.id}`, name: '规格促销价', type: 'fixed_price', value: variant.promotionalPrice, priority: 0, exclusive: true });
    const eligibleUser = user && !user.isFrozen;
    let brandRate: number | null = null;
    if (eligibleUser && user.brandDiscounts) {
      if (usesBrandPriority) {
        brandRate = explicitBrandDiscount(user.brandDiscounts, product.brand, product.subBrand, true);
      } else {
        try { brandRate = lookupBrandDiscountRate(JSON.parse(user.brandDiscounts), product.brand, product.subBrand) ?? null; } catch { throw new Error('INVALID_USER_BRAND_DISCOUNTS'); }
      }
    }
    const skuCampaigns: BoundPromotion[] = [];
    for (const link of promotionLinks) {
      const promotion = promotionById.get(link.promotionId);
      if (!promotion) throw new Error('UNIFIED_PRICING_PROMOTION_INCOMPLETE');
      const effective = promotion.status === 'active' && new Date(promotion.startsAt) <= now && new Date(promotion.endsAt) > now;
      const isLegacy = promotion.ruleDefinition == null;
      if ((link.variantId ?? null) !== (variant?.id ?? null) && !(isLegacy && link.variantId == null && variant != null)) continue;
      if (effective && referencePromotionId && promotion.id === referencePromotionId && variant) throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      if (effective && isLegacy) {
        legacyPromotions.push({ skuKey: key, id: promotion.id, type: promotion.type, value: promotion.value, priority: promotion.priority, exclusive: promotion.exclusive,
          status: promotion.status, startsAt: new Date(promotion.startsAt).toISOString(), endsAt: new Date(promotion.endsAt).toISOString(), version: promotion.ruleVersion,
          bindings: promotionBindings(promotion.products).sort((a, b) => JSON.stringify([a.productId, a.variantId, a.groupKey]).localeCompare(JSON.stringify([b.productId, b.variantId, b.groupKey]))) });
        let campaign = bound.get(promotion.id);
        if (!campaign) {
          const bindings = promotionBindings(promotion.products, 'benefit');
          // Historical product-level bindings applied to every variant in checkout pricing.
          for (const cartLine of resolvedSources.map((source) => source.identity)) if (cartLine.variantId && bindings.some((binding) => binding.productId === cartLine.productId && binding.variantId === null)
            && !bindings.some((binding) => binding.productId === cartLine.productId && binding.variantId === cartLine.variantId)) {
            bindings.push({ productId: cartLine.productId, variantId: cartLine.variantId, groupKey: 'benefit' });
          }
          const legacyRule = referencePriceApplied && promotion.id === referencePromotionId
            ? legacyDefinition('discount_rate', promotion.value)
            : legacyDefinition(promotion.type, promotion.value);
          campaign = { id: promotion.id, name: promotion.name, status: promotionStatus(promotion.status), startsAt: new Date(promotion.startsAt), endsAt: new Date(promotion.endsAt), version: promotion.ruleVersion,
            priority: promotion.priority, exclusive: promotion.exclusive, definition: legacyRule, bindings };
          bound.set(promotion.id, campaign);
        }
        if (!campaign) throw new Error('UNIFIED_PRICING_PROMOTION_INCOMPLETE');
        skuCampaigns.push(campaign);
        continue;
      }
      if (promotion.ruleDefinition == null) continue;
      let campaign = bound.get(promotion.id);
      if (!campaign) {
        campaign = { id: promotion.id, name: promotion.name, status: promotionStatus(promotion.status), startsAt: new Date(promotion.startsAt), endsAt: new Date(promotion.endsAt), version: promotion.ruleVersion, priority: promotion.priority, exclusive: promotion.exclusive, definition: parsePromotionDefinition(JSON.parse(promotion.ruleDefinition)), bindings: promotionBindings(promotion.products) };
        bound.set(promotion.id, campaign);
      }
      if (!campaign) throw new Error('UNIFIED_PRICING_PROMOTION_INCOMPLETE');
      skuCampaigns.push(campaign);
    }
    const catalogReference = variant ? variant.originalPrice : product.originalPrice;
    // The minimum-price guard is inherited by variants in the existing
    // checkout; this is independent of the catalog reference price.
    const isPromoLine = Boolean(requested.promoMark);
    if (requested.promoMark) {
      lockedActivities.add(`legacy-cart:${requested.promoMark.ruleId}`);
      markedSources.add(String(index));
    }
    const minimumSalePrice = isPromoLine ? undefined : (variant?.minimumSalePrice ?? product.minimumSalePrice);
    if (!isPromoLine && skuCampaigns.some((campaign) => campaign.status === 'active' && campaign.startsAt <= now && campaign.endsAt > now && campaign.definition.priceBasis === 'catalog')
      && !validPrice(catalogReference)) throw new Error('PROMOTION_CATALOG_PRICE_REQUIRED');
    const catalogReferenceCents = optionalCatalogReferenceCents(catalogReference);
    const promoOnlyPrice = (!hasBasePrice || (usesBrandPriority && !hasCataloguePrice)) && !referencePriceApplied && !matchingMirrors.length && !isPromoLine
      ? (variant
          ? (hasValidPromoPrice(variant.promotionalPrice) ? variant.promotionalPrice : null)
          : (hasValidPromoPrice(product.promotionalPrice) ? product.promotionalPrice : null))
      : null;
    let ordinary: number | null = null;
    let effectiveBasePriceCents: number | null = null;
    if (usesBrandPriority) {
      if (isPromoLine) {
        const promoBase = hasCataloguePrice
          ? computeBrandDefaultPrice(cataloguePrice, brandPolicy!.defaultDiscountRate)
          : hasBasePrice ? basePrice : null;
        if (promoBase != null && validPrice(promoBase)) {
          ordinary = calculatePrice({ basePrice: promoBase, tier: undefined, personalDiscountRate: null, brandDiscountRate: null, promotions: [] }).finalPrice;
          effectiveBasePriceCents = cents(promoBase);
        }
      } else if (hasCataloguePrice) {
        ordinary = calculatePrice({
          discountPolicy: 'brand_priority',
          basePrice: cataloguePrice!,
          brandDefaultDiscountRate: brandPolicy!.defaultDiscountRate,
          tier: eligibleUser ? user.tier : undefined,
          personalDiscountRate: eligibleUser ? user.discountRate : null,
          brandDiscountRate: brandRate,
          promotions,
          minimumSalePrice,
        }).finalPrice;
        effectiveBasePriceCents = cents(cataloguePrice!);
      } else if (promoOnlyPrice !== null) {
        ordinary = calculatePrice({ basePrice: promoOnlyPrice, tier: undefined, personalDiscountRate: null, brandDiscountRate: null, promotions: [], minimumSalePrice }).finalPrice;
        effectiveBasePriceCents = cents(promoOnlyPrice);
      }
    } else if (hasBasePrice) {
      ordinary = calculatePrice({ basePrice, tier: !isPromoLine && eligibleUser ? user.tier : undefined,
        personalDiscountRate: !isPromoLine && eligibleUser ? user.discountRate : null, brandDiscountRate: isPromoLine ? null : brandRate,
        promotions: isPromoLine ? [] : promotions, minimumSalePrice }).finalPrice;
      effectiveBasePriceCents = cents(basePrice);
    } else if (promoOnlyPrice !== null) {
      ordinary = calculatePrice({ basePrice: promoOnlyPrice, tier: undefined,
        personalDiscountRate: null, brandDiscountRate: null,
        promotions: [], minimumSalePrice }).finalPrice;
      effectiveBasePriceCents = cents(promoOnlyPrice);
    }
    const ordinaryCents = ordinary == null ? null : cents(ordinary);
    ordinaryUnitPricesCents.push(ordinaryCents);
    if (referencePriceApplied) identity.referencePriceApplied = true;
    const legacyPromotionUnitPriceOverridesCents: Record<string, number> = {};
    if (referencePriceApplied && referencePromotionId) {
      const referencePromotion = promotionById.get(referencePromotionId);
      if (!referencePromotion || !validPrice(product.originalPrice)) throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      const unitPriceCents = Math.round((product.originalPrice * referencePromotion.value + Number.EPSILON) * 100);
      if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents <= 0) throw new Error('REFERENCE_PRICE_PROMOTION_INVALID');
      legacyPromotionUnitPriceOverridesCents[referencePromotionId] = unitPriceCents;
    }
    return { id: key, sourceLineId: String(index), databasePromotionEligible: !isPromoLine,
      productId: product.id, variantId: variant?.id ?? null, quantity: requested.quantity, unitPriceCents: ordinaryCents,
      basePriceCents: effectiveBasePriceCents, ...(catalogReferenceCents === null ? {} : { catalogReferenceCents }),
      ...(validPrice(minimumSalePrice) ? { minimumUnitCents: cents(minimumSalePrice) } : {}),
      ...(Object.keys(legacyPromotionUnitPriceOverridesCents).length ? { legacyPromotionUnitPriceOverridesCents } : {}) };
  });
  const campaigns = [...bound.values()].filter((campaign) => campaign.status === 'active' && campaign.startsAt <= now && campaign.endsAt > now)
    .map((campaign) => ({ ...campaign, bindings: campaign.bindings.filter((binding, i, all) => all.findIndex((b) => b.productId === binding.productId && b.variantId === binding.variantId) === i) }));
  if (request.previewCampaign) {
    const candidate = request.previewCampaign;
    if (!candidate.id || !candidate.definition || !Array.isArray(candidate.bindings)) throw new Error('INVALID_PROMOTION_PREVIEW');
    const definition = parsePromotionDefinition(candidate.definition);
    validatePromotionBindings(definition, candidate.bindings);
    const cartKeys = new Set(lines.map((line) => JSON.stringify([line.productId, line.variantId])));
    if (candidate.bindings.some((binding) => cartKeys.has(JSON.stringify([binding.productId, binding.variantId])))) {
      campaigns.splice(0, campaigns.length, ...campaigns.filter((campaign) => campaign.id !== candidate.id));
      campaigns.push({ ...candidate, status: 'active', definition });
    }
  }
  // The evidence is a normalized, repeatable record of every value read and passed to the solver.
  const legacySourceLines: UnifiedLegacySourceLine[] = request.lines.map((requested, index) => {
    const identity = resolvedSources[index].identity;
    const ordinary = lines[index];
    return { id: String(index), productId: identity.productId, variantId: identity.variantId, quantity: identity.quantity,
      unitPriceCents: ordinary.unitPriceCents,
      product: { id: identity.productId, variantId: identity.variantId ?? undefined, brand: identity.brand,
        catalogNumber: identity.catalogNumber, name: identity.name, spec: identity.spec,
        category: identity.category ?? undefined, subcategory: identity.subcategory ?? undefined,
        hasProductPromotionalPrice: identity.hasProductPromotionalPrice,
        catalogReferenceCents: ordinary.catalogReferenceCents, minimumUnitCents: ordinary.minimumUnitCents,
        price: ordinary.unitPriceCents === null ? null : ordinary.unitPriceCents / 100, serverVerified: true },
      isQuickOrder: false, promoMark: requested.promoMark ?? null };
  });
  const staticPromotionPlan = buildUnifiedLegacyPromotionCandidates(legacySourceLines, now, undefined, undefined,
    new Set(campaigns.filter((campaign) => campaign.status === 'active' && campaign.startsAt <= now && campaign.endsAt > now)
      .flatMap((campaign) => campaign.bindings.map(promotionSkuKey))));
  for (const candidate of staticPromotionPlan.candidates) {
    const addon = candidate.addonSelection;
    if (addon) {
      const rule = PROMOTION_RULES.find((entry) => entry.type === 'addon' && `legacy-cart:${entry.id}` === addon.ruleId);
      if (!rule || rule.type !== 'addon' || addon.ruleId !== candidate.promotionId) throw new Error('INVALID_PROMOTION_CANDIDATE');
      const selected = new Map<string, number>();
      for (const entry of addon.selections) {
        const source = legacySourceLines.find((line) => line.id === entry.sourceLineId);
        if (!source || source.productId !== entry.productId || source.variantId !== entry.variantId || !isAddonProduct(rule, source.product)
          || (source.promoMark && source.promoMark.ruleId !== rule.id)) throw new Error('INVALID_PROMOTION_CANDIDATE');
        const option = rule.addonOptions?.find((item) => item.catalogNumber === source.product.catalogNumber);
        const perSelection = option?.quantity ?? rule.addonQuantityPerTrigger ?? 1;
        if ((rule.addonOptions?.length && !option) || entry.perSelection !== perSelection
          || !Number.isSafeInteger(entry.quantity) || entry.quantity <= 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
        const count = (selected.get(entry.sourceLineId) ?? 0) + entry.quantity;
        if (!Number.isSafeInteger(count) || count > source.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
        selected.set(entry.sourceLineId, count);
      }
      if (candidate.sharedQuota && JSON.stringify(candidate.sharedQuota.selections) !== JSON.stringify(addon.selections)) throw new Error('INVALID_PROMOTION_CANDIDATE');
    }
    const witness = candidate.sharedQuota;
    if (!witness) continue;
    for (const entry of witness.baselineSelections) {
      const source = legacySourceLines.find((line) => line.id === entry.sourceLineId);
      if (!source || !source.promoMark || source.productId !== entry.productId || source.variantId !== entry.variantId
        || source.quantity !== entry.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
    }
    const used = new Map<string, number>();
    for (const entry of [...witness.qualifiers, ...witness.selections]) {
      const source = legacySourceLines.find((line) => line.id === entry.sourceLineId);
      if (!source || source.productId !== entry.productId || source.variantId !== entry.variantId
        || ('brand' in entry && (source.product.brand !== entry.brand || source.product.catalogNumber !== entry.catalogNumber
          || source.product.name !== entry.name || (entry.category !== undefined && entry.category !== source.product.category)
          || (entry.subcategory !== undefined && entry.subcategory !== source.product.subcategory)
          || (entry.spec !== undefined && entry.spec !== source.product.spec)
          || (entry.hasProductPromotionalPrice !== undefined && entry.hasProductPromotionalPrice !== Boolean(source.product.hasProductPromotionalPrice))))) throw new Error('INVALID_PROMOTION_CANDIDATE');
      const next = (used.get(entry.sourceLineId) ?? 0) + entry.quantity;
      if (!Number.isSafeInteger(next) || next > source.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
      used.set(entry.sourceLineId, next);
    }
  }
  // IDs come from different stores; an overlap would make a selected winner's
  // source ambiguous to the coupon policy and must not be guessed.
  const dbPromotionIds = new Set([...promotionRows.map((promotion) => promotion.id), ...campaigns.map((campaign) => campaign.id)]);
  if (staticPromotionPlan.evidence.some((rule) => dbPromotionIds.has(rule.id))) throw new Error('UNIFIED_PROMOTION_ID_COLLISION');
  campaigns.sort((a, b) => a.id.localeCompare(b.id));
  const prepared = prepareUnifiedPromotionPricing(lines, campaigns, now, staticPromotionPlan.candidates);
  const bestPlan = prepared.solve(request.optionalCoverage);
  // Cart preview first identifies rows that need inquiry. Its existing second
  // pass prices the remaining rows without those rows in the cart.
  const needsCoveragePass = request.includeCartView && bestPlan.omitted.size > 0;
  const { plan, cartView } = !needsCoveragePass && (excludedPromotionIds || request.includeCartView)
    ? selectCartPromotionPlan(prepared, bestPlan, {
      lines, lockedActivities, markedSources, optionalCoverage: request.optionalCoverage, excludedPromotionIds, includeCartView: request.includeCartView,
      activities: new Map([
        ...campaigns.map((campaign) => [campaign.id, { name: campaign.name }] as const),
        ...PROMOTION_RULES.map((rule) => [`legacy-cart:${rule.id}`, { name: rule.name,
          ...(rule.type === 'addon' && rule.sharedQuotaGroup ? { sharedQuotaGroup: rule.sharedQuotaGroup } : {}) }] as const),
      ]),
    }) : { plan: bestPlan };
  const pricing = plan.pricing;
  const staticAllocations = new Map(staticPromotionPlan.candidates.map((candidate) =>
    [JSON.stringify([candidate.promotionId, candidate.allocationId]), candidate]));
  const staticIds = new Set(staticPromotionPlan.evidence.map((rule) => rule.id));
  for (const candidate of plan.selected) {
    if (!staticIds.has(candidate.promotionId)) continue;
    staticAllocations.set(JSON.stringify([candidate.promotionId, candidate.allocationId]), candidate);
  }
  const evidence: UnifiedPricingEvidence = { at: now.toISOString(), userId: request.userId ?? null, referencePricePromotionId: referencePromotionId,
    products: products.map((p) => ({ id: p.id, pricingMode: p.pricingMode, price: p.price, promotionalPrice: p.promotionalPrice, minimumSalePrice: p.minimumSalePrice, originalPrice: p.originalPrice, brand: p.brand, subBrand: p.subBrand,
      variants: p.variants.map((v) => ({ id: v.id, price: v.price, promotionalPrice: v.promotionalPrice, minimumSalePrice: v.minimumSalePrice, originalPrice: v.originalPrice })).sort((a, b) => a.id.localeCompare(b.id)),
      promotionLinks: (promotionLinksByProduct.get(p.id) ?? []).sort((a, b) => a.id.localeCompare(b.id)) })).sort((a, b) => a.id.localeCompare(b.id)),
    user: user ? { tier: user.tier, discountRate: user.discountRate, brandDiscounts: user.brandDiscounts, isFrozen: user.isFrozen } : null,
    brandPolicies: [...new Map(brandRows.map((row) => [row.id, {
      id: row.id, name: row.name, isActive: row.isActive,
      defaultDiscountRate: row.defaultDiscountRate, supplierQuoteRequiredAbove: row.supplierQuoteRequiredAbove,
    }])).values()].sort((a, b) => a.id.localeCompare(b.id)),
    items: resolvedSources.map(({ identity }) => identity),
    promotions: promotionRows.map((p) => ({ id: p.id, name: p.name, type: p.type, value: p.value, status: p.status,
      startsAt: new Date(p.startsAt).toISOString(), endsAt: new Date(p.endsAt).toISOString(), priority: p.priority, exclusive: p.exclusive,
      ruleDefinition: p.ruleDefinition, ruleVersion: p.ruleVersion,
      bindings: p.products.map((b) => ({ bindingId: b.id, productId: b.productId, variantId: b.variantId, groupKey: b.groupKey }))
        .sort((a, b) => JSON.stringify([a.productId, a.variantId, a.groupKey]).localeCompare(JSON.stringify([b.productId, b.variantId, b.groupKey]))) })).sort((a, b) => a.id.localeCompare(b.id)),
    campaigns,
    legacyCartPromotions: staticPromotionPlan.evidence.map(({ canonicalConfig, ...rule }) => ({ ...rule, versionHash: legacyRuleCanonicalHash(canonicalConfig) })),
    legacyCartCandidates: [...staticAllocations.values()].map((candidate) => {
      if (!candidate.qualifierSourceLineIds) return candidate;
      const normalized = { ...candidate };
      delete normalized.qualifierSourceLineIds;
      return normalized;
    }),
    legacyPromotions: legacyPromotions.sort((a, b) => a.skuKey.localeCompare(b.skuKey) || a.id.localeCompare(b.id)),
    lines, ordinaryUnitPricesCents,
    ...(!needsCoveragePass && excludedPromotionIds ? { excludedPromotionIds } : {}) };
  const skipHash = request.skipEvidenceHash === true;
  const evidenceHash = skipHash
    ? ''
    : createHash('sha256').update(canonical(Object.fromEntries(Object.entries(evidence).filter(([key]) => key !== 'at')))).digest('hex');
  const unitPriceAllocations: UnifiedPricingSnapshot['unitPriceAllocations'] = skipHash
    ? []
    : (() => {
      const bySku = new Map(lines.map((line) => [JSON.stringify([line.productId, line.variantId]), line]));
      return pricing.lines.map((line) => {
        const key = JSON.stringify([line.productId, line.variantId]);
        const source = bySku.get(key);
        if (!source) throw new Error('INVALID_PROMOTION_PLAN');
        const rawBands = line.priceBands ?? (source.unitPriceCents == null ? null : [{ unitCents: source.unitPriceCents, quantity: line.quantity, source: 'ordinary' as const }]);
        if (!rawBands) return { productId: line.productId, variantId: line.variantId, quantity: line.quantity,
          ordinaryUnitPriceCents: source.unitPriceCents, reconstructable: false, priceBands: null };
        const bands = rawBands.map((band) => ({ quantity: band.quantity, unitPriceCents: band.unitCents,
          promotionId: band.source === 'promotion' ? line.promotionId : null,
          ...('sourceLineId' in band && band.sourceLineId ? { sourceLineId: band.sourceLineId } : {}) }));
        const quantity = bands.reduce((sum, band) => sum + band.quantity, 0);
        const total = bands.reduce((sum, band) => sum + band.quantity * band.unitPriceCents, 0);
        if (quantity !== line.quantity || total !== line.totalAfterCents || bands.some((band) => !Number.isSafeInteger(band.quantity)
          || band.quantity <= 0 || !Number.isSafeInteger(band.unitPriceCents) || band.unitPriceCents < 0)) {
          return { productId: line.productId, variantId: line.variantId, quantity: line.quantity,
            ordinaryUnitPriceCents: source.unitPriceCents, reconstructable: false, priceBands: null };
        }
        return { productId: line.productId, variantId: line.variantId, quantity: line.quantity,
          ordinaryUnitPriceCents: source.unitPriceCents, reconstructable: true, priceBands: bands };
      });
    })();
  return { items: resolvedSources.map(({ identity }) => identity), evidence, evidenceHash, pricing, unitPriceAllocations,
    ...(cartView ? { cartView } : {}),
    ...(plan.omitted.size ? { omittedSkuKeys: [...plan.omitted] } : {}) };
}
