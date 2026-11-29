/*! Adapted from BoardUI's MIT-licensed dashboard/stat-cards.tsx.
 * Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI).
 * Source c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89.
 * Full license: public/licenses/BoardUI-MIT.txt.
 * Uses host icons and scoped CSS. Demo defaults and invented deltas removed. */
import type { ComponentType } from 'react';

export type Stat = {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  label: string;
  value: string | null;
  caption: string;
  tone?: 'violet' | 'green' | 'amber' | 'blue';
};

function FooterStatCard({ stat }: { stat: Stat }) {
  return (
    <section className={'hw-stat hw-stat-' + (stat.tone ?? 'violet')} aria-label={stat.label}>
      <div className="hw-stat-heading">
        <span className="hw-stat-icon"><stat.icon aria-hidden="true" /></span>
        <span className="hw-stat-label">{stat.label}</span>
      </div>
      <p className="hw-stat-value">{stat.value ?? '—'}</p>
      <div className="hw-stat-caption">{stat.caption}</div>
    </section>
  );
}

export function StatCards({ stats }: { stats: Stat[] }) {
  return <div className="hw-stats">{stats.map((stat) => <FooterStatCard key={stat.label} stat={stat} />)}</div>;
}
