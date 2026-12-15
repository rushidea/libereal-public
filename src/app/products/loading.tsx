import { CardGridSkeleton, ProductGridSkeleton, RouteSkeleton, Skeleton } from '@/components/Skeleton';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function Loading() {
  return (
    <RouteSkeleton
      label="正在加载产品中心"
      className="max-w-7xl px-4 pb-16 pt-[calc(var(--site-header-height)+var(--site-header-gap))] sm:px-6"
    >
      <div className="space-y-12">
        <div className={`flex min-w-0 flex-col gap-8 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-8 lg:flex-row lg:items-end lg:justify-between ${uiSurfaces.panelStrong}`}>
          <Skeleton className="h-8 w-4/5 max-w-sm" />
          <div className="flex min-w-0 flex-wrap gap-2">
            <Skeleton className="h-11 w-32 max-w-full" />
            <Skeleton className="h-11 w-24 max-w-full" />
          </div>
        </div>
        <div className="space-y-4">
          <Skeleton className="h-6 w-36" />
          <CardGridSkeleton count={5} />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-6 w-32" />
          <ProductGridSkeleton count={5} />
        </div>
      </div>
    </RouteSkeleton>
  );
}
