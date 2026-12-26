'use client';

import type { Product } from '@/types/Product';
import { uiSurfaces } from '@/lib/ui-surfaces';
import ProductListRow from '@/components/ProductListRow';

type ProductListDensity = 'default' | 'promotion';

type ProductListGroupProps = {
  title: string;
  eyebrow?: string;
  products: Product[];
  activeApplication?: string | readonly string[];
  imageSubcategoryOverride?: string;
  density?: ProductListDensity;
  showHeader?: boolean;
  onAddToCart: (product: Product) => void;
  onRemoveFromCart: (productId: string) => void;
  isInCart: (productId: string) => boolean;
  showFulfillment?: boolean;
  promotionAction?: { href: string; label: string };
};

export default function ProductListGroup({
  title,
  eyebrow,
  products,
  activeApplication,
  density = 'default',
  showHeader = true,
  onAddToCart,
  onRemoveFromCart,
  isInCart,
  showFulfillment = false,
  promotionAction,
}: ProductListGroupProps) {
  if (products.length === 0) return null;

  const compactPromotionList = density === 'promotion';

  return (
    <section className={`overflow-hidden rounded-brand-lg ${compactPromotionList ? `border ${uiSurfaces.border} ${uiSurfaces.bgContainer}` : uiSurfaces.panelStrong}`}>
      {showHeader ? (
        <header className={`flex flex-wrap items-baseline justify-between gap-2 border-b ${uiSurfaces.border} bg-[var(--brand-color-bg-subtle)] ${compactPromotionList ? 'px-4 py-2.5 sm:px-5' : 'px-5 py-3 sm:px-6'}`}>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {eyebrow ? (
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                {eyebrow}
              </span>
            ) : null}
            <h3 className={`text-[length:var(--type-card-title)] font-medium tracking-tight ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}>
              {title}
            </h3>
          </div>
        </header>
      ) : null}

      <div className={`divide-y divide-[var(--surface-border)] ${compactPromotionList ? 'promotion-sku-list' : ''}`}>
        {products.map((product) => (
          <ProductListRow
            key={product.id}
            product={product}
            activeApplication={activeApplication}
            density={compactPromotionList ? 'promotion' : 'default'}
            showFulfillment={showFulfillment}
            onAddToCart={onAddToCart}
            onRemoveFromCart={onRemoveFromCart}
            isInCart={isInCart}
            promotionAction={promotionAction}
          />
        ))}
      </div>
    </section>
  );
}
