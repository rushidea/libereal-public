'use client';

import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import styles from './primitives.module.css';

export type HoldToConfirmProps = {
  children: ReactNode;
  onConfirm: () => void;
  durationMs?: number;
  disabled?: boolean;
  className?: string;
};

type Input = { pointerId: number } | { key: string };
type Hold = { input: Input; timer: ReturnType<typeof setTimeout> };

export function HoldToConfirm({ children, onConfirm, durationMs = 800, disabled = false, className }: HoldToConfirmProps) {
  const hold = useRef<Hold | null>(null);
  const callback = useRef(onConfirm);
  const button = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const duration = Number.isFinite(durationMs) ? Math.min(2_147_483_647, Math.max(1, durationMs)) : 800;
  const [state, setState] = useState({ holding: false, disabled, duration });
  if (state.disabled !== disabled || state.duration !== duration) {
    setState({ holding: false, disabled, duration });
  }
  const holding = state.holding;

  useLayoutEffect(() => { callback.current = onConfirm; }, [onConfirm]);
  const cancel = useCallback(() => {
    const active = hold.current;
    if (!active) return;
    hold.current = null;
    clearTimeout(active.timer);
    const target = button.current;
    const { input } = active;
    if ('pointerId' in input && target?.hasPointerCapture?.(input.pointerId)) {
      target.releasePointerCapture(input.pointerId);
    }
  }, []);

  useLayoutEffect(() => cancel, [cancel, disabled, duration]);

  const stop = () => {
    cancel();
    setState({ holding: false, disabled, duration });
  };

  const start = (input: Input) => {
    if (disabled || hold.current) return;
    const timer = setTimeout(() => {
      if (hold.current?.timer !== timer) return;
      stop();
      callback.current();
    }, duration);
    hold.current = { input, timer };
    setState({ holding: true, disabled, duration });
  };

  const stopPointer = (pointerId: number) => {
    const input = hold.current?.input;
    if (input && 'pointerId' in input && input.pointerId === pointerId) stop();
  };

  return (
    <>
      <span id={descriptionId} className="sr-only">按住 {duration / 1000} 秒确认</span>
      <button
        ref={button}
        type="button"
        className={`dv-hold-confirm ${className ?? uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] px-4 text-[length:var(--type-button)]`}
        disabled={disabled}
        aria-describedby={descriptionId}
        data-holding={holding && !disabled ? 'true' : undefined}
        onClick={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button !== 0 || event.isPrimary === false || hold.current) return;
          start({ pointerId: event.pointerId });
          try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
          } catch (error) {
            if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
            stop();
          }
        }}
        onPointerUp={(event) => stopPointer(event.pointerId)}
        onPointerCancel={(event) => stopPointer(event.pointerId)}
        onLostPointerCapture={(event) => stopPointer(event.pointerId)}
        onPointerMove={(event) => {
          const { left, right, top, bottom, width, height } = event.currentTarget.getBoundingClientRect();
          if (width > 0 && height > 0 &&
            (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)) {
            stopPointer(event.pointerId);
          }
        }}
        onPointerLeave={(event) => {
          if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) stopPointer(event.pointerId);
        }}
        onKeyDown={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return;
          event.preventDefault();
          if (!event.repeat) start({ key: event.key });
        }}
        onKeyUp={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return;
          event.preventDefault();
          const input = hold.current?.input;
          if (input && 'key' in input && input.key === event.key) stop();
        }}
        onBlur={stop}
      >
        {holding && !disabled && <span aria-hidden="true" className={`${styles.holdProgress} pointer-events-none absolute inset-0 bg-current opacity-20`} style={{ animationDuration: `${duration}ms` }} />}
        <span className="relative">{children}</span>
      </button>
    </>
  );
}
