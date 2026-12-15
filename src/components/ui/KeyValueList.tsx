import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type KeyValueListProps = {
  items: readonly { label: ReactNode; value: ReactNode; id?: string }[];
  className?: string;
};

export function KeyValueList({ items, className = '' }: KeyValueListProps) {
  return (
    <dl className={`dv-kv-list text-[length:var(--type-card-body)] ${className}`}>
      {items.map(({ id, label, value }, index) => (
        <div key={id ?? index} className="dv-kv-row">
          <dt className={`break-words text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>{label}</dt>
          <dd className="dv-kv-value break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
