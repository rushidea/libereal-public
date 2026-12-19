'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchCompactControl, workbenchControl, workbenchSelected } from './workbench-styles';

export type AdminFilterOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type AdminFilterSelect = {
  label: string;
  value: string;
  options: readonly AdminFilterOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
};

export type AdminFilterGroup = AdminFilterSelect & { id: string; variant?: 'select' | 'pills' };

export type AdminActiveFilterChip = {
  id: string;
  label: string;
  onRemove: () => void;
};

export type AdminFilterBarProps = {
  value: string;
  onSearch: (value: string) => void;
  searchLabel?: string;
  placeholder?: string;
  groups?: readonly AdminFilterGroup[];
  advancedGroups?: readonly AdminFilterGroup[];
  advancedLabel?: string;
  activeFilterChips?: readonly AdminActiveFilterChip[];
  hasActiveFilters?: boolean;
  sort?: AdminFilterSelect;
  onReset?: () => void;
  /** Change this when an external reset keeps the same controlled value. */
  resetKey?: string | number;
  children?: ReactNode;
};

function FilterSelect({ label, value, options, onChange, disabled, stacked = false }: AdminFilterSelect & { stacked?: boolean }) {
  return (
    <label className={stacked
      ? `flex flex-col gap-1 text-xs ${uiSurfaces.textSecondary}`
      : `flex flex-wrap items-center gap-1.5 text-xs ${uiSurfaces.textSecondary}`}
    >
      <span className="shrink-0">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={`min-w-0 px-2.5 py-1.5 text-[13px] tabular-nums ${uiSurfaces.input} ${workbenchControl} ${stacked ? 'w-full' : ''}`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

export function AdminFilterBar({
  value,
  onSearch,
  searchLabel = '关键词搜索',
  placeholder = '输入关键词',
  groups = [],
  advancedGroups = [],
  advancedLabel = '更多筛选',
  activeFilterChips = [],
  hasActiveFilters,
  sort,
  onReset,
  resetKey,
  children,
}: AdminFilterBarProps) {
  const [draft, setDraft] = useState({ value, resetKey, text: value, pending: false });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const advancedAnchorRef = useRef<HTMLDivElement>(null);
  const onSearchRef = useRef(onSearch);
  const composing = useRef(false);
  const popoverId = useId();

  if (draft.value !== value || draft.resetKey !== resetKey) {
    setDraft({ value, resetKey, text: value, pending: false });
  }

  useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  useEffect(() => {
    if (!draft.pending) return;
    const timer = window.setTimeout(() => {
      setDraft({ ...draft, pending: false });
      onSearchRef.current(draft.text);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    if (!advancedOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (advancedAnchorRef.current && !advancedAnchorRef.current.contains(event.target as Node)) {
        setAdvancedOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAdvancedOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [advancedOpen]);

  function searchNow(text: string) {
    setDraft({ value, resetKey, text, pending: false });
    onSearch(text);
  }

  const activeAdvancedCount = advancedGroups.filter((group) => group.value !== '' && group.value !== 'all').length;
  const showReset = Boolean(onReset) && (hasActiveFilters === undefined ? true : hasActiveFilters || Boolean(draft.text));

  return (
    <div className="space-y-1.5">
      <div role="group" aria-label="筛选工具栏" className={`flex flex-wrap items-center gap-2 rounded-[var(--brand-border-radius-lg)] p-2 ${uiSurfaces.toolbar}`}>
        <div className="relative min-w-0 grow basis-full sm:max-w-xs sm:basis-60 md:max-w-sm">
          <Search size={16} aria-hidden="true" className={`pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 ${uiSurfaces.textSecondary}`} />
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            aria-label={searchLabel}
            placeholder={placeholder}
            value={draft.text}
            className={`w-full ps-9 pe-10 text-[13px] [&::-webkit-search-cancel-button]:hidden ${uiSurfaces.input} ${workbenchControl}`}
            onChange={(event) => setDraft({ value, resetKey, text: event.target.value, pending: !composing.current })}
            onCompositionStart={() => {
              composing.current = true;
              setDraft((previous) => ({ ...previous, pending: false }));
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              setDraft({ value, resetKey, text: event.currentTarget.value, pending: true });
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || composing.current || event.nativeEvent.isComposing) return;
              event.preventDefault();
              searchNow(draft.text);
            }}
          />
          {draft.text && (
            <button
              type="button"
              aria-label="清除关键词"
              className={`absolute inset-y-0 end-0 flex min-w-10 items-center justify-center rounded-[var(--brand-border-radius)] ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
              onClick={() => {
                searchNow('');
                inputRef.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {groups.map((group) => group.variant === 'pills' ? (
          <div key={group.id} role="group" aria-label={group.label} className="flex flex-wrap items-center gap-1.5">
            {group.options.map((option) => {
              const active = group.value === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={group.disabled || option.disabled}
                  aria-pressed={active}
                  onClick={() => group.onChange(option.value)}
                  className={`px-2.5 text-[13px] tabular-nums ${uiSurfaces.ghostPill} ${workbenchControl}
                    ${active ? workbenchSelected : ''} disabled:cursor-not-allowed disabled:opacity-70`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        ) : <FilterSelect key={group.id} {...group} />)}

        {sort && <FilterSelect {...sort} />}
        {children}

        {advancedGroups.length > 0 && (
          <div ref={advancedAnchorRef} className="relative">
            <button
              type="button"
              aria-expanded={advancedOpen}
              aria-haspopup="dialog"
              aria-controls={advancedOpen ? popoverId : undefined}
              onClick={() => setAdvancedOpen((open) => !open)}
              className={`inline-flex items-center gap-1.5 px-3 text-[13px] tabular-nums ${uiSurfaces.button} ${workbenchControl}
                ${activeAdvancedCount > 0 ? workbenchSelected : ''}`}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>{advancedLabel}</span>
              {activeAdvancedCount > 0 && (
                <span className={`inline-flex min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-medium ${uiSurfaces.badgeInfo}`}>
                  {activeAdvancedCount}
                </span>
              )}
            </button>

            {advancedOpen && (
              <div
                id={popoverId}
                role="dialog"
                aria-label={advancedLabel}
                className={`libereal-popover-enter absolute end-0 top-full z-30 mt-2 w-[min(92vw,34rem)] rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.modal}`}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className={`text-sm font-medium ${uiSurfaces.titleText}`}>{advancedLabel}</span>
                  <button
                    type="button"
                    aria-label={`关闭${advancedLabel}`}
                    onClick={() => setAdvancedOpen(false)}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-[var(--brand-border-radius)] ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {advancedGroups.map((group) => (
                    <FilterSelect key={group.id} {...group} stacked />
                  ))}
                </div>
                <div className={`mt-4 flex items-center justify-end gap-2 border-t pt-3 ${uiSurfaces.border}`}>
                  {onReset && (
                    <button
                      type="button"
                      className={`text-[13px] ${uiSurfaces.buttonGhost} ${workbenchCompactControl}`}
                      onClick={() => {
                        setDraft({ value, resetKey, text: value, pending: false });
                        onReset();
                      }}
                    >
                      重置筛选
                    </button>
                  )}
                  <button
                    type="button"
                    className={`text-[13px] ${uiSurfaces.buttonPrimary} ${workbenchCompactControl}`}
                    onClick={() => setAdvancedOpen(false)}
                  >
                    完成
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {showReset && (
          <button
            type="button"
            className={`ms-auto text-[13px] ${uiSurfaces.buttonGhost} ${workbenchControl}`}
            onClick={() => {
              setDraft({ value, resetKey, text: value, pending: false });
              onReset?.();
            }}
          >
            重置筛选
          </button>
        )}
      </div>

      {activeFilterChips.length > 0 && (
        <div role="region" aria-label="已生效筛选" className="flex flex-wrap items-center gap-1.5 px-1">
          <span className={`text-xs ${uiSurfaces.mutedText}`}>已选筛选：</span>
          {activeFilterChips.map((chip) => (
            <span
              key={chip.id}
              className={`inline-flex items-center gap-1 rounded-full border border-[var(--brand-color-border)] bg-[var(--surface-panel)] px-2.5 py-0.5 text-xs ${uiSurfaces.text}`}
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={`移除筛选：${chip.label}`}
                onClick={chip.onRemove}
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
          {onReset && (
            <button
              type="button"
              onClick={() => {
                setDraft({ value, resetKey, text: value, pending: false });
                onReset();
              }}
              className={`text-xs ${uiSurfaces.linkButton}`}
            >
              清空筛选
            </button>
          )}
        </div>
      )}
    </div>
  );
}
