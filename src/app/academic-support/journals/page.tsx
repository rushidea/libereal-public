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
    '收录江苏、浙江、上海、安徽高校主办的生物医药英文期刊简介、主编信息、近三年影响因子走势与近期论文摘要，覆盖免疫学、转化医学、再生医学与生物工程等方向。',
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
        <h1 className="sr-only">期刊论文</h1>

        <div className="mt-4">
          <DiscoveriesClient key={initialJournal ?? 'all'} initialJournal={initialJournal} />
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
