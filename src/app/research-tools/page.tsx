import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import SiteOverviewPage, { type SiteOverviewGroup } from '@/components/SiteOverviewPage';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '免费生物科研计算工具与公共分析平台',
  description:
    '提供 20 款移动端友好的免费科研计算与实验台小工具（溶液稀释、梯度稀释、离心换算、核酸拷贝数、SDS-PAGE 配胶、PCR Mix、引物 Tm、细胞铺板、动物给药与计时器），以及荧光光谱、CD 分子查询和公共分析软件导航。',
  path: '/research-tools',
});

const RESEARCH_TOOLS_GROUPS: SiteOverviewGroup[] = [
  {
    id: 'solution-centrifuge',
    label: '溶液、浓度与离心计算',
    items: [
      { id: 'calc-dilution', label: '溶液稀释计算器', description: 'C₁V₁ = C₂V₂，母液浓度与终体积加样量换算', href: '/research-tools/calculators?calculator=dilution' },
      { id: 'calc-serial', label: '梯度 / 系列稀释规划器', description: 'ELISA 标准品与 IC50 多梯度加样及富余计算', href: '/research-tools/calculators?calculator=serial-dilution' },
      { id: 'calc-centrifuge', label: '离心转速换算 (RPM ↔ ×g)', description: '内置常见台式微量/水平/微孔板转子半径预设', href: '/research-tools/calculators?calculator=centrifuge' },
      { id: 'calc-solution', label: '溶液配制计算', description: '按分子量、目标摩尔浓度与体积换算称量质量', href: '/research-tools/calculators?calculator=solution' },
      { id: 'calc-buffer', label: '缓冲液配方计算', description: '按目标体积与 pH 计算常用缓冲体系配比', href: '/research-tools/calculators?calculator=buffer' },
      { id: 'calc-mw', label: '分子量计算器', description: '按化学式或常见试剂快速计算分子量', href: '/research-tools/calculators?calculator=mw' },
      { id: 'calc-unit', label: '浓度与单位换算', description: '质量浓度、摩尔浓度与体积单位双向换算', href: '/research-tools/calculators?calculator=unit' },
    ],
  },
  {
    id: 'molecular-protein-immune',
    label: '分子、蛋白与免疫计算',
    items: [
      { id: 'calc-na', label: '核酸换算与 qPCR 拷贝数', description: 'ng/μL ↔ nM / copies/μL，含 OD260 纯度提示', href: '/research-tools/calculators?calculator=nucleic-acid' },
      { id: 'calc-pcr-mix', label: 'PCR / qPCR Master Mix 配制', description: '单管用量按管数与富余系数一键放大', href: '/research-tools/calculators?calculator=pcr-mastermix' },
      { id: 'calc-primer', label: '引物分析 (Tm / GC% / 反向互补)', description: '盐校正 Tm 值、GC 夹子与连续碱基风险检查', href: '/research-tools/calculators?calculator=primer-tools' },
      { id: 'calc-ligation', label: '载体-插入片段连接比例', description: 'Ligation / Gibson 目标摩尔比插入 ng 计算', href: '/research-tools/calculators?calculator=ligation' },
      { id: 'calc-sds', label: 'SDS-PAGE 凝胶配制计算器', description: '6%–15% 分离胶与 5% 浓缩胶精确微升配方', href: '/research-tools/calculators?calculator=sds-page' },
      { id: 'calc-protein', label: '蛋白浓度与序列 MW / pI / A280', description: 'mg/mL ↔ μM 与氨基酸序列理论理化性质估算', href: '/research-tools/calculators?calculator=protein-calc' },
      { id: 'calc-ab', label: '抗体稀释与分装助手', description: '按 1:X 或 μg/mL 配工作液并规划原液分装管数', href: '/research-tools/calculators?calculator=antibody-dilution' },
      { id: 'calc-elisa', label: 'ELISA 曲线拟合与计算', description: '四参数 4PL 标准曲线拟合与样本浓度反算', href: '/research-tools/calculators?calculator=elisa' },
    ],
  },
  {
    id: 'cell-vivo-bench',
    label: '细胞、体内与实验台工具',
    items: [
      { id: 'calc-cell', label: '细胞计数与孔板铺板换算', description: '血球计数板活率 + 6/12/24/96 孔板加样计算', href: '/research-tools/calculators?calculator=cell-seeding' },
      { id: 'calc-animal', label: '动物给药剂量与溶剂配制', description: '按体重、mg/kg、只数与天数算总称量 mg 数', href: '/research-tools/calculators?calculator=animal-dosing' },
      { id: 'calc-abx', label: '常用抗生素母液 & 工作浓度速查', description: '12 种常用抗生素配方与一键添加量计算', href: '/research-tools/calculators?calculator=antibiotics' },
      { id: 'calc-vessels', label: '细胞培养容器参数速查 & 换算', description: '孔板/皿/瓶面积、推荐液量与面积比例换算', href: '/research-tools/calculators?calculator=culture-vessels' },
      { id: 'calc-timer', label: '多通道实验计时器', description: '绝对时间戳倒计时，手机切后台锁屏不跑偏', href: '/research-tools/calculators?calculator=lab-timer' },
    ],
  },
  {
    id: 'spectra-cd-public',
    label: '荧光光谱、CD 分子与公共分析软件',
    items: [
      { id: 'spectra-viewer', label: '荧光光谱查看器', description: '比对常用荧光染料激发发射光谱与多色通道溢漏', href: '/research-tools/spectra' },
      { id: 'cd-markers', label: 'CD 分子标志物查询', description: '按 CD 编号、细胞谱系与别名分页快速检索', href: '/research-tools/cd-markers' },
      { id: 'public-tools-all', label: '全部公共工具与分析软件', description: '按研究方向整理的开源生信、图像分析与数据库导航', href: '/public-tools' },
      { id: 'public-tools-antibody-immune', label: '抗体验证与免疫资源', description: '抗体验证、表位查询与免疫参考数据库', href: '/public-tools?group=antibody-immune' },
      { id: 'public-tools-cell-flow', label: '细胞图谱与流式分析', description: '单细胞注释、公共图谱与流式 FCS 数据分析', href: '/public-tools?group=cell-flow' },
      { id: 'public-tools-imaging-spatial', label: '图像与空间分析', description: '显微图像量化、空间转录组与组织分割工具', href: '/public-tools?group=imaging-spatial' },
      { id: 'public-tools-sequence-editing', label: '序列编辑与结构分析', description: '引物设计、载体比对、基因编辑与序列分析软件', href: '/public-tools?group=sequence-editing' },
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
        subtitle="移动端友好实验计算器、荧光光谱、CD 分子查询与公共分析软件"
        heroMedia={{
          eyebrow: 'LIBEREAL 研究工具',
          imageSrc: '/images/home/resource-tools.webp',
          imageAlt: '生物科研计算工具与数据分析平台',
        }}
        groups={RESEARCH_TOOLS_GROUPS}
        collapsibleOnMobile
      />
      <SiteFooter />
      <MobileBottomNav />
    </>
  );
}
