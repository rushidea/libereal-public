'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchControl, workbenchSelected } from './workbench-styles';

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

export type AdminFilterBarProps = {
  value: string;
  onSearch: (value: string) => void;
  searchLabel?: string;
  placeholder?: string;
  groups?: readonly AdminFilterGroup[];
  sort?: AdminFilterSelect;
  onReset?: () => void;
  /** Change this when an external reset keeps the same controlled value. */
  resetKey?: string | number;
  children?: ReactNode;
};

function FilterSelect({ label, value, options, onChange, disabled }: AdminFilterSelect) {
  return (
    <label className={`flex flex-wrap items-center gap-2 text-sm ${uiSurfaces.textSecondary}`}>
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={`min-w-0 px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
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
  sort,
  onReset,
  resetKey,
  children,
}: AdminFilterBarProps) {
  const [draft, setDraft] = useState({ value, resetKey, text: value, pending: false });
  const inputRef = useRef<HTMLInputElement>(null);
  const onSearchRef = useRef(onSearch);
  const composing = useRef(false);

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

  function searchNow(text: string) {
    setDraft({ value, resetKey, text, pending: false });
    onSearch(text);
  }

  return (
    <div role="group" aria-label="筛选工具栏" className={`flex flex-wrap items-center gap-3 rounded-[var(--brand-border-radius-lg)] p-3 ${uiSurfaces.toolbar}`}>
      <div className="relative min-w-0 grow basis-full sm:basis-64">
        <Search size={17} aria-hidden="true" className={`pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 ${uiSurfaces.textSecondary}`} />
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          aria-label={searchLabel}
          placeholder={placeholder}
          value={draft.text}
          className={`w-full ps-9 pe-12 [&::-webkit-search-cancel-button]:hidden ${uiSurfaces.input} ${workbenchControl}`}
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
            className={`absolute inset-y-0 end-0 flex min-w-11 items-center justify-center rounded-[var(--brand-border-radius)] ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
            onClick={() => {
              searchNow('');
              inputRef.current?.focus();
            }}
          >
            <X size={17} aria-hidden="true" />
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
                className={`px-3 tabular-nums ${uiSurfaces.ghostPill} ${workbenchControl}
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
      {onReset && (
        <button
          type="button"
          className={`ms-auto ${uiSurfaces.buttonGhost} ${workbenchControl}`}
          onClick={() => {
            setDraft({ value, resetKey, text: value, pending: false });
            onReset();
          }}
        >
          重置筛选
        </button>
      )}
    </div>
  );
}
