import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage, { type SiteOverviewGroup } from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '科研资源中心：实验指南、缓冲液与应用场景',
  description:
    '集中浏览 LIBEREAL 生物科研资源中心，按应用场景查找 Western Blot、ELISA、IHC、流式与分子实验工作流程、标准操作指南及常用缓冲液配方。',
  path: '/resources',
});

const RESOURCES_GROUPS: SiteOverviewGroup[] = [
  {
    id: 'scene-workflows',
    label: '实验场景工作流',
    items: [
      {
        id: 'scene-wb',
        label: 'Western Blot 工作流',
        description: '蛋白定量、电泳转膜、封闭与抗体孵育选型',
        href: '/scenes/western-blot',
      },
      {
        id: 'scene-elisa',
        label: 'ELISA 检测工作流',
        description: '标准品梯度稀释、读数拟合与显色优化',
        href: '/scenes/elisa',
      },
      {
        id: 'scene-ihc',
        label: 'IHC 免疫组化工作流',
        description: '切片脱蜡、抗原热修复与显色封片',
        href: '/scenes/ihc',
      },
      {
        id: 'scene-flow',
        label: '流式细胞术工作流',
        description: '多色 Panel 搭配、胞内外染色与补偿对照',
        href: '/scenes/flow-cytometry',
      },
      {
        id: 'scene-all',
        label: '查看全部实验场景',
        description: '按蛋白、免疫、细胞、分子与前沿方向浏览',
        href: '/scenes',
      },
    ],
  },
  {
    id: 'sops-and-buffers',
    label: '标准操作指南与缓冲液',
    items: [
      {
        id: 'protocols-list',
        label: '标准操作指南',
        description: '覆盖蛋白免疫、细胞成像与分子克隆的湿实验 SOP',
        href: '/protocols',
      },
      {
        id: 'buffers-list',
        label: '常用缓冲液配方',
        description: 'PBS、TBST、RIPA、柠檬酸钠与 Tris-EDTA 配制配方',
        href: '/protocols?tab=buffers',
      },
      {
        id: 'faq-troubleshooting',
        label: '实验常见问题与排查',
        description: '高背景、弱信号、条带拖尾等典型异常排查',
        href: '/faq',
      },
    ],
  },
  {
    id: 'discoveries-and-trends',
    label: '科研发现与前沿研究',
    items: [
      {
        id: 'discoveries',
        label: '科研发现',
        description: '实验室科普文章与生命科学期刊论文速递',
        href: '/discoveries',
      },
      {
        id: 'journals',
        label: '期刊论文速递',
        description: '精选生物医学与免疫学期刊最新研究摘要',
        href: '/discoveries?tab=journals',
      },
      {
        id: 'trends',
        label: '前沿研究热点专题',
        description: '空间多组学、单细胞、铁死亡与蛋白降解专题综述',
        href: '/research/trends',
      },
    ],
  },
  {
    id: 'tools-and-support',
    label: '在线工具与技术支持',
    items: [
      {
        id: 'research-tools',
        label: '科研计算工具集',
        description: '稀释、溶液配制、分子量、单位换算与 ELISA 拟合',
        href: '/research-tools',
      },
      {
        id: 'public-tools',
        label: '公共工具与分析软件',
        description: '开源分析软件、图谱数据库与科研效率工具',
        href: '/public-tools',
      },
      {
        id: 'help-support',
        label: '帮助与技术支持',
        description: '采购流程说明、账户帮助与技术顾问联系',
        href: '/help',
      },
    ],
  },
];

export default function ResourcesPage() {
  return (
    <>
      <AdaptiveHeader showNav />
      <SiteOverviewPage
        navigationId="resources"
        title="资源中心"
        subtitle="实验场景工作流、标准操作指南、常用缓冲液与前沿研究资料"
        groups={RESOURCES_GROUPS}
      />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
