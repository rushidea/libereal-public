'use client';

import { useEffect, useId, useRef, type KeyboardEvent, type RefObject } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Search } from 'lucide-react';
import { useProductSearchSuggestions } from '@/hooks/useProductSearchSuggestions';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface HeaderSearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onEscape?: () => void;
  enableSuggestions?: boolean;
  wrapperClassName?: string;
  inputClassName?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  showSearchIcon?: boolean;
  autoFocus?: boolean;
}

export default function HeaderSearchField({
  value,
  onChange,
  onSubmit,
  onEscape,
  enableSuggestions = true,
  wrapperClassName = 'relative w-full',
  inputClassName = uiSurfaces.input,
  inputRef,
  placeholder = '搜索产品名称、货号、CD号、CAS号...',
  showSearchIcon = false,
  autoFocus = false,
}: HeaderSearchFieldProps) {
  const router = useRouter();
  const listId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const {
    suggestions,
    status,
    open,
    activeIndex,
    search,
    moveActive,
    reset,
    minQueryLength,
  } = useProductSearchSuggestions(value, enableSuggestions);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        reset();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [reset]);

  const goToSuggestion = (item: { catalogNumber: string; brand: string }) => {
    reset();
    router.push(`/products/${encodeURIComponent(item.catalogNumber)}?brand=${encodeURIComponent(item.brand)}`);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (open && suggestions.length > 0) {
        e.preventDefault();
        moveActive(1);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (open && suggestions.length > 0) {
        e.preventDefault();
        moveActive(-1);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && suggestions[activeIndex]) {
        goToSuggestion(suggestions[activeIndex]);
        return;
      }
      reset();
      onSubmit();
      return;
    }
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        reset();
      } else {
        onEscape?.();
      }
    }
  };

  const showPanel = enableSuggestions && open;
  const activeOptionId = activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined;

  const statusMessage = {
    idle: '',
    loading: '正在匹配产品…',
    success: suggestions.length ? `找到 ${suggestions.length} 条产品建议` : '未找到匹配产品',
    error: '暂时无法加载搜索建议',
  }[status];

  return (
    <div
      ref={wrapperRef}
      className={wrapperClassName}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) reset();
      }}
    >
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="搜索产品"
        aria-expanded={showPanel}
        aria-controls={showPanel ? listId : undefined}
        aria-activedescendant={activeOptionId}
        aria-autocomplete="list"
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        className={inputClassName}
        onChange={(e) => {
          onChange(e.target.value);
          if (enableSuggestions && e.target.value.trim().length >= minQueryLength) {
            search();
          } else {
            reset();
          }
        }}
        onFocus={() => {
          if (!open && enableSuggestions && value.trim().length >= minQueryLength) {
            search();
          }
        }}
        onKeyDown={handleKeyDown}
      />
      {showSearchIcon && (
        <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--brand-color-text-quaternary)]" />
      )}

      <span className="sr-only" role="status" aria-live="polite">{statusMessage}</span>
      {showPanel && (
        <div data-header-popup
          className={`absolute left-0 right-0 top-full z-[250] mt-1 origin-top overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.popoverEnter} ${uiSurfaces.panelStrong}`}
        >
          {status === 'loading' && (
            <div aria-hidden="true" data-header-popup-body className={`flex items-center gap-2 px-4 py-3 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              <Loader2 className="h-4 w-4 text-[var(--brand-color-primary-hover)] motion-safe:animate-spin" />
              {statusMessage}
            </div>
          )}
          {status === 'success' && suggestions.length === 0 && (
            <div aria-hidden="true" data-header-popup-body className={`px-4 py-3 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              {statusMessage}
            </div>
          )}
          {status === 'error' && (
            <div data-header-popup-body className={`flex items-center justify-between gap-2 px-4 py-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              <span aria-hidden="true">{statusMessage}</span>
              <button
                type="button"
                className={`min-h-[44px] shrink-0 px-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                onClick={() => {
                  wrapperRef.current?.querySelector('input')?.focus();
                  search();
                }}
              >
                重试
              </button>
            </div>
          )}
          <ul
            id={listId}
            role="listbox"
            aria-label="产品建议"
            aria-busy={status === 'loading' || undefined}
            data-header-popup-body
            className={suggestions.length ? 'max-h-72 overflow-y-auto py-1' : 'sr-only'}
          >
            {suggestions.map((item, index) => (
              <li key={item.id} role="presentation">
                <Link
                  id={`${listId}-option-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  tabIndex={-1}
                  href={`/products/${encodeURIComponent(item.catalogNumber)}?brand=${encodeURIComponent(item.brand)}`}
                  onClick={reset}
                  className={`block min-h-[44px] px-4 py-2.5 transition-colors ${
                    index === activeIndex ? 'bg-[var(--brand-color-primary-bg)]' : 'hover:bg-[var(--brand-color-bg-hover)]'
                  }`}
                >
                  <p className={`truncate text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{item.name}</p>
                  <p className={`mt-0.5 truncate text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                    {item.catalogNumber} · {item.brand}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
