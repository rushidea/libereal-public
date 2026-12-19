'use client';

import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchBadgeText, workbenchCompactControl, workbenchControl, workbenchSelected } from './workbench-styles';

export type AdminStatTone = keyof typeof uiSurfaces.semantic.badge;

export type AdminStatCard = {
  id: string;
  label: string;
  value: number | string;
  active?: boolean;
  tone?: AdminStatTone;
  badge?: ReactNode;
  description?: ReactNode;
};

export type AdminStatCardsProps = {
  cards: readonly AdminStatCard[];
  /** Selecting the active card emits null so the caller can clear its filter. */
  onSelect: (id: string | null) => void;
  label?: string;
  variant?: 'strip' | 'cards';
};

const toneText: Record<AdminStatTone, string> = {
  default: uiSurfaces.titleText,
  info: 'text-[var(--brand-color-info-text)]',
  warning: 'text-[var(--brand-color-warning-text)]',
  error: 'text-[var(--brand-color-error-text)]',
  success: 'text-[var(--brand-color-success-text)]',
};

const toneDot: Record<AdminStatTone, string> = {
  default: 'bg-[var(--brand-color-text-quaternary)]',
  info: 'bg-[var(--brand-color-info)]',
  warning: 'bg-[var(--brand-color-warning)]',
  error: 'bg-[var(--brand-color-error)]',
  success: 'bg-[var(--brand-color-success)]',
};

function isZeroStat(value: number | string) {
  return value === 0 || value === '0';
}

export function AdminStatCards({ cards, onSelect, label = '统计筛选', variant = 'strip' }: AdminStatCardsProps) {
  if (variant === 'cards') {
    return (
      <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
        {cards.map(({ id, label: cardLabel, value, active = false, tone = 'default', badge, description }) => (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(active ? null : id)}
            className={`flex flex-col gap-2 rounded-[var(--brand-border-radius-lg)] p-4 text-start ${uiSurfaces.panel}
              ${uiSurfaces.titleText} ${uiSurfaces.focusRing} ${workbenchControl}
              ${active ? workbenchSelected : 'hover:bg-[var(--surface-hover)]!'}`}
          >
            <span className="flex w-full flex-wrap items-start justify-between gap-2">
              <span className="text-sm font-medium">{cardLabel}</span>
              {badge != null && <span className={`tabular-nums ${uiSurfaces.semantic.badge[tone]} ${workbenchBadgeText}`}>{badge}</span>}
            </span>
            <span className={`text-2xl font-medium tabular-nums ${toneText[tone]}`}>
              {typeof value === 'number' ? value.toLocaleString('zh-CN') : value}
            </span>
            {description != null && <span className={`text-xs leading-5 tabular-nums ${uiSurfaces.textSecondary}`}>{description}</span>}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={`flex items-center gap-1 overflow-x-auto rounded-[var(--brand-border-radius-lg)] p-1 ${uiSurfaces.toolbar}`}
    >
      {cards.map(({ id, label: cardLabel, value, active = false, tone = 'default', badge, description }) => {
        const zero = isZeroStat(value);
        const showDot = tone !== 'default' && !zero && value !== '—';
        const valueClass = active
          ? 'text-[var(--text-interactive)]'
          : zero
            ? uiSurfaces.mutedText
            : toneText[tone];

        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            title={typeof description === 'string' ? description : undefined}
            onClick={() => onSelect(active ? null : id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--brand-border-radius)] px-2.5 py-1 text-[13px] transition-colors
              ${uiSurfaces.focusRing} ${workbenchCompactControl}
              ${active
                ? workbenchSelected
                : `text-[var(--brand-color-text)] hover:bg-[var(--surface-hover)]`}`}
          >
            {showDot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${toneDot[tone]}`} aria-hidden="true" />}
            <span className="whitespace-nowrap font-normal">{cardLabel}</span>
            <span className={`font-medium tabular-nums ${valueClass}`}>
              {typeof value === 'number' ? value.toLocaleString('zh-CN') : value}
            </span>
            {badge != null && (
              <span className={`tabular-nums ${uiSurfaces.semantic.badge[tone]} ${workbenchBadgeText}`}>{badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
