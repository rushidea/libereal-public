'use client';

import { useRef, useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { HoldToConfirm } from './HoldToConfirm';
import { Modal } from './Modal';

export type ConfirmDialogProps = {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  variant?: 'default' | 'destructive';
  confirmMode?: 'click' | 'hold';
  confirmLabel?: string;
  cancelLabel?: string;
  holdDurationMs?: number;
};

export function ConfirmDialog({ open, ...props }: ConfirmDialogProps) {
  if (!open) return null;
  return <OpenConfirmDialog {...props} />;
}

function OpenConfirmDialog({
  onCancel,
  onConfirm,
  title,
  description,
  variant = 'default',
  confirmMode = 'click',
  confirmLabel = '确认',
  cancelLabel = '取消',
  holdDurationMs,
}: Omit<ConfirmDialogProps, 'open'>) {
  const called = useRef(false);
  const [confirmed, setConfirmed] = useState(false);
  const destructive = variant === 'destructive';
  const toneClass = destructive
    ? `${uiSurfaces.buttonDanger} dark:text-red-200! hover:bg-[var(--brand-color-error-bg)]!`
    : `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`;
  const confirmClass = `${toneClass} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] px-4 text-[length:var(--type-button)]`;
  const confirm = () => {
    if (called.current) return;
    called.current = true;
    setConfirmed(true);
    onConfirm();
  };

  return (
    <Modal open title={title} description={description} onClose={onCancel}>
      <div className={`mt-5 flex flex-wrap justify-end gap-2 ${destructive ? 'border-t border-[var(--dv-hairline)] pt-3' : ''}`}>
        <button
          type="button"
          data-modal-initial-focus
          className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] px-4 text-[length:var(--type-button)]`}
          onClick={onCancel}
        >
          {cancelLabel}
        </button>
        {confirmMode === 'hold' ? (
          <HoldToConfirm onConfirm={confirm} durationMs={holdDurationMs} disabled={confirmed} className={confirmClass}>
            {confirmLabel}
          </HoldToConfirm>
        ) : (
          <button type="button" className={confirmClass} disabled={confirmed} onClick={confirm}>{confirmLabel}</button>
        )}
      </div>
    </Modal>
  );
}
