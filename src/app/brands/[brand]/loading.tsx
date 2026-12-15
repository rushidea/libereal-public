import { CardGridSkeleton, RouteSkeleton, Skeleton } from '@/components/Skeleton';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function Loading() {
  return (
    <RouteSkeleton
      label="正在加载品牌产品"
      className="max-w-7xl px-4 pb-8 pt-[calc(var(--site-header-height)+var(--site-header-gap))] sm:px-6"
    >
      <Skeleton className="mb-4 h-4 w-40 max-w-full" />
      <div className="mb-6 flex min-w-0 items-center gap-3">
        <Skeleton className="size-14 shrink-0" />
        <Skeleton className="h-7 w-2/3 max-w-xs" />
      </div>
      <div className={`mb-8 space-y-3 rounded-[var(--brand-border-radius-lg)] p-6 ${uiSurfaces.panel}`}>
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <CardGridSkeleton
        count={5}
        variant="product"
        columns="min-[740px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1180px]:grid-cols-4 min-[1536px]:grid-cols-5"
      />
    </RouteSkeleton>
  );
}
