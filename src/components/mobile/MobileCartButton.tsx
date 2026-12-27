'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ShoppingCart, Plus, Minus, Trash2 } from 'lucide-react';
import { getCartItemKey, useCart, type ProductCartItem } from '@/context/CartContext';
import { useCartItemRemoval } from '@/components/CartPopover';
import type { UndoToastOptions } from '@/context/ToastContext';
import { EmptyState, NumberTicker, UndoToast } from '@/components/ui';
import { formatBadgeCount } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
import { canIncreasePromotionItem } from '@/lib/cart-promotions/detect';
import { useLocalCartPromotion } from '@/components/promotions/useLocalCartPromotion';
import BottomPopup from './BottomPopup';

type MobileCartButtonProps = {
  active?: boolean;
};

export default function MobileCartButton({ active = false }: MobileCartButtonProps) {
  const cart = useCart();
  const {
    items,
    totalItems,
    updateQuantity,
    promotionIdentityReady = true,
    promotionIdentityError = false,
    cartHydrating = false,
  } = cart;
  const productItems = items.filter((item): item is ProductCartItem => !item.isQuickOrder);
  const nextUndoId = useRef(0);
  const [undoToasts, setUndoToasts] = useState<(UndoToastOptions & { id: number; deadline: number })[]>([]);
  const { removeWithUndo, decrementWithUndo } = useCartItemRemoval(cart, (options) => {
    const entry = { ...options, id: ++nextUndoId.current, deadline: performance.now() + (options.durationMs ?? 5000) };
    setUndoToasts((previous) => [...previous, entry]);
  });
  const badge = formatBadgeCount(totalItems);
  const [open, setOpen] = useState(false);
  const promotion = useLocalCartPromotion(productItems, {
    enabled: open,
    viewerReady: promotionIdentityReady,
    identityError: promotionIdentityError,
    cartHydrating,
  });
  const pricedItems = productItems.filter((item, index) => (
    promotion.serverLineTotals
      ? promotion.serverLineTotals[index] !== null
      : isPricedProduct(item.product)
  ));
  const selectedQualification = (item: ProductCartItem) => promotion.qualifications?.find((view) => view.ruleId === item.addon?.ruleId);
  const optionStep = (item: ProductCartItem) =>
    selectedQualification(item)?.options?.find((option) => option.catalogNumber === item.product.catalogNumber)?.quantity
    ?? CART_ADDON_RULES.find((rule) => rule.id === item.addon?.ruleId)?.addonOptions?.find((option) => option.catalogNumber === item.product.catalogNumber)?.quantity
    ?? 1;

  const dismissUndo = (id: number) => setUndoToasts((previous) => previous.filter((entry) => entry.id !== id));

  useEffect(() => {
    const timers = undoToasts.map(({ id, deadline }) => setTimeout(
      () => dismissUndo(id), Math.max(0, deadline - performance.now()),
    ));
    return () => timers.forEach(clearTimeout);
  }, [undoToasts]);

  // Keep the undo buttons in the modal focus scope while the cart drawer is open.
  const undoList = undoToasts.map((entry) => (
    <UndoToast
      key={entry.id}
      message={entry.message}
      onDismiss={() => dismissUndo(entry.id)}
      onUndo={() => {
        entry.onUndo();
        dismissUndo(entry.id);
      }}
    />
  ));

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
        className={`relative ${uiSurfaces.mobileNavItem} ${active || open ? uiSurfaces.mobileNavItemActive : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="购物车"
      >
        <span className="relative inline-flex items-center justify-center">
          <ShoppingCart size={20} className="pointer-events-none" />
          {badge && (
            <span className="absolute -right-2.5 -top-1.5 flex h-[18px] min-h-0 min-w-[18px] items-center justify-center rounded-full bg-[var(--brand-color-error-bg)] px-1 text-[length:var(--type-card-meta)] font-medium leading-none tabular-nums text-[var(--brand-color-error-text)] dark:text-red-200">
              {badge}
            </span>
          )}
        </span>
        <span>购物车</span>
      </button>

      <BottomPopup label="购物车" isOpen={open} onClose={() => setOpen(false)}>
        <h2 className={`border-b px-4 pb-3 text-[length:var(--type-section-mobile)] font-medium tabular-nums ${uiSurfaces.border} ${uiSurfaces.titleText}`}>
          购物车 (<NumberTicker value={totalItems} />)
        </h2>

        <div className="max-h-60 overflow-y-auto">
          {items.length === 0 ? (
            <EmptyState
              title="购物车是空的"
              icon={<ShoppingCart size={18} />}
              className="px-4"
            />
          ) : (
            <div className="divide-y divide-[var(--surface-border)]">
              {items.map((item) => {
                if (item.isQuickOrder) {
                  const i = item;
                  return (
                    <div key={i.quickId} className="flex items-start gap-3 px-4 py-3">
                      <span className={`mt-0.5 shrink-0 rounded bg-[var(--brand-color-warning-bg)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.text}`}>急</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[length:var(--type-card-title-compact)] font-medium text-[var(--brand-color-text)]">{i.name}</p>
                        <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{i.brand} · {i.catalogNumber}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                          <span className="text-[length:var(--type-card-title-compact)] font-medium text-[var(--brand-color-text-secondary)]">待报价</span>
                          <div className="flex items-center gap-1">
                            <button type="button" aria-label="减少数量" onClick={() => decrementWithUndo(i)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Minus size={14} /></button>
                            <span className="w-8 text-center tabular-nums text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text)]">{i.quantity}</span>
                            <button type="button" aria-label="增加数量" onClick={() => updateQuantity(i.quickId, i.quantity + 1)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Plus size={14} /></button>
                            <button type="button" aria-label="移除商品" onClick={() => removeWithUndo(i)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupDangerControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 hover:border-[var(--brand-color-error-border)] hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}><Trash2 size={16} /></button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                } else {
                  const i = item;
                  const itemKey = getCartItemKey(i);
                  // 展示价优先以服务端购物车核价结果为准（与 /cart、CartPopover 保持一致）
                  const index = promotion.serverLineTotals ? productItems.indexOf(i) : pricedItems.indexOf(i);
                  const ordinaryTotal = promotion.serverOrdinaryLineTotals?.[index];
                  const salePrice = ordinaryTotal != null && i.quantity > 0 ? ordinaryTotal / i.quantity : getEffectiveProductPrice(i.product);
                  const lineTotal = promotion.serverLineTotals?.[index] ?? (salePrice * i.quantity - (promotion.lineDiscounts[String(index)] ?? 0));
                  const unpriced = promotion.serverLineTotals ? promotion.serverLineTotals[index] === null : salePrice <= 0;
                  return (
                    <div key={itemKey} className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[length:var(--type-card-title-compact)] font-medium text-[var(--brand-color-text)]">{i.product.name}</p>
                        <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{i.product.brand} · {i.product.catalogNumber}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                          <span className="text-[length:var(--type-card-title-compact)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                            {promotion.loading ? '读取中' : promotion.issues.length ? '价格待确认' : unpriced ? '待报价' : formatPrice(lineTotal)}
                          </span>
                          <div className="flex items-center gap-1">
                            <button type="button" aria-label="减少数量" onClick={() => decrementWithUndo(i, optionStep(i))} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Minus size={14} /></button>
                            <span className="w-8 text-center tabular-nums text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text)]">{i.quantity}</span>
                            <button disabled={Boolean(i.addon) && (promotion.loading || promotion.issues.length > 0 || (promotion.serverLineTotals ? !selectedQualification(i)?.canChooseAddon : promotion.statuses === undefined && !canIncreasePromotionItem(i, promotion.evals)))} type="button" aria-label="增加数量" onClick={() => updateQuantity(itemKey, i.quantity + optionStep(i), Boolean(promotion.serverLineTotals && selectedQualification(i)?.canChooseAddon))} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 disabled:opacity-50 ${uiSurfaces.focusRing}`}><Plus size={14} /></button>
                            <button type="button" aria-label="移除商品" onClick={() => removeWithUndo(i)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupDangerControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 hover:border-[var(--brand-color-error-border)] hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}><Trash2 size={16} /></button>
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
          <div className={`border-t px-4 py-3 ${uiSurfaces.border}`}>
            <Link
              href="/cart"
              onClick={() => setOpen(false)}
              className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! w-full text-center text-[length:var(--type-card-title-compact)]`}
            >
              查看购物车
            </Link>
          </div>
        )}
        {open && undoList.length > 0 && (
          <div className="flex max-h-[30dvh] flex-col gap-2 overflow-y-auto px-4 py-3">{undoList}</div>
        )}
      </BottomPopup>
      <div className="sr-only" aria-live="polite" aria-relevant="additions">
        {undoToasts.map((entry) => <div key={entry.id}>{entry.message}</div>)}
      </div>
      {!open && undoList.length > 0 && (
        <div className="pointer-events-none fixed bottom-[calc(var(--mobile-bottom-nav-height)+0.75rem)] left-1/2 z-[calc(var(--site-overlay-z)+20)] flex w-max max-w-[calc(100%_-_2rem)] -translate-x-1/2 flex-col gap-2">
          {undoList}
        </div>
      )}
    </>
  );
}
