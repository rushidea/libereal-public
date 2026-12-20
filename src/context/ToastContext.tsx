'use client';

import { createContext, useContext, useState, useCallback, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X, CheckCircle, AlertCircle, Info } from 'lucide-react';
import { UndoToast } from '@/components/ui/UndoToast';
import { uiSurfaces } from '@/lib/ui-surfaces';

type ToastType = 'success' | 'error' | 'info';

export type UndoToastOptions = {
  message: string;
  onUndo: () => void;
  actionLabel?: string;
  durationMs?: number;
};

type Toast = { id: number; message: string } & (
  | { type: ToastType }
  | { type: 'undo'; actionLabel?: string; onUndo: () => void }
);

type ToastContextType = {
  show: (message: string, type?: ToastType) => void;
  showUndo: (options: UndoToastOptions) => void;
};

const ToastContext = createContext<ToastContextType | null>(null);
const noProvider: ToastContextType = { show: () => {}, showUndo: () => {} };

const toastTone = {
  success: {
    box: 'border-[var(--brand-color-success-border)] bg-[color-mix(in_srgb,var(--brand-color-success-bg)_86%,transparent)]',
    icon: 'text-[var(--brand-color-success)]',
    Icon: CheckCircle,
  },
  error: {
    box: 'border-[var(--brand-color-error-border)] bg-[color-mix(in_srgb,var(--brand-color-error-bg)_86%,transparent)]',
    icon: 'text-[var(--brand-color-error)]',
    Icon: AlertCircle,
  },
  info: {
    box: 'border-[var(--brand-color-info-border)] bg-[color-mix(in_srgb,var(--brand-color-info-bg)_86%,transparent)]',
    icon: 'text-[var(--brand-color-info)]',
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const pending = useRef(new Map<number, { timer: ReturnType<typeof setTimeout>; deadline: number }>());
  const active = useRef(true);

  const dismiss = useCallback((id: number) => {
    const entry = pending.current.get(id);
    if (!entry || !active.current) return;
    pending.current.delete(id);
    clearTimeout(entry.timer);
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
    return entry.deadline;
  }, []);

  useLayoutEffect(() => {
    const timers = pending.current;
    active.current = true;
    // Strict Mode can reconnect effects while preserving the rendered toasts.
    for (const [id, entry] of timers) {
      clearTimeout(entry.timer);
      timers.set(id, {
        deadline: entry.deadline,
        timer: setTimeout(() => dismiss(id), Math.max(0, entry.deadline - performance.now())),
      });
    }
    return () => {
      active.current = false;
      for (const { timer } of timers.values()) clearTimeout(timer);
    };
  }, [dismiss]);

  const enqueue = useCallback((toast: Toast, duration: number) => {
    if (!active.current) return;
    pending.current.set(toast.id, {
      timer: setTimeout(() => dismiss(toast.id), duration),
      deadline: performance.now() + duration,
    });
    setToasts((previous) => [...previous, toast]);
  }, [dismiss]);

  const show = useCallback((message: string, type: ToastType = 'info') => {
    enqueue({ id: ++nextId.current, message, type }, 4000);
  }, [enqueue]);

  const showUndo = useCallback(({ message, onUndo, actionLabel, durationMs = 5000 }: UndoToastOptions) => {
    const duration = Number.isFinite(durationMs) ? Math.min(2_147_483_647, Math.max(0, durationMs)) : 5000;
    enqueue({ id: ++nextId.current, message, type: 'undo', actionLabel, onUndo }, duration);
  }, [enqueue]);

  return (
    <ToastContext.Provider value={{ show, showUndo }}>
      {children}
      <div className="sr-only" aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => toast.type === 'undo' && <div key={toast.id}>{toast.message}</div>)}
      </div>
      <div className="pointer-events-none fixed bottom-[calc(var(--mobile-bottom-nav-height)+0.75rem)] left-1/2 z-[calc(var(--site-overlay-z)+20)] flex w-max max-w-[calc(100%_-_2rem)] -translate-x-1/2 flex-col gap-2 lg:bottom-6">
        {toasts.map((toast) => {
          if (toast.type === 'undo') {
            return (
              <UndoToast
                key={toast.id}
                message={toast.message}
                actionLabel={toast.actionLabel}
                onDismiss={() => dismiss(toast.id)}
                onUndo={() => {
                  const deadline = dismiss(toast.id);
                  if (deadline !== undefined && performance.now() < deadline) toast.onUndo();
                }}
              />
            );
          }
          const { box, icon, Icon } = toastTone[toast.type];
          return (
            <div
              key={toast.id}
              role="status"
              className={`libereal-popover-enter libereal-floating-toast pointer-events-auto flex items-center gap-3 border px-4 py-2 ${box}`}
            >
              <Icon aria-hidden="true" className={`h-5 w-5 shrink-0 ${icon}`} />
              <span className="min-w-0 flex-1 break-words text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full ${uiSurfaces.textSecondary} motion-safe:transition-colors hover:bg-[color-mix(in_srgb,var(--brand-color-text)_8%,transparent)]`}
                aria-label="关闭提示"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextType {
  return useOptionalToast() ?? noProvider;
}

export function useOptionalToast(): ToastContextType | null {
  return useContext(ToastContext);
}
