'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { BadgePercent, Tag, ArrowLeft, Package, ChevronDown } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ProductCard from '@/components/ProductCard';
import QuickOrderModal from '@/components/QuickOrderModal';
import { useCart } from '@/context/CartContext';
import { Product } from '@/types/Product';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import {
  getBrandDisplayName,
  getBrandInfo,
  resolveDbBrandName,
} from '@/data/brands';
import { ProductGridSkeleton } from '@/components/Skeleton';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { buildProductSearchQuery } from '@/lib/product-search-contract';

const PAGE_SIZE = 12;

export default function BrandProductsClient({
  brand,
  initialProducts,
  initialTotal,
}: {
  brand: string;
  initialProducts: Product[];
  initialTotal: number;
}) {
  const brandSlug = decodeURIComponent(brand);
  const dbBrandName = resolveDbBrandName(brandSlug);
  const brandInfo = getBrandInfo(brandSlug);
  const inquiryOnly = brandInfo?.catalogStatus === 'inquiry';
  const displayName = getBrandDisplayName(brandSlug);
  const { addItem, removeItem, isInCart } = useCart();
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const [detailExpanded, setDetailExpanded] = useState(false);

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(initialProducts.length === 0 && initialTotal === 0 && !inquiryOnly);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const query = buildProductSearchQuery({ brands: [dbBrandName], page, limit: PAGE_SIZE });
    void fetch(`/api/products?${query}`, { signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (signal.aborted) return;
        setProducts(data.products);
        setTotal(data.pagination.total);
      })
      .catch((error) => {
        if (!signal.aborted) console.error('Failed to fetch products:', error);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [dbBrandName, page]);

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader showNav={true} />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 pb-8">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '品牌中心', href: '/brands' },
            { label: displayName },
          ]}
        />

        <div className="flex items-center gap-3 mb-6">
          <Link href="/brands" aria-label="返回品牌中心" className={`${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing} inline-flex min-h-[44px] min-w-[44px] items-center justify-center p-0`}>
            <ArrowLeft className="w-5 h-5 text-[var(--brand-color-text-secondary)]" />
          </Link>
          <div className={`${uiSurfaces.iconTile} shrink-0`}>
            <Tag aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h1 className="text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">{displayName}</h1>
          </div>
        </div>

        {brandInfo && (
          <div className={`${uiSurfaces.panel} mb-8 p-4 sm:p-6`}>
            {brandInfo.promotion ? (
              <Link
                href={brandInfo.promotion.href}
                className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} mb-4 inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-2`}
              >
                <BadgePercent className="h-3.5 w-3.5" />
                {brandInfo.promotion.title}
                <span className={`hidden sm:inline ${uiSurfaces.textSecondary}`}>· {brandInfo.promotion.label}</span>
              </Link>
            ) : null}
            {brandInfo.detail ? (
              <button
                type="button"
                aria-expanded={detailExpanded}
                aria-controls="brand-details"
                onClick={() => setDetailExpanded(v => !v)}
                className={`${uiSurfaces.focusRing} min-h-[44px] w-full rounded-sm text-left text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)] flex items-center gap-2`}
              >
                <span className={detailExpanded ? '' : 'line-clamp-3'}>{brandInfo.description}</span>
                <ChevronDown
                  className={`w-4 h-4 flex-shrink-0 mt-0.5 transition-transform ${
 detailExpanded ? 'rotate-180' : ''
 }`}
                />
              </button>
            ) : (
              <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">{brandInfo.description}</p>
            )}
            {brandInfo.detail ? (
              <div id="brand-details" className={`mt-4 max-w-[68ch] border-t pt-4 ${uiSurfaces.border}`} hidden={!detailExpanded}>
                <div className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] whitespace-pre-line [overflow-wrap:anywhere]">{brandInfo.detail}</div>
              </div>
            ) : null}
          </div>
        )}

        {loading && products.length === 0 ? (
          <div role="status" aria-label="正在加载商品">
            <ProductGridSkeleton count={PAGE_SIZE} />
          </div>
        ) : inquiryOnly && total === 0 ? (
          <EmptyState
            className={uiSurfaces.panel}
            icon={<Package className="size-5" />}
            title="产品目录待完善"
            body="该品牌目前可咨询采购，具体产品、货号与供货情况请联系确认。"
            primaryAction={{ href: '/contact', label: '联系咨询' }}
          />
        ) : products.length === 0 ? (
          <EmptyState
            className={uiSurfaces.panel}
            icon={<Package className="size-5" />}
            title="该品牌下暂无产品"
            primaryAction={{ href: '/products', label: '浏览全部产品' }}
          />
        ) : (
          <section aria-label="品牌商品" aria-busy={loading}>
            <div className="grid grid-cols-1 gap-4 min-[740px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1180px]:grid-cols-4 min-[1536px]:grid-cols-5">
              {products.map(product => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onAddToCart={addItem}
                  onRemoveFromCart={removeItem}
                  isInCart={isInCart(product.id)}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <nav aria-label="品牌商品分页" className="mt-8 flex flex-wrap items-center justify-center gap-2">
                <LoadingButton
                  loading={loading}
                  loadingLabel="正在加载商品"
                  disabled={page <= 1}
                  aria-label="上一页"
                  onClick={() => {
                    setLoading(true);
                    setPage((current) => current - 1);
                  }}
                  className={uiSurfaces.button}
                >
                  <span aria-hidden="true">‹</span>
                </LoadingButton>
                <span className={`px-4 py-2 text-[length:var(--type-body)] tabular-nums ${uiSurfaces.textSecondary}`}>
                  第 {page} / {totalPages} 页
                </span>
                <LoadingButton
                  loading={loading}
                  loadingLabel="正在加载商品"
                  disabled={page >= totalPages}
                  aria-label="下一页"
                  onClick={() => {
                    setLoading(true);
                    setPage((current) => current + 1);
                  }}
                  className={uiSurfaces.button}
                >
                  <span aria-hidden="true">›</span>
                </LoadingButton>
              </nav>
            )}
          </section>
        )}
      </main>

      <MobileBottomNav />
      <SiteFooter />
      {showQuickOrder && <QuickOrderModal onClose={() => setShowQuickOrder(false)} />}
    </div>
  );
}
