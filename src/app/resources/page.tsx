import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '科研资源中心：实验指南、缓冲液与应用场景',
  description:
    '集中浏览 LIBEREAL 生物科研资源中心，按应用场景查找 Western Blot、ELISA、IHC、流式与分子实验工作流程、标准操作指南及常用缓冲液配方。',
  path: '/resources',
});

export default function ResourcesPage() {
  return (
    <>
      <AdaptiveHeader showNav />
      <SiteOverviewPage navigationId="resources" />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
