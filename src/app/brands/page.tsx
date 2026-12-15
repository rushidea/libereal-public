'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { Suspense, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BadgePercent, ChevronDown, Tag } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import {
  brandDescriptions,
  brandPageHref,
  getBrandDisplayName,
  getBrandInfo,
  inquiryBrands,
} from '@/data/brands';

interface BrandInfo {
  name: string;
  count: number;
  subBrands: { name: string; count: number }[];
}

export default function BrandsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex justify-center items-center">
          <div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full" />
        </div>
      }
    >
      <BrandsPageContent />
    </Suspense>
  );
}

function BrandsPageContent() {
  const searchParams = useSearchParams();
  const highlightBrand = searchParams.get('brand');
  const [brands, setBrands] = useState<BrandInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedBrand, setExpandedBrand] = useState<string | null>(null);
  const brandRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const toggleExpand = (brandName: string) => {
    setExpandedBrand(prev => (prev === brandName ? null : brandName));
  };

  useEffect(() => {
    fetch('/api/products/filters')
      .then(r => r.json())
      .then(data => {
        const brandCounts = data.brandCounts || {};
        const brandSubBrands = data.brandSubBrands || {};

        const brandList: BrandInfo[] = (data.brands || [])
          .map((brandName: string) => ({
            name: brandName,
            count: brandCounts[brandName] || 0,
            subBrands: brandSubBrands[brandName] || [],
          }))
          .sort((a: BrandInfo, b: BrandInfo) => b.count - a.count);

        setBrands(brandList);
        setLoading(false);

        if (highlightBrand) {
          const match = brandList.find(
            b => b.name === highlightBrand || getBrandDisplayName(b.name) === highlightBrand
          );
          if (match) {
            setExpandedBrand(match.name);
            requestAnimationFrame(() => {
              brandRefs.current[match.name]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
          }
        }
      })
      .catch(() => setLoading(false));
  }, [highlightBrand]);

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className="min-h-screen libereal-service-page pb-16 lg:pb-0">
        <main className="flex-1 max-w-7xl mx-auto w-full px-4 py-4">
          <div className="flex items-center gap-3 mb-8">
            <div className={uiSurfaces.iconTile}>
              <Tag aria-hidden="true" className="size-5" />
            </div>
            <div>
              <h1 className="text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">品牌中心</h1>
            </div>
          </div>

          {loading ? (
            <div role="status" aria-label="正在加载品牌" className="space-y-4">
              {[0, 1, 2].map((row) => <div key={row} className={`${uiSurfaces.skeleton} h-24 rounded-[var(--brand-border-radius)]`} />)}
            </div>
          ) : brands.length === 0 ? (
            <EmptyState title="暂无可浏览的品牌" className={uiSurfaces.panel} />
          ) : (
            <div className="space-y-6">
              {brands.map(brand => {
                const brandInfo = getBrandInfo(brand.name);
                const displayName = getBrandDisplayName(brand.name);
                const dbSubBrands = brand.subBrands ?? [];
                const hasDefinedSubBrands = brandInfo?.subBrands !== undefined && brandInfo.subBrands.length > 0;
                const showSubBrands = hasDefinedSubBrands || (dbSubBrands.length > 0 && brandInfo?.subBrands === undefined);
                const subBrandsToShow = hasDefinedSubBrands ? (brandInfo.subBrands ?? []) : dbSubBrands;
                const isHighlighted = highlightBrand === brand.name || highlightBrand === displayName;

                return (
                  <div
                    key={brand.name}
                    ref={el => { brandRefs.current[brand.name] = el; }}
                    className={`${uiSurfaces.panel} min-w-0 p-4 transition-colors sm:p-6 ${isHighlighted ? 'ring-2 ring-[var(--brand-color-focus-ring-readable)]' : ''}`}
                  >
                    <div className="mb-4">
                      <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
                        <h2 className="text-[var(--brand-color-text)] text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance">{displayName}</h2>
                        <Link
                          href={brandPageHref(brand.name)}
                          className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center`}
                        >
                          浏览产品 →
                        </Link>
                      </div>
                      {brandInfo?.detail ? (
                        <button
                          type="button"
                          aria-expanded={expandedBrand === brand.name}
                          onClick={() => toggleExpand(brand.name)}
                          className={`${uiSurfaces.focusRing} flex min-h-[44px] w-full items-center gap-2 rounded-sm text-left text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}
                        >
                          <span className={expandedBrand === brand.name ? '' : 'line-clamp-2'}>
                            {brandInfo.description}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 flex-shrink-0 transition-transform ${
 expandedBrand === brand.name ? 'rotate-180' : ''
 }`}
                          />
                        </button>
                      ) : (
                        <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                          {brandInfo?.description || brandDescriptions[brand.name]?.description || '专业试剂品牌'}
                        </p>
                      )}
                      {brandInfo?.promotion ? (
                        <Link
                          href={brandInfo.promotion.href}
                          className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} mt-3 inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-2`}
                        >
                          <BadgePercent className="h-3.5 w-3.5" />
                          {brandInfo.promotion.title}
                          <span className={`hidden sm:inline ${uiSurfaces.textSecondary}`}>· {brandInfo.promotion.label}</span>
                        </Link>
                      ) : null}
                    </div>

                    {expandedBrand === brand.name && brandInfo?.detail && (
                      <div className="border-t border-[var(--brand-color-border)] pt-4 mb-4">
                        <div className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] whitespace-pre-line">{brandInfo.detail}</div>
                      </div>
                    )}

                    {showSubBrands && (
                      <div className="border-t border-[var(--brand-color-border)] pt-4">
                        <h3 className="text-[var(--brand-color-text-tertiary)] mb-3 text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">子品牌</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                          {subBrandsToShow.map(subBrand => {
                            const subBrandInfo = brandInfo?.subBrands?.find(
                              sb => sb.name === (typeof subBrand === 'string' ? subBrand : subBrand.name)
                            );
                            const subBrandName = typeof subBrand === 'string' ? subBrand : subBrand.name;

                            return (
                              <div
                                key={subBrandName}
                                className="rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4"
                              >
                                <h4 className="text-[var(--brand-color-text)] mb-1 text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{subBrandName}</h4>
                                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)] line-clamp-2">
                                  {subBrandInfo?.description || '专业试剂品牌'}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <section aria-labelledby="inquiry-brands-heading" className="pt-8">
            <div className="mb-4">
              <h2 id="inquiry-brands-heading" className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)]">可咨询品牌</h2>
              <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-tertiary)] mt-1">品牌产品目录待完善，可联系确认具体产品与供货情况。</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {inquiryBrands.map(dbName => {
                const brandInfo = getBrandInfo(dbName);
                if (!brandInfo) return null;
                return (
                  <article key={dbName} className={`${uiSurfaces.panel} min-w-0 p-4 sm:p-6`}>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div>
                        <h3 className="text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{brandInfo.name}</h3>
                        <span className="inline-flex mt-2 rounded-full bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)] px-2.5 py-1 text-[length:var(--type-meta)] font-medium">目录待完善 · 可咨询</span>
                      </div>
                      <Link href={brandPageHref(dbName)} className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center`}>品牌详情 →</Link>
                    </div>
                    <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] mb-4">{brandInfo.description}</p>
                    <Link href="/contact" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center`}>联系咨询产品与供货情况 →</Link>
                  </article>
                );
              })}
            </div>
          </section>
        </main>

        <div className={`${uiSurfaces.bgContainer} border-t py-4 ${uiSurfaces.border}`}>
          <div className="max-w-7xl mx-auto px-4">
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)] text-center">
              免责声明：本网站展示的所有品牌名称、产品名称和商标归其各自所有者所有。本网站不对这些商标主张任何权利，也与各商标所有者无关联关系。
              网站内容仅供科学研究和实验室使用，不构成商业授权或代言。
            </p>
          </div>
        </div>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
