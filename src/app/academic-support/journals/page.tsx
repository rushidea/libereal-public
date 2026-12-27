import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import DiscoveriesClient from '@/components/discoveries/DiscoveriesClient';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { DISCOVERY_JOURNALS, type DiscoveryJournalId } from '@/data/discoveries';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '期刊论文速递：生物医药英文期刊精选',
  description:
    '收录南京与安徽高校主办的生物医药英文期刊简介与近期论文动态，覆盖免疫学、转化医学、肾脏病学、再生医学、智能医学、合成生物学、天然药物与流行病学。',
  path: '/academic-support/journals',
});

function isDiscoveryJournalId(value: string | undefined): value is DiscoveryJournalId {
  return DISCOVERY_JOURNALS.some((journal) => journal.id === value);
}

export default async function AcademicJournalsPage({
  searchParams,
}: {
  searchParams: Promise<{ journal?: string }>;
}) {
  const { journal } = await searchParams;
  const initialJournal = isDiscoveryJournalId(journal) ? journal : undefined;

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-14 pt-6 sm:px-6">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '学术支持', href: '/academic-support' },
            { label: '期刊论文' },
          ]}
        />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-5">
          <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
            学术支持
          </p>
          <h1
            className={`mt-1 libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
          >
            期刊论文
          </h1>
          <p className={`mt-2 max-w-2xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
            收录南京与安徽高校主办的生物医药英文期刊简介、近期论文摘要与原文入口，支持按地域与期刊快速筛选。
          </p>
        </header>

        <DiscoveriesClient key={initialJournal ?? 'all'} initialJournal={initialJournal} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
