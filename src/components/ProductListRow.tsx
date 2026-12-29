'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Check, MessageCircle, Package } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { Product, ProductVariant } from '@/types/Product';
import { useCart } from '@/context/CartContext';
import { StatusDot } from '@/components/ui';
import ProductImage from '@/components/ProductImage';
import { formatApplicationImageBadgeLabel, selectCatalogDetailApplication } from '@/lib/product-application-images';
import { getProductImageAlt } from '@/lib/productImage';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { cardFulfillment, variantFulfillment } from '@/lib/product-fulfillment';
import VariantSelectModal from '@/components/VariantSelectModal';
import { sortProductVariants } from '@/lib/product-variants';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { HAZARDOUS_UNORDERABLE_MESSAGE, openSupportConsultation } from '@/lib/open-support-chat';

type ProductListRowProps = {
  product: Product;
  activeApplication?: string | readonly string[];
  density?: 'default' | 'promotion';
  onAddToCart: (product: Product) => void;
  onRemoveFromCart: (productId: string) => void;
  isInCart: (productId: string) => boolean;
  showFulfillment?: boolean;
  promotionAction?: { href: string; label: string };
};

function formatPrice(price: number) {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);
}

function toCartProduct(product: Product, variant: ProductVariant): Product {
  return {
    ...product,
    ...variantFulfillment(product, variant),
    variantId: variant.id,
    catalogNumber: variant.catalogNumber,
    price: variant.price,
    spec: variant.spec,
    displayPrice: variant.displayPrice,
  };
}

export default function ProductListRow({
  product,
  activeApplication,
  density = 'default',
  onAddToCart,
  onRemoveFromCart,
  isInCart,
  showFulfillment = false,
  promotionAction,
}: ProductListRowProps) {
  const router = useRouter();
  const { addQuickOrderItem } = useCart();
  const variants = product.variants ?? [];
  const hasMultipleVariants = variants.length > 1;
  const singleVariant = variants.length === 1 ? variants[0] : null;
  const sortedVariants = sortProductVariants(variants, product.brand);
  const [showVariantModal, setShowVariantModal] = useState(false);

  const displayCatalog = singleVariant?.catalogNumber ?? product.catalogNumber;
  const detailApplication = selectCatalogDetailApplication(activeApplication, product.displayImageApplication);
  const imageApplication = detailApplication && product.displayImageApplication?.trim();
  const showThumbnail = Boolean(detailApplication || product.displayImageUrl || product.imageUrl);
  const detailHref = `/products/${encodeURIComponent(displayCatalog)}?brand=${encodeURIComponent(product.brand)}`
    + (detailApplication ? `&app=${encodeURIComponent(detailApplication)}` : '');
  const displaySpec = singleVariant?.spec ?? (hasMultipleVariants ? undefined : product.spec);
  const priceDisplay = product.displayPrice;
  const effectivePrice = priceDisplay?.salePrice ?? 0;
  const listPrice = priceDisplay?.strikethroughPrice;
  const hasPrice = Boolean(priceDisplay?.hasPrice);
  const inCart = isInCart(product.id);
  const fulfillment = cardFulfillment(product);
  const soldOut = hasMultipleVariants
    ? variants.every(v => (v.inStock ?? product.inStock) === false)
    : fulfillment.tone === 'error';

  const handleQuoteRequest = (variant?: ProductVariant) => {
    const chosen = variant ?? singleVariant;
    addQuickOrderItem({
      name: product.name,
      brand: product.brand,
      catalogNumber: chosen?.catalogNumber ?? displayCatalog,
      quantity: 1,
      unit: chosen?.spec || product.spec || displaySpec || '件',
    });
    router.push('/inquiry');
  };

  const handleCart = () => {
    if (product.hazardous) {
      openSupportConsultation(() => router.push('/support'));
      return;
    }
    if (inCart) {
      onRemoveFromCart(product.id);
      return;
    }
    if (hasMultipleVariants) {
      setShowVariantModal(true);
      return;
    }
    if (!hasPrice) {
      handleQuoteRequest();
      return;
    }
    if (singleVariant) {
      onAddToCart(toCartProduct(product, singleVariant));
      return;
    }
    onAddToCart(product);
  };

  const showDiscount = !hasMultipleVariants && Boolean(listPrice && listPrice > effectivePrice);
  const discountPct = showDiscount ? Math.round((1 - effectivePrice / listPrice!) * 100) : 0;
  const isPromotionDensity = density === 'promotion';
  const appTags = (product.applications ?? []).filter(Boolean).slice(0, 3);
  const reactivitySummary = product.speciesReactivity?.trim()
    || (product.reactivity?.filter(Boolean).slice(0, 3).join(' / ') ?? '');

  return (
    <article className={`group relative transition-colors hover:bg-[var(--surface-hover)] ${isPromotionDensity ? 'promotion-sku-row' : 'px-5 py-4 sm:px-6 sm:py-4'}`}>
      <div className="absolute left-0 top-1/2 h-8 w-0.5 -translate-y-1/2 rounded-[var(--brand-border-radius-pill)] bg-[var(--brand-color-primary)] opacity-0 transition-opacity group-hover:opacity-100" />

      <div className={`flex flex-col ${isPromotionDensity ? 'gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_8rem_7.75rem] lg:items-center lg:gap-4' : 'gap-4 sm:flex-row sm:items-center sm:justify-between'}`}>
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {showThumbnail ? (
            <div className={`relative flex aspect-[4/3] w-20 shrink-0 items-center justify-center overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] sm:w-24 ${uiSurfaces.bgContainer}`}>
              <ProductImage
                product={product}
                alt={getProductImageAlt(product)}
                sizes="(min-width: 640px) 96px, 80px"
                className="object-contain"
                displayImageOverlay={imageApplication ? (
                  <span className="absolute inset-x-1 bottom-1 truncate rounded-[var(--brand-border-radius-pill)] bg-[var(--surface-media-scrim)] px-1 py-0.5 text-center text-[length:var(--type-card-meta)] tabular-nums text-[var(--text-on-media)]" title={imageApplication}>
                    {formatApplicationImageBadgeLabel(imageApplication)}
                  </span>
                ) : null}
                fallback={<Package className={`size-5 ${uiSurfaces.textSecondary}`} aria-hidden />}
              />
            </div>
          ) : null}
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <Link
              href={detailHref}
              className={`flex min-h-[var(--brand-control-height)] items-center text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] transition-colors group-hover:text-[var(--brand-color-text-interactive-hover)] lg:min-h-0 ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
            >
              {product.name}
            </Link>

            <div className={`flex flex-wrap items-center ${isPromotionDensity ? 'mt-1 gap-x-2 gap-y-1' : 'mt-1.5 gap-x-2 gap-y-1'}`}>
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                {product.brand}
              </span>
              <span aria-hidden="true" className="text-[var(--brand-color-text-quaternary)]">·</span>
              <span className={`${uiSurfaces.badge} min-h-0 min-w-0 px-2 py-0.5 font-mono text-[length:var(--type-card-meta)] tabular-nums tracking-wide ${uiSurfaces.textInteractive}`}>
                {displayCatalog}
              </span>
              {displaySpec ? <span className={`text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>{displaySpec}</span> : null}
              {hasMultipleVariants ? <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>多规格</span> : null}
              {showDiscount ? <span className={`${uiSurfaces.badgeSuccess} min-h-0 px-2 py-0.5 text-[length:var(--type-card-meta)] font-medium tabular-nums tracking-wide`}>省 {discountPct}%</span> : null}
              <PriceTraceCode itemKey={`row:${displayCatalog || product.id}`} />
            </div>
            {!isPromotionDensity && (appTags.length > 0 || reactivitySummary) ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {appTags.map((app) => (
                  <span
                    key={app}
                    className="inline-flex items-center rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--brand-color-text-secondary)]"
                  >
                    {app}
                  </span>
                ))}
                {reactivitySummary ? (
                  <span className="inline-flex max-w-full truncate items-center rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--brand-color-text-secondary)]">
                    {reactivitySummary}
                  </span>
                ) : null}
              </div>
            ) : null}
            {product.hazardous ? (
              <p className="mt-1 flex items-center gap-1 text-[length:var(--type-card-meta)] text-[var(--brand-color-error-text)] dark:text-red-200">
                <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
                {HAZARDOUS_UNORDERABLE_MESSAGE}
              </p>
            ) : null}
            {showFulfillment ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[length:var(--type-card-meta)]" aria-label={[fulfillment.label, fulfillment.detail].filter(Boolean).join('，')}>
                <StatusDot label={fulfillment.label} tone={fulfillment.tone} />
                {fulfillment.detail ? <span className={uiSurfaces.textSecondary}>· {fulfillment.detail}</span> : null}
              </p>
            ) : null}
          </div>
        </div>

        <div className={`${isPromotionDensity ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:contents' : 'flex items-center justify-between gap-5 sm:justify-end sm:gap-6'}`}>
          <div className={`relative isolate overflow-hidden rounded px-1.5 py-0.5 ${isPromotionDensity ? 'text-left lg:text-right' : 'text-left sm:text-right'}`}>
            <PriceTraceSurface itemKey={`row:${displayCatalog || product.id}`} />
            <div className="relative z-10">
              {product.hazardous ? (
                <p className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-error-text)] dark:text-red-200">无法订购</p>
              ) : !hasPrice ? (
                <p className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.textSecondary}`}>询价</p>
              ) : (
                <>
                  {promotionAction ? <p className={`mb-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>原价参考</p> : null}
                  <p className={`text-[length:var(--type-card-title)] font-medium tabular-nums tracking-tight ${uiSurfaces.textInteractive}`}>
                    {formatPrice(effectivePrice)}
                    {hasMultipleVariants ? <span className={`ml-1 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>起</span> : null}
                  </p>
                  {showDiscount ? <p className={`mt-0.5 text-[length:var(--type-card-meta)] tabular-nums line-through ${uiSurfaces.textSecondary}`}>{formatPrice(listPrice!)}</p> : null}
                </>
              )}
            </div>
          </div>

          {product.hazardous ? (
            <button
              type="button"
              onClick={() => openSupportConsultation(() => router.push('/support'))}
              className={`min-h-[44px] shrink-0 text-[length:var(--type-card-button)] ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
              aria-label={HAZARDOUS_UNORDERABLE_MESSAGE}
              title={HAZARDOUS_UNORDERABLE_MESSAGE}
            >
              <MessageCircle aria-hidden="true" size={14} />联系客服
            </button>
          ) : promotionAction ? (
            <Link
              href={promotionAction.href}
              className={`min-h-[44px] shrink-0 text-[length:var(--type-card-button)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
              aria-label={promotionAction.label}
            >
              {promotionAction.label}<ArrowRight size={14} className="opacity-70" />
            </Link>
          ) : <button
            type="button"
            onClick={handleCart}
            disabled={hasPrice && !inCart && soldOut}
            className={`min-h-[44px] shrink-0 text-[length:var(--type-card-button)] ${inCart ? uiSurfaces.buttonSecondary : `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}`}
          >
            {inCart ? <><Check size={14} strokeWidth={2.5} />已加入</> : <>{hasPrice ? '订购' : '询价'}<ArrowRight size={14} className="opacity-70" /></>}
          </button>}
        </div>
      </div>

      {showVariantModal ? (
        <VariantSelectModal
          product={product}
          variants={sortedVariants}
          mode={hasPrice ? 'cart' : 'quote'}
          onClose={() => setShowVariantModal(false)}
          onConfirm={(variant) => {
            setShowVariantModal(false);
            if (!hasPrice) {
              handleQuoteRequest(variant);
              return;
            }
            onAddToCart(toCartProduct(product, variant));
          }}
        />
      ) : null}
    </article>
  );
}
