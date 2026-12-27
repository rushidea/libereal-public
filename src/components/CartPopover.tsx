'use client';

import { useState, useRef, useEffect, useId, useLayoutEffect } from 'react';
import Link from 'next/link';
import { ShoppingCart, X, Plus, Minus, Trash2 } from 'lucide-react';
import { useCart, getCartItemKey, getProductCartKey, type CartItem, type ProductCartItem } from '@/context/CartContext';
import { useOptionalToast, type UndoToastOptions } from '@/context/ToastContext';
import { EmptyState, NumberTicker, useExitPresence } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatBadgeCount } from '@/lib/design-vocabulary';

import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
import { canIncreasePromotionItem } from '@/lib/cart-promotions/detect';
import { useLocalCartPromotion } from '@/components/promotions/useLocalCartPromotion';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';

const cartIconButtonClass = `inline-flex h-11 w-11 items-center justify-center rounded-[var(--brand-border-radius)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;
const quantityButtonClass = `inline-flex h-11 w-11 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;
const removeButtonClass = `inline-flex h-11 w-11 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`;

type CartState = ReturnType<typeof useCart>;
type PendingCartUndo = { removedFromView: boolean; deadline: number };

export function useCartItemRemoval(cart: CartState, showInDrawer?: (options: UndoToastOptions) => void) {
  const toast = useOptionalToast();
  const latestCart = useRef(cart);
  const pending = useRef(new Map<string, PendingCartUndo>());

  useLayoutEffect(() => {
    const previous = latestCart.current;
    latestCart.current = cart;
    if (previous.promotionViewerKey !== cart.promotionViewerKey || !cart.promotionIdentityReady || cart.promotionIdentityError) {
      pending.current.clear();
      return;
    }

    const present = new Set(cart.items.map(getCartItemKey));
    for (const [key, entry] of pending.current) {
      if (performance.now() >= entry.deadline || (entry.removedFromView && present.has(key))) {
        pending.current.delete(key);
      } else if (!present.has(key)) {
        entry.removedFromView = true;
      }
    }
  }, [cart]);

  useLayoutEffect(() => {
    const active = pending.current;
    return () => active.clear();
  }, []);

  const removeWithUndo = (item: CartItem) => {
    const key = getCartItemKey(item);
    const current = latestCart.current;
    current.removeItem(key);
    if (!toast || !current.promotionIdentityReady || current.promotionIdentityError || (!item.isQuickOrder && item.addon)) return;

    const durationMs = 5000;
    const entry = { removedFromView: false, deadline: performance.now() + durationMs };
    pending.current.set(key, entry);
    const options: UndoToastOptions = {
      message: '已从购物车移除',
      durationMs,
      onUndo: () => {
        if (pending.current.get(key) !== entry) return;
        pending.current.delete(key);
        const active = latestCart.current;
        if (!entry.removedFromView || performance.now() >= entry.deadline) return;

        if (item.isQuickOrder) {
          const { name, brand, catalogNumber, quantity, unit } = item;
          active.addQuickOrderItem({ name, brand, catalogNumber, quantity, unit });
          return;
        }

        const productKey = getProductCartKey(item.product);
        if (active.items.some((row) => !row.isQuickOrder && !row.addon && getProductCartKey(row.product) === productKey)) return;
        active.addItem(item.product);
        if (item.quantity > 1) active.updateQuantity(key, item.quantity);
      },
    };
    if (showInDrawer) showInDrawer(options);
    else toast.showUndo(options);
  };

  const decrementWithUndo = (item: CartItem, step = 1) => {
    const quantity = item.quantity - step;
    if (!Number.isSafeInteger(quantity)) return;
    if (quantity <= 0) removeWithUndo(item);
    else latestCart.current.updateQuantity(getCartItemKey(item), quantity);
  };

  return { removeWithUndo, decrementWithUndo };
}

export default function CartPopover() {
  const cart = useCart();
  const { items, totalItems, updateQuantity, promotionIdentityReady, promotionIdentityError, cartHydrating } = cart;
  const { removeWithUndo, decrementWithUndo } = useCartItemRemoval(cart);
  const productItems = items.filter((item) => !item.isQuickOrder) as ProductCartItem[];
  const [open, setOpen] = useState(false);
  const panelMotion = useExitPresence(open);
  const promotion = useLocalCartPromotion(productItems, {
    enabled: open,
    viewerReady: promotionIdentityReady,
    identityError: promotionIdentityError,
    cartHydrating,
  });
  const pricedItems = productItems.filter((item, index) => promotion.serverLineTotals
    ? promotion.serverLineTotals[index] !== null : isPricedProduct(item.product));
  const selectedQualification = (item: ProductCartItem) => promotion.qualifications?.find((view) => view.ruleId === item.addon?.ruleId);
  const optionStep = (item: ProductCartItem) => selectedQualification(item)?.options.find((option) => option.catalogNumber === item.product.catalogNumber)?.quantity
    ?? CART_ADDON_RULES.find((rule) => rule.id === item.addon?.ruleId)?.addonOptions?.find((option) => option.catalogNumber === item.product.catalogNumber)?.quantity ?? 1;
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const closeAndRestoreFocus = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = triggerRef.current;
    if (!open || !panel || !anchor) return;

    const place = () => {
      const anchorBox = anchor.getBoundingClientRect();
      const edge = 12;
      const rightAlignedLeft = anchorBox.right - panel.offsetWidth;
      const left = Math.max(edge, Math.min(rightAlignedLeft, document.documentElement.clientWidth - panel.offsetWidth - edge));
      panel.style.right = `${rightAlignedLeft - left}px`;
      panel.style.transformOrigin = `${Math.min(panel.offsetWidth, Math.max(0, anchorBox.right - left))}px top`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  const badgeText = formatBadgeCount(totalItems);

  return (
    <div
      ref={ref}
      className="relative z-[100]"
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeAndRestoreFocus();
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`relative cursor-pointer ${cartIconButtonClass}`}
        aria-label="购物车"
      >
        <ShoppingCart size={22} aria-hidden="true" />
        {badgeText && (
          <span aria-hidden="true" className={`absolute -right-1 -top-1 flex h-5 min-h-0 min-w-5 items-center justify-center rounded-full border-0 px-1.5 text-[length:var(--type-card-meta)] font-medium leading-none tabular-nums ${uiSurfaces.badgeError}`}>
            {badgeText}
          </span>
        )}
      </button>

      {panelMotion.present && (
        <div
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label="购物车预览"
          aria-hidden={panelMotion.exiting || undefined}
          inert={panelMotion.exiting}
          onAnimationEnd={panelMotion.onAnimationEnd}
          data-header-popup
          className={`absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100dvw-32px)] origin-top-right overflow-hidden rounded-[var(--brand-border-radius-lg)] ${panelMotion.className ?? uiSurfaces.popoverEnter} ${uiSurfaces.panelStrong}`}
        >
          <div data-header-popup-section className="flex items-center justify-between border-b border-[var(--brand-color-border)] px-4 py-3">
            <span className={`text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.titleText}`}>购物车 (<NumberTicker value={totalItems} />)</span>
            <button
              type="button"
              aria-label="关闭购物车预览"
              onClick={closeAndRestoreFocus}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
            >
              <X size={14} />
            </button>
          </div>

          <div data-header-popup-body className="max-h-72 overflow-y-auto">
            {items.length === 0 ? (
              <EmptyState
                title="购物车是空的"
                icon={<ShoppingCart size={18} />}
                body={<>
                  <p>可按货号、名称或场景挑选试剂耗材</p>
                  <Link href="/products" onClick={() => setOpen(false)} className={`mt-3 min-h-[44px] px-4 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}>
                    去浏览产品
                  </Link>
                </>}
                className="px-6"
              />
            ) : (
              <div className="divide-y divide-[var(--brand-color-border-secondary)]">
                {items.map((item) => {

                  if (item.isQuickOrder) {
                    const i = item;
                    return (
                      <div key={i.quickId} className="px-4 py-3 flex items-start gap-3">
                        <span className={`mt-0.5 min-h-0 rounded-[var(--brand-border-radius-sm)] border-0 px-1.5 py-0.5 text-[length:var(--type-card-meta)] leading-4 ${uiSurfaces.badgeWarning}`}>急</span>
                        <div className="flex-1 min-w-0">
                          <p className={`truncate text-[length:var(--type-card-title-compact)] font-medium ${uiSurfaces.text}`}>{i.name}</p>
                          <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>{i.brand} · {i.catalogNumber}</p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text-secondary)]">待报价</span>
                            <div className="flex items-center gap-1">
                              <button type="button" aria-label="减少数量" onClick={() => decrementWithUndo(i)} className={quantityButtonClass}><Minus size={12} /></button>
                              <span className="text-[length:var(--type-card-meta)] font-medium tabular-nums w-5 text-center">{i.quantity}</span>
                              <button type="button" aria-label="增加数量" onClick={() => updateQuantity(i.quickId, i.quantity + 1)} className={quantityButtonClass}><Plus size={12} /></button>
                              <button type="button" aria-label="移除商品" onClick={() => removeWithUndo(i)} className={`${removeButtonClass} ml-1`}><Trash2 size={12} /></button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  } else {
                    const i = item;
                    // 方案③：展示价由服务端预计算（displayPrice），前端只渲染
                    const index = promotion.serverLineTotals ? productItems.indexOf(i) : pricedItems.indexOf(i);
                    const ordinaryTotal = promotion.serverOrdinaryLineTotals?.[index];
                    const salePrice = ordinaryTotal != null && i.quantity > 0 ? ordinaryTotal / i.quantity : getEffectiveProductPrice(i.product);
                    const lineTotal = promotion.serverLineTotals?.[index] ?? (salePrice * i.quantity - (promotion.lineDiscounts[String(index)] ?? 0));
                    const unpriced = promotion.serverLineTotals ? promotion.serverLineTotals[index] === null : salePrice <= 0;
                    return (
                      <div key={getCartItemKey(i)} className="px-4 py-3 flex items-start gap-3">
                        <div className="flex-1 min-w-0">
                          <p className={`truncate text-[length:var(--type-card-title-compact)] font-medium ${uiSurfaces.text}`}>{i.product.name}</p>
                          <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                            {i.product.brand} · {i.product.catalogNumber}
                            <PriceTraceCode itemKey={`popover:${i.product.catalogNumber || i.product.id}`} separator=" · " />
                          </p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className={`relative isolate -mx-1 inline-block overflow-hidden rounded px-1 text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                              <PriceTraceSurface itemKey={`popover:${i.product.catalogNumber || i.product.id}`} />
                              <span className="relative z-10">
                                {promotion.loading ? '读取中' : promotion.issues.length ? '价格待确认' : unpriced ? '待报价' : formatPrice(lineTotal)}
                              </span>
                            </span>
                            <div className="flex items-center gap-1">
                              <button type="button" aria-label="减少数量" onClick={() => decrementWithUndo(i, optionStep(i))} className={quantityButtonClass}><Minus size={12} /></button>
                              <span className="text-[length:var(--type-card-meta)] font-medium tabular-nums w-5 text-center">{i.quantity}</span>
                              <button disabled={Boolean(i.addon) && (promotion.loading || promotion.issues.length > 0 || (promotion.serverLineTotals ? !selectedQualification(i)?.canChooseAddon : promotion.statuses === undefined && !canIncreasePromotionItem(i, promotion.evals)))} type="button" aria-label="增加数量" onClick={() => updateQuantity(getCartItemKey(i), i.quantity + optionStep(i), Boolean(promotion.serverLineTotals && selectedQualification(i)?.canChooseAddon))} className={quantityButtonClass}><Plus size={12} /></button>
                              <button type="button" aria-label="移除商品" onClick={() => removeWithUndo(i)} className={`${removeButtonClass} ml-1`}><Trash2 size={12} /></button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }
                })}
              </div>
            )}
          </div>

          {items.length > 0 && (
            <div data-header-popup-section className="border-t border-[var(--brand-color-border)] px-4 py-3">
              <Link
                href="/cart"
                onClick={() => setOpen(false)}
                className={`${uiSurfaces.buttonPrimary} w-full px-4`}
              >
                查看购物车
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
