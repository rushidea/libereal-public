'use client';

import { ScrollRail } from '@/components/ui/ScrollRail';
import { EmptyState } from '@/components/ui/EmptyState';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  researchTrendDeepDiveHrefById,
  type ResearchTrendsSnapshot,
} from '@/data/knowledge/research-trends';
import { uiSurfaces } from '@/lib/ui-surfaces';

const ALL_CATEGORIES = 'all';

export default function ResearchTrendsExplorer({ snapshot }: { snapshot: ResearchTrendsSnapshot }) {
  const [categoryId, setCategoryId] = useState(ALL_CATEGORIES);
  const [query, setQuery] = useState('');

  const categoryById = useMemo(
    () => new Map(snapshot.categories.map((category) => [category.id, category])),
    [snapshot.categories],
  );
  const visibleHotspots = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return snapshot.hotspots.filter((hotspot) => {
      if (categoryId !== ALL_CATEGORIES && hotspot.categoryId !== categoryId) return false;
      if (!normalizedQuery) return true;
      return [hotspot.nameZh, hotspot.nameEn, hotspot.summary, hotspot.trendSignal]
        .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
    });
  }, [categoryId, query, snapshot.hotspots]);

  return (
    <section className="border-t border-[var(--brand-color-border)] py-12 sm:py-16" aria-labelledby="trend-explorer-heading">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[11px] tracking-[0.15em] text-[var(--brand-color-text-secondary)]">研究方向</p>
          <h2 id="trend-explorer-heading" className="text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] mt-3 text-[var(--brand-color-text)] ">
            研究热点目录
          </h2>
        </div>
        <label className="block w-full sm:max-w-sm">
          <span className="sr-only">搜索研究热点</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索研究方向或关键词"
            className={`h-11 w-full rounded-md border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-input)] px-4 text-[length:var(--type-body)] text-[var(--brand-color-text)] outline-none placeholder:text-[var(--brand-color-text-placeholder-readable)] focus:border-[var(--brand-color-primary)] focus:ring-2 focus:ring-[var(--brand-color-focus-ring-readable)]/15 ${uiSurfaces.focusRing}`}
          />
        </label>
      </div>

      <ScrollRail label="按研究类别筛选" edgeFade className="mt-7 px-8! pb-2">
        <button
          type="button"
          onClick={() => setCategoryId(ALL_CATEGORIES)}
          aria-pressed={categoryId === ALL_CATEGORIES}
            className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-[var(--brand-border-radius-sm)] border px-3.5 py-2 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
            categoryId === ALL_CATEGORIES
              ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
              : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary-border-hover)]'
          }`}
        >
          全部
        </button>
        {snapshot.categories.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => setCategoryId(category.id)}
            aria-pressed={categoryId === category.id}
            className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-[var(--brand-border-radius-sm)] border px-3.5 py-2 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
            categoryId === category.id
                ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-primary-border-hover)]'
          }`}
        >
            {category.nameZh}
          </button>
        ))}
      </ScrollRail>

      {visibleHotspots.length > 0 ? (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {visibleHotspots.map((hotspot) => {
            const category = categoryById.get(hotspot.categoryId);
            const deepDiveHref = researchTrendDeepDiveHrefById[hotspot.id];
            return (
              <article key={hotspot.id} className="flex flex-col rounded-lg border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-5 sm:p-6">
                <p className={`text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>{hotspot.id}</p>
                <h3 className="mt-5 text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{hotspot.nameZh}</h3>
                <p className="mt-1 text-[length:var(--type-meta)] leading-5 text-[var(--brand-color-text-secondary)]">{hotspot.nameEn}</p>
                <p className="mt-4 text-[length:var(--type-body)] leading-7 text-[var(--brand-color-text-secondary)]">{hotspot.summary}</p>
                <div className="mt-5 border-l-2 border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-4 py-3">
                  <p className="text-[11px] font-medium tracking-[0.08em] text-[var(--brand-color-success-text)]">近年进展</p>
                  <p className="mt-1.5 text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)]">{hotspot.trendSignal}</p>
                </div>
                <div className="mt-5 border-t border-[var(--brand-color-border)] pt-4">
                  <p className="text-[length:var(--type-meta)] leading-5 text-[var(--brand-color-text-secondary)]">所属类别：{category?.nameZh}</p>
                  {deepDiveHref ? (
                    <Link
                      href={deepDiveHref}
                      className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} mt-2 inline-flex min-h-[44px] items-center`}
                    >
                      阅读专题
                    </Link>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          className={`mt-5 ${uiSurfaces.panel}`}
          title="没有符合条件的研究方向"
          primaryAction={{
            label: '清除筛选',
            onClick: () => {
              setQuery('');
              setCategoryId(ALL_CATEGORIES);
            },
          }}
        />
      )}
    </section>
  );
}
