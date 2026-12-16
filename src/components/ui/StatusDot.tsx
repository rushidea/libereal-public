import { uiSurfaces } from '@/lib/ui-surfaces';

type StatusTone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

const tones: Record<StatusTone, string> = {
  neutral: 'bg-[var(--brand-color-text-secondary)]',
  success: 'bg-[var(--brand-color-success)]',
  warning: 'bg-[var(--brand-color-warning)]',
  error: 'bg-[var(--brand-color-error)]',
  info: 'bg-[var(--brand-color-info)]',
};

export type StatusDotProps = { label: string; tone?: StatusTone; className?: string };

export function StatusDot({ label, tone = 'neutral', className = '' }: StatusDotProps) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} ${className}`}>
      <span aria-hidden="true" className={`dv-status-dot ${tones[tone]}`} />
      <span className="min-w-0 break-words">{label}</span>
    </span>
  );
}
