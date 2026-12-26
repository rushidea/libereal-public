import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getProductSeoCategory, productCategoryCatalogHref, productSeoCategories } from '@/data/product-seo';
import { brandPageHref } from '@/data/brands';
import JsonLd from '@/components/JsonLd';
import { buildBreadcrumbListJsonLd } from '@/lib/seo/json-ld';
import { buildProductsHomeBreadcrumbItems } from '@/lib/product-breadcrumbs';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

type CategoryPageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return productSeoCategories.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = getProductSeoCategory(slug);
  if (!category) return { robots: { index: false, follow: true } };
  return {
    title: category.title,
    description: category.description,
    alternates: { canonical: canonicalSiteUrl(`/products/categories/${category.slug}`) },
  };
}

export default async function ProductSeoCategoryPage({ params }: CategoryPageProps) {
  const { slug } = await params;
  const category = getProductSeoCategory(slug);
  if (!category) notFound();

  const productCenterDropdown = buildProductsHomeBreadcrumbItems()[1]?.dropdownItems;
  const relatedCategories = category.relatedSlugs
    .map((relatedSlug) => getProductSeoCategory(relatedSlug))
    .filter((related): related is NonNullable<typeof related> => Boolean(related));

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeaderWithProductSearch showNav />
      <JsonLd data={buildBreadcrumbListJsonLd([
        { name: '首页', path: '/' },
        { name: '产品分类', path: '/products/categories' },
        { name: category.heading },
      ])} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 pb-24 lg:pb-12">
        <div className="mb-2">
          <Breadcrumb
            items={[
              { label: '首页', href: '/' },
              { label: '产品中心', href: '/products', dropdownItems: productCenterDropdown },
              { label: '产品分类', href: '/products/categories' },
              { label: category.heading },
            ]}
          />
        </div>

        <header className={`rounded-brand-lg p-6 sm:p-8 ${uiSurfaces.panelStrong}`}>
          <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>LIBEREAL 产品分类</p>
          <h1 className={`mt-2 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>{category.heading}</h1>
          <p className={`mt-3 max-w-3xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>{category.intro}</p>
        </header>

        <section aria-labelledby="catalog-heading" className="mt-8">
          <h2 id="catalog-heading" className={`libereal-heading-balance text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>浏览对应产品目录</h2>
          <p className={`mt-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>选择分类后可在目录中继续筛选产品；具体产品信息请以各产品详情为准。</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {category.catalogFilters.map((filter) => {
              const label = filter.productType ?? filter.subcategory ?? filter.category;
              return (
                <Link
                  key={`${filter.category}-${filter.subcategory ?? ''}`}
                  href={productCategoryCatalogHref(filter)}
                  className={`inline-flex min-h-[44px] items-center rounded-brand px-4 py-2.5 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  {label} →
                </Link>
              );
            })}
          </div>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
          <section aria-labelledby="selection-heading" className={`rounded-brand-lg p-6 ${uiSurfaces.panel}`}>
            <h2 id="selection-heading" className={`libereal-heading-balance text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>{category.selectionTitle}</h2>
            <ul className={`mt-4 space-y-3 text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
              {category.selection.map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-[var(--brand-color-primary)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <div className="space-y-6">
            {category.brandNote ? (
              <aside className={`rounded-brand-lg border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-5 text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.text}`}>
                <p>{category.brandNote}</p>
                <Link href="/inquiry" className={`mt-3 inline-flex min-h-[44px] items-center font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>
                  提交询价需求 →
                </Link>
              </aside>
            ) : null}

            {category.relatedBrands.length || category.inquiryBrands?.length ? (
              <section aria-labelledby="brands-heading" className={`rounded-brand-lg p-5 ${uiSurfaces.panel}`}>
                <h2 id="brands-heading" className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>相关品牌与询价</h2>
                <div className="mt-3 flex flex-wrap gap-2.5">
                  {category.relatedBrands.map((brand) => (
                    <Link
                      key={brand}
                      href={brandPageHref(brand)}
                      className={`inline-flex min-h-[44px] items-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-2 text-[length:var(--type-button)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.text} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      {brand} 品牌目录
                    </Link>
                  ))}
                  {category.inquiryBrands?.map((brand) => (
                    <Link
                      key={brand}
                      href={brandPageHref(brand)}
                      className={`inline-flex min-h-[44px] items-center rounded-brand border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] px-4 py-2 text-[length:var(--type-button)] text-[var(--brand-color-info-text)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
                    >
                      {brand} 品牌与询价
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>

        {relatedCategories.length ? (
          <nav aria-label="相关产品分类" className={`mt-10 border-t pt-6 ${uiSurfaces.border}`}>
            <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>相关分类</h2>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
              {relatedCategories.map((related) => (
                <Link key={related.slug} href={`/products/categories/${related.slug}`} className={`inline-flex min-h-[44px] items-center text-[length:var(--type-button)] hover:underline hover:underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>
                  {related.heading}
                </Link>
              ))}
            </div>
          </nav>
        ) : null}
      </main>
      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
