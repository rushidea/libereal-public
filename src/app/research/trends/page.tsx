import { KeyValueList } from '@/components/ui/KeyValueList';
import type { Metadata } from 'next';
import Link from 'next/link';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ResearchTrendsExplorer from '@/components/research/ResearchTrendsExplorer';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { researchTrendsSnapshot } from '@/data/knowledge/research-trends';

export const metadata: Metadata = {
  title: '生命科学与医学研究热点',
  description: '按研究类别浏览 Libereal 整理的生命科学与医学研究热点及代表性来源。',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
  other: { bingbot: 'noindex, nofollow, noarchive' },
};

export default function ResearchTrendsPage() {
  const formattedDate = researchTrendsSnapshot.asOfDate.replaceAll('-', '.');

  return (
    <div className="min-h-screen bg-[var(--brand-color-bg-layout)] pb-16 text-[var(--brand-color-text)] lg:pb-0">
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16">
        <header className="grid gap-10 border-b border-[var(--brand-color-border)] pb-12 lg:grid-cols-[1fr_18rem] lg:items-end sm:pb-16">
          <div className="max-w-4xl">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="rounded-full bg-[var(--brand-color-success-bg)] px-2.5 py-1 text-[var(--brand-color-success-text)]">公开版</span>
              <span className="font-mono tracking-[0.12em] text-[var(--brand-color-text-quaternary)]">研究热点 · {researchTrendsSnapshot.researchWindow}</span>
            </div>
            <h1 className="mt-6 max-w-[68ch] text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">
              生命科学与医学研究热点
            </h1>
            <p className="mt-6 max-w-[68ch] text-[length:var(--type-body)] leading-8 text-[var(--brand-color-text-secondary)] sm:text-[length:var(--type-card-title)]">
              按研究类别整理论文、实验方法和转化研究，呈现值得继续阅读的方向及其适用边界。
            </p>
            <Link href="/discoveries" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} mt-4 inline-flex min-h-[44px] items-center`}>
              返回发现
            </Link>
          </div>
          <KeyValueList
            className={`border-y py-4 ${uiSurfaces.border}`}
            items={[{
              label: '资料更新',
              value: <time dateTime={researchTrendsSnapshot.asOfDate} className="tabular-nums">{formattedDate}</time>,
            }]}
          />
        </header>

        <section className="grid gap-4 py-10 md:grid-cols-2" aria-label="阅读说明">
          <article className="rounded-lg border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] p-5">
            <h2 className="text-[var(--brand-color-success-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">怎样判断研究热点</h2>
            <p className="mt-2 text-[length:var(--type-body)] leading-7 text-[var(--brand-color-text-secondary)]">
              页面收录的方向均有来自不同研究问题或方法的公开报道，并可追溯至原始来源。单篇论文适合作为线索，不能代表整个方向。
            </p>
          </article>
          <article className="rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-5">
            <h2 className="text-[var(--brand-color-warning-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">阅读范围</h2>
            <p className="mt-2 text-[length:var(--type-body)] leading-7 text-[var(--brand-color-text-secondary)]">
              本页用于了解研究方向和原始文献；临床判断、诊疗建议、实验方案和产品选择，仍须依据具体研究对象、实验条件及相关规范。
            </p>
          </article>
        </section>

        <ResearchTrendsExplorer snapshot={researchTrendsSnapshot} />
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
