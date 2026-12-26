'use client';

import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState } from '@/components/ui/EmptyState';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
    `group block min-h-[44px] min-w-0 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`;

  const cardBody = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-brand-sm border border-[var(--surface-border)] bg-white/95 dark:bg-white/90">
            {iconSrc ? (
              <span
                aria-hidden="true"
                className="block h-5 w-5 bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: `url("${iconSrc}")` }}
              />
            ) : (
              <Wrench className="h-4 w-4 text-[var(--brand-color-text-interactive)]" />
            )}
          </span>
          <span className="min-w-0 break-words">
            <span className={`block whitespace-normal break-words text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}>
              {tool.label}
            </span>
            <span className={`mt-1 block whitespace-normal break-words text-[length:var(--type-card-meta)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
              {tool.description}
            </span>
          </span>
        </div>
        {external ? (
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-[var(--brand-color-text-secondary)] transition-colors group-hover:text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
        ) : (
          <ArrowRight className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-[var(--brand-color-text-secondary)] transition-colors group-hover:text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
        )}
      </div>
      <div className={`mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-card-meta)] leading-[1.4] ${uiSurfaces.textSecondary}`}>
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

const VALID_GROUP_IDS = new Set<string>(TOOL_LAYOUT_GROUPS.map((group) => group.id));

function parseGroupFilter(value: string | null): GroupFilter {
  if (value && VALID_GROUP_IDS.has(value)) {
    return value as ToolGroupId;
  }
  return 'all';
}

export default function PublicToolsDirectory() {
  const searchParams = useSearchParams();
  const initialGroup = parseGroupFilter(searchParams.get('group'));
  const allTools = useMemo(() => getUniquePublicTools(), []);
  const allGroups = useMemo(() => groupPublicTools(allTools), [allTools]);

  const [selectedGroup, setSelectedGroup] = useState<GroupFilter>(initialGroup);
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
        <SegmentedControl
          label="公共分析工具分类"
          options={[
            { value: 'all', label: '全部' },
            ...TOOL_LAYOUT_GROUPS.filter((group) => countByGroup.has(group.id))
              .map((group) => ({ value: group.id, label: group.shortLabel })),
          ]}
          value={selectedGroup}
          onChange={(value) => setSelectedGroup(value as GroupFilter)}
        />

        <div className="relative w-full lg:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选工具、分类或开源协议..."
            aria-label="筛选公共分析工具"
            className={`min-h-[44px] w-full rounded-brand border border-[var(--surface-border)] bg-[var(--surface-input)] py-2 pl-9 pr-[52px] [&::-webkit-search-cancel-button]:appearance-none text-[length:var(--type-card-body)] ${uiSurfaces.text} placeholder:text-[var(--brand-color-text-secondary)] ${uiSurfaces.focusRing}`}
          />
          {query ? (
            <button
              type="button"
              aria-label="清空工具搜索"
              onClick={() => setQuery('')}
              className={`absolute right-0.5 top-1/2 inline-flex size-[44px] -translate-y-1/2 items-center justify-center rounded-brand-sm text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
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
                  className={`${uiSurfaces.panel} min-w-0 p-3`}
                >
                  <div className="mb-3">
                    <h3 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{group.title}</h3>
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
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                setSelectedGroup('all');
                setQuery('');
              }}
              className={`min-h-[44px] px-2 text-[length:var(--type-card-button)] font-medium underline underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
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
        <EmptyState
          title="没有找到匹配的公共分析工具"
          className={uiSurfaces.panel}
          primaryAction={{
            label: '查看全部工具',
            onClick: () => {
              setSelectedGroup('all');
              setQuery('');
            },
          }}
        />
      )}
    </div>
  );
}
