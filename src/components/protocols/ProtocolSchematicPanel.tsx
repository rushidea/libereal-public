'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Compass } from 'lucide-react';
import type { ProtocolSchematicEntry } from '@/components/protocols/schematics';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface ProtocolSchematicPanelProps {
  schematic: ProtocolSchematicEntry;
}

export default function ProtocolSchematicPanel({
  schematic,
}: ProtocolSchematicPanelProps) {
  const [expanded, setExpanded] = useState(true);

  return (
    <section
      aria-label={`实验原理与关键结构示意：${schematic.title}`}
      className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Compass
              className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
              aria-hidden="true"
            />
            <h2
              className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
            >
              {schematic.title}
            </h2>
          </div>
          {schematic.subtitle ? (
            <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
              {schematic.subtitle}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-[var(--brand-border-radius)] px-2.5 text-[length:var(--type-meta)] font-medium transition-colors hover:bg-[var(--brand-color-bg-hover)] sm:min-h-[34px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
        >
          <span>{expanded ? '收起示意图' : '展开示意图'}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded ? (
        <div className="mt-4">
          <div className="overflow-x-auto rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] p-2.5 sm:p-3.5">
            <div className="min-w-[580px] sm:min-w-0">{schematic.renderSvg()}</div>
          </div>
          {schematic.caption ? (
            <p
              className={`mt-2.5 text-[length:var(--type-meta)] leading-[1.55] ${uiSurfaces.textSecondary}`}
            >
              {schematic.caption}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
