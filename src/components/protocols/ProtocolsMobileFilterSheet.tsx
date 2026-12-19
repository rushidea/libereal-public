'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useModalFocus } from '@/hooks/useModalFocus';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type ProtocolDifficultyFilter = '全部难度' | '基础' | '中级' | '高级';

export interface ProtocolsMobileFilterSheetProps {
  open: boolean;
  onClose: () => void;
  groupLabel: string;
  subcategories: readonly string[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  showDifficulty?: boolean;
  difficulties?: readonly ProtocolDifficultyFilter[];
  selectedDifficulty?: ProtocolDifficultyFilter;
  onSelectDifficulty?: (difficulty: ProtocolDifficultyFilter) => void;
  onReset: () => void;
}

const DEFAULT_DIFFICULTIES: readonly ProtocolDifficultyFilter[] = [
  '全部难度',
  '基础',
  '中级',
  '高级',
];

const DIFFICULTY_DOT_CLASS: Record<Exclude<ProtocolDifficultyFilter, '全部难度'>, string> = {
  基础: 'bg-[var(--brand-color-success)]',
  中级: 'bg-[var(--brand-color-warning)]',
  高级: 'bg-[var(--brand-color-error)]',
};

export default function ProtocolsMobileFilterSheet({
  open,
  onClose,
  groupLabel,
  subcategories,
  selectedCategory,
  onSelectCategory,
  showDifficulty = false,
  difficulties = DEFAULT_DIFFICULTIES,
  selectedDifficulty = '全部难度',
  onSelectDifficulty,
  onReset,
}: ProtocolsMobileFilterSheetProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocus(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const sheetTitle = showDifficulty ? '筛选方案' : '筛选配方';

  return createPortal(
    <div className="fixed inset-0 z-site-overlay flex items-end justify-center">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none"
        aria-hidden="true"
        onClick={onClose}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative z-10 flex max-h-[82dvh] w-full max-w-lg flex-col rounded-t-[var(--brand-border-radius-lg)] border-x border-t border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] shadow-[0_-12px_32px_rgba(0,0,0,0.18)] ${uiSurfaces.popoverEnter} motion-reduce:animate-none`}
      >
        <div className="flex justify-center pt-2.5" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[var(--brand-color-border-strong)]" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-[var(--brand-color-hairline)] px-4 pb-3 pt-2">
          <h2
            id={titleId}
            className={`libereal-heading-balance text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            {sheetTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭筛选面板"
            data-modal-initial-focus
            className={`inline-flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[var(--brand-border-radius)] border border-transparent transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <section aria-label={`细分方向（${groupLabel}）`}>
            <h3
              className={`mb-2.5 text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText}`}
            >
              细分方向（{groupLabel}）
            </h3>
            <div className="flex flex-wrap gap-2">
              {subcategories.map((category) => {
                const isSelected = selectedCategory === category;

                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectCategory(category)}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-card-button)] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[var(--brand-motion-ease-out)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing} ${
                      isSelected
                        ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                        : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)]'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </section>

          {showDifficulty ? (
            <section aria-label="实验难度">
              <h3
                className={`mb-2.5 text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText}`}
              >
                实验难度
              </h3>
              <div className="grid grid-cols-4 gap-1.5">
                {difficulties.map((difficulty) => {
                  const isSelected = selectedDifficulty === difficulty;
                  const dotClass =
                    difficulty === '全部难度'
                      ? null
                      : DIFFICULTY_DOT_CLASS[difficulty];

                  return (
                    <button
                      key={difficulty}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSelectDifficulty?.(difficulty)}
                      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--brand-border-radius)] border px-1.5 text-[length:var(--type-card-button)] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[var(--brand-motion-ease-out)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing} ${
                        isSelected
                          ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                          : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)]'
                      }`}
                    >
                      {dotClass ? (
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            isSelected ? 'bg-[var(--brand-color-primary-text)]' : dotClass
                          }`}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{difficulty}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        <div className="sticky bottom-0 flex items-center gap-3 border-t border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-container)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <button
            type="button"
            onClick={onReset}
            className={`${uiSurfaces.buttonSecondary} min-h-[44px] flex-1 cursor-pointer active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100`}
          >
            重置筛选
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`${uiSurfaces.buttonPrimary} min-h-[44px] flex-1 cursor-pointer active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100`}
          >
            完成
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
