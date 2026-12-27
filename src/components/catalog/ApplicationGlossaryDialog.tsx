'use client';

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search, X } from 'lucide-react';
import {
  APPLICATION_GLOSSARY,
  APPLICATION_GLOSSARY_GROUPS,
  matchesApplicationSearch,
  type ApplicationGlossaryEntry,
} from '@/lib/application-glossary';
import { normalizeApplicationToken, type FacetOption } from '@/lib/product-facet-profiles';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface ApplicationGlossaryDialogProps {
  open: boolean;
  onClose: () => void;
  options?: readonly FacetOption[];
  onToggle?: (value: string) => void;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
}

function buildOptionLookup(options: readonly FacetOption[] | undefined): Map<string, FacetOption> {
  const map = new Map<string, FacetOption>();
  if (!options) return map;
  for (const option of options) {
    const directKey = option.value.trim().toLowerCase();
    if (directKey && !map.has(directKey)) map.set(directKey, option);
    const normalized = normalizeApplicationToken(option.value)?.toLowerCase();
    if (normalized && !map.has(normalized)) map.set(normalized, option);
  }
  return map;
}

export default function ApplicationGlossaryDialog({
  open,
  onClose,
  options,
  onToggle,
  returnFocusRef,
}: ApplicationGlossaryDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        setQuery('');
        returnFocusRef?.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const frame = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, returnFocusRef]);

  const optionByCode = useMemo(() => buildOptionLookup(options), [options]);

  const groupedEntries = useMemo(() => {
    const trimmed = query.trim();
    const matched = trimmed
      ? APPLICATION_GLOSSARY.filter((entry) => matchesApplicationSearch(entry.code, entry.cn, trimmed))
      : APPLICATION_GLOSSARY;

    return APPLICATION_GLOSSARY_GROUPS.map((group) => ({
      group,
      entries: matched.filter((entry) => entry.group === group),
    })).filter(({ entries }) => entries.length > 0);
  }, [query]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-site-overlay flex items-end justify-center p-0 sm:items-center sm:p-4 ${uiSurfaces.modalBackdrop}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className={`flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-brand-lg border sm:max-h-[80vh] sm:max-w-2xl sm:rounded-brand-lg ${uiSurfaces.modal} ${uiSurfaces.border} ${uiSurfaces.popoverEnter}`}
      >
        <div className={`flex items-start justify-between gap-3 border-b px-4 py-3 sm:px-5 sm:py-3.5 ${uiSurfaces.border}`}>
          <div className="min-w-0">
            <h2
              id={titleId}
              className={`text-[length:var(--type-card-title)] font-medium leading-[1.3] tracking-[-0.01em] ${uiSurfaces.titleText}`}
            >
              实验应用缩略语说明
            </h2>
            <p id={descriptionId} className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
              支持按英文缩写、中文名称或常见别名检索，当前结果中存在的选项可直接切换筛选。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭说明"
            className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--brand-border-radius-sm)] transition-colors hover:bg-[var(--brand-color-bg-hover)] motion-reduce:transition-none ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className={`border-b px-4 py-2.5 sm:px-5 ${uiSurfaces.border}`}>
          <div className="relative">
            <Search
              size={14}
              aria-hidden="true"
              className={`pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 ${uiSurfaces.mutedText}`}
            />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="搜索实验应用缩略语"
              placeholder="搜缩写/中文，如 流式、石蜡、FACS"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={`min-h-[44px] w-full pl-8 pr-3 text-[length:var(--type-body)] sm:min-h-9 sm:text-[length:var(--type-meta)] ${uiSurfaces.inputCompact} ${uiSurfaces.focusRing}`}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:py-4">
          {groupedEntries.length === 0 ? (
            <p role="status" className={`py-8 text-center text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>
              未找到匹配的实验应用
            </p>
          ) : (
            <div className="space-y-5">
              {groupedEntries.map(({ group, entries }) => (
                <section key={group} aria-label={group}>
                  <h3 className={`mb-2 border-b pb-1 text-[length:var(--type-meta)] font-medium ${uiSurfaces.border} ${uiSurfaces.mutedText}`}>
                    {group}
                  </h3>
                  <ul className="space-y-2">
                    {entries.map((entry) => (
                      <GlossaryEntryRow
                        key={entry.code}
                        entry={entry}
                        option={optionByCode.get(entry.code.toLowerCase())}
                        onToggle={onToggle}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function GlossaryEntryRow({
  entry,
  option,
  onToggle,
}: {
  entry: ApplicationGlossaryEntry;
  option?: FacetOption;
  onToggle?: (value: string) => void;
}) {
  const canToggle = Boolean(option && onToggle);
  const selected = Boolean(option?.selected);

  return (
    <li
      className={`flex flex-col gap-2 rounded-[var(--brand-border-radius)] border px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3 ${
        selected
          ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)]'
          : `${uiSurfaces.border} bg-[var(--brand-color-bg-container)]`
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span
            className={`font-[family-name:var(--brand-font-family-code)] text-[length:var(--type-meta)] font-medium ${uiSurfaces.titleText}`}
          >
            {entry.code}
          </span>
          <span aria-hidden="true" className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
            ·
          </span>
          <span className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText}`}>
            {entry.cn}
          </span>
        </div>
        <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>{entry.en}</p>
        <p className={`mt-1 text-[length:var(--type-meta)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
          {entry.description}
        </p>
      </div>
      {canToggle && option && onToggle && (
        <button
          type="button"
          aria-pressed={selected}
          onClick={() => onToggle(option.value)}
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 self-start rounded-[var(--brand-border-radius-sm)] border px-2.5 text-[length:var(--type-card-button)] font-medium transition-colors motion-reduce:transition-none sm:min-h-8 ${
            selected
              ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] hover:bg-[var(--brand-color-primary-hover)]'
              : `${uiSurfaces.border} bg-[var(--brand-color-bg-container)] ${uiSurfaces.textInteractive} hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-hover)]`
          } ${uiSurfaces.focusRing}`}
        >
          {selected ? (
            <>
              <Check size={12} aria-hidden="true" />
              已勾选
            </>
          ) : (
            <>
              <Plus size={12} aria-hidden="true" />
              勾选
            </>
          )}
        </button>
      )}
    </li>
  );
}
