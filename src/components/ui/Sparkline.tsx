import { uiSurfaces } from '@/lib/ui-surfaces';

export type SparklineProps = {
  values: readonly number[];
  label: string;
  className?: string;
};

export function Sparkline({ values, label, className = '' }: SparklineProps) {
  if (values.length < 2 || values.some((value) => !Number.isFinite(value))) {
    return (
      <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} ${className}`}>
        <span className="sr-only">{label}，数据不足</span>
        <span aria-hidden="true">—</span>
      </span>
    );
  }

  const magnitude = values.reduce((max, value) => Math.max(max, Math.abs(value)), 0) || 1;
  const scaled = values.map((value) => value / magnitude);
  const min = scaled.reduce((lowest, value) => Math.min(lowest, value));
  const max = scaled.reduce((highest, value) => Math.max(highest, value));
  const points = scaled.map((value, index) => {
    const x = 2 + index / (values.length - 1) * 96;
    const y = max === min ? 16 : 30 - (value - min) / (max - min) * 28;
    return `${x},${y}`;
  }).join(' ');
  const first = values[0];
  const last = values[values.length - 1];
  const trend = last > first ? '上升' : last < first ? '下降' : '首尾持平';

  return (
    <svg role="img" aria-label={`${label}，${trend}`} viewBox="0 0 100 32" className={`dv-sparkline ${uiSurfaces.textInteractive} ${className}`}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
