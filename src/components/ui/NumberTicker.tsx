'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { useReducedMotion } from './useReducedMotion';

export type NumberTickerProps = {
  value: number;
  durationMs?: number;
  fractionDigits?: number;
  locale?: string;
  className?: string;
};

export function NumberTicker({ value, durationMs = 280, fractionDigits = 0, locale = 'zh-CN', className = '' }: NumberTickerProps) {
  const target = Number.isFinite(value) ? value : null;
  const duration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 280;
  const digits = Number.isFinite(fractionDigits) ? Math.max(0, Math.min(20, Math.trunc(fractionDigits))) : 0;
  const format = useMemo(() => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }), [locale, digits]);
  const reduced = useReducedMotion();
  const current = useRef(target);
  const [display, setDisplay] = useState(target);

  useLayoutEffect(() => {
    if (reduced || duration === 0 || target === null) {
      current.current = target;
      return;
    }

    const from = current.current ?? target;
    const started = performance.now();
    let frame: number;
    const animate = (time: number) => {
      const progress = from === target ? 1 : Math.min(1, Math.max(0, (time - started) / duration));
      const next = (1 - progress) * from + progress * target;
      current.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, reduced]);

  const shown = reduced || duration === 0 ? target : display ?? target;
  return (
    <span className={`dv-number-ticker tabular-nums text-[length:var(--type-body)] ${uiSurfaces.text} ${className}`}>
      <span className="sr-only">{target === null ? '—' : format.format(target)}</span>
      <span aria-hidden="true">{shown === null || target === null ? '—' : format.format(shown)}</span>
    </span>
  );
}
