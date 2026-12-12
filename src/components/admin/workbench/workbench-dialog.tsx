'use client';

import { useEffect, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function WorkbenchPortal({ children }: { children: ReactNode }) {
  const ready = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  return ready ? createPortal(children, document.body) : null;
}

const focusableSelector = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]';
let openDialogs = 0;
let previousOverflow = '';

export function useWorkbenchDialog(
  dialogRef: RefObject<HTMLDivElement | null>,
  onEscape: () => void,
  initialFocus?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const previousFocus = document.activeElement;
    if (openDialogs === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openDialogs += 1;
    (initialFocus?.current ?? dialogRef.current)?.focus({ preventScroll: true });

    return () => {
      openDialogs -= 1;
      if (openDialogs === 0) document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [dialogRef, initialFocus]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const dialog = dialogRef.current;
    if (!dialog?.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;

    const tabbable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter((node) =>
      node.tabIndex >= 0
      && !node.matches(':disabled')
      && !node.closest('[hidden], [inert], [aria-hidden="true"]')
      && getComputedStyle(node).visibility !== 'hidden'
      && getComputedStyle(node).display !== 'none',
    );
    const first = tabbable[0];
    const last = tabbable[tabbable.length - 1];
    const focused = document.activeElement;
    const outsideTabOrder = !tabbable.some((node) => node === focused);
    if (outsideTabOrder || (event.shiftKey ? focused === first : focused === last)) {
      event.preventDefault();
      (event.shiftKey ? last ?? dialog : first ?? dialog).focus();
    }
  }

  return onKeyDown;
}
