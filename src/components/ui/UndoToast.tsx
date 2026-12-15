'use client';

import { X } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type UndoToastProps = {
  message: string;
  actionLabel?: string;
  onUndo: () => void;
  onDismiss: () => void;
};

export function UndoToast({ message, actionLabel = '撤销', onUndo, onDismiss }: UndoToastProps) {
  const buttonClass = `${uiSurfaces.focusRing} inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[length:var(--type-button)]`;
  return (
    <div className={`dv-undo-toast libereal-popover-enter pointer-events-auto flex-wrap ${uiSurfaces.text}`}>
      <span className="min-w-0 flex-1 break-words text-[length:var(--type-body)]">{message}</span>
      <button type="button" className={`${buttonClass} ${uiSurfaces.textInteractive} px-2`} onClick={onUndo}>{actionLabel}</button>
      <button type="button" className={`${buttonClass} ${uiSurfaces.textSecondary}`} onClick={onDismiss} aria-label="关闭提示">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
