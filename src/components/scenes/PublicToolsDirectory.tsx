'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ExternalLink, Search, Wrench, X } from 'lucide-react';
import {
  getUniquePublicTools,
  groupPublicTools,
  TOOL_LAYOUT_GROUPS,
  type PublicToolItem,
  type ToolGroupId,
} from '@/lib/public-tools';
import { getToolFaviconSrc } from '@/lib/tool-favicon';
import { uiSurfaces } from '@/lib/ui-surfaces';

type GroupFilter = 'all' | ToolGroupId;

function isExternalHref(href: string) {
  return href.startsWith('http://') || href.startsWith('https://');
}

function ToolCard({ tool }: { tool: PublicToolItem }) {
  const external = isExternalHref(tool.href);
  const iconSrc = getToolFaviconSrc(tool.href, tool.iconUrl);
  const metaParts = [tool.category];
  if (tool.licenseLabel) metaParts.push(tool.licenseLabel);
  if (tool.accessNote) metaParts.push(tool.accessNote);

  const cardClass =
    'group block min-w-0 rounded-xl border border-slate-200/90 bg-white/88 p-3.5 shadow-sm transition hover:border-brand-100 hover:bg-white hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-slate-300/65 dark:bg-slate-100/58 dark:hover:border-slate-400/70 dark:hover:bg-slate-50/85';

  const cardBody = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-300/60 dark:bg-white/92">
            {iconSrc ? (
              <span
                aria-hidden="true"
                className="block h-5 w-5 bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: `url("${iconSrc}")` }}
              />
            ) : (
              <Wrench className="h-4 w-4 text-brand-500" />
            )}
          </span>
          <span className="min-w-0 break-words">
            <span className={`block whitespace-normal break-words text-[13px] font-medium leading-[1.35] ${uiSurfaces.titleText}`}>
              {tool.label}
            </span>
            <span className={`mt-1 block whitespace-normal break-words text-[12px] leading-[1.55] ${uiSurfaces.mutedText}`}>
              {tool.description}
            </span>
          </span>
        </div>
        {external ? (
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-slate-400 transition group-hover:text-brand-600 dark:text-slate-500" />
        ) : (
          <ArrowRight className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-slate-400 transition group-hover:text-brand-600 dark:text-slate-500" />
        )}
      </div>
      <div className={`mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-[1.4] ${uiSurfaces.mutedText}`}>
        <span>{metaParts.join(' · ')}</span>
      </div>
    </>
  );

  if (external) {
    return (
      <a href={tool.href} target="_blank" rel="noreferrer noopener" className={cardClass}>
        {cardBody}
      </a>
    );
  }

  return (
    <Link href={tool.href} className={cardClass}>
      {cardBody}
    </Link>
  );
}

function balanceToolColumns<T extends { items: PublicToolItem[] }>(groups: T[]): [T[], T[]] {
  const columns: [T[], T[]] = [[], []];
  const estimatedHeights: [number, number] = [0, 0];

  for (const group of groups) {
    const target = estimatedHeights[0] <= estimatedHeights[1] ? 0 : 1;
    columns[target].push(group);
    estimatedHeights[target] += Math.ceil(group.items.length / 2) + 1;
  }

  return columns;
}

export default function PublicToolsDirectory() {
  const allTools = useMemo(() => getUniquePublicTools(), []);
  const allGroups = useMemo(() => groupPublicTools(allTools), [allTools]);

  const [selectedGroup, setSelectedGroup] = useState<GroupFilter>('all');
  const [query, setQuery] = useState('');

  const trimmedQuery = query.trim().toLowerCase();

  const filteredTools = useMemo(() => {
    return allTools.filter((tool) => {
      if (selectedGroup !== 'all' && tool.groupId !== selectedGroup) {
        return false;
      }
      if (!trimmedQuery) return true;
      return (
        tool.label.toLowerCase().includes(trimmedQuery) ||
        tool.description.toLowerCase().includes(trimmedQuery) ||
        tool.category.toLowerCase().includes(trimmedQuery) ||
        tool.sceneTitle.toLowerCase().includes(trimmedQuery) ||
        (tool.licenseLabel?.toLowerCase().includes(trimmedQuery) ?? false)
      );
    });
  }, [allTools, selectedGroup, trimmedQuery]);

  const countByGroup = useMemo(() => {
    const map = new Map<string, number>();
    for (const group of allGroups) {
      map.set(group.id, group.items.length);
    }
    return map;
  }, [allGroups]);

  const balancedColumns = useMemo(() => balanceToolColumns(allGroups), [allGroups]);

  const isFiltered = selectedGroup !== 'all' || trimmedQuery.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="公共分析工具分类"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedGroup === 'all'}
            onClick={() => setSelectedGroup('all')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition sm:min-h-9 ${uiSurfaces.focusRing} ${
              selectedGroup === 'all'
                ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                : `${uiSurfaces.chip} hover:border-[var(--brand-color-primary)]/40`
            }`}
          >
            <span>全部</span>
            <span className="tabular-nums opacity-80">{allTools.length}</span>
          </button>

          {TOOL_LAYOUT_GROUPS.map((group) => {
            const count = countByGroup.get(group.id) ?? 0;
            if (count === 0) return null;
            const active = selectedGroup === group.id;
            return (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedGroup(group.id)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition sm:min-h-9 ${uiSurfaces.focusRing} ${
                  active
                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : `${uiSurfaces.chip} hover:border-[var(--brand-color-primary)]/40`
                }`}
              >
                <span>{group.shortLabel}</span>
                <span className="tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选工具、分类或开源协议..."
            aria-label="筛选公共分析工具"
            className={`min-h-[44px] w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] py-2 pl-9 pr-9 text-[13px] ${uiSurfaces.text} placeholder:text-slate-400 sm:min-h-9 ${uiSurfaces.focusRing}`}
          />
          {query ? (
            <button
              type="button"
              aria-label="清空工具搜索"
              onClick={() => setQuery('')}
              className={`absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 ${uiSurfaces.focusRing}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {!isFiltered ? (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {balancedColumns.map((column, columnIndex) => (
            <div key={columnIndex} className="grid items-start gap-3">
              {column.map((group) => (
                <div
                  key={group.id}
                  className="rounded-2xl border border-white/70 bg-white/60 p-3 dark:border-slate-300/70 dark:bg-slate-100/48"
                >
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h3 className={`text-[14px] font-medium ${uiSurfaces.titleText}`}>{group.title}</h3>
                    <span className={`text-[11px] tabular-nums ${uiSurfaces.mutedText}`}>
                      {group.items.length} 项
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {group.items.map((tool) => (
                      <ToolCard key={`${tool.label}::${tool.href}`} tool={tool} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : filteredTools.length > 0 ? (
        <div className="space-y-3">
          <div className={`flex items-center justify-between text-[12px] ${uiSurfaces.mutedText}`}>
            <span>
              当前显示 <span className="tabular-nums">{filteredTools.length}</span> 项工具
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedGroup('all');
                setQuery('');
              }}
              className={`min-h-[44px] px-2 text-[12px] font-medium underline underline-offset-4 sm:min-h-8 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
            >
              重置筛选
            </button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTools.map((tool) => (
              <ToolCard key={`${tool.label}::${tool.href}`} tool={tool} />
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--surface-border)] bg-white/65 px-4 py-8 text-center dark:bg-slate-100/45">
          <p className={`text-[13px] ${uiSurfaces.mutedText}`}>没有找到匹配的公共分析工具</p>
          <button
            type="button"
            onClick={() => {
              setSelectedGroup('all');
              setQuery('');
            }}
            className={`mt-3 inline-flex min-h-[44px] items-center rounded-xl border border-[var(--surface-border)] px-4 text-[12px] font-medium ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}
          >
            查看全部 {allTools.length} 项工具
          </button>
        </div>
      )}
    </div>
  );
}
