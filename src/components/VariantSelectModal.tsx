'use client';

import { useEffect, useId, useState } from 'react';
import { Check, ShoppingCart, X } from 'lucide-react';
import type { Product, ProductVariant } from '@/types/Product';
import { Modal } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { sortProductVariants } from '@/lib/product-variants';

type VariantSelectModalProps = {
  product: Product;
  variants: ProductVariant[];
  mode?: 'cart' | 'quote';
  onConfirm: (variant: ProductVariant) => void;
  onClose: () => void;
};

function formatPrice(price: number) {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);
}

function variantKey(variant: ProductVariant) {
  return variant.id || `${variant.catalogNumber}:${variant.spec}`;
}

export default function VariantSelectModal({
  product,
  variants,
  mode = 'cart',
  onConfirm,
  onClose,
}: VariantSelectModalProps) {
  const variantGroup = useId();
  const sorted = sortProductVariants(variants, product.brand);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = sorted.find((variant) => variantKey(variant) === selectedKey) ?? null;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const confirmLabel = mode === 'quote' ? '加入询价清单' : '加入购物车';

  return (
    <Modal
      open
      onClose={onClose}
      ariaLabel={product.name}
      className="flex !max-h-[min(85dvh,576px)] !max-w-md flex-col self-end !p-0 sm:self-center"
    >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--brand-color-border)] px-5 py-4">
          <div className="min-w-0">
            <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.mutedText}`}>请选择规格</p>
            <h2 className={`mt-1 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] ${uiSurfaces.titleText}`}>
              {product.name}
            </h2>
            <p className={`mt-1 font-mono text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>{product.brand}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-modal-initial-focus
            className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center ${uiSurfaces.mobilePopupControl} ${uiSurfaces.focusRing}`}
            aria-label="关闭对话框"
          >
            <X size={18} />
          </button>
        </div>

        <fieldset className="min-h-0 min-w-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-5 py-4">
          <legend className="sr-only">规格</legend>
          {sorted.map((variant) => {
            const key = variantKey(variant);
            const active = selectedKey === key;
            const title = variant.spec?.trim() || '标准规格';
            // 方案③：变体价由服务端按用户态下发；非正式会员的变体无 price/displayPrice → 显示"登录查看"
            const display = variant.displayPrice;
            const priceHidden = display === undefined && variant.price === undefined;
            const outOfStock = mode === 'cart' && (variant.inStock ?? product.inStock) === false;
            return (
              <label
                key={key}
                data-selected={active}
                aria-disabled={outOfStock || undefined}
                className={`dv-selection-card relative isolate flex min-h-[44px] w-full items-center justify-between gap-3 overflow-hidden px-4 py-3 text-left focus-within:ring-2 focus-within:ring-[var(--brand-color-focus-ring-readable)] ${
                  outOfStock ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                }`}
              >
                <PriceTraceSurface itemKey={`modal:${variant.catalogNumber || key}`} />
                <input
                  type="radio"
                  name={variantGroup}
                  value={key}
                  checked={active}
                  disabled={outOfStock}
                  onChange={() => {
                    if (!outOfStock) setSelectedKey(key);
                  }}
                  className="sr-only"
                />
                <span className="relative z-10 min-w-0">
                  <span className={`block break-words text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText}`}>{title}</span>
                  <span className={`mt-0.5 ${uiSurfaces.inlineCode} text-[length:var(--type-meta)]`}>
                    {variant.catalogNumber}
                    {(variant.inStock ?? product.inStock) === false ? ' · 暂时缺货' : ''}
                    <PriceTraceCode itemKey={`modal:${variant.catalogNumber || key}`} separator=" · " />
                  </span>
                </span>
                <span className="relative z-10 flex shrink-0 items-center gap-2">
                  <span className={`text-right text-[length:var(--type-card-body)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                    {priceHidden ? (
                      <span className="block text-[length:var(--type-meta)] font-normal">登录查看</span>
                    ) : display?.hasPrice ? (
                      <>
                        <span className="block">{formatPrice(display.salePrice)}</span>
                        {display.strikethroughPrice ? (
                          <span className={`block text-[length:var(--type-meta)] font-normal line-through ${uiSurfaces.textSecondary}`}>
                            {formatPrice(display.strikethroughPrice)}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      '询价'
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                      active ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 text-transparent'
                    }`}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <div className="flex shrink-0 gap-2 border-t border-[var(--brand-color-border)] px-5 py-4">
          <button type="button" onClick={onClose} className={`min-h-[44px] flex-1 text-[length:var(--type-button)] ${uiSurfaces.ghostPill} ${uiSurfaces.focusRing}`}>
            取消
          </button>
          <button
            type="button"
            disabled={!selected}
            onClick={() => {
              if (!selected) return;
              onConfirm(selected);
            }}
            className={`flex flex-[1.4] items-center justify-center gap-1.5 min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing} disabled:cursor-not-allowed disabled:opacity-45`}
          >
            <ShoppingCart size={16} />
            {confirmLabel}
          </button>
        </div>
    </Modal>
  );
}
