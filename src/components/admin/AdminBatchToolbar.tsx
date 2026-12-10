'use client';

import { useRef, useState, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export function AdminSelectionCheckbox({
  label,
  checked,
  mixed = false,
  disabled,
  showLabel = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  mixed?: boolean;
  disabled?: boolean;
  showLabel?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`inline-flex min-h-[44px] items-center gap-2 text-[length:var(--type-button)] ${showLabel ? 'px-2' : 'min-w-[44px] justify-center'}`}>
      <input
        ref={(input) => { if (input) input.indeterminate = mixed; }}
        type="checkbox"
        className={`h-4 w-4 rounded accent-brand-600 ${uiSurfaces.focusRing}`}
        aria-label={label}
        aria-checked={mixed ? 'mixed' : undefined}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {showLabel && <span aria-hidden="true">{label}</span>}
    </label>
  );
}

export function AdminBatchToolbar({ count, scope, pending, onClear, children }: {
  count: number;
  scope: string;
  pending: boolean;
  onClear: () => void;
  children: ReactNode;
}) {
  if (!count) return null;
  return (
    <div role="group" aria-label="批量操作" className="dv-floating-bar dv-admin-batch">
      <div className="flex flex-wrap items-center gap-x-3">
        <p role="status" className="text-[length:var(--type-body)] font-medium tabular-nums">{scope}已选择 {count} 项{pending ? '，处理中…' : ''}</p>
        <button type="button" disabled={pending} onClick={onClear} className={`min-h-[44px] px-2 text-[length:var(--type-button)] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} disabled:opacity-60`}>取消选择</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function useAdminBatchAction() {
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  async function run(action: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setPending(true);
    try {
      await action();
    } finally {
      active.current = false;
      setPending(false);
    }
  }
  return { pending, run };
}
