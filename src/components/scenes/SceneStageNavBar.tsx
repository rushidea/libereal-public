'use client';

import { useEffect, useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type SceneStageNavItem = {
  id: string;
  label: string;
};

type SceneStageNavBarProps = {
  items: readonly SceneStageNavItem[];
};

export default function SceneStageNavBar({ items }: SceneStageNavBarProps) {
  const [activeId, setActiveId] = useState<string>(() => items[0]?.id ?? '');

  useEffect(() => {
    if (items.length === 0) return;

    const elements = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el instanceof HTMLElement);

    if (elements.length === 0) return;

    const visibleRatios = new Map<string, number>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibleRatios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }

        let bestId = '';
        let bestRatio = 0;
        for (const item of items) {
          const ratio = visibleRatios.get(item.id) ?? 0;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = item.id;
          }
        }

        if (bestId) {
          setActiveId(bestId);
          return;
        }

        const firstBelow = elements.find((el) => el.getBoundingClientRect().top >= 80);
        if (firstBelow) {
          const idx = elements.indexOf(firstBelow);
          const candidate = elements[Math.max(0, idx - 1)];
          if (candidate?.id) {
            setActiveId(candidate.id);
          }
        }
      },
      {
        rootMargin: '-20% 0px -55% 0px',
        threshold: [0, 0.15, 0.35, 0.6, 1],
      },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items]);

  if (items.length === 0) return null;

  return (
    <div className="sticky top-[calc(var(--site-header-height)+0.5rem)] z-30 mb-6">
      <nav
        aria-label="实验工作台阶段导航"
        className="rounded-brand-lg border border-[var(--surface-border)] bg-[color-mix(in_srgb,var(--surface-panel)_92%,transparent)] px-2 py-1.5 backdrop-blur-md"
      >
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((item) => {
            const isActive = activeId === item.id;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={() => setActiveId(item.id)}
                aria-current={isActive ? 'location' : undefined}
                className={`inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-brand px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  isActive
                    ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
