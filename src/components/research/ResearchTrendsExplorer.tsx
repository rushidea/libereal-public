'use client';

import { ScrollRail } from '@/components/ui/ScrollRail';
import { EmptyState } from '@/components/ui/EmptyState';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ResearchTrendsSnapshot } from '@/data/knowledge/research-trends';
import {
  researchTrendHrefById,
  researchTrendNavigation,
  type ResearchTrendNavGroup,
} from '@/data/research-trends-navigation';
import LivePhotoMedia from '@/components/ui/LivePhotoMedia';
import { getResearchTrendCardMedia } from '@/lib/topic-card-media';
import { uiSurfaces } from '@/lib/ui-surfaces';

type TopicMetrics = { sectionCount: number; methodCount: number; referenceCount: number };

function FilterTab({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-controls="research-trend-results"
      onClick={onClick}
      className={`min-h-[44px] shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-2 text-left text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
        selected
          ? 'border-[var(--brand-color-primary)] text-[var(--brand-color-text-interactive)]'
          : 'border-transparent text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-border)] hover:text-[var(--brand-color-text)]'
      }`}
    >
      {label}
    </button>
  );
}

export default function ResearchTrendsExplorer({
  snapshot,
  navigation = researchTrendNavigation,
  metricsByTopicId,
}: {
  snapshot: ResearchTrendsSnapshot;
  navigation?: ResearchTrendNavGroup[];
  metricsByTopicId?: Record<string, TopicMetrics>;
}) {
  const [groupId, setGroupId] = useState<string>();
  const [sectionId, setSectionId] = useState<string>();
  const [query, setQuery] = useState('');
  const activeGroup = navigation.find((group) => group.id === groupId);
  const activeSection = activeGroup?.sections.find((section) => section.id === sectionId);
  const categoryNameById = useMemo(
    () => new Map(snapshot.categories.map((category) => [category.id, category.nameZh])),
    [snapshot.categories],
  );
  const navTopicById = useMemo(
    () => new Map(navigation.flatMap((group) =>
      group.sections.flatMap((section) => section.topics.map((topic) => [topic.id, {
        href: topic.href,
        groupId: group.id,
        groupLabel: group.label,
        sectionId: section.id,
        sectionLabel: section.label,
      }] as const)),
    )),
    [navigation],
  );

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleHotspots = snapshot.hotspots.filter((hotspot) => {
    const navTopic = navTopicById.get(hotspot.id);
    if (activeGroup && navTopic?.groupId !== activeGroup.id) return false;
    if (activeSection && navTopic?.sectionId !== activeSection.id) return false;
    if (!normalizedQuery) return true;

    return [
      hotspot.id, hotspot.nameZh, hotspot.nameEn, hotspot.summary, hotspot.trendSignal,
      navTopic?.groupLabel, navTopic?.sectionLabel, categoryNameById.get(hotspot.categoryId),
    ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery));
  });

  function selectGroup(nextGroupId?: string) {
    if (nextGroupId === groupId) return;
    setGroupId(nextGroupId);
    setSectionId(undefined);
  }

  return (
    <section className="border-t border-[var(--brand-color-border)] py-12 sm:py-16" aria-labelledby="trend-explorer-heading">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <h2 id="trend-explorer-heading" className={`libereal-heading-balance text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium ${uiSurfaces.text}`}>
          研究热点目录
        </h2>
        <label className="block w-full sm:max-w-sm">
          <span className="sr-only">搜索研究热点</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索研究方向或关键词"
            className={`min-h-[44px] w-full px-3.5 text-[length:var(--type-body)] font-normal ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
          />
        </label>
      </div>

      <ScrollRail label="研究领域" edgeFade className="mt-5 gap-x-2 border-b border-[var(--brand-color-border)]">
        <FilterTab label="全部" selected={!activeGroup} onClick={() => selectGroup()} />
        {navigation.map((group) => (
          <FilterTab key={group.id} label={group.label} selected={activeGroup?.id === group.id} onClick={() => selectGroup(group.id)} />
        ))}
      </ScrollRail>

      {activeGroup && activeGroup.sections.length > 1 ? (
        <ScrollRail label="细分方向" edgeFade className="mt-2 items-center gap-x-2">
          <span aria-hidden="true" className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>细分方向</span>
          <FilterTab label="全部方向" selected={!activeSection} onClick={() => setSectionId(undefined)} />
          {activeGroup.sections.map((section) => (
            <FilterTab key={section.id} label={section.label} selected={activeSection?.id === section.id} onClick={() => setSectionId(section.id)} />
          ))}
        </ScrollRail>
      ) : null}

      <div id="research-trend-results" className="mt-5">
        {visibleHotspots.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleHotspots.map((hotspot) => {
              const navTopic = navTopicById.get(hotspot.id);
              const sectionLabel = navTopic?.sectionLabel ?? categoryNameById.get(hotspot.categoryId);
              const deepDiveHref = navTopic?.href ?? researchTrendHrefById[hotspot.id];
              const metrics = metricsByTopicId?.[hotspot.id];
              const cardMedia = getResearchTrendCardMedia(hotspot.id);

              return (
                <article key={hotspot.id} className={`libereal-topic-card group relative isolate flex min-w-0 flex-col overflow-hidden rounded-[var(--brand-border-radius)] border p-4 pb-2 wrap-anywhere sm:p-5 sm:pb-3 ${uiSurfaces.border} ${uiSurfaces.bgContainer}`}>
                  {cardMedia ? (
                    <div
                      aria-hidden="true"
                      className="libereal-live-mask-standard pointer-events-none absolute inset-y-0 right-0 z-0 select-none overflow-hidden"
                    >
                      <LivePhotoMedia
                        staticSrc={cardMedia.staticSrc}
                        liveSrc={cardMedia.liveSrc}
                        tone={cardMedia.tone}
                        className="h-full w-full"
                      />
                    </div>
                  ) : null}
                  <p className={`relative z-10 flex items-center gap-1.5 font-mono text-[length:var(--type-card-meta)] font-normal tabular-nums ${uiSurfaces.textSecondary}`}>
                    {cardMedia?.accentColor ? (
                      <span
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: cardMedia.accentColor }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>{hotspot.id}{sectionLabel ? ` · ${sectionLabel}` : ''}</span>
                  </p>
                  <h3 className={`relative z-10 libereal-heading-balance mt-2 max-w-[82%] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] font-medium ${uiSurfaces.text}`}>
                    {hotspot.nameZh}
                  </h3>
                  <p lang="en" className={`relative z-10 mt-1 max-w-[82%] text-[length:var(--type-card-meta)] font-normal leading-[1.4] ${uiSurfaces.textSecondary}`}>{hotspot.nameEn}</p>
                  <div className={`relative z-10 mt-3 mb-4 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>
                    <p>{hotspot.summary}</p>
                    <div className="mt-2 border-l-2 border-[var(--brand-color-primary)] pl-3">
                      <p className={`font-medium ${uiSurfaces.text}`}>近年进展</p>
                      <p>{hotspot.trendSignal}</p>
                    </div>
                  </div>
                  {metrics || deepDiveHref ? (
                    <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-x-3 border-t border-[var(--brand-color-border)] pt-1">
                      {metrics ? (
                        <p className={`py-1 text-[length:var(--type-card-meta)] font-normal tabular-nums ${uiSurfaces.textSecondary}`}>
                          {metrics.sectionCount} 项议题 · {metrics.methodCount} 项技术 · {metrics.referenceCount} 篇文献
                        </p>
                      ) : null}
                      {deepDiveHref ? (
                        <Link
                          href={deepDiveHref}
                          aria-label={`阅读专题：${hotspot.nameZh}`}
                          className={`ml-auto inline-flex min-h-[44px] items-center text-[length:var(--type-card-button)] font-medium hover:underline hover:underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                        >
                          阅读专题 →
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title="没有符合条件的研究方向"
            className={uiSurfaces.panel}
            primaryAction={{ label: '清除筛选', onClick: () => { setQuery(''); selectGroup(); } }}
          />
        )}
      </div>
    </section>
  );
}
