'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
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
  items: readonly DeepDiveTocItem[];
  activeId: string;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, id: string) => void;
}) {
  return (
    <ol className="space-y-1">
      {items.map((item) => {
        const active = activeId === item.id;
        return (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              aria-current={active ? 'location' : undefined}
              onClick={(event) => onNavigate(event, item.id)}
              className={`${uiSurfaces.focusRing} flex min-h-[44px] min-w-0 items-center gap-3 rounded-sm border-l-2 px-3 py-2 text-[length:var(--type-button)] ring-inset transition-colors ${
                active
                  ? `border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-subtle)] font-medium ${uiSurfaces.text}`
                  : `border-transparent ${uiSurfaces.textSecondary} hover:bg-[var(--brand-color-bg-subtle)]`
              }`}
            >
              <span aria-hidden="true" className={`shrink-0 tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>{item.number}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {item.label}
                {item.description && (
                  <span className={`mt-1 block text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>{item.description}</span>
                )}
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
  hasSiteHeader = true,
  showMobileBackToTop = false,
}: {
  items: readonly DeepDiveTocItem[];
  showMobile?: boolean;
  hasSiteHeader?: boolean;
  showMobileBackToTop?: boolean;
}) {
  const [activeId, setActiveId] = useState(items[0]?.id ?? 'page-top');
  const mobileRef = useRef<HTMLDetailsElement>(null);
  const activeItem = items.find((item) => item.id === activeId) ?? items[0];

  useEffect(() => {
    function readFragment() {
      const hash = window.location.hash.slice(1);
      const match = items.find(({ id }) => hash === id || hash === encodeURIComponent(id));
      if (match) setActiveId(match.id);
      if (!hash || hash === 'page-top') setActiveId(items[0]?.id ?? 'page-top');
    }

    window.addEventListener('hashchange', readFragment);
    readFragment();

    const observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActiveId(visible.target.id);
      },
      { rootMargin: '-22% 0px -65% 0px', threshold: 0 },
    );
    items.forEach((item) => {
      const element = document.getElementById(item.id);
      if (element) observer?.observe(element);
    });

    return () => {
      window.removeEventListener('hashchange', readFragment);
      observer?.disconnect();
    };
  }, [items]);

  const navigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const destination = document.getElementById(id);
    if (!destination) return;
    setActiveId(id === 'page-top' ? (items[0]?.id ?? 'page-top') : id);
    if (mobileRef.current) mobileRef.current.open = false;
    destination.focus({ preventScroll: true });
    if (id === 'page-top') {
      // Keep native fragment history and align the start after the disclosure closes.
      window.requestAnimationFrame(() => {
        if (destination.isConnected) {
          destination.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      });
    }
  };

  const topLink = (
    <a
      href="#page-top"
      onClick={(event) => navigate(event, 'page-top')}
      className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} mt-2 inline-flex min-h-[44px] items-center`}
    >
      返回页首
    </a>
  );

  return (
    <>
      <aside className="hidden min-w-0 lg:block">
        <nav aria-label="本页目录" className={`${hasSiteHeader ? 'sticky top-[calc(var(--site-header-height)+var(--site-header-gap))]' : 'sticky top-4'} max-h-[calc(100dvh-var(--site-header-height)-var(--site-header-gap)-24px)] overflow-y-auto py-4`}>
          <p className={`mb-3 pl-3 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>本页目录</p>
          <TocLinks items={items} activeId={activeId} onNavigate={navigate} />
          {topLink}
        </nav>
      </aside>

      {showMobile && (
        <details ref={mobileRef} className={`group ${hasSiteHeader ? 'sticky top-[var(--site-header-height)]' : 'sticky top-0'} z-30 border-y ${uiSurfaces.border} ${uiSurfaces.bgContainer} lg:hidden`}>
          <summary className={`${uiSurfaces.focusRing} flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 ring-inset marker:hidden`}>
            <span className="min-w-0">
              <span className={`block text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>本页目录</span>
              <span className={`block truncate text-[length:var(--type-button)] font-medium tabular-nums ${uiSurfaces.text}`}>{activeItem?.number} · {activeItem?.label}</span>
            </span>
            <span className={`shrink-0 text-[18px] leading-none ${uiSurfaces.textSecondary}`} aria-hidden="true">
              <span className="group-open:hidden">+</span><span className="hidden group-open:inline">−</span>
            </span>
          </summary>
          <nav className={`max-h-[50dvh] overflow-y-auto overscroll-contain border-t px-2 py-2 ${uiSurfaces.border}`} aria-label="移动端页面目录">
            <TocLinks items={items} activeId={activeId} onNavigate={navigate} />
            {showMobileBackToTop && topLink}
          </nav>
        </details>
      )}
    </>
  );
}
