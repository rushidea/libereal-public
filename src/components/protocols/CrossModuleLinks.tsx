'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface ResearchTrendWetLabLinksProps {
  protocols: readonly {
    id: string;
    title: string;
    category: string;
    difficulty: string;
  }[];
  buffers: readonly {
    id: string;
    name: string;
  }[];
}

export function ResearchTrendWetLabLinks({
  protocols,
  buffers,
}: ResearchTrendWetLabLinksProps) {
  if (protocols.length === 0 && buffers.length === 0) {
    return null;
  }

  const hasBoth = protocols.length > 0 && buffers.length > 0;

  return (
    <div
      className={`mt-5 border-t border-[var(--brand-color-border)] pt-4 ${
        hasBoth ? 'grid gap-5 sm:grid-cols-2' : 'grid gap-5'
      }`}
    >
      {protocols.length > 0 ? (
        <div className="min-w-0">
          <h3
            className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text}`}
          >
            配套站内实验方案
          </h3>
          <ul className="mt-2 space-y-1">
            {protocols.map((protocol) => (
              <li key={protocol.id} className="min-w-0">
                <Link
                  href={`/protocols/${protocol.id}`}
                  className={`inline-flex min-h-[44px] items-center text-[length:var(--type-button)] font-medium hover:underline hover:underline-offset-4 sm:min-h-[32px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                >
                  <span className="wrap-anywhere">{protocol.title}</span>
                </Link>
                <p
                  className={`-mt-1 pb-1 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary} sm:mt-0 sm:pb-0`}
                >
                  {protocol.category} · {protocol.difficulty}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {buffers.length > 0 ? (
        <div className="min-w-0">
          <h3
            className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text}`}
          >
            常用缓冲液配方
          </h3>
          <ul className="mt-2 space-y-1">
            {buffers.map((buffer) => (
              <li key={buffer.id} className="min-w-0">
                <Link
                  href={`/protocols/buffers/${buffer.id}`}
                  className={`inline-flex min-h-[44px] items-center text-[length:var(--type-button)] font-medium hover:underline hover:underline-offset-4 sm:min-h-[32px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                >
                  <span className="wrap-anywhere">{buffer.name}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-1">
            <Link
              href="/protocols?tab=buffers"
              className={`inline-flex min-h-[44px] items-center gap-1 text-[length:var(--type-card-meta)] font-medium hover:underline hover:underline-offset-4 sm:min-h-[28px] ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
            >
              <span>浏览缓冲液配方库</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface BufferApplicableProtocolsSectionProps {
  protocols: readonly {
    id: string;
    title: string;
    category: string;
  }[];
}

const INITIAL_VISIBLE_PROTOCOLS = 4;

export function BufferApplicableProtocolsSection({
  protocols,
}: BufferApplicableProtocolsSectionProps) {
  const [expanded, setExpanded] = useState(false);

  if (protocols.length === 0) {
    return null;
  }

  const canCollapse = protocols.length > INITIAL_VISIBLE_PROTOCOLS;
  const visibleProtocols =
    canCollapse && !expanded
      ? protocols.slice(0, INITIAL_VISIBLE_PROTOCOLS)
      : protocols;

  return (
    <section
      aria-label="适用实验方案"
      className={`${uiSurfaces.panel} min-w-0 p-5 sm:p-6`}
    >
      <h2
        className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
      >
        适用实验方案
      </h2>

      <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {visibleProtocols.map((protocol) => (
          <li key={protocol.id} className="min-w-0">
            <Link
              href={`/protocols/${protocol.id}`}
              className={`group flex min-h-[44px] h-full items-center justify-between gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
            >
              <span className="min-w-0">
                <span
                  className={`block wrap-anywhere text-[length:var(--type-card-body)] font-medium leading-[1.4] ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}
                >
                  {protocol.title}
                </span>
                <span
                  className={`mt-0.5 block text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}
                >
                  {protocol.category}
                </span>
              </span>
              <ArrowRight
                className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>

      {canCollapse ? (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[var(--brand-border-radius)] px-2 text-[length:var(--type-button)] font-medium transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:min-h-[36px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
          >
            {expanded ? (
              <>
                <span>收起部分方案</span>
                <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              </>
            ) : (
              <>
                <span>展开更多适用方案</span>
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      ) : null}
    </section>
  );
}
