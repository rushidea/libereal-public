'use client';

import { useState } from 'react';
import { maskSecret } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { ClipboardButton } from './ClipboardButton';

export type SecretFieldProps = {
  /** Supply only values the client is already authorized to receive. */
  value: string;
  label: string;
  disabled?: boolean;
  copyable?: boolean;
  className?: string;
};

export function SecretField({ value, label, disabled, copyable = true, className = '' }: SecretFieldProps) {
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const canReveal = !disabled && Boolean(value);
  if (revealedValue !== null && (!canReveal || revealedValue !== value)) setRevealedValue(null);
  const revealed = canReveal && revealedValue === value;
  return (
    <div role="group" aria-label={label} className={`dv-secret-field min-w-0 flex-wrap ${className}`}>
      <span className={`min-w-0 flex-1 break-all py-2 text-[length:var(--type-card-body)] ${uiSurfaces.text}`}>
        {revealed ? value : maskSecret(value) || '—'}
      </span>
      <button
        type="button"
        onClick={() => setRevealedValue((previous) => previous === value ? null : value)}
        aria-label={`${revealed ? '隐藏' : '显示'}${label}`}
        disabled={!canReveal}
        className={`${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] px-2 text-[length:var(--type-button)]`}
      >
        {revealed ? '隐藏' : '显示'}
      </button>
      {copyable && <ClipboardButton value={value} label="复制" disabled={!canReveal} />}
    </div>
  );
}
