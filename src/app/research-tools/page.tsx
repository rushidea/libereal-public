import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage, { type SiteOverviewGroup } from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '免费生物科研计算工具与公共分析平台',
  description:
    '提供面向日常实验的免费科研计算工具，包括溶液稀释与摩尔浓度换算、荧光光谱查看、CD 分子检索以及常用公共生物信息分析工具导航，助力高效完成实验设计。',
  path: '/research-tools',
});

const RESEARCH_TOOLS_GROUPS: SiteOverviewGroup[] = [
  {
    id: 'solution-concentration',
    label: '溶液配制与浓度换算',
    items: [
      {
        id: 'calc-dilution',
        label: '稀释计算器',
        description: 'C₁V₁ = C₂V₂，母液浓度与终体积加样量换算',
        href: '/research-tools/calculators?calculator=dilution',
      },
      {
        id: 'calc-solution',
        label: '溶液配制计算',
        description: '按分子量、目标摩尔浓度与体积换算称量质量',
        href: '/research-tools/calculators?calculator=solution',
      },
      {
        id: 'calc-buffer',
        label: '缓冲液配方计算',
        description: '按目标体积与 pH 计算常用缓冲体系配比',
        href: '/research-tools/calculators?calculator=buffer',
      },
    ],
  },
  {
    id: 'optics-assay',
    label: '荧光光谱与检测拟合',
    items: [
      {
        id: 'spectra-viewer',
        label: '荧光光谱查看器',
        description: '比对常用荧光染料激发发射光谱与多色通道溢漏',
        href: '/research-tools/spectra',
      },
      {
        id: 'calc-elisa',
        label: 'ELISA 曲线拟合与计算',
        description: '四参数 4PL 与标准曲线回归拟合及样本浓度反算',
        href: '/research-tools/calculators?calculator=elisa',
      },
      {
        id: 'cd-markers',
        label: 'CD 分子标志物查询',
        description: '按 CD 编号、细胞谱系与标志物别名快速检索',
        href: '/research-tools/cd-markers',
      },
    ],
  },
  {
    id: 'mw-unit',
    label: '分子量与单位换算',
    items: [
      {
        id: 'calc-mw',
        label: '分子量计算器',
        description: '按化学式或常见实验室试剂快速计算分子量',
        href: '/research-tools/calculators?calculator=mw',
      },
      {
        id: 'calc-unit',
        label: '浓度与单位换算',
        description: '质量浓度、摩尔浓度与体积单位双向换算',
        href: '/research-tools/calculators?calculator=unit',
      },
    ],
  },
  {
    id: 'public-tools-and-buffers',
    label: '公共分析工具与配方库',
    items: [
      {
        id: 'public-tools',
        label: '公共工具与分析软件目录',
        description: '按研究方向整理的开源生信、图像分析与数据库导航',
        href: '/public-tools',
      },
      {
        id: 'buffer-library',
        label: '常用缓冲液配方库',
        description: 'PBS、TBST、RIPA、TAE 等标准配制步骤与用量缩放',
        href: '/protocols?tab=buffers',
      },
    ],
  },
];

export default function ResearchToolsPage() {
  return (
    <>
      <AdaptiveHeader showNav />
      <SiteOverviewPage
        navigationId="research-tools"
        title="研究工具"
        subtitle="溶液稀释与摩尔换算、荧光光谱查看、CD 分子检索与公共生信分析入口"
        groups={RESEARCH_TOOLS_GROUPS}
      />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
