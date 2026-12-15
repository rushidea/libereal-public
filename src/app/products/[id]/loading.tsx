import { DetailSkeleton, RouteSkeleton } from '@/components/Skeleton';

export default function Loading() {
  return (
    <RouteSkeleton
      label="正在加载产品详情"
      className="max-w-7xl px-4 pb-8 pt-[calc(var(--site-header-height)+var(--site-header-gap))]"
    >
      <DetailSkeleton />
    </RouteSkeleton>
  );
}
