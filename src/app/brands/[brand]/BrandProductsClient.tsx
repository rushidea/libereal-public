'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { BadgePercent, ArrowLeft, Package, ChevronDown } from 'lucide-react';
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
  const subBrands = brandInfo?.subBrands ?? [];
  const { addItem, removeItem, isInCart } = useCart();
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const [detailExpanded, setDetailExpanded] = useState(false);
  const [selectedSubBrand, setSelectedSubBrand] = useState('');

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(initialProducts.length === 0 && initialTotal === 0 && !inquiryOnly);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const query = buildProductSearchQuery({
      brands: [dbBrandName],
      subBrand: selectedSubBrand || undefined,
      page,
      limit: PAGE_SIZE,
    });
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
  }, [dbBrandName, selectedSubBrand, page]);

  const totalPages = Math.ceil(total / PAGE_SIZE);

  const handleSelectSubBrand = (nextSubBrand: string) => {
    if (nextSubBrand === selectedSubBrand) return;
    setLoading(true);
    setSelectedSubBrand(nextSubBrand);
    setPage(1);
  };

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 pt-2 sm:px-6 lg:pb-10">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '品牌中心', href: '/brands' },
            { label: displayName },
          ]}
        />

        {/* Unified Editorial Brand Header Card */}
        <section className={`${uiSurfaces.panelStrong} mb-6 rounded-brand-lg p-5 sm:p-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href="/brands"
                aria-label="返回品牌中心"
                className={`${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing} inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] p-0`}
              >
                <ArrowLeft className="h-4 w-4 text-[var(--brand-color-text-secondary)]" aria-hidden="true" />
              </Link>
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <h1 className="text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance [overflow-wrap:anywhere]">
                  {displayName}
                </h1>
                {brandInfo?.promotion ? (
                  <span className={`${uiSurfaces.badgeSuccess} shrink-0 whitespace-nowrap`}>促销中</span>
                ) : null}
              </div>
            </div>

            {brandInfo?.promotion ? (
              <Link
                href={brandInfo.promotion.href}
                className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] px-3.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] sm:min-h-[36px]`}
              >
                <BadgePercent aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{brandInfo.promotion.title} · 查看活动详情 →</span>
              </Link>
            ) : null}
          </div>

          {brandInfo && (
            <div className="mt-3">
              {brandInfo.detail ? (
                <button
                  type="button"
                  aria-expanded={detailExpanded}
                  aria-controls="brand-details"
                  onClick={() => setDetailExpanded((v) => !v)}
                  className={`${uiSurfaces.focusRing} flex min-h-[44px] w-full items-start gap-2 rounded-sm text-left text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)] sm:min-h-0`}
                >
                  <span className={`flex-1 leading-6 ${detailExpanded ? '' : 'line-clamp-2'}`}>{brandInfo.description}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`mt-1 h-4 w-4 shrink-0 transition-transform ${detailExpanded ? 'rotate-180' : ''}`}
                  />
                </button>
              ) : (
                <p className="text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)]">
                  {brandInfo.description}
                </p>
              )}

              {brandInfo.detail ? (
                <div
                  id="brand-details"
                  className={`mt-3 max-w-[68ch] border-t pt-3 ${uiSurfaces.border}`}
                  hidden={!detailExpanded}
                >
                  <div className="whitespace-pre-line text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)] [overflow-wrap:anywhere]">
                    {brandInfo.detail}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {subBrands.length > 0 && (
            <div
              role="tablist"
              aria-label="子品牌筛选"
              className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--brand-color-hairline)] pt-4"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedSubBrand === ''}
                onClick={() => handleSelectSubBrand('')}
                className={`inline-flex min-h-[44px] items-center rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-card-button)] font-medium transition-colors sm:min-h-[34px] ${uiSurfaces.focusRing} ${
                  selectedSubBrand === ''
                    ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                    : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                全部
              </button>
              {subBrands.map((sb) => {
                const selected = selectedSubBrand === sb.name;
                return (
                  <button
                    key={sb.name}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleSelectSubBrand(sb.name)}
                    className={`inline-flex min-h-[44px] items-center rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-card-button)] font-medium transition-colors sm:min-h-[34px] ${uiSurfaces.focusRing} ${
                      selected
                        ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                        : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text)]'
                    }`}
                  >
                    {sb.name}
                  </button>
                );
              })}
            </div>
          )}
        </section>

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
            title={selectedSubBrand ? `「${selectedSubBrand}」下暂无产品` : '该品牌下暂无产品'}
            primaryAction={
              selectedSubBrand
                ? { onClick: () => handleSelectSubBrand(''), label: '查看该品牌全部产品' }
                : { href: '/products', label: '浏览全部产品' }
            }
          />
        ) : (
          <section aria-label="品牌商品" aria-busy={loading}>
            <div className="grid grid-cols-1 gap-4 min-[740px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1180px]:grid-cols-4">
              {products.map((product) => (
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
                  className={`min-h-11 rounded-[var(--brand-border-radius)] px-4 ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                >
                  上一页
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
                  className={`min-h-11 rounded-[var(--brand-border-radius)] px-4 ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                >
                  下一页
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
