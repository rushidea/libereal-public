import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { getRelatedResearchTopics, splitOverviewParagraphs } from '@/lib/research-trends-mini-review';
import TopicLinkCard from '@/components/ui/TopicLinkCard';
import { getResearchTrendCardMedia } from '@/lib/topic-card-media';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { CitationAnchorLinks, type ResearchReference } from './ResearchCitationControls';
import type { DeepDiveTocItem } from './ResearchDeepDiveToc';

export const miniReviewStyles = {
  displayTitle: `libereal-heading-balance text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium ${uiSurfaces.text}`,
  sectionTitle: `libereal-heading-balance text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium ${uiSurfaces.text}`,
  cardTitle: `libereal-heading-balance text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] font-medium ${uiSurfaces.text}`,
  body: `text-[length:var(--type-body)] leading-[var(--type-leading-body)] font-normal ${uiSurfaces.textSecondary}`,
  cardBody: `text-[length:var(--type-card-body)] leading-[1.55] font-normal ${uiSurfaces.textSecondary}`,
  meta: `text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`,
  cardMeta: `text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`,
  card: `min-w-0 rounded-[var(--brand-border-radius)] border ${uiSurfaces.border} ${uiSurfaces.bgContainer}`,
  link: `inline-flex min-h-[44px] items-center font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`,
};

export type MiniReviewArtwork = { webp: string; avif: string; alt: string };

export function MiniReviewBreadcrumb({
  groupLabel,
  sectionLabel,
  topicId,
}: {
  groupLabel: string;
  sectionLabel: string;
  topicId: string;
}) {
  return (
    <nav aria-label="面包屑导航" className={`mb-3 ${miniReviewStyles.meta}`}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
        <li><Link href="/" className={miniReviewStyles.link}>首页</Link></li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true">/</span>
          <Link href="/academic-support" className={miniReviewStyles.link}>学术支持</Link>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true">/</span>
          <Link href="/research/trends" className={miniReviewStyles.link}>研究热点</Link>
        </li>
        {[groupLabel, sectionLabel].map((label) => (
          <li key={label} className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true">/</span>
            <span>{label}</span>
          </li>
        ))}
        <li aria-current="page" className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true">/</span>
          <span className={`truncate font-mono tabular-nums ${uiSurfaces.text}`}>{topicId}</span>
        </li>
      </ol>
    </nav>
  );
}

export function MiniReviewHero({
  breadcrumb,
  topicId,
  researchWindow,
  methodCount,
  referenceCount,
  title,
  subtitle,
  overview,
  heroArtwork,
  scopeNote,
  footerNote,
}: {
  breadcrumb?: ReactNode;
  topicId: string;
  researchWindow: string;
  methodCount: number;
  referenceCount: number;
  title: string;
  subtitle?: string;
  overview: ReturnType<typeof splitOverviewParagraphs>;
  heroArtwork?: MiniReviewArtwork;
  scopeNote?: string;
  footerNote?: string;
}) {
  const { coreQuestion, reviewLine, comparisonBoundary, extraParagraphs } = overview;

  return (
    <header id="overview" tabIndex={-1} className="relative isolate scroll-mt-20 overflow-hidden border-b border-[var(--brand-color-border)] pb-10 pt-5 lg:scroll-mt-6 sm:pb-12 sm:pt-8">
      {heroArtwork ? (
        <picture className="pointer-events-none absolute right-0 top-0 h-[190px] w-[72%] select-none mix-blend-multiply [mask-image:radial-gradient(ellipse_80%_86%_at_76%_32%,black_52%,rgba(0,0,0,0.84)_74%,transparent_100%)] dark:mix-blend-screen sm:h-[280px] sm:w-[58%] md:h-[320px] md:w-[58%] lg:h-[360px] lg:w-[58%]">
          <source srcSet={heroArtwork.avif} type="image/avif" />
          <Image src={heroArtwork.webp} alt={heroArtwork.alt} fill unoptimized className="research-topic-hero-image object-cover object-right-top" />
        </picture>
      ) : null}
      <div className="relative wrap-anywhere">
        <div className="md:min-h-[250px] md:max-w-[58%] lg:min-h-[290px] lg:max-w-[56%]">
          {breadcrumb}
          <p className={`font-mono font-normal tabular-nums ${miniReviewStyles.meta}`}>
            {topicId} · {researchWindow} · {methodCount} 项研究方法 · {referenceCount} 篇文献
          </p>
          <h1 className={`mt-4 ${miniReviewStyles.displayTitle}`}>{title}</h1>
          {subtitle ? <p className={`mt-2 ${miniReviewStyles.body}`}>{subtitle}</p> : null}
          <p className={`mt-5 ${miniReviewStyles.body}`}>{coreQuestion}</p>
        </div>
        <div className="max-w-4xl">
          {reviewLine || comparisonBoundary ? (
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {[
                { label: '综述切入主线', text: reviewLine },
                { label: '比较基准与专题边界', text: comparisonBoundary },
              ].filter(({ text }) => text).map(({ label, text }) => (
                <div key={label} className="min-w-0 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]/96 p-4">
                  <h2 className={miniReviewStyles.cardTitle}>{label}</h2>
                  <p className={`mt-2 ${miniReviewStyles.cardBody}`}>{text}</p>
                </div>
              ))}
            </div>
          ) : null}
          {extraParagraphs.map((paragraph, index) => (
            <p key={index} className={`mt-4 ${miniReviewStyles.body}`}>{paragraph}</p>
          ))}
          {scopeNote ? (
            <aside aria-label="本页内容范围" className={`mt-5 border-l-2 border-[var(--brand-color-warning)] pl-3 ${miniReviewStyles.body}`}>
              {scopeNote}
            </aside>
          ) : null}
          <div className="mt-3 flex flex-wrap items-baseline gap-x-5">
            <Link href="/research/trends" className={`${miniReviewStyles.link} text-[length:var(--type-button)] hover:underline hover:underline-offset-4`}>
              ← 返回研究热点
            </Link>
            {footerNote ? <span className={`font-mono font-normal tabular-nums ${miniReviewStyles.meta}`}>{footerNote}</span> : null}
          </div>
        </div>
      </div>
    </header>
  );
}

export function MiniReviewSectionHeading({
  id,
  number,
  label,
  title,
  intro,
}: {
  id: string;
  number: string;
  label: string;
  title: string;
  intro?: string;
}) {
  return (
    <div className="max-w-3xl">
      <p className={`font-medium ${miniReviewStyles.meta}`}>
        <span className={`font-mono tabular-nums ${uiSurfaces.textInteractive}`}>{number}</span>
        {label !== title ? ` · ${label}` : null}
      </p>
      <h2 id={id} className={`mt-2 ${miniReviewStyles.sectionTitle}`}>{title}</h2>
      {intro ? <p className={`mt-3 ${miniReviewStyles.body}`}>{intro}</p> : null}
    </div>
  );
}

export function MiniReviewChapter({
  chapter,
  intro,
  children,
}: {
  chapter: DeepDiveTocItem;
  intro?: string;
  children: ReactNode;
}) {
  const headingId = `${chapter.id}-heading`;
  return (
    <section id={chapter.id} aria-labelledby={headingId} className="scroll-mt-20 border-b border-[var(--brand-color-border)] py-12 lg:scroll-mt-6 sm:py-16">
      <MiniReviewSectionHeading id={headingId} number={chapter.number} label={chapter.label} title={chapter.label} intro={intro} />
      <div className="mt-6">{children}</div>
    </section>
  );
}

export function MiniReviewComparisonTable({
  headers,
  rows,
  caption,
}: {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  caption: string;
}) {
  return (
    <>
      <div className={`hidden overflow-hidden md:block ${miniReviewStyles.card}`}>
        <table className={`w-full table-fixed text-left wrap-anywhere ${miniReviewStyles.cardBody}`}>
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)]">
            <tr>
              {headers.map((header) => (
                <th key={header} scope="col" className={`px-3 py-2.5 font-medium ${uiSurfaces.text}`}>{header}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--brand-color-border)]">
            {rows.map(([title, ...cells], rowIndex) => (
              <tr key={rowIndex}>
                <th scope="row" className={`px-3 py-3 align-top font-medium ${uiSurfaces.text}`}>{title}</th>
                {cells.map((cell, index) => <td key={index} className="px-3 py-3 align-top">{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label={caption} className="grid gap-3 md:hidden">
        {rows.map(([title, ...cells], rowIndex) => (
          <li key={rowIndex} className={`p-4 wrap-anywhere ${miniReviewStyles.card}`}>
            <h3 className={miniReviewStyles.cardTitle}>{title}</h3>
            <dl className="mt-3 space-y-3">
              {cells.map((cell, index) => (
                <MiniReviewField key={index} label={headers[index + 1]}>{cell}</MiniReviewField>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

type MethodOverview = { title: string; category: string; answers: string; limitations: string };

export function MethodOverviewTable({ methods }: { methods: readonly MethodOverview[] }) {
  if (methods.length === 0) return null;

  return (
    <MiniReviewComparisonTable
      caption="研究技术与方法学比较"
      headers={['技术与方法', '测量对象', '适用研究问题', '主要局限']}
      rows={methods.map(({ title, category, answers, limitations }) => [title, category, answers, limitations])}
    />
  );
}

export function MiniReviewField({ label, children, boundary = false }: { label: string; children: ReactNode; boundary?: boolean }) {
  return (
    <div className={boundary ? 'border-l-2 border-[var(--brand-color-warning)] pl-3' : undefined}>
      <dt className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text}`}>{label}</dt>
      <dd className={`mt-1 ${miniReviewStyles.cardBody}`}>{children}</dd>
    </div>
  );
}

export function MiniReviewSourceCitations({
  sourceIds,
  referenceById,
}: {
  sourceIds: readonly string[];
  referenceById: ReadonlyMap<string, ResearchReference>;
}) {
  const references = [...new Set(sourceIds)].flatMap((id) => {
    const reference = referenceById.get(id);
    return reference ? [{ id, number: reference.number, title: reference.title }] : [];
  }).sort((left, right) => left.number - right.number);

  return <CitationAnchorLinks references={references} />;
}

export function MiniReviewDisclosure({
  id,
  number,
  title,
  label,
  summary,
  open,
  children,
}: {
  id?: string;
  number: number;
  title: string;
  label?: string;
  summary?: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} open={open} className={`group scroll-mt-20 lg:scroll-mt-6 ${miniReviewStyles.card}`}>
      <summary className={`flex min-h-[44px] cursor-pointer list-none items-start justify-between gap-3 rounded-[var(--brand-border-radius)] p-4 marker:hidden ${uiSurfaces.focusRing}`}>
        <span className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 wrap-anywhere">
          <span className={`font-mono text-[length:var(--type-card-meta)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>{String(number).padStart(2, '0')}</span>
          <span>
            <span className={`block ${miniReviewStyles.cardTitle}`}>{title}</span>
            {label ? <span className={`mt-1 block font-medium ${miniReviewStyles.cardMeta}`}>{label}</span> : null}
            {summary ? <span className={`mt-2 block ${miniReviewStyles.cardBody}`}>{summary}</span> : null}
          </span>
        </span>
        <span className={`shrink-0 text-[length:var(--type-card-title)] leading-none ${uiSurfaces.textSecondary}`} aria-hidden="true">
          <span className="group-open:hidden">+</span>
          <span className="hidden group-open:inline">−</span>
        </span>
      </summary>
      <div className="mx-4 border-t border-[var(--brand-color-border)] pt-4 pb-3 wrap-anywhere">{children}</div>
    </details>
  );
}

export type MiniReviewMethod = MethodOverview & {
  id: string;
  number: number;
  summary?: string;
  principle: string;
  sampleDesign: string;
  workflow?: string;
  qualityControl?: string;
  resultInterpretation?: string;
  sourceIds: readonly string[];
};

export function MiniReviewMethodDetails({
  methods,
  referenceById,
}: {
  methods: readonly MiniReviewMethod[];
  referenceById: ReadonlyMap<string, ResearchReference>;
}) {
  return (
    <div className="mt-5 space-y-3">
      {methods.map((method, index) => (
        <MiniReviewDisclosure key={method.id} number={method.number} title={method.title} label={method.category} summary={method.summary} open={index === 0}>
          <dl className="grid gap-4 sm:grid-cols-2">
            <MiniReviewField label="测量原理">{method.principle}</MiniReviewField>
            <MiniReviewField label="适用研究问题">{method.answers}</MiniReviewField>
            <MiniReviewField label="样本与实验设计">{method.sampleDesign}</MiniReviewField>
            {method.workflow ? <MiniReviewField label="实验与分析流程">{method.workflow}</MiniReviewField> : null}
            {method.qualityControl ? <MiniReviewField label="质控与独立确认">{method.qualityControl}</MiniReviewField> : null}
            {method.resultInterpretation ? <MiniReviewField label="证据推断边界">{method.resultInterpretation}</MiniReviewField> : null}
            <MiniReviewField label="局限性与注意事项" boundary>{method.limitations}</MiniReviewField>
          </dl>
          <MiniReviewSourceCitations sourceIds={method.sourceIds} referenceById={referenceById} />
        </MiniReviewDisclosure>
      ))}
    </div>
  );
}

export function MiniReviewScope({ children }: { children: ReactNode }) {
  return (
    <aside aria-label="科研参考范围" className={`border-l-2 border-[var(--brand-color-warning)] pl-4 ${miniReviewStyles.body}`}>
      <p>{children}</p>
      <p className={`mt-2 ${miniReviewStyles.meta}`}>如有建议或发现错误，欢迎来函至 support@libereal.cn</p>
    </aside>
  );
}

export function RelatedTopicsStrip({ topics }: { topics: ReturnType<typeof getRelatedResearchTopics> }) {
  if (topics.length === 0) return null;

  return (
    <section className="mt-10" aria-labelledby="related-topics-heading">
      <h2 id="related-topics-heading" className={miniReviewStyles.sectionTitle}>延伸阅读：同方向与关联专题</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {topics.map((item) => (
          <li key={item.id} className="min-w-0">
            <TopicLinkCard
              href={item.href}
              variant="standard"
              showAccentDot
              media={getResearchTrendCardMedia(item.id)}
              eyebrow={<span className="font-mono">{item.id} · {item.sectionLabel}</span>}
              title={<span className="wrap-anywhere">{item.label}</span>}
              ctaLabel={item.relationHint}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
