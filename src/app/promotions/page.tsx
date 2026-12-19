import type { Metadata } from 'next';
import Link from 'next/link';
import { noindexFollowRobots } from '@/lib/seo/robots';

export const metadata: Metadata = {
  title: '优惠活动',
  description: 'LIBEREAL 生物试剂品牌促销与限时优惠活动。',
  robots: noindexFollowRobots,
};

export default function PromotionsPage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <h1 className="text-3xl font-semibold">优惠活动</h1>
      <p className="mt-4 max-w-2xl text-gray-600">当前促销活动与适用条款以站点实际展示为准。</p>
      <Link className="mt-8 inline-flex underline" href="/products">浏览产品中心</Link>
    </main>
  );
}
