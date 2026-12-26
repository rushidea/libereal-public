'use client';

import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '@/hooks/useModalFocus';
import { acquireSupportWidgetSuppression } from '@/lib/suppress-support-widget';
import { uiSurfaces } from '@/lib/ui-surfaces';

type ModalName =
  | { title: string; ariaLabel?: never }
  | { title?: never; ariaLabel: string };

export type ModalProps = ModalName & {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  description?: string;
  variant?: 'dialog' | 'drawer';
  closeOnBackdrop?: boolean;
  className?: string;
};

const ParentModalReady = createContext(true);
const openModals: HTMLDivElement[] = [];
const noopSubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

type FocusRestoration = {
  generation: number;
  closed: { order: number; opener: HTMLElement | null }[];
  fallback?: { dialog: HTMLDivElement; target: Element };
};

let openGeneration = 0;
let pendingFocus: FocusRestoration | undefined;

function beginFocusRestoration() {
  if (pendingFocus?.generation === openGeneration) return pendingFocus;
  const batch: FocusRestoration = { generation: openGeneration, closed: [] };
  pendingFocus = batch;
  queueMicrotask(() => {
    if (pendingFocus === batch) pendingFocus = undefined;
    if (batch.generation !== openGeneration) return;
    const top = openModals.at(-1);
    const active = document.activeElement;
    const lostFocus = !active || active === document.body || active === document.documentElement;
    const sharedFallback = batch.closed.length > 1 && top &&
      batch.fallback?.dialog === top && batch.fallback.target === active;
    if (!lostFocus && !sharedFallback) return;

    const target = batch.closed.sort((a, b) => a.order - b.order).find(({ opener }) =>
      opener?.isConnected && (!top || top.contains(opener)) &&
      !opener.matches(':disabled') && !opener.closest('[hidden], [inert]'),
    )?.opener;
    target?.focus({ preventScroll: true });
  });
  return batch;
}

export function Modal({ open, ...props }: ModalProps) {
  const parentReady = useContext(ParentModalReady);
  const hydrated = useSyncExternalStore(noopSubscribe, getClientSnapshot, getServerSnapshot);
  if (!open || !parentReady || !hydrated) return null;

  return createPortal(<ModalSurface {...props} />, document.body);
}

function ModalSurface({
  onClose,
  children,
  title,
  ariaLabel,
  description,
  variant = 'dialog',
  closeOnBackdrop = true,
  className = '',
}: Omit<ModalProps, 'open'>) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropPress = useRef<boolean | null>(null);
  const focusCleanup = useRef<{ batch: FocusRestoration; before: Element | null } | null>(null);
  const [ready, setReady] = useState(false);
  const attachDialog = useCallback((node: HTMLDivElement | null) => {
    dialogRef.current = node;
    if (node) setReady(true);
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body && !dialog.contains(active) ? active : null;
    const order = ++openGeneration;
    openModals.push(dialog);
    const release = acquireSupportWidgetSuppression();
    return () => {
      const wasTop = openModals.at(-1) === dialog;
      openModals.splice(openModals.indexOf(dialog), 1);
      release();

      const batch = beginFocusRestoration();
      batch.closed.push({ order, opener });
      if (wasTop) focusCleanup.current = { batch, before: document.activeElement };
    };
  }, []);

  useModalFocus(true, dialogRef, onClose);

  useLayoutEffect(() => () => {
    // Observe the focus hook's fallback before any later layout effects can move focus.
    const closing = focusCleanup.current;
    focusCleanup.current = null;
    const top = openModals.at(-1);
    const active = document.activeElement;
    if (closing && top && active && active !== closing.before && top.contains(active)) {
      closing.batch.fallback = { dialog: top, target: active };
    }
  }, []);

  const drawer = variant === 'drawer';
  return (
    <div
      className={`${uiSurfaces.modalBackdrop} fixed inset-0 z-site-overlay flex ${drawer ? 'items-end justify-center sm:items-stretch sm:justify-end' : 'items-center justify-center p-4'}`}
      onPointerDown={(event) => {
        if (event.button === 0) backdropPress.current = event.target === event.currentTarget;
      }}
      onPointerCancel={() => { backdropPress.current = null; }}
      onClick={(event) => {
        const startedOnBackdrop = backdropPress.current;
        backdropPress.current = null;
        if (closeOnBackdrop && event.target === event.currentTarget && startedOnBackdrop !== false &&
          openModals.at(-1) === dialogRef.current) onClose();
      }}
    >
      <div
        ref={attachDialog}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`${uiSurfaces.modal} ${uiSurfaces.focusRing} min-w-0 w-full overflow-auto overscroll-contain p-4 text-[length:var(--type-body)] sm:p-6 ${
          drawer ? 'max-h-[90dvh] rounded-t-brand-lg sm:h-full sm:max-h-none sm:max-w-lg sm:rounded-none' : 'max-h-[calc(100dvh-32px)] max-w-lg rounded-brand-lg'
        } ${className}`}
      >
        {title && <h2 id={titleId} className={`${uiSurfaces.headingBalance} ${uiSurfaces.titleText} break-words text-[length:var(--type-section)] font-medium`}>{title}</h2>}
        {description && <p id={descriptionId} className={`mt-2 break-words ${uiSurfaces.textSecondary}`}>{description}</p>}
        <ParentModalReady.Provider value={ready}>{children}</ParentModalReady.Provider>
      </div>
    </div>
  );
}
