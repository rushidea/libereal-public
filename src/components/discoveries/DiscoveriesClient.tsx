'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, BookOpenText, Minus, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import {
  DISCOVERY_JOURNALS,
  DISCOVERY_REGIONS,
  type DiscoveryItem,
  type DiscoveryJournal,
  type DiscoveryJournalId,
  type DiscoveryJournalRegion,
  type ImpactFactorPoint,
} from '@/data/discoveries';
import { uiSurfaces } from '@/lib/ui-surfaces';

type JournalFilter = 'all' | DiscoveryJournalId;
type RegionFilter = 'all' | DiscoveryJournalRegion;

type DiscoveriesResponse = {
  discoveries?: DiscoveryItem[];
  updatedAt?: string;
};

const journalById = new Map<DiscoveryJournalId, DiscoveryJournal>(
  DISCOVERY_JOURNALS.map(journal => [journal.id, journal]),
);
const ALL_VIEW_BATCH_SIZE = 24;

function latestImpactFactor(history: ReadonlyArray<ImpactFactorPoint>): ImpactFactorPoint | undefined {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].value !== null) return history[index];
  }
  return undefined;
}

function ImpactFactorTrend({
  history,
  note,
}: {
  history: ReadonlyArray<ImpactFactorPoint>;
  note?: string;
}) {
  const valid = history.filter((point): point is { year: 2023 | 2024 | 2025; value: number } => point.value !== null);
  if (valid.length === 0) {
    return (
      <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
        影响因子：{note ?? '暂未收录 JCR IF'}
      </p>
    );
  }

  const first = valid[0].value;
  const last = valid[valid.length - 1].value;
  const trendDirection = valid.length < 2 ? 'flat' : last > first ? 'up' : last < first ? 'down' : 'flat';
  const minVal = Math.min(...valid.map(point => point.value));
  const maxVal = Math.max(...valid.map(point => point.value));
  const span = maxVal - minVal;
  const coords = valid.map((point, index) => {
    const x = valid.length === 1 ? 28 : 5 + (index / (valid.length - 1)) * 46;
    const y = span === 0 ? 10 : 16 - ((point.value - minVal) / span) * 12;
    return { x, y, point };
  });

  const TrendIcon = trendDirection === 'up' ? TrendingUp : trendDirection === 'down' ? TrendingDown : Minus;

  return (
    <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
      <span className="inline-flex items-center gap-1">
        近三年 IF
        <TrendIcon
          size={14}
          aria-hidden="true"
          className={trendDirection === 'up' ? 'text-[var(--brand-color-primary)]' : uiSurfaces.textSecondary}
        />
      </span>
      <svg width={56} height={20} viewBox="0 0 56 20" aria-hidden="true" className="shrink-0 overflow-visible">
        {coords.length >= 2 ? (
          <polyline
            points={coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--brand-color-primary)"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <line x1={6} y1={10} x2={50} y2={10} stroke="var(--brand-color-border)" strokeWidth={1} strokeDasharray="2 2" />
        )}
        {coords.map(c => (
          <circle
            key={c.point.year}
            cx={c.x}
            cy={c.y}
            r={2.5}
            fill="var(--brand-color-primary)"
          />
        ))}
      </svg>
      <span className="font-mono tabular-nums">
        {valid.map((point, index) => {
          const isLatest = index === valid.length - 1;
          return (
            <span key={point.year}>
              {index > 0 ? <span className="mx-1.5 opacity-50">·</span> : null}
              <span className={isLatest ? `font-medium ${uiSurfaces.titleText}` : undefined}>
                {point.year} {point.value.toFixed(1)}
              </span>
            </span>
          );
        })}
      </span>
    </div>
  );
}

function formatJournalDisplayName(journal: DiscoveryJournal): string {
  return journal.shortName.toLowerCase() === journal.name.toLowerCase()
    ? journal.name
    : `${journal.name} (${journal.shortName})`;
}

function JournalCover({ journal }: { journal: DiscoveryJournal }) {
  const candidates = [journal.coverUrl, journal.coverFallbackUrl].filter((url): url is string => Boolean(url));
  const [attemptIndex, setAttemptIndex] = useState(0);
  const currentUrl = candidates[attemptIndex];
  const useContain = Boolean(currentUrl) && (attemptIndex > 0 || journal.coverFit === 'contain');

  return (
    <a
      href={journal.homepageUrl}
      target="_blank"
      rel="noreferrer"
      title={`前往 ${journal.name} 官网查看当期封面`}
      className={`group/cover relative block aspect-[3/4] w-24 shrink-0 self-start overflow-hidden rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] sm:w-28 ${uiSurfaces.focusRing}`}
    >
      {currentUrl ? (
        useContain ? (
          <div className="flex h-full w-full flex-col justify-between bg-white p-2 dark:bg-slate-900">
            <span className={`text-[10px] font-medium leading-tight tracking-wide ${uiSurfaces.textInteractive}`}>
              {journal.shortName}
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={currentUrl}
              alt={`${journal.name} 期刊封面`}
              loading="eager"
              referrerPolicy="no-referrer"
              onError={() => setAttemptIndex(index => index + 1)}
              className="my-auto w-full rounded-sm object-contain transition-transform duration-300 motion-safe:group-hover/cover:scale-[1.03]"
            />
            <span className="font-mono text-[9px] tabular-nums text-[var(--brand-color-text-secondary)]">
              {journal.issn}
            </span>
          </div>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={currentUrl}
            alt={`${journal.name} 当期封面`}
            loading="eager"
            referrerPolicy="no-referrer"
            onError={() => setAttemptIndex(index => index + 1)}
            className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover/cover:scale-[1.03]"
          />
        )
      ) : (
        <div className="flex h-full w-full flex-col justify-between border-t-2 border-t-[var(--brand-color-primary)] p-2.5">
          <span className={`text-[10px] font-medium tracking-wide ${uiSurfaces.textInteractive}`}>
            {journal.shortName}
          </span>
          <div className="min-w-0">
            <p className={`line-clamp-3 text-[11px] font-medium leading-snug ${uiSurfaces.titleText}`}>
              {journal.name}
            </p>
            <p className={`mt-1 line-clamp-2 text-[10px] leading-tight ${uiSurfaces.textSecondary}`}>
              {journal.nameZh}
            </p>
          </div>
          <span className={`font-mono text-[9px] tabular-nums ${uiSurfaces.textSecondary}`}>
            ISSN {journal.issn}
          </span>
        </div>
      )}
    </a>
  );
}

function publicationDetails(item: DiscoveryItem): string {
  return [
    item.volume ? `Vol. ${item.volume}` : '',
    item.issue ? `No. ${item.issue}` : '',
    item.pages ? `pp. ${item.pages}` : '',
  ].filter(Boolean).join(' · ');
}

function authorsLabel(authors: string[]): string {
  if (authors.length === 0) return '';
  if (authors.length <= 5) return authors.join(', ');
  return `${authors.slice(0, 5).join(', ')} 等`;
}

function DiscoverySkeleton() {
  return (
    <div className="space-y-3" aria-label="发现内容加载中">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className={`animate-pulse rounded-brand-lg px-5 py-6 ${uiSurfaces.panel}`}>
          <div className={`h-3 w-24 rounded-brand-sm ${uiSurfaces.skeleton}`} />
          <div className={`mt-4 h-5 w-5/6 rounded-brand-sm ${uiSurfaces.skeleton}`} />
          <div className={`mt-3 h-4 w-3/5 rounded-brand-sm ${uiSurfaces.skeleton}`} />
        </div>
      ))}
    </div>
  );
}

export default function DiscoveriesClient({ initialJournal }: { initialJournal?: DiscoveryJournalId }) {
  const [items, setItems] = useState<DiscoveryItem[]>([]);
  const [filter, setFilter] = useState<JournalFilter>(initialJournal ?? 'all');
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [visibleCount, setVisibleCount] = useState(ALL_VIEW_BATCH_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [requestId, setRequestId] = useState(0);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    fetch('/api/discoveries?limit=180', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Discoveries returned ${response.status}`);
        return response.json() as Promise<DiscoveriesResponse>;
      })
      .then(data => setItems(Array.isArray(data.discoveries) ? data.discoveries : []))
      .catch(fetchError => {
        if ((fetchError as Error).name !== 'AbortError') setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [requestId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleSelectFilter = (next: JournalFilter) => {
    setFilter(next);
    setVisibleCount(ALL_VIEW_BATCH_SIZE);
  };

  const activeJournal = filter === 'all' ? undefined : journalById.get(filter);

  const directoryJournals = useMemo(
    () => regionFilter === 'all'
      ? DISCOVERY_JOURNALS
      : DISCOVERY_JOURNALS.filter(journal => journal.region === regionFilter),
    [regionFilter]
  );

  const visibleItems = useMemo(
    () => filter === 'all' ? items : items.filter(item => item.journalId === filter),
    [filter, items]
  );

  const displayedItems = useMemo(
    () => filter === 'all' ? visibleItems.slice(0, visibleCount) : visibleItems,
    [filter, visibleCount, visibleItems]
  );

  const renderFilterButton = (journal: (typeof DISCOVERY_JOURNALS)[number]) => (
    <button
      key={journal.id}
      type="button"
      onClick={() => handleSelectFilter(journal.id)}
      aria-pressed={filter === journal.id}
      className={`min-h-[44px] shrink-0 rounded-brand px-3.5 py-2 text-left transition-colors lg:w-full ${uiSurfaces.focusRing} ${
        filter === journal.id
          ? 'border border-[var(--brand-color-primary)] border-l-2 bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
          : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-border-hover)] hover:text-[var(--brand-color-text)]`
      }`}
    >
      <span className="block whitespace-nowrap text-[length:var(--type-meta)] font-medium leading-snug lg:whitespace-normal lg:text-[length:var(--type-card-body)]">
        {formatJournalDisplayName(journal)}
      </span>
      <span className={`mt-0.5 hidden truncate text-[length:var(--type-card-meta)] leading-4 lg:block ${uiSurfaces.mutedText}`}>
        {journal.nameZh}
      </span>
    </button>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[18.5rem_minmax(0,1fr)] lg:items-start">
      <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1">
        <div className="flex gap-2 overflow-x-auto pb-2 lg:block lg:space-y-4 lg:pb-0" aria-label="期刊筛选">
          <button
            type="button"
            onClick={() => handleSelectFilter('all')}
            aria-pressed={filter === 'all'}
            className={`min-h-[44px] shrink-0 rounded-brand px-3.5 py-2 text-left transition-colors lg:w-full ${uiSurfaces.focusRing} ${
              filter === 'all'
                ? 'border border-[var(--brand-color-primary)] border-l-2 bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-border-hover)] hover:text-[var(--brand-color-text)]`
            }`}
          >
            <span className="block text-[length:var(--type-button)] font-medium">全部期刊</span>
          </button>

          {DISCOVERY_REGIONS.map(region => (
            <div key={region.id} className="contents lg:block lg:space-y-1">
              <p className={`hidden px-1 text-[length:var(--type-meta)] font-medium lg:block ${uiSurfaces.textSecondary}`}>
                {region.label}
              </p>
              {DISCOVERY_JOURNALS.filter(journal => journal.region === region.id).map(renderFilterButton)}
            </div>
          ))}
        </div>
      </aside>

      <section className="min-w-0" aria-live="polite">
        {activeJournal ? (
          <div className={`mb-4 rounded-brand-lg border-l-2 border-l-[var(--brand-color-primary)] px-5 py-4 sm:px-6 sm:py-5 ${uiSurfaces.panel}`}>
            <div className="flex items-start justify-between gap-4 sm:gap-5">
              <div className="min-w-0 flex-1">
                <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                  {activeJournal.city} · {activeJournal.institution}
                </p>
                <h2 className={`mt-1 libereal-heading-balance text-[length:var(--type-card-title)] font-medium leading-snug ${uiSurfaces.titleText}`}>
                  {activeJournal.name}
                </h2>
                <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  《{activeJournal.nameZh}》 · ISSN <span className="font-mono tabular-nums">{activeJournal.issn}</span>
                </p>
                <p className={`mt-2.5 text-[length:var(--type-card-body)] leading-6 ${uiSurfaces.mutedText}`}>
                  {activeJournal.description}
                </p>
                <div className={`mt-3 space-y-1.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  <p>现任主编：{activeJournal.editorInChief}</p>
                  <p>核心方向：{activeJournal.focus}</p>
                  <ImpactFactorTrend
                    history={activeJournal.impactFactorHistory}
                    note={activeJournal.impactFactorNote}
                  />
                </div>
                <a
                  href={activeJournal.homepageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`mt-2 inline-flex min-h-[44px] items-center gap-1 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                >
                  期刊主页
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </div>
              <JournalCover key={activeJournal.id} journal={activeJournal} />
            </div>
          </div>
        ) : (
          <div className="mb-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                收录期刊简介
              </h2>
              <div className="flex flex-wrap gap-1.5" aria-label="按地区筛选期刊简介">
                <button
                  type="button"
                  onClick={() => setRegionFilter('all')}
                  aria-pressed={regionFilter === 'all'}
                  className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[32px] ${uiSurfaces.focusRing} ${
                    regionFilter === 'all'
                      ? 'bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                      : `${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)]`
                  }`}
                >
                  全部地区
                </button>
                {DISCOVERY_REGIONS.map(region => (
                  <button
                    key={region.id}
                    type="button"
                    onClick={() => setRegionFilter(region.id)}
                    aria-pressed={regionFilter === region.id}
                    className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-meta)] font-medium transition-colors sm:min-h-[32px] ${uiSurfaces.focusRing} ${
                      regionFilter === region.id
                        ? 'bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                        : `${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)]`
                    }`}
                  >
                    {region.shortLabel}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {directoryJournals.map(journal => {
                const latestIf = latestImpactFactor(journal.impactFactorHistory);
                return (
                  <button
                    key={journal.id}
                    type="button"
                    onClick={() => handleSelectFilter(journal.id)}
                    className={`min-h-[44px] rounded-brand-lg p-3.5 text-left transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-[length:var(--type-card-body)] font-medium leading-snug ${uiSurfaces.titleText}`}>
                        {formatJournalDisplayName(journal)}
                      </p>
                      {latestIf && latestIf.value !== null ? (
                        <span className={`shrink-0 pt-0.5 font-mono text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                          IF {latestIf.value.toFixed(1)}
                        </span>
                      ) : null}
                    </div>
                    <p className={`mt-1 truncate text-[length:var(--type-meta)] ${uiSurfaces.textInteractive}`}>
                      {journal.nameZh}
                      <span className={`font-normal ${uiSurfaces.textSecondary}`}> · {journal.city}</span>
                    </p>
                    <p className={`mt-0.5 truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                      {journal.institution}
                    </p>
                    <p className={`mt-0.5 truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                      主编：{journal.editorInChief}
                    </p>
                    <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-meta)] leading-5 ${uiSurfaces.mutedText}`}>
                      {journal.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {loading ? <DiscoverySkeleton /> : null}

        {!loading && error ? (
          <div className={`rounded-brand-lg p-8 text-center ${uiSurfaces.panel}`}>
            <p className={uiSurfaces.titleText}>期刊数据暂时无法读取</p>
            <button
              type="button"
              onClick={() => setRequestId(value => value + 1)}
              className={`mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-brand px-5 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
            >
              <RefreshCw size={16} aria-hidden="true" />
              重新加载
            </button>
          </div>
        ) : null}

        {!loading && !error && visibleItems.length === 0 ? (
          <div className={`rounded-brand-lg p-8 text-center ${uiSurfaces.panel}`}>
            <BookOpenText className={`mx-auto h-8 w-8 ${uiSurfaces.textSecondary}`} aria-hidden="true" />
            <p className={`mt-3 text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>当前期刊暂无可展示论文</p>
          </div>
        ) : null}

        {!loading && !error && displayedItems.length > 0 ? (
          <div className="space-y-3">
            {displayedItems.map(item => {
              const details = publicationDetails(item);
              const authors = authorsLabel(item.authors);
              const journal = journalById.get(item.journalId);
              return (
                <article key={item.id} className={`group rounded-brand-lg px-5 py-5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] sm:px-6 sm:py-6 ${uiSurfaces.panel}`}>
                  <div className="flex items-center justify-between gap-4 border-b border-[var(--surface-border)] pb-3">
                    <div className="min-w-0">
                      <p className={`truncate text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                        {journal?.shortName} · {item.articleType}
                      </p>
                    </div>
                    <time dateTime={item.publishedAt} className={`shrink-0 font-mono text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                      {item.publishedAt}
                    </time>
                  </div>

                  <h2 className={`mt-4 libereal-heading-balance text-[length:var(--type-card-title)] font-medium leading-7 sm:text-[length:var(--type-section-mobile)] sm:leading-8 ${uiSurfaces.titleText}`}>
                    {item.title}
                  </h2>
                  {item.titleEn ? (
                    <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-body)] leading-6 ${uiSurfaces.mutedText}`}>{item.titleEn}</p>
                  ) : null}
                  {item.summary ? (
                    <p className={`mt-3 line-clamp-3 max-w-3xl text-pretty text-[length:var(--type-body)] leading-6 ${uiSurfaces.mutedText}`}>{item.summary}</p>
                  ) : null}

                  <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className={`min-w-0 text-[length:var(--type-meta)] leading-5 ${uiSurfaces.textSecondary}`}>
                      {authors ? <p className="truncate">{authors}</p> : null}
                      <p className="truncate tabular-nums">{item.journal}{details ? ` · ${details}` : ''}</p>
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 self-start text-[length:var(--type-button)] font-medium transition-colors sm:self-auto ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      原文
                      <ArrowUpRight size={16} aria-hidden="true" className="motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" />
                    </a>
                  </div>
                </article>
              );
            })}
            {filter === 'all' && visibleItems.length > visibleCount ? (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount(count => count + ALL_VIEW_BATCH_SIZE)}
                  className={`inline-flex min-h-[44px] items-center justify-center rounded-brand px-6 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  展开更多论文
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
