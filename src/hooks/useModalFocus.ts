'use client';

import { useEffectEvent, useLayoutEffect, type RefObject } from 'react';

const focusScopes: HTMLElement[] = [];
const tabbableSelector = 'a[href], button, input, select, textarea, summary, [tabindex], iframe, [contenteditable="true"]';

function getTabbableElements(dialog: HTMLElement) {
  const candidates = Array.from(dialog.querySelectorAll<HTMLElement>(tabbableSelector)).filter((element) => {
    if (element.tabIndex < 0 || element.matches(':disabled') || element.closest('[hidden], [inert]')) return false;
    if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
    if (getComputedStyle(element).visibility !== 'visible') return false;
    for (let parent: HTMLElement | null = element; parent && parent !== dialog; parent = parent.parentElement) {
      if (getComputedStyle(parent).display === 'none') return false;
    }
    return true;
  });
  return candidates.filter((element) => {
    if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name) return true;
    const checked = candidates.find((candidate) =>
      candidate instanceof HTMLInputElement && candidate.type === 'radio' &&
      candidate.name === element.name && candidate.form === element.form && candidate.checked
    );
    return !checked || checked === element;
  });
}

export function useModalFocus(
  active: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const close = useEffectEvent(onClose);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!active || !dialog) return;

    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusScopes.push(dialog);
    const isTop = () => focusScopes.at(-1) === dialog;
    const focusFirst = () => {
      const elements = getTabbableElements(dialog);
      const initial = elements.find((element) => element.hasAttribute('data-modal-initial-focus'));
      (initial ?? elements[0] ?? dialog).focus({ preventScroll: true });
    };
    focusFirst();

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== 'Tab') return;

      const elements = getTabbableElements(dialog);
      const current = document.activeElement;
      const first = elements[0];
      const last = elements.at(-1);
      const inside = elements.some((element) => element === current);

      if (!inside || (event.shiftKey ? current === first : current === last)) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? dialog).focus();
      }
    };

    const onFocus = (event: FocusEvent) => {
      if (isTop() && event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocus);
    return () => {
      const wasTop = isTop();
      focusScopes.splice(focusScopes.indexOf(dialog), 1);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocus);
      if (!wasTop) return;

      const parent = focusScopes.at(-1);
      if (trigger?.isConnected && (!parent || parent.contains(trigger))) {
        trigger.focus({ preventScroll: true });
      } else if (parent) {
        (getTabbableElements(parent)[0] ?? parent).focus({ preventScroll: true });
      }
    };
  }, [active, dialogRef]);
}
