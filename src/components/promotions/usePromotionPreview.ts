'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ProductCartItem } from '@/context/CartContext';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { computePromoAdjustments, type PromoComputation } from '@/lib/cart-promotions/service';
import { toCartLines } from '@/lib/cart-promotions/detect';
import { calculateBoundPromotions, type BoundPromotion, type PromotionStatus } from '@/data/promotion-calculation';
import type { PromotionQualificationView } from '@/lib/cart-promotions/qualification';
import type { CartPricingView, PromotionPreference } from '@/lib/cart-promotions/cart-pricing-view';
import { parsePromotionPreference } from '@/lib/cart-promotions/promotion-preference';

export type AddonQualification = PromotionQualificationView & { name: string; options: Array<{ catalogNumber: string; price: number; quantity: number }> };

type BindingResponse = Partial<CartPricingView> & { enabled: boolean; unified?: boolean; lineTotals?: Array<number | null>; lineBands?: Array<Array<{ quantity: number; unitPriceCents: number }> | null>; ordinaryLineTotals?: Array<number | null>; total?: number; statuses?: PromotionStatus[]; qualifications?: AddonQualification[];
  catalogOfferTargets?: Record<string, Record<string, number>>;
  campaigns?: BoundPromotion[]; resolved?: Array<{ id: string; productId: string; variantId: string | null }> };
export type CartPromotionPreview = PromoComputation & {
  loading: boolean;
  errorCode?: string;
  statuses?: PromotionStatus[];
  retry: () => void;
  serverLineTotals?: Array<number | null>;
  serverLineBands?: Array<Array<{ quantity: number; unitPrice: number }> | null>;
  serverOrdinaryLineTotals?: Array<number | null>;
  serverTotal?: number;
  qualifications?: AddonQualification[];
  viewKey?: string;
  linePromotions?: CartPricingView['linePromotions'];
  appliedGroups?: CartPricingView['appliedGroups'];
  alternativePlans?: CartPricingView['alternativePlans'];
};

type QuoteError = { message: string; code?: string };
type QuoteEntry = { revision: number; data?: BindingResponse; error?: QuoteError; pending: boolean };
const quoteCache = new Map<string, QuoteEntry>();
const quoteListeners = new Map<string, Set<() => void>>();
const MAX_QUOTE_CACHE = 50;
const legacyGenerations = new Map<string, number>();
let quoteRevision = 0;

function notifyQuote(key: string) {
  quoteListeners.get(key)?.forEach((listener) => listener());
}

function pruneQuotes() {
  for (const [key, entry] of quoteCache) {
    if (quoteCache.size <= MAX_QUOTE_CACHE) break;
    // Keep active and in-flight entries: they are shared by all mounted views.
    if (!entry.pending && !quoteListeners.get(key)?.size) quoteCache.delete(key);
  }
}

function loadQuote(key: string, body: string, force = false) {
  const existing = quoteCache.get(key);
  if (existing && !force) {
    quoteCache.delete(key); quoteCache.set(key, existing);
    return;
  }
  const entry: QuoteEntry = { pending: true, revision: ++quoteRevision };
  quoteCache.delete(key); quoteCache.set(key, entry); notifyQuote(key); pruneQuotes();
  void fetch('/api/promotions/cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw { message: typeof data?.error === 'string' && data.error ? data.error : '活动信息暂时不可用',
        code: typeof data?.code === 'string' ? data.code : undefined } satisfies QuoteError;
      return data as BindingResponse;
    })
    .then((data) => {
      if (quoteCache.get(key) !== entry) return;
      quoteCache.set(key, { pending: false, revision: entry.revision, data }); notifyQuote(key); pruneQuotes();
    })
    .catch((error: unknown) => {
      if (quoteCache.get(key) !== entry) return;
      const failure = error && typeof error === 'object' ? error as Partial<QuoteError> : {};
      quoteCache.set(key, { pending: false, revision: entry.revision,
        error: { message: typeof failure.message === 'string' ? failure.message : '活动信息暂时不可用', code: failure.code } });
      notifyQuote(key); pruneQuotes();
    });
}

export function usePromotionPreview(items: ProductCartItem[], viewerKey?: string | null,
  options: { enabled?: boolean; promotionPreference?: PromotionPreference | null; viewerReady?: boolean; identityError?: boolean; quoteGeneration?: number } = {}): CartPromotionPreview {
  const { enabled = true, viewerReady = true, identityError = false } = options;
  const payload = JSON.stringify(items.map(({ product, quantity, addon }) => ({ productId: product.id, variantId: product.variantId,
    catalogNumber: product.catalogNumber, brand: product.brand, quantity,
    ...(addon ? { promoMark: { ruleId: addon.ruleId, price: addon.addonPrice, choice: product.catalogNumber } } : {}) })));
  let preference: ReturnType<typeof parsePromotionPreference>;
  let invalidPreference = false;
  try { preference = parsePromotionPreference(options.promotionPreference ?? undefined); } catch { invalidPreference = true; }
  const preferenceKey = JSON.stringify(preference?.excludedPromotionIds ?? []);
  const legacyScope = JSON.stringify([payload, viewerKey ?? null]);
  const [legacyState, setLegacyState] = useState(() => ({ scope: legacyScope, generation: legacyGenerations.get(legacyScope) ?? 0 }));
  let legacyCurrent = legacyState;
  if (options.quoteGeneration === undefined && legacyState.scope !== legacyScope) {
    legacyCurrent = { scope: legacyScope, generation: Math.max(legacyState.generation + 1, legacyGenerations.get(legacyScope) ?? 0) };
    setLegacyState(legacyCurrent);
  }
  useEffect(() => {
    if (options.quoteGeneration !== undefined) return;
    legacyGenerations.delete(legacyCurrent.scope);
    legacyGenerations.set(legacyCurrent.scope, legacyCurrent.generation);
    if (legacyGenerations.size > MAX_QUOTE_CACHE) legacyGenerations.delete(legacyGenerations.keys().next().value!);
  }, [legacyCurrent.scope, legacyCurrent.generation, options.quoteGeneration]);
  const requestKey = JSON.stringify([payload, viewerKey ?? null, preferenceKey, options.quoteGeneration === undefined ? `legacy:${legacyCurrent.generation}` : `context:${options.quoteGeneration}`]);
  const body = preference ? JSON.stringify({ items: JSON.parse(payload), promotionPreference: preference }) : payload;
  const eligible = enabled && viewerReady && !identityError && !invalidPreference && items.length > 0;
  const subscribe = useCallback((listener: () => void) => {
    if (!eligible) return () => {};
    const listeners = quoteListeners.get(requestKey) ?? new Set<() => void>();
    listeners.add(listener); quoteListeners.set(requestKey, listeners);
    return () => { listeners.delete(listener); if (!listeners.size) quoteListeners.delete(requestKey); pruneQuotes(); };
  }, [eligible, requestKey]);
  const getSnapshot = useCallback(() => eligible ? quoteCache.get(requestKey) : undefined, [eligible, requestKey]);
  const state = useSyncExternalStore(subscribe, getSnapshot, () => undefined);
  useEffect(() => { if (eligible) loadQuote(requestKey, body); }, [eligible, requestKey, body]);
  const retry = useCallback(() => { if (eligible) loadQuote(requestKey, body, true); }, [eligible, requestKey, body]);
  const empty: CartPromotionPreview = {
    loading: false,
    evals: [],
    issues: [],
    adjustments: [],
    discountTotal: 0,
    lineDiscounts: {},
    linePromotionLabels: {},
    retry,
  };
  if (!enabled || !items.length) return empty;
  if (identityError || invalidPreference) return { ...empty, issues: [{ ruleId: 'load', message: identityError ? '无法确认登录身份，请重新登录后重试' : '所选优惠方案无效，请重新选择' }] };
  if (!viewerReady || !state || state.pending) return { ...empty, loading: true };
  if (state.error) {
    const limited = state.error.code === 'PROMOTION_ENUMERATION_LIMIT' || state.error.code === 'PROMOTION_SOLVER_LIMIT';
    const selfContained = /(?:请稍后重试|请刷新后重试|请调整购物车|请移除后重新添加|请刷新后重新选择)$/.test(state.error.message);
    return { ...empty, errorCode: state.error.code, issues: [{ ruleId: 'load', message: limited
      ? '活动组合过多，暂时无法计算准确价格，请减少购物车商品或数量；如果仍无法计算，请联系商家处理'
      : selfContained ? state.error.message : `${state.error.message}，请刷新后重试` }] };
  }
  const viewKey = JSON.stringify([requestKey, state.revision]);
  if (preference && (!state.data?.enabled || !state.data.unified || !Array.isArray(state.data.linePromotions)
    || state.data.linePromotions.length !== items.length || !Array.isArray(state.data.appliedGroups) || !Array.isArray(state.data.alternativePlans))) return { ...empty, issues: [{ ruleId: 'load', message: '所选优惠方案暂时无法核验，请重新加载或恢复默认方案' }] };
  if (!state.data?.enabled) {
    const priced = items.flatMap((item, index) => isPricedProduct(item.product)
      ? [{ item, targets: state.data?.catalogOfferTargets?.[index] }] : []);
    const lines = toCartLines(priced.map(({ item }) => item), priced.map(({ targets }) => targets));
    return { ...computePromoAdjustments(lines), loading: false, retry, viewKey };
  }
  if (state.data.unified) {
    const { lineTotals, lineBands, ordinaryLineTotals, total, statuses, qualifications, linePromotions, appliedGroups, alternativePlans } = state.data;
    if (!Array.isArray(lineTotals) || !Array.isArray(lineBands) || !Array.isArray(ordinaryLineTotals) || lineTotals.length !== items.length
      || lineBands.length !== items.length || lineBands.some((bands, index) => bands === null ? lineTotals[index] !== null : !Array.isArray(bands) || lineTotals[index] === null || bands.some((band) => !Number.isSafeInteger(band.quantity) || band.quantity <= 0 || !Number.isSafeInteger(band.unitPriceCents) || band.unitPriceCents < 0)
        || bands.reduce((sum, band) => sum + band.quantity, 0) !== items[index].quantity
        || bands.reduce((sum, band) => sum + band.quantity * band.unitPriceCents, 0) !== lineTotals[index])
      || ordinaryLineTotals.length !== items.length || !Number.isSafeInteger(total) || total! < 0
      || lineTotals.some((value) => value !== null && (!Number.isSafeInteger(value) || value < 0))
      || ordinaryLineTotals.some((value) => value !== null && (!Number.isSafeInteger(value) || value < 0))
      || lineTotals.reduce<number>((sum, value) => sum + (value ?? 0), 0) !== total) {
      return { ...empty, issues: [{ ruleId: 'load', message: '活动价格暂时不可用，请刷新后重试' }] };
    }
    const discounts = lineTotals.map((value, index) => value === null ? 0 : Math.max(0, (ordinaryLineTotals[index] ?? value) - value));
    return { ...empty, viewKey,
      linePromotions: Array.isArray(linePromotions) ? linePromotions : [],
      appliedGroups: Array.isArray(appliedGroups) ? appliedGroups : [],
      alternativePlans: Array.isArray(alternativePlans) ? alternativePlans : [],
      statuses: Array.isArray(statuses) ? statuses : [], qualifications: Array.isArray(qualifications) ? qualifications : [],
      discountTotal: lineTotals.reduce<number>((sum, value, index) => sum + (value === null ? 0 : (ordinaryLineTotals[index] ?? value) - value), 0) / 100,
      lineDiscounts: Object.fromEntries(discounts.map((value, index) => [String(index), value / 100])),
      serverLineTotals: lineTotals.map((value) => value === null ? null : value / 100),
      serverLineBands: lineBands.map((bands) => bands?.map((band) => ({ quantity: band.quantity, unitPrice: band.unitPriceCents / 100 })) ?? null),
      serverOrdinaryLineTotals: ordinaryLineTotals.map((value) => value === null ? null : value / 100), serverTotal: total! / 100 };
  }
  try {
    const lines = (state.data.resolved ?? []).flatMap((identity) => {
      const item = items[Number(identity.id)];
      if (!item || !identity.productId || !isPricedProduct(item.product)) return [];
      const price = Math.round(getEffectiveProductPrice(item.product) * 100);
      const pricedIndex = items.filter((entry) => isPricedProduct(entry.product)).indexOf(item);
      return [{ ...identity, id: String(pricedIndex), quantity: item.quantity, unitPriceCents: price, basePriceCents: price }];
    });
    const campaigns = (state.data.campaigns ?? []).map((campaign) => ({ ...campaign, startsAt: new Date(campaign.startsAt), endsAt: new Date(campaign.endsAt) }));
    const calculated = calculateBoundPromotions(lines, campaigns);
    const campaignNames = new Map(campaigns.map((campaign) => [campaign.id, campaign.name]));
    return {
      ...empty,
      viewKey,
      statuses: calculated.statuses,
      discountTotal: calculated.discountCents / 100,
      lineDiscounts: Object.fromEntries(Object.entries(calculated.lineDiscounts).map(([id, cents]) => [id, cents / 100])),
      linePromotionLabels: Object.fromEntries(Object.entries(calculated.lineRules).map(([id, rule]) => [
        id,
        [campaignNames.get(rule.id) ?? rule.id],
      ])),
    };
  } catch {
    return { ...empty, issues: [{ ruleId: 'invalid', message: '活动配置需要重新确认，请稍后重试' }] };
  }
}
