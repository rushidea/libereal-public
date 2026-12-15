import { uiSurfaces } from '@/lib/ui-surfaces';
import styles from './primitives.module.css';

export type StepIndicatorProps = {
  steps: readonly string[];
  currentStep: number;
  label?: string;
  className?: string;
};

export function StepIndicator({ steps, currentStep, label = '进度', className = '' }: StepIndicatorProps) {
  return (
    <ol aria-label={label} role="list" className={`dv-step-indicator min-w-0 flex-wrap text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary} ${className}`}>
      {steps.map((step, index) => {
        const state = index === currentStep ? 'current' : index < currentStep ? 'done' : 'upcoming';
        return (
          <li key={index} aria-current={state === 'current' ? 'step' : undefined} className="flex min-w-0 max-w-full items-center gap-2">
            {index > 0 && <span className="dv-step-rail min-w-2" aria-hidden="true" />}
            <span aria-hidden="true" className={`dv-step-node ${styles.stepNode} shrink-0 tabular-nums`} data-state={state}>{index + 1}</span>
            <span className="min-w-0 break-words">{step}</span>
            {state === 'done' && <span className="sr-only">（已完成）</span>}
          </li>
        );
      })}
    </ol>
  );
}
