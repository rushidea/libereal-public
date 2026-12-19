import { Children, isValidElement, type ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { EdgeFade } from './EdgeFade';

export type ScrollRailProps = {
  children: ReactNode;
  label: string;
  edgeFade?: boolean;
  className?: string;
};

export function ScrollRail({ children, label, edgeFade = false, className = '' }: ScrollRailProps) {
  const rail = (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={`dv-scroll-snap-x min-h-[44px] min-w-0 max-w-full gap-3 px-2 py-1 ring-inset ${uiSurfaces.focusRing} ${className}`}
    >
      {Children.toArray(children).map((child, index) => (
        <div key={isValidElement(child) ? child.key : index} className="dv-scroll-snap-item min-w-0 max-w-full">{child}</div>
      ))}
    </div>
  );
  return edgeFade ? <EdgeFade>{rail}</EdgeFade> : rail;
}
