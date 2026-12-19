'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useCart, getCartItemKey, type ProductCartItem } from '@/context/CartContext';
import Link from 'next/link';
import { ShoppingCart, Plus, Minus, Trash2, Package, CheckCircle, Zap, History, Save, Clock, Loader2 } from 'lucide-react';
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
import type { QuickOrderItem } from '@/context/CartContext';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
import { canIncreasePromotionItem as legacyCanIncreasePromotionItem, toCartLines } from '@/lib/cart-promotions/detect';
import { hasMisbrandedEligibleAddonMain } from '@/lib/cart-promotions/service';
import { usePromotionPreview, type CartPromotionPreview } from '@/components/promotions/usePromotionPreview';
import CartPromotionPanel from '@/components/promotions/CartPromotionPanel';
import { groupCartPricedItems } from '@/lib/cart-promotions/cart-grouping';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { formatPoints } from '@/lib/points';
import { calculateEstimatedRebatePoints } from '@/lib/points-tier-engine';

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
    const basePrice = getEffectiveProductPrice(item.product);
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

export default function CartPage() {
  const cart = useCart();
  const { items, updateQuantity, clearCart, totalItems, saveCartHistory, getCartHistory, restoreFromHistory, forceSync,
    promotionPreference, setPromotionPreference, promotionViewerKey, promotionIdentityReady, promotionIdentityError, promotionQuoteGeneration } = cart;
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
  const [touchState, setTouchState] = useState<{ id: string; startX: number } | null>(null);  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [historyDialog, setHistoryDialog] = useState<{ owner: string | null; records: ReturnType<typeof getCartHistory> } | null>(null);
  const history = promotionIdentityReady && historyDialog?.owner === promotionViewerKey ? historyDialog.records : null;

  const productItems = items.filter(i => !i.isQuickOrder) as ProductCartItem[];
  const quickItems = items.filter(i => i.isQuickOrder) as QuickOrderItem[];

  const promotion = usePromotionPreview(productItems, promotionViewerKey, { promotionPreference,
    viewerReady: promotionIdentityReady, identityError: promotionIdentityError, quoteGeneration: promotionQuoteGeneration });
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
  const pricedItems = productItems.filter((item) => displayQuote?.rows.get(getCartItemKey(item))?.priced === true);
  const unpricedItems = [...productItems.filter((item) => displayQuote?.rows.get(getCartItemKey(item))?.priced === false), ...quickItems];
  const unknownItems = productItems.filter((item) => !displayQuote?.rows.has(getCartItemKey(item)));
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
  const checkoutDisabled = pricingUnavailable || hasInvalidPromotionQualification || hasMisbrandedMain || unknownItems.length > 0;
  const estimatedTotal = displayQuote?.total ?? 0;

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  if (items.length === 0) {
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader showNav={true} />
        <div className="flex-1 flex flex-col items-center justify-center px-4 pb-20">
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
        <div className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-info-bg)] py-3 px-4">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">您还没有登录，登录后可保存购物车数据</p>
            <Link
              href="/login?callbackUrl=/cart"
              className="shrink-0 text-[length:var(--type-body)] font-medium text-[var(--brand-color-link)] hover:text-[var(--brand-color-link-hover)]"
            >
              登录
            </Link>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 pt-8">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '购物车' }
        ]} />

        <div className="flex items-center gap-3 mb-8">
          <ShoppingCart className="w-7 h-7 text-brand-600" />
          <h1 className="text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] text-[var(--brand-color-text)]">购物车</h1>
          <span className="text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">({totalItems} 件商品)</span>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">

            {classificationPending && <section aria-label="商品价格核对" className={`rounded-xl p-4 ${uiSurfaces.panel}`}>
              {promotion.loading || (!promotionIdentityReady && !promotionIdentityError) ? <p role="status" className="flex items-center gap-2 text-[length:var(--type-body)]"><Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />{displayQuote ? '正在重新计算优惠…' : '正在核对商品价格…'}</p> : <>
                {promotion.issues.map((issue) => <p role="alert" key={issue.ruleId}>{issue.message}</p>)}
                <button type="button" onClick={promotion.retry} className={uiSurfaces.linkButton}>重新加载</button>
              </>}
              {displayQuote && unknownItems.map((item) => <p key={getCartItemKey(item)} className={`mt-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>{item.product.name} · 等待核价</p>)}
            </section>}
            {(Boolean(promotion.alternativePlans?.length) || promotionPreference) && <div className={`rounded-xl p-4 ${uiSurfaces.panel}`}>
              {Boolean(promotion.alternativePlans?.length) && <label className="flex flex-wrap items-center gap-2 text-[length:var(--type-body)]">
                <span>切换其他方案</span>
                <select aria-label="切换其他方案" disabled={pricingUnavailable} value="current" onChange={(event) => {
                  if (event.target.value === 'current') return;
                  const ids = JSON.parse(event.target.value) as string[];
                  setPromotionPreference(ids.length ? { excludedPromotionIds: ids } : null);
                }} className={`max-w-full min-h-[44px] rounded-lg border px-2 py-1.5 tabular-nums ${uiSurfaces.border}`}>
                  <option value="current">当前方案</option>
                  {promotion.alternativePlans?.map((plan) => {
                    const names = plan.promotionNames.join('、');
                    const label = plan.excludedPromotionIds.length ? names || plan.label : [plan.label, names].filter(Boolean).join(' · ');
                    return <option key={plan.id} value={JSON.stringify(plan.excludedPromotionIds)}>{label} · 应付 {formatPrice(plan.totalCents / 100)} · {plan.savedCents >= 0 ? `省 ${formatPrice(plan.savedCents / 100)}` : `增加 ${formatPrice(-plan.savedCents / 100)}`}</option>;
                  })}
                </select>
              </label>}
              {promotionPreference && <button type="button" disabled={promotion.loading || !identityUsable} onClick={() => setPromotionPreference(null)} className={`${uiSurfaces.linkButton} mt-2 text-[length:var(--type-body)]`}>恢复默认方案</button>}
            </div>}
            {pricedItems.length > 0 && <div className="min-w-0 space-y-3">
              <h2 className="flex items-center gap-2 font-medium text-gray-800"><Zap className="h-4 w-4 text-brand-500" />直接购买</h2>
              {pricedGroups.some((group) => group.id !== null) && <nav aria-label="当前生效活动" className="flex flex-wrap gap-2">
                {pricedGroups.map((group, groupIndex) => group.id !== null && <a key={group.id} href={`#cart-promotion-group-${groupIndex}`} className={`inline-flex min-h-[44px] max-w-full items-center break-words rounded-full border px-3 py-1 tabular-nums text-[length:var(--type-meta)] lg:min-h-0 ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.text} ${uiSurfaces.border}`}>
                  {group.name} · {group.savedCents >= 0 ? `省 ${formatPrice(group.savedCents / 100)}` : `增加 ${formatPrice(-group.savedCents / 100)}`}
                </a>)}
              </nav>}
              {pricedGroups.map((group, groupIndex) => <section id={`cart-promotion-group-${groupIndex}`} key={group.id === null ? 'ordinary' : `promotion:${group.id}`} className={`min-w-0 rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
                {group.id !== null && <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${uiSurfaces.border}`}>
                  <h3 className={`min-w-0 break-words text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.titleText}`}>{group.name} · {group.lineIndices.reduce((count, index) => count + productItems[index].quantity, 0)} 件商品</h3>
                  <span className={`text-[length:var(--type-card-body)] font-medium tabular-nums ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.textInteractive}`}>{group.savedCents >= 0 ? `本组已省 ${formatPrice(group.savedCents / 100)}` : `本组增加 ${formatPrice(-group.savedCents / 100)}`}</span>
                </div>}
                <div className={`divide-y ${uiSurfaces.border}`}>{group.lineIndices.map((sourceIndex) => {
                  const item = productItems[sourceIndex];
                  const row = displayQuote!.rows.get(getCartItemKey(item))!;
                  const { lineDiscount, bands: serverBands, salePrice, lineTotal } = row;
                  const otherQualifications = row.promotions.filter((line) => line.role === 'qualifier' && line.id !== group.id);
                  return <div key={getCartItemKey(item)} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[length:var(--type-body)]">
                    <div className="min-w-0 flex-1 basis-40"><Link href={`/products/${item.product.id}`} className={`block break-words font-medium ${uiSurfaces.textInteractiveHover} ${uiSurfaces.titleText}`}>{item.product.name}</Link>
                      <p className={`break-words text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                        {item.product.catalogNumber}{item.product.spec ? ` · ${item.product.spec}` : ''}
                        <PriceTraceCode itemKey={`cart:${item.product.catalogNumber || item.product.id}`} separator=" · " />
                      </p>
                      {item.product.pointsBadge && (() => {
                        const badge = item.product.pointsBadge;
                        const estLinePoints =
                          typeof badge.estimatedRebatePoints === 'number' && badge.estimatedRebatePoints > 0
                            ? badge.estimatedRebatePoints * item.quantity
                            : badge.rebatePct > 0
                              ? calculateEstimatedRebatePoints(Math.round((lineTotal ?? 0) * 100), badge.rebatePct / 100)
                              : 0;
                        return (
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[length:var(--type-card-meta)] font-medium tabular-nums ${POINTS_BADGE_TONE_CLASSES[badge.badgeGroup]}`}
                            >
                              {badge.badgeLabel}
                              {badge.maxRedemptionCapPct > 0 ? ` · 最高抵扣${badge.maxRedemptionCapPct}%` : ''}
                              {estLinePoints > 0 ? ` · 预计获得 ${formatPoints(estLinePoints)} Green Point` : ''}
                            </span>
                          </div>
                        );
                      })()}
                      {otherQualifications.map((line) => <p key={line.id} className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>同时满足 {line.name} 条件</p>)}
                      {row.labels.map((label) => <p key={label} className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>{label}</p>)}
                    </div>
                    <div className="relative isolate -mx-1 overflow-hidden rounded px-1 py-0.5 tabular-nums">
                      <PriceTraceSurface itemKey={`cart-unit:${item.product.catalogNumber || item.product.id}`} />
                      <span className={`relative z-10 font-medium ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.textInteractive}`}>{serverBands && serverBands.length > 1 ? '多档价格' : <>{lineDiscount > 0 ? (item.addon ? '加购价 ' : '活动价 ') : item.addon ? '原价 ' : ''}{formatPrice(salePrice)}</>}</span>
                    </div>
                    <div className={`flex items-center rounded-lg border ${uiSurfaces.border}`}><button aria-label="减少数量" disabled={pricingUnavailable} onClick={() => decrementWithUndo(item, optionStep(item))} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.focusRing}`}><Minus className="h-3.5 w-3.5" /></button><span className="min-w-8 text-center tabular-nums">{item.quantity}</span><button aria-label="增加数量" disabled={pricingUnavailable || !canIncreasePromotionItem(item, promotion.evals)} onClick={() => updateQuantity(getCartItemKey(item), item.quantity + optionStep(item), Boolean(promotion.serverLineTotals && selectedQualification(item)?.canChooseAddon))} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center disabled:opacity-40 ${uiSurfaces.focusRing}`}><Plus className="h-3.5 w-3.5" /></button></div>
                    <span className="relative isolate -mx-1 inline-block overflow-hidden rounded px-1 py-0.5">
                      <PriceTraceSurface itemKey={`cart-line:${item.product.catalogNumber || item.product.id}`} />
                      <span className={`relative z-10 font-medium tabular-nums ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.textInteractive}`}>{formatPrice(lineTotal ?? 0)}</span>
                    </span>
                    <button aria-label={`移除 ${item.product.name}`} onClick={() => removeWithUndo(item)} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}><Trash2 className="h-4 w-4" /></button>
                  </div>;
                })}</div>
              </section>)}
              <fieldset disabled={pricingUnavailable}><CartPromotionPanel items={pricedItems} preview={panelPromotion ?? undefined} allowOriginalPriceSettlement={!checkoutDisabled} /></fieldset>
            </div>}

            {unpricedItems.length > 0 && (
              <div className="mt-6">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-medium text-gray-800 flex items-center gap-2">
                    <Package className="w-4 h-4 text-amber-500" /> 询价产品
                  </h2>
                </div>
                {unpricedItems.map((item) => (
                  'product' in item ? (
                    <div key={getCartItemKey(item)} className={`relative mb-3 flex gap-4 overflow-hidden rounded-xl p-4 sm:p-5 ${uiSurfaces.panel}`}
                      onTouchStart={(e) => setTouchState({ id: getCartItemKey(item), startX: e.touches[0].clientX })}
                      onTouchMove={(e) => {
                        if (!touchState || touchState.id !== getCartItemKey(item)) return;
                        const diff = e.touches[0].clientX - touchState.startX;
                        if (diff < -80) setSwipedId(getCartItemKey(item));
                        else if (diff > 40) setSwipedId(null);
                      }}
                      onTouchEnd={() => setTouchState(null)}
                    >
                      <button onClick={() => removeWithUndo(item)} className={`absolute left-0 top-0 bottom-0 w-20 bg-red-500 text-white flex items-center justify-center transition-transform ${swipedId === getCartItemKey(item) ? 'translate-x-0' : '-translate-x-full'}`}>
                        <Trash2 className="w-5 h-5" />
                      </button>
                      <span className={`absolute right-3 top-3 rounded-full bg-[var(--brand-color-warning-bg)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.text}`}>待报价</span>
                      <div className={`flex-1 min-w-0 transition-transform ${swipedId === getCartItemKey(item) ? '-translate-x-20' : 'translate-x-0'}`}>
                        <div className="flex items-start gap-3 mb-2">
                          <div className="bg-amber-50 rounded p-2 flex-shrink-0">
                            <Package className="w-5 h-5 text-amber-600" />
                          </div>
                          <div className="min-w-0 pr-20 sm:pr-0">
                            <Link href={`/products/${item.product.id}`} className="group block">
                              <h3 className={`font-medium text-[length:var(--type-body)] leading-snug sm:text-[length:var(--type-card-title)] ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive-hover)]`}>{item.product.name}</h3>
                              <p className="text-[length:var(--type-meta)] text-gray-600 mt-0.5">{item.product.brand} · {item.product.catalogNumber}</p>
                            </Link>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[var(--brand-color-text-secondary)]">待报价</span>
                          <div className="flex items-center gap-2">
                            <div className="flex items-center border border-gray-200 rounded-lg">
                              <button aria-label="减少数量" disabled={pricingUnavailable} onClick={() => decrementWithUndo(item)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:bg-gray-50 text-gray-500 transition-colors"><Minus className="w-4 h-4" /></button>
                              <span className="px-3 py-1.5 text-[length:var(--type-body)] min-w-10 text-center font-medium tabular-nums">{item.quantity}</span>
                              <button aria-label="增加数量" disabled={pricingUnavailable || !canIncreasePromotionItem(item, promotion.evals)} onClick={() => updateQuantity(getCartItemKey(item), item.quantity + 1)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:bg-gray-50 text-gray-500 transition-colors"><Plus className="w-4 h-4" /></button>
                            </div>
                            <button onClick={() => removeWithUndo(item)} aria-label={`移除 ${item.product.name}`} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div key={item.quickId} className={`relative mb-3 flex gap-4 overflow-hidden rounded-xl p-4 sm:p-5 ${uiSurfaces.panel}`}
                      onTouchStart={(e) => setTouchState({ id: item.quickId, startX: e.touches[0].clientX })}
                      onTouchMove={(e) => {
                        if (!touchState || touchState.id !== item.quickId) return;
                        const diff = e.touches[0].clientX - touchState.startX;
                        if (diff < -80) setSwipedId(item.quickId);
                        else if (diff > 40) setSwipedId(null);
                      }}
                      onTouchEnd={() => setTouchState(null)}
                    >
                      <button onClick={() => removeWithUndo(item)} className={`absolute left-0 top-0 bottom-0 w-20 bg-red-500 text-white flex items-center justify-center transition-transform ${swipedId === item.quickId ? 'translate-x-0' : '-translate-x-full'}`}>
                        <Trash2 className="w-5 h-5" />
                      </button>
                      <span className={`absolute right-3 top-3 rounded-full bg-[var(--brand-color-warning-bg)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.text}`}>快速询价</span>
                      <div className={`flex-1 min-w-0 transition-transform ${swipedId === item.quickId ? '-translate-x-20' : 'translate-x-0'}`}>
                        <div className="flex items-start gap-3 mb-2">
                          <div className="bg-amber-50 rounded p-2 flex-shrink-0">
                            <Package className="w-5 h-5 text-amber-600" />
                          </div>
                          <div className="min-w-0 pr-20 sm:pr-0">
                            <h3 className="font-medium text-gray-900 text-[length:var(--type-body)] sm:text-[length:var(--type-card-title)] leading-snug">{item.name}</h3>
                            <p className="text-[length:var(--type-meta)] text-gray-600 mt-0.5">{item.brand} · {item.catalogNumber}</p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-medium tabular-nums text-[var(--brand-color-text-secondary)]">{item.quantity} × {item.unit}</span>
                          <div className="flex items-center gap-2">
                            <div className="flex items-center border border-gray-200 rounded-lg">
                              <button aria-label="减少数量" disabled={pricingUnavailable} onClick={() => decrementWithUndo(item)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:bg-gray-50 text-gray-500 transition-colors"><Minus className="w-4 h-4" /></button>
                              <span className="px-3 py-1.5 text-[length:var(--type-body)] min-w-10 text-center font-medium tabular-nums">{item.quantity}</span>
                              <button disabled={pricingUnavailable} onClick={() => updateQuantity(item.quickId, item.quantity + 1)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:bg-gray-50 text-gray-500 transition-colors"><Plus className="w-4 h-4" /></button>
                            </div>
                            <button onClick={() => removeWithUndo(item)} aria-label={`移除 ${item.name}`} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                ))}
              </div>
            )}



          </div>
          <div className="lg:col-span-1">
            <section aria-label="订单操作" className={`sticky top-20 rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.panelStrong}`}>
              <h2 className="text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] sm:text-[length:var(--type-section)] mb-4 text-[var(--brand-color-text)]">订单操作</h2>

              {pricedItems.length > 0 && (
                <div className="mb-4">
                  <div className="text-[length:var(--type-body)] text-gray-500 mb-2">商品预估金额</div>
                  {displayPromotion && displayPromotion.discountTotal !== 0 && <p className={`mb-2 text-[length:var(--type-body)] tabular-nums ${pricingUnavailable ? uiSurfaces.textSecondary : uiSurfaces.text}`}>{displayPromotion.discountTotal > 0 ? `活动优惠 −${formatPrice(displayPromotion.discountTotal)}` : `活动金额增加 ${formatPrice(-displayPromotion.discountTotal)}`}</p>}
                  <KeyValueList
                    className="mb-3 tabular-nums"
                    items={[{
                      label: <><NumberTicker value={pricedItems.reduce((sum, item) => sum + item.quantity, 0)} /> 件商品<PriceTraceCode itemKey="cart:summary" separator=" · " /></>,
                      value: (
                        <span className="relative isolate -mx-1 inline-block overflow-hidden rounded px-1 py-0.5">
                          <PriceTraceSurface itemKey="cart:summary" guardTamper />
                          <span className={`relative z-10 text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                            {promotion.loading ? <span role="status" className="inline-flex items-center gap-2"><Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />计算中…</span> : pricingUnavailable ? '待确认' : formatPrice(estimatedTotal)}
                          </span>
                        </span>
                      ),
                    }]}
                  />
                  <button
                    onClick={() => {
                      if (!session) {
                        router.push('/login?callbackUrl=/cart');
                      } else {
                        router.push('/order');
                      }
                    }}
                    disabled={checkoutDisabled}
                    className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! w-full min-h-[44px] py-3 text-[length:var(--type-button)] disabled:opacity-50`}
                  >
                    {promotion.loading ? <><Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />核价中…</> : <><Zap className="w-4 h-4" />立即下单</>}
                  </button>
                </div>
              )}

              {pricedItems.length > 0 && unpricedItems.length > 0 && (
                <div className="border-t border-gray-100 my-4" />
              )}

              {unpricedItems.length > 0 && (
                <div>
                  <div className="text-[length:var(--type-body)] text-gray-500 mb-2">询价产品</div>
                  <button
                    onClick={() => {
                      router.push('/inquiry');
                    }}
                    disabled={pricingUnavailable}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-amber-500 py-3 text-[length:var(--type-button)] font-medium text-white shadow-[0_12px_28px_rgba(245,158,11,0.22)] transition hover:-translate-y-px hover:bg-amber-600 active:translate-y-0"
                  >
                    <CheckCircle className="w-4 h-4" />提交询价
                  </button>
                </div>
              )}

              {!classificationPending && pricedItems.length === 0 && unpricedItems.length === 0 && (
                <div className="text-center text-gray-600 text-[length:var(--type-body)] py-4">购物车是空的</div>
              )}

              <div className="mt-5 pt-4 border-t border-gray-200 space-y-2">
                <button
                  onClick={() => {
                    setHistoryDialog({ owner: promotionViewerKey, records: getCartHistory() });
                  }}
                  className={`${uiSurfaces.linkButton} w-full py-2.5`}
                >
                  <History className="w-4 h-4" /> 购物车历史
                </button>
                <button
                  onClick={() => {
                    const name = `购物车历史 ${new Date().toLocaleString('zh-CN')}`;
                    forceSync();
                    setTimeout(() => {
                      saveCartHistory(name);
                      router.push('/cart');
                    }, 700);
                  }}
                  className={`${uiSurfaces.linkButton} w-full py-2.5`}
                >
                  <Save className="w-4 h-4" /> 保存当前购物车
                </button>
                <button
                  type="button"
                  disabled={!identityUsable}
                  onClick={() => setClearIntent({ items, promotionViewerKey, promotionQuoteGeneration })}
                  className={`w-full gap-2 ${uiSurfaces.buttonDanger} dark:text-red-200! hover:bg-[var(--brand-color-error-bg)]! ${uiSurfaces.focusRing}`}
                >
                  <Trash2 className="w-4 h-4" /> 清空购物车
                </button>
              </div>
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
                <div className="text-center text-gray-600 py-12 text-[length:var(--type-body)]">暂无保存的历史记录</div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {history.map((record, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        restoreFromHistory(idx);
                        setHistoryDialog(null);
                        router.push('/cart');
                      }}
                      className="w-full text-left px-5 py-4 hover:bg-gray-50 transition-colors"
                    >
                      <div className="font-medium text-gray-800 text-[length:var(--type-body)] mb-1">{record.name}</div>
                      <div className="flex items-center gap-1.5 text-[length:var(--type-meta)] text-gray-600">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(record.savedAt).toLocaleString('zh-CN')}
                        <span className="text-gray-500 mx-1">·</span>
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
