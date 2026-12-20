import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '学术支持：研究热点、文献资料与技术咨询',
  description:
    '面向生命科学与医学科研人员提供学术支持，整合前沿研究热点梳理、期刊论文速递、实验室科普文章、常见实验故障排查与专业技术咨询服务。',
  path: '/academic-support',
});

export default function AcademicSupportPage() {
  return (
    <>
      <AdaptiveHeader showNav />
      <SiteOverviewPage navigationId="academic-support" />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
