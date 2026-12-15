import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type HangingListProps = {
  items: readonly ReactNode[];
  ordered?: boolean;
  className?: string;
};

export function HangingList({ items, ordered = false, className = '' }: HangingListProps) {
  const List = ordered ? 'ol' : 'ul';
  return (
    <List role="list" className={`dv-hanging-list space-y-2 text-[length:var(--type-card-body)] ${uiSurfaces.text} ${className}`}>
      {items.map((item, index) => (
        <li key={index}>
          <span aria-hidden="true" className={`tabular-nums ${uiSurfaces.textSecondary}`}>{ordered ? `${index + 1}.` : '•'}</span>
          <span className="break-words">{item}</span>
        </li>
      ))}
    </List>
  );
}
