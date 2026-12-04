'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ShoppingCart, Plus, Minus, Trash2 } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { formatBadgeCount } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import BottomPopup from './BottomPopup';

type MobileCartButtonProps = {
  active?: boolean;
};

export default function MobileCartButton({ active = false }: MobileCartButtonProps) {
  const { items, totalItems, updateQuantity, removeItem } = useCart();
  const badge = formatBadgeCount(totalItems);
  const [open, setOpen] = useState(false);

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
        <ShoppingCart size={22} className="pointer-events-none" />
        <span>购物车</span>
        {badge && (
          <span className={`absolute -right-0.5 -top-0.5 flex h-5 min-h-0 min-w-[20px] items-center justify-center px-1 text-[10px] font-semibold tabular-nums ${uiSurfaces.badgeError}`}>
            {badge}
          </span>
        )}
      </button>

      <BottomPopup label="购物车" isOpen={open} onClose={() => setOpen(false)}>
        <h2 className={`border-b px-4 pb-3 text-[length:var(--type-section-mobile)] font-medium tabular-nums ${uiSurfaces.border} ${uiSurfaces.titleText}`}>
          购物车 ({totalItems})
        </h2>

        <div className="max-h-60 overflow-y-auto">
          {items.length === 0 ? (
            <div className={`flex flex-col items-center gap-2 py-8 text-center text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              <span className={`${uiSurfaces.iconTile} h-10 w-10`} aria-hidden="true"><ShoppingCart size={18} /></span>
              购物车是空的
            </div>
          ) : (
            <div className="divide-y divide-[var(--surface-border)]">
              {items.map((item) => {
                if (item.isQuickOrder) {
                  const i = item;
                  return (
                    <div key={i.quickId} className="flex items-start gap-3 px-4 py-3">
                      <span className={`mt-0.5 min-h-0 px-1.5 py-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.badgeWarning}`}>急</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[length:var(--type-card-title-compact)] font-medium text-[var(--brand-color-text)]">{i.name}</p>
                        <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{i.brand} · {i.catalogNumber}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                          <span className="text-[length:var(--type-card-title-compact)] font-semibold text-[var(--brand-color-warning)]">待报价</span>
                          <div className="flex items-center gap-2">
                            <button type="button" aria-label="减少数量" onClick={() => updateQuantity(i.quickId, i.quantity - 1)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Minus size={14} /></button>
                            <span className="w-8 text-center tabular-nums text-[length:var(--type-card-meta)] font-semibold text-[var(--brand-color-text)]">{i.quantity}</span>
                            <button type="button" aria-label="增加数量" onClick={() => updateQuantity(i.quickId, i.quantity + 1)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Plus size={14} /></button>
                            <button type="button" aria-label="移除商品" onClick={() => removeItem(i.quickId)} className={`ml-2 ${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupDangerControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 hover:border-[var(--brand-color-error-border)] hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}><Trash2 size={16} /></button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                } else {
                  const i = item as { product: { id: string; name: string; brand: string; catalogNumber: string; displayPrice?: { salePrice: number; hasPrice: boolean } }; quantity: number };
                  // 方案③：展示价由服务端预计算（displayPrice），前端只渲染
                  const display = i.product.displayPrice ?? { salePrice: 0, hasPrice: false };
                  return (
                    <div key={i.product.id} className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[length:var(--type-card-title-compact)] font-medium text-[var(--brand-color-text)]">{i.product.name}</p>
                        <p className="mt-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{i.product.brand} · {i.product.catalogNumber}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                          <span className="text-[length:var(--type-card-title-compact)] font-semibold tabular-nums text-[var(--brand-color-text-interactive)]">
                            {display.hasPrice ? formatPrice(display.salePrice * i.quantity) : '待报价'}
                          </span>
                          <div className="flex items-center gap-2">
                            <button type="button" aria-label="减少数量" onClick={() => updateQuantity(i.product.id, i.quantity - 1)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Minus size={14} /></button>
                            <span className="w-8 text-center tabular-nums text-[length:var(--type-card-meta)] font-semibold text-[var(--brand-color-text)]">{i.quantity}</span>
                            <button type="button" aria-label="增加数量" onClick={() => updateQuantity(i.product.id, i.quantity + 1)} className={`${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 ${uiSurfaces.focusRing}`}><Plus size={14} /></button>
                            <button type="button" aria-label="移除商品" onClick={() => removeItem(i.product.id)} className={`ml-2 ${uiSurfaces.buttonGhost} ${uiSurfaces.mobilePopupDangerControl} h-11 w-11 min-h-[44px] min-w-[44px] p-0 hover:border-[var(--brand-color-error-border)] hover:bg-[var(--brand-color-error-bg)] ${uiSurfaces.focusRing}`}><Trash2 size={16} /></button>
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
              className={`${uiSurfaces.buttonPrimary} w-full text-center text-[length:var(--type-card-title-compact)]`}
            >
              查看购物车
            </Link>
          </div>
        )}
      </BottomPopup>
    </>
  );
}
