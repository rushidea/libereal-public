'use client';

import { Check, ChevronRight } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type WorkflowStageNode = {
  id: string;
  index: number;
  title: string;
  completedSteps: number;
  totalSteps: number;
};

export interface ProtocolWorkflowStripProps {
  stages: readonly WorkflowStageNode[];
  activeStageId?: string;
  onSelectStage?: (stageId: string) => void;
}

export default function ProtocolWorkflowStrip({
  stages,
  activeStageId,
  onSelectStage,
}: ProtocolWorkflowStripProps) {
  const shouldRender =
    stages.length >= 2 || stages.some((stage) => Boolean(stage.title.trim()));

  if (!shouldRender) {
    return null;
  }

  const handleSelect = (stageId: string) => {
    onSelectStage?.(stageId);

    const target = document.getElementById(stageId);
    if (!target) {
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

    target.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <nav
      aria-label="实验流程阶段定位"
      className={`min-w-0 border-b border-[var(--brand-color-hairline)] pb-4`}
    >
      <p
        className={`mb-2.5 text-[length:var(--type-meta)] font-normal ${uiSurfaces.textSecondary}`}
      >
        实验流程概览 · 点击阶段快速定位
      </p>
      <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ol className="flex w-max min-w-full items-center gap-1.5 py-0.5">
          {stages.map((stage, idx) => {
            const isActive = activeStageId === stage.id;
            const isCompleted =
              stage.totalSteps > 0 && stage.completedSteps >= stage.totalSteps;
            const stageNumber = String(stage.index).padStart(2, '0');
            const label = stage.title.trim() || `阶段 ${stageNumber}`;

            return (
              <li key={stage.id} className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelect(stage.id)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-[var(--brand-border-radius)] border px-3 py-1.5 text-[length:var(--type-card-button)] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[var(--brand-motion-ease-out)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 sm:min-h-[38px] ${uiSurfaces.focusRing} ${
                    isActive
                      ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text)]'
                      : isCompleted
                        ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text)] hover:bg-[var(--brand-color-bg-hover)]'
                        : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)]'
                  }`}
                >
                  <span
                    className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 font-mono text-[length:var(--type-card-meta)] font-medium tabular-nums ${
                      isCompleted
                        ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                        : isActive
                          ? 'border border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-interactive)]'
                          : 'bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)]'
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      stageNumber
                    )}
                  </span>
                  <span className="whitespace-nowrap">{label}</span>
                </button>
                {idx < stages.length - 1 ? (
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 ${uiSurfaces.textQuaternary}`}
                    aria-hidden="true"
                  />
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
