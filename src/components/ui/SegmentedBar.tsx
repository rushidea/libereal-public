import { uiSurfaces } from '@/lib/ui-surfaces';

type Tone = 'primary' | 'success' | 'warning' | 'error' | 'info' | 'neutral';

const colors: Record<Tone, string> = {
  primary: 'bg-[var(--brand-color-primary)]',
  success: 'bg-[var(--brand-color-success)]',
  warning: 'bg-[var(--brand-color-warning)]',
  error: 'bg-[var(--brand-color-error)]',
  info: 'bg-[var(--brand-color-info)]',
  neutral: 'bg-[var(--brand-color-text-secondary)]',
};

export type SegmentedBarProps = {
  label: string;
  segments: readonly { label: string; value: number; tone?: Tone }[];
  className?: string;
};

export function SegmentedBar({ label, segments, className = '' }: SegmentedBarProps) {
  const positive = segments.filter(({ value }) => Number.isFinite(value) && value > 0);
  const largest = positive.reduce((max, { value }) => Math.max(max, value), 0);
  const visible = positive.map((item) => ({ ...item, weight: item.value / largest })).filter(({ weight }) => weight > 0);

  return (
    <div role="group" aria-label={label} className={`min-w-0 ${className}`}>
      <div aria-hidden="true" className="dv-segmented-bar">
        {visible.map(({ label: name, weight, tone = 'primary' }, index) => (
          <span key={`${name}-${index}`} style={{ flex: weight }} className={`min-w-0 ${colors[tone]}`} />
        ))}
      </div>
      {visible.length ? (
        <ul role="list" className={`mt-2 flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
          {visible.map(({ label: name, value, tone = 'primary' }, index) => (
            <li key={`${name}-${index}`} className="flex min-w-0 items-center gap-2">
              <span className={`dv-status-dot ${colors[tone]}`} aria-hidden="true" />
              <span className="min-w-0 break-words">{name} {value}</span>
            </li>
          ))}
        </ul>
      ) : <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>暂无数据</span>}
    </div>
  );
}
