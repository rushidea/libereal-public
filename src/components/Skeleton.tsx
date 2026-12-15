import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      className={`${uiSurfaces.skeleton} ${className}`}
      aria-hidden="true"
    />
  );
}

export function ProductCardSkeleton() {
  return (
    <div className={`rounded-[var(--brand-border-radius)] p-4 ${uiSurfaces.panel}`}>
      <Skeleton className="mb-3 h-40 w-full" />
      <Skeleton className="mb-2 h-3 w-20" />
      <Skeleton className="mb-1 h-4 w-full" />
      <Skeleton className="mb-1 h-3 w-32" />
      <Skeleton className="mb-3 h-3 w-24" />
      <div className="flex items-center gap-2 mt-3">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-20" />
      </div>
    </div>
  );
}

export function ProductGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 min-[680px]:grid-cols-2 min-[960px]:grid-cols-3 min-[1220px]:grid-cols-4 min-[1500px]:grid-cols-5">
      {Array.from({ length: count }).map((_, i) => (
        <ProductCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className={`grid min-w-0 gap-3 border-t py-4 md:grid-cols-[minmax(0,8rem)_minmax(0,1fr)] ${uiSurfaces.border}`}
        >
          <Skeleton className="h-4 w-20 max-w-full" />
          <div className="min-w-0 space-y-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-3" aria-hidden="true">
      <div className={`min-w-0 overflow-hidden rounded-[var(--brand-border-radius-lg)] lg:col-span-2 ${uiSurfaces.panelStrong}`}>
        <Skeleton className="h-56 w-full" />
        <div className="space-y-4 p-6">
          <Skeleton className="h-7 w-4/5 max-w-xl" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
      <div className={`min-w-0 self-start space-y-4 rounded-[var(--brand-border-radius-lg)] p-6 ${uiSurfaces.panel}`}>
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className={`min-w-0 overflow-hidden rounded-[var(--brand-border-radius)] ${uiSurfaces.panel}`} aria-hidden="true">
      <div className="grid grid-cols-[2fr_1fr_1fr] gap-3 px-4 py-3">
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className={`grid grid-cols-[2fr_1fr_1fr] gap-3 border-t px-4 py-4 ${uiSurfaces.border}`}>
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

function ContentCardSkeleton() {
  return (
    <div className={`min-w-0 space-y-3 rounded-[var(--brand-border-radius)] p-5 ${uiSurfaces.panel}`}>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  );
}

export function CardGridSkeleton({
  count = 3,
  variant = 'content',
  columns = 'sm:grid-cols-2 lg:grid-cols-3',
}: {
  count?: number;
  variant?: 'content' | 'product';
  columns?: string;
}) {
  const Card = variant === 'product' ? ProductCardSkeleton : ContentCardSkeleton;

  return (
    <div className={`grid min-w-0 grid-cols-1 gap-4 ${columns}`} aria-hidden="true">
      {Array.from({ length: count }, (_, card) => (
        <Card key={card} />
      ))}
    </div>
  );
}

export function RouteSkeleton({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <div className={`min-h-screen ${uiSurfaces.servicePage}`}>
      <p role="status" className="sr-only">{label}</p>
      <main aria-busy="true" className={`mx-auto min-w-0 w-full ${className}`}>
        <div aria-hidden="true">{children}</div>
      </main>
    </div>
  );
}
