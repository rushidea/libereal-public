import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '免费生物科研计算工具与公共分析平台',
  description:
    '提供面向日常实验的免费科研计算工具，包括溶液稀释与摩尔浓度换算、荧光光谱查看、CD 分子检索以及常用公共生物信息分析工具导航，助力高效完成实验设计。',
  path: '/research-tools',
});

export default function ResearchToolsPage() {
  return (
    <>
      <AdaptiveHeader showNav />
      <SiteOverviewPage navigationId="research-tools" />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
