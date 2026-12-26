'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { CD_MARKERS, CD_MARKER_CELL_TYPES, type CellType } from '@/data/cd-markers';
import { uiSurfaces } from '@/lib/ui-surfaces';

const PAGE_SIZE = 30;

type ExprStyle = {
  bg: string;
  title: string;
};

const EXPR_STYLES: Record<string, ExprStyle> = {
  S: { bg: 'bg-emerald-600', title: 'Strong' },
  p: { bg: 'bg-emerald-400', title: 'Positive' },
  Low: { bg: 'bg-emerald-200 dark:bg-emerald-800', title: 'Low' },
  Act: { bg: 'bg-amber-500', title: 'Activated' },
  'S / Act': { bg: 'bg-amber-600', title: 'Strong / Activated' },
  'S / Low': { bg: 'bg-emerald-300 dark:bg-emerald-700', title: 'Strong / Low' },
  Folli: { bg: 'bg-sky-400', title: 'Follicular' },
  Tons: { bg: 'bg-violet-400', title: 'Tonsil' },
  Intest: { bg: 'bg-teal-400', title: 'Intestine' },
  Plasm: { bg: 'bg-pink-400', title: 'Plasma' },
  n: { bg: 'bg-[var(--brand-color-bg-subtle)]', title: 'Negative' },
};

const LEGEND_ITEMS = [
  { key: 'S', label: '强表达 (S)' },
  { key: 'p', label: '阳性 (p)' },
  { key: 'Low', label: '低表达 (Low)' },
  { key: 'Act', label: '激活 (Act)' },
  { key: 'Folli', label: '滤泡' },
  { key: 'Tons', label: '扁桃体' },
  { key: 'Intest', label: '肠道' },
  { key: 'Plasm', label: '浆细胞' },
  { key: 'n', label: '阴性 / 未检出' },
];

type CDMarkerTableProps = {
  searchQuery: string;
};

export default function CDMarkerTable({ searchQuery }: CDMarkerTableProps) {
  const [filterCellType, setFilterCellType] = useState<CellType | null>(null);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CD_MARKERS.filter((m) => {
      const matchSearch =
        !q ||
        m.id.toLowerCase().includes(q) ||
        m.aliases.toLowerCase().includes(q);
      const matchFilter =
        !filterCellType ||
        (m.expr[filterCellType] !== '' && m.expr[filterCellType] !== 'n');
      return matchSearch && matchFilter;
    });
  }, [searchQuery, filterCellType]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginated = filtered.slice(startIdx, startIdx + PAGE_SIZE);
  const rangeStart = filtered.length === 0 ? 0 : startIdx + 1;
  const rangeEnd = Math.min(startIdx + PAGE_SIZE, filtered.length);

  const handleSelectCellType = (next: CellType | null) => {
    setFilterCellType(next);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        <button
          type="button"
          aria-pressed={filterCellType === null}
          onClick={() => handleSelectCellType(null)}
          className={`min-h-[44px] shrink-0 rounded-brand-sm px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
            filterCellType === null
              ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
              : `${uiSurfaces.panel} ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)]`
          }`}
        >
          全部
        </button>
        {CD_MARKER_CELL_TYPES.map((ct) => (
          <button
            key={ct.key}
            type="button"
            aria-pressed={filterCellType === ct.key}
            onClick={() =>
              handleSelectCellType(filterCellType === ct.key ? null : ct.key)
            }
            className={`min-h-[44px] shrink-0 rounded-brand-sm px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
              filterCellType === ct.key
                ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                : `${uiSurfaces.panel} ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)]`
            }`}
          >
            {ct.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[length:var(--type-card-meta)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {LEGEND_ITEMS.map((item) => {
            const style = EXPR_STYLES[item.key];
            return (
              <span key={item.key} className={`flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                <span className={`inline-block h-2.5 w-2.5 rounded-sm ${style.bg}`} />
                {item.label}
              </span>
            );
          })}
        </div>
        <span className={`font-mono tabular-nums ${uiSurfaces.textSecondary}`}>
          第 {rangeStart}–{rangeEnd} 条，共 {filtered.length} 条
        </span>
      </div>

      {paginated.length === 0 ? (
        <div className={`${uiSurfaces.panel} rounded-brand-lg p-6`}>
          <EmptyState title="未找到匹配的 CD 分子" body="试试换个 CD 编号、别名或细胞谱系筛选条件" />
        </div>
      ) : (
        <>
          {/* Mobile stacked cards: instantly scannable without horizontal scrolling */}
          <div className="space-y-2.5 sm:hidden">
            {paginated.map((m) => {
              const positiveCells = CD_MARKER_CELL_TYPES.filter(
                (ct) => m.expr[ct.key] && m.expr[ct.key] !== 'n',
              );
              return (
                <article
                  key={m.id}
                  className={`rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-4`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className={`text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.titleText}`}>
                      {m.id}
                    </h3>
                    {m.mw ? (
                      <span className={`shrink-0 font-mono text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                        MW: {m.mw}
                      </span>
                    ) : null}
                  </div>
                  {m.aliases ? (
                    <p className={`mt-1 text-[length:var(--type-card-meta)] leading-relaxed ${uiSurfaces.textSecondary}`}>
                      {m.aliases}
                    </p>
                  ) : null}
                  {positiveCells.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {positiveCells.map((ct) => {
                        const val = m.expr[ct.key];
                        const style = EXPR_STYLES[val];
                        return (
                          <span
                            key={ct.key}
                            className={`inline-flex items-center gap-1.5 rounded-brand-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-2 py-0.5 text-[11px] font-medium ${uiSurfaces.text}`}
                          >
                            <span
                              className={`inline-block h-2 w-2 rounded-sm ${style?.bg ?? 'bg-emerald-400'}`}
                              aria-hidden="true"
                            />
                            {ct.label}
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className={`mt-2 text-[11px] ${uiSurfaces.textTertiary}`}>暂无阳性谱系标记</p>
                  )}
                </article>
              );
            })}
          </div>

          {/* Desktop/Tablet expression matrix table */}
          <div className={`hidden overflow-x-auto rounded-brand border sm:block ${uiSurfaces.panel}`}>
            <table className="min-w-full border-collapse text-left text-[length:var(--type-meta)]">
              <thead className="sticky top-0 z-10 bg-[var(--brand-color-bg-subtle)]">
                <tr>
                  <th className={`sticky left-0 z-20 whitespace-nowrap border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>
                    CD 编号
                  </th>
                  <th className={`min-w-[160px] border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>
                    别名 / 说明
                  </th>
                  <th className={`whitespace-nowrap border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>
                    MW
                  </th>
                  {CD_MARKER_CELL_TYPES.map((ct) => (
                    <th
                      key={ct.key}
                      className={`whitespace-nowrap border-b border-[var(--brand-color-border)] px-2 py-2.5 text-center font-medium ${uiSurfaces.text}`}
                    >
                      {ct.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paginated.map((m) => (
                  <tr
                    key={m.id}
                    className="border-b border-[var(--brand-color-border-secondary)] last:border-b-0 hover:bg-[var(--surface-hover)]"
                  >
                    <td className={`sticky left-0 z-10 whitespace-nowrap bg-[var(--surface-panel)] px-3 py-2 font-medium tabular-nums ${uiSurfaces.text}`}>
                      {m.id}
                    </td>
                    <td className={`px-3 py-2 ${uiSurfaces.textSecondary}`}>
                      {m.aliases}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2 font-mono text-[11px] tabular-nums ${uiSurfaces.textSecondary}`}>
                      {m.mw}
                    </td>
                    {CD_MARKER_CELL_TYPES.map((ct) => {
                      const val = m.expr[ct.key];
                      const style = EXPR_STYLES[val];
                      return (
                        <td key={ct.key} className="px-2 py-2 text-center">
                          {val && style ? (
                            <span
                              title={`${ct.label}: ${style.title} (${val})`}
                              className={`mx-auto inline-block h-3.5 w-3.5 rounded-sm ${style.bg}`}
                            />
                          ) : (
                            <span className={uiSurfaces.textTertiary}>·</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <nav
              aria-label="CD 分子分页"
              className="flex items-center justify-center gap-3 pt-2"
            >
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                上一页
              </button>
              <span className={`min-w-[4.5rem] text-center font-mono text-[length:var(--type-meta)] font-medium tabular-nums ${uiSurfaces.textSecondary}`}>
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, Math.min(p, totalPages) + 1))}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing}`}
              >
                下一页
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
