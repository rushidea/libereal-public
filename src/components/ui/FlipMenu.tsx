'use client';

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

type FlipMenuItem = {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
};

export type FlipMenuProps = {
  label: string;
  items: readonly FlipMenuItem[];
  disabled?: boolean;
  className?: string;
};

const gap = 4;
const inset = 8;
const getItems = (menu: HTMLDivElement | null) =>
  Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

function placeMenu(anchor: HTMLButtonElement, container: HTMLDivElement, menu: HTMLDivElement) {
  const viewport = window.visualViewport;
  const bounds = {
    left: (viewport?.offsetLeft ?? 0) + inset,
    top: (viewport?.offsetTop ?? 0) + inset,
    right: (viewport?.offsetLeft ?? 0) + (viewport?.width ?? (document.documentElement.clientWidth || innerWidth)) - inset,
    bottom: (viewport?.offsetTop ?? 0) + (viewport?.height ?? (document.documentElement.clientHeight || innerHeight)) - inset,
  };
  for (let parent = container.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (!/auto|scroll|hidden|clip/.test(`${overflowX} ${overflowY}`)) continue;
    const rect = parent.getBoundingClientRect();
    if (/auto|scroll|hidden|clip/.test(overflowX)) {
      bounds.left = Math.max(bounds.left, rect.left + inset);
      bounds.right = Math.min(bounds.right, rect.right - inset);
    }
    if (/auto|scroll|hidden|clip/.test(overflowY)) {
      bounds.top = Math.max(bounds.top, rect.top + inset);
      bounds.bottom = Math.min(bounds.bottom, rect.bottom - inset);
    }
  }

  const trigger = anchor.getBoundingClientRect();
  const origin = container.getBoundingClientRect();
  menu.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`;
  const rect = menu.getBoundingClientRect();
  const width = rect.width;
  const height = Math.max(rect.height, menu.scrollHeight);
  const flipX = trigger.left + width > bounds.right;
  const below = Math.max(0, bounds.bottom - trigger.bottom - gap);
  const above = Math.max(0, trigger.top - gap - bounds.top);
  const flipY = height > below && above > below;
  const available = flipY ? above : below;
  const maxHeight = available >= 44 ? available : Math.max(0, bounds.bottom - bounds.top);
  const visibleHeight = Math.min(height, maxHeight);
  const left = Math.max(bounds.left, Math.min(flipX ? trigger.right - width : trigger.left, bounds.right - width));
  const top = Math.max(bounds.top, Math.min(flipY ? trigger.top - visibleHeight - gap : trigger.bottom + gap, bounds.bottom - visibleHeight));

  menu.dataset.flipX = flipX ? 'left' : 'right';
  menu.dataset.flipY = flipY ? 'top' : 'bottom';
  Object.assign(menu.style, {
    left: `${left - origin.left}px`, top: `${top - origin.top}px`,
    right: 'auto', bottom: 'auto', margin: '0', maxHeight: `${maxHeight}px`,
  });
}

export function FlipMenu({ label, items, disabled = false, className = '' }: FlipMenuProps) {
  const [opened, setOpened] = useState(false);
  const open = opened && !disabled;
  if (disabled && opened) setOpened(false);
  const [initial, setInitial] = useState<'first' | 'last'>('first');
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ text: '', time: 0 });
  const close = (returnFocus = false) => {
    setOpened(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  const show = (which: 'first' | 'last') => {
    setInitial(which);
    setOpened(true);
  };

  useLayoutEffect(() => {
    const container = containerRef.current;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!open || !container || !trigger || !menu) return;

    const update = () => placeMenu(trigger, container, menu);
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && !container.contains(event.target)) setOpened(false);
    };
    update();
    const buttons = getItems(menu);
    const first = initial === 'last' ? buttons.at(-1) : buttons[0];
    (first ?? menu).focus({ preventScroll: true });
    typeahead.current = { text: '', time: 0 };

    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    observer?.observe(trigger);
    observer?.observe(menu);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('focusin', onOutside);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      observer?.disconnect();
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('focusin', onOutside);
    };
  }, [initial, open]);

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (key === 'Tab') {
      close(true);
      return;
    }
    const buttons = getItems(menuRef.current);
    if (!buttons.length) return;
    const current = buttons.findIndex((button) => button === document.activeElement);
    const last = buttons.length - 1;
    let next: HTMLButtonElement | undefined;
    switch (key) {
      case 'ArrowDown': next = buttons[current === last ? 0 : current + 1]; break;
      case 'ArrowUp': next = buttons[current <= 0 ? last : current - 1]; break;
      case 'Home': next = buttons[0]; break;
      case 'End': next = buttons[last]; break;
      default: {
        if (key.length !== 1 || key === ' ' || event.altKey || event.ctrlKey || event.metaKey) return;
        const previous = typeahead.current;
        const letter = key.toLocaleLowerCase();
        const text = previous.text !== letter && event.timeStamp - previous.time < 600 ? previous.text + letter : letter;
        typeahead.current = { text, time: event.timeStamp };
        const first = text.length > 1 ? Math.max(0, current) : current + 1;
        next = [...buttons.slice(first), ...buttons.slice(0, first)]
          .find((button) => button.textContent?.trim().toLocaleLowerCase().startsWith(text));
      }
    }
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };

  return (
    <div ref={containerRef} className={`relative inline-block max-w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] break-words px-3 text-[length:var(--type-button)]`}
        onClick={() => open ? close(true) : show('first')}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          if (open) {
            const buttons = getItems(menuRef.current);
            (event.key === 'ArrowUp' ? buttons.at(-1) : buttons[0])?.focus();
          } else {
            show(event.key === 'ArrowUp' ? 'last' : 'first');
          }
        }}
      >
        {label}
      </button>
      {open && (
        <div
          id={id}
          ref={menuRef}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          className={`dv-viewport-flip ${uiSurfaces.panelElevated} ${uiSurfaces.focusRing} w-max overflow-auto overscroll-contain rounded-lg p-1`}
          onKeyDown={navigate}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              className={`${item.destructive ? 'dv-destructive-item' : uiSurfaces.text} ${uiSurfaces.focusRing} block min-h-[44px] min-w-[44px] w-full break-words rounded-md px-3 text-left text-[length:var(--type-button)] hover:bg-[var(--surface-muted)] disabled:opacity-60`}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
