'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCart, getCartItemKey, type ProductCartItem, type QuickOrderItem } from '@/context/CartContext';
import Link from 'next/link';
import { ShoppingCart, Plus, Minus, Trash2, Package, History, Save, Clock, Loader2 } from 'lucide-react';
import ProductImage from '@/components/ProductImage';
import SiteFooter from '@/components/SiteFooter';
import WhyChooseUs from '@/components/WhyChooseUs';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCartItemRemoval } from '@/components/CartPopover';
import { ConfirmDialog, EmptyState, KeyValueList, Modal, NumberTicker } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
import { canIncreasePromotionItem as legacyCanIncreasePromotionItem, toCartLines } from '@/lib/cart-promotions/detect';
import { hasMisbrandedEligibleAddonMain } from '@/lib/cart-promotions/service';
import { useLocalCartPromotion } from '@/components/promotions/useLocalCartPromotion';
import type { CartPromotionPreview } from '@/components/promotions/usePromotionPreview';
import CartPromotionPanel from '@/components/promotions/CartPromotionPanel';
import { groupCartPricedItems } from '@/lib/cart-promotions/cart-grouping';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { formatPoints } from '@/lib/points';
import { calculateEstimatedRebatePoints } from '@/lib/points-tier-engine';
import { getProductDetailHref } from '@/lib/product-href';

function cartProductHref(product: ProductCartItem['product']): string {
  return product.catalogNumber
    ? getProductDetailHref(product.catalogNumber, product.brand)
    : `/products/${encodeURIComponent(product.id)}`;
}

type ClearCartIntent = Pick<ReturnType<typeof useCart>, 'items' | 'promotionViewerKey' | 'promotionQuoteGeneration'>;

type DisplayRow = {
  priced: boolean;
  lineTotal: number | null;
  salePrice: number;
  lineDiscount: number;
  bands: CartPromotionPreview['serverLineBands'] extends (infer T)[] | undefined ? T : never;
  promotions: NonNullable<CartPromotionPreview['linePromotions']>[number];
  labels: string[];
};
type DisplayQuote = { signature: string; keys: string[]; rows: Map<string, DisplayRow>; preview: CartPromotionPreview; total: number };

// A resolved quote is retained only for display. Its rows are tied to cart keys,
// never to a later array position or quantity.
function captureDisplayQuote(items: ProductCartItem[], preview: CartPromotionPreview): DisplayQuote {
  const keys = items.map(getCartItemKey);
  let pricedIndex = 0;
  const rows = new Map<string, DisplayRow>();
  items.forEach((item, sourceIndex) => {
    const priced = preview.serverLineTotals ? preview.serverLineTotals[sourceIndex] !== null : isPricedProduct(item.product);
    const index = preview.serverLineTotals ? sourceIndex : pricedIndex;
    const ordinaryTotal = preview.serverOrdinaryLineTotals?.[index];
    const basePrice = ordinaryTotal != null && item.quantity > 0 ? ordinaryTotal / item.quantity : getEffectiveProductPrice(item.product);
    const lineDiscount = priced ? preview.lineDiscounts[String(index)] ?? 0 : 0;
    const bands = priced ? preview.serverLineBands?.[index] ?? null : null;
    rows.set(keys[sourceIndex], {
      priced,
      lineTotal: priced ? preview.serverLineTotals?.[index] ?? (basePrice * item.quantity - lineDiscount) : null,
      salePrice: bands?.length === 1 ? bands[0].unitPrice : basePrice - lineDiscount / item.quantity,
      lineDiscount,
      bands,
      promotions: preview.linePromotions?.[sourceIndex] ?? [],
      labels: preview.linePromotionLabels[String(index)] ?? [],
    });
    if (priced) pricedIndex += 1;
  });
  const subtotal = items.reduce((sum, item) => sum + (rows.get(getCartItemKey(item))?.priced ? getEffectiveProductPrice(item.product) * item.quantity : 0), 0);
  const total = preview.serverTotal ?? Math.max(0, subtotal - preview.discountTotal);
  // Include the complete resolved preview and row data, not just the request key:
  // legacy promotions can change over time without issuing another request.
  // JSON serialization omits the retry callback and retains the data fields.
  const signature = JSON.stringify([keys, [...rows], total, preview]);
  return { signature, keys, rows, preview, total };
}

function estimateLineGreenPoints(item: ProductCartItem, lineTotal: number | null): number {
  const badge = item.product.pointsBadge;
  if (!badge || !badge.greenTierLabel) return 0;
  if (typeof badge.estimatedRebatePoints === 'number' && badge.estimatedRebatePoints > 0) {
    return badge.estimatedRebatePoints * item.quantity;
  }
  if (badge.rebatePct > 0) {
    return calculateEstimatedRebatePoints(Math.round((lineTotal ?? 0) * 100), badge.rebatePct / 100);
  }
  return 0;
}

export default function CartPage() {
  const cart = useCart();
  const { items, updateQuantity, clearCart, totalItems, saveCartHistory, getCartHistory, restoreFromHistory, forceSync,
    promotionViewerKey, promotionIdentityReady, promotionIdentityError, promotionQuoteGeneration, cartHydrating } = cart;
  const { removeWithUndo, decrementWithUndo } = useCartItemRemoval(cart);
  const [clearIntent, setClearIntent] = useState<ClearCartIntent | null>(null);
  const committedClearIntent = useRef<ClearCartIntent | null>(null);
  const identityUsable = promotionIdentityReady && !promotionIdentityError;
  const activeClearIntent = clearIntent && identityUsable && items.length > 0
    && clearIntent.items === items
    && clearIntent.promotionViewerKey === promotionViewerKey
    && clearIntent.promotionQuoteGeneration === promotionQuoteGeneration
    ? clearIntent : null;
  if (clearIntent && !activeClearIntent) setClearIntent(null);

  useLayoutEffect(() => {
    committedClearIntent.current = activeClearIntent;
    return () => { committedClearIntent.current = null; };
  }, [activeClearIntent]);

  const dismissClearIntent = () => {
    committedClearIntent.current = null;
    setClearIntent(null);
  };
  const router = useRouter();
  const { data: session } = useSession();
  const [approvalPending, setApprovalPending] = useState(false);
  useEffect(() => {
    if (!session?.user) return;
    const controller = new AbortController();
    fetch('/api/profile', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        const p = data?.profile;
        setApprovalPending(Boolean(p && p.approvalStatus === 'pending' && !p.isAdmin));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [session?.user]);
  const [touchState, setTouchState] = useState<{ id: string; startX: number } | null>(null);
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [historyDialog, setHistoryDialog] = useState<{ owner: string | null; records: ReturnType<typeof getCartHistory> } | null>(null);
  const history = promotionIdentityReady && historyDialog?.owner === promotionViewerKey ? historyDialog.records : null;

  const productItems = items.filter(i => !i.isQuickOrder) as ProductCartItem[];
  const quickItems = items.filter(i => i.isQuickOrder) as QuickOrderItem[];

  const promotion = useLocalCartPromotion(productItems, {
    viewerReady: promotionIdentityReady,
    identityError: promotionIdentityError,
    cartHydrating,
  });
  const unavailableKeySet = new Set(promotion.unavailableItems.map(({ item }) => getCartItemKey(item)));
  const cacheScope = JSON.stringify([promotionViewerKey, identityUsable, productItems.length > 0]);
  const [displayCache, setDisplayCache] = useState<{ scope: string; quote: DisplayQuote | null }>({ scope: cacheScope, quote: null });
  let currentCache = displayCache;
  const freshQuote = identityUsable && productItems.length > 0 && !promotion.loading && promotion.issues.length === 0 && Boolean(promotion.viewKey);
  const resolvedQuote = freshQuote ? captureDisplayQuote(productItems, promotion) : null;
  const presentKeys = new Set(productItems.map(getCartItemKey));
  const removedKeys = displayCache.quote && [...displayCache.quote.rows.keys()].some((key) => !presentKeys.has(key));
  if (displayCache.scope !== cacheScope || (resolvedQuote && resolvedQuote.signature !== displayCache.quote?.signature) || removedKeys) {
    const previousQuote = displayCache.scope === cacheScope ? displayCache.quote : null;
    currentCache = { scope: cacheScope, quote: resolvedQuote ?? (previousQuote && {
      ...previousQuote, rows: new Map([...previousQuote.rows].filter(([key]) => presentKeys.has(key))),
    }) };
    setDisplayCache(currentCache);
  }
  // The current resolved result is authoritative for display; the stored quote
  // is used only while the current result is pending or unavailable.
  const displayQuote = resolvedQuote ?? currentCache.quote;
  const pricingUnavailable = productItems.length > 0 && (!identityUsable || promotion.loading || promotion.issues.length > 0 || !promotion.viewKey);
  const classificationPending = productItems.length > 0 && (!displayQuote || pricingUnavailable);
  const pricedItems = productItems.filter((item) => !unavailableKeySet.has(getCartItemKey(item)) && displayQuote?.rows.get(getCartItemKey(item))?.priced === true);
  const unpricedItems = [...productItems.filter((item) => !unavailableKeySet.has(getCartItemKey(item)) && displayQuote?.rows.get(getCartItemKey(item))?.priced === false), ...quickItems];
  const unknownItems = productItems.filter((item) => !unavailableKeySet.has(getCartItemKey(item)) && !displayQuote?.rows.has(getCartItemKey(item)));
  const currentIndices = new Map(productItems.map((item, index) => [getCartItemKey(item), index]));
  const displayPromotion: CartPromotionPreview | null = displayQuote ? {
    ...displayQuote.preview,
    linePromotions: productItems.map((item) => displayQuote.rows.get(getCartItemKey(item))?.promotions ?? []),
    appliedGroups: displayQuote.preview.appliedGroups?.map((group) => ({ ...group,
      lineIndices: group.lineIndices.flatMap((index) => {
        const currentIndex = currentIndices.get(displayQuote.keys[index]);
        return currentIndex === undefined ? [] : [currentIndex];
      }) })),
  } : null;
  const pricedGroups = groupCartPricedItems(pricedItems, displayPromotion, pricedItems.map((item) => productItems.indexOf(item)));
  // A completed current response may carry an invalid qualification warning.
  // Show that warning while keeping the last issue-free quote for display only.
  const panelPromotion = identityUsable && !promotion.loading && promotion.viewKey ? promotion : displayPromotion;
  const selectedQualification = (item: ProductCartItem) => promotion.qualifications?.find((view) => view.ruleId === item.addon?.ruleId);
  const optionStep = (item: ProductCartItem) => selectedQualification(item)?.options?.find((option) => option.catalogNumber === item.product.catalogNumber)?.quantity
    ?? CART_ADDON_RULES.find((rule) => rule.id === item.addon?.ruleId)?.addonOptions?.find((option) => option.catalogNumber === item.product.catalogNumber)?.quantity ?? 1;
  const canIncreasePromotionItem = (item: ProductCartItem, evaluations: typeof promotion.evals) =>
    promotion.serverLineTotals ? (!item.addon || Boolean(selectedQualification(item)?.canChooseAddon))
      : promotion.statuses !== undefined || legacyCanIncreasePromotionItem(item, evaluations);
  const hasInvalidPromotionQualification = promotion.evals.some((entry) =>
    (entry.rule.type === 'addon' || entry.rule.type === 'gift')
    && pricedItems.some((item) => item.addon?.ruleId === entry.rule.id)
    && (!entry.active || (!entry.triggered && (entry.rule.type === 'gift'
      || entry.rule.sharedQuotaMode === 'selection' || Boolean(entry.rule.addonOptions?.length)))),
  ) || Boolean(promotion.qualifications?.some((view) => pricedItems.some((item) => item.addon?.ruleId === view.ruleId)
    && (view.lifecycle !== 'active' || view.status === 'expired' || view.status === 'unavailable'
      || view.status === 'invalid-selection' || view.issues.length > 0
      || (view.status === 'not-qualified' && (Boolean(view.options?.length)
        || CART_ADDON_RULES.some((rule) => rule.id === view.ruleId
          && (rule.sharedQuotaMode === 'selection' || Boolean(rule.addonOptions?.length))))))));
  const hasMisbrandedMain = !promotion.qualifications && hasMisbrandedEligibleAddonMain(toCartLines(pricedItems), promotion.evals);
  const stockIssues = promotion.stockIssues ?? [];
  const stockIssueByIndex = new Map(stockIssues.map((issue) => [issue.index, issue]));
  const uniqueStockIssues = [...new Map(
    stockIssues.map((issue) => [
      issue.item.product.catalogNumber || issue.item.product.id,
      issue,
    ]),
  ).values()];
  const hasStockIssues = !pricingUnavailable && uniqueStockIssues.length > 0;
  const checkoutDisabled = pricingUnavailable || hasInvalidPromotionQualification || hasMisbrandedMain || unknownItems.length > 0 || approvalPending || hasStockIssues;
  const estimatedTotal = displayQuote?.total ?? 0;
  const hasStickyCheckoutBar = pricedItems.length > 0;
  useEffect(() => {
    if (!hasStickyCheckoutBar) return;
    document.body.dataset.stickyCheckoutBar = 'true';
    return () => {
      delete document.body.dataset.stickyCheckoutBar;
    };
  }, [hasStickyCheckoutBar]);
  const totalEstimatedGreenPoints = displayQuote
    ? pricedItems.reduce((sum, item) => sum + estimateLineGreenPoints(item, displayQuote.rows.get(getCartItemKey(item))?.lineTotal ?? null), 0)
    : 0;

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  if (items.length === 0) {
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader showNav={true} />
        <div className="flex flex-1 flex-col items-center justify-center px-4 pb-20">
          {!promotionIdentityReady ? (
            <div className="space-y-4 text-center">
              <p role={promotionIdentityError ? 'alert' : 'status'} className={`text-[length:var(--type-body)] ${promotionIdentityError ? uiSurfaces.statusError : uiSurfaces.textSecondary}`}>
                {promotionIdentityError ? '无法确认登录身份，请重新登录后查看购物车' : '正在核对购物车身份…'}
              </p>
              {promotionIdentityError && (
                <Link href="/login?callbackUrl=/cart" className={`inline-flex min-h-[44px] items-center ${uiSurfaces.primaryButton}`}>
                  重新登录
                </Link>
              )}
            </div>
          ) : (
            <EmptyState
              title="购物车是空的"
              icon={<ShoppingCart className="h-5 w-5" />}
              primaryAction={{ label: '浏览产品', onClick: () => router.push('/products') }}
            />
          )}
        </div>
        <MobileBottomNav />
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav={true} />

      {!session && items.length > 0 && (
        <div className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-info-bg)] px-4 py-2.5">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text)]">登录后可跨设备同步并保存购物车清单</p>
            <Link
              href="/login?callbackUrl=/cart"
              className="inline-flex min-h-[36px] shrink-0 items-center text-[length:var(--type-body)] font-medium text-[var(--brand-color-link)] hover:text-[var(--brand-color-link-hover)]"
            >
              登录
            </Link>
          </div>
        </div>
      )}

      <main className={`mx-auto w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6 sm:pt-8 ${pricedItems.length > 0 ? 'pb-40 lg:pb-12' : 'pb-24 lg:pb-12'}`}>
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '购物车' }
        ]} />

        <div className="mb-6 mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h1 className="flex flex-wrap items-baseline gap-2.5 text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] text-[var(--brand-color-text)] tabular-nums sm:text-[length:var(--type-display)]">
            <span>购物车</span>
            <span className="text-[length:var(--type-body)] font-normal tracking-normal text-[var(--brand-color-text-secondary)]">
              ({totalItems} 件商品)
            </span>
          </h1>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
            <button
              type="button"
              onClick={() => {
                setHistoryDialog({ owner: promotionViewerKey, records: getCartHistory() });
              }}
              className={`inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
            >
              <History aria-hidden="true" className="h-3.5 w-3.5" />
              <span>购物车历史</span>
            </button>
            <span aria-hidden="true" className="text-[var(--brand-color-text-quaternary)]">·</span>
            <button
              type="button"
              onClick={() => {
                const name = `购物车历史 ${new Date().toLocaleString('zh-CN')}`;
                forceSync();
                setTimeout(() => {
                  saveCartHistory(name);
                  router.push('/cart');
                }, 700);
              }}
              className={`inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
            >
              <Save aria-hidden="true" className="h-3.5 w-3.5" />
              <span>保存当前购物车</span>
            </button>
            <span aria-hidden="true" className="text-[var(--brand-color-text-quaternary)]">·</span>
            <button
              type="button"
              disabled={!identityUsable}
              onClick={() => setClearIntent({ items, promotionViewerKey, promotionQuoteGeneration })}
              className={`inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-[var(--brand-color-error-text)] disabled:opacity-45 ${uiSurfaces.focusRing}`}
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>清空购物车</span>
            </button>
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-3">
          <div className="min-w-0 space-y-5 lg:col-span-2">
            {classificationPending && (
              <section aria-label="商品价格核对" className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
                {promotion.loading || (!promotionIdentityReady && !promotionIdentityError) ? (
                  <p role="status" className="flex items-center gap-2 text-[length:var(--type-body)] text-[var(--brand-color-text)]">
                    <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
                    {displayQuote ? '正在加载新商品活动规则…' : '正在读取活动规则…'}
                  </p>
                ) : (
                  <>
                    {promotion.issues.map((issue) => (
                      <p role="alert" key={issue.ruleId} className="text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">
                        {issue.message}
                      </p>
                    ))}
                    <button type="button" onClick={promotion.retry} className={`mt-2 ${uiSurfaces.linkButton}`}>
                      重新加载
                    </button>
                  </>
                )}
                {displayQuote && unknownItems.map((item) => (
                  <p key={getCartItemKey(item)} className={`mt-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
                    {item.product.name} · 等待核价
                  </p>
                ))}
              </section>
            )}

            {!displayQuote && identityUsable && !promotion.loading && promotion.issues.length > 0 && productItems.length > 0 && (
              <section
                aria-label="待核对商品"
                className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-3 sm:px-5">
                  <h2 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                    待核对商品
                  </h2>
                  <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    价格暂未确认，可先移除已失效或缺货商品
                  </span>
                </div>
                <div className="divide-y divide-[var(--brand-color-hairline)]">
                  {productItems.map((item) => (
                    <div
                      key={getCartItemKey(item)}
                      className="flex min-w-0 items-center gap-3 px-4 py-3.5 text-[length:var(--type-body)] sm:px-5"
                    >
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-white p-1">
                        <ProductImage
                          product={item.product}
                          alt={item.product.name}
                          sizes="44px"
                          className="object-contain p-0.5"
                          fallback={<Package aria-hidden="true" className="h-4 w-4 text-[var(--brand-color-text-quaternary)]" />}
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="break-words text-[length:var(--type-body)] font-medium leading-[var(--type-leading-card-title)] text-[var(--brand-color-text)]">
                          {item.product.name}
                        </p>
                        <p className="break-words font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                          {item.product.brand ? `${item.product.brand} · ` : ''}{item.product.catalogNumber}{item.product.spec ? ` · ${item.product.spec}` : ''} · 数量 {item.quantity}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeWithUndo(item)}
                        aria-label={`移除 ${item.product.name}`}
                        className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-tertiary)] transition-colors hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {promotion.unavailableItems.length > 0 && (
              <section
                aria-label="暂不可购商品"
                className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)]/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-warning-border)] px-4 py-3 sm:px-5">
                  <h2 className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)]">
                    暂不可购商品
                  </h2>
                  <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                    请移除后再结算
                  </span>
                </div>
                <div className="divide-y divide-[var(--brand-color-warning-border)]/60">
                  {promotion.unavailableItems.map(({ item, reason }) => (
                    <div key={getCartItemKey(item)} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 sm:px-5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="break-words text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">
                          {item.product.name}
                        </p>
                        <p className="break-words text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)]">
                          {item.product.catalogNumber} · {reason}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeWithUndo(item)}
                        aria-label={`移除 ${item.product.name}`}
                        className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-tertiary)] transition-colors hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {promotion.progressHints.length > 0 && (
              <section
                aria-label="凑单提示"
                className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3"
              >
                <div className="space-y-1.5">
                  {promotion.progressHints.map((hint) => (
                    <p key={hint.id} className="text-[length:var(--type-body)] text-[var(--brand-color-text)]">
                      <span className="font-medium">{hint.name}</span>
                      <span className="mx-1.5 text-[var(--brand-color-text-quaternary)]">·</span>
                      <span className="text-[var(--brand-color-text-secondary)]">{hint.message}</span>
                    </p>
                  ))}
                </div>
              </section>
            )}

            {pricedItems.length > 0 && (
              <div className="min-w-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                    直接购买
                  </h2>
                  {pricedGroups.some((group) => group.id !== null) && (
                    <nav aria-label="当前生效活动" className="flex flex-wrap gap-2">
                      {pricedGroups.map((group, groupIndex) => group.id !== null && (
                        <a
                          key={group.id}
                          href={`#cart-promotion-group-${groupIndex}`}
                          className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 break-words rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-2.5 py-1 text-[length:var(--type-meta)] tabular-nums lg:min-h-0 ${pricingUnavailable ? uiSurfaces.textSecondary : 'text-[var(--brand-color-success-text)]'}`}
                        >
                          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]" />
                          <span>
                            {group.name} · {group.savedCents >= 0 ? `省 ${formatPrice(group.savedCents / 100)}` : `增加 ${formatPrice(-group.savedCents / 100)}`}
                          </span>
                        </a>
                      ))}
                    </nav>
                  )}
                </div>

                {pricedGroups.map((group, groupIndex) => (
                  <section
                    id={`cart-promotion-group-${groupIndex}`}
                    key={group.id === null ? 'ordinary' : `promotion:${group.id}`}
                    className="min-w-0 overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]"
                  >
                    {group.id !== null && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-3 sm:px-5">
                        <h3 className={`min-w-0 break-words text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.titleText}`}>
                          {group.name} · {group.lineIndices.reduce((count, index) => count + productItems[index].quantity, 0)} 件商品
                        </h3>
                        <span className={`inline-flex items-center gap-1.5 rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-2.5 py-0.5 text-[length:var(--type-card-meta)] font-medium tabular-nums ${pricingUnavailable ? uiSurfaces.textSecondary : 'text-[var(--brand-color-success-text)]'}`}>
                          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]" />
                          <span>{group.savedCents >= 0 ? `本组已省 ${formatPrice(group.savedCents / 100)}` : `本组增加 ${formatPrice(-group.savedCents / 100)}`}</span>
                        </span>
                      </div>
                    )}

                    <div className="divide-y divide-[var(--brand-color-hairline)]">
                      {group.lineIndices.map((sourceIndex) => {
                        const item = productItems[sourceIndex];
                        const row = displayQuote!.rows.get(getCartItemKey(item))!;
                        const { lineDiscount, bands: serverBands, salePrice, lineTotal } = row;
                        const otherQualifications = row.promotions.filter((line) => line.role === 'qualifier' && line.id !== group.id);
                        const estLinePoints = estimateLineGreenPoints(item, lineTotal);
                        const skuStatus = !pricingUnavailable ? promotion.skuStatuses[sourceIndex] : undefined;
                        const stockIssue = !pricingUnavailable ? stockIssueByIndex.get(sourceIndex) : undefined;
                        const liveInStock = skuStatus ? skuStatus.inStock : item.product.inStock;
                        return (
                          <div
                            key={getCartItemKey(item)}
                            className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-3 px-4 py-4 text-[length:var(--type-body)] transition-colors hover:bg-[var(--brand-color-bg-hover)]/60 sm:gap-x-4 sm:px-5"
                          >
                            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-white p-1">
                              <ProductImage
                                product={item.product}
                                alt={item.product.name}
                                sizes="48px"
                                className="object-contain p-0.5"
                                fallback={<Package aria-hidden="true" className="h-5 w-5 text-[var(--brand-color-text-quaternary)]" />}
                              />
                            </div>

                            <div className="min-w-0 flex-1 basis-44 space-y-1">
                              <Link
                                href={cartProductHref(item.product)}
                                className={`block break-words text-[length:var(--type-body)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.titleText}`}
                              >
                                {item.product.name}
                              </Link>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                                  {item.product.catalogNumber}{item.product.spec ? ` · ${item.product.spec}` : ''}
                                  <PriceTraceCode itemKey={`cart:${item.product.catalogNumber || item.product.id}`} separator=" ·" />
                                </span>
                                {stockIssue ? (
                                  <span className="inline-flex items-center gap-1.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-error-text)]">
                                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-error)]" />
                                    <span>
                                      {stockIssue.kind === 'out_of_stock'
                                        ? '当前缺货'
                                        : `库存仅剩 ${stockIssue.stockQuantity}（已选 ${stockIssue.requestedQuantity}）`}
                                    </span>
                                  </span>
                                ) : (
                                  <span className={`inline-flex items-center gap-1.5 text-[length:var(--type-card-meta)] ${liveInStock === false ? 'text-[var(--brand-color-warning-text)]' : uiSurfaces.textSecondary}`}>
                                    <span
                                      aria-hidden="true"
                                      className={`h-1.5 w-1.5 rounded-full ${liveInStock === false ? 'bg-[var(--brand-color-warning-text)]' : 'bg-[var(--brand-color-primary)]'}`}
                                    />
                                    <span>{liveInStock === false ? '需确认交期' : '现货'}</span>
                                  </span>
                                )}
                              </div>
                              {item.product.pointsBadge?.greenTierLabel && estLinePoints > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-[var(--brand-border-radius-xs)] border px-1.5 py-0.5 text-[length:var(--type-card-meta)] font-medium tabular-nums ${POINTS_BADGE_TONE_CLASSES[item.product.pointsBadge.badgeGroup]}`}
                                  >
                                    {item.product.pointsBadge.greenTierLabel} · 预计获得 {formatPoints(estLinePoints)} Green Points
                                  </span>
                                </div>
                              )}
                              {otherQualifications.map((line) => (
                                <p key={line.id} className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                                  同时满足 {line.name} 条件
                                </p>
                              ))}
                              {row.labels.map((label) => (
                                <p key={label} className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                                  {label}
                                </p>
                              ))}
                            </div>

                            <div className="relative isolate overflow-hidden rounded px-1 py-0.5 text-right tabular-nums">
                              <PriceTraceSurface itemKey={`cart-unit:${item.product.catalogNumber || item.product.id}`} />
                              <span className={`relative z-10 text-[length:var(--type-card-body)] font-medium ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.textInteractive}`}>
                                {serverBands && serverBands.length > 1
                                  ? '多档价格'
                                  : <>{lineDiscount > 0 ? (item.addon ? '加购价 ' : '活动价 ') : item.addon ? '原价 ' : ''}{formatPrice(salePrice)}</>}
                              </span>
                            </div>

                            <div className="ml-auto inline-flex items-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] sm:ml-0" role="group" aria-label="数量调节">
                              <button
                                type="button"
                                aria-label="减少数量"
                                onClick={() => decrementWithUndo(item, optionStep(item))}
                                className={`inline-flex min-h-[44px] min-w-[36px] items-center justify-center text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 sm:min-w-[44px] ${uiSurfaces.focusRing}`}
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-7 select-none text-center text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)] sm:min-w-8">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label="增加数量"
                                disabled={Boolean(item.addon) && !canIncreasePromotionItem(item, promotion.evals)}
                                onClick={() => updateQuantity(getCartItemKey(item), item.quantity + optionStep(item), Boolean(promotion.serverLineTotals && selectedQualification(item)?.canChooseAddon))}
                                className={`inline-flex min-h-[44px] min-w-[36px] items-center justify-center text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 sm:min-w-[44px] ${uiSurfaces.focusRing}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <span className="relative isolate inline-block overflow-hidden rounded px-1 py-0.5 text-right sm:min-w-[4.75rem]">
                              <PriceTraceSurface itemKey={`cart-line:${item.product.catalogNumber || item.product.id}`} />
                              <span className={`relative z-10 font-medium tabular-nums ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.textInteractive}`}>
                                {formatPrice(lineTotal ?? 0)}
                              </span>
                            </span>

                            <button
                              type="button"
                              aria-label={`移除 ${item.product.name}`}
                              onClick={() => removeWithUndo(item)}
                              className={`inline-flex min-h-[44px] min-w-[36px] items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-tertiary)] transition-colors hover:text-[var(--brand-color-error-text)] sm:min-w-[40px] ${uiSurfaces.focusRing}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}

                <fieldset disabled={pricingUnavailable}>
                  <CartPromotionPanel items={pricedItems} preview={panelPromotion ?? undefined} allowOriginalPriceSettlement={!checkoutDisabled} />
                </fieldset>
              </div>
            )}

            {unpricedItems.length > 0 && (
              <section
                aria-labelledby="cart-inquiry-heading"
                className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-3 sm:px-5">
                  <h2 id="cart-inquiry-heading" className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-[var(--brand-color-text)]">
                    询价产品
                  </h2>
                  <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    不计入直接购买总额，可随单或单独提交询价
                  </span>
                </div>

                <div className="divide-y divide-[var(--brand-color-hairline)]">
                  {unpricedItems.map((item) => (
                    'product' in item ? (
                      <div
                        key={getCartItemKey(item)}
                        className="relative overflow-hidden px-4 py-4 transition-colors hover:bg-[var(--brand-color-bg-hover)]/60 sm:px-5"
                        onTouchStart={(e) => setTouchState({ id: getCartItemKey(item), startX: e.touches[0].clientX })}
                        onTouchMove={(e) => {
                          if (!touchState || touchState.id !== getCartItemKey(item)) return;
                          const diff = e.touches[0].clientX - touchState.startX;
                          if (diff < -80) setSwipedId(getCartItemKey(item));
                          else if (diff > 40) setSwipedId(null);
                        }}
                        onTouchEnd={() => setTouchState(null)}
                      >
                        <button
                          type="button"
                          tabIndex={swipedId === getCartItemKey(item) ? 0 : -1}
                          aria-hidden={swipedId === getCartItemKey(item) ? undefined : true}
                          onClick={() => removeWithUndo(item)}
                          className={`absolute bottom-0 left-0 top-0 flex w-20 items-center justify-center bg-[var(--brand-color-error)] text-[var(--brand-color-primary-text)] transition-transform ${swipedId === getCartItemKey(item) ? 'translate-x-0' : '-translate-x-full'}`}
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>

                        <div className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 transition-transform ${swipedId === getCartItemKey(item) ? 'translate-x-20' : 'translate-x-0'}`}>
                          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-white p-1">
                            <ProductImage
                              product={item.product}
                              alt={item.product.name}
                              sizes="48px"
                              className="object-contain p-0.5"
                              fallback={<Package aria-hidden="true" className="h-5 w-5 text-[var(--brand-color-text-quaternary)]" />}
                            />
                          </div>

                          <div className="min-w-0 flex-1 basis-44 space-y-1">
                            <Link href={cartProductHref(item.product)} className="group block">
                              <h3 className={`break-words text-[length:var(--type-body)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText} group-hover:text-[var(--brand-color-text-interactive-hover)]`}>
                                {item.product.name}
                              </h3>
                            </Link>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                                {item.product.brand ? `${item.product.brand} · ` : ''}{item.product.catalogNumber}{item.product.spec ? ` · ${item.product.spec}` : ''}
                              </span>
                              <span className="inline-flex items-center gap-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)]">
                                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-warning-text)]" />
                                <span>待报价</span>
                              </span>
                            </div>
                          </div>

                          <span className="ml-auto text-[length:var(--type-card-body)] text-[var(--brand-color-text-tertiary)] sm:ml-0">
                            协议询价
                          </span>

                          <div className="inline-flex items-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)]" role="group" aria-label="数量调节">
                            <button
                              type="button"
                              aria-label="减少数量"
                              onClick={() => decrementWithUndo(item)}
                              className={`inline-flex min-h-[44px] min-w-[40px] items-center justify-center text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 sm:min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-8 select-none text-center text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="增加数量"
                              onClick={() => updateQuantity(getCartItemKey(item), item.quantity + 1)}
                              className={`inline-flex min-h-[44px] min-w-[40px] items-center justify-center text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 sm:min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeWithUndo(item)}
                            aria-label={`移除 ${item.product.name}`}
                            className={`inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-tertiary)] transition-colors hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        key={item.quickId}
                        className="relative overflow-hidden px-4 py-4 transition-colors hover:bg-[var(--brand-color-bg-hover)]/60 sm:px-5"
                        onTouchStart={(e) => setTouchState({ id: item.quickId, startX: e.touches[0].clientX })}
                        onTouchMove={(e) => {
                          if (!touchState || touchState.id !== item.quickId) return;
                          const diff = e.touches[0].clientX - touchState.startX;
                          if (diff < -80) setSwipedId(item.quickId);
                          else if (diff > 40) setSwipedId(null);
                        }}
                        onTouchEnd={() => setTouchState(null)}
                      >
                        <button
                          type="button"
                          tabIndex={swipedId === item.quickId ? 0 : -1}
                          aria-hidden={swipedId === item.quickId ? undefined : true}
                          onClick={() => removeWithUndo(item)}
                          className={`absolute bottom-0 left-0 top-0 flex w-20 items-center justify-center bg-[var(--brand-color-error)] text-[var(--brand-color-primary-text)] transition-transform ${swipedId === item.quickId ? 'translate-x-0' : '-translate-x-full'}`}
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>

                        <div className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 transition-transform ${swipedId === item.quickId ? 'translate-x-20' : 'translate-x-0'}`}>
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)]">
                            <Package aria-hidden="true" className="h-5 w-5 text-[var(--brand-color-text-tertiary)]" />
                          </div>

                          <div className="min-w-0 flex-1 basis-44 space-y-1">
                            <h3 className={`break-words text-[length:var(--type-body)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}>
                              {item.name}
                            </h3>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                                {item.brand ? `${item.brand} · ` : ''}{item.catalogNumber}
                              </span>
                              <span className="inline-flex items-center gap-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)]">
                                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-warning-text)]" />
                                <span>快速询价</span>
                              </span>
                            </div>
                          </div>

                          <span className="ml-auto text-[length:var(--type-card-body)] tabular-nums text-[var(--brand-color-text-secondary)] sm:ml-0">
                            {item.quantity} × {item.unit}
                          </span>

                          <div className="inline-flex items-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)]" role="group" aria-label="数量调节">
                            <button
                              type="button"
                              aria-label="减少数量"
                              onClick={() => decrementWithUndo(item)}
                              className={`inline-flex min-h-[44px] min-w-[40px] items-center justify-center text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 sm:min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-8 select-none text-center text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="增加数量"
                              onClick={() => updateQuantity(item.quickId, item.quantity + 1)}
                              className={`inline-flex min-h-[44px] min-w-[40px] items-center justify-center text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] disabled:opacity-40 sm:min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeWithUndo(item)}
                            aria-label={`移除 ${item.name}`}
                            className={`inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-tertiary)] transition-colors hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )
                  ))}
                </div>
              </section>
            )}
          </div>

          <div className="lg:col-span-1">
            {/* Keep outer section free of backdrop-filter/transform so the responsive mobile bottom checkout bar docks cleanly to the viewport while staying a direct descendant of"订单操作". */}
            <section
              aria-label="订单操作"
              className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5 lg:sticky lg:top-20"
            >
              <h2 className="mb-4 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                订单操作
              </h2>

              {pricedItems.length > 0 && (
                <div className="space-y-3">
                  <div className="space-y-2 text-[length:var(--type-card-body)]">
                    <div className="text-[var(--brand-color-text-secondary)]">参考预估金额</div>
                    <p className="text-[length:var(--type-card-meta)] leading-relaxed text-[var(--brand-color-text-tertiary)]">
                      会员折扣、品牌折与最终成交价以结算页核对为准
                    </p>
                    {displayPromotion && displayPromotion.discountTotal !== 0 && (
                      <p className={`tabular-nums ${pricingUnavailable ? uiSurfaces.textSecondary : displayPromotion.discountTotal > 0 ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.text}`}>
                        {displayPromotion.discountTotal > 0 ? `活动优惠 −${formatPrice(displayPromotion.discountTotal)}` : `活动金额增加 ${formatPrice(-displayPromotion.discountTotal)}`}
                      </p>
                    )}
                    {totalEstimatedGreenPoints > 0 && (
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="text-[var(--brand-color-text-secondary)]">预计获得</span>
                        <span className="font-medium text-[var(--brand-color-success-text)]">
                          +{formatPoints(totalEstimatedGreenPoints)} Green Points
                        </span>
                      </div>
                    )}
                  </div>

                  {hasStockIssues && (
                    <div
                      role="alert"
                      className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-3 text-[length:var(--type-meta)] leading-relaxed text-[var(--brand-color-error-text)]"
                    >
                      <p className="font-medium">以下商品库存不足或已缺货，请先调整数量或移除后再去结算：</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {uniqueStockIssues.map((issue) => (
                          <li key={issue.item.product.catalogNumber || issue.item.product.id}>
                            {issue.item.product.catalogNumber}（{issue.message}）
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {approvalPending && (
                    <div role="status" className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3 text-[length:var(--type-meta)] leading-relaxed text-[var(--brand-color-text)]">
                      <p className="text-[length:var(--type-body)] font-medium">账户待管理员审核，暂不可直接下单</p>
                      <p className="mt-1 text-[var(--brand-color-text-secondary)]">您的注册资料已提交审核，审核通过后即可直接下单。审核期间可先提交询价，由顾问为您报价。</p>
                      <Link
                        href="/inquiry"
                        className={`${uiSurfaces.buttonSecondary} mt-2 flex min-h-[44px] w-full items-center justify-center px-3 text-[length:var(--type-button)]`}
                      >
                        转为询价
                      </Link>
                    </div>
                  )}

                  <div className="border-t border-[var(--brand-color-hairline)] pt-3 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] max-lg:z-30 max-lg:flex max-lg:items-center max-lg:justify-between max-lg:gap-3.5 max-lg:rounded-[var(--brand-border-radius-lg)] max-lg:border max-lg:border-[var(--brand-color-border)] max-lg:bg-[var(--brand-color-bg-container)] max-lg:px-3.5 max-lg:py-2.5 lg:space-y-3">
                    <div className="min-w-0 flex-1 pr-1 lg:pr-0">
                      <KeyValueList
                        className="tabular-nums max-lg:[&_.dv-kv-row]:flex! max-lg:[&_.dv-kv-row]:flex-col! max-lg:[&_.dv-kv-row]:items-start! max-lg:[&_.dv-kv-row]:gap-0!"
                        items={[{
                          label: <><NumberTicker value={pricedItems.reduce((sum, item) => sum + item.quantity, 0)} /> 件商品<PriceTraceCode itemKey="cart:summary" separator=" ·" /></>,
                          value: (
                            <span className="relative isolate inline-block overflow-hidden rounded px-1.5 py-0.5">
                              <PriceTraceSurface itemKey="cart:summary" guardTamper />
                              <span className={`relative z-10 text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                                {promotion.loading ? (
                                  <span role="status" className="inline-flex items-center gap-2">
                                    <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />计算中…
                                  </span>
                                ) : pricingUnavailable ? '待确认' : formatPrice(estimatedTotal)}
                              </span>
                            </span>
                          ),
                        }]}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!session) {
                          router.push('/login?callbackUrl=/cart');
                        } else if (!approvalPending) {
                          router.push('/order');
                        }
                      }}
                      disabled={checkoutDisabled}
                      className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! min-h-[44px] shrink-0 px-5 py-2.5 text-[length:var(--type-button)] disabled:opacity-50 lg:w-full`}
                    >
                      {promotion.loading ? (
                        <><Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />读取规则中…</>
                      ) : approvalPending ? '待审核，暂不可下单' : '去结算'}
                    </button>
                  </div>
                </div>
              )}

              {pricedItems.length > 0 && unpricedItems.length > 0 && (
                <div className="my-4 border-t border-[var(--brand-color-hairline)]" />
              )}

              {unpricedItems.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[length:var(--type-card-body)]">
                    <span className="text-[var(--brand-color-text-secondary)]">询价产品</span>
                    <span className="text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-tertiary)]">
                      {unpricedItems.length} 项待报价
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      router.push('/inquiry');
                    }}
                    disabled={pricingUnavailable}
                    className={`${uiSurfaces.buttonSecondary} flex min-h-[44px] w-full items-center justify-center rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] px-4 py-2.5 text-[length:var(--type-button)] font-medium transition-colors hover:bg-[var(--brand-color-bg-hover)] disabled:opacity-45 ${uiSurfaces.focusRing}`}
                  >
                    提交询价
                  </button>
                </div>
              )}

              {!classificationPending && pricedItems.length === 0 && unpricedItems.length === 0 && (
                <div className="py-4 text-center text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                  购物车是空的
                </div>
              )}

              <p className="mt-4 border-t border-[var(--brand-color-hairline)] pt-3.5 text-[length:var(--type-card-meta)] leading-relaxed text-[var(--brand-color-text-tertiary)]">
                直接购买商品支持对公转账、高校采购平台及在线开票；询价产品提交后将单独生成询价单跟进报价。
              </p>
            </section>
          </div>
        </div>
      </main>

      <ConfirmDialog
        open={Boolean(activeClearIntent)}
        title="清空购物车？"
        description="购物车内的所有条目都将移除。此操作不可恢复。"
        variant="destructive"
        confirmLabel="清空购物车"
        onCancel={dismissClearIntent}
        onConfirm={() => {
          if (!activeClearIntent || committedClearIntent.current !== activeClearIntent) return;
          dismissClearIntent();
          clearCart();
        }}
      />

      <WhyChooseUs />

      {history && (
        <Modal open title="购物车历史" onClose={() => setHistoryDialog(null)} className="max-w-md">
          <div className="max-h-[60dvh] overflow-y-auto">
            {history.length === 0 ? (
              <div className="py-12 text-center text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                暂无保存的历史记录
              </div>
            ) : (
              <div className="divide-y divide-[var(--brand-color-hairline)]">
                {history.map((record, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      restoreFromHistory(idx);
                      setHistoryDialog(null);
                      router.push('/cart');
                    }}
                    className={`w-full px-5 py-4 text-left transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                  >
                    <div className="mb-1 text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">
                      {record.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                      <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{new Date(record.savedAt).toLocaleString('zh-CN')}</span>
                      <span aria-hidden="true" className="mx-1 text-[var(--brand-color-text-quaternary)]">·</span>
                      <span>{record.items.length} 件商品</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
