'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  Thermometer,
} from 'lucide-react';
import type { BufferSummary } from '@/data/buffers-summary';
import type { BufferDetail } from '@/data/buffers-detail';
import { getBufferIcon } from '@/data/buffers-summary';
import { scaleBufferAmount } from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface BufferCardProps {
  buffer: BufferSummary;
  href?: string;
  isExpanded?: boolean;
  isHeaderOnly?: boolean;
  isLoading?: boolean;
  detailData?: BufferDetail | null;
  onToggle?: (id: string) => void;
}

export default function BufferCard({
  buffer,
  href,
  isExpanded = false,
  isHeaderOnly = true,
  isLoading = false,
  detailData = null,
  onToggle,
}: BufferCardProps) {
  const [concentrationMultiplier, setConcentrationMultiplier] = useState(1);
  const Icon = useMemo(() => getBufferIcon(buffer.icon), [buffer.icon]);

  const multipliers = detailData?.concentrationMultipliers ?? buffer.concentrationMultipliers;
  const hasConcentrationSelector = Boolean(multipliers && multipliers.length > 0);
  const activeMult = hasConcentrationSelector && multipliers?.includes(concentrationMultiplier)
    ? concentrationMultiplier
    : 1;

  if (isExpanded && !isHeaderOnly) {
    return (
      <div className="p-5 sm:p-6">
        <div className="flex items-start gap-3.5 pr-12">
          <div className="libereal-icon-tile h-11 w-11 shrink-0">
            {/* eslint-disable-next-line react-hooks/static-components */}
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
              {buffer.name}
            </h3>
            <div className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textQuaternary}`}>
              <span className={`inline-flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
                <span>{buffer.category}</span>
              </span>
              {hasConcentrationSelector && multipliers ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>支持 {multipliers.map((m) => `${m}×`).join(' / ')} 浓度换算</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <p className={`mt-4 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
          {detailData?.description ?? buffer.description}
        </p>

        {isLoading ? (
          <div className="mt-6 space-y-3 py-2">
            <div className={`${uiSurfaces.skeleton} h-4 w-3/4`} />
            <div className={`${uiSurfaces.skeleton} h-4 w-5/6`} />
            <div className={`${uiSurfaces.skeleton} h-4 w-2/3`} />
          </div>
        ) : detailData ? (
          <div className="mt-6 space-y-6">
            <section className="border-t border-[var(--brand-color-hairline)] pt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                    配方成分
                  </h4>
                  {activeMult !== 1 ? (
                    <p className="mt-0.5 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-interactive)]">
                      已按 {activeMult}× 浓度换算用量
                    </p>
                  ) : null}
                </div>

                {hasConcentrationSelector && multipliers ? (
                  <div
                    role="group"
                    aria-label="浓度档位"
                    className="inline-flex flex-wrap items-center gap-1 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-1"
                  >
                    {multipliers.map((mult) => {
                      const isActive = activeMult === mult;
                      return (
                        <button
                          key={mult}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => setConcentrationMultiplier(mult)}
                          className={`min-h-[44px] rounded-[var(--brand-border-radius-sm)] px-3 text-[length:var(--type-meta)] font-medium tabular-nums transition-colors ${uiSurfaces.focusRing} ${
                            isActive
                              ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                              : `${uiSurfaces.textSecondary} hover:bg-[var(--brand-color-bg-hover)]`
                          }`}
                        >
                          {mult}×
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--brand-color-hairline)]">
                      <th className={`py-2 text-left text-[length:var(--type-meta)] font-medium ${uiSurfaces.textQuaternary}`}>
                        成分名称
                      </th>
                      <th className={`py-2 text-right text-[length:var(--type-meta)] font-medium tabular-nums ${uiSurfaces.textQuaternary}`}>
                        参考用量（{activeMult}×）
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailData.components.map((comp, idx) => (
                      <tr key={idx} className="border-b border-[var(--brand-color-hairline)] last:border-b-0">
                        <td className={`py-2.5 text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                          {comp.name}
                        </td>
                        <td
                          className={`py-2.5 text-right font-mono text-[length:var(--type-body)] font-medium tabular-nums ${
                            activeMult !== 1 ? uiSurfaces.textInteractive : uiSurfaces.textSecondary
                          }`}
                        >
                          {scaleBufferAmount(comp.amount, activeMult)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h4 className={`mb-3 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                配制步骤
              </h4>
              <ol className="space-y-2.5">
                {detailData.preparation.map((step, idx) => (
                  <li key={idx} className="grid grid-cols-[26px_minmax(0,1fr)] items-start gap-x-3">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                      {idx + 1}
                    </span>
                    <span className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                      {step}
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            {detailData.storage ? (
              <section className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
                <h4 className={`mb-1 flex items-center gap-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  <Thermometer className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                  <span>保存条件</span>
                </h4>
                <p className={`text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                  {detailData.storage}
                </p>
              </section>
            ) : null}

            {detailData.notes && detailData.notes.length > 0 ? (
              <section className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] border-l-[3px] border-l-[var(--brand-color-warning)] bg-[var(--brand-color-warning-bg)] p-4">
                <h4 className={`mb-2.5 flex items-center gap-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  <AlertTriangle className="h-4 w-4 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
                  <span>注意事项</span>
                </h4>
                <ul className="space-y-2">
                  {detailData.notes.map((note, idx) => (
                    <li key={idx} className={`grid grid-cols-[16px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {detailData.communityTips && detailData.communityTips.length > 0 ? (
              <section className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
                <h4 className={`mb-2.5 flex items-center gap-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  <Sparkles className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                  <span>社区配制小窍门</span>
                </h4>
                <ul className="space-y-2">
                  {detailData.communityTips.map((tip, idx) => (
                    <li key={idx} className={`grid grid-cols-[16px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  const multiplierText =
    multipliers && multipliers.length > 1
      ? `支持 ${multipliers.map((m) => `${m}×`).join('/')} 换算`
      : '标准 1× 配方';

  const cardContent = (
    <div className="flex h-full flex-col p-5">
      <div className="mb-3 flex items-start gap-3">
        <div className="libereal-icon-tile h-10 w-10 shrink-0">
          {/* eslint-disable-next-line react-hooks/static-components */}
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className={`line-clamp-2 pt-0.5 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}>
          {buffer.name}
        </h3>
      </div>

      <p className={`mb-4 line-clamp-2 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>
        {buffer.description}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
        <div className={`flex min-w-0 items-center gap-1.5 truncate text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textQuaternary}`}>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
          <span className={`shrink-0 ${uiSurfaces.textSecondary}`}>{buffer.category}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{multiplierText}</span>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)]">
          <span>查看配方</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--brand-motion-ease-out)] group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </div>
    </div>
  );

  const shellClassName = `group block h-full w-full text-left rounded-[var(--brand-border-radius-lg)] transition-[transform,border-color,box-shadow] duration-200 ease-[var(--brand-motion-ease-out)] hover:-translate-y-0.5 hover:border-[var(--brand-color-primary-border-hover)] hover:shadow-[var(--shadow-panel-strong)] active:scale-[0.985] motion-reduce:transform-none ${uiSurfaces.panel} ${uiSurfaces.focusRing}`;

  if (href) {
    return (
      <Link href={href} className={shellClassName}>
        {cardContent}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onToggle?.(buffer.id)}
      className={shellClassName}
    >
      {cardContent}
    </button>
  );
}
