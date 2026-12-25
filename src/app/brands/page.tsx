'use client';

import { EmptyState } from '@/components/ui/EmptyState';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { Suspense, useMemo, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BadgePercent, ChevronDown, Search, Tag, X } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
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

type BrandFilterKey = 'all' | 'promo' | 'sub';

export default function BrandsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex justify-center items-center">
          <div className="animate-spin w-8 h-8 border-2 border-[var(--brand-color-primary)] border-t-transparent rounded-full" />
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
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState<BrandFilterKey>('all');
  const [expandedBrand, setExpandedBrand] = useState<string | null>(null);
  const [expandedSubBrands, setExpandedSubBrands] = useState<Record<string, boolean>>({});
  const brandRefs = useRef<Record<string, HTMLElement | null>>({});

  const toggleExpand = (brandName: string) => {
    setExpandedBrand((prev) => (prev === brandName ? null : brandName));
  };

  const toggleSubBrandExpand = (brandName: string) => {
    setExpandedSubBrands((prev) => ({ ...prev, [brandName]: !prev[brandName] }));
  };

  useEffect(() => {
    fetch('/api/products/filters')
      .then((r) => r.json())
      .then((data) => {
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
            (b) => b.name === highlightBrand || getBrandDisplayName(b.name) === highlightBrand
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

  const filteredBrands = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return brands.filter((brand) => {
      const brandInfo = getBrandInfo(brand.name);
      const displayName = getBrandDisplayName(brand.name);
      const hasDefinedSubBrands = brandInfo?.subBrands !== undefined && brandInfo.subBrands.length > 0;
      const dbSubBrands = brand.subBrands ?? [];
      const hasSubBrands = hasDefinedSubBrands || (dbSubBrands.length > 0 && brandInfo?.subBrands === undefined);
      const subBrandNames = hasDefinedSubBrands
        ? (brandInfo.subBrands ?? []).map((sb) => sb.name)
        : dbSubBrands.map((sb) => (typeof sb === 'string' ? sb : sb.name));

      if (activeFilter === 'promo' && !brandInfo?.promotion) return false;
      if (activeFilter === 'sub' && !hasSubBrands) return false;

      if (!query) return true;
      return (
        brand.name.toLowerCase().includes(query)
        || displayName.toLowerCase().includes(query)
        || (brandInfo?.description ?? '').toLowerCase().includes(query)
        || subBrandNames.some((sb) => sb.toLowerCase().includes(query))
      );
    });
  }, [brands, searchTerm, activeFilter]);

  const filterOptions: { key: BrandFilterKey; label: string }[] = [
    { key: 'all', label: '全部品牌' },
    { key: 'promo', label: '有促销活动' },
    { key: 'sub', label: '含子品牌' },
  ];

  return (
    <>
      <AdaptiveHeader showNav />

      <div className="min-h-screen libereal-service-page pb-16 lg:pb-0">
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-10 pt-2">
          <Breadcrumb items={[{ label: '品牌中心' }]} />

          {/* Header with inline brand filter search */}
          <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className={uiSurfaces.iconTile}>
                <Tag aria-hidden="true" className="size-5" />
              </div>
              <div>
                <h1 className="text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">
                  品牌中心
                </h1>
                <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  按厂家浏览目录、子品牌与官方促销活动
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-72">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-tertiary)]" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="筛选品牌或子品牌名称..."
                aria-label="筛选品牌或子品牌名称"
                className={`${uiSurfaces.input} ${uiSurfaces.focusRing} min-h-[44px] w-full pl-9 pr-9 text-[length:var(--type-body)] sm:min-h-[40px]`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="清空品牌筛选"
                  className={`absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[var(--brand-color-text-tertiary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Filter Pills */}
          <div className="mb-6 flex flex-wrap items-center gap-2" role="tablist" aria-label="品牌筛选">
            {filterOptions.map(({ key, label }) => {
              const selected = activeFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveFilter(key)}
                  className={`inline-flex min-h-[44px] items-center rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-card-button)] font-medium transition-colors sm:min-h-[34px] ${uiSurfaces.focusRing} ${
                    selected
                      ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                      : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {loading ? (
            <div role="status" aria-label="正在加载品牌" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((card) => (
                <div key={card} className={`${uiSurfaces.skeleton} h-44 rounded-brand-lg`} />
              ))}
            </div>
          ) : filteredBrands.length === 0 ? (
            <EmptyState
              title={searchTerm || activeFilter !== 'all' ? '未找到匹配的品牌' : '暂无可浏览的品牌'}
              className={uiSurfaces.panel}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredBrands.map((brand) => {
                const brandInfo = getBrandInfo(brand.name);
                const displayName = getBrandDisplayName(brand.name);
                const dbSubBrands = brand.subBrands ?? [];
                const hasDefinedSubBrands = brandInfo?.subBrands !== undefined && brandInfo.subBrands.length > 0;
                const showSubBrands = hasDefinedSubBrands || (dbSubBrands.length > 0 && brandInfo?.subBrands === undefined);
                const subBrandsToShow = hasDefinedSubBrands ? (brandInfo.subBrands ?? []) : dbSubBrands;
                const isSubExpanded = Boolean(expandedSubBrands[brand.name]);
                const visibleSubBrands = isSubExpanded ? subBrandsToShow : subBrandsToShow.slice(0, 3);
                const hiddenSubCount = Math.max(0, subBrandsToShow.length - 3);
                const isHighlighted = highlightBrand === brand.name || highlightBrand === displayName;

                return (
                  <article
                    key={brand.name}
                    ref={(el) => { brandRefs.current[brand.name] = el; }}
                    className={`${uiSurfaces.panel} flex min-w-0 flex-col rounded-brand-lg p-5 transition-colors ${isHighlighted ? 'ring-2 ring-[var(--brand-color-focus-ring-readable)]' : ''}`}
                  >
                    <div className="mb-2.5 flex items-start justify-between gap-2">
                      <h2 className="min-w-0 text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance [overflow-wrap:anywhere]">
                        {displayName}
                      </h2>
                      {brandInfo?.promotion ? (
                        <span className={`${uiSurfaces.badgeSuccess} shrink-0 whitespace-nowrap`}>促销中</span>
                      ) : null}
                    </div>

                    <div className="flex-1">
                      {brandInfo?.detail ? (
                        <button
                          type="button"
                          aria-expanded={expandedBrand === brand.name}
                          onClick={() => toggleExpand(brand.name)}
                          className={`${uiSurfaces.focusRing} flex w-full items-start gap-1.5 rounded-sm text-left text-[length:var(--type-card-body)] leading-6 ${uiSurfaces.textSecondary}`}
                        >
                          <span className={expandedBrand === brand.name ? 'flex-1' : 'line-clamp-2 flex-1'}>
                            {brandInfo.description}
                          </span>
                          <ChevronDown
                            className={`mt-1 h-4 w-4 shrink-0 transition-transform ${
                              expandedBrand === brand.name ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      ) : (
                        <p className={`line-clamp-2 text-[length:var(--type-card-body)] leading-6 ${uiSurfaces.textSecondary}`}>
                          {brandInfo?.description || brandDescriptions[brand.name]?.description || '专业试剂品牌'}
                        </p>
                      )}

                      {expandedBrand === brand.name && brandInfo?.detail && (
                        <div className={`mt-3 border-t pt-3 text-[length:var(--type-meta)] leading-6 whitespace-pre-line ${uiSurfaces.border} ${uiSurfaces.textSecondary}`}>
                          {brandInfo.detail}
                        </div>
                      )}

                      {showSubBrands && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {visibleSubBrands.map((subBrand) => {
                            const subBrandName = typeof subBrand === 'string' ? subBrand : subBrand.name;
                            return (
                              <span
                                key={subBrandName}
                                className="inline-flex items-center rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--brand-color-text-secondary)]"
                              >
                                {subBrandName}
                              </span>
                            );
                          })}
                          {hiddenSubCount > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleSubBrandExpand(brand.name)}
                              className={`inline-flex min-h-[28px] items-center rounded px-1.5 text-[11px] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                            >
                              {isSubExpanded ? '收起' : `+${hiddenSubCount} 展开`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
                      <Link
                        href={brandPageHref(brand.name)}
                        className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center sm:min-h-[32px]`}
                      >
                        浏览品牌目录 →
                      </Link>
                      {brandInfo?.promotion ? (
                        <Link
                          href={brandInfo.promotion.href}
                          className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] hover:underline sm:min-h-[32px]`}
                        >
                          <BadgePercent aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>查看促销</span>
                        </Link>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <section aria-labelledby="inquiry-brands-heading" className="pt-10">
            <div className="mb-4">
              <h2 id="inquiry-brands-heading" className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)]">
                可咨询品牌
              </h2>
              <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                品牌产品目录待完善，可联系确认具体产品与供货情况。
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {inquiryBrands.map((dbName) => {
                const brandInfo = getBrandInfo(dbName);
                if (!brandInfo) return null;
                return (
                  <article key={dbName} className={`${uiSurfaces.panel} flex min-w-0 flex-col rounded-brand-lg p-5`}>
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <h3 className="text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">
                        {brandInfo.name}
                      </h3>
                      <span className={`${uiSurfaces.badge} shrink-0 whitespace-nowrap`}>询价合作品牌</span>
                    </div>
                    <p className={`flex-1 text-[length:var(--type-card-body)] leading-6 ${uiSurfaces.textSecondary}`}>
                      {brandInfo.description}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
                      <Link href={brandPageHref(dbName)} className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center sm:min-h-[32px]`}>
                        品牌详情 →
                      </Link>
                      <Link href="/contact" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center sm:min-h-[32px]`}>
                        联系询价 →
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </main>

        <div className={`${uiSurfaces.bgContainer} border-t py-4 ${uiSurfaces.border}`}>
          <div className="mx-auto max-w-7xl px-4">
            <p className="text-center text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)]">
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
