import type { Metadata } from 'next';
import Link from 'next/link';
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
        <header className="grid gap-6 border-b border-[var(--brand-color-border)] pb-8 sm:pb-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-center lg:gap-10">
          <div className="max-w-4xl">
            <p className={`font-mono font-normal tabular-nums ${miniReviewStyles.meta}`}>{researchTrendsSnapshot.researchWindow}</p>
            <h1 className={`mt-3 ${miniReviewStyles.displayTitle}`}>
              生命科学与医学研究热点
            </h1>
            <p className={`mt-4 max-w-3xl ${miniReviewStyles.body}`}>
              按研究类别整理论文、实验方法和转化研究，呈现值得继续阅读的方向及其适用边界。
            </p>
            <Link href="/discoveries" className={`mt-2 text-[length:var(--type-button)] hover:underline hover:underline-offset-4 ${miniReviewStyles.link}`}>
              ← 返回发现
            </Link>
          </div>
          <dl className={`p-4 ${miniReviewStyles.card}`}>
            <div className="flex items-baseline justify-between gap-4">
              <dt className={`font-medium ${miniReviewStyles.meta}`}>资料更新</dt>
              <dd className={`font-mono tabular-nums ${miniReviewStyles.cardTitle}`}>{formattedDate}</dd>
            </div>
          </dl>
        </header>

        <section className="grid gap-4 py-8 md:grid-cols-2" aria-label="证据标准与适用边界">
          <article className={`border-l-2 border-l-[var(--brand-color-primary)] p-4 ${miniReviewStyles.card}`}>
            <h2 className={miniReviewStyles.cardTitle}>热点遴选与证据标准</h2>
            <p className={`mt-2 ${miniReviewStyles.cardBody}`}>
              页面收录的方向均有来自不同研究问题或方法的公开报道，并可追溯至原始来源。单篇论文适合作为线索，不能代表整个方向。
            </p>
          </article>
          <article className={`border-l-2 border-l-[var(--brand-color-warning)] p-4 ${miniReviewStyles.card}`}>
            <h2 className={miniReviewStyles.cardTitle}>适用范围与边界</h2>
            <p className={`mt-2 ${miniReviewStyles.cardBody}`}>
              本页用于了解研究方向和原始文献；临床判断、诊疗建议、实验方案和产品选择，仍须依据具体研究对象、实验条件及相关规范。
            </p>
          </article>
        </section>

        <ResearchTrendsExplorer snapshot={researchTrendsSnapshot} metricsByTopicId={corpusMetrics.metricsByTopicId} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
