import { notFound } from 'next/navigation';
import { CardGridSkeleton, ListSkeleton, RouteSkeleton, Skeleton } from '@/components/Skeleton';
import { isKnowledgeStagingEnabled } from '@/lib/knowledge-staging';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function Loading() {
  // A disabled preview must send its 404 before the loading UI can start streaming.
  if (!isKnowledgeStagingEnabled()) notFound();

  return (
    <RouteSkeleton label="正在加载研究专题" className="max-w-5xl px-4 pb-16 sm:px-6">
      <div className={`flex h-14 min-w-0 items-center justify-between gap-4 border-b ${uiSurfaces.border}`}>
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-3 w-28" />
      </div>
      <div className={`max-w-4xl space-y-6 border-b pb-12 pt-16 sm:pt-24 ${uiSurfaces.border}`}>
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-9 w-4/5 max-w-3xl sm:h-12" />
        <div className="max-w-3xl space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      </div>
      <div className="py-12">
        <CardGridSkeleton count={2} columns="md:grid-cols-[1.15fr_0.85fr]" />
      </div>
      <div className="space-y-5 pb-12">
        <Skeleton className="h-6 w-1/2 max-w-xs" />
        <CardGridSkeleton count={2} columns="md:grid-cols-2" />
      </div>
      <div className="space-y-5">
        <Skeleton className="h-6 w-1/2 max-w-xs" />
        <ListSkeleton />
      </div>
    </RouteSkeleton>
  );
}
