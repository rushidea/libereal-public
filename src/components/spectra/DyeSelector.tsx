'use client';

import { useMemo, useState } from 'react';
import { type FluorescenceDye, MAX_DYES_DISPLAY } from '@/data/fluorescenceDyes';
import { type FilterBand } from '@/data/instruments';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface DyeSelectorProps {
  dyes: FluorescenceDye[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  disabled?: boolean;
  dyeCompatibilities?: Record<string, { laserCompatible: boolean; filterCompatible: boolean; matchingFilters: FilterBand[] }>;
}

const categoryLabels: Record<string, string> = {
  violet: '紫光 (405 nm)',
  blue: '蓝光 (488 nm)',
  green: '绿光 (488 nm)',
  yellow: '黄绿 (561 nm)',
  red: '红光 (640 nm)',
  'far-red': '远红 (640 nm)',
};

const categoryOrder = ['violet', 'blue', 'green', 'yellow', 'red', 'far-red'];

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function DyeSelector({ dyes, selectedIds, onToggle, disabled, dyeCompatibilities }: DyeSelectorProps) {
  const [query, setQuery] = useState('');
  const [onlyCompatible, setOnlyCompatible] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredDyes = useMemo(() => {
    return dyes.filter((dye) => {
      if (onlyCompatible && dyeCompatibilities) {
        const compat = dyeCompatibilities[dye.id];
        if (!compat?.laserCompatible || !compat?.filterCompatible) {
          return false;
        }
      }
      if (!normalizedQuery) return true;
      return (
        dye.abbr.toLowerCase().includes(normalizedQuery) ||
        dye.name.toLowerCase().includes(normalizedQuery) ||
        dye.channel.toLowerCase().includes(normalizedQuery) ||
        String(dye.excitationPeak).includes(normalizedQuery) ||
        String(dye.emissionPeak).includes(normalizedQuery)
      );
    });
  }, [dyes, dyeCompatibilities, onlyCompatible, normalizedQuery]);

  const groupedDyes = useMemo(() => {
    return categoryOrder.reduce((acc, cat) => {
      acc[cat] = filteredDyes.filter(d => d.category === cat);
      return acc;
    }, {} as Record<string, FluorescenceDye[]>);
  }, [filteredDyes]);

  const selectedCount = selectedIds.length;
  const isAtMax = selectedCount >= MAX_DYES_DISPLAY;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索染料名称、简称或波长（如 BV421、CFSE、594）"
            aria-label="搜索荧光染料"
            className={`${uiSurfaces.input} min-h-[44px] w-full flex-1 rounded-brand px-3 py-2 text-[length:var(--type-body)] sm:max-w-sm ${uiSurfaces.focusRing}`}
          />
          {dyeCompatibilities && (
            <button
              type="button"
              aria-pressed={onlyCompatible}
              onClick={() => setOnlyCompatible(prev => !prev)}
              className={`min-h-[44px] shrink-0 rounded-brand border px-3 py-2 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                onlyCompatible
                  ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                  : 'border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)]'
              }`}
            >
              仅看兼容染料
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-[length:var(--type-meta)]">
          <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>
            已选 {selectedCount} / {MAX_DYES_DISPLAY}
          </span>
          {isAtMax && (
            <span className="text-[var(--brand-color-warning-text)]">
              已达上限，请先移除部分染料
            </span>
          )}
        </div>
      </div>

      {filteredDyes.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-brand border border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] py-10 text-center">
          <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
            未找到匹配的染料
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOnlyCompatible(false);
            }}
            className={`${uiSurfaces.buttonSecondary} min-h-[44px] rounded-brand px-4 py-2 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
          >
            重置筛选
          </button>
        </div>
      ) : (
        <div className="max-h-96 space-y-4 overflow-y-auto pr-1">
          {categoryOrder.map(category => {
            const categoryDyes = groupedDyes[category];
            if (categoryDyes.length === 0) return null;

            return (
              <div key={category}>
                <h4 className={`mb-2 text-[length:var(--type-meta)] font-medium tracking-[0.02em] ${uiSurfaces.mutedText}`}>
                  {categoryLabels[category]}
                </h4>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {categoryDyes.map(dye => {
                    const isSelected = selectedIds.includes(dye.id);
                    const isDisabled = !isSelected && isAtMax;
                    const compat = dyeCompatibilities?.[dye.id];
                    const isCompatible = Boolean(compat?.laserCompatible && compat?.filterCompatible);
                    const isIncompatible = Boolean(compat && !isCompatible);
                    const bestFilter = compat?.matchingFilters[0];

                    return (
                      <button
                        key={dye.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => !isDisabled && onToggle(dye.id)}
                        disabled={isDisabled}
                        className={`relative flex min-h-[56px] flex-col justify-between overflow-hidden rounded-brand border p-2.5 text-left transition-colors ${uiSurfaces.focusRing} ${
                          isSelected
                            ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)]'
                            : isDisabled
                              ? 'cursor-not-allowed border-[var(--surface-border)] bg-[var(--brand-color-bg-disabled)] opacity-50'
                              : isIncompatible
                                ? 'border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] hover:border-[var(--brand-color-error)]'
                                : 'border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-hover)]'
                        }`}
                      >
                        <span
                          aria-hidden
                          className="absolute inset-x-0 top-0 h-1"
                          style={{ backgroundColor: dye.color }}
                        />

                        <div className="mt-1 flex items-center gap-2">
                          <span
                            aria-hidden
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: dye.color }}
                          />
                          <div className="min-w-0 flex-1">
                            <p className={`truncate text-[length:var(--type-card-body)] font-medium leading-[1.25] ${uiSurfaces.text}`}>
                              {dye.abbr}
                            </p>
                            <p className={`mt-0.5 tabular-nums text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
                              {dye.excitationPeak} / {dye.emissionPeak} nm
                            </p>
                          </div>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-1">
                          {compat ? (
                            <span
                              className={`inline-flex items-center truncate rounded px-1.5 py-0.5 tabular-nums text-[length:var(--type-card-meta)] ${
                                isCompatible
                                  ? 'bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
                                  : 'bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)]'
                              }`}
                            >
                              {isCompatible
                                ? bestFilter
                                  ? `${bestFilter.name} · ${bestFilter.center}/${bestFilter.bandwidth}`
                                  : '兼容'
                                : '不兼容'}
                            </span>
                          ) : (
                            <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
                              {dye.channel}
                            </span>
                          )}
                          {isSelected && (
                            <svg
                              aria-hidden
                              className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                              fill="currentColor"
                              viewBox="0 0 20 20"
                            >
                              <path
                                fillRule="evenodd"
                                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
