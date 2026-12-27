import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage, { type SiteOverviewGroup } from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '学术支持：研究热点、文献资料与技术咨询',
  description:
    '面向生命科学与医学科研人员提供学术支持，整合前沿研究热点梳理、期刊论文速递、实验室科普文章、常见实验故障排查与专业技术咨询服务。',
  path: '/academic-support',
});

const ACADEMIC_SUPPORT_GROUPS: SiteOverviewGroup[] = [
  {
    id: 'research-and-literature',
    label: '前沿研究与文献资料',
    items: [
      {
        id: 'research-trends',
        label: '研究热点专题',
        description: '生命科学前沿方向方法学与关联工具综述',
        href: '/research/trends',
      },
      {
        id: 'journals',
        label: '期刊论文速递',
        description: '江苏、浙江、上海、安徽高校生物医药英文期刊简介与论文速读',
        href: '/academic-support/journals',
      },
      {
        id: 'articles',
        label: '服务号科普文章',
        description: '实验室选型经验、避坑指南与技术专栏',
        href: '/academic-support/articles',
      },
    ],
  },
  {
    id: 'qa-and-support',
    label: '实验答疑与技术支持',
    items: [
      {
        id: 'faq',
        label: '实验常见问题',
        description: 'WB、ELISA、IHC、流式与细胞培养高频故障排查',
        href: '/faq',
      },
      {
        id: 'help',
        label: '帮助与采购支持',
        description: '订购流程、发票、退换货与账号常见问题',
        href: '/help',
      },
      {
        id: 'contact',
        label: '联系技术顾问',
        description: '一对一实验选型、批次质检与机构采购支持',
        href: '/contact',
      },
    ],
  },
];

export default function AcademicSupportPage() {
  return (
    <>
      <AdaptiveHeader showNav />
      <SiteOverviewPage
        navigationId="academic-support"
        title="学术支持"
        subtitle="前沿研究热点综述、期刊论文速递、科普文章与实验技术答疑"
        heroMedia={{
          eyebrow: 'LIBEREAL 学术支持',
          imageSrc: '/images/home/resource-methods.webp',
          imageAlt: '查阅科研文献与学术资料',
        }}
        groups={ACADEMIC_SUPPORT_GROUPS}
      />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
