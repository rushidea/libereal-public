'use client';

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

type Citation = { number: number; id: string; title: string };

export type ResearchReference = Citation & {
  metaLine: string;
  contextLine?: string;
  sourceTypeLabel?: string;
  url: string;
  linkLabel: string;
};

const focusReferenceEvent = 'libereal:focus-reference';

function openReference(number: number) {
  const reference = document.getElementById(`ref-${number}`);
  const disclosure = document.getElementById('references-disclosure');
  if (!reference || !(disclosure instanceof HTMLDetailsElement)) return null;

  disclosure.open = true;
  return reference;
}

function scrollToReference(reference: HTMLElement, smooth: boolean) {
  reference.focus({ preventScroll: true });
  reference.scrollIntoView({
    block: 'start',
    behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
  });
}

function followCitation(event: MouseEvent<HTMLAnchorElement>, number: number) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  const reference = openReference(number);
  if (!reference) return;

  event.preventDefault();
  const hash = event.currentTarget.hash;
  if (window.location.hash !== hash) window.history.pushState(null, '', hash);
  window.dispatchEvent(new CustomEvent(focusReferenceEvent, { detail: { number } }));
  window.requestAnimationFrame(() => scrollToReference(reference, true));
}

export function CitationAnchorLinks({ references }: { references: readonly Citation[] }) {
  if (references.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap gap-x-1" role="group" aria-label="本段引用">
      {references.map((reference) => (
        <a
          key={reference.id}
          href={`#ref-${reference.number}`}
          onClick={(event) => followCitation(event, reference.number)}
          title={reference.title}
          aria-label={`定位参考文献 ${reference.number}：${reference.title}`}
          className={`inline-flex min-h-[44px] min-w-[36px] items-center justify-center font-mono text-[length:var(--type-card-button)] font-medium tabular-nums underline decoration-[var(--brand-color-border)] underline-offset-2 sm:min-h-[32px] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
        >
          [{reference.number}]
        </a>
      ))}
    </div>
  );
}

export function InteractiveReferencesSection({
  references,
  heading,
  description,
}: {
  references: readonly ResearchReference[];
  heading: ReactNode;
  description: string;
}) {
  const [highlightedNumber, setHighlightedNumber] = useState<number | null>(null);

  useEffect(() => {
    let highlightTimer: number | undefined;
    let hashFrame: number | undefined;

    function highlightReference(number: number) {
      window.clearTimeout(highlightTimer);
      setHighlightedNumber(number);
      highlightTimer = window.setTimeout(() => setHighlightedNumber(null), 1800);
    }

    function handleFocusReference(event: Event) {
      const number = (event as CustomEvent<{ number: number }>).detail?.number;
      if (Number.isInteger(number) && openReference(number)) highlightReference(number);
    }

    function followHash() {
      if (hashFrame !== undefined) window.cancelAnimationFrame(hashFrame);
      const match = /^#ref-(\d+)$/.exec(window.location.hash);
      if (!match) return;

      const number = Number(match[1]);
      hashFrame = window.requestAnimationFrame(() => {
        const reference = openReference(number);
        if (!reference) return;
        highlightReference(number);
        scrollToReference(reference, false);
      });
    }

    window.addEventListener(focusReferenceEvent, handleFocusReference);
    window.addEventListener('hashchange', followHash);
    followHash();
    return () => {
      window.removeEventListener(focusReferenceEvent, handleFocusReference);
      window.removeEventListener('hashchange', followHash);
      window.clearTimeout(highlightTimer);
      if (hashFrame !== undefined) window.cancelAnimationFrame(hashFrame);
    };
  }, []);

  return (
    <section id="references" aria-labelledby="references-heading" className="scroll-mt-20 py-12 lg:scroll-mt-6 sm:py-16">
      {heading}
      <p className={`mt-3 max-w-3xl text-[length:var(--type-body)] font-normal leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
        {description}
      </p>
      <details id="references-disclosure" className="group mt-6 border-y border-[var(--brand-color-border)]">
        <summary className={`flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 py-3 text-[length:var(--type-button)] font-medium tabular-nums marker:hidden ${uiSurfaces.text} ${uiSurfaces.focusRing}`}>
          <span>
            <span className="group-open:hidden">展开查看</span>
            <span className="hidden group-open:inline">收起</span>
            {' '}{references.length} 篇参考文献
          </span>
          <span aria-hidden="true" className={uiSurfaces.textSecondary}>
            <span className="group-open:hidden">+</span>
            <span className="hidden group-open:inline">−</span>
          </span>
        </summary>
        <ol className="divide-y divide-[var(--brand-color-border)] border-t border-[var(--brand-color-border)]">
          {references.map((reference) => (
            <li
              key={reference.id}
              id={`ref-${reference.number}`}
              tabIndex={-1}
              className={`grid scroll-mt-20 grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-sm px-2 py-4 tabular-nums motion-safe:transition-[background-color,box-shadow] lg:scroll-mt-6 ${uiSurfaces.focusRing} ${
                reference.number === highlightedNumber
                  ? 'bg-[var(--brand-color-primary-bg)] ring-1 ring-inset ring-[var(--brand-color-primary)] dark:bg-[var(--brand-color-bg-active)] dark:ring-[var(--brand-color-focus-ring-readable)]'
                  : ''
              }`}
            >
              <span className={`font-mono text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>[{reference.number}]</span>
              <div className="wrap-anywhere">
                <p className={`libereal-heading-balance text-[length:var(--type-body)] font-medium leading-[var(--type-leading-body)] ${uiSurfaces.text}`}>
                  {reference.title}
                </p>
                <p className={`mt-1 text-[length:var(--type-meta)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>{reference.metaLine}</p>
                {reference.contextLine ? (
                  <p className={`mt-1 text-[length:var(--type-meta)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>{reference.contextLine}</p>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-3">
                  {reference.sourceTypeLabel ? (
                    <span className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>{reference.sourceTypeLabel}</span>
                  ) : null}
                  <a
                    href={reference.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex min-h-[44px] max-w-full items-center text-[length:var(--type-button)] font-medium underline decoration-[var(--brand-color-border)] underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    {reference.linkLabel}
                  </a>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
