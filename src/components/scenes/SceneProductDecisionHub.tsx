'use client';

import Link from 'next/link';
import { ExternalLink, ShoppingBag, Target } from 'lucide-react';
import type { SceneDecisionPoint } from '@/data/scenes';
import SceneHashLink from '@/components/scenes/SceneHashLink';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';
import type { SceneUiCopy } from '@/lib/scene-ui-copy';

type SceneProductDecisionHubProps = {
  decisionPoints: SceneDecisionPoint[];
  fallbackProductLinks: { label: string; href: string }[];
  theme: SceneTheme;
  ui: NonNullable<SceneUiCopy['decisions']>;
};

export default function SceneProductDecisionHub({
  decisionPoints,
  fallbackProductLinks,
  ui,
}: SceneProductDecisionHubProps) {
  return (
    <section className={`mb-8 p-4 sm:p-5 ${sceneSurfaceClasses.section}`}>
      <div className="mb-5">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
          <Target className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {ui.sectionBadge}
        </div>
        <h2
          className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
        >
          {ui.title}
        </h2>
        <p className={`mt-1 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
          {ui.subtitle}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {decisionPoints.map((point, index) => {
          const links = point.productLinks?.length ? point.productLinks : fallbackProductLinks;
          return (
            <div
              key={point.title}
              className={`flex flex-col rounded-brand border p-4 transition hover:border-[var(--brand-color-primary-border)] ${sceneSurfaceClasses.subPanel}`}
            >
              <div className="mb-2 flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] text-[length:var(--type-card-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                  {index + 1}
                </span>
                <h3
                  className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
                >
                  {point.title}
                </h3>
              </div>
              <p className={`mb-3 flex-1 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                {point.description}
              </p>
              <div className="mt-auto flex flex-wrap gap-2">
                {links.map((link) => (
                  <SceneHashLink
                    key={link.href}
                    href={link.href}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.focusRing}`}
                  >
                    {link.label}
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                  </SceneHashLink>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className={`mt-4 flex flex-wrap items-center gap-3 rounded-brand border border-dashed px-4 py-3 ${sceneSurfaceClasses.card}`}>
        <p className={`text-[length:var(--type-body)] ${sceneSurfaceClasses.mutedText}`}>已明确需求？</p>
        <Link
          href={ui.browseProductsHref}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand px-3 py-2 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] ${sceneSurfaceClasses.subPanel} ${sceneSurfaceClasses.focusRing}`}
        >
          {ui.browseProducts}
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
        </Link>
        <SceneHashLink
          href="#bundle-selector"
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand bg-[var(--brand-color-primary)] px-3.5 py-2 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] sm:min-h-[36px] ${sceneSurfaceClasses.focusRing}`}
        >
          <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {ui.viewBundles}
        </SceneHashLink>
      </div>
    </section>
  );
}
