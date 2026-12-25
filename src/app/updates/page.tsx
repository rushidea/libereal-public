import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import JsonLd from '@/components/JsonLd';
import { siteUpdates } from '@/data/site-updates';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

const title = '网站更新';
const description = '了解 LIBEREAL 生物试剂采购、在线询价、Western blot 与 ELISA 实验方案、实验问答和生命科学研究热点的更新。';

export const metadata: Metadata = {
  title: '网站更新：生物试剂采购与实验资料', description,
  alternates: { canonical: canonicalSiteUrl('/updates') },
  openGraph: { title: `${title} | LIBEREAL`, description, url: canonicalSiteUrl('/updates'), type: 'website', images: [{ url: canonicalSiteUrl('/images/home/resource-methods.webp'), alt: 'LIBEREAL 实验资料与网站更新' }] },
};

export default function UpdatesPage() {
  return (
    <div className={`min-h-screen flex flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '网站更新' }]} />
        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-5 pt-1">
          <h1 className={`text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] ${uiSurfaces.titleText} libereal-heading-balance`}>LIBEREAL 更新日志</h1>
          <p className={`mt-1.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>生物试剂采购、实验方法与科研阅读，持续更新。</p>
        </header>
        <div className={`divide-y divide-[var(--brand-color-hairline)] rounded-brand-lg px-5 sm:px-7 ${uiSurfaces.panelStrong}`}>
          {siteUpdates.map((update) => (
            <article key={update.id} id={update.id} className="scroll-mt-40 py-6 sm:grid sm:grid-cols-[8rem_1fr] sm:gap-8 sm:py-7">
              <time dateTime={update.date} className={`mb-1.5 block text-[length:var(--type-meta)] tabular-nums sm:mb-0 sm:pt-1 ${uiSurfaces.mutedText}`}>{update.date.replaceAll('-', '.')}</time>
              <div className="min-w-0">
                <h2 className={`text-[length:var(--type-card-title)] font-medium leading-snug sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
                  <a href={`#${update.id}`} className={`rounded-brand ${uiSurfaces.focusRing}`}>{update.title}</a>
                </h2>
                <p className={`mt-2 text-[length:var(--type-body)] leading-6 ${uiSurfaces.textSecondary}`}>{update.description}</p>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                  {update.links.map((link) => <Link key={link.href} href={link.href} className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand text-[length:var(--type-body)] underline underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>{link.label}<ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" /></Link>)}
                </div>
              </div>
            </article>
          ))}
        </div>
        <JsonLd data={{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description, url: canonicalSiteUrl('/updates') }} />
        <JsonLd data={{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: '首页', item: canonicalSiteUrl('/') },
          { '@type': 'ListItem', position: 2, name: title, item: canonicalSiteUrl('/updates') },
        ] }} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
