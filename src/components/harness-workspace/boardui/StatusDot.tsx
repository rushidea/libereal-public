/*! Adapted from BoardUI's MIT-licensed status-dot.tsx.
 * Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI).
 * Source c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89.
 * Full license: public/licenses/BoardUI-MIT.txt. */
import type { HTMLAttributes, Ref } from 'react';

type StatusDotColor = 'green' | 'yellow' | 'indigo' | 'neutral' | 'red';
export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  color?: StatusDotColor;
  ref?: Ref<HTMLSpanElement>;
}

export function StatusDot({ color = 'neutral', className = '', ref, ...props }: StatusDotProps) {
  return (
    <span {...props} ref={ref} aria-hidden="true" className={'hw-status-dot hw-dot-' + color + ' ' + className}>
      <span />
    </span>
  );
}
