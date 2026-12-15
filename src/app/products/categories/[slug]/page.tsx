import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { getProductSeoCategory, productCategoryCatalogHref, productSeoCategories } from '@/data/product-seo';
import { brandPageHref } from '@/data/brands';
import Breadcrumb from '@/components/Breadcrumb';
import JsonLd from '@/components/JsonLd';
import { buildBreadcrumbListJsonLd } from '@/lib/seo/json-ld';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { canonicalSiteUrl } from '@/lib/site-url';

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
        <div className="mb-5">
          <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '产品分类', href: '/products/categories' }, { label: category.heading }]} />
        </div>

        <header className={`rounded-[var(--brand-border-radius-lg)] p-6 shadow-sm sm:p-9 ${uiSurfaces.panel}`}>
          <h1 className="mt-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] font-medium leading-tight text-gray-900">{category.heading}</h1>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--brand-color-text-secondary)]">{category.intro}</p>
        </header>

        <section aria-labelledby="catalog-heading" className="mt-8">
          <h2 id="catalog-heading" className="text-[length:var(--type-section-mobile)] font-medium libereal-heading-balance text-[var(--brand-color-text)]">浏览对应产品目录</h2>
          <p className="mt-2 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">选择分类后可在目录中继续筛选产品；具体产品信息请以各产品详情为准。</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {category.catalogFilters.map((filter) => {
              const label = filter.productType ?? filter.subcategory ?? filter.category;
              return (
                <Link key={`${filter.category}-${filter.subcategory ?? ''}`} href={productCategoryCatalogHref(filter)} className={`min-h-[44px] px-4  ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}>
                  {label} →
                </Link>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="selection-heading" className={`mt-10 rounded-[var(--brand-border-radius-lg)] p-6 ${uiSurfaces.panel}`}>
          <h2 id="selection-heading" className="text-[length:var(--type-section-mobile)] font-medium libereal-heading-balance text-[var(--brand-color-text)]">{category.selectionTitle}</h2>
          <ul className="mt-4 space-y-3 text-[length:var(--type-body)] leading-relaxed text-[var(--brand-color-text-secondary)]">
            {category.selection.map((item) => <li key={item} className="flex gap-3"><span aria-hidden="true" className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-brand-500" /><span>{item}</span></li>)}
          </ul>
        </section>

        {category.brandNote ? (
          <aside className={`mt-8 rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-5 text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
            <p>{category.brandNote}</p>
            <Link href="/inquiry" className={`mt-3 inline-flex font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}>提交询价需求 →</Link>
          </aside>
        ) : null}

        {category.relatedBrands.length || category.inquiryBrands?.length ? (
          <section aria-labelledby="brands-heading" className="mt-8">
            <h2 id="brands-heading" className="text-[length:var(--type-section-mobile)] font-medium libereal-heading-balance text-[var(--brand-color-text)]">相关品牌与询价</h2>
            <div className="mt-3 flex flex-wrap gap-3">
              {category.relatedBrands.map((brand) => (
                <Link key={brand} href={brandPageHref(brand)} className={`rounded-xl px-4 py-2 text-[length:var(--type-body)] text-gray-700 hover:border-brand-300 ${uiSurfaces.textInteractiveHover} ${uiSurfaces.panel}`}>{brand} 品牌目录</Link>
              ))}
              {category.inquiryBrands?.map((brand) => (
                <Link key={brand} href={brandPageHref(brand)} className={`rounded-xl border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] px-4 py-2 text-[length:var(--type-body)] hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}>{brand} 品牌与询价</Link>
              ))}
            </div>
          </section>
        ) : null}

        {relatedCategories.length ? (
          <nav aria-label="相关产品分类" className="mt-10 border-t border-gray-200 pt-6">
            <h2 className="text-[length:var(--type-card-title)] font-medium libereal-heading-balance text-[var(--brand-color-text)]">相关分类</h2>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              {relatedCategories.map((related) => <Link key={related.slug} href={`/products/categories/${related.slug}`} className={`text-[length:var(--type-body)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:underline`}>{related.heading}</Link>)}
            </div>
          </nav>
        ) : null}
      </main>
      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
