import type { ProductCartItem } from '@/context/CartContext';
import {
  calculateBoundPromotions,
  type BoundPromotion,
  type PromotionPricingLine,
  type PromotionStatus,
} from '@/data/promotion-calculation';
import { promotionSkuKey, sameSkuAddonPriceLabel, sameSkuAddonUnitPrice } from '@/data/promotion-foundation';
import { catalogPercentageCents } from '@/lib/promotion-catalog-pricing';
import { CART_ADDON_RULES } from './rules';
import { computePromoAdjustments, type PromoComputation } from './service';
import { getPromotionQualificationViews, type PromotionQualificationView } from './qualification';
import { toCartLines } from './detect';
import type { AppliedCartPromotionGroup, CartLinePromotion } from './cart-pricing-view';
import type { CartRuleCampaign, CartRulePack, CartRuleSkuMeta } from '@/app/api/promotions/cart-rules/route';

export type LocalAddonQualification = PromotionQualificationView & {
  name: string;
  options: Array<{ catalogNumber: string; price: number; quantity: number }>;
};

export type LocalPromotionProgressHint = {
  id: string;
  name: string;
  message: string;
  source: 'campaign' | 'static-rule';
};

export type LocalCartStockIssue = {
  index: number;
  item: ProductCartItem;
  kind: 'out_of_stock' | 'insufficient_stock';
  stockQuantity: number | null;
  requestedQuantity: number;
  message: string;
};

export type LocalCartPreview = PromoComputation & {
  isReferenceEstimate: true;
  loading: boolean;
  errorCode?: string;
  statuses: PromotionStatus[];
  qualifications: LocalAddonQualification[];
  appliedGroups: AppliedCartPromotionGroup[];
  linePromotions: CartLinePromotion[][];
  progressHints: LocalPromotionProgressHint[];
  serverLineTotals: Array<number | null>;
  serverLineBands: Array<Array<{ quantity: number; unitPrice: number }> | null>;
  serverOrdinaryLineTotals: Array<number | null>;
  serverTotal: number;
  skuStatuses: CartRuleSkuMeta[];
  referenceSubtotalCents: number;
  referenceDiscountCents: number;
  referenceTotalCents: number;
  unavailableItems: Array<{ index: number; item: ProductCartItem; reason: string }>;
  stockIssues: LocalCartStockIssue[];
  viewKey: string;
  retry: () => void;
};

export function makeCartRuleSelectorKey(
  item: Pick<ProductCartItem['product'], 'id' | 'variantId' | 'catalogNumber' | 'brand'>,
): string {
  return JSON.stringify([
    item.id?.trim() || null,
    item.variantId?.trim() || null,
    item.catalogNumber?.trim() || null,
    item.brand?.trim() || null,
  ]);
}

function matchSkuMeta(item: ProductCartItem, skuMap: ReadonlyMap<string, CartRuleSkuMeta>): CartRuleSkuMeta | null {
  const bySelector = skuMap.get(makeCartRuleSelectorKey(item.product));
  if (bySelector) return bySelector;
  const fallbackKey = JSON.stringify([item.product.id, item.product.variantId ?? null]);
  return skuMap.get(fallbackKey) ?? null;
}

function toBoundCampaign(campaign: CartRuleCampaign): BoundPromotion {
  return {
    id: campaign.id,
    name: campaign.name,
    version: campaign.version,
    status: 'active',
    priority: campaign.priority,
    exclusive: campaign.exclusive,
    startsAt: new Date(campaign.startsAt),
    endsAt: new Date(campaign.endsAt),
    definition: campaign.definition,
    bindings: campaign.bindings,
  };
}

/**
 * Pure browser-side evaluator for Plan C:
 * Uses public reference prices + public promotion rules to give 0ms estimates,
 * promotion grouping, addon eligibility, and progress hints in the cart.
 * Final member/brand/floor pricing is always verified by the server at /order.
 */
export function evaluateLocalCartPromotions(
  items: ProductCartItem[],
  rulePack: CartRulePack,
  options: { now?: Date; skuLookup?: ReadonlyMap<string, CartRuleSkuMeta>; retry?: () => void; viewKey?: string } = {},
): LocalCartPreview {
  const now = options.now ?? new Date();
  const retry = options.retry ?? (() => {});
  const skuMap = new Map<string, CartRuleSkuMeta>(options.skuLookup ? [...options.skuLookup.entries()] : []);
  for (const sku of rulePack.skus) {
    skuMap.set(sku.skuKey, sku);
    if (sku.productId !== null || sku.catalogNumber !== null) {
      skuMap.set(JSON.stringify([sku.productId, sku.variantId, sku.catalogNumber, sku.brand]), sku);
    }
  }

  const skuStatuses: CartRuleSkuMeta[] = [];
  const unavailableItems: Array<{ index: number; item: ProductCartItem; reason: string }> = [];
  const ordinaryUnitCents: Array<number | null> = items.map(() => null);
  const lineTotalsCents: Array<number | null> = items.map(() => null);
  const lineDiscountsCents: number[] = items.map(() => 0);
  const linePromotions: CartLinePromotion[][] = items.map(() => []);
  const groupMap = new Map<string, AppliedCartPromotionGroup>();
  const linePromotionLabels: Record<string, string[]> = {};
  const progressHints: LocalPromotionProgressHint[] = [];
  const statuses: PromotionStatus[] = [];

  const pricedIndices: number[] = [];
  const catalogEligibleIndices: Array<{ index: number; sku: CartRuleSkuMeta }> = [];
  const stockQtyBySku = new Map<string, number>();

  items.forEach((item, index) => {
    const sku = matchSkuMeta(item, skuMap);
    const fallbackMeta: CartRuleSkuMeta = {
      inputIndex: index,
      skuKey: JSON.stringify([item.product.id, item.product.variantId ?? null]),
      productId: item.product.id,
      variantId: item.product.variantId ?? null,
      catalogNumber: item.product.catalogNumber,
      brand: item.product.brand,
      pricingStatus: 'inquiry',
      publicUnitPriceCents: null,
      catalogReferenceCents: null,
      inStock: item.product.inStock,
      stockQuantity: null,
    };
    const resolved = sku ?? fallbackMeta;
    skuStatuses.push(resolved);
    if (resolved.pricingStatus === 'unavailable') {
      unavailableItems.push({ index, item, reason: resolved.reason ?? '该商品暂不可购买' });
      return;
    }
    if (resolved.pricingStatus !== 'priced' || !resolved.productId) return;

    pricedIndices.push(index);
    stockQtyBySku.set(resolved.skuKey, (stockQtyBySku.get(resolved.skuKey) ?? 0) + item.quantity);
    if (resolved.publicUnitPriceCents !== null && resolved.publicUnitPriceCents > 0) {
      ordinaryUnitCents[index] = resolved.publicUnitPriceCents;
      lineTotalsCents[index] = resolved.publicUnitPriceCents * item.quantity;
    } else if (resolved.catalogReferenceCents !== null && resolved.catalogReferenceCents > 0) {
      catalogEligibleIndices.push({ index, sku: resolved });
    }
  });

  const stockIssues: LocalCartStockIssue[] = [];
  for (const index of pricedIndices) {
    const resolved = skuStatuses[index];
    const requestedQuantity = stockQtyBySku.get(resolved.skuKey) ?? items[index].quantity;
    if (!resolved.inStock) {
      stockIssues.push({
        index,
        item: items[index],
        kind: 'out_of_stock',
        stockQuantity: resolved.stockQuantity,
        requestedQuantity,
        message: '当前缺货，请移除后再结算',
      });
    } else if (resolved.stockQuantity !== null && resolved.stockQuantity >= 0 && requestedQuantity > resolved.stockQuantity) {
      stockIssues.push({
        index,
        item: items[index],
        kind: 'insufficient_stock',
        stockQuantity: resolved.stockQuantity,
        requestedQuantity,
        message: `库存仅剩 ${resolved.stockQuantity}，当前已选 ${requestedQuantity}`,
      });
    }
  }

  // Separate catalog-basis campaigns from standard-basis campaigns because
  // catalog percentage rules compute from originalPrice rather than sale price.
  const boundCampaigns = rulePack.campaigns.map(toBoundCampaign);
  const catalogCampaigns = boundCampaigns.filter((c) => c.definition.priceBasis === 'catalog');
  const standardCampaigns = boundCampaigns.filter((c) => c.definition.priceBasis !== 'catalog');

  const dbClaimedIndices = new Set<number>();
  const dbDiscountedIndices = new Set<number>();

  const recordGroup = (id: string, name: string, lineIndex: number, savedCents: number, role: 'benefit' | 'qualifier') => {
    const existingLine = linePromotions[lineIndex].find((entry) => entry.id === id);
    if (existingLine) {
      existingLine.savedCents += savedCents;
      if (role === 'benefit') existingLine.role = 'benefit';
    } else {
      linePromotions[lineIndex].push({ id, name, role, savedCents });
    }
    const group = groupMap.get(id) ?? { id, name, savedCents: 0, lineIndices: [] };
    group.savedCents += savedCents;
    if (!group.lineIndices.includes(lineIndex)) group.lineIndices.push(lineIndex);
    groupMap.set(id, group);
  };

  // 1) Evaluate standard DB campaigns (non-addon rows only).
  const dbStandardLines: PromotionPricingLine[] = [];
  const lineIdToCartIndex = new Map<string, number>();
  for (const index of pricedIndices) {
    const item = items[index];
    const sku = skuStatuses[index];
    const unitCents = ordinaryUnitCents[index];
    if (item.addon || unitCents === null || !sku.productId) continue;
    const lineId = String(index);
    lineIdToCartIndex.set(lineId, index);
    dbStandardLines.push({
      id: lineId,
      productId: sku.productId,
      variantId: sku.variantId,
      quantity: item.quantity,
      unitPriceCents: unitCents,
      basePriceCents: unitCents,
      sameSkuGroupKey: promotionSkuKey({ productId: sku.productId, variantId: sku.variantId }),
    });
  }

  if (dbStandardLines.length && standardCampaigns.length) {
    try {
      const calc = calculateBoundPromotions(dbStandardLines, standardCampaigns, now, {
        reserveFreeUnitsInPriceOrder: true,
        exactMoneyAllocation: true,
      });
      for (const status of calc.statuses) {
        const campaign = standardCampaigns.find((c) => c.id === status.id);
        const sameSkuPrice = campaign ? sameSkuAddonUnitPrice(campaign.definition) : null;
        const message = status.discountCents > 0 && sameSkuPrice !== null
          ? `同款加价购 · ${sameSkuAddonPriceLabel(sameSkuPrice)}`
          : status.message;
        statuses.push({ ...status, message });
        if (!status.qualified && status.groups.some((g) => g.current > 0 && g.remaining > 0)) {
          progressHints.push({ id: status.id, name: status.name, message: status.message, source: 'campaign' });
        }
      }
      for (const [lineId, allocations] of Object.entries(calc.lineAllocations)) {
        const cartIndex = lineIdToCartIndex.get(lineId);
        if (cartIndex === undefined) continue;
        const lineNameLabels: string[] = [];
        let totalLineSaved = 0;
        for (const alloc of allocations) {
          const campaign = standardCampaigns.find((c) => c.id === alloc.id);
          const name = campaign?.name ?? '促销活动';
          if (alloc.discountCents > 0) {
            totalLineSaved += alloc.discountCents;
            dbDiscountedIndices.add(cartIndex);
            dbClaimedIndices.add(cartIndex);
            recordGroup(alloc.id, name, cartIndex, alloc.discountCents, 'benefit');
            if (!lineNameLabels.includes(name)) lineNameLabels.push(name);
          } else {
            dbClaimedIndices.add(cartIndex);
            recordGroup(alloc.id, name, cartIndex, 0, 'qualifier');
          }
        }
        if (totalLineSaved > 0) {
          lineDiscountsCents[cartIndex] += totalLineSaved;
          lineTotalsCents[cartIndex] = Math.max(0, (lineTotalsCents[cartIndex] ?? 0) - totalLineSaved);
        }
        if (lineNameLabels.length) {
          linePromotionLabels[String(cartIndex)] = [
            ...(linePromotionLabels[String(cartIndex)] ?? []),
            ...lineNameLabels,
          ];
        }
      }
    } catch {
      // Keep public reference prices usable even if one malformed rule cannot be evaluated locally.
    }
  }

  // 2) Evaluate catalog-basis DB campaigns on public catalog reference prices.
  if (catalogCampaigns.length && pricedIndices.length) {
    for (const campaign of catalogCampaigns) {
      if (campaign.definition.benefit.kind !== 'percentage') continue;
      const basisPoints = campaign.definition.benefit.basisPoints;
      const bindingMap = new Map(campaign.bindings.map((b) => [promotionSkuKey(b), b.groupKey]));
      const groupRoles = new Map(campaign.definition.groups.map((g) => [g.key, g.role]));
      const matched = pricedIndices.flatMap((index) => {
        if (items[index].addon || dbClaimedIndices.has(index)) return [];
        const sku = skuStatuses[index];
        if (!sku.productId) return [];
        const groupKey = bindingMap.get(promotionSkuKey({ productId: sku.productId, variantId: sku.variantId }));
        if (!groupKey) return [];
        return [{ index, sku, role: groupRoles.get(groupKey) ?? 'benefit' }];
      });
      if (!matched.length) continue;
      let campaignDiscount = 0;
      for (const entry of matched) {
        if (entry.role === 'qualifier') continue;
        const refCents = entry.sku.catalogReferenceCents;
        if (refCents === null || refCents <= 0) continue;
        const promoUnitCents = catalogPercentageCents(refCents, basisPoints);
        const ordUnit = ordinaryUnitCents[entry.index];
        if (ordUnit === null) {
          // Catalog rule provides the public reference price when ordinary price is absent.
          ordinaryUnitCents[entry.index] = promoUnitCents;
          lineTotalsCents[entry.index] = promoUnitCents * items[entry.index].quantity;
          dbClaimedIndices.add(entry.index);
          dbDiscountedIndices.add(entry.index);
          recordGroup(campaign.id, campaign.name, entry.index, 0, 'benefit');
        } else if (promoUnitCents < ordUnit) {
          const saving = (ordUnit - promoUnitCents) * items[entry.index].quantity;
          lineDiscountsCents[entry.index] += saving;
          lineTotalsCents[entry.index] = Math.max(0, (lineTotalsCents[entry.index] ?? 0) - saving);
          campaignDiscount += saving;
          dbClaimedIndices.add(entry.index);
          dbDiscountedIndices.add(entry.index);
          recordGroup(campaign.id, campaign.name, entry.index, saving, 'benefit');
          linePromotionLabels[String(entry.index)] = [
            ...(linePromotionLabels[String(entry.index)] ?? []),
            campaign.name,
          ];
        }
      }
      if (campaignDiscount > 0 || catalogEligibleIndices.some((entry) => matched.some((m) => m.index === entry.index))) {
        statuses.push({
          id: campaign.id,
          name: campaign.name,
          version: campaign.version,
          qualified: true,
          groups: [],
          discountedQuantity: matched.reduce((sum, entry) => sum + items[entry.index].quantity, 0),
          discountCents: campaignDiscount,
          message: campaignDiscount > 0 ? '按目录价活动预估' : '符合目录价活动条件',
        });
      }
    }
  }

  // 3) Evaluate static PROMOTION_RULES for lines not already discounted by DB campaigns.
  const staticEligible = pricedIndices.filter((index) => ordinaryUnitCents[index] !== null && !dbDiscountedIndices.has(index));
  const staticCartItems = staticEligible.map((index) => {
    const item = items[index];
    const unitCents = ordinaryUnitCents[index]!;
    const sku = skuStatuses[index];
    return {
      ...item,
      product: {
        ...item.product,
        price: unitCents / 100,
        catalogReferenceCents: sku.catalogReferenceCents ?? item.product.catalogReferenceCents,
      },
    };
  });
  const staticTargets = staticEligible.map((index) => rulePack.staticCatalogOfferTargets?.[skuStatuses[index].skuKey]);
  const staticLines = toCartLines(staticCartItems, staticTargets);
  const staticComputation = computePromoAdjustments(staticLines, now);
  const qualifications: LocalAddonQualification[] = getPromotionQualificationViews(staticLines, CART_ADDON_RULES, now).map((view) => {
    const rule = CART_ADDON_RULES.find((entry) => entry.id === view.ruleId)!;
    return {
      ...view,
      name: rule.name,
      options: rule.addonOptions ?? [],
      canChooseAddon: view.canChooseAddon && !(rule.sharedQuotaMode === 'selection' && !rule.addonOptions?.length),
    };
  });

  // Project static rule discounts back to original cart indices.
  for (const [localIndexStr, discountYuan] of Object.entries(staticComputation.lineDiscounts)) {
    const localIndex = Number(localIndexStr);
    const cartIndex = staticEligible[localIndex];
    if (cartIndex === undefined || discountYuan <= 0) continue;
    const discountCents = Math.round(discountYuan * 100);
    lineDiscountsCents[cartIndex] += discountCents;
    lineTotalsCents[cartIndex] = Math.max(0, (lineTotalsCents[cartIndex] ?? 0) - discountCents);
    const labels = staticComputation.linePromotionLabels[localIndexStr] ?? [];
    if (labels.length) {
      linePromotionLabels[String(cartIndex)] = [
        ...(linePromotionLabels[String(cartIndex)] ?? []),
        ...labels,
      ];
      const ruleEval = staticComputation.evals.find(
        (ev) => ev.triggered && ev.adjustments.some((adj) => adj.lineId === staticLines[localIndex]?.id),
      );
      if (ruleEval) {
        recordGroup(`legacy-cart:${ruleEval.rule.id}`, ruleEval.rule.name, cartIndex, discountCents, 'benefit');
      }
    }
  }

  // Add concise static progress hints when a user has started collecting qualifying items.
  for (const q of qualifications) {
    if (q.lifecycle === 'active' && q.status === 'not-qualified' && (q.qualification?.currentQuantity ?? 0) > 0 && (q.qualification?.remainingQuantity ?? 0) > 0) {
      progressHints.push({
        id: `legacy-cart:${q.ruleId}`,
        name: q.name,
        message: `已选 ${q.qualification!.currentQuantity} 件，还差 ${q.qualification!.remainingQuantity} 件可享加购价 ¥${q.benefit.amount}`,
        source: 'static-rule',
      });
    }
  }

  for (const group of groupMap.values()) {
    group.lineIndices.sort((a, b) => a - b);
  }

  const referenceSubtotalCents = pricedIndices.reduce(
    (sum, index) => sum + (ordinaryUnitCents[index] !== null ? ordinaryUnitCents[index]! * items[index].quantity : 0),
    0,
  );
  const referenceTotalCents = pricedIndices.reduce((sum, index) => sum + (lineTotalsCents[index] ?? 0), 0);
  const referenceDiscountCents = Math.max(0, referenceSubtotalCents - referenceTotalCents);

  const serverLineTotals = lineTotalsCents.map((value) => (value === null ? null : value / 100));
  const serverOrdinaryLineTotals = ordinaryUnitCents.map((unit, index) =>
    unit === null ? null : (unit * items[index].quantity) / 100,
  );
  const serverLineBands = lineTotalsCents.map((value, index) => {
    if (value === null) return null;
    const qty = items[index].quantity;
    if (qty <= 0) return [];
    const unit = Math.floor(value / qty);
    const rem = value % qty;
    return [
      ...(rem ? [{ quantity: rem, unitPrice: (unit + 1) / 100 }] : []),
      ...(qty > rem ? [{ quantity: qty - rem, unitPrice: unit / 100 }] : []),
    ];
  });

  const lineDiscountsYuan = Object.fromEntries(
    lineDiscountsCents.map((cents, index) => [String(index), cents / 100]),
  );

  return {
    isReferenceEstimate: true,
    loading: false,
    evals: staticComputation.evals,
    issues: staticComputation.issues,
    adjustments: staticComputation.adjustments,
    discountTotal: referenceDiscountCents / 100,
    lineDiscounts: lineDiscountsYuan,
    linePromotionLabels,
    statuses,
    qualifications,
    appliedGroups: [...groupMap.values()],
    linePromotions,
    progressHints,
    serverLineTotals,
    serverLineBands,
    serverOrdinaryLineTotals,
    serverTotal: referenceTotalCents / 100,
    skuStatuses,
    referenceSubtotalCents,
    referenceDiscountCents,
    referenceTotalCents,
    unavailableItems,
    stockIssues,
    viewKey: options.viewKey ?? rulePack.fetchedAt,
    retry,
  };
}
