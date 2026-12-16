'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Package,
  Sparkles,
} from 'lucide-react';
import type { ProtocolSummary } from '@/data/protocols-summary';
import type { Protocol } from '@/data/protocols-detail';
import { getIcon } from '@/data/protocols-summary';
import { parseProtocolSteps } from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface ProtocolCardProps {
  protocol: ProtocolSummary;
  href?: string;
  isExpanded?: boolean;
  isHeaderOnly?: boolean;
  isLoading?: boolean;
  detailData?: Protocol | null;
  onToggle?: (id: string) => void;
}

const DIFFICULTY_DOT_CLASS: Record<ProtocolSummary['difficulty'], string> = {
  基础: 'bg-[var(--brand-color-success)]',
  中级: 'bg-[var(--brand-color-warning)]',
  高级: 'bg-[var(--brand-color-error)]',
};

export default function ProtocolCard({
  protocol,
  href,
  isExpanded = false,
  isHeaderOnly = true,
  isLoading = false,
  detailData = null,
  onToggle,
}: ProtocolCardProps) {
  const Icon = useMemo(() => getIcon(protocol.icon), [protocol.icon]);
  const dotClass = DIFFICULTY_DOT_CLASS[protocol.difficulty] ?? 'bg-[var(--brand-color-neutral)]';

  if (isExpanded && !isHeaderOnly) {
    const parsed = detailData ? parseProtocolSteps(detailData.steps) : null;

    return (
      <div className="p-5 sm:p-6">
        <div className="flex items-start gap-3.5 pr-12">
          <div className="libereal-icon-tile h-11 w-11 shrink-0">
            {/* eslint-disable-next-line react-hooks/static-components */}
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
              {protocol.title}
            </h3>
            <div className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
              <span className={`inline-flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                <span>{protocol.difficulty}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{protocol.category}</span>
              <span aria-hidden="true">·</span>
              <span>{protocol.duration}</span>
              {parsed ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>共 {parsed.totalSteps} 步</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <p className={`mt-4 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
          {detailData?.description ?? protocol.description}
        </p>

        {isLoading ? (
          <div role="status" aria-label="正在加载详情" className="mt-6 space-y-3 py-2">
            <div className={`${uiSurfaces.skeleton} h-4 w-3/4`} />
            <div className={`${uiSurfaces.skeleton} h-4 w-5/6`} />
            <div className={`${uiSurfaces.skeleton} h-4 w-2/3`} />
          </div>
        ) : detailData && parsed ? (
          <div className="mt-6 space-y-6">
            <section className="border-t border-[var(--brand-color-hairline)] pt-5">
              <h4 className={`mb-4 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                实验步骤
              </h4>
              <div className="space-y-5">
                {parsed.sections.map((section, sIdx) => (
                  <div key={sIdx}>
                    {section.title ? (
                      <div className="mb-2.5 flex items-center gap-2">
                        <span className="rounded bg-[var(--brand-color-primary-bg)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                          阶段 {sIdx + 1}
                        </span>
                        <h5 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                          {section.title}
                        </h5>
                      </div>
                    ) : null}
                    <ol className="space-y-2.5">
                      {section.items.map((step) => (
                        <li key={step.index} className="grid grid-cols-[26px_minmax(0,1fr)] items-start gap-x-3">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                            {step.index}
                          </span>
                          <span className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                            {step.text}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>

            {detailData.tips && detailData.tips.length > 0 ? (
              <section className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] border-l-[3px] border-l-[var(--brand-color-warning)] bg-[var(--brand-color-warning-bg)] p-4">
                <h4 className={`mb-2.5 flex items-center gap-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  <AlertTriangle className="h-4 w-4 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
                  <span>注意事项</span>
                </h4>
                <ul className="space-y-2">
                  {detailData.tips.map((tip, idx) => (
                    <li key={idx} className={`grid grid-cols-[16px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {detailData.communityTips && detailData.communityTips.length > 0 ? (
              <section className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
                <h4 className={`mb-2.5 flex items-center gap-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  <Sparkles className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                  <span>社区实战小窍门</span>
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

            {detailData.relatedProducts && detailData.relatedProducts.length > 0 ? (
              <div>
                <h4 className={`mb-2.5 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  相关产品
                </h4>
                <div className="flex flex-wrap gap-2">
                  {detailData.relatedProducts.map((product, idx) => (
                    <Link
                      key={idx}
                      href={`/products?search=${encodeURIComponent(product.code)}`}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                    >
                      <Package className={`h-3.5 w-3.5 ${uiSurfaces.textSecondary}`} aria-hidden="true" />
                      <span className="text-[length:var(--type-card-button)] font-medium">{product.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  const cardContent = (
    <div className="flex h-full flex-col p-5">
      <div className="mb-3 flex items-start gap-3">
        <div className="libereal-icon-tile h-10 w-10 shrink-0">
          {/* eslint-disable-next-line react-hooks/static-components */}
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className={`line-clamp-2 pt-0.5 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}>
          {protocol.title}
        </h3>
      </div>

      <p className={`mb-4 line-clamp-2 text-[length:var(--type-card-body)] font-normal leading-[1.55] ${uiSurfaces.textSecondary}`}>
        {protocol.description}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
        <div className={`flex min-w-0 items-center gap-1.5 truncate text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
          <span className={`shrink-0 ${uiSurfaces.textSecondary}`}>{protocol.difficulty}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{protocol.category}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{protocol.duration}</span>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)]">
          <span>查看方案</span>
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
      onClick={() => onToggle?.(protocol.id)}
      className={shellClassName}
    >
      {cardContent}
    </button>
  );
}
