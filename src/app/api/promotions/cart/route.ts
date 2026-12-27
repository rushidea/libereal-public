import { NextRequest, NextResponse } from 'next/server';
import { foundationEnabled, promotionError, STOREFRONT_PRODUCT_SQL, withPromotionRepository } from '@/lib/promotion-repository';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { auth } from '@/lib/auth';
import { requireActiveSession } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { discountPricingFailure, resolveBrandPricingPolicy } from '@/lib/pricing';
import { requiresBrandQuoteForProduct } from '@/lib/supplier-quote-policy';
import { explicitBrandDiscount } from '@/lib/discount-brand-catalog';
import { createUnifiedPricingSnapshot, resolveCartCatalogOfferTargets, resolveUnifiedPricingSources,
  type BrandPolicyRow, type UnifiedPricingRequestLine, type UnifiedPricingUserRow } from '@/lib/unified-pricing-snapshot';
import { promotionSkuKey, sameSkuAddonPriceLabel, sameSkuAddonUnitPrice } from '@/data/promotion-foundation';
import { allocateUnifiedBandsToSources } from '@/lib/unified-price-band-sources';
import { unifiedPromotionRuntimeEnabled } from '@/lib/unified-promotion-config';
import { getPromotionQualificationViews } from '@/lib/cart-promotions/qualification';
import { CART_ADDON_RULES, PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import { resolveIsFormalMember } from '@/lib/product-display';
import { hasValidPromoPrice } from '@/lib/cart-promotions/matching';
import type { CartLine } from '@/lib/cart-promotions/types';
import type { CartLinePromotion } from '@/lib/cart-promotions/cart-pricing-view';
import { INVALID_PROMOTION_PREFERENCE, parsePromotionPreference, PROMOTION_PREFERENCE_UNAVAILABLE } from '@/lib/cart-promotions/promotion-preference';

/** 公开接口只返回活动参数及商品身份，不返回数据库价格或客户资料。 */
type CartPreviewDependencies = { ready: boolean; client: typeof prisma; userId: () => Promise<string | null | NextResponse> };

async function sessionUserId(): Promise<string | null | NextResponse> {
  const session = await auth();
  if (!session?.user) return null;
  const user = await requireActiveSession();
  return user instanceof NextResponse ? user : user.id;
}

async function post(req: NextRequest, dependencies: CartPreviewDependencies) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const requests = await getEphemeralStore().increment(`promotion-bindings:${ip}:${Math.floor(Date.now() / 60000)}`, 60000);
    if (requests > 120) return NextResponse.json({ error: '请求较频繁，请稍后重试' }, { status: 429 });
    let body: unknown;
    try { body = await req.json(); } catch { return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 }); }
    const envelope = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
    const items = envelope ? envelope.items : body;
    if (!Array.isArray(items) || items.length > 200) return NextResponse.json({ error: '商品列表无效' }, { status: 400 });
    const promotionPreference = parsePromotionPreference(envelope?.promotionPreference);
    if (promotionPreference && !dependencies.ready) return NextResponse.json({ error: '购物车活动暂时不可用，请稍后重试', code: 'PROMOTION_UNIFIED_RUNTIME_REQUIRED' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } });
    if (dependencies.ready) {
      const userId = await dependencies.userId();
      if (userId instanceof NextResponse) return userId;
      const lines: UnifiedPricingRequestLine[] = items.map((raw: unknown) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('INVALID_PROMOTION_INPUT');
        const item = raw as Record<string, unknown>;
        if (!Number.isSafeInteger(item.quantity) || (item.quantity as number) <= 0) throw new Error('INVALID_PROMOTION_INPUT');
        const mark = item.promoMark;
        if (mark != null && (typeof mark !== 'object' || Array.isArray(mark) || typeof (mark as Record<string, unknown>).ruleId !== 'string')) throw new Error('UNIFIED_PROMO_MARK_INVALID');
        return { productId: typeof item.productId === 'string' ? item.productId : null,
          catalogNumber: typeof item.catalogNumber === 'string' ? item.catalogNumber : null,
          brand: typeof item.brand === 'string' ? item.brand : null,
          variantId: typeof item.variantId === 'string' ? item.variantId : null, quantity: item.quantity as number,
          promoMark: mark == null ? null : mark as UnifiedPricingRequestLine['promoMark'] };
      });
      if (!lines.length) {
        if (promotionPreference) throw new Error(PROMOTION_PREFERENCE_UNAVAILABLE);
        return NextResponse.json({ enabled: true, unified: true, lineTotals: [], lineBands: [], ordinaryLineTotals: [],
          total: 0, statuses: [], linePromotions: [], appliedGroups: [], alternativePlans: [] }, { headers: { 'Cache-Control': 'no-store' } });
      }
      const startedAt = performance.now();
      let resolveMs = 0;
      let solveMs = 0;
      const data = await dependencies.client.$transaction(async (tx) => {
        const resolveStart = performance.now();
        const resolvedSources = await resolveUnifiedPricingSources(tx, lines);
        const identities = resolvedSources.map(({ identity }) => identity);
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
        const brandById = new Map(loadedBrandRows.map((row) => [row.id, row]));
        const brandByName = new Map(loadedBrandRows.map((row) => [row.name, row]));
        // Minimal mocks may only stub brand.findUnique; resolve deduplicated brands safely in that fallback.
        const brandRows: BrandPolicyRow[] = [...loadedBrandRows];
        const canBatchBrands = Boolean(tx.brand?.findMany);
        const uncertain = new Set<string>(); const inquiry = new Set<string>();
        for (const [index, { identity: item, product, variant }] of resolvedSources.entries()) {
          const cataloguePrice = variant ? variant.originalPrice : product.originalPrice;
          const promo = variant ? variant.promotionalPrice : product.promotionalPrice;
          let brandPolicy: BrandPolicyRow | null = product.brandRecordId
            ? brandById.get(product.brandRecordId) ?? null
            : brandByName.get(product.brand) ?? null;
          if (!canBatchBrands && !brandPolicy) {
            const fetched = await resolveBrandPricingPolicy(tx, product);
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
          if (requiresQuote) { inquiry.add(item.id); continue; }
          const base = variant ? variant.price : product.price;
          const hasBrandDefaultBase = Boolean(brandPolicy?.defaultDiscountRate != null && hasValidPromoPrice(cataloguePrice));
          const hasPromoFallback = !lines[index].promoMark && hasValidPromoPrice(promo);
          if (!hasValidPromoPrice(base) && !hasBrandDefaultBase && !hasPromoFallback) uncertain.add(item.id);
        }
        resolveMs = performance.now() - resolveStart;
        const solveStart = performance.now();
        const now = new Date();
        const optional = new Set(uncertain);
        const candidates = identities.flatMap((item, index) => inquiry.has(item.id) ? [] : [index]);
        const preloadedUser = userId && !tx.user?.findUnique ? undefined : user;
        const run = (indices: number[], optionalCoverage?: ReadonlySet<string>) => createUnifiedPricingSnapshot(tx,
          { lines: indices.map((index) => lines[index]), userId, now, optionalCoverage, includeCartView: true,
            excludedPromotionIds: promotionPreference?.excludedPromotionIds,
            skipEvidenceHash: true,
            preloaded: {
              resolvedSources: indices.map((index) => resolvedSources[index]),
              ...(preloadedUser !== undefined ? { user: preloadedUser } : {}),
              brandRows,
            } });
        let indices = candidates;
        let snapshot = indices.length ? await run(indices, optional) : null;
        if (snapshot?.omittedSkuKeys?.length) {
          const omitted = new Set(snapshot.omittedSkuKeys);
          indices = candidates.filter((index) => !omitted.has(identities[index].id));
          snapshot = indices.length ? await run(indices) : null;
        }
        solveMs = performance.now() - solveStart;
        const stockBySku = new Map<string, { quantity: number; available: boolean; stock: number | null }>();
        for (const index of indices) {
          const item = identities[index]; const current = stockBySku.get(item.id) ?? { quantity: 0, available: item.available, stock: item.stockQuantity };
          current.quantity += item.quantity;
          if (!Number.isSafeInteger(current.quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
          stockBySku.set(item.id, current);
        }
        for (const item of stockBySku.values()) {
          if (!item.available) throw new Error('UNIFIED_PRODUCT_OUT_OF_STOCK');
          if (item.stock !== null && item.stock >= 0 && item.stock < item.quantity) throw new Error('UNIFIED_INSUFFICIENT_STOCK');
        }
        const qualificationLines = new Map<string, CartLine>();
        const lineTotals: Array<number | null> = lines.map(() => null);
        const lineBands: Array<Array<{ quantity: number; unitPriceCents: number }> | null> = lines.map(() => null);
        const ordinaryLineTotals: Array<number | null> = lines.map(() => null);
        const linePromotions: CartLinePromotion[][] = lines.map(() => []);
        if (!snapshot) {
          if (promotionPreference) throw new Error(PROMOTION_PREFERENCE_UNAVAILABLE);
          return { enabled: true, unified: true, lineTotals, lineBands, ordinaryLineTotals, total: 0, statuses: [], linePromotions,
            appliedGroups: [], alternativePlans: [] };
        }
        for (const index of indices) { lineTotals[index] = 0; lineBands[index] = []; }
        for (const result of snapshot.pricing.lines) {
          const sources = snapshot.items.flatMap((item, index) => promotionSkuKey(item) === promotionSkuKey(result)
            ? [{ sourceIndex: index, quantity: item.quantity, semantics: JSON.stringify({ price: snapshot.evidence.ordinaryUnitPricesCents[index], mark: lines[indices[index]].promoMark ?? null }) }] : []);
          if (!result.priceBands) throw new Error('UNIFIED_PRICE_BANDS_UNSUPPORTED');
          for (const part of allocateUnifiedBandsToSources(result.priceBands, sources)) {
            const index = indices[part.sourceIndex]; const total = part.band.unitCents * part.quantity;
            if (!Number.isSafeInteger(total) || !Number.isSafeInteger(lineTotals[index]! + total)) throw new Error('INVALID_PROMOTION_AMOUNT');
            lineTotals[index] = lineTotals[index]! + total;
            lineBands[index]!.push({ quantity: part.quantity, unitPriceCents: part.band.unitCents });

          }
        }
        const selectedSources = new Map<string, { ruleId: string; quantity: number }>();
        snapshot.pricing.promotionIds.forEach((promotionId, index) => {
          const allocationId = snapshot.pricing.allocationIds[index];
          const candidate = snapshot.evidence.legacyCartCandidates.find((entry) => entry.promotionId === promotionId && entry.allocationId === allocationId);
          if (!candidate?.addonSelection) return;
          const rule = CART_ADDON_RULES.find((entry) => `legacy-cart:${entry.id}` === candidate.addonSelection!.ruleId);
          if (!rule) return;
          for (const entry of candidate.addonSelection.selections) {
            const existing = selectedSources.get(entry.sourceLineId);
            if (existing && existing.ruleId !== rule.id) throw new Error('INVALID_PROMOTION_CANDIDATE');
            const quantity = (existing?.quantity ?? 0) + entry.quantity;
            if (!Number.isSafeInteger(quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
            selectedSources.set(entry.sourceLineId, { ruleId: rule.id, quantity });
          }
        });
        snapshot.items.forEach((identity, localIndex) => {
          const index = indices[localIndex]; const explicitMark = lines[index].promoMark;
          const selected = selectedSources.get(String(localIndex));
          if (selected && selected.quantity > identity.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
          const base = { id: String(index), product: { id: identity.productId, variantId: identity.variantId ?? undefined,
            brand: identity.brand, catalogNumber: identity.catalogNumber, name: identity.name, spec: identity.spec,
            category: identity.category ?? undefined, subcategory: identity.subcategory ?? undefined,
            hasProductPromotionalPrice: identity.hasProductPromotionalPrice,
            price: snapshot.evidence.ordinaryUnitPricesCents[localIndex] == null ? null : snapshot.evidence.ordinaryUnitPricesCents[localIndex]! / 100,
            serverVerified: true } };
          const cartQuotaMark = explicitMark && CART_ADDON_RULES.some((rule) =>
            rule.id === explicitMark.ruleId && rule.sharedQuotaBasis === 'cart');
          if (explicitMark && !cartQuotaMark) qualificationLines.set(`${index}:marked`, { ...base, quantity: identity.quantity, promoMark: explicitMark });
          else {
            const selectedQuantity = selected?.quantity ?? 0;
            if (selectedQuantity) {
              const rule = CART_ADDON_RULES.find((entry) => entry.id === selected!.ruleId);
              if (!rule) throw new Error('INVALID_PROMOTION_CANDIDATE');
              qualificationLines.set(`${index}:automatic`, { ...base, quantity: selectedQuantity, promoMark: { ruleId: rule.id, price: rule.addonPrice } });
            }
            if (identity.quantity > selectedQuantity) qualificationLines.set(`${index}:ordinary`, { ...base, quantity: identity.quantity - selectedQuantity, promoMark: null });
          }
        });
        if (lineTotals.reduce<number>((sum, cents) => sum + (cents ?? 0), 0) !== snapshot.pricing.totalCents) throw new Error('INVALID_PROMOTION_PLAN');
        snapshot.evidence.ordinaryUnitPricesCents.forEach((unit, index) => {
          if (unit !== null) { const total = unit * lines[indices[index]].quantity; if (!Number.isSafeInteger(total)) throw new Error('INVALID_PROMOTION_AMOUNT'); ordinaryLineTotals[indices[index]] = total; }
        });
        const names = new Map([...snapshot.evidence.promotions.map((rule) => [rule.id, rule.name] as const),
          ...snapshot.evidence.legacyCartPromotions.map((rule) => [rule.id, rule.name] as const)]);
        const databaseCampaigns = new Set(snapshot.evidence.promotions.map((promotion) => promotion.id));
        const sameSkuPrices = new Map(snapshot.evidence.campaigns.map((rule) => [rule.id, sameSkuAddonUnitPrice(rule.definition)]));
        const sameSkuPriceMatches = new Map<string, boolean>();
        for (const line of snapshot.pricing.lines) {
          const id = line.promotionId;
          const configuredUnit = id ? sameSkuPrices.get(id) : null;
          if (!id || configuredUnit == null) continue;
          for (const band of line.priceBands ?? []) {
            if (band.source !== 'promotion') continue;
            const matches = (sameSkuPriceMatches.get(id) ?? true) && band.unitCents === configuredUnit;
            sameSkuPriceMatches.set(id, matches);
          }
        }
        const statuses = snapshot.pricing.promotionIds.map((id, index) => {
          const sameSkuPrice = sameSkuPrices.get(id);
          const message = sameSkuPrice == null ? '活动已应用' : sameSkuPriceMatches.get(id)
            ? `同款加价购 · ${sameSkuAddonPriceLabel(sameSkuPrice)}` : '同款加价购';
          return { id: `activity-${index}`, name: names.get(id) ?? '促销活动',
            ...(databaseCampaigns.has(id) ? { campaignId: id } : {}),
            version: 0, qualified: true, groups: [], discountedQuantity: 0, discountCents: 0, message };
        });
        const qualifications = getPromotionQualificationViews([...qualificationLines.values()], CART_ADDON_RULES, now).map((view) => {
          const rule = CART_ADDON_RULES.find((entry) => entry.id === view.ruleId)!;
          return { ...view, name: rule.name, options: rule.addonOptions ?? [],
            canChooseAddon: view.canChooseAddon && !(rule.sharedQuotaMode === 'selection' && !rule.addonOptions?.length) };
        });
        snapshot.cartView?.linePromotions.forEach((entries, index) => { linePromotions[indices[index]] = entries; });
        const appliedGroups = snapshot.cartView?.appliedGroups.map((group) =>
          ({ ...group, lineIndices: group.lineIndices.map((index) => indices[index]) })) ?? [];
        return { enabled: true, unified: true, lineTotals, lineBands, ordinaryLineTotals, total: snapshot.pricing.totalCents, statuses, qualifications,
          linePromotions, appliedGroups, alternativePlans: snapshot.cartView?.alternativePlans ?? [] };
      });
      const totalMs = performance.now() - startedAt;
      const serverTiming = `resolve;dur=${resolveMs.toFixed(1)}, solve;dur=${solveMs.toFixed(1)}, total;dur=${totalMs.toFixed(1)}`;
      return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store', 'Server-Timing': serverTiming } });
    }
    const data = withPromotionRepository((repository, db) => db.transaction(() => {
      const resolved = items.map((raw: unknown, index: number) => {
        if (!raw || typeof raw !== 'object') throw new Error('INVALID_PROMOTION_PRODUCT');
        const item = raw as Record<string, unknown>;
        const productId = typeof item.productId === 'string' ? item.productId : '';
        const catalog = typeof item.catalogNumber === 'string' ? item.catalogNumber : '';
        const brand = typeof item.brand === 'string' ? item.brand : '';
        const variantId = typeof item.variantId === 'string' ? item.variantId : null;
        const unresolved = { id: String(index), productId: '', variantId: null };
        if (variantId) {
          const variant = db.prepare(`SELECT v.id, v.productId, p.catalogNumber FROM ProductVariant v JOIN Product p ON p.id=v.productId
            WHERE v.id=? AND v.isActive=1 AND ${STOREFRONT_PRODUCT_SQL}`).get(variantId) as { id: string; productId: string; catalogNumber: string } | undefined;
          if (!variant) {
            if (!db.prepare('SELECT 1 FROM ProductVariant WHERE id = ?').get(variantId)) throw new Error('INVALID_PROMOTION_VARIANT');
            return unresolved;
          }
          if (productId && productId !== variant.productId && productId !== variant.catalogNumber) throw new Error('INVALID_PROMOTION_VARIANT');
          return { id: String(index), productId: variant.productId, variantId: variant.id };
        }
        const matches = db.prepare(`SELECT p.id FROM Product p WHERE ${STOREFRONT_PRODUCT_SQL}
          AND (p.id = @productId OR (p.catalogNumber = @catalog AND p.brand = @brand
            AND NOT EXISTS (SELECT 1 FROM Product known WHERE known.id = @productId))) LIMIT 2`)
          .all({ productId, catalog: catalog || productId, brand }) as Array<{ id: string }>;
        return matches.length === 1 ? { id: String(index), productId: matches[0].id, variantId: null } : unresolved;
      });
      return { resolved, campaigns: repository.activeForProducts(resolved.map((item) => item.productId).filter(Boolean)) };
    })());
    // The legacy browser renderer does not preserve marked-row exclusion when
    // applying returned campaigns. Block exact catalog bindings for every row.
    const catalogApplies = data.resolved.some((item) => data.campaigns.some((campaign) => campaign.definition.priceBasis === 'catalog'
      && campaign.bindings.some((binding) => binding.productId === item.productId && binding.variantId === item.variantId)));
    if (catalogApplies) return NextResponse.json({ error: '购物车活动暂时不可用，请稍后重试', code: 'PROMOTION_UNIFIED_RUNTIME_REQUIRED' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } });
    const now = new Date();
    if (PROMOTION_RULES.some((rule) => rule.type === 'stack-discount' && rule.discountBasis === 'catalog-price' && getRuleLifecycle(rule, now) === 'active')) {
      const showVariantPrices = data.resolved.some((line) => line.variantId) && await resolveIsFormalMember();
      const catalogOfferTargets = await resolveCartCatalogOfferTargets(dependencies.client, data.resolved, now, showVariantPrices);
      if (!foundationEnabled() || !data.campaigns.length) return NextResponse.json({ enabled: false, catalogOfferTargets },
        { headers: { 'Cache-Control': 'no-store' } });
      if (Object.keys(catalogOfferTargets).length) return NextResponse.json({ error: '购物车活动暂时不可用，请稍后重试', code: 'PROMOTION_UNIFIED_RUNTIME_REQUIRED' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    if (!foundationEnabled()) return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json({ enabled: true, ...data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof Error && error.message === INVALID_PROMOTION_PREFERENCE) return NextResponse.json({ error: '优惠方案格式无效', code: error.message },
      { status: 400, headers: { 'Cache-Control': 'no-store' } });
    if (error instanceof Error && error.message === PROMOTION_PREFERENCE_UNAVAILABLE) return NextResponse.json({ error: '所选优惠方案已不可用，请刷新后重新选择', code: error.message },
      { status: 409, headers: { 'Cache-Control': 'no-store' } });
    if (error instanceof Error && ['UNIFIED_PRODUCT_OUT_OF_STOCK', 'UNIFIED_INSUFFICIENT_STOCK'].includes(error.message)) return NextResponse.json({ error: '部分商品库存不足，请调整购物车', code: error.message }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    if (error instanceof Error && ['PRODUCT_VARIANT_NOT_FOUND', 'UNIFIED_PRICING_PRODUCT_NOT_FOUND', 'PRODUCT_VARIANT_MISMATCH', 'PRODUCT_CATALOG_MISMATCH', 'PRODUCT_BRAND_MISMATCH', 'AMBIGUOUS_PRODUCT_CATALOG_NUMBER'].includes(error.message)) {
      return NextResponse.json(
        { error: '购物车中有商品或规格已更新或失效，请移除后重新添加', code: error.message },
        { status: 409, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (error instanceof Error && error.message === 'PROMOTION_COVERAGE_CONFLICT') return NextResponse.json({ error: '部分询价商品无法同时适用活动，请调整购物车后重试', code: error.message }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    const discountError = discountPricingFailure(error);
    if (discountError) return NextResponse.json({ error: discountError }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    const failure = promotionError(error);
    if (failure.status >= 500) console.error('[promotion bindings]', error);
    const code = error instanceof Error ? error.message : '';
    const limit = code === 'PROMOTION_ENUMERATION_LIMIT' || code === 'PROMOTION_SOLVER_LIMIT';
    return NextResponse.json({ error: failure.error, ...(limit ? { code } : {}) }, { status: failure.status });
  }
}

const productionPost = (req: NextRequest) => post(req, { ready: unifiedPromotionRuntimeEnabled(), client: prisma, userId: sessionUserId });
export const POST = Object.assign(productionPost, {
  forTest: (req: NextRequest, dependencies: Omit<CartPreviewDependencies, 'ready'>) => post(req, { ...dependencies, ready: true }),
});
