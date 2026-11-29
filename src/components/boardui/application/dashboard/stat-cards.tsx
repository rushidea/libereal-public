/* Adapted from BoardUI components/application/dashboard/stat-cards.tsx.
 * MIT · Copyright (c) 2026 Mertcan Dundar Esmergul.
 * Pinned source and exact adaptations: ../../upstream.json. */
'use client';

import { useState, type ComponentType } from 'react';
import { Focusable } from 'react-aria-components';
import { RiInformationFill } from '@remixicon/react';
import { Chip, type ChipColor } from '../../base/badges/chip';
import { Tooltip, TooltipTrigger } from '../../base/tooltip/tooltip';
import { cx } from '../../utils/cx';

export type Stat = {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  label: string;
  value: string | null;
  hint: string;
  badge?: { label: string; color: ChipColor };
};

export function StatHint({ label, hint }: { label: string; hint: string }) {
  const [open, setOpen] = useState(false);
  return <TooltipTrigger delay={200} isOpen={open} onOpenChange={setOpen}>
    <Focusable>
      <button type="button" aria-label={label + '统计口径'} onClick={() => setOpen(!open)}
        className="flex shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground-icon-secondary outline-none transition-colors duration-150 hover:text-foreground-icon-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring">
        <RiInformationFill className="size-4" aria-hidden />
      </button>
    </Focusable>
    <Tooltip size="md">{hint}</Tooltip>
  </TooltipTrigger>;
}

/** Original 132px plain cards. No demo metrics or invented comparisons. */
export function StatCards({ stats, className }: { stats: Stat[]; className?: string }) {
  return <div className="@container w-full"><div className={cx('grid w-full grid-cols-1 gap-4 @min-[480px]:grid-cols-2', stats.length === 3 ? '@min-[780px]:grid-cols-3' : '@min-[960px]:grid-cols-4', className)}>
    {stats.map((stat) => <section key={stat.label} aria-label={stat.label}
      className="flex h-[132px] min-w-0 flex-col items-start justify-between rounded-2xl bg-background-secondary-default p-4">
      <div className="flex w-full items-center justify-between gap-2">
        <span className="flex items-center rounded-md bg-stat-card-icon-background p-1.5">
          <stat.icon className="size-5 shrink-0 text-foreground-icon-primary" aria-hidden />
        </span>
        <StatHint label={stat.label} hint={stat.hint} />
      </div>
      <div className="flex w-full flex-col gap-0.5">
        <p className="w-full text-body-medium text-text-secondary">{stat.label}</p>
        <div className="flex w-full flex-wrap items-center gap-2">
          <p className="text-title-1-medium whitespace-nowrap text-text-primary tabular-nums">{stat.value ?? '—'}</p>
          {stat.badge && <Chip variant="caption" color={stat.badge.color}>{stat.badge.label}</Chip>}
        </div>
      </div>
    </section>)}
  </div></div>;
}
