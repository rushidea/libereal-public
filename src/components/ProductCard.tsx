'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Package, ShoppingCart, Check, Info, GitCompare, Heart, AlertTriangle, Flame, MessageCircle } from 'lucide-react';
import { Product, ProductVariant } from '@/types/Product';
import { useCompare } from '@/context/CompareContext';
import { useWishlist } from '@/context/WishlistContext';
import { useCart } from '@/context/CartContext';
import { useOptionalToast } from '@/context/ToastContext';
import { StatusDot, TagOverflow } from '@/components/ui';
import { useRouter } from 'next/navigation';
import ProductImage from '@/components/ProductImage';
import { formatApplicationImageBadgeLabel, selectCatalogDetailApplication } from '@/lib/product-application-images';
import {
  getCategoryGradient,
  getDisplayBrand,
  getProductImageAlt,
} from '@/lib/productImage';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { cardFulfillment, variantFulfillment } from '@/lib/product-fulfillment';
import VariantSelectModal from '@/components/VariantSelectModal';
import { sortProductVariants } from '@/lib/product-variants';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { HAZARDOUS_UNORDERABLE_MESSAGE, openSupportConsultation } from '@/lib/open-support-chat';

interface ProductCardProps {
  product: Product;
  activeApplication?: string | readonly string[];
  imageSubcategoryOverride?: string;
  onAddToCart: (product: Product) => void;
  onRemoveFromCart: (productId: string) => void;
  isInCart: boolean;
  showFulfillment?: boolean;
  promotionAction?: { href: string; label: string };
}

const imageBadgeClass = 'absolute bottom-2 z-10 truncate rounded-[var(--brand-border-radius-pill)] bg-[var(--surface-media-scrim)] px-2 py-0.5 text-[length:var(--type-card-meta)] font-medium tabular-nums text-[var(--text-on-media)]';

function toCartProduct(product: Product, variant: ProductVariant): Product {
  return {
    ...product,
    ...variantFulfillment(product, variant),
    variantId: variant.id,
    catalogNumber: variant.catalogNumber,
    price: variant.price,
    spec: variant.spec,
    // 购物车展示价必须跟随所选规格，不能继续沿用商品主记录的最低规格价格。
    displayPrice: variant.displayPrice,
  };
}

export default function ProductCard({
  product,
  activeApplication,
  imageSubcategoryOverride,
  onAddToCart,
  onRemoveFromCart,
  isInCart,
  showFulfillment = false,
  promotionAction,
}: ProductCardProps) {
  const { addToCompare, isInCompare } = useCompare();
  const { isInWishlist, toggleWishlist, addToWishlist } = useWishlist();
  const { addQuickOrderItem, promotionViewerKey, promotionIdentityReady, promotionIdentityError } = useCart();
  const toast = useOptionalToast();
  const router = useRouter();
  const inCompare = isInCompare(product.id);
  const inWishlist = isInWishlist(product.id);
  const latestWishlist = useRef({ isInWishlist, addToWishlist });
  const undoRemoval = useRef<{ id: string; removedFromView: boolean } | null>(null);

  useLayoutEffect(() => {
    return () => { undoRemoval.current = null; };
  }, [product.id, promotionViewerKey, promotionIdentityReady, promotionIdentityError]);

  useLayoutEffect(() => {
    latestWishlist.current = { isInWishlist, addToWishlist };
    const entry = undoRemoval.current;
    if (!entry) return;
    if (!isInWishlist(entry.id)) entry.removedFromView = true;
    else if (entry.removedFromView) undoRemoval.current = null;
  }, [isInWishlist, addToWishlist, inWishlist]);

  const variants = product.variants ?? [];
  const hasMultipleVariants = variants.length > 1;
  const singleVariant = variants.length === 1 ? variants[0] : null;
  const sortedVariants = sortProductVariants(variants, product.brand);
  const [showVariantModal, setShowVariantModal] = useState(false);
  const [variantModalMode, setVariantModalMode] = useState<'cart' | 'quote'>('cart');

  // 方案③：展示价由服务端预计算（displayPrice），前端只渲染、不计算
  const priceDisplay = product.displayPrice;
  const displayPrice = priceDisplay?.salePrice ?? 0;
  const hasDisplayPrice = Boolean(priceDisplay?.hasPrice);
  const displayCatalogNumber = singleVariant?.catalogNumber ?? product.catalogNumber;
  const displaySpec = singleVariant?.spec ?? (hasMultipleVariants ? undefined : product.spec);
  const displayOriginalPrice = priceDisplay?.strikethroughPrice;
  const fulfillment = cardFulfillment(product);
  const soldOut = hasMultipleVariants
    ? variants.every(v => (v.inStock ?? product.inStock) === false)
    : fulfillment.tone === 'error';

  const needsQuote = !hasDisplayPrice && !product.hazardous;
  const inQuickOrder = needsQuote && isInCart;

  const handleQuoteRequest = (variant?: ProductVariant) => {
    const chosen = variant ?? singleVariant;
    addQuickOrderItem({
      name: product.name,
      brand: product.brand,
      catalogNumber: chosen?.catalogNumber ?? displayCatalogNumber,
      quantity: 1,
      unit: chosen?.spec || product.spec || displaySpec || '件',
    });
    router.push('/inquiry');
  };

  const handleAddToCart = (variant?: ProductVariant) => {
    if (variant) {
      onAddToCart(toCartProduct(product, variant));
      return;
    }
    if (singleVariant) {
      onAddToCart(toCartProduct(product, singleVariant));
      return;
    }
    onAddToCart(product);
  };

  const openVariantModal = (mode: 'cart' | 'quote') => {
    setVariantModalMode(mode);
    setShowVariantModal(true);
  };

  const handleRemoveFromCart = () => {
    onRemoveFromCart(product.id);
  };

  const imageProduct = imageSubcategoryOverride
    ? { ...product, subcategory: imageSubcategoryOverride }
    : product;
  const imageAlt = getProductImageAlt(imageProduct);
  const categoryGradient = getCategoryGradient(product.category);
  const displayBrand = getDisplayBrand(product);
  const detailApplication = selectCatalogDetailApplication(activeApplication, product.displayImageApplication);
  const imageApplication = detailApplication && product.displayImageApplication?.trim();
  const detailHref = `/products/${encodeURIComponent(product.catalogNumber)}?brand=${encodeURIComponent(product.brand)}`
    + (detailApplication ? `&app=${encodeURIComponent(detailApplication)}` : '');
  const specificationTags = [product.target && `靶点 ${product.target}`, product.host && `宿主 ${product.host}`]
    .filter((tag): tag is string => Boolean(tag));

  return (
    <div data-light-tier="card" className={`group relative flex h-full flex-col overflow-hidden rounded-[var(--brand-border-radius)] motion-safe:transition-colors motion-safe:duration-200 hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.panel} ${uiSurfaces.lightCard}`}>
      <Link
        href={detailHref}
        className="relative block aspect-[4/3] overflow-hidden bg-[var(--surface-muted)]"
      >
        <ProductImage
          product={imageProduct}
          alt={imageAlt}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
          className={`object-cover object-center ${uiSurfaces.lightMedia} motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.015]`}
          displayImageOverlay={imageApplication ? (
            <span className={`${imageBadgeClass} right-2 max-w-[52%]`} title={imageApplication}>
              {formatApplicationImageBadgeLabel(imageApplication)}
            </span>
          ) : null}
          fallback={
            <div className="absolute inset-0 flex items-center justify-center">
              <Package className="h-10 w-10 text-white/40" />
            </div>
          }
        />

        {product.hazardous ? (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1 rounded-[var(--brand-border-radius-pill)] bg-red-600/92 px-2 py-0.5 text-[length:var(--type-card-meta)] font-medium text-white">
            <AlertTriangle className="h-3 w-3" />
            <span>不可订购</span>
          </div>
        ) : priceDisplay?.isPromo ? (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1 rounded-[var(--brand-border-radius-pill)] bg-amber-800 px-2 py-0.5 text-[length:var(--type-card-meta)] font-medium text-white">
            <Flame className="h-3 w-3" />
            <span>促销</span>
          </div>
        ) : null}

        {displayBrand && (
          <span className={`${imageBadgeClass} left-2 ${imageApplication ? 'max-w-[calc(48%-1.5rem)]' : 'max-w-[calc(100%-1rem)]'}`}>
            {displayBrand}
          </span>
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col px-2 pb-3.5 pt-3 sm:px-2.5">
        <Link
          href={detailHref}
          className={`flex min-h-[var(--brand-control-height)] items-center text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] transition-colors lg:min-h-0 ${uiSurfaces.textInteractiveHover} ${uiSurfaces.titleText}`}
        >
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{product.name}</span>
        </Link>

        <p className={`mt-1 font-mono text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
          {displayCatalogNumber}
          <PriceTraceCode itemKey={`card:${displayCatalogNumber || product.id}`} separator=" ·" />
        </p>
        {displaySpec ? (
          <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>{displaySpec}</p>
        ) : hasMultipleVariants ? (
          <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>多规格可选</p>
        ) : null}

        {showFulfillment ? (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[length:var(--type-card-meta)]" aria-label={[fulfillment.label, fulfillment.detail].filter(Boolean).join('，')}>
            <StatusDot label={fulfillment.label} tone={fulfillment.tone} />
            {fulfillment.detail ? <span className={uiSurfaces.textSecondary}>· {fulfillment.detail}</span> : null}
          </p>
        ) : null}

        {(product.target || product.host) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            <TagOverflow tags={specificationTags} />
          </div>
        )}

          <div className="mt-auto pt-3">
            <div className="relative isolate -mx-1 -my-0.5 mb-2.5 overflow-hidden rounded px-1 py-0.5">
              <PriceTraceSurface itemKey={`card:${displayCatalogNumber || product.id}`} />
              <div className="relative z-10 flex items-baseline gap-1.5">
                {promotionAction ? <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>原价</span> : null}
                {product.hazardous ? (
                  <span className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-error-text)] dark:text-red-200">无法订购</span>
                ) : !hasDisplayPrice ? (
                  <span className="text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text-secondary)]">待报价</span>
              ) : hasMultipleVariants ? (
                <>
                  <span className={`text-[length:var(--type-card-title)] font-medium tabular-nums ${priceDisplay?.showGuestDiscount || priceDisplay?.isPromo ? uiSurfaces.textInteractive : uiSurfaces.titleText}`}>
                    ¥{displayPrice.toLocaleString()}
                  </span>
                  <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>起</span>
                </>
              ) : (
                <>
                  <span className={`text-[length:var(--type-card-title)] font-medium tabular-nums ${priceDisplay?.showGuestDiscount || priceDisplay?.isPromo ? uiSurfaces.textInteractive : uiSurfaces.titleText}`}>
                    ¥{displayPrice.toLocaleString()}
                  </span>
                  {displayOriginalPrice && displayOriginalPrice > displayPrice ? (
                    <span className={`text-[length:var(--type-card-meta)] tabular-nums line-through ${uiSurfaces.textSecondary}`}>
                      ¥{displayOriginalPrice.toLocaleString()}
                    </span>
                  ) : null}
                </>
              )}
              </div>
            </div>

          <div className="flex flex-nowrap items-center gap-1.5">
            {promotionAction ? (
              <Link
                href={promotionAction.href}
                className={`flex h-[44px] min-w-0 flex-1 items-center justify-center !gap-1 !rounded-[var(--brand-border-radius-pill)] !min-h-0 !px-2 !text-[length:var(--type-card-button)] font-medium sm:h-[36px] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                aria-label={promotionAction.label}
                title={promotionAction.label}
              >
                <span className="min-w-0 truncate whitespace-nowrap">{promotionAction.label}</span>
                <ShoppingCart aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              </Link>
            ) : <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (inCompare) {
                  router.push('/compare');
                } else {
                  addToCompare(product);
                }
              }}
              className={`flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border transition-colors sm:h-[36px] sm:w-[36px] ${uiSurfaces.focusRing} ${
                inCompare
                  ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-primary)]'
                  : 'border-[var(--brand-color-border)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-primary-hover)]'
              }`}
              aria-label={inCompare ? '已在对比中，点击查看' : '加入对比'}
              title={inCompare ? '已在对比中' : '加入对比'}
            >
              <GitCompare aria-hidden="true" className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="sr-only">对比</span>
            </button>}

            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const removal = toggleWishlist(product);
                if (!inWishlist || !toast || !promotionIdentityReady || promotionIdentityError) return;

                const entry = { id: product.id, removedFromView: false };
                undoRemoval.current = entry;
                toast.showUndo({
                  message: '已从心愿单移除',
                  durationMs: 5000,
                  onUndo: async () => {
                    await removal;
                    if (undoRemoval.current !== entry || latestWishlist.current.isInWishlist(entry.id)) return;
                    undoRemoval.current = null;
                    await latestWishlist.current.addToWishlist(product);
                  },
                });
              }}
              className={`flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border transition-colors sm:h-[36px] sm:w-[36px] ${uiSurfaces.focusRing} ${
                inWishlist
                  ? 'border-pink-300 bg-pink-50 text-pink-700 dark:border-pink-200 dark:bg-pink-50/80 dark:text-pink-700'
                  : 'border-[var(--brand-color-border)] text-[var(--brand-color-text-secondary)] hover:border-pink-300 hover:text-pink-500 dark:hover:border-pink-200 dark:hover:text-pink-300'
              }`}
              aria-label={inWishlist ? '移除心愿单' : '加入心愿单'}
              title={inWishlist ? '移除心愿单' : '加入心愿单'}
            >
              <Heart aria-hidden="true" className={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${inWishlist ? 'fill-current' : ''}`} />
              <span className="sr-only">收藏</span>
            </button>

            {product.hazardous ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openSupportConsultation(() => router.push('/support'));
                }}
                className={`flex h-[44px] min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[var(--brand-border-radius-pill)] bg-[var(--brand-color-primary)] px-2 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-hover)] sm:h-[36px] ${uiSurfaces.focusRing}`}
                aria-label={HAZARDOUS_UNORDERABLE_MESSAGE}
                title={HAZARDOUS_UNORDERABLE_MESSAGE}
              >
                <MessageCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>联系客服</span>
              </button>
            ) : (
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (needsQuote) {
                  if (inQuickOrder) {
                    router.push('/inquiry');
                    return;
                  }
                  if (hasMultipleVariants) {
                    openVariantModal('quote');
                    return;
                  }
                  handleQuoteRequest();
                  return;
                }
                if (isInCart) {
                  handleRemoveFromCart();
                  return;
                }
                if (hasMultipleVariants) {
                  openVariantModal('cart');
                  return;
                }
                handleAddToCart();
              }}
              disabled={!needsQuote && !isInCart && soldOut}
              className={`flex h-[44px] min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-[var(--brand-border-radius-pill)] px-2 text-[length:var(--type-card-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:h-[36px] ${promotionAction ? 'shrink-0' : 'flex-1'} ${uiSurfaces.focusRing} ${
                isInCart || inQuickOrder
                  ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] hover:bg-[var(--brand-color-primary-active)]'
                : needsQuote
                    ? 'bg-amber-800 text-white hover:bg-amber-900'
                    : !soldOut
                      ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] hover:bg-[var(--brand-color-primary-active)]'
                      : 'cursor-not-allowed bg-[var(--brand-color-bg-disabled)] text-[var(--brand-color-text-placeholder)]'
              }`}
              aria-label={isInCart ? '已加入购物车' : needsQuote ? '加入询价清单' : '加入购物车'}
              title={isInCart ? '已加入购物车' : needsQuote ? '加入询价清单' : '加入购物车'}
            >
              {needsQuote ? (
                <span className="px-1">询价</span>
              ) : isInCart ? (
                <><Check className="h-3.5 w-3.5" /><span>已加入</span></>
              ) : (
                <><ShoppingCart className="h-3.5 w-3.5" /><span>加入购物车</span></>
              )}
            </button>
            )}
          </div>

          {product.hazardous && (
            <p className="mt-1.5 flex items-center gap-1 text-[length:var(--type-card-meta)] text-[var(--brand-color-error-text)] dark:text-red-200">
              <Info className="h-3 w-3 flex-shrink-0" />
              {HAZARDOUS_UNORDERABLE_MESSAGE}
            </p>
          )}
        </div>
      </div>

      {showVariantModal ? (
        <VariantSelectModal
          product={product}
          variants={sortedVariants}
          mode={variantModalMode}
          onClose={() => setShowVariantModal(false)}
          onConfirm={(variant) => {
            setShowVariantModal(false);
            if (variantModalMode === 'quote') {
              handleQuoteRequest(variant);
            } else {
              handleAddToCart(variant);
            }
          }}
        />
      ) : null}
    </div>
  );
}
