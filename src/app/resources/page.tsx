import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage, { type SiteOverviewGroup } from '@/components/SiteOverviewPage';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { PROTOCOL_DISCIPLINE_GROUPS } from '@/data/protocol-taxonomy';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '科研资源中心：实验指南、缓冲液与应用场景',
  description:
    '集中浏览 LIBEREAL 生物科研资源中心，按应用场景查找 Western Blot、ELISA、IHC、流式与分子实验工作流程、标准操作指南及常用缓冲液配方。',
  path: '/resources',
});

const RESOURCES_GROUPS: SiteOverviewGroup[] = [
  {
    id: 'scenes-protein-immuno',
    label: '应用与场景 · 蛋白与免疫',
    items: [
      {
        id: 'scene-wb',
        label: 'Western Blot',
        description: '蛋白定量、电泳转膜、封闭与抗体孵育选型',
        href: '/scenes/western-blot',
      },
      {
        id: 'scene-elisa',
        label: 'ELISA',
        description: '标准品梯度稀释、读数拟合与显色优化',
        href: '/scenes/elisa',
      },
      {
        id: 'scene-elispot',
        label: 'ELISpot / FluoroSpot',
        description: '单细胞分泌检测、显色与斑点读数参考',
        href: '/scenes/elispot-fluorospot',
      },
      {
        id: 'scene-ihc',
        label: 'IHC / 免疫组化',
        description: '切片脱蜡、抗原热修复与显色封片',
        href: '/scenes/ihc',
      },
      {
        id: 'scene-if',
        label: '免疫荧光',
        description: '多重染色、抗体搭配与共定位成像',
        href: '/scenes/immunofluorescence',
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
    id: 'scenes-cell-molecular',
    label: '应用与场景 · 细胞、分子与前沿',
    items: [
      {
        id: 'scene-flow',
        label: '流式细胞术',
        description: '多色 Panel 搭配、胞内外染色与补偿对照',
        href: '/scenes/flow-cytometry',
      },
      {
        id: 'scene-single-cell',
        label: '单细胞组学',
        description: '单细胞悬液制备、文库构建与质控流程',
        href: '/scenes/single-cell-omics',
      },
      {
        id: 'scene-spatial',
        label: '空间生物学',
        description: '组织切片原位检测与空间多组学实验设计',
        href: '/scenes/spatial-biology',
      },
      {
        id: 'scene-organoid',
        label: '类器官与 3D 细胞培养',
        description: '基质胶包埋、传代维持与成像鉴定',
        href: '/scenes/organoid-3d-culture',
      },
      {
        id: 'scene-crispr',
        label: 'CRISPR 基因编辑',
        description: '靶点设计、递送筛选与敲除验证流程',
        href: '/scenes/crispr-gene-editing',
      },
      {
        id: 'scene-molecular',
        label: '分子生物学',
        description: '核酸提取、PCR、克隆转化与表达验证',
        href: '/scenes/molecular-biology',
      },
    ],
  },
  {
    id: 'standard-protocols',
    label: '标准实验方法',
    items: [
      ...PROTOCOL_DISCIPLINE_GROUPS.map((group) => ({
        id: `protocol-group-${group.id}`,
        label: group.label,
        description: group.shortLabel,
        href: `/protocols?group=${encodeURIComponent(group.id)}`,
      })),
      {
        id: 'protocols-all',
        label: '查看全部标准实验方法',
        description: '按学科分类浏览全部湿实验操作步骤',
        href: '/protocols',
      },
    ],
  },
  {
    id: 'buffer-recipes',
    label: '缓冲液配制',
    items: [
      ...BUFFER_CATEGORY_ORDER.map((category) => ({
        id: `buffer-category-${category}`,
        label: category,
        href: `/protocols?tab=buffers&category=${encodeURIComponent(category)}`,
      })),
      {
        id: 'buffers-all',
        label: '查看全部缓冲液配方',
        description: '按实验方向检索配方并支持任意体积换算',
        href: '/protocols?tab=buffers',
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
        subtitle="应用与场景工作流、标准实验方法与常用缓冲液配制指南"
        heroMedia={{
          eyebrow: 'LIBEREAL 资源中心',
          imageSrc: '/images/home/research-life/pipetting-count.webp',
          imageAlt: '实验应用场景与标准湿实验方法',
        }}
        groups={RESOURCES_GROUPS}
      />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
