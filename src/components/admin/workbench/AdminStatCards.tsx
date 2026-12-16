'use client';

import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchBadgeText, workbenchControl, workbenchSelected } from './workbench-styles';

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
};

const toneText: Record<AdminStatTone, string> = {
  default: uiSurfaces.titleText,
  info: 'text-[var(--brand-color-info-text)]',
  warning: 'text-[var(--brand-color-warning-text)]',
  error: 'text-[var(--brand-color-error-text)]',
  success: 'text-[var(--brand-color-success-text)]',
};

export function AdminStatCards({ cards, onSelect, label = '统计筛选' }: AdminStatCardsProps) {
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
          <span className={`text-2xl font-semibold tabular-nums ${toneText[tone]}`}>
            {typeof value === 'number' ? value.toLocaleString('zh-CN') : value}
          </span>
          {description != null && <span className={`text-xs leading-5 tabular-nums ${uiSurfaces.textSecondary}`}>{description}</span>}
        </button>
      ))}
    </div>
  );
}
