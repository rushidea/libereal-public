import { LoaderCircle } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import styles from './primitives.module.css';

export type LoadingButtonProps = ComponentPropsWithoutRef<'button'> & {
  loading?: boolean;
  loadingLabel?: string;
};

export function LoadingButton({
  children,
  loading = false,
  loadingLabel = '处理中',
  disabled,
  className = uiSurfaces.buttonPrimary,
  type = 'button',
  ...buttonProps
}: LoadingButtonProps) {
  return (
    <button
      {...buttonProps}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading}
      data-loading={loading}
      className={`dv-loading-btn ${styles.loadingGrid} ${className} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] px-4 text-[length:var(--type-button)]`}
    >
      <span className="dv-loading-label inline-flex items-center justify-center gap-2">{children}</span>
      <span className="dv-loading-spinner inline-flex items-center justify-center gap-2" aria-hidden={!loading}>
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        <span className="sr-only">{loadingLabel}</span>
      </span>
    </button>
  );
}
