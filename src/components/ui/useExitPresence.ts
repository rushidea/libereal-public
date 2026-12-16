'use client';

import { useEffect, useState, type AnimationEvent } from 'react';
import { useReducedMotion } from './useReducedMotion';

const exitMs = 180;

export function useExitPresence(open: boolean) {
  const reduced = useReducedMotion();
  const [state, setState] = useState({ open, exiting: false });
  if (state.open !== open || (reduced && state.exiting)) {
    setState({ open, exiting: !open && state.open && !reduced });
  }
  const exiting = !open && !reduced && (state.open || state.exiting);

  useEffect(() => {
    if (!exiting) return;
    const timer = setTimeout(() => setState({ open: false, exiting: false }), exitMs);
    return () => clearTimeout(timer);
  }, [exiting]);

  const onAnimationEnd = (event: AnimationEvent<HTMLElement>) => {
    if (exiting && event.target === event.currentTarget && event.animationName === 'dv-exit-item') {
      setState({ open: false, exiting: false });
    }
  };

  return {
    present: open || exiting,
    exiting,
    className: exiting ? 'dv-exit-item' : undefined,
    onAnimationEnd,
  };
}
