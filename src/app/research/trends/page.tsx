import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { miniReviewStyles } from '@/components/research/ResearchMiniReviewPrimitives';
import ResearchTrendsExplorer from '@/components/research/ResearchTrendsExplorer';
import SiteFooter from '@/components/SiteFooter';
import { researchTrendsSnapshot } from '@/data/knowledge/research-trends';
import { getResearchTrendsCorpusMetrics } from '@/lib/research-trends-mini-review';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '生命科学与医学研究热点',
  description: '按研究类别系统梳理 2020–2026 生命科学与医学前沿研究热点、代表性文献来源与方法学进展，助力科研选题与实验设计。LIBEREAL 科研知识库。',
  path: '/research/trends',
});

export default function ResearchTrendsPage() {
  const corpusMetrics = getResearchTrendsCorpusMetrics();
  const formattedDate = researchTrendsSnapshot.asOfDate.replaceAll('-', '.');

  return (
    <div className={`min-h-screen pb-16 tabular-nums lg:pb-0 ${uiSurfaces.bgLayout} ${uiSurfaces.text}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '学术支持', href: '/academic-support' },
            { label: '研究热点' },
          ]}
        />
        <header className="mb-8 grid gap-6 border-b border-[var(--brand-color-border)] pb-6 sm:pb-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-10">
          <div className="max-w-4xl">
            <p className={`font-mono font-normal tabular-nums ${miniReviewStyles.meta}`}>{researchTrendsSnapshot.researchWindow}</p>
            <h1 className={`mt-2 ${miniReviewStyles.displayTitle}`}>
              生命科学与医学研究热点
            </h1>
          </div>
          <dl className={`p-4 ${miniReviewStyles.card}`}>
            <div className="flex items-baseline justify-between gap-4">
              <dt className={`font-medium ${miniReviewStyles.meta}`}>资料更新</dt>
              <dd className={`font-mono tabular-nums ${miniReviewStyles.cardTitle}`}>{formattedDate}</dd>
            </div>
          </dl>
        </header>

        <ResearchTrendsExplorer snapshot={researchTrendsSnapshot} metricsByTopicId={corpusMetrics.metricsByTopicId} />

        <p className={`mt-10 border-t border-[var(--brand-color-border)] pt-5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
          本页内容整理自公开发表文献，仅供科研方向参考，不构成临床诊疗或实验方案建议。
        </p>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
