import type { Metadata } from 'next';
import { noindexFollowRobots } from '@/lib/seo/robots';

export const metadata: Metadata = {
  title: '产品对比',
  description: '对比不同生物试剂产品的规格、宿主、靶点与应用参数。',
  robots: noindexFollowRobots,
};

export default function CompareLayout({ children }: { children: React.ReactNode }) {
  return children;
}
