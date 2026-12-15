import { getCharLimitState } from '@/lib/design-vocabulary';
import styles from './primitives.module.css';

export type CharCounterProps = { value: string; max: number; id?: string; className?: string };

export function CharCounter({ value, max, id, className = '' }: CharCounterProps) {
  const limit = Number.isFinite(max) ? Math.max(0, Math.trunc(max)) : 0;
  const { length, over, remaining } = getCharLimitState(value, limit);
  return (
    <span
      id={id}
      data-over={over}
      className={`dv-char-counter ${styles.charCounter} tabular-nums text-[length:var(--type-meta)] ${className}`}
    >
      {length} / {limit}
      {over && <span className="sr-only">，超出 {-remaining} 个字符</span>}
    </span>
  );
}
