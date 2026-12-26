'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { SiteOverviewGroup, SiteOverviewItem } from './SiteOverviewPage';

function OverviewLink({ item }: { item: SiteOverviewItem }) {
  return (
    <Link
      href={item.href}
      className={`group flex min-h-[44px] items-center justify-between gap-3 border-b border-[var(--brand-color-border-secondary)] py-3 last:border-b-0 ${uiSurfaces.focusRing}`}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          className={`text-[length:var(--type-body)] font-medium transition-colors group-hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.titleText}`}
        >
          {item.label}
        </span>
        {item.description ? (
          <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
            {item.description}
          </span>
        ) : null}
      </span>
      <ArrowRight
        className={`h-4 w-4 shrink-0 opacity-75 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 ${uiSurfaces.textInteractive}`}
        aria-hidden="true"
      />
    </Link>
  );
}

type SiteOverviewGroupCardProps = {
  group: SiteOverviewGroup;
  collapsibleOnMobile?: boolean;
};

export default function SiteOverviewGroupCard({
  group,
  collapsibleOnMobile = false,
}: SiteOverviewGroupCardProps) {
  const [open, setOpen] = useState(false);
  const panelId = `overview-group-${group.id}`;

  if (!collapsibleOnMobile) {
    return (
      <section className={`flex h-full flex-col gap-3 rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panel}`}>
        <h2
          className={`border-b border-[var(--brand-color-border)] pb-2.5 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}
        >
          {group.label}
        </h2>
        <div className="flex flex-col">
          {group.items.map((item) => (
            <OverviewLink key={item.id} item={item} />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className={`flex h-full flex-col gap-3 rounded-brand-lg p-4 sm:p-6 ${uiSurfaces.panel}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex min-h-[44px] w-full items-center justify-between gap-3 text-left md:hidden ${open ? 'border-b border-[var(--brand-color-border)] pb-2.5' : ''} ${uiSurfaces.focusRing}`}
      >
        <span className={`min-w-0 truncate text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
          {group.label}
        </span>
        <span className={`flex shrink-0 items-center gap-1.5 text-xs font-medium ${uiSurfaces.mutedText}`}>
          <span>{group.items.length} 项</span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      <h2
        className={`hidden border-b border-[var(--brand-color-border)] pb-2.5 text-[length:var(--type-card-title)] font-medium md:block ${uiSurfaces.titleText}`}
      >
        {group.label}
      </h2>

      <div id={panelId} className={`${open ? 'flex' : 'hidden'} flex-col md:flex`}>
        {group.items.map((item) => (
          <OverviewLink key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}
