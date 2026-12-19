import type { ReactNode } from 'react';
import styles from './primitives.module.css';

export type EdgeFadeProps = { children: ReactNode; axis?: 'x' | 'y'; className?: string };

export function EdgeFade({ children, axis = 'x', className = '' }: EdgeFadeProps) {
  const fadeClass = axis === 'x' ? 'dv-edge-fade-x' : 'dv-edge-fade-y';
  return <div className={`${fadeClass} ${styles.fadeOnFocus} min-w-0 ${className}`}>{children}</div>;
}
