'use client';

import { useState, useRef, useEffect, useId, useLayoutEffect } from 'react';
import Link from 'next/link';
import { ShoppingCart, X, Plus, Minus, Trash2 } from 'lucide-react';
import { useCart, getCartItemKey, type ProductCartItem } from '@/context/CartContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatBadgeCount } from '@/lib/design-vocabulary';

import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
import { canIncreasePromotionItem } from '@/lib/cart-promotions/detect';
import { usePromotionPreview } from '@/components/promotions/usePromotionPreview';

const cartIconButtonClass = `inline-flex h-10 w-10 items-center justify-center rounded-[var(--brand-border-radius)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;
const quantityButtonClass = `inline-flex h-8 w-8 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;
const removeButtonClass = `inline-flex h-8 w-8 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`;

export default function CartPopover() {
  const { items, totalItems, updateQuantity, removeItem, promotionPreference, promotionViewerKey, promotionIdentityReady, promotionIdentityError, promotionQuoteGeneration } = useCart();
  const productItems = items.filter((item) => !item.isQuickOrder) as ProductCartItem[];
  const [open, setOpen] = useState(false);
  const promotion = usePromotionPreview(productItems, promotionViewerKey, { enabled: open, promotionPreference,
    viewerReady: promotionIdentityReady, identityError: promotionIdentityError, quoteGeneration: promotionQuoteGeneration });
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
          <span aria-hidden="true" className={`absolute -right-1 -top-1 flex h-5 min-h-0 min-w-5 items-center justify-center rounded-full border-0 px-1.5 text-[length:var(--type-card-meta)] font-bold leading-none tabular-nums ${uiSurfaces.badgeError}`}>
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div ref={panelRef} id={panelId} role="region" aria-label="购物车预览" data-header-popup className={`absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] origin-top-right overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.popoverEnter} ${uiSurfaces.panelStrong}`}>
          <div data-header-popup-section className="flex items-center justify-between border-b border-[var(--brand-color-border)] px-4 py-3">
            <span className={`text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.titleText}`}>购物车 ({totalItems})</span>
            <button
              type="button"
              aria-label="关闭购物车预览"
              onClick={closeAndRestoreFocus}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-[var(--brand-border-radius-sm)] ${uiSurfaces.textInteractive} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
            >
              <X size={14} />
            </button>
          </div>

          <div data-header-popup-body className="max-h-72 overflow-y-auto">
            {items.length === 0 ? (
              <div data-header-popup-body className="flex flex-col items-center gap-2.5 px-6 py-8 text-center">
                <span className={`${uiSurfaces.iconTile} h-10 w-10`} aria-hidden="true">
                  <ShoppingCart size={18} />
                </span>
                <div className="space-y-1">
                  <p className={`text-[length:var(--type-card-title-compact)] font-medium ${uiSurfaces.titleText}`}>购物车是空的</p>
                  <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>可按货号、名称或场景挑选试剂耗材</p>
                </div>
                <Link
                  href="/products"
                  onClick={() => setOpen(false)}
                  className={`${uiSurfaces.buttonSecondary} !min-h-8 h-8 px-3 text-[length:var(--type-card-meta)] ${uiSurfaces.focusRing}`}
                >
                  去浏览产品
                </Link>
              </div>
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
                          <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textQuaternary}`}>{i.brand} · {i.catalogNumber}</p>
                          <div className="flex items-center justify-between mt-2">
                            <span className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-warning-text)]">待报价</span>
                            <div className="flex items-center gap-1">
                              <button type="button" aria-label="减少数量" onClick={() => updateQuantity(i.quickId, i.quantity - 1)} className={quantityButtonClass}><Minus size={12} /></button>
                              <span className="text-[length:var(--type-card-meta)] font-medium tabular-nums w-5 text-center">{i.quantity}</span>
                              <button type="button" aria-label="增加数量" onClick={() => updateQuantity(i.quickId, i.quantity + 1)} className={quantityButtonClass}><Plus size={12} /></button>
                              <button type="button" aria-label="移除商品" onClick={() => removeItem(i.quickId)} className={`${removeButtonClass} ml-1`}><Trash2 size={12} /></button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  } else {
                    const i = item;
                    // 方案③：展示价由服务端预计算（displayPrice），前端只渲染
                    const salePrice = getEffectiveProductPrice(i.product);
                    const index = promotion.serverLineTotals ? productItems.indexOf(i) : pricedItems.indexOf(i);
                    const lineTotal = promotion.serverLineTotals?.[index] ?? (salePrice * i.quantity - (promotion.lineDiscounts[String(index)] ?? 0));
                    const unpriced = promotion.serverLineTotals ? promotion.serverLineTotals[index] === null : salePrice <= 0;
                    return (
                      <div key={getCartItemKey(i)} className="px-4 py-3 flex items-start gap-3">
                        <div className="flex-1 min-w-0">
                          <p className={`truncate text-[length:var(--type-card-title-compact)] font-medium ${uiSurfaces.text}`}>{i.product.name}</p>
                          <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textQuaternary}`}>{i.product.brand} · {i.product.catalogNumber}</p>
                          <div className="flex items-center justify-between mt-2">
                            <span className={`text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                              {promotion.loading ? '正在核价' : promotion.issues.length ? '价格待确认' : unpriced ? '待报价' : formatPrice(lineTotal)}
                            </span>
                            <div className="flex items-center gap-1">
                              <button type="button" aria-label="减少数量" onClick={() => updateQuantity(getCartItemKey(i), i.quantity - optionStep(i))} className={quantityButtonClass}><Minus size={12} /></button>
                              <span className="text-[length:var(--type-card-meta)] font-medium tabular-nums w-5 text-center">{i.quantity}</span>
                              <button disabled={promotion.loading || promotion.issues.length > 0 || (promotion.serverLineTotals ? Boolean(i.addon && !selectedQualification(i)?.canChooseAddon) : promotion.statuses === undefined && !canIncreasePromotionItem(i, promotion.evals))} type="button" aria-label="增加数量" onClick={() => updateQuantity(getCartItemKey(i), i.quantity + optionStep(i), Boolean(promotion.serverLineTotals && selectedQualification(i)?.canChooseAddon))} className={quantityButtonClass}><Plus size={12} /></button>
                              <button type="button" aria-label="移除商品" onClick={() => removeItem(getCartItemKey(i))} className={`${removeButtonClass} ml-1`}><Trash2 size={12} /></button>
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
