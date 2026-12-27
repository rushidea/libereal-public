'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ProductCartItem } from '@/context/CartContext';
import {
  evaluateLocalCartPromotions,
  makeCartRuleSelectorKey,
  type LocalCartPreview,
} from '@/lib/cart-promotions/local-cart-evaluator';
import type {
  CartRuleCampaign,
  CartRulePack,
  CartRuleSkuMeta,
} from '@/app/api/promotions/cart-rules/route';

/**
 * Module-level rule-pack cache keyed strictly by normalized SKU selector
 * (NOT by quantity and NOT by quoteGeneration).
 * Editing quantities, removing lines, or going 1 -> 2 -> 1 triggers 0 network requests.
 */
const RULE_PACK_TTL_MS = 5 * 60 * 1000;
const MAX_SKU_CACHE = 500;

type CachedRuleSku = { meta: CartRuleSkuMeta; fetchedAtMs: number };
type CacheState = {
  version: number;
  skus: Map<string, CachedRuleSku>;
  campaigns: Map<string, CartRuleCampaign>;
  staticCatalogOfferTargets: Record<string, Record<string, number>>;
  inFlightKey: string | null;
  inFlightController: AbortController | null;
  pending: boolean;
  error: { message: string; key: string } | null;
  lastFetchedAt: string;
  clockMs: number;
};

const cache: CacheState = {
  version: 0,
  skus: new Map(),
  campaigns: new Map(),
  staticCatalogOfferTargets: {},
  inFlightKey: null,
  inFlightController: null,
  pending: false,
  error: null,
  lastFetchedAt: '',
  clockMs: 0,
};

const listeners = new Set<() => void>();
function emit() {
  cache.version += 1;
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function getSnapshot() {
  return cache.version;
}

/** Test-only helper to isolate module-level cache between unit tests. */
export function resetLocalCartRuleCache() {
  cache.inFlightController?.abort();
  cache.inFlightController = null;
  cache.inFlightKey = null;
  cache.skus.clear();
  cache.campaigns.clear();
  cache.staticCatalogOfferTargets = {};
  cache.pending = false;
  cache.error = null;
  cache.lastFetchedAt = '';
  cache.clockMs = 0;
  emit();
}

function pruneSkus() {
  while (cache.skus.size > MAX_SKU_CACHE) {
    const oldest = cache.skus.keys().next().value;
    if (!oldest) break;
    cache.skus.delete(oldest);
  }
}

function isSkuFresh(selectorKey: string, nowMs: number): boolean {
  const entry = cache.skus.get(selectorKey);
  return Boolean(entry && nowMs - entry.fetchedAtMs < RULE_PACK_TTL_MS);
}

function fetchRulePack(items: ProductCartItem[], requestKey: string, force = false) {
  if (!items.length) return;
  if (!force && cache.inFlightKey === requestKey) return;
  if (cache.inFlightController) {
    cache.inFlightController.abort();
  }
  const controller = new AbortController();
  cache.inFlightKey = requestKey;
  cache.inFlightController = controller;
  cache.pending = true;
  cache.error = null;
  cache.clockMs = Date.now();
  emit();

  // Deduplicate by SKU selector; quantity is never sent to cart-rules.
  const uniqueMap = new Map<string, ProductCartItem>();
  for (const item of items) {
    const key = makeCartRuleSelectorKey(item.product);
    if (!uniqueMap.has(key)) uniqueMap.set(key, item);
  }
  const uniqueEntries = [...uniqueMap.entries()];
  const body = JSON.stringify({
    items: uniqueEntries.map(([, item]) => ({
      productId: item.product.id,
      variantId: item.product.variantId ?? null,
      catalogNumber: item.product.catalogNumber,
      brand: item.product.brand,
    })),
  });

  void fetch('/api/promotions/cart-rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: controller.signal,
  })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok) {
        throw new Error(typeof data?.error === 'string' && data.error ? data.error : '活动规则暂时不可用');
      }
      return data as CartRulePack;
    })
    .then((pack) => {
      if (controller.signal.aborted || cache.inFlightController !== controller) return;
      const nowMs = Date.now();
      for (const sku of pack.skus) {
        const selectorEntry = uniqueEntries[sku.inputIndex];
        const selectorKey = selectorEntry ? selectorEntry[0] : sku.skuKey;
        cache.skus.delete(selectorKey);
        cache.skus.set(selectorKey, { meta: sku, fetchedAtMs: nowMs });
        if (sku.skuKey && sku.skuKey !== selectorKey) {
          cache.skus.delete(sku.skuKey);
          cache.skus.set(sku.skuKey, { meta: sku, fetchedAtMs: nowMs });
        }
      }
      pruneSkus();
      for (const campaign of pack.campaigns) {
        cache.campaigns.set(campaign.id, campaign);
      }
      if (pack.staticCatalogOfferTargets) {
        Object.assign(cache.staticCatalogOfferTargets, pack.staticCatalogOfferTargets);
      }
      cache.lastFetchedAt = pack.fetchedAt;
      cache.clockMs = nowMs;
      cache.inFlightController = null;
      cache.inFlightKey = null;
      cache.pending = false;
      cache.error = null;
      emit();
    })
    .catch((err: unknown) => {
      if (controller.signal.aborted || cache.inFlightController !== controller) return;
      cache.inFlightController = null;
      cache.inFlightKey = null;
      cache.pending = false;
      cache.error = {
        message: err instanceof Error && err.message ? err.message : '活动规则暂时不可用',
        key: requestKey,
      };
      emit();
    });
}

function buildEmptyPreview(retry: () => void, overrides: Partial<LocalCartPreview> = {}): LocalCartPreview {
  return {
    isReferenceEstimate: true,
    loading: false,
    evals: [],
    issues: [],
    adjustments: [],
    discountTotal: 0,
    lineDiscounts: {},
    linePromotionLabels: {},
    statuses: [],
    qualifications: [],
    appliedGroups: [],
    linePromotions: [],
    progressHints: [],
    serverLineTotals: [],
    serverLineBands: [],
    serverOrdinaryLineTotals: [],
    serverTotal: 0,
    skuStatuses: [],
    referenceSubtotalCents: 0,
    referenceDiscountCents: 0,
    referenceTotalCents: 0,
    unavailableItems: [],
    stockIssues: [],
    viewKey: '',
    retry,
    ...overrides,
  };
}

/**
 * Plan C hook:
 * Fetches lightweight public rules once per distinct SKU set, then evaluates
 * all quantity changes, removals, addon progress, and reference totals in 0ms locally.
 */
export function useLocalCartPromotion(
  items: ProductCartItem[],
  options: { enabled?: boolean; viewerReady?: boolean; identityError?: boolean; cartHydrating?: boolean } = {},
): LocalCartPreview {
  const { enabled = true, viewerReady = true, identityError = false, cartHydrating = false } = options;
  const cacheVersion = useSyncExternalStore(subscribe, getSnapshot, () => 0);
  const [retryNonce, setRetryNonce] = useState(0);

  // Key strictly by sorted unique SKU selectors — never quantity or quoteGeneration.
  const selectorKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of items) keys.add(makeCartRuleSelectorKey(item.product));
    return [...keys].sort();
  }, [items]);
  const skuSetKey = JSON.stringify(selectorKeys);

  const referenceNowMs = useMemo(() => {
    void cacheVersion;
    return cache.clockMs;
  }, [cacheVersion]);

  const missingSelectors = useMemo(() => {
    void cacheVersion;
    return selectorKeys.filter((key) => !isSkuFresh(key, referenceNowMs));
  }, [selectorKeys, cacheVersion, referenceNowMs]);

  const eligible = enabled && viewerReady && !identityError && !cartHydrating && items.length > 0;

  useEffect(() => {
    if (!eligible) return;
    const nowMs = Date.now();
    const expiredOrMissing = selectorKeys.filter((key) => !isSkuFresh(key, nowMs));
    if (expiredOrMissing.length === 0) return;
    // Fetch rules for the current SKU set (keeping cross-SKU bindings coherent) only when missing/stale.
    const requestKey = `${skuSetKey}#${retryNonce}`;
    if (cache.error?.key === requestKey && retryNonce === 0) return;
    fetchRulePack(items, requestKey, retryNonce > 0);
    // Intentionally keyed by skuSetKey / retryNonce / cacheVersion, NOT by items reference or quantities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, skuSetKey, retryNonce]);

  const retry = useCallback(() => {
    if (!eligible) return;
    const nextNonce = retryNonce + 1;
    setRetryNonce(nextNonce);
    fetchRulePack(items, `${skuSetKey}#${nextNonce}`, true);
  }, [eligible, items, skuSetKey, retryNonce]);

  return useMemo(() => {
    if (!enabled || !items.length) return buildEmptyPreview(retry);
    if (identityError) {
      return buildEmptyPreview(retry, {
        issues: [{ ruleId: 'load', message: '无法确认登录身份，请重新登录后重试' }],
      });
    }
    if (!viewerReady || cartHydrating) {
      return buildEmptyPreview(retry, { loading: true });
    }

    // Build merged pack from cached SKUs + active campaigns for immediate 0ms evaluation.
    const nowMs = referenceNowMs;
    const skuLookup = new Map<string, CartRuleSkuMeta>();
    const skus: CartRuleSkuMeta[] = [];
    for (const key of selectorKeys) {
      const cached = cache.skus.get(key);
      if (cached) {
        skuLookup.set(key, cached.meta);
        skuLookup.set(cached.meta.skuKey, cached.meta);
        skus.push(cached.meta);
      }
    }

    const requestKey = `${skuSetKey}#${retryNonce}`;
    const hasAllSkus = missingSelectors.length === 0;
    if (!hasAllSkus && skus.length === 0) {
      if (cache.error?.key === requestKey) {
        return buildEmptyPreview(retry, {
          issues: [{ ruleId: 'load', message: cache.error.message }],
        });
      }
      return buildEmptyPreview(retry, { loading: true });
    }

    const activeCampaigns = [...cache.campaigns.values()].filter((campaign) => {
      const endsAtMs = Date.parse(campaign.endsAt);
      return Number.isFinite(endsAtMs) && endsAtMs > nowMs;
    });
    const rulePack: CartRulePack = {
      fetchedAt: cache.lastFetchedAt || new Date(nowMs).toISOString(),
      skus,
      campaigns: activeCampaigns,
      staticCatalogOfferTargets: cache.staticCatalogOfferTargets,
    };

    const evaluated = evaluateLocalCartPromotions(items, rulePack, {
      now: new Date(nowMs),
      skuLookup,
      retry,
      viewKey: `${skuSetKey}:${cache.lastFetchedAt}:${cacheVersion}`,
    });
    if (!hasAllSkus && cache.pending) {
      return { ...evaluated, loading: true };
    }
    return evaluated;
  }, [enabled, items, identityError, viewerReady, cartHydrating, selectorKeys, missingSelectors, skuSetKey, retryNonce, cacheVersion, referenceNowMs, retry]);
}
