'use client';

import { groupDigits } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { ClipboardButton } from './ClipboardButton';

export type DigitGroupProps = {
  value: string;
  groupSize?: number;
  copyable?: boolean;
  copyLabel?: string;
  className?: string;
};

export function DigitGroup({ value, groupSize, copyable, copyLabel = '复制', className = '' }: DigitGroupProps) {
  return (
    <span className={`inline-flex min-w-0 max-w-full flex-wrap items-center gap-2 text-[length:var(--type-card-body)] ${uiSurfaces.text} ${className}`}>
      <span className="dv-digit-group min-w-0 break-all tabular-nums">{groupDigits(value, groupSize)}</span>
      {copyable && <ClipboardButton value={value} label={copyLabel} disabled={!value.trim()} />}
    </span>
  );
}
