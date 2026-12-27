'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Package, RefreshCw, ShoppingCart, Tag } from 'lucide-react';
import VariantSelectModal from '@/components/VariantSelectModal';
import { useSceneMerchandising } from '@/components/scenes/SceneMerchandisingProvider';
import { useCart } from '@/context/CartContext';
import { useToast } from '@/context/ToastContext';
import type { SceneCampaignBanner } from '@/data/scene-campaign-banners';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getProductDetailHref } from '@/lib/product-href';
import type { Product, ProductVariant } from '@/types/Product';

type SceneCoreMerchandisingProps = {
  sceneSlug: string;
  sceneTitle: string;
  campaignBanner: SceneCampaignBanner | null;
};

const MAX_DISPLAY_PRODUCTS = 6;
const SKELETON_CARD_COUNT = 3;

function formatPrice(price: number): string {
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'CNY',
    maximumFractionDigits: price % 1 === 0 ? 0 : 2,
  }).format(price);
}

function isInquiryProduct(product: Product): boolean {
  if (product.pricingMode === 'inquiry') return true;
  if (product.displayPrice?.hasPrice) return false;
  if (typeof product.price === 'number' && product.price > 0) return false;
  return true;
}

function getStockBrief(product: Product): string {
  const spec = product.spec?.trim();
  if (spec) return spec;
  if (product.inStock) return '现货可发';
  if (product.leadTime?.trim()) return `货期 ${product.leadTime.trim()}`;
  return isInquiryProduct(product) ? '询价确认货期' : '常备试剂耗材';
}

function ProductPackshot({ imageUrl, name }: { imageUrl?: string; name: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl && failedUrl !== imageUrl);

  return (
    <div
      className={`flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-brand border border-[var(--surface-border)] p-2 ${
        showImage ? 'bg-white' : 'bg-[var(--surface-muted)]'
      }`}
    >
      {showImage ? (
        /* eslint-disable-next-line @next/next/no-img-element -- DB/CDN product URLs may come from unconfigured supplier hosts */
        <img
          src={imageUrl}
          alt={name}
          loading="lazy"
          onError={() => setFailedUrl(imageUrl ?? null)}
          className="h-full w-full object-contain"
        />
      ) : (
        <Package
          className={`h-7 w-7 ${uiSurfaces.textSecondary}`}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

function ProductSkeletonCard() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)]"
    >
      <div className="grid flex-1 grid-cols-2 gap-3 p-3.5">
        <div className="flex flex-col justify-between gap-2">
          <div className={`h-3 w-20 rounded-brand-sm ${uiSurfaces.skeleton}`} />
          <div className="space-y-1.5">
            <div className={`h-3.5 w-full rounded-brand-sm ${uiSurfaces.skeleton}`} />
            <div className={`h-3.5 w-3/4 rounded-brand-sm ${uiSurfaces.skeleton}`} />
          </div>
          <div className={`h-3 w-16 rounded-brand-sm ${uiSurfaces.skeleton}`} />
        </div>
        <div className={`aspect-[4/3] w-full rounded-brand ${uiSurfaces.skeleton}`} />
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-[var(--surface-border)] px-3.5 py-2.5">
        <div className={`h-4 w-16 rounded-brand-sm ${uiSurfaces.skeleton}`} />
        <div className={`h-9 w-24 rounded-brand ${uiSurfaces.skeleton}`} />
      </div>
    </div>
  );
}

function ProductPriceBlock({ product }: { product: Product }) {
  const display = product.displayPrice;

  if (display?.hasPrice) {
    return (
      <div className="min-w-0 leading-tight">
        <span
          className={`block truncate text-[length:var(--type-card-body)] font-medium tabular-nums ${
            display.isPromo
              ? 'text-[var(--status-error-text)]'
              : uiSurfaces.titleText
          }`}
        >
          {formatPrice(display.salePrice)}
        </span>
        {display.strikethroughPrice && display.strikethroughPrice > display.salePrice ? (
          <span
            className={`block truncate text-[length:var(--type-card-meta)] tabular-nums line-through ${uiSurfaces.textSecondary}`}
          >
            {formatPrice(display.strikethroughPrice)}
          </span>
        ) : null}
      </div>
    );
  }

  if (product.pricingMode !== 'inquiry' && typeof product.price === 'number' && product.price > 0) {
    return (
      <span
        className={`block truncate text-[length:var(--type-card-body)] font-medium tabular-nums ${uiSurfaces.titleText}`}
      >
        {formatPrice(product.price)}
      </span>
    );
  }

  return (
    <span className={`block truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
      询价
    </span>
  );
}

export default function SceneCoreMerchandising({
  sceneSlug,
  sceneTitle,
  campaignBanner,
}: SceneCoreMerchandisingProps) {
  const { data, loading, refreshing, error, refresh } = useSceneMerchandising();
  const { addItem } = useCart();
  const toast = useToast();

  const [selectedSlotId, setSelectedSlotId] = useState<string>('all');
  const [modalProduct, setModalProduct] = useState<Product | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const addedTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = addedTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const markAdded = (productId: string) => {
    setAddedIds((prev) => ({ ...prev, [productId]: true }));
    const existing = addedTimersRef.current.get(productId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      setAddedIds((prev) => {
        if (!prev[productId]) return prev;
        const next = { ...prev };
        delete next[productId];
        return next;
      });
      addedTimersRef.current.delete(productId);
    }, 1800);
    addedTimersRef.current.set(productId, timer);
  };

  const activeSlots = useMemo(() => {
    if (!data) return [];
    return data.slots.filter((slot) => slot.products.length > 0);
  }, [data]);

  const effectiveSlotId = useMemo(() => {
    if (selectedSlotId === 'all') return 'all';
    return activeSlots.some((slot) => slot.id === selectedSlotId) ? selectedSlotId : 'all';
  }, [activeSlots, selectedSlotId]);

  const activeSlot = useMemo(() => {
    if (effectiveSlotId === 'all') return null;
    return activeSlots.find((slot) => slot.id === effectiveSlotId) ?? null;
  }, [activeSlots, effectiveSlotId]);

  const visibleProducts = useMemo(() => {
    if (!data) return [];
    const source = activeSlot
      ? activeSlot.products
      : data.featuredProducts.length > 0
        ? data.featuredProducts
        : activeSlots.flatMap((slot) => slot.products);

    const seen = new Set<string>();
    const deduped: Product[] = [];
    for (const product of source) {
      if (!product?.id || seen.has(product.id)) continue;
      seen.add(product.id);
      deduped.push(product);
      if (deduped.length >= MAX_DISPLAY_PRODUCTS) break;
    }
    return deduped;
  }, [activeSlot, activeSlots, data]);

  const handleDirectAdd = (product: Product) => {
    addItem(product);
    markAdded(product.id);
    const inquiry = isInquiryProduct(product);
    toast?.show(
      `已加入${inquiry ? '询价' : '购物车'}：${product.catalogNumber || product.name}`,
      'success',
    );
  };

  const handleVariantConfirm = (variant: ProductVariant) => {
    if (!modalProduct) return;
    const merged: Product = {
      ...modalProduct,
      id: variant.productId ?? modalProduct.id,
      variantId: variant.id,
      name: variant.name ?? modalProduct.name,
      catalogNumber: variant.catalogNumber || modalProduct.catalogNumber,
      spec: variant.spec || modalProduct.spec,
      salesUnit: variant.salesUnit ?? modalProduct.salesUnit,
      inStock: variant.inStock ?? modalProduct.inStock,
      displayPrice: variant.displayPrice ?? modalProduct.displayPrice,
      price: variant.price ?? modalProduct.price,
      pricingMode:
        variant.pricingMode === 'inquiry'
          ? 'inquiry'
          : variant.pricingMode === 'fixed'
            ? 'fixed'
            : modalProduct.pricingMode,
    };
    addItem(merged);
    markAdded(modalProduct.id);
    const inquiry = isInquiryProduct(merged);
    toast?.show(
      `已加入${inquiry ? '询价' : '购物车'}：${merged.catalogNumber || merged.name}`,
      'success',
    );
    setModalProduct(null);
  };

  const showProductsSection = loading || (!error && visibleProducts.length > 0);

  if (!campaignBanner && !showProductsSection) {
    return null;
  }

  return (
    <section
      aria-label={`${sceneTitle}核心选品`}
      data-scene-merchandising={sceneSlug}
      className="mb-8 space-y-4"
    >
      {campaignBanner ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <span className={`inline-flex shrink-0 items-center gap-1.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
              <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{campaignBanner.brand}</span>
            </span>
            <span className={`min-w-0 text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText}`}>
              {campaignBanner.title}
            </span>
            <span className="text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--status-error-text)]">
              {campaignBanner.offer}
            </span>
          </div>
          <Link
            href={campaignBanner.href}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap text-[length:var(--type-button)] font-medium transition-colors hover:underline sm:min-h-[32px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
          >
            <span>{campaignBanner.actionLabel ?? '查看专场'}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      {showProductsSection ? (
        <div className={`rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h2
                className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}
              >
                本场景常用试剂与耗材
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {!loading ? (
                <button
                  type="button"
                  onClick={refresh}
                  disabled={refreshing}
                  className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-3 text-[length:var(--type-card-button)] font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:cursor-wait disabled:opacity-60 sm:min-h-[34px] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 shrink-0 ${refreshing ? 'motion-safe:animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>换一批</span>
                </button>
              ) : null}
              {activeSlot?.catalogHref ? (
                <Link
                  href={activeSlot.catalogHref}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap text-[length:var(--type-button)] font-medium hover:underline sm:min-h-[34px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                >
                  <span>查看全部</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </div>

          {!loading && activeSlots.length > 0 ? (
            <div
              role="group"
              aria-label="按实验环节筛选常用产品"
              className="mb-4 flex min-w-0 flex-wrap gap-1.5"
            >
              <button
                type="button"
                aria-pressed={effectiveSlotId === 'all'}
                onClick={() => setSelectedSlotId('all')}
                className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors sm:min-h-[36px] ${uiSurfaces.focusRing} ${
                  effectiveSlotId === 'all'
                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'border-[var(--surface-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                精选全部
              </button>
              {activeSlots.map((slot) => {
                const isActive = effectiveSlotId === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setSelectedSlotId(slot.id)}
                    className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors sm:min-h-[36px] ${uiSurfaces.focusRing} ${
                      isActive
                        ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                        : 'border-[var(--surface-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                    }`}
                  >
                    {slot.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {loading ? (
            <div
              className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3"
              aria-busy="true"
              aria-label="正在加载常用产品"
            >
              {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
                <ProductSkeletonCard key={index} />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
              {visibleProducts.map((product) => {
                const hasMultipleVariants = Boolean(product.variants && product.variants.length > 1);
                const inquiry = isInquiryProduct(product);
                const justAdded = Boolean(addedIds[product.id]);
                const metaLabel = product.catalogNumber
                  ? `${product.brand} · `
                  : product.brand;

                return (
                  <article
                    key={product.id}
                    className="flex flex-col overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] transition-colors hover:border-[var(--brand-color-primary-border-hover)]"
                  >
                    <div className="grid flex-1 grid-cols-2 items-stretch gap-3 p-3.5">
                      <div className="flex min-w-0 flex-col justify-between gap-2">
                        <p className={`truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                          <span>{metaLabel}</span>
                          {product.catalogNumber ? (
                            <span className="font-mono">{product.catalogNumber}</span>
                          ) : null}
                        </p>
                        <Link
                          href={product.catalogNumber && product.brand ? getProductDetailHref(product.catalogNumber, product.brand) : `/products/${encodeURIComponent(product.id)}`}
                          className={`line-clamp-2 text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] transition-colors hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}
                        >
                          {product.name}
                        </Link>
                        <p className={`line-clamp-1 text-[length:var(--type-card-body)] leading-snug ${uiSurfaces.textSecondary}`}>
                          {getStockBrief(product)}
                        </p>
                      </div>
                      <Link
                        href={product.catalogNumber && product.brand ? getProductDetailHref(product.catalogNumber, product.brand) : `/products/${encodeURIComponent(product.id)}`}
                        aria-label={product.name}
                        className={`flex min-w-0 items-center ${uiSurfaces.focusRing}`}
                      >
                        <ProductPackshot imageUrl={product.imageUrl} name={product.name} />
                      </Link>
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--surface-border)] px-3.5 py-2.5">
                      <ProductPriceBlock product={product} />
                      {hasMultipleVariants ? (
                        <button
                          type="button"
                          onClick={() => setModalProduct(product)}
                          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-brand bg-[var(--brand-color-primary)] px-3 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] sm:min-h-[36px] ${uiSurfaces.focusRing}`}
                        >
                          <span>去选购</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDirectAdd(product)}
                          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-brand bg-[var(--brand-color-primary)] px-3 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] sm:min-h-[36px] ${uiSurfaces.focusRing}`}
                        >
                          {justAdded ? (
                            <>
                              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>已加入</span>
                            </>
                          ) : (
                            <>
                              <ShoppingCart className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{inquiry ? '加入询价' : '加入购物车'}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {modalProduct && modalProduct.variants && modalProduct.variants.length > 0 ? (
        <VariantSelectModal
          product={modalProduct}
          variants={modalProduct.variants}
          mode={isInquiryProduct(modalProduct) ? 'quote' : 'cart'}
          onConfirm={handleVariantConfirm}
          onClose={() => setModalProduct(null)}
        />
      ) : null}
    </section>
  );
}
