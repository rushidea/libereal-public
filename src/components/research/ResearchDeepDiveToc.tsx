'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type DeepDiveTocItem = {
  id: string;
  number: string;
  label: string;
  description?: string;
};

function TocLinks({
  items,
  activeId,
  onNavigate,
}: {
  items: DeepDiveTocItem[];
  activeId: string;
  onNavigate: (id: string) => void;
}) {
  return (
    <ol className="mt-3 space-y-1">
      {items.map((item) => {
        const active = activeId === item.id;
        return (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              aria-current={active ? 'location' : undefined}
              onClick={() => onNavigate(item.id)}
              className={`flex min-h-[44px] items-center gap-2 border-l-2 py-2 pl-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                active
                  ? 'border-[var(--brand-color-primary)] text-[var(--brand-color-text)]'
                  : 'border-transparent text-[var(--brand-color-text-secondary)] hover:border-[var(--brand-color-border)] hover:text-[var(--brand-color-text)]'
              }`}
            >
              <span className={`self-start font-mono text-[length:var(--type-meta)] leading-5 tabular-nums ${uiSurfaces.textSecondary}`}>{item.number}</span>
              <span className="min-w-0 leading-5 wrap-anywhere">
                {item.label}
                {item.description ? (
                  <span className={`block text-[length:var(--type-meta)] font-normal ${uiSurfaces.textSecondary}`}>{item.description}</span>
                ) : null}
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

export default function ResearchDeepDiveToc({
  items,
  showMobile = true,
  showMobileBackToTop = false,
}: {
  items: DeepDiveTocItem[];
  showMobile?: boolean;
  showMobileBackToTop?: boolean;
}) {
  const [activeId, setActiveId] = useState(items[0]?.id ?? 'page-top');
  const mobileRef = useRef<HTMLDetailsElement>(null);
  const activeItem = useMemo(() => items.find((item) => item.id === activeId) ?? items[0], [activeId, items]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActiveId(visible.target.id);
      },
      { rootMargin: '-18% 0px -72% 0px', threshold: 0 },
    );
    items.forEach((item) => {
      const element = document.getElementById(item.id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, [items]);

  const navigate = (id: string) => {
    setActiveId(id);
    if (mobileRef.current) mobileRef.current.open = false;
  };

  const backToTopClassName = `inline-flex min-h-[44px] items-center text-[length:var(--type-button)] font-medium underline decoration-[var(--brand-color-border)] underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;

  return (
    <>
      <aside className="hidden lg:block" aria-label="本页目录">
        <nav className="sticky top-28 py-12">
          <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>本页目录</p>
          <TocLinks items={items} activeId={activeId} onNavigate={navigate} />
          <a href="#page-top" className={`mt-3 ${backToTopClassName}`}>
            返回页首
          </a>
        </nav>
      </aside>

      {showMobile ? (
        <details ref={mobileRef} className="group sticky top-[var(--site-header-height)] z-30 -mx-4 border-y border-[var(--brand-color-border)] bg-[var(--brand-color-bg-layout)] px-4 lg:hidden sm:-mx-6 sm:px-6">
          <summary className={`flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 py-2 marker:hidden ${uiSurfaces.focusRing}`}>
            <span className="min-w-0">
              <span className={`block text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>本页目录</span>
              <span className={`block text-[length:var(--type-button)] font-medium wrap-anywhere ${uiSurfaces.text}`}>
                <span className="font-mono tabular-nums">{activeItem?.number}</span> · {activeItem?.label}
              </span>
            </span>
            <span className={`shrink-0 text-[length:var(--type-card-title)] leading-none ${uiSurfaces.textSecondary}`} aria-hidden="true">
              <span className="group-open:hidden">+</span><span className="hidden group-open:inline">−</span>
            </span>
          </summary>
          <nav className="border-t border-[var(--brand-color-border)] pb-4" aria-label="移动端页面目录">
            <TocLinks items={items} activeId={activeId} onNavigate={navigate} />
            {showMobileBackToTop ? (
              <a href="#page-top" onClick={() => navigate(items[0]?.id ?? 'page-top')} className={`mt-2 ${backToTopClassName}`}>返回页首</a>
            ) : null}
          </nav>
        </details>
      ) : null}
    </>
  );
}
