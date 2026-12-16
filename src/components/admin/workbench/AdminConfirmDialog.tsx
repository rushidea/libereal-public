'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { WorkbenchPortal, useWorkbenchDialog } from './workbench-dialog';
import { workbenchControl, workbenchDanger, workbenchPrimaryHover } from './workbench-styles';

export type AdminConfirmReason = {
  label?: string;
  placeholder?: string;
  required?: boolean;
};

export type AdminConfirmDialogProps = {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  loading?: boolean;
  reason?: AdminConfirmReason;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
};

function ConfirmPanel({
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  tone = 'default',
  loading = false,
  reason,
  onConfirm,
  onCancel,
}: Omit<AdminConfirmDialogProps, 'open'>) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [input, setInput] = useState('');
  const required = reason != null && (reason.required ?? true);
  const trimmed = input.trim();
  const confirmDisabled = loading || (required && !trimmed);
  const confirmClass = tone === 'danger'
    ? `${uiSurfaces.buttonDanger} ${workbenchDanger}`
    : `${uiSurfaces.buttonPrimary} ${workbenchPrimaryHover}`;
  const onKeyDown = useWorkbenchDialog(dialogRef, () => {
    if (!loading) onCancel();
  }, cancelRef);

  return (
    <div className={`fixed inset-0 z-[calc(var(--site-overlay-z)+1)] grid place-items-center overflow-y-auto px-4 py-6 ${uiSurfaces.modalBackdrop}`}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description != null ? `${id}-description` : undefined}
        aria-busy={loading}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.stopPropagation();
            if (event.repeat && event.target instanceof HTMLButtonElement) event.preventDefault();
          }
          onKeyDown(event);
        }}
        className={`w-full max-w-md space-y-4 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.modal}`}
      >
        <h2 id={`${id}-title`} className={`text-lg font-semibold ${uiSurfaces.titleText}`}>{title}</h2>
        {description != null && (
          <div id={`${id}-description`} className={`text-sm leading-6 ${uiSurfaces.textSecondary}`}>{description}</div>
        )}
        {reason && (
          <label className={`block space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>{reason.label ?? '操作原因'}{required ? '（必填）' : ''}</span>
            <textarea
              rows={3}
              required={required}
              disabled={loading}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={reason.placeholder}
              className={`block w-full resize-y p-3 tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
            />
          </label>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" disabled={loading} className={`${uiSurfaces.button} ${workbenchControl}`} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={confirmDisabled}
            className={`${confirmClass} ${workbenchControl}`}
            onClick={() => onConfirm(trimmed)}
          >
            {loading ? '处理中…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AdminConfirmDialog({ open, ...props }: AdminConfirmDialogProps) {
  return open ? <WorkbenchPortal><ConfirmPanel {...props} /></WorkbenchPortal> : null;
}
