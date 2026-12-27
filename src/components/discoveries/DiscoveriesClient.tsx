'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, BookOpenText, RefreshCw } from 'lucide-react';
import {
  DISCOVERY_JOURNALS,
  type DiscoveryItem,
  type DiscoveryJournalId,
} from '@/data/discoveries';
import { uiSurfaces } from '@/lib/ui-surfaces';

type JournalFilter = 'all' | DiscoveryJournalId;

type DiscoveriesResponse = {
  discoveries?: DiscoveryItem[];
  updatedAt?: string;
};

const journalById = new Map(DISCOVERY_JOURNALS.map(journal => [journal.id, journal]));
const NANJING_JOURNALS = DISCOVERY_JOURNALS.filter(journal => journal.region === 'nanjing');
const ANHUI_JOURNALS = DISCOVERY_JOURNALS.filter(journal => journal.region === 'anhui');
const ALL_VIEW_BATCH_SIZE = 24;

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
  const [visibleCount, setVisibleCount] = useState(ALL_VIEW_BATCH_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [requestId, setRequestId] = useState(0);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    fetch('/api/discoveries?limit=80', { signal: controller.signal })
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
      className={`min-h-[44px] shrink-0 rounded-brand px-4 py-2.5 text-left transition-colors lg:w-full ${uiSurfaces.focusRing} ${
        filter === journal.id
          ? 'border border-[var(--brand-color-primary)] border-l-2 bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
          : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-border-hover)] hover:text-[var(--brand-color-text)]`
      }`}
    >
      <span className="block text-[length:var(--type-button)] font-medium">{journal.shortName}</span>
      <span className={`mt-0.5 hidden truncate text-[length:var(--type-meta)] leading-5 lg:block ${uiSurfaces.mutedText}`}>
        {journal.nameZh}
      </span>
    </button>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
      <aside className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pr-1">
        <div className="flex gap-2 overflow-x-auto pb-2 lg:block lg:space-y-4 lg:pb-0" aria-label="期刊筛选">
          <button
            type="button"
            onClick={() => handleSelectFilter('all')}
            aria-pressed={filter === 'all'}
            className={`min-h-[44px] shrink-0 rounded-brand px-4 py-2.5 text-left transition-colors lg:w-full ${uiSurfaces.focusRing} ${
              filter === 'all'
                ? 'border border-[var(--brand-color-primary)] border-l-2 bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-border-hover)] hover:text-[var(--brand-color-text)]`
            }`}
          >
            <span className="block text-[length:var(--type-button)] font-medium">全部期刊</span>
          </button>

          <div className="contents lg:block lg:space-y-1">
            <p className={`hidden px-1 text-[length:var(--type-meta)] font-medium lg:block ${uiSurfaces.textSecondary}`}>
              南京高校
            </p>
            {NANJING_JOURNALS.map(renderFilterButton)}
          </div>

          <div className="contents lg:block lg:space-y-1">
            <p className={`hidden px-1 text-[length:var(--type-meta)] font-medium lg:block ${uiSurfaces.textSecondary}`}>
              安徽高校
            </p>
            {ANHUI_JOURNALS.map(renderFilterButton)}
          </div>
        </div>
      </aside>

      <section className="min-w-0" aria-live="polite">
        {activeJournal ? (
          <div className={`mb-4 rounded-brand-lg border-l-2 border-l-[var(--brand-color-primary)] px-5 py-4 sm:px-6 sm:py-5 ${uiSurfaces.panel}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                  {activeJournal.city} · {activeJournal.institution}
                </p>
                <h2 className={`mt-1 libereal-heading-balance text-[length:var(--type-card-title)] font-medium leading-snug ${uiSurfaces.titleText}`}>
                  {activeJournal.name}
                </h2>
                <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  《{activeJournal.nameZh}》
                </p>
              </div>
              <a
                href={activeJournal.homepageUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 self-start text-[length:var(--type-button)] font-medium transition-colors sm:self-auto ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                期刊主页
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            </div>
            <p className={`mt-2.5 text-[length:var(--type-card-body)] leading-6 ${uiSurfaces.mutedText}`}>
              {activeJournal.description}
            </p>
            <p className={`mt-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
              核心方向：{activeJournal.focus}
            </p>
          </div>
        ) : (
          <div className="mb-5">
            <h2 className={`mb-3 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
              收录期刊简介
            </h2>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {DISCOVERY_JOURNALS.map(journal => (
                <button
                  key={journal.id}
                  type="button"
                  onClick={() => handleSelectFilter(journal.id)}
                  className={`min-h-[44px] rounded-brand-lg p-3.5 text-left transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
                >
                  <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                    {journal.shortName}
                    <span className={`font-normal ${uiSurfaces.textSecondary}`}> · {journal.city}</span>
                  </p>
                  <p className={`mt-1 truncate text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText}`}>
                    {journal.nameZh}
                  </p>
                  <p className={`mt-0.5 truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                    {journal.institution}
                  </p>
                  <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-meta)] leading-5 ${uiSurfaces.mutedText}`}>
                    {journal.description}
                  </p>
                </button>
              ))}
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
