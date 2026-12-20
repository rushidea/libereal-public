import { Activity, Atom, BarChart3, Brain, CircleDot, Dna, Droplets, Flame, Magnet, Microscope, Package, Sprout, TestTube } from 'lucide-react';
import type { ComponentType } from 'react';

export type SceneLevel = 'beginner' | 'intermediate' | 'expert';
export type SceneIntent = 'first' | 'repeat';

export type SceneBundle = {
  title: string;
  summary: string;
  required: string[];
  recommended: string[];
  upgrades: string[];
  productLinks: { label: string; href: string }[];
  inquiryNote: string;
};

export type SceneDifficulty = {
  id: string;
  label: string;
  symptom: string;
  causes: string[];
  checks: string[];
  fixes: string[];
  productLinks: { label: string; href: string }[];
  bundleHint: string;
  inquiryNote: string;
};

export type SceneResource = {
  label: string;
  href: string;
  description: string;
  category?: string;
  iconUrl?: string;
  contextLabel?: string;
  licenseLabel?: string;
  accessNote?: string;
};

export type ScenePoint = {
  title: string;
  description: string;
};

export type SceneWorkflowStep = ScenePoint & {
  checks: string[];
  outputs: string[];
  productLinks: { label: string; href: string }[];
};

export type SceneDecisionPoint = ScenePoint & {
  productLinks?: { label: string; href: string }[];
};

export type SceneDefinition = {
  slug: string;
  title: string;
  eyebrow: string;
  summary: string;
  icon: ComponentType<{ className?: string }>;
  accentClass: string;
  overview: ScenePoint[];
  workflow: SceneWorkflowStep[];
  decisionPoints: SceneDecisionPoint[];
  difficulties: SceneDifficulty[];
  productLinks: { label: string; href: string }[];
  protocols: SceneResource[];
  analysisSoftware?: SceneResource[];
  supportLinks: SceneResource[];
  brands: string[];
  faqs: { question: string; answer: string }[];
  bundles: Record<SceneLevel, Record<SceneIntent, SceneBundle>>;
};

export const sceneLevelLabels: Record<SceneLevel, string> = {
  beginner: '入门',
  intermediate: '进阶中级',
  expert: '资深专家',
};

export const sceneIntentLabels: Record<SceneIntent, string> = {
  first: '初购配置',
  repeat: '复购补货',
};

const antibodyPublicResources: SceneResource[] = [
  {
    label: 'Antibodypedia',
    href: 'https://www.antibodypedia.com/',
    description: '公共抗体验证数据库；按靶标和实验应用查询独立验证评分与参考资料。',
    category: '抗体验证与选型',
    licenseLabel: '公共数据库',
  },
  {
    label: 'CiteAb',
    href: 'https://www.citeab.com/',
    description: '抗体文献引用检索引擎；按靶标、物种与应用筛选文献引用频次与实测记录。',
    category: '抗体验证与选型',
    licenseLabel: '免费检索',
  },
  {
    label: 'Human Protein Atlas',
    href: 'https://www.proteinatlas.org/',
    description: 'CC BY-SA 公共蛋白表达图谱；查看基因与蛋白的组织定位、亚细胞分布及抗体验证图像。',
    category: '蛋白表达与抗体验证',
    licenseLabel: 'CC BY-SA',
  },
];

/**
 * B06 研究专题中反复涉及的公共计算资源。它们用于提出和整理研究假设，
 * 不代表实验验证、产品性能或临床结论。
 */
const computationalMolecularResearchTools: SceneResource[] = [
  {
    label: 'RCSB Protein Data Bank',
    href: 'https://www.rcsb.org/',
    description: '公共实验大分子结构数据库（CC0 开放数据）；检索三维坐标与实验条件时需结合原始论文判读。',
    category: '蛋白结构与相互作用',
    contextLabel: '结构预测与结构测量',
    licenseLabel: 'CC0 开放数据',
  },
  {
    label: 'AlphaFold Protein Structure Database',
    href: 'https://alphafold.ebi.ac.uk/',
    description: 'CC BY 4.0 公共蛋白预测结构库；适合生成结构假说，高置信度不能替代实验结构与功能验证。',
    category: '蛋白结构与相互作用',
    contextLabel: '结构预测与结构测量',
    licenseLabel: 'CC BY 4.0',
  },
  {
    label: 'ColabFold',
    href: 'https://github.com/sokrypton/ColabFold',
    description: 'MIT 开源蛋白及复合体结构快速预测工作流（基于 MMseqs2）；模型与置信度不可替代界面和功能实验。',
    category: '蛋白结构与相互作用',
    contextLabel: '结构预测与结构测量',
    licenseLabel: 'MIT',
  },
  {
    label: 'Boltz',
    href: 'https://github.com/jwohlwend/boltz',
    description: 'MIT 开源生物大分子复合体结构与结合亲和力预测模型（Boltz-2）；预测结构与打分仍需湿实验复核。',
    category: '蛋白结构与相互作用',
    contextLabel: '结构预测与结构测量',
    licenseLabel: 'MIT',
  },
  {
    label: 'Chai-1',
    href: 'https://github.com/chaidiscovery/chai-lab',
    description: 'Apache-2.0 开源多模态分子结构预测模型；支持蛋白、核酸及小分子配体复合物建模，须配合实验验证。',
    category: '蛋白结构与相互作用',
    contextLabel: '结构预测与结构测量',
    licenseLabel: 'Apache-2.0',
  },
  {
    label: 'Mol* Viewer',
    href: 'https://molstar.org/',
    description: 'MIT 开源网页端三维分子结构与冷冻电镜密度图交互查看器，支持大型生物分子复合体实时渲染。',
    category: '三维结构可视化',
    contextLabel: '结构预测与结构测量',
    licenseLabel: 'MIT',
  },
  {
    label: 'Electron Microscopy Data Bank',
    href: 'https://www.ebi.ac.uk/emdb/',
    description: '公共冷冻电镜三维密度图与断层图归档库；解析沉积图需核对局部分辨率、原子模型与原始论文。',
    category: '冷冻电镜数据与分析',
    contextLabel: '冷冻电镜与原位结构',
    licenseLabel: 'CC0 开放数据',
  },
  {
    label: 'EMPIAR',
    href: 'https://www.ebi.ac.uk/empiar/',
    description: '公共电子显微镜原始二维显微图像档案库；复用数据时须核对样本制样、采集参数与完整处理流程。',
    category: '冷冻电镜数据与分析',
    contextLabel: '冷冻电镜与原位结构',
    licenseLabel: 'CC0 开放数据',
  },
  {
    label: 'RELION',
    href: 'https://github.com/3dem/relion',
    description: 'GPL-2.0 开源冷冻电镜单颗粒重构与亚断层平均软件；重建质量取决于制样、颗粒挑选与分类参数。',
    category: '冷冻电镜数据与分析',
    contextLabel: '冷冻电镜与原位结构',
    licenseLabel: 'GPL-2.0',
  },
  {
    label: 'ChEMBL',
    href: 'https://www.ebi.ac.uk/chembl/',
    description: 'CC BY-SA 公共生物活性分子与靶点数据库；跨文献活性值不可直接横向比较，亦不可替代本项目复验。',
    category: '化合物与生物活性数据',
    contextLabel: 'AI 分子设计与虚拟筛选',
    licenseLabel: 'CC BY-SA',
  },
  {
    label: 'PubChem',
    href: 'https://pubchem.ncbi.nlm.nih.gov/',
    description: 'NCBI 公共化合物结构与生物测定数据库；适合候选检索，条目本身不证明样品纯度或实验可重复性。',
    category: '化合物与生物活性数据',
    contextLabel: 'AI 分子设计与虚拟筛选',
    licenseLabel: '公共数据库',
  },
  {
    label: 'DeepChem',
    href: 'https://github.com/deepchem/deepchem',
    description: 'MIT 开源分子机器学习与性质预测工具库；回顾性基准指标不能替代前瞻性化学合成和实验命中率。',
    category: 'AI 分子建模与化学信息学',
    contextLabel: 'AI 分子设计与虚拟筛选',
    licenseLabel: 'MIT',
  },
  {
    label: 'AutoDock Vina',
    href: 'https://github.com/forlilab/AutoDock-Vina',
    description: 'Apache-2.0 开源分子对接引擎；用于快速生成与排序结合构象，对接得分不等于真实结合力或活性。',
    category: '分子对接与虚拟筛选',
    contextLabel: 'AI 分子设计与虚拟筛选',
    licenseLabel: 'Apache-2.0',
  },
  {
    label: 'GNINA',
    href: 'https://github.com/gnina/gnina',
    description: 'Apache-2.0 / GPL 开源深度学习分子对接软件，结合卷积神经网络对配体结合构象重打分，仍需生化复验。',
    category: '分子对接与虚拟筛选',
    contextLabel: 'AI 分子设计与虚拟筛选',
    licenseLabel: 'Apache-2.0',
  },
  {
    label: 'RDKit',
    href: 'https://github.com/rdkit/rdkit',
    description: 'BSD-3 开源化学信息学核心工具包；提供分子表征、子结构检索与描述符计算，计算性质仍需实验确认。',
    category: 'AI 分子建模与化学信息学',
    contextLabel: 'AI 分子设计与虚拟筛选',
    licenseLabel: 'BSD-3',
  },
  {
    label: 'ProteinMPNN',
    href: 'https://github.com/dauparas/ProteinMPNN',
    description: 'MIT 开源基于骨架反向折叠的蛋白序列设计工具；生成序列仍需构建克隆、表达纯化与功能验证。',
    category: '蛋白设计与工程',
    contextLabel: '从头蛋白设计与工程',
    licenseLabel: 'MIT',
  },
  {
    label: 'RFdiffusion',
    href: 'https://github.com/RosettaCommons/RFdiffusion',
    description: 'BSD 开源生成式蛋白从头骨架设计模型；生成骨架不等于可溶性表达、正确折叠或具备目标功能。',
    category: '蛋白设计与工程',
    contextLabel: '从头蛋白设计与工程',
    licenseLabel: 'BSD',
  },
  {
    label: 'ESM',
    href: 'https://github.com/Biohub/esm',
    description: 'EvolutionaryScale / Biohub 开源蛋白语言与多模态生成模型（ESM3/ESMC）；候选设计须经湿实验验证。',
    category: '蛋白设计与工程',
    contextLabel: '从头蛋白设计与工程',
    licenseLabel: '开源模型',
  },
];

const wbBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '新手 WB 初购组合',
      summary: '适合第一次搭建 Western Blot 体系的实验室，重点补齐基础试剂和常用耗材。',
      required: ['WB 一抗', 'HRP 偶联二抗', 'ECL 发光液', 'PVDF 膜', '预染蛋白 Marker'],
      recommended: ['RIPA 裂解液', 'BCA 蛋白定量试剂盒', '封闭液', 'TBST 洗液', '转膜缓冲液'],
      upgrades: ['高灵敏 ECL', '预制胶', '转膜套装'],
      productLinks: [
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
        { label: 'HRP偶联二抗', href: '/products/catalog?sub=HRP偶联二抗' },
      ],
      inquiryNote: 'Western Blot 新手初购组合：一抗、HRP 二抗、ECL、PVDF 膜、Marker、裂解液、BCA、封闭液、TBST。',
    },
    repeat: {
      title: '新手 WB 复购补货',
      summary: '适合已经跑通 WB 流程后补充高频消耗品，避免重复采购低频工具项。',
      required: ['常用一抗补货', 'HRP 二抗补货', 'ECL 发光液', 'PVDF 膜'],
      recommended: ['TBST 洗液', '封闭液', '蛋白 Marker'],
      upgrades: ['高灵敏 ECL', '大包装洗液/缓冲液'],
      productLinks: [
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
      ],
      inquiryNote: 'Western Blot 新手复购补货：常用一抗/二抗、ECL、PVDF 膜、TBST、封闭液。',
    },
  },
  intermediate: {
    first: {
      title: '进阶 WB 初购组合',
      summary: '适合需要兼顾多靶点、多样本和对照体系的团队，强调抗体验证和背景控制。',
      required: ['目标蛋白一抗', '内参抗体', 'HRP 二抗', '阳性/阴性对照样本', '高灵敏 ECL'],
      recommended: ['蛋白酶/磷酸酶抑制剂', 'BCA 试剂盒', '低背景封闭液', 'PVDF/NC 膜对比'],
      upgrades: ['磷酸化抗体组合', 'IP/Co-IP 前处理试剂', '多规格 ECL 梯度选择'],
      productLinks: [
        { label: '内参抗体', href: '/products/catalog?sub=内参抗体&application=WB' },
        { label: '磷酸化抗体', href: '/products/catalog?sub=磷酸化抗体&application=WB' },
        { label: 'ChIP和IP试剂', href: '/products/catalog?sub=ChIP和IP试剂' },
      ],
      inquiryNote: 'Western Blot 进阶初购组合：目标蛋白、内参、磷酸化抗体、高灵敏 ECL、低背景封闭体系。',
    },
    repeat: {
      title: '进阶 WB 复购补货',
      summary: '适合稳定课题组复现实验并控制单次成本，优先补充已验证品牌和批量规格。',
      required: ['已验证一抗/二抗', '高频 ECL', 'PVDF 膜', '蛋白 Marker'],
      recommended: ['批量 TBST/封闭液', 'BCA 补货', '裂解液补货'],
      upgrades: ['替代品牌比价', '同靶点多克隆验证', '授信月结与批量报价'],
      productLinks: [
        { label: '抗体组合套装', href: '/products/catalog?sub=抗体组合套装' },
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
      ],
      inquiryNote: 'Western Blot 进阶复购补货：已验证抗体、高频 ECL、PVDF、Marker、批量缓冲液。',
    },
  },
  expert: {
    first: {
      title: '专家 WB 初购组合',
      summary: '适合高难样本、低丰度蛋白或需要建立高灵敏检测平台的团队。',
      required: ['高特异性一抗', '高灵敏 ECL', '低背景封闭体系', '高质量膜材', '完整对照抗体'],
      recommended: ['亚细胞组分提取试剂', '磷酸化保护体系', 'IP/Co-IP 试剂', '多品牌抗体验证'],
      upgrades: ['定制抗体', '自动化 Western 相关试剂', '长期批量供货方案'],
      productLinks: [
        { label: 'ChIP和IP抗体', href: '/products/catalog?sub=ChIP和IP抗体' },
        { label: '磷酸化抗体', href: '/products/catalog?sub=磷酸化抗体&application=WB' },
        { label: '重组多抗和传统多抗', href: '/products/catalog?sub=重组多抗和传统多抗&application=WB' },
      ],
      inquiryNote: 'Western Blot 专家初购组合：高灵敏、低背景、多品牌验证、IP/Co-IP 和磷酸化体系。',
    },
    repeat: {
      title: '专家 WB 复购补货',
      summary: '适合长期项目和平台型实验室，强调批量、稳定批次、授信账期和折扣政策。',
      required: ['大包装 ECL', '批量 PVDF 膜', '稳定批次一抗/二抗', '常用 Marker'],
      recommended: ['批量缓冲液', '项目专属备货', '多课题组共享清单'],
      upgrades: ['专属折扣模板', '授信额度', '长期供货协议'],
      productLinks: [
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
      ],
      inquiryNote: 'Western Blot 专家复购补货：大包装、稳定批次、批量报价、授信账期和专属折扣。',
    },
  },
};

const elisaBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '新手 ELISA 初购组合',
      summary: '适合第一次做 ELISA 定量检测的用户，优先选择完整试剂盒和基础耗材。',
      required: ['目标指标 ELISA 试剂盒', '标准品', '酶标板', '洗液', 'TMB 底物'],
      recommended: ['封板膜', '移液枪吸头', '样本稀释液', '终止液', '酶标仪适配耗材'],
      upgrades: ['预包被板', '高灵敏试剂盒', '多指标组合检测'],
      productLinks: [
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
        { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
      inquiryNote: 'ELISA 新手初购组合：目标指标试剂盒、标准品、酶标板、洗液、底物、封板膜和样本稀释液。',
    },
    repeat: {
      title: '新手 ELISA 复购补货',
      summary: '适合已确认检测指标后补充试剂盒和高消耗辅助试剂。',
      required: ['同指标 ELISA 试剂盒', '洗液', 'TMB 底物', '封板膜'],
      recommended: ['标准品补货', '样本稀释液', '吸头/板材'],
      upgrades: ['同指标不同品牌比价', '批量规格', '现货优先方案'],
      productLinks: [
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
      inquiryNote: 'ELISA 新手复购补货：同指标试剂盒、洗液、TMB、封板膜、标准品和耗材。',
    },
  },
  intermediate: {
    first: {
      title: '进阶 ELISA 初购组合',
      summary: '适合多样本类型、多物种或多指标检测，重点关注检测范围、灵敏度和样本兼容性。',
      required: ['目标指标试剂盒', '匹配物种试剂盒', '标准曲线材料', '样本预处理试剂'],
      recommended: ['抗体对和蛋白标准品', '重复孔耗材', '质控样本', '洗板相关耗材'],
      upgrades: ['竞争法ELISA', '多指标联检', '抗体对与标准品组合'],
      productLinks: [
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
        { label: '竞争法ELISA', href: '/products/catalog?sub=竞争法ELISA' },
      ],
      inquiryNote: 'ELISA 进阶初购组合：多物种/多样本试剂盒、标准曲线、样本预处理、质控和抗体对。',
    },
    repeat: {
      title: '进阶 ELISA 复购补货',
      summary: '适合稳定检测项目持续补货，优先保障批次一致性和检测窗口稳定。',
      required: ['已验证试剂盒批量补货', '标准品', '洗液', '底物'],
      recommended: ['同批次/近批次需求备注', '样本稀释液', '质控样本'],
      upgrades: ['批量折扣', '替代品牌备选', '授信账期'],
      productLinks: [
        { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
      inquiryNote: 'ELISA 进阶复购补货：已验证试剂盒、同批次需求、标准品、底物、洗液和批量报价。',
    },
  },
  expert: {
    first: {
      title: '专家 ELISA 初购组合',
      summary: '适合低丰度因子、复杂样本或方法开发，支持高灵敏和定制化检测方案。',
      required: ['高灵敏 ELISA 试剂盒', '抗体对', '重组蛋白标准品', '样本预处理体系'],
      recommended: ['夹心法ELISA', '多指标验证组合', '基质效应评估材料'],
      upgrades: ['定制抗体对', '方法学开发支持', '大样本项目报价'],
      productLinks: [
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
      ],
      inquiryNote: 'ELISA 专家初购组合：高灵敏检测、抗体对、重组蛋白标准品、复杂样本方法开发。',
    },
    repeat: {
      title: '专家 ELISA 复购补货',
      summary: '适合平台项目和大样本队列，强调批量供应、价格稳定和长期合作。',
      required: ['批量 ELISA 试剂盒', '标准品', '辅助试剂', '项目备货'],
      recommended: ['长期批次管理', '多指标项目清单', '质控材料'],
      upgrades: ['专属折扣模板', '授信额度', '长期供货协议'],
      productLinks: [
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
      inquiryNote: 'ELISA 专家复购补货：批量试剂盒、长期批次管理、项目备货、授信账期和专属折扣。',
    },
  },
};

const ihcBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '新手 IHC 初购组合',
      summary: '适合第一次做免疫组化染色的用户，重点补齐切片、修复、封闭、检测和显色材料。',
      required: ['IHC 验证一抗', 'HRP 聚合物检测系统', '抗原修复液', 'DAB 显色液', '苏木素复染液'],
      recommended: ['封闭液', 'PBS/TBS 洗液', '防脱载玻片', '封片剂', '阳性组织对照'],
      upgrades: ['预稀释 IHC 一抗', '自动染色机兼容试剂', '多重 IHC 检测体系'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '二抗', href: '/products/catalog?cat=二抗' },
      ],
      inquiryNote: 'IHC 新手初购组合：IHC 验证一抗、HRP 检测系统、抗原修复液、DAB、苏木素、封闭液、防脱片和封片剂。',
    },
    repeat: {
      title: '新手 IHC 复购补货',
      summary: '适合已跑通染色流程后补充高频消耗品，优先保持抗体、修复液和显色体系一致。',
      required: ['已验证一抗补货', 'DAB 显色液', '抗原修复液', '封片剂'],
      recommended: ['PBS/TBS 洗液', '封闭液', '防脱载玻片', '苏木素复染液'],
      upgrades: ['同靶点替代抗体', '更低背景检测系统', '批量切片项目备货'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: 'IHC 新手复购补货：已验证一抗、DAB、抗原修复液、封闭液、PBS/TBS、防脱片和封片剂。',
    },
  },
  intermediate: {
    first: {
      title: '进阶 IHC 初购组合',
      summary: '适合多组织、多靶点或需要评分一致性的项目，强调对照体系和背景控制。',
      required: ['多靶点 IHC 一抗', '阳性/阴性组织对照', 'HRP 或 AP 检测系统', '柠檬酸/EDTA 修复液'],
      recommended: ['内源性过氧化物酶封闭液', '正常血清封闭液', '抗体稀释液', '质控切片'],
      upgrades: ['双染/多重 IHC 试剂', '数字病理扫描兼容封片剂', '项目批次锁定'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '单抗和重组抗体', href: '/products/catalog?sub=单抗和重组抗体&application=IHC' },
      ],
      inquiryNote: 'IHC 进阶初购组合：多靶点一抗、组织对照、HRP/AP 检测系统、抗原修复、内源酶封闭和质控切片。',
    },
    repeat: {
      title: '进阶 IHC 复购补货',
      summary: '适合稳定项目持续补货，重点是保持抗体批次、修复条件、显色时间和封片体系一致。',
      required: ['已验证一抗/二抗', '检测系统补货', 'DAB/底物', '修复液'],
      recommended: ['批量防脱片', '封闭液', '洗液', '批次桥接对照切片'],
      upgrades: ['替代品牌比价', '同批次或近批次备注', '自动化染色试剂匹配'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: 'IHC 进阶复购补货：已验证抗体、检测系统、DAB、修复液、防脱片、对照切片和批次备注。',
    },
  },
  expert: {
    first: {
      title: '专家 IHC 初购组合',
      summary: '适合低丰度靶点、临床样本队列或多重染色项目，强调验证、灵敏度和批间一致性。',
      required: ['高特异性 IHC 一抗', '高灵敏聚合物检测系统', '多组织阳性/阴性对照', '优化型修复液'],
      recommended: ['信号放大试剂', '多重 IHC 检测试剂', '数字病理质控材料', '批量封片耗材'],
      upgrades: ['定制抗体或抗体筛选', '大样本项目备货', '长期批次管理'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '定制抗体服务', href: '/products/catalog?q=custom%20antibody' },
      ],
      inquiryNote: 'IHC 专家初购组合：低丰度靶点、高灵敏检测、多组织对照、多重染色、信号放大和批量项目备货。',
    },
    repeat: {
      title: '专家 IHC 复购补货',
      summary: '适合长期队列和平台型实验室，关注同批次、稳定供货、评分一致性和批量价格。',
      required: ['稳定批次一抗', '批量检测系统', 'DAB/修复液项目备货', '对照切片'],
      recommended: ['批量防脱片和封片剂', '项目专属补货清单', '桥接质控切片'],
      upgrades: ['专属折扣模板', '授信额度', '长期供货协议'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: 'IHC 专家复购补货：稳定批次一抗、批量检测系统、DAB/修复液备货、对照切片、授信账期和长期供货。',
    },
  },
};

const immunofluorescenceBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '新手免疫荧光初购组合',
      summary: '适合第一次做细胞或切片免疫荧光，重点是买齐一抗、荧光二抗、核染、封闭通透和抗淬灭封片材料。',
      required: ['IF 验证一抗', '荧光二抗', 'DAPI/核染料', '封闭液', '抗淬灭封片剂'],
      recommended: ['固定液', '通透液', 'PBS/TBS 洗液', '爬片/防脱载玻片', '无一抗阴性对照'],
      upgrades: ['交叉吸附荧光二抗', '预吸附二抗', '共聚焦适配封片剂'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
        { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: '免疫荧光新手初购组合：IF 验证一抗、荧光二抗、DAPI、封闭液、通透液、PBS/TBS、抗淬灭封片剂和对照材料。',
    },
    repeat: {
      title: '新手免疫荧光复购补货',
      summary: '适合已跑通染色流程后补充高频消耗品，优先保持抗体、二抗通道和封片体系一致。',
      required: ['已验证一抗补货', '荧光二抗补货', 'DAPI/核染料', '抗淬灭封片剂'],
      recommended: ['PBS/TBS 洗液', '封闭/通透液', '爬片/载玻片', '低吸附耗材'],
      upgrades: ['更亮荧光染料二抗', '低背景封闭液', '批量项目备货'],
      productLinks: [
        { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: '免疫荧光新手复购补货：已验证一抗、荧光二抗、DAPI、抗淬灭封片剂、PBS/TBS、封闭和通透试剂。',
    },
  },
  intermediate: {
    first: {
      title: '进阶免疫荧光初购组合',
      summary: '适合双标、三标或共定位项目，重点是通道规划、宿主搭配、交叉反应控制和对照体系。',
      required: ['多靶点 IF 一抗', '多通道荧光二抗', '交叉吸附二抗', 'DAPI/膜或细胞器染料'],
      recommended: ['同型对照', '无一抗对照', '抗体稀释液', '抗淬灭封片剂', '低背景封闭液'],
      upgrades: ['直接偶联抗体试剂盒', 'TSA 信号放大', '共聚焦成像适配耗材'],
      productLinks: [
        { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: '荧光标记试剂盒', href: '/products/catalog?sub=荧光偶联试剂盒' },
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
      ],
      inquiryNote: '免疫荧光进阶初购组合：多靶点一抗、多通道荧光二抗、交叉吸附二抗、DAPI、同型/无一抗对照和抗淬灭封片剂。',
    },
    repeat: {
      title: '进阶免疫荧光复购补货',
      summary: '适合稳定共定位项目持续补货，重点维持荧光通道、曝光参数和抗体批次一致。',
      required: ['已验证一抗/荧光二抗', 'DAPI/核染料', '抗淬灭封片剂', '封闭/通透液'],
      recommended: ['桥接对照样本', '低自发荧光耗材', '同批次或近批次备注'],
      upgrades: ['替代荧光通道方案', '更高亮度二抗', '项目专属补货清单'],
      productLinks: [
        { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: '免疫荧光进阶复购补货：已验证抗体、荧光二抗、DAPI、抗淬灭封片剂、桥接对照和批次备注。',
    },
  },
  expert: {
    first: {
      title: '专家免疫荧光初购组合',
      summary: '适合低丰度靶点、多重染色、复杂组织或高分辨成像，强调信噪比、光谱分离和定量一致性。',
      required: ['高特异性 IF 一抗', '高亮荧光二抗', '交叉吸附二抗', '抗淬灭封片剂', '完整对照体系'],
      recommended: ['TSA 信号放大', '直接偶联抗体', '自发荧光淬灭剂', '共聚焦/超分辨适配封片剂'],
      upgrades: ['定制荧光偶联', '多重成像方案设计', '长期批次管理'],
      productLinks: [
        { label: '荧光标记试剂盒', href: '/products/catalog?sub=荧光偶联试剂盒' },
        { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      inquiryNote: '免疫荧光专家初购组合：高特异性 IF 一抗、高亮荧光二抗、TSA、自发荧光淬灭、抗淬灭封片和多重成像方案。',
    },
    repeat: {
      title: '专家免疫荧光复购补货',
      summary: '适合长期成像平台和大样本项目，关注稳定批次、通道一致、定量可比和批量供应。',
      required: ['稳定批次一抗/二抗', '批量抗淬灭封片剂', 'DAPI/成像染料', '质控样本'],
      recommended: ['长期批次管理', '项目备货', '多课题组共享清单'],
      upgrades: ['专属折扣模板', '授信额度', '长期供货协议'],
      productLinks: [
        { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
      ],
      inquiryNote: '免疫荧光专家复购补货：稳定批次抗体、高亮二抗、封片剂、质控样本、项目备货、授信账期和长期供货。',
    },
  },
};

const flowCytometryBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '新手流式初购组合',
      summary: '适合第一次做流式检测，重点是把表面标志物抗体、死活染、缓冲液、滤网和对照管补齐。',
      required: ['流式验证抗体', '死活染料', 'FACS Buffer', '细胞滤网', '流式管'],
      recommended: ['Fc Block', '单染补偿对照', '同型对照', '红细胞裂解液', '计数板或细胞计数试剂'],
      upgrades: ['预混 panel', '补偿微球', 'Fixable viability dye'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      ],
      inquiryNote: '流式新手初购组合：流式抗体、死活染、FACS Buffer、Fc Block、流式管、细胞滤网、补偿和同型对照。',
    },
    repeat: {
      title: '新手流式复购补货',
      summary: '适合已跑通过程后补充高频消耗品，优先保持抗体克隆号、荧光素和染色缓冲体系一致。',
      required: ['已验证流式抗体', '死活染料', 'FACS Buffer', '流式管'],
      recommended: ['细胞滤网', '红细胞裂解液', '补偿对照材料'],
      upgrades: ['同克隆不同荧光素替代', '大包装缓冲液', '批量项目备货'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '流式新手复购补货：已验证抗体、死活染、FACS Buffer、流式管、细胞滤网和补偿材料。',
    },
  },
  intermediate: {
    first: {
      title: '进阶流式初购组合',
      summary: '适合多色 panel、免疫分型或胞内染色项目，重点是 panel 设计、补偿控制和样本制备一致性。',
      required: ['多色流式抗体 panel', '死活染料', '补偿微球', 'FMO 对照', '固定/通透试剂'],
      recommended: ['Fc Block', '细胞刺激/阻断试剂', '红细胞裂解液', '低吸附耗材'],
      upgrades: ['预混 cocktail', '胞内因子染色套装', '分选级缓冲液'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '抗体组合套装', href: '/products/catalog?sub=抗体组合套装' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '流式进阶初购组合：多色 panel、补偿微球、FMO、死活染、固定通透、Fc Block 和样本制备试剂。',
    },
    repeat: {
      title: '进阶流式复购补货',
      summary: '适合稳定 panel 持续补货，重点保持克隆号、荧光素、补偿设置和仪器模板一致。',
      required: ['已验证 panel 抗体', '死活染', '补偿材料', 'FACS Buffer'],
      recommended: ['桥接样本', '同批次/近批次备注', '过滤和低吸附耗材'],
      upgrades: ['替代荧光素方案', '预混抗体 cocktail', '项目专属补货清单'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '流式进阶复购补货：已验证 panel、补偿材料、死活染、桥接样本、批次备注和仪器模板一致性。',
    },
  },
  expert: {
    first: {
      title: '专家流式初购组合',
      summary: '适合高参数 panel、稀有细胞群或分选项目，强调抗原密度、荧光亮度、补偿和分选缓冲体系。',
      required: ['高参数流式 panel', '高亮荧光抗体', '死活染', '补偿/FMO 对照', '分选级缓冲液'],
      recommended: ['细胞富集试剂', '胞内/核内染色套装', '低丰度 marker 高亮染料', '仪器质控微球'],
      upgrades: ['定制 panel 设计', '抗体滴定支持', '长期批次管理'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '直标抗体', href: '/products/catalog?sub=直标抗体&application=Flow%20Cytometry' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      ],
      inquiryNote: '流式专家初购组合：高参数 panel、高亮抗体、分选缓冲、补偿/FMO、细胞富集、胞内染色和仪器质控。',
    },
    repeat: {
      title: '专家流式复购补货',
      summary: '适合平台型实验室和长期队列项目，关注 panel 稳定、批次锁定、分选质量和项目备货。',
      required: ['稳定批次 panel 抗体', '死活染/补偿材料', '分选级缓冲液', '质控微球'],
      recommended: ['项目备货', '桥接质控样本', '多课题组共享清单'],
      upgrades: ['专属折扣模板', '授信额度', '长期供货协议'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '流式专家复购补货：稳定批次 panel、死活染、补偿材料、分选级缓冲、质控微球、项目备货和授信账期。',
    },
  },
};

const molecularBiologyBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '新手分子生物学初购组合',
      summary: '适合第一次搭建 PCR/qPCR 或基础核酸检测流程的实验室，重点是补齐提取、扩增、电泳和污染控制材料。',
      required: ['核酸提取试剂盒', 'PCR/qPCR Master Mix', '引物', 'Nuclease-free 水', '琼脂糖和 DNA Marker'],
      recommended: ['反转录试剂', 'PCR 管/板', '滤芯吸头', '凝胶染料', 'PCR 产物纯化试剂盒'],
      upgrades: ['热启动酶', '高保真酶', 'qPCR 专用耗材'],
      productLinks: [
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: '分子生物学新手初购组合：核酸提取、PCR/qPCR Master Mix、引物、无核酸酶水、PCR 管板、琼脂糖、Marker 和凝胶染料。',
    },
    repeat: {
      title: '新手分子生物学复购补货',
      summary: '适合已跑通基础扩增流程后补充高频消耗品，优先保持酶、Mix、引物和耗材规格一致。',
      required: ['PCR/qPCR Master Mix', '引物补货', 'PCR 管/板', '滤芯吸头'],
      recommended: ['核酸提取试剂盒', 'Nuclease-free 水', '琼脂糖和凝胶染料'],
      upgrades: ['大包装 Master Mix', '低吸附耗材', '同批次项目备货'],
      productLinks: [
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
      ],
      inquiryNote: '分子生物学新手复购补货：PCR/qPCR Mix、引物、管板、滤芯吸头、核酸提取和电泳耗材。',
    },
  },
  intermediate: {
    first: {
      title: '进阶分子生物学初购组合',
      summary: '适合多靶标 qPCR、克隆构建或表达验证项目，强调高保真扩增、纯化、连接/组装和对照体系。',
      required: ['高保真 DNA 聚合酶', 'qPCR Master Mix', '反转录试剂', 'PCR 产物/胶回收纯化', '感受态细胞'],
      recommended: ['限制性内切酶或组装试剂', '连接酶', '质粒小提试剂盒', '阳性/阴性对照模板'],
      upgrades: ['Gibson/Golden Gate 组装', '低内毒素质粒提取', '探针法 qPCR'],
      productLinks: [
        { label: '限制性内切酶', href: '/products/catalog?sub=限制性内切酶' },
        { label: '反转录试剂', href: '/products/catalog?sub=反转录试剂' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: '分子生物学进阶初购组合：高保真酶、qPCR/RT 试剂、纯化回收、限制性内切酶、连接/组装、感受态和质粒提取。',
    },
    repeat: {
      title: '进阶分子生物学复购补货',
      summary: '适合稳定项目持续补货，重点是保持酶体系、引物批次、qPCR 耗材和纯化体系一致。',
      required: ['已验证 Master Mix', '高保真酶', '核酸纯化试剂盒', 'qPCR 板膜'],
      recommended: ['引物/探针补货', '反转录试剂', '感受态细胞', '质粒提取试剂'],
      upgrades: ['项目专属备货', '替代品牌比价', '批量规格'],
      productLinks: [
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: 'qPCR 相关试剂', href: '/products/catalog?q=qPCR' },
      ],
      inquiryNote: '分子生物学进阶复购补货：已验证酶体系、引物/探针、纯化、qPCR 板膜、感受态和质粒小提。',
    },
  },
  expert: {
    first: {
      title: '专家分子生物学初购组合',
      summary: '适合复杂模板、低拷贝靶标、定点突变、载体构建或高质量表达验证项目。',
      required: ['高保真/长片段扩增酶', '探针法 qPCR 或高灵敏 Mix', '无 RNase/DNase 操作耗材', '克隆组装体系', '测序验证材料'],
      recommended: ['低内毒素质粒提取', '模板去除酶', '多片段组装试剂', '严格阴性对照体系'],
      upgrades: ['定制引物/探针', '克隆构建服务', '长期项目备货'],
      productLinks: [
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '限制性内切酶', href: '/products/catalog?sub=限制性内切酶' },
      ],
      inquiryNote: '分子生物学专家初购组合：高保真长片段扩增、探针 qPCR、低内毒素质粒、组装克隆、测序验证和污染控制。',
    },
    repeat: {
      title: '专家分子生物学复购补货',
      summary: '适合平台型实验室和长期项目，强调稳定批次、项目备货、污染控制和成本管理。',
      required: ['批量 Master Mix', '稳定批次酶和纯化试剂', 'qPCR 板膜耗材', '滤芯吸头'],
      recommended: ['项目引物/探针库', '低吸附管', '质控模板', '长期备货清单'],
      upgrades: ['专属折扣模板', '授信额度', '长期供货协议'],
      productLinks: [
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
      ],
      inquiryNote: '分子生物学专家复购补货：批量 Mix、稳定批次酶、qPCR 耗材、滤芯吸头、项目备货和授信账期。',
    },
  },
};

const singleCellOmicsBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '单细胞测序小试初购组合',
      summary: '适合首次跑通组织解离与活率质控的团队，先备齐酶解、过滤、死细胞去除和基础质控工具。',
      required: ['温和型组织解离酶（适配目标组织）', '细胞滤网（40 μm / 70 μm）', '台盼蓝或 AO/PI 活率染料', '低吸附离心管与滤芯吸头', '无钙镁 DPBS 与含 BSA 洗液'],
      recommended: ['红细胞裂解液（血液或富血组织）', '死细胞去除磁珠试剂盒', '血球计数板或一次性计数片', 'RNA 酶抑制与冰上保温盒'],
      upgrades: ['组织保存液（延长离体转运窗口）', '预备单核提取缓冲液（应对冻存组织）'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
      ],
      inquiryNote: '单细胞组学新手初购：组织解离酶、40/70 μm 细胞滤网、活率染料、红细胞裂解液、死细胞去除与低吸附离心管。',
    },
    repeat: {
      title: '单细胞悬液制备常规补货',
      summary: '适合已验证解离条件后补充单次高频消耗品，避免重复采购计数与温控工具。',
      required: ['已验证同批号组织解离酶', '40 μm / 70 μm 细胞滤网', '低吸附离心管与宽口吸头', 'DPBS 与无核酸酶 BSA 溶液'],
      recommended: ['红细胞裂解液补充', '活率染料原液', '冰上保存用样本管'],
      upgrades: ['解离酶大规格分装', '低吸附防粘附板'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '单细胞组学新手复购：已验证解离酶、细胞滤网、低吸附宽口吸头、DPBS/BSA 与活率染料。',
    },
  },
  intermediate: {
    first: {
      title: '多样本单细胞富集与分选配置',
      summary: '适合含免疫/肿瘤微环境富集、多样本并行及 FACS 精分选的项目，强调活率、Fc 封闭与对照完整。',
      required: ['组织解离酶与 DNase I 组合', '死细胞去除试剂盒（磁珠或柱式）', 'Fc Block 封闭试剂', '流式分选抗体与死活染（FVS/DAPI）', 'FACS Buffer 与低吸附收集管'],
      recommended: ['细胞碎片去除液（适配脑/纤维化组织）', 'FMO 与单染补偿微球对照', 'RNAlater 或低温组织保存液', '40 μm 滤帽流式管'],
      upgrades: ['样本多重标记抗体（HTO / CMO）', '低丰度群体磁珠预富集方案'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      ],
      inquiryNote: '单细胞组学进阶初购：解离酶+DNase I、死细胞/碎片去除、Fc Block、分选流式抗体、死活染与低吸附收集管。',
    },
    repeat: {
      title: '稳定队列单细胞样本批次补货',
      summary: '适合多批次队列持续推进，重点锁定解离酶活性批次、抗体克隆号与低吸附耗材规格。',
      required: ['同批号组织解离酶与 DNase I', '死细胞去除耗材补充', '已验证克隆号流式分选抗体', 'FACS Buffer 与低吸附流式管'],
      recommended: ['组织保存液批量补充', '活率染料与死活染补充', '40 μm/70 μm 细胞滤网盒装'],
      upgrades: ['批号锁定与备货预留', '大包装无核酸酶缓冲液'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '单细胞组学进阶复购：锁定批号解离酶、死细胞去除试剂、已验证分选抗体及大批次滤网/低吸附管。',
    },
  },
  expert: {
    first: {
      title: '单细胞多组学平台建设方案',
      summary: '面向 CITE-seq、snRNA-seq、Perturb-seq 等复杂高通量项目，同步规划核抽提、抗体标签与游离 RNA 质控。',
      required: ['多组织适配解离酶矩阵 / 单核提取试剂', 'CITE-seq / HTO 寡核苷酸偶联抗体', 'RNase 抑制剂（高单位重组型）', '高回收率死细胞与碎片双去除体系', '低吸附 96 孔板与防气溶胶滤芯吸头'],
      recommended: ['单细胞核染色质保护缓冲液（ATAC 联用）', '桥接质控细胞株或标准品', '抗体滴定用微球与 FACS 精分选缓冲液', '核酸完整性（RIN）质检配套耗材'],
      upgrades: ['高通量自动化移液适配吸头', 'CRISPR 引导捕获探针验证 PCR 体系'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      ],
      inquiryNote: '单细胞组学专家初购：多组学核抽提、CITE-seq/HTO 标签抗体、重组 RNase 抑制剂、高回收纯化与桥接质控材料。',
    },
    repeat: {
      title: '高通量单细胞平台长周期补货',
      summary: '适合核心平台或临床队列长期运行，保障高频酶、RNase 抑制剂、标签试剂与无酶耗材不断档。',
      required: ['批量重组 RNase 抑制剂', '多批次统一规格单核/单细胞解离酶', '死细胞去除与碎片清理试剂箱', '低吸附深孔板、离心管与自动化吸头'],
      recommended: ['HTO / CMO 标签抗体常规补货', '高质量无核酸酶 BSA 与缓冲液', '常规质控活率与 RNA 质检耗材'],
      upgrades: ['年度分批交付锁价', '专属批号质检单留档', '月结授信支持'],
      productLinks: [
        { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
        { label: '移液与液体处理', href: '/products/catalog?sub=移液与液体处理' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      ],
      inquiryNote: '单细胞组学专家复购：大批量 RNase 抑制剂、锁批号解离/核抽提试剂、HTO 标签及自动化低吸附耗材。',
    },
  },
};

const spatialBiologyBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '组织多重荧光与空间前处理入门配置',
      summary: '适合首次开展 FFPE 或冰冻切片免疫成像及空间预染摸底的团队，补齐防脱玻片、修复与封片基础件。',
      required: ['防脱载玻片（正电荷）与盖玻片', '抗原修复液（柠檬酸/EDTA）', '通用封闭液与通透剂', 'IHC/IF 验证一抗与荧光二抗', '含 DAPI 抗淬灭封片剂'],
      recommended: ['组化笔（疏水圈笔）与染色湿盒', '4% PFA 固定液与 OCT 包埋剂', 'RNase-free 擦拭清洁液（空间兼容）', '切片染色架与修复盒'],
      upgrades: ['组织自发荧光淬灭剂', '阳性对照组织切片（用于预染质控）'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '显微镜与成像耗材', href: '/products/catalog?sub=显微镜与成像耗材' },
      ],
      inquiryNote: '空间生物学新手初购：防脱载玻片、抗原修复液、IF 验证抗体、荧光二抗、组化湿盒、抗淬灭封片剂。',
    },
    repeat: {
      title: '切片染色与成像高频耗材补货',
      summary: '适合已有湿盒与染色架后补充单次消耗材料，保持修复液与封片剂品牌一致。',
      required: ['正电荷防脱载玻片与超薄盖玻片', '抗原修复液浓缩液', '含 DAPI 抗淬灭封片剂', '荧光偶联二抗与常用内参抗体'],
      recommended: ['OCT 包埋剂与一次性切片刀片', 'PBST 洗液与封闭血清', '组化笔替换装'],
      upgrades: ['批量载玻片整箱备货', '无自发荧光低背景封片剂'],
      productLinks: [
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '荧光偶联二抗', href: '/products/catalog?sub=荧光偶联二抗' },
      ],
      inquiryNote: '空间生物学新手复购：载玻片/盖玻片、切片刀片、抗原修复液、荧光二抗与抗淬灭封片剂。',
    },
  },
  intermediate: {
    first: {
      title: 'TSA 多重免疫荧光（mIF）方案配置',
      summary: '适合 4–7 色同宿主抗体轮染与组织微环境空间互作分析，重点配置 TSA 染料、抗体剥离液与光谱对照。',
      required: ['TSA 多色荧光放大检测试剂盒', 'HRP 偶联聚合物二抗', '温和型抗体洗脱/剥离液', '多靶点 IHC/IF 验证一抗组合', '光谱库建立用单染对照玻片'],
      recommended: ['组织自发荧光淬灭试剂', 'RNase-free 切片采集盒与防 RNase 喷雾', '高纯度二甲苯替代透明剂与乙醇梯度', '全片扫描兼容超薄盖玻片（#1.5）'],
      upgrades: ['空间转录组兼容 RNA 完整性（DV200）提取质控盒', 'H&E 并行复染对照套装'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: '空间生物学进阶初购：TSA 多色试剂盒、HRP 聚合物二抗、抗体剥离液、自发荧光淬灭剂与 #1.5 盖玻片。',
    },
    repeat: {
      title: '多重成像轮染批次复购清单',
      summary: '适合已完成 panel 优化后的大样本量扫描，保障 TSA 染料灵敏度与抗体批号稳定。',
      required: ['TSA 荧光染料工作液补充', '同批号验证一抗与 HRP 聚合物二抗', '抗体洗脱液与抗原修复液', '#1.5 盖玻片与抗淬灭封片剂'],
      recommended: ['组织自发荧光淬灭剂', 'RNase-free 切片刀片', '单染质控参考试剂'],
      upgrades: ['同批次抗体锁定备货', '大包装染色封闭缓冲液'],
      productLinks: [
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
      ],
      inquiryNote: '空间生物学进阶复购：TSA 染料、HRP 二抗、洗脱液、锁定批号一抗及全片扫描耗材。',
    },
  },
  expert: {
    first: {
      title: '空间多组学与大组织透明化平台方案',
      summary: '面向 FFPE/新鲜冰冻空间转录组、原位测序与三维全器官透明化成像，兼顾 RNA 保护、无载体抗体与成像配准。',
      required: ['无载体（Carrier-free）高纯度定制抗体群', '抗体偶联试剂盒（荧光/Biotin/寡核苷酸适配）', '严格 RNase-free 组织固定、脱水与切片耗材', '三维组织透明化试剂套装（CUBIC/iDISCO 类）', '高折射率匹配成像封片介质'],
      recommended: ['DV200/RIN 预评估用微量 RNA 提取盒', '多色标准荧光微球（用于通道配准校准）', '成像专用腔室玻片与玻璃底培养皿', '高温烘片与梯度复水全套精密器具'],
      upgrades: ['定制化原位验证探针组', '自动化染色平台适配耗材与反应槽'],
      productLinks: [
        { label: '无载体抗体', href: '/products/catalog?sub=无载体抗体' },
        { label: '抗体偶联试剂盒', href: '/products/catalog?cat=抗体偶联试剂盒' },
        { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
      ],
      inquiryNote: '空间生物学专家初购：无载体抗体、抗体偶联试剂盒、RNase-free 空间切片耗材、组织透明化与折射率匹配介质。',
    },
    repeat: {
      title: '空间组学核心平台连续补货模板',
      summary: '适合大规模临床组织队列或连续三维成像平台，确保光学介质、RNase-free 消耗品与抗体批号无缝衔接。',
      required: ['批量 RNase-free 玻片与收集管', '高折射率透明化/封片介质', 'TSA/偶联荧光检测试剂补充', '高频验证靶标抗体与内参对照'],
      recommended: ['FFPE RNA 质检试剂补充', '通道校准用荧光参考材料', '高纯度固定液与脱水乙醇梯度'],
      upgrades: ['平台级分批锁货', '批号质控报告归档', '项目专享折扣与账期'],
      productLinks: [
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '显微镜与成像耗材', href: '/products/catalog?sub=显微镜与成像耗材' },
      ],
      inquiryNote: '空间生物学专家复购：大批量 RNase-free 切片耗材、透明化介质、荧光偶联检测品及批次质控品。',
    },
  },
};

const organoid3dCultureBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '3D 肿瘤球与类器官建系启动组合',
      summary: '适合首次由 2D 过渡到 3D 球体或基础类器官培养的实验室，补齐基质胶、低吸附板与活死鉴定试剂。',
      required: ['低内毒素基质胶（ECM/Matrigel 类）', '超低吸附（ULA）96 孔/24 孔培养板', '基础无血清培养基与 B27/N2 添加剂', '预冷移液吸头与冰盒（防基质胶凝固）', 'Calcein-AM / PI 活死染色试剂盒'],
      recommended: ['温和型类器官消化液（TrypLE/Dispase 类）', 'Y-27632 ROCK 抑制剂（提升复苏存活）', 'CellTiter-Glo 3D 类细胞活力检测试剂', '专用类器官无血清冻存液'],
      upgrades: ['基础型重组生长因子（EGF/Noggin/R-spondin）', '3D 培养用细胞刮与专用分装管'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
      ],
      inquiryNote: '类器官与 3D 培养新手初购：ECM 基质胶、超低吸附板、无血清添加剂、Y-27632、活死染色与预冷冰盒。',
    },
    repeat: {
      title: '常规 3D 维持与传代消耗补货',
      summary: '适合已建立稳定株系后的日常维持传代，仅补充基质胶、培养板与消化液等高频耗材。',
      required: ['同批号低内毒素基质胶', '超低吸附 24 孔/96 孔培养板', '基础培养基与 B27/N2 添加剂', '类器官消化液与 PBS 洗液'],
      recommended: ['Y-27632 工作液分装', '3D 活力检测试剂补充', '无菌滤芯吸头与离心管'],
      upgrades: ['基质胶批次预留锁货', '大包装基础培养基'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
      ],
      inquiryNote: '类器官与 3D 培养新手复购：锁批号基质胶、超低吸附板、培养基添加剂与类器官消化液。',
    },
  },
  intermediate: {
    first: {
      title: '患者来源类器官（PDO）共培养与表征方案',
      summary: '适合器官特异分化、免疫/成纤维细胞共培养及药敏 IC50 评估，补充高纯度生长因子与全组织染色试剂。',
      required: ['低生长因子型（GFR）基质胶', '器官特异重组蛋白因子（Wnt3a/R-spondin/Noggin/FGF/EGF 等）', '小分子通路调控剂（SB202190/A83-01/CHIR99021）', '3D 化学发光活力检测试剂盒（穿透型）', '谱系鉴定一抗与全组织透明化染色试剂'],
      recommended: ['组织解离酶与红细胞裂解液（原代取材）', '支原体快速检测试剂盒', '黑壁透明底 96 孔板（药筛成像兼容）', '类器官温和回收液（非酶解提取蛋白/RNA）'],
      upgrades: ['无动物源合成水凝胶对照体系', '免疫共培养用激活型细胞因子'],
      productLinks: [
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
      ],
      inquiryNote: '类器官进阶初购：GFR 基质胶、Wnt/R-spondin/Noggin 因子、通路小分子、3D 化学发光药敏与全组织 IF 抗体。',
    },
    repeat: {
      title: 'PDO 传代扩增与药敏批次补货',
      summary: '适合多例病人样本持续扩增与药筛验证，强调重组因子活性一致与药敏板批次可控。',
      required: ['同批号 GFR 基质胶', '核心重组生长因子（EGF/Noggin/R-spondin/FGF）', '3D 穿透型活力检测试剂', '黑壁透明底药筛板与低吸附板'],
      recommended: ['小分子通路补充剂', '温和回收液与消化液', '支原体定期检测耗材'],
      upgrades: ['因子定制大包装分装', '药敏对照化疗药/抑制剂补货'],
      productLinks: [
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
      inquiryNote: '类器官进阶复购：锁批号 GFR 基质胶、高频生长因子、3D 活力检测试剂与药筛微孔板。',
    },
  },
  expert: {
    first: {
      title: '高内涵 3D 药筛与生物样本库平台配置',
      summary: '面向百例级类器官库、高内涵共聚焦 384 孔药筛及多组学联用，强调无批量波动水凝胶、自动化板与标准化质控。',
      required: ['批次一致低蛋白浓度 ECM 或合成水凝胶', '高内涵成像专用 384 孔玻璃底/环烯烃板', '全套高纯度低内毒素生长因子矩阵', '自动化移液用低吸附导流槽与冷板配件', '多重活死/代谢/凋亡荧光探针组合'],
      recommended: ['单细胞与类器官全基因组/转录组提取配套试剂', 'STR 鉴权与支原体双质控耗材', '冻存复苏批间基准参考细胞株', '三维透明化与共聚焦封片介质'],
      upgrades: ['微流控器官芯片接口耗材', '免疫浸润杀伤实时追踪荧光染料'],
      productLinks: [
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
        { label: '细胞因子', href: '/products/catalog?sub=细胞因子' },
      ],
      inquiryNote: '类器官专家初购：384 孔高内涵成像板、合成/低波动基质胶、全套生长因子矩阵、STR/支原体质控与低吸附自动化耗材。',
    },
    repeat: {
      title: '类器官库与高通量药筛连续补货',
      summary: '适合平台化样本库维护及大规模药物筛选批次，保障核心因子与成像孔板不断供、批差可追溯。',
      required: ['批量锁批号基质胶/合成水凝胶', '高通量 384 孔低吸附/成像微孔板', '大规格重组因子组合补充', '穿透型 3D ATP 活力检测试剂大包装'],
      recommended: ['冻存液与 2D 二维码冻存管', '自动化移液滤芯吸头整箱', '定期支原体快检与无菌过滤耗材'],
      upgrades: ['长期供货与冷链分批交付', '批间活性 QC 报告留档'],
      productLinks: [
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
      inquiryNote: '类器官专家复购：大批量锁批号基质胶、384 孔高内涵板、核心因子大包装与 3D 检测试剂。',
    },
  },
};

const magneticCellSeparationBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '免疫磁珠分选入门启动包',
      summary: '适合首次分离常见免疫亚群（如人 CD3/CD4/CD8 或鼠脾脏 T/B 细胞），含磁力架启动件、缓冲液与纯度质控抗体。',
      required: ['目标亚群分选磁珠试剂盒（正选或基础负选）', '适配管径的手持式/台式磁力架', '无钙镁 PBS + BSA + EDTA 分选缓冲液', '30–70 μm 细胞滤网与低吸附管', '流式纯度验证双色抗体与活率染'],
      recommended: ['红细胞裂解液（全血/脾脏样本）', 'Fc Block 封闭试剂（降低非特异吸附）', '淋巴细胞分离液（PBMC 制备）', '血球计数板或台盼蓝染液'],
      upgrades: ['一次性分离柱备件（若走柱式磁珠路线）', '低吸附无菌转移巴氏吸管'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '架子、盒子与固定工具', href: '/products/catalog?sub=架子、盒子与固定工具' },
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
      ],
      inquiryNote: '免疫磁珠分选新手初购：目标亚群磁珠、磁力架、Fc Block、分选缓冲液、细胞滤网与纯度验证流式抗体。',
    },
    repeat: {
      title: '常规亚群磁珠分选耗材补货',
      summary: '适合已有磁力架后仅补充高频磁珠试剂、滤网与缓冲液，避免重复采购磁架硬件。',
      required: ['常用目标细胞分选磁珠补充', '无菌分选缓冲液（含 BSA/EDTA）', '30–70 μm 细胞滤网', '低吸附 15 mL / 50 mL 离心管'],
      recommended: ['红细胞裂解液与 PBMC 分离液', 'Fc Block 补充装', '纯度质控流式抗体与流式管'],
      upgrades: ['大规格磁珠试剂盒降低单次成本', '预配无菌分选缓冲液'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '免疫磁珠分选新手复购：磁珠耗材、分选缓冲液、细胞滤网、淋巴细胞分离液与低吸附离心管。',
    },
  },
  intermediate: {
    first: {
      title: '无触碰负选与功能保留分选方案',
      summary: '适合下游需做原代培养、ELISpot 或激活扩增的 untouched 分选项目，强调减少表位封闭与死细胞干扰。',
      required: ['Untouched 负选试剂盒（如 Pan T/NK/B/单核）', '死细胞去除磁珠试剂盒', 'DNase I 抗成团酶（复杂组织必需）', 'Fc Block 与无血清低蛋白背景缓冲液', '分选前后对比流式多色抗体组合'],
      recommended: ['淋巴细胞分离管（快速密度梯度离心）', '死活染料（FVS/7-AAD）与计数微球', '低吸附圆底分选管与过滤盖', '原代激活扩增用磁珠或因子（衔接下游）'],
      upgrades: ['生物素化定制抗体 + 链霉亲和素磁珠自搭方案', '双步串联去除+富集试剂盒'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
      ],
      inquiryNote: '免疫磁珠分选进阶初购：Untouched 负选试剂盒、死细胞去除、DNase I、淋巴细胞分离管与分选前后流式质控抗体。',
    },
    repeat: {
      title: '多样本免疫细胞分离稳定补货',
      summary: '适合免疫功能队列连续分选，保障负选纯度稳定、回收率一致与无成团操作。',
      required: ['同型号 untouched 负选试剂盒', '死细胞去除磁珠与分选柱（按路线）', 'DNase I 与无菌分选缓冲液', '淋巴细胞分离管与滤网'],
      recommended: ['死活染试剂补充', '已验证纯度质控流式抗体', 'Fc Block 与低吸附离心管'],
      upgrades: ['批号锁定供货', '批量离心管与无菌吸管整箱'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      ],
      inquiryNote: '免疫磁珠分选进阶复购：负选磁珠、死细胞去除、DNase I、淋巴细胞分离管与批次稳定滤网耗材。',
    },
  },
  expert: {
    first: {
      title: '罕见细胞预富集与多组学联动方案',
      summary: '针对肿瘤浸润淋巴细胞（TIL）、循环罕见群或单细胞前去杂（CD45 富集/去除），打通磁珠预富集接 FACS 或单细胞建库。',
      required: ['可释放/无痕磁珠体系（兼容下游单细胞/激活）', 'CD45+ 免疫细胞富集或红系/成纤维去除组合', '髓鞘/组织碎片与死细胞联合去除方案', '无载体高纯度生物素化定制抗体', '高纯度 RNase-free 分选缓冲液与低吸附收集管'],
      recommended: ['温和型多组织解离酶套件', '多色流式精分选抗体与补偿微球', '冻存复苏抗应激缓冲液', '回收率定量绝对计数微球'],
      upgrades: ['多通道高通量磁力架/自动化分选耗材', 'TCR/BCR 扩增前单细胞保护试剂'],
      productLinks: [
        { label: '无载体抗体', href: '/products/catalog?sub=无载体抗体' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
      ],
      inquiryNote: '免疫磁珠分选专家初购：可释放磁珠、CD45/罕见细胞预富集、碎片死细胞联合去除、无载体生物素抗体与绝对计数微球。',
    },
    repeat: {
      title: '核心免疫分选平台连续耗材备货',
      summary: '适合临床转化或核心平台高频分选作业，维持无酶缓冲液、磁珠及分离耗材的长期批次连续性。',
      required: ['高频目标 CD45/Pan T/NK 磁珠批量装', '死细胞与碎片去除耗材', '大规格无菌 RNase-free 分选缓冲液', '30/40/70 μm 细胞滤网与低吸附分选管'],
      recommended: ['多批次 Fc Block 与 DNase I', '绝对计数微球与活率染补充', '质控验证流式抗体定期补货'],
      upgrades: ['季度备货协议', '长期供货锁价与授信账期'],
      productLinks: [
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '免疫磁珠分选专家复购：大批量 CD45/Pan 亚群磁珠、死细胞去除耗材、RNase-free 分选缓冲液与滤网。',
    },
  },
};

const elispotBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '单指标 ELISpot 入门验证套装',
      summary: '适合首次建立 IFN-γ 或 IL-2 斑点检测的实验室，优先选择预包被板减少包被误差，并配齐阳阴性对照。',
      required: ['预包被 PVDF ELISpot 试剂盒（如 IFN-γ）', '无血清或低背景细胞培养基', '阳性对照刺激物（如 PHA/PMA+Ionomycin）', '链霉亲和素-ALP/HRP 与显色底物', '无菌 70% 乙醇活化液（若含干膜板）与洗液'],
      recommended: ['PBMC 分离液与无菌低吸附离心管', '台盼蓝/AO-PI 活率染液', '加样槽与多通道移液器滤芯吸头', '铝箔遮光纸与底膜晾干架'],
      upgrades: ['抗原特异性对照肽库', '无菌 PBS 整瓶备用'],
      productLinks: [
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '移液与液体处理', href: '/products/catalog?sub=移液与液体处理' },
      ],
      inquiryNote: 'ELISpot 新手初购：预包被 IFN-γ/IL-2 ELISpot 试剂盒、低背景培养基、PHA/PMA 阳性对照、显色底物与多道移液吸头。',
    },
    repeat: {
      title: '常规 ELISpot 补板与耗材补货',
      summary: '适合已经确认孔位与铺板密度后的重复检测，仅补预包被板、显色底物、刺激物和无菌加样耗材。',
      required: ['同品牌预包被 ELISpot 板套装', 'BCIP/NBT 或 TMB 专用显色底物', '无血清/低背景培养基补充', '无菌滤芯吸头与加样槽'],
      recommended: ['阳性对照刺激物补充', '洗液浓缩液（PBST）', 'PBMC 分离管补充'],
      upgrades: ['整板多盒组合采购', '批次锁定保证背景一致'],
      productLinks: [
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
      inquiryNote: 'ELISpot 新手复购：预包被板、显色底物、无血清培养基、刺激物与加样槽。',
    },
  },
  intermediate: {
    first: {
      title: '自包被抗体对与抗原肽库筛选配置',
      summary: '适合多样本疫苗/免疫治疗项目，使用捕获/检测抗体对降低单板成本，并引入共刺激与复孔质控。',
      required: ['ELISpot 专用捕获与检测抗体对', '高质量 PVDF 膜 96 孔 ELISpot 板（可拆卸）', '高纯度膜活化用乙醇与无菌封闭液', '抗原肽库及抗 CD28/CD49d 共刺激抗体', '阴性 DMSO 对照与阳性 CEF/PHA 肽池'],
      recommended: ['链霉亲和素-酶偶联物与沉淀型底物', '无血清 PBMC 冻存复苏液与 Benzonase 核酸酶', '细胞计数微球与活率染色', '孔位记录模板与标准 QC 样'],
      upgrades: ['双色酶联 ELISpot（IFN-γ/IL-4 或 IL-10）', '平行上清细胞因子 ELISA 验证'],
      productLinks: [
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
      inquiryNote: 'ELISpot 进阶初购：捕获/检测抗体对、PVDF ELISpot 板、共刺激抗体、CEF 肽池、Benzonase 与沉淀型底物。',
    },
    repeat: {
      title: '疫苗/免疫应答队列连续补货',
      summary: '适合多时间点免疫原性队列检测，重点保持抗体对、肽池批号与无血清培养基高度一致。',
      required: ['锁定批号 ELISpot 抗体对与 PVDF 板', '沉淀型显色底物与链霉亲和素偶联物', '抗原肽库与 CEF 阳性对照补充', '无血清培养基与 Benzonase'],
      recommended: ['低吸附冻存管与复苏液', 'PBST 洗液与封闭液大包装', '无菌加样槽与多通道吸头'],
      upgrades: ['多板批号留样与备货', '同批次蛋白标准品校准'],
      productLinks: [
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
      ],
      inquiryNote: 'ELISpot 进阶复购：锁定批号抗体对、PVDF 膜板、显色底物、CEF 对照与复苏用 Benzonase。',
    },
  },
  expert: {
    first: {
      title: 'FluoroSpot 多色多功能免疫平台配置',
      summary: '面向同时定量 2–4 种细胞因子/颗粒酶分泌（如 IFN-γ/IL-2/TNF-α/Granzyme B）与低频抗原特异 T/B 细胞检测。',
      required: ['低荧光背景白色/透明底 PVDF FluoroSpot 板', '多指标荧光标记检测抗体对组合', '低交叉荧光增强剂与避光孵育盒', '无载体共刺激抗体与抗原多肽库矩阵', 'B 细胞 ELISpot 多克隆刺激剂（R848+IL-2，可选）'],
      recommended: ['免疫磁珠预富集试剂（如 CD8/记忆 B 细胞）', '标准化 PBMC 参考质控冻存管', '单色与无色荧光补偿对照孔耗材', '高精度多通道移液耗材'],
      upgrades: ['多色通道自动读板与参数一致性校核', '同板联测流式细胞内因子染色（ICS）'],
      productLinks: [
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        { label: '无载体抗体', href: '/products/catalog?sub=无载体抗体' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      ],
      inquiryNote: 'FluoroSpot 专家初购：低背景荧光板、多色检测抗体对、荧光增强剂、无载体共刺激抗体与参考质控 PBMC。',
    },
    repeat: {
      title: 'FluoroSpot 多中心高通量平台补货',
      summary: '适合临床试验/多中心免疫监测长期运行，确保多色抗体批差受控、低荧光板与刺激物稳定供应。',
      required: ['批次锁定 FluoroSpot 板与荧光抗体对', '荧光增强液与无背景洗涤缓冲液', '大包装无血清复苏与培养介质', 'Benzonase 与抗原肽池常规补充'],
      recommended: ['标准化阳性/阴性对照刺激物', 'B 细胞预激活组合（R848/IL-2）', '低吸附移液耗材整箱'],
      upgrades: ['分批冷链交付协议', '批间 QC 证书归档', '专属账期与价格模板'],
      productLinks: [
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
      inquiryNote: 'FluoroSpot 专家复购：大批量荧光板与多色抗体对、无背景洗液、Benzonase 与标准对照。',
    },
  },
};

const crisprGeneEditingBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '细胞系质粒敲除入门套装',
      summary: '适合在易转染细胞（如 HEK293T/HeLa）中首次构建单基因 KO 株，补齐克隆、转染、抗筛与 PCR 验证全链条。',
      required: ['Cas9-sgRNA 一体化表达载体骨架', '限制性内切酶/连接酶或无缝克隆套装', '阳离子脂质体转染试剂与无血清减量培养基', '筛选用抗生素（Puromycin/Blasticidin）', '基因组 DNA 快速提取与高保真验证 PCR 试剂'],
      recommended: ['感受态细胞与质粒中/小提试剂盒', 'DNA Marker 与琼脂糖凝胶电泳试剂', '阴性非靶向 sgRNA 对照载体', 'T7E1/Surveyor 错配酶切初步评估酶'],
      upgrades: ['有限稀释单克隆铺板用 96 孔板与条件培养基', '蛋白水平确认用目标靶点 WB 抗体'],
      productLinks: [
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: '限制性内切酶', href: '/products/catalog?sub=限制性内切酶' },
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
      ],
      inquiryNote: 'CRISPR 新手初购：Cas9-sgRNA 骨架、内切酶与连接/组装试剂、转染试剂、Puromycin、gDNA 提取与验证 PCR 酶。',
    },
    repeat: {
      title: '常规质粒编辑与基因型鉴定补货',
      summary: '适合已完成载体体系搭建后的日常新靶点敲除，仅补充克隆酶、转染试剂、抗生素与鉴权 PCR 耗材。',
      required: ['常用克隆组装酶与高保真 PCR Mix', '脂质体转染试剂与无血清转染培养基', 'Puromycin / 筛选抗生素补充', 'gDNA 快提液与胶回收纯化柱'],
      recommended: ['PCR 八排管与无菌滤芯吸头', '96 孔细胞培养板（单克隆铺板）', '琼脂糖与安全核酸染料'],
      upgrades: ['批量感受态细胞整盒', '大包装 PCR Mix 降低单克隆鉴定成本'],
      productLinks: [
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: 'CRISPR 新手复购：高保真 PCR Mix、克隆组装酶、转染试剂、Puromycin 与 gDNA 提取耗材。',
    },
  },
  intermediate: {
    first: {
      title: '高效率 RNP 电转与 HDR 敲入配置',
      summary: '适合难转染细胞、原代细胞或精准点突变/标签敲入（KI），采用纯化 Cas9 蛋白 + 化学修饰 sgRNA 降低脱靶。',
      required: ['高纯度 NLS-SpCas9 核酸酶蛋白', '化学修饰合成 sgRNA 与阴性对照', 'HDR 单链供体模板（ssODN）与修复增强抑制剂', '低内毒素无核酸酶缓冲液与电转耗材', '高灵敏度测序验证引物与高保真扩增酶'],
      recommended: ['单克隆增殖用 Y-27632 或专用增强培养基', 'WB 抗体与内参抗体（蛋白敲除金标准验证）', 'qPCR 试剂（mRNA 降解水平核验）', '细胞活率检测与无菌过滤耗材'],
      upgrades: ['慢病毒 Cas9 稳转工具包（备用难电转株）', 'GFP 阳性报告对照 sgRNA（快速摸电转参数）'],
      productLinks: [
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
      ],
      inquiryNote: 'CRISPR 进阶初购：NLS-SpCas9 蛋白、化学修饰 sgRNA、HDR 增强剂、电转耗材与高保真扩增/WB 验证试剂。',
    },
    repeat: {
      title: '多基因 RNP/KI 课题组持续补货',
      summary: '适合持续构建稳转 KO/KI 细胞株的课题组，锁定 Cas9 蛋白批次并稳定补给电转、鉴定与 WB 验证耗材。',
      required: ['同品牌 NLS-SpCas9 蛋白补充', '电转专用缓冲液与无菌低吸附管', '高保真 PCR 酶与 PCR 产物纯化柱', '单克隆扩增 96/24 孔培养板'],
      recommended: ['HDR 辅助小分子补充', '细胞培养基础培养基与抗生素', 'WB 验证 ECL 发光液与二抗'],
      upgrades: ['Cas9 蛋白大规格分装降低单次成本', '批量测序级纯化耗材'],
      productLinks: [
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: 'CRISPR 进阶复购：Cas9 蛋白、电转缓冲液、高保真 PCR 酶、纯化柱与单克隆孔板。',
    },
  },
  expert: {
    first: {
      title: 'CRISPR 混合文库筛选与单细胞扰动平台',
      summary: '面向全基因组 KO/CRISPRi/CRISPRa 文库筛选及 Perturb-seq，强调低偏倚扩增、去内毒素纯化与脱靶验证体系。',
      required: ['高覆盖度无内毒素去质粒（Endo-free）抽提大提试剂盒', '大容量高效电感受态细胞（文库构建扩增用）', '高 MOI/低 MOI 慢病毒浓缩与滴度质控试剂', '低偏倚高保真 NGS 扩增聚合酶', 'dCas9-KRAB/VP64 或碱基/先导编辑（BE/PE）组件'],
      recommended: ['超大容量细胞工厂/多层培养瓶（高覆盖度传代）', '单细胞 RNase 保护与捕获验证耗材', '多抗药性筛选矩阵与活率监测仪耗材', '深度基因组提取试剂盒（千万级细胞）'],
      upgrades: ['正交脱靶评估扩增引物与 ddPCR 试剂', '自动化高通量基因组提取耗材'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
      ],
      inquiryNote: 'CRISPR 专家初购：无内毒素大提、高效率文库感受态、千万级 gDNA 提取、低偏倚 NGS 酶与多层培养耗材。',
    },
    repeat: {
      title: '高通量基因编辑筛选平台批量补货',
      summary: '适合文库扩增、长期筛选队列或 Perturb-seq 重复轮次，确保无内毒素纯化、大体积培养与低偏倚酶供应稳定。',
      required: ['无内毒素大提试剂盒整套补充', '千万细胞级 gDNA 提取耗材', '低偏倚高保真 PCR 酶大包装', '多层培养瓶/细胞工厂与无菌真空滤器'],
      recommended: ['Puromycin/Blasticidin/Hygromycin 大规格', '文库 NGS 质控用 DNA 磁珠纯化耗材', '慢病毒浓缩 PEG8000 或超滤管'],
      upgrades: ['年度分批备货与批次锁定', '专属项目账期支持'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: 'CRISPR 专家复购：大批量无内毒素大提、千万级 gDNA 提取、NGS 酶、细胞工厂与慢病毒超滤耗材。',
    },
  },
};

const extracellularVesiclesBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '细胞上清外泌体分离与鉴定入门套组',
      summary: '适合首次收集细胞培养上清 EV 并做 MISEV 基础表征，重点补齐无外泌体血清、过滤与经典 marker 抗体。',
      required: ['无外泌体胎牛血清（Exosome-depleted FBS）', '0.22 μm 低蛋白吸附注射器滤器/瓶顶滤器', 'EV 富集试剂盒（沉淀法或超滤浓缩管）', '阳性/阴性 EV marker 抗体套装（CD9/CD63/CD81/TSG101/Calnexin）', 'BCA 微量蛋白定量试剂盒'],
      recommended: ['低吸附微量离心管（1.5 mL / 2 mL）', '无菌 0.22 μm 预过滤 PBS 洗液', 'RIPA 裂解液与蛋白酶抑制剂', '超灵敏 ECL 显影液（应对低蛋白量）'],
      upgrades: ['PKH26 / DiR 囊泡荧光示踪染料', '尺寸排阻色谱（SEC）柱备选'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
      ],
      inquiryNote: '外泌体新手初购：无外泌体血清、0.22 μm 低吸附滤器、超滤/沉淀富集、CD9/CD63/CD81/Calnexin 抗体与 BCA 定量。',
    },
    repeat: {
      title: '细胞培养 EV 收集与 WB 验证补货',
      summary: '适合已跑通上清富集与蛋白验证流程后补充消耗品，保持血清批号与超滤截留分子量一致。',
      required: ['同批号无外泌体血清', '0.22 μm 瓶顶过滤器与 100 kDa 超滤管', '低吸附离心管与微量移液吸头', 'BCA 定量与高灵敏 ECL 底物'],
      recommended: ['无菌过滤 PBS 与培养液', 'EV marker 一抗补充装', 'PVDF 转印膜与封闭液'],
      upgrades: ['大包装无外泌体血清锁批', '一次性 SEC 柱多支备货'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
      inquiryNote: '外泌体新手复购：无外泌体血清、瓶顶滤器、超滤管、低吸附管、BCA 与 ECL 发光液。',
    },
  },
  intermediate: {
    first: {
      title: '高纯度 SEC 分离与 EV 核酸/蛋白表征方案',
      summary: '适合血浆、血清、尿液或需严格去除杂蛋白的功能研究，引入尺寸排阻层析（SEC）与多维 MISEV 正交验证。',
      required: ['尺寸排阻色谱柱（SEC，35 nm / 70 nm 适配）', '100 kDa / 50 kDa 离心超滤浓缩管', '蛋白酶与 RNase 双效抑制体系', '低吸附 RNase-free 外泌体 RNA 提取试剂盒', '外泌体多指标 ELISA 或 CD63/CD9/CD81 验证抗体'],
      recommended: ['高纯度 0.22 μm / 0.45 μm 过滤耗材', '无蛋白污染白蛋白/脂蛋白阴性对照抗体（ApoA1/Albumin）', 'NTA 稀释用无颗粒超纯 PBS', '细胞摄取荧光示踪与去游离染料洗涤柱'],
      upgrades: ['生物素化 CD9/CD63/CD81 免疫捕获磁珠', '超速离心耐高压聚碳酸酯管/密封管'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
      ],
      inquiryNote: '外泌体进阶初购：SEC 柱、100 kDa 超滤管、ApoA1/Albumin 阴性对照、EV RNA 提取盒、无颗粒 PBS 与示踪去游离染料柱。',
    },
    repeat: {
      title: '临床体液 EV 纯化批次补货',
      summary: '适合多例血浆/尿液队列稳定提取，确保分离柱再生/更换节奏、低吸附耗材与无颗粒缓冲液一致。',
      required: ['SEC 尺寸排阻柱更换装与柱床保存液', '100 kDa 超滤浓缩管整盒', 'EV RNA 提取试剂盒补充', '低吸附离心管与 0.22 μm 低蛋白滤器'],
      recommended: ['无颗粒超纯 PBS 大瓶装', '微量蛋白定量与高敏 ECL 试剂', '去游离染料凝胶柱'],
      upgrades: ['SEC 柱批号锁定', '批量 RNA 提取配套耗材'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: '外泌体进阶复购：SEC 柱、超滤管、EV RNA 提取盒、无颗粒 PBS 与低吸附耗材。',
    },
  },
  expert: {
    first: {
      title: 'EV 亚群免疫捕获与多组学/纳米流式平台',
      summary: '面向组织来源 EV、肿瘤特异性囊泡亚群分选及蛋白组/小 RNA 测序，强调严控脂蛋白污染与载药归一化。',
      required: ['组织间质 EV 温和酶解与无细胞杂质处理套件', '免疫亲和捕获磁珠（抗 CD9/CD63/CD81 或靶标膜蛋白）', '纳米流式专用荧光直标抗体（无聚集体过滤）', 'MS 兼容无去垢剂洗脱液与低吸附质谱级管', 'miRNA/lncRNA 建库兼容超低起始 RNA 提取试剂'],
      recommended: ['密度梯度离心介质（OptiPrep/碘克沙醇）', 'NTA 校准用标准聚苯乙烯微球', 'RNase/Proteinase K 膜内货物保护验证酶', '无菌大容量切向流过滤（TFF）耗材选型'],
      upgrades: ['体内生物分布近红外活体荧光探针', '无血清化学成分明确（CDM）大规模产 EV 培养液'],
      productLinks: [
        { label: '直标抗体', href: '/products/catalog?sub=直标抗体' },
        { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      inquiryNote: '外泌体专家初购：免疫捕获磁珠、碘克沙醇密度梯度介质、MS 兼容低吸附耗材、纳米流式直标抗体与超低起始 RNA 提取。',
    },
    repeat: {
      title: '高通量 EV 转化研究长期补货',
      summary: '适合大规模队列或工程化 EV 产线中试，确保无血清培养基、免疫捕获与密度梯度耗材持续稳定。',
      required: ['大包装无血清/无外泌体培养体系', '碘克沙醇介质与超离专用离心管', '批量 100 kDa 超滤或 TFF 耗材组件', '质谱级低吸附微量管与滤芯吸头'],
      recommended: ['免疫捕获磁珠常规补充', '无颗粒 PBS 与蛋白酶/RNase 保护剂', '质控用 NTA 参考微球'],
      upgrades: ['分批交付锁价协议', '专属批号质控报告'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
      inquiryNote: '外泌体专家复购：大包装无外泌体培养基、碘克沙醇、超滤/TFF 耗材与质谱级低吸附管。',
    },
  },
};

const proteomicsMassSpecBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '质谱前处理（Label-free）入门套装',
      summary: '适合首次自主完成样本裂解、还原烷基化、胰酶酶解和脱盐送检的实验室，降低角蛋白污染与残留去垢剂风险。',
      required: ['MS 兼容裂解液（尿素/SDC/不含高浓 SDS）', 'BCA 或 Bradford 蛋白定量试剂盒', 'DTT/TCEP 还原剂与 IAA/CAA 烷基化试剂', '测序级胰蛋白酶（Sequencing Grade Trypsin）', 'C18 微量肽段脱盐吸头或 SPE 柱'],
      recommended: ['质谱级水、乙腈与甲酸（LC-MS Grade）', '低蛋白吸附微量离心管', '蛋白酶与磷酸酶抑制剂鸡尾酒', '无粉丁腈手套与超净实验台耗材'],
      upgrades: ['碳酸氢铵（NH4HCO3）/ TEAB 缓冲盐', '肽段定量试剂盒（上机归一化）'],
      productLinks: [
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '蛋白组学新手初购：MS 兼容裂解液、BCA 定量、DTT/IAA、测序级胰酶、C18 脱盐柱与 LC-MS 级溶剂。',
    },
    repeat: {
      title: '常规溶液内酶解与脱盐补货',
      summary: '适合送样流程稳定后的定期补给，集中补充测序级酶、C18 脱盐耗材与 LC-MS 级流动相溶剂。',
      required: ['测序级胰蛋白酶冻干粉', 'C18 脱盐吸头或 SPE 柱盒装', 'LC-MS 级水、乙腈、甲酸补充', '低吸附微量离心管'],
      recommended: ['BCA 蛋白定量试剂盒', 'DTT/TCEP 与 IAA 分装', '无粉手套与无尘擦拭纸'],
      upgrades: ['胰酶与脱盐柱大包装采购', '同批次溶剂锁定'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: '蛋白组学新手复购：测序级胰酶、C18 脱盐耗材、LC-MS 溶剂与低吸附管。',
    },
  },
  intermediate: {
    first: {
      title: 'FASP / S-Trap 与修饰富集（磷酸化）配置',
      summary: '适合复杂组织、高去垢剂样本及磷酸化/泛素化等 PTM 深度挖掘，并衔接 WB 候选验证。',
      required: ['FASP 超滤管（10/30 kDa）或 S-Trap 蛋白捕获柱', 'Lys-C 与测序级胰酶双酶切组合', 'TiO2 / Fe-NTA IMAC 磷酸化肽段富集柱', '高纯度 TEAB 缓冲液与肽段定量试剂', '候选靶点磷酸化 WB 验证抗体'],
      recommended: ['高 pH 反相分馏小柱（提升鉴定深度）', 'iRT 保留时间校准标准肽', '低吸附玻璃高回收进样瓶（LC-MS 兼容）', '角蛋白防护专用试剂瓶与无尘器具'],
      upgrades: ['血浆高丰度蛋白去除柱（Albumin/IgG）', 'Co-IP 质谱联用磁珠与无去垢剂洗脱液'],
      productLinks: [
        { label: '磷酸化抗体', href: '/products/catalog?sub=磷酸化抗体&application=WB' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '标准品', href: '/products/catalog?sub=标准品' },
      ],
      inquiryNote: '蛋白组学进阶初购：FASP/S-Trap 柱、Lys-C+胰酶双酶切、TiO2/IMAC 磷酸化富集、高 pH 分馏柱与 iRT 标准肽。',
    },
    repeat: {
      title: 'PTM 修饰与多组样本稳定补货',
      summary: '适合队列或刺激时间点深度蛋白质组复现，确保双酶活性、富集柱回收率与进样瓶规格一致。',
      required: ['FASP 超滤管或 S-Trap 耗材补充', 'Lys-C / 胰酶批次稳定补充', '磷酸化富集柱（TiO2/IMAC）', '高纯度 TEAB 与 LC-MS 溶剂整瓶'],
      recommended: ['玻璃高回收进样瓶与垫片', 'iRT 标准肽与肽段定量盒', 'WB 候选验证 ECL 试剂'],
      upgrades: ['批号锁定与预分装', '批量进样瓶整箱采购'],
      productLinks: [
        { label: '样品瓶与容器', href: '/products/catalog?sub=样品瓶与容器' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '蛋白组学进阶复购：S-Trap/FASP、双酶、IMAC/TiO2 柱、高回收进样瓶与 iRT 校准品。',
    },
  },
  expert: {
    first: {
      title: 'TMT/DIA 高通量队列与靶向 PRM 平台',
      summary: '面向百例临床队列 TMTpro 标记、DIA-PASEF 深度覆盖及 PRM/MRM 绝对定量验证，严格控制批次桥接与内标质控。',
      required: ['TMT / TMTpro 同位素多重标记试剂盒', '高通量 96 孔磁珠 SP3 / S-Trap 自动化前处理板', '重标同位素合成内标肽段（AQUA/PRM 用）', '羟胺淬灭剂与高回收低吸附分馏柱', '质谱系统适用性（SST）参考标准品（HeLa 酶解肽）'],
      recommended: ['磷酸化/乙酰化/泛素化联合抗修饰抗体磁珠', '血浆/脑脊液微球富集或高丰度去除套件', '自动化移液用低吸附导电吸头', '密封铝箔热封膜与深孔板'],
      upgrades: ['TurboID / APEX 邻近标记链霉亲和素富集磁珠', '单细胞微量蛋白组超低吸附芯片/管'],
      productLinks: [
        { label: '标准品', href: '/products/catalog?sub=标准品' },
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
        { label: 'ChIP和IP试剂', href: '/products/catalog?sub=ChIP和IP试剂' },
      ],
      inquiryNote: '蛋白组学专家初购：TMTpro 标记、96 孔 SP3/S-Trap 板、重标 PRM 内标肽、SST HeLa 质控标准品与邻近标记磁珠。',
    },
    repeat: {
      title: '质谱核心设施与大队列长周期补货',
      summary: '适合核心质谱平台高频上机，确保 SST 参考肽、LC-MS 高纯溶剂、自动化前处理板与双酶不间断供应。',
      required: ['TMT 标记试剂或 SP3 磁珠前处理批量耗材', '大包装测序级胰酶与 Lys-C', 'HeLa 质控标准肽与 iRT 校准品', 'LC-MS 级乙腈/甲酸/水整箱'],
      recommended: ['96 孔脱盐板与深孔密封铝箔膜', '玻璃高回收进样瓶与耐压瓶盖', 'PRM 常规靶向重标内标补充'],
      upgrades: ['长期合同锁价与批次留档', '月结授信及季度备货'],
      productLinks: [
        { label: '样品瓶与容器', href: '/products/catalog?sub=样品瓶与容器' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: '蛋白组学专家复购：大批量 LC-MS 溶剂、SP3/96 孔脱盐板、SST 标准品、双酶与高回收瓶盖。',
    },
  },
};

const smallAnimalImagingBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '小动物荷瘤与生物发光成像启动包',
      summary: '适合首次建立皮下/原位荧光素酶荷瘤模型并开展活体成像的课题组，补齐底物、麻醉保温与基础给药耗材。',
      required: ['D-荧光素钾盐/钠盐活体成像底物', '无菌 0.22 μm 过滤 PBS 与一次性注射器', '异氟烷气体麻醉耗材与活性炭吸收罐', '动物保温垫与一次性护眼膏（防角膜干燥）', '无菌脱毛膏/电动理毛器与消毒棉球'],
      recommended: ['游标卡尺（皮下瘤径测量记录）', '大小鼠灌胃针（直/弯规格）与固定器', '耳标与鼠笼记录卡（纵向追踪个体）', '终点取材用精细手术剪、镊子与止血钳'],
      upgrades: ['无自发荧光低叶绿素饲料（降低荧光背景）', '4% PFA 与组织包埋盒（衔接离体病理）'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '温度、冷却与常用工具', href: '/products/catalog?sub=温度、冷却与常用工具' },
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
      ],
      inquiryNote: '小动物成像新手初购：D-荧光素底物、异氟烷耗材、活性炭罐、护眼膏、保温垫、游标卡尺、灌胃针与耳标。',
    },
    repeat: {
      title: '常规体内给药与成像高频消耗补货',
      summary: '适合已完成设备与手术工具配置后的日常动物批次，集中补齐成像底物、麻醉过滤罐、注射器与护眼消毒耗材。',
      required: ['D-荧光素活体成像底物补充', '无菌一次性注射器（1 mL/胰岛素针）与采血耗材', '异氟烷麻醉与废气活性炭过滤罐', '护眼膏、脱毛膏与 75% 酒精消毒棉'],
      recommended: ['无菌生理盐水与溶媒助溶剂（PEG/Tween/DMSO）', '鼠耳标与一次性丁腈手套/口罩', '样本保存离心管与利器盒'],
      upgrades: ['底物大包装避光分装', '动物伦理及给药批次耗材整合'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '个人防护与废弃物', href: '/products/catalog?sub=个人防护与废弃物' },
      ],
      inquiryNote: '小动物成像新手复购：D-荧光素底物、胰岛素注射器、废气过滤罐、护眼膏、溶媒与个人防护耗材。',
    },
  },
  intermediate: {
    first: {
      title: '全身疾病模型给药、采血与近红外成像配置',
      summary: '适合代谢、炎症、自身免疫或药效评价模型，叠加近红外荧光探针、多点采血分离及离体脏器验证。',
      required: ['近红外（NIR-I / NIR-II）活体靶向或示踪荧光探针', '基质胶（Matrigel，提升荷瘤成瘤率）', '无菌给药溶媒配制套件（DMSO/PEG300/Tween80）', '尾静脉/眼眶采血毛细管与抗凝管（EDTA/Heparin）', '无自发荧光低叶绿素饲料与黑色隔光挡板'],
      recommended: ['生理体温/呼吸监测探头配件', '离体器官荧光定量黑底成像盘', '血清分离管与组织速冻液氮冻存管', '镇痛药与术后伤口缝合/恢复耗材'],
      upgrades: ['Micro-CT 碘造影剂或超声耦合剂', '多批次 ELISA 血清因子联检试剂盒'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
      ],
      inquiryNote: '小动物成像进阶初购：近红外探针、成瘤基质胶、溶媒套件、抗凝采血管、黑色挡板、无自发荧光饲料与离体成像耗材。',
    },
    repeat: {
      title: '多组药效评价队列连续耗材补货',
      summary: '适合持续推进的 CDX/同源肿瘤或慢性疾病药效实验，保持探针批号、溶媒配比与采血抗凝规格一致。',
      required: ['同批号成像荧光探针或 D-荧光素底物', '胰岛素注射器、灌胃针与采血抗凝管', '无菌溶媒配制试剂与针头过滤器', '麻醉气体废气吸附罐与护眼膏'],
      recommended: ['低叶绿素饲料整袋补货', '组织冻存管与 4% PFA 固定瓶', '一次性手术刀片、缝合线与无菌纱布'],
      upgrades: ['大批量给药溶媒预配', '同批探针锁货与冷链分批交付'],
      productLinks: [
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
        { label: '温度、冷却与常用工具', href: '/products/catalog?sub=温度、冷却与常用工具' },
      ],
      inquiryNote: '小动物成像进阶复购：锁定批号探针/底物、采血抗凝管、灌胃注射耗材、溶媒与固定冻存管。',
    },
  },
  expert: {
    first: {
      title: '多模态影像联用与转化药理平台配置',
      summary: '面向 MRI/Micro-CT/PET/超声/活体光学多模态配准、免疫人源化或深层组织长周期追踪，配套标准化造影与离体空间验证。',
      required: ['多模态造影剂体系（钆剂/碘剂/微泡/荧光双标）', '恒温多动物固定床与呼吸门控/心电监测电极', '精密微量注射泵连接管与留置尾静脉导管', '活体组织灌注固定套件（PBS/4% PFA）', '无内毒素给药对照抗体/同型对照（体内级）'],
      recommended: ['离体器官透明化与全脑/全身切片验证耗材', '三维配准外部参考体模/标定物（Phantom）', '高通量生化指标与血常规检测试剂', 'SPF 隔离笼具配件与无菌转移密封袋'],
      upgrades: ['PET/SPECT 屏蔽防护容器选型', '无创血糖/体成分代谢监测配套耗材'],
      productLinks: [
        { label: '模型相关设备', href: '/products/catalog?sub=模型相关设备' },
        { label: '无载体抗体', href: '/products/catalog?sub=无载体抗体' },
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
      ],
      inquiryNote: '小动物成像专家初购：多模态造影剂、呼吸门控固定件、尾静脉留置导管、体内级无内毒素同型对照与定标体模。',
    },
    repeat: {
      title: '转化医学动物影像核心平台批量补货',
      summary: '适合核心影像中心或长期药理项目运行，稳定补充造影剂、导管耗材、监护贴片与离体病理固定材料。',
      required: ['批量 D-荧光素与多模态造影/超声耦合剂', '尾静脉留置导管、输液延长管与采血套管', '废气过滤罐、医用胶带与无菌敷料', '组织包埋盒、PFA 与速冻冻存耗材'],
      recommended: ['呼吸/体温监测一次性配件', '体内实验级缓冲液与溶媒整箱', '实验鼠耳标、利器盒与高温灭菌袋'],
      upgrades: ['平台年度集采锁价', '多批次冷链按周配送', '月结授信协议'],
      productLinks: [
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
        { label: '个人防护与废弃物', href: '/products/catalog?sub=个人防护与废弃物' },
      ],
      inquiryNote: '小动物成像专家复购：大批量造影/底物、留置导管、监测耗材、废弃灭菌袋与离体固定包埋耗材。',
    },
  },
};

const singleCellOmicsScene: SceneDefinition = {
  slug: 'single-cell-omics',
  title: '单细胞组学',
  eyebrow: '单细胞测序与细胞图谱',
  summary: '检查单细胞悬液质量、细胞富集和建库前质控。',
  icon: Activity,
  accentClass: 'bg-indigo-50 text-indigo-700 border-indigo-100',
  overview: [
    { title: '实验用途', description: '解析组织、免疫微环境、肿瘤样本或模型体系中的细胞组成和状态。' },
    { title: '样本核心', description: '保持细胞活率、单细胞分散度、低碎片和低红细胞污染。' },
    { title: '实验重点', description: '组织解离、过滤、死细胞去除、计数和分选策略直接影响数据质量。' },
    { title: '数据分析', description: '结合公共细胞图谱和单细胞分析工具完成质控、聚类、注释和差异分析。' },
  ],
  workflow: [
    {
      title: '样本采集与组织解离',
      description: '根据组织类型选择机械剪切、酶消化和温控条件，减少应激和细胞损失。',
      checks: ['样本离体时间已记录', '解离酶适配组织类型', '消化时间和温度可追溯', 'RNase 污染和细胞应激已控制'],
      outputs: ['样本处理记录', '初步单细胞悬液', '解离条件和复购材料清单'],
      productLinks: [
        { label: '组织解离相关产品', href: '/products/catalog?q=dissociation' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: 'RNA 保护相关产品', href: '/products/catalog?q=RNA%20protect' },
      ],
    },
    {
      title: '悬液制备与质控',
      description: '过滤碎片、去除死细胞或红细胞，确认浓度、活率和双细胞风险。',
      checks: ['细胞团块已去除', '活率达到建库要求', '细胞浓度在平台建议范围内', '红细胞和碎片比例可接受'],
      outputs: ['合格单细胞悬液', '细胞浓度和活率记录', '死细胞/红细胞处理记录'],
      productLinks: [
        { label: '细胞过滤器', href: '/products/catalog?q=cell%20strainer' },
        { label: '死细胞去除', href: '/products/catalog?q=dead%20cell%20removal' },
        { label: '活率染料', href: '/products/catalog?q=viability%20dye' },
      ],
    },
    {
      title: '富集、分选与对照',
      description: '按细胞类型、marker 或样本来源决定是否做 FACS、磁珠富集或样本标签。',
      checks: ['分选 marker 和抗体克隆号已确认', '阴性/阳性和死活染对照已设置', '低丰度群体富集策略明确', '分选后活率和回收量可接受'],
      outputs: ['目标细胞群或混合样本', '分选门控记录', '可复用抗体和缓冲液清单'],
      productLinks: [
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
        { label: 'FACS Buffer', href: '/products/catalog?q=FACS%20buffer' },
        { label: '磁珠分选', href: '/products/catalog?q=magnetic%20beads' },
      ],
    },
    {
      title: '建库前准备与数据质控',
      description: '整理样本元数据，记录批次、处理条件和后续分析所需公共参考资源。',
      checks: ['样本元数据完整', '批次和处理条件清晰', '测序深度和目标细胞数已规划', '公共细胞图谱或参考数据已确定'],
      outputs: ['建库前样本清单', '数据分析元数据表', '公共参考资源列表'],
      productLinks: [
        { label: 'Human Cell Atlas', href: 'https://www.humancellatlas.org/' },
        { label: 'CELLxGENE Discover', href: 'https://cellxgene.cziscience.com/' },
        { label: 'Scanpy', href: 'https://scanpy.scverse.org/' },
      ],
    },
  ],
  decisionPoints: [
    { title: '样本是否适合做单细胞', description: '优先评估离体时间、组织纤维化程度、细胞活率和目标细胞比例。', productLinks: [{ label: '样本制备', href: '/products/catalog?sub=样本制备' }] },
    { title: '是否需要分选或富集', description: '低丰度细胞群、免疫细胞亚群或特定 marker 项目建议提前规划 FACS 或磁珠富集。', productLinks: [{ label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' }, { label: '磁珠分选', href: '/products/catalog?q=magnetic%20beads' }] },
    { title: '是否加入蛋白或标签信息', description: 'CITE-seq 或样本标签方案需提前确认 oligo-tag 抗体、滴定和对照。', productLinks: [{ label: '直标抗体', href: '/products/catalog?sub=直标抗体' }] },
    { title: '参考图谱如何选择', description: '公共细胞图谱、已发表数据和项目内对照可提高细胞注释可靠性。', productLinks: [{ label: 'CELLxGENE Discover', href: 'https://cellxgene.cziscience.com/' }] },
  ],
  difficulties: [
    {
      id: 'low-viability',
      label: '细胞活率低',
      symptom: '建库前活细胞比例不足，死细胞和碎片明显增加。',
      causes: ['离体时间过长或温控不当', '酶消化过强', '离心和吹打过度', '样本坏死或炎症程度高'],
      checks: ['记录离体到上机间隔', '比较消化时间和酶浓度', '检查离心力和重悬方式', '使用死活染复核活率'],
      fixes: ['缩短处理时间并优化低温流程', '降低酶消化强度', '加入死细胞去除步骤', '必要时评估单核测序方案'],
      productLinks: [
        { label: '死细胞去除', href: '/products/catalog?q=dead%20cell%20removal' },
        { label: '活率染料', href: '/products/catalog?q=viability%20dye' },
      ],
      bundleHint: '建议优先补齐活率染料、过滤器、死细胞去除和温控处理材料。',
      inquiryNote: '单细胞组学难点：细胞活率低。需要组织解离、死细胞去除、活率染色和样本处理建议。',
    },
    {
      id: 'doublets-debris',
      label: '双细胞或碎片比例高',
      symptom: '上机前可见细胞团块，或数据中 doublet、ambient RNA 和低质量细胞比例偏高。',
      causes: ['组织未充分分散', '过滤孔径不合适', '细胞浓度过高', '红细胞或碎片未清除'],
      checks: ['显微镜检查团块和碎片', '复核细胞浓度', '确认过滤和洗涤步骤', '检查红细胞裂解是否充分'],
      fixes: ['增加温和过滤和重悬', '调整细胞上样浓度', '增加红细胞裂解或碎片清除', '数据分析中进行 doublet 识别'],
      productLinks: [
        { label: '细胞过滤器', href: '/products/catalog?q=cell%20strainer' },
        { label: '红细胞裂解液', href: '/products/catalog?q=RBC%20lysis' },
      ],
      bundleHint: '建议补充过滤器、红细胞裂解液和低吸附耗材。',
      inquiryNote: '单细胞组学难点：双细胞或碎片比例高。需要过滤、红细胞裂解、上样浓度和质控建议。',
    },
    {
      id: 'batch-effect',
      label: '批次效应明显',
      symptom: '聚类主要按批次分开，处理组或样本来源差异难以解释。',
      causes: ['样本处理时间不一致', '消化和分选条件变化', '建库批次差异', '元数据记录不完整'],
      checks: ['核对样本处理批次', '确认消化和分选条件', '检查测序深度和建库指标', '整理 donor、处理组和批次信息'],
      fixes: ['统一处理 SOP', '使用样本标签或混样策略', '保留桥接质控样本', '分析中采用合适的批次校正方法'],
      productLinks: [
        { label: '样本标签相关产品', href: '/products/catalog?q=cell%20hashing' },
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
      ],
      bundleHint: '建议在进阶组合中加入样本标签、桥接样本和统一耗材清单。',
      inquiryNote: '单细胞组学难点：批次效应明显。需要样本标签、批次记录、分选对照和数据分析资源建议。',
    },
  ],
  productLinks: [
    { label: '样本制备', href: '/products/catalog?sub=样本制备' },
    { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
    { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
  ],
  protocols: [
    { label: '流式细胞术实验指南', href: '/protocols/flow-cytometry', description: '单细胞分选、死活染和 marker 筛选可作为前处理参考。' },
    { label: '免疫细胞分离与纯化', href: '/protocols/immune-cell-isolation', description: 'PBMC、组织样本和后续单细胞建库前处理参考。' },
    { label: 'RNA 提取与质控', href: '/protocols/trizol-total-rna-extraction', description: '用于理解 RNA 质量控制、完整性（RIN）和污染防护要求。' },
  ],
  analysisSoftware: [
    { label: 'Human Cell Atlas', href: 'https://www.humancellatlas.org/', description: '国际公共细胞图谱项目；用于参考不同组织器官的细胞组成、分群与数据基准。', category: '公共细胞图谱', licenseLabel: '公共图谱' },
    { label: 'CELLxGENE Discover', href: 'https://cellxgene.cziscience.com/', description: 'CZI 开放单细胞数据门户；支持在线浏览基因表达并下载标准化 AnnData/Seurat 数据集。', category: '公共细胞图谱', licenseLabel: 'CC0 / 开放门户' },
    { label: 'UCSC Cell Browser', href: 'https://cells.ucsc.edu/', description: 'UCSC 公共单细胞浏览器；适合快速检索已发表图谱的细胞聚类注释与 marker 基因。', category: '公共细胞图谱', licenseLabel: '开源平台' },
    { label: 'Single Cell Portal', href: 'https://singlecell.broadinstitute.org/single_cell', description: 'Broad Institute 运营的单细胞研究共享平台，适合按疾病或组织检索公开单细胞数据。', category: '公共细胞图谱', licenseLabel: '公共平台' },
    { label: 'Scanpy', href: 'https://scanpy.scverse.org/', description: 'BSD-3 开源 Python 单细胞分析工具链（scverse 核心）；适合大规模矩阵质控、降维、聚类与差异分析。', category: '单细胞分析', licenseLabel: 'BSD-3' },
    { label: 'Seurat', href: 'https://satijalab.org/seurat/', description: 'MIT 开源 R 语言单细胞与多模态分析工具包，覆盖标准 scRNA-seq 流程、数据整合与参考映射。', category: '单细胞分析', licenseLabel: 'MIT' },
    { label: 'scvi-tools', href: 'https://scvi-tools.org/', description: 'BSD-3 开源单细胞概率深度学习模型库（scverse 生态），擅长多样本批次校正与整合建模。', category: '单细胞分析', licenseLabel: 'BSD-3' },
    { label: 'CellBender', href: 'https://cellbender.readthedocs.io/', description: 'BSD-3 开源单细胞环境 RNA 游离背景去除与空液滴过滤工具，提高细胞分群和表达定量信噪比。', category: '单细胞分析', licenseLabel: 'BSD-3' },
    { label: 'Azimuth', href: 'https://azimuth.hubmapconsortium.org/', description: '基于参考细胞图谱的在线/本地自动化细胞类型注释工具，适合快速初筛与标签映射。', category: '细胞注释', licenseLabel: '开源在线工具' },
    { label: 'scVelo', href: 'https://scvelo.readthedocs.io/', description: 'BSD-3 开源单细胞 RNA 速率动力学与伪时序轨迹推断工具，用于解析细胞命运分化方向。', category: '细胞通讯与轨迹', licenseLabel: 'BSD-3' },
    { label: 'LIANA+', href: 'https://liana.scverse.org/', description: 'BSD-3 开源细胞间通讯综合推断框架（scverse 生态），整合并比较多种配体-受体分析算法。', category: '细胞通讯与轨迹', licenseLabel: 'BSD-3' },
  ],
  supportLinks: [
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: '单细胞分选、panel 设计和死活染对照。' },
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: '核酸质量、PCR/qPCR 和下游验证资源。' },
    { label: '联系我们', href: '/contact', description: '需要样本制备或材料清单协助时可留言。' },
  ],
  brands: ['BD Biosciences', 'BioLegend', 'Miltenyi Biotec', 'Thermo Fisher', 'STEMCELL Technologies'],
  faqs: [
    { question: '单细胞项目最先确认什么？', answer: '先确认样本类型、离体时间、目标细胞比例、活率要求和是否需要分选或富集。' },
    { question: '活率不足是否还能继续？', answer: '需结合平台要求判断；活率明显不足时建议优化解离流程、去除死细胞，或评估单核测序方案。' },
    { question: '公共图谱有什么作用？', answer: '公共图谱可辅助细胞类型注释、marker 验证和结果解释，但仍需结合本项目样本和实验设计。' },
  ],
  bundles: singleCellOmicsBundles,
};

const spatialBiologyScene: SceneDefinition = {
  slug: 'spatial-biology',
  title: '空间生物学',
  eyebrow: '空间转录组与空间蛋白组',
  summary: '制备组织切片、完成空间定位与多重染色，进行图像配准。',
  icon: Microscope,
  accentClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-100',
  overview: [
    { title: '实验用途', description: '在组织结构中解析细胞类型、表达模式、细胞邻域和病理区域差异。' },
    { title: '样本核心', description: '切片质量、RNA 完整性、抗原保留和图像质量决定空间数据可信度。' },
    { title: '实验重点', description: 'FFPE、冰冻或新鲜组织需分别规划固定、切片、染色和 RNase 控制。' },
    { title: '数据分析', description: '将组织图像、ROI 标注、表达矩阵和空间坐标统一解释。' },
  ],
  workflow: [
    {
      title: '样本选择与切片质控',
      description: '确认 FFPE、冰冻或新鲜组织类型，评估形态、脱片风险和核酸质量。',
      checks: ['样本保存方式明确', '切片厚度符合要求', '组织完整且无明显脱片', 'RNA 或抗原保留情况可评估'],
      outputs: ['合格组织切片', '样本保存和切片记录', '前处理材料清单'],
      productLinks: [
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: 'RNase-free 耗材', href: '/products/catalog?q=RNase-free' },
      ],
    },
    {
      title: '预染与组织区域确认',
      description: '通过 H&E、IHC 或 IF 预评估组织结构、阳性区域和背景信号。',
      checks: ['组织区域和病理结构清晰', '阳性/阴性区域已标注', '自发荧光或背景已评估', 'ROI 标注标准一致'],
      outputs: ['组织质控图像', 'ROI 或区域标注', '后续空间检测策略'],
      productLinks: [
        { label: 'IHC 场景', href: '/scenes/ihc' },
        { label: '免疫荧光场景', href: '/scenes/immunofluorescence' },
        { label: 'QuPath', href: 'https://qupath.github.io/' },
      ],
    },
    {
      title: '空间检测与多重标记',
      description: '根据研究问题选择空间转录组、原位杂交、多重 IF 或空间蛋白检测。',
      checks: ['靶标数量和空间分辨率需求明确', '抗体或探针验证信息充分', '通道串色和对照策略已规划', '批次和对照样本已设置'],
      outputs: ['空间表达或多重染色数据', '通道和靶标记录', '质控图像与原始数据'],
      productLinks: [
        { label: '荧光偶联二抗', href: '/products/catalog?sub=荧光偶联二抗' },
        { label: '原位杂交相关产品', href: '/products/catalog?q=in%20situ%20hybridization' },
        { label: '荧光光谱工具', href: '/support?tab=spectra' },
      ],
    },
    {
      title: '图像配准与空间分析',
      description: '利用图像、表达矩阵和坐标信息分析细胞邻域、区域差异和空间模式。',
      checks: ['图像和表达数据已正确配准', 'ROI 标注可追溯', '批次和样本元数据完整', '空间统计方法与问题匹配'],
      outputs: ['空间表达图谱', '细胞邻域或区域分析结果', '可复核的分析流程'],
      productLinks: [
        { label: 'Squidpy', href: 'https://squidpy.scverse.org/' },
        { label: 'Giotto', href: 'https://giottosuite.readthedocs.io/' },
        { label: 'napari', href: 'https://napari.org/' },
      ],
    },
  ],
  decisionPoints: [
    { title: '样本类型如何选择', description: 'FFPE 便于存档样本研究，冰冻样本更适合部分 RNA 质量要求高的检测。', productLinks: [{ label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' }] },
    { title: '空间分辨率需要多高', description: '按组织问题选择区域级、spot 级或单细胞/亚细胞级方案，避免过度设计。', productLinks: [{ label: '免疫荧光场景', href: '/scenes/immunofluorescence' }] },
    { title: '是否需要多重蛋白验证', description: '空间转录结果常需 IHC、IF 或流式验证关键细胞群和 marker。', productLinks: [{ label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' }] },
    { title: '图像分析如何组织', description: '建议在实验前确定 ROI 标注规则、图像格式和空间分析工具。', productLinks: [{ label: 'QuPath', href: 'https://qupath.github.io/' }] },
  ],
  difficulties: [
    {
      id: 'rna-quality',
      label: 'RNA 或组织质量不足',
      symptom: '切片形态不佳、RNA 完整性偏低，或空间检测信号整体偏弱。',
      causes: ['固定或保存条件不合适', '切片时间和温控不稳定', 'RNase 污染', '样本坏死或降解'],
      checks: ['核对固定和保存记录', '评估切片完整性', '检查 RNase-free 操作', '保留相邻切片做质控'],
      fixes: ['优化取材和保存流程', '使用新鲜切片或更合适样本类型', '加强 RNase 控制', '用预染确认可用区域'],
      productLinks: [
        { label: 'RNase-free 耗材', href: '/products/catalog?q=RNase-free' },
        { label: '组织处理试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      bundleHint: '建议优先补齐 RNase-free 耗材、切片质控和组织处理材料。',
      inquiryNote: '空间生物学难点：RNA 或组织质量不足。需要样本保存、切片质控、RNase 控制和预染建议。',
    },
    {
      id: 'autofluorescence',
      label: '自发荧光或串色明显',
      symptom: '背景信号高，多个通道互相干扰，目标信号难以解释。',
      causes: ['组织自发荧光强', '荧光通道搭配不合理', '抗体浓度过高', '封片或成像条件不适合'],
      checks: ['设置未染和单染对照', '查看染料激发/发射光谱', '比较抗体滴定浓度', '检查曝光和滤光片设置'],
      fixes: ['调整荧光素组合', '降低抗体浓度并优化洗涤', '使用抗淬灭封片剂', '必要时做自发荧光处理'],
      productLinks: [
        { label: '荧光光谱工具', href: '/support?tab=spectra' },
        { label: '荧光偶联二抗', href: '/products/catalog?sub=荧光偶联二抗' },
      ],
      bundleHint: '建议补充单染对照、抗淬灭封片剂和合适荧光二抗。',
      inquiryNote: '空间生物学难点：自发荧光或串色明显。需要通道设计、抗体滴定、封片和成像建议。',
    },
    {
      id: 'registration',
      label: '图像配准或 ROI 不一致',
      symptom: '组织图像与表达数据错位，或不同人员标注区域差异较大。',
      causes: ['切片变形或脱片', '图像分辨率和格式不统一', 'ROI 标准不明确', '元数据记录缺失'],
      checks: ['核对原始图像和坐标文件', '统一 ROI 标注规则', '检查图像比例尺和方向', '记录每个样本的处理批次'],
      fixes: ['重新配准图像和表达矩阵', '使用统一标注模板', '保留相邻切片参考', '在分析流程中记录版本和参数'],
      productLinks: [
        { label: 'QuPath', href: 'https://qupath.github.io/' },
        { label: 'napari', href: 'https://napari.org/' },
      ],
      bundleHint: '建议在项目开始前建立 ROI 标注规范和图像命名规则。',
      inquiryNote: '空间生物学难点：图像配准或 ROI 不一致。需要图像格式、ROI 标注、相邻切片和分析工具建议。',
    },
  ],
  productLinks: [
    { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
    { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
    { label: '荧光偶联二抗', href: '/products/catalog?sub=荧光偶联二抗' },
    { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
  ],
  protocols: [
    { label: 'IHC 实验指南', href: '/protocols/ihc', description: '组织固定、切片、抗原修复和显色条件参考。' },
    { label: '免疫荧光实验指南', href: '/protocols/immunofluorescence', description: '多重染色、通道规划和封片成像参考。' },
    { label: '荧光光谱查看器', href: '/support?tab=spectra', description: '用于多重染色和通道搭配前的染料光谱核对。' },
  ],
  analysisSoftware: [
    { label: 'Squidpy', href: 'https://squidpy.scverse.org/', description: 'BSD-3 开源 Python 空间组学分析包（scverse 核心）；适合空间邻域统计、配受体空间共定位与影像特征提取。', category: '空间组学分析', licenseLabel: 'BSD-3' },
    { label: 'SpatialData', href: 'https://spatialdata.scverse.org/', description: 'BSD-3 开源多模态空间组学统一数据结构框架（scverse 生态），支持影像、转录本与多坐标系配准。', category: '空间组学分析', licenseLabel: 'BSD-3' },
    { label: 'Giotto', href: 'https://giottosuite.readthedocs.io/', description: 'GPL-3.0 开源 R 语言空间多组学分析框架，支持亚细胞定位、空间相互作用网络与三维可视化。', category: '空间组学分析', licenseLabel: 'GPL-3.0' },
    { label: 'Seurat spatial', href: 'https://satijalab.org/seurat/articles/spatial_vignette.html', description: 'MIT 开源 Seurat 空间转录组分析流程，便于将 scRNA-seq 参考注释解卷积迁移至组织切片。', category: '空间组学分析', licenseLabel: 'MIT' },
    { label: 'stLearn', href: 'https://stlearn.readthedocs.io/', description: 'BSD-3 开源空间转录组分析工具包，结合组织形态学特征解析细胞轨迹与空间微环境互作。', category: '空间组学分析', licenseLabel: 'BSD-3' },
    { label: 'Vitessce', href: 'https://vitessce.io/', description: 'MIT 开源网页端空间与单细胞多模态交互可视化框架，支持高分辨率多层组织图像与降维图联动浏览。', category: '空间组学分析', licenseLabel: 'MIT' },
    { label: 'QuPath', href: 'https://qupath.github.io/', description: 'GPL-3.0 开源数字病理与全切片影像桌面软件，适合 ROI 标注、组织分割、细胞检测与多色定量。', category: '图像与 ROI', licenseLabel: 'GPL-3.0' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源 Bio-Formats 生态科研图像处理套件，适合通道拆分、荧光强度、条带灰度与宏批量定量。', category: '图像与 ROI', licenseLabel: 'GPL-2.0' },
    { label: 'napari', href: 'https://napari.org/', description: 'BSD-3 开源 Python 多维科学图像查看器，支持大图金字塔、多通道 3D 渲染与 AI 分割插件集成。', category: '图像与 ROI', licenseLabel: 'BSD-3' },
    { label: 'OME-Zarr', href: 'https://ngff.openmicroscopy.org/latest/', description: '开放显微影像分块云存储数据格式规范（NGFF），适合海量空间组学与全切片光学图像跨工具共享。', category: '图像数据管理', licenseLabel: '开放标准' },
  ],
  supportLinks: [
    { label: 'IHC 场景', href: '/scenes/ihc', description: '组织染色、抗原修复和显色条件参考。' },
    { label: '免疫荧光场景', href: '/scenes/immunofluorescence', description: '多重荧光、通道搭配和成像分析参考。' },
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: '核酸质量控制和靶标验证资源。' },
  ],
  brands: ['Cell Signaling Technology', 'Abcam', 'BioLegend', 'Thermo Fisher', 'Sigma-Aldrich'],
  faqs: [
    { question: '空间项目先确认什么？', answer: '先确认样本类型、保存方式、切片质量、目标分辨率和是否需要 IHC/IF 预评估。' },
    { question: '空间转录组是否仍需抗体验证？', answer: '通常需要。关键细胞群、marker 或区域差异建议通过 IHC、IF 或流式进行正交验证。' },
    { question: '多重成像如何减少串色？', answer: '应设置单染和未染对照，提前核对光谱、滤光片、抗体滴定和曝光参数。' },
  ],
  bundles: spatialBiologyBundles,
};

const organoid3dCultureScene: SceneDefinition = {
  slug: 'organoid-3d-culture',
  title: '类器官与 3D 细胞培养',
  eyebrow: '三维模型与疾病模拟',
  summary: '配置 ECM、培养体系和生长因子，管理传代、冻存和药筛读数。',
  icon: TestTube,
  accentClass: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  overview: [
    { title: '实验用途', description: '构建更接近组织结构和功能状态的体外模型，支持机制研究、药筛和成像分析。' },
    { title: '模型核心', description: '细胞来源、ECM、培养基、生长因子和传代节奏共同决定模型稳定性。' },
    { title: '实验重点', description: '控制基质批次、接种密度、营养供应和中心坏死风险。' },
    { title: '数据分析', description: '结合活力检测、免疫荧光、高内涵成像和图像分析评估模型状态。' },
  ],
  workflow: [
    {
      title: '细胞来源与模型设计',
      description: '确认原代样本、干细胞或细胞系来源，定义培养目标、分化方向和验证指标。',
      checks: ['细胞来源和授权信息明确', '模型目标和终点指标清晰', '阳性/阴性对照已规划', '传代和冻存策略已确定'],
      outputs: ['模型设计记录', '细胞来源和对照清单', '初始材料需求'],
      productLinks: [
        { label: '细胞系', href: '/products/catalog?sub=细胞系' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
    },
    {
      title: 'ECM 与培养体系建立',
      description: '选择 ECM/基质胶、低吸附耗材、培养基、生长因子和小分子组合。',
      checks: ['ECM 批次和储存条件已记录', '培养基成分和生长因子浓度明确', '低吸附板或 3D 培养耗材匹配', '接种密度和胶滴体积可复现'],
      outputs: ['稳定培养体系', '培养基和 ECM 记录', '可复购试剂清单'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
        { label: '低吸附板', href: '/products/catalog?q=low%20attachment' },
      ],
    },
    {
      title: '传代、冻存与质量控制',
      description: '建立传代比例、消化方式、冻存复苏和污染检测流程。',
      checks: ['传代周期和比例稳定', '类器官大小分布可接受', '支原体和污染检测已安排', '冻存复苏回收率已记录'],
      outputs: ['可持续扩增模型', '传代和冻存记录', '质量控制结果'],
      productLinks: [
        { label: '细胞消化试剂', href: '/products/catalog?q=cell%20dissociation' },
        { label: '冻存液', href: '/products/catalog?q=cryopreservation' },
        { label: '支原体检测', href: '/products/catalog?q=mycoplasma' },
      ],
    },
    {
      title: '处理、染色与成像分析',
      description: '进行药物处理、活力检测、Live/Dead 染色、免疫荧光或高内涵成像。',
      checks: ['处理浓度和时间梯度明确', '读数方式与模型大小匹配', '成像穿透深度可接受', '图像分析流程可复用'],
      outputs: ['药效或表型读数', '染色和成像数据', '图像分析结果'],
      productLinks: [
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
        { label: '免疫荧光场景', href: '/scenes/immunofluorescence' },
        { label: 'CellProfiler', href: 'https://cellprofiler.org/releases/' },
      ],
    },
  ],
  decisionPoints: [
    { title: '模型来源如何确定', description: '原代、干细胞和细胞系模型在稳定性、复杂度和可解释性上差异较大。', productLinks: [{ label: '细胞系', href: '/products/catalog?sub=细胞系' }] },
    { title: 'ECM 与培养基如何选择', description: '需结合组织来源、分化方向和批次可获得性，优先建立可追溯记录。', productLinks: [{ label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' }, { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' }] },
    { title: '读数方式是否匹配模型', description: '厚样本成像、活力检测和药筛读数需考虑穿透深度、背景和中心坏死。', productLinks: [{ label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' }] },
    { title: '是否需要二维验证', description: '关键结果建议结合 2D 细胞、WB、qPCR、IF 或流式做交叉验证。', productLinks: [{ label: 'Western Blot 场景', href: '/scenes/western-blot' }, { label: '分子生物学场景', href: '/scenes/molecular-biology' }] },
  ],
  difficulties: [
    {
      id: 'establishment-failure',
      label: '模型建立失败',
      symptom: '接种后类器官形成率低，结构松散，或短期内大量死亡。',
      causes: ['细胞状态不佳', 'ECM 批次或浓度不合适', '生长因子缺失或失活', '接种密度和操作温度不稳定'],
      checks: ['检查细胞活率和传代状态', '核对 ECM 批号和冻融次数', '确认生长因子储存和终浓度', '记录接种密度和胶滴操作时间'],
      fixes: ['优化细胞来源和接种密度', '比较 ECM 批次或浓度', '更换新鲜生长因子', '标准化冰上操作和凝胶时间'],
      productLinks: [
        { label: 'ECM/基质相关产品', href: '/products/catalog?q=ECM' },
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
      ],
      bundleHint: '建议优先补齐 ECM、低吸附耗材、生长因子和活力检测材料。',
      inquiryNote: '类器官与 3D 培养难点：模型建立失败。需要 ECM、培养基、生长因子、接种密度和细胞状态建议。',
    },
    {
      id: 'heterogeneity',
      label: '批间差异或分化不均一',
      symptom: '不同批次类器官大小、形态、marker 表达或药物响应差异明显。',
      causes: ['细胞来源异质性', 'ECM 或培养基批次变化', '传代比例不一致', '分化诱导时间窗不稳定'],
      checks: ['记录细胞来源和 passage', '核对 ECM 与生长因子批号', '比较接种密度和传代比例', '检测关键 marker 表达'],
      fixes: ['建立批次质控指标', '使用统一 passage 和接种密度', '保留桥接批次', '用 IF/qPCR 验证分化状态'],
      productLinks: [
        { label: '免疫荧光抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
        { label: 'qPCR 试剂', href: '/products/catalog?q=qPCR' },
      ],
      bundleHint: '建议在进阶组合中加入批次质控、marker 验证和桥接样本。',
      inquiryNote: '类器官与 3D 培养难点：批间差异或分化不均一。需要批次记录、marker 验证、IF/qPCR 和培养体系建议。',
    },
    {
      id: 'imaging-readout',
      label: '成像或药筛读数不稳定',
      symptom: '厚样本染色不均、中心区域信号弱，或药物处理读数波动大。',
      causes: ['染色穿透不足', '类器官大小分布不均', '药物扩散不充分', '读数方法不适合 3D 样本'],
      checks: ['比较类器官大小分布', '检查固定、通透和染色时间', '设置剂量和时间梯度', '确认图像分析阈值一致'],
      fixes: ['优化透明化或切片方案', '统一模型大小后处理', '延长药物处理或染色时间', '使用可复用图像分析 pipeline'],
      productLinks: [
        { label: 'Live/Dead 染色', href: '/products/catalog?q=live%20dead' },
        { label: 'CellProfiler', href: 'https://cellprofiler.org/releases/' },
      ],
      bundleHint: '建议补充活力检测、Live/Dead 染色、透明化和图像分析工具。',
      inquiryNote: '类器官与 3D 培养难点：成像或药筛读数不稳定。需要染色穿透、模型大小、药筛读数和图像分析建议。',
    },
  ],
  productLinks: [
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
    { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
    { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
    { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
  ],
  protocols: [
    { label: '3D 肿瘤球与类器官培养指南', href: '/protocols/spheroid-3d-organoid-culture', description: '覆盖基质胶穹顶包埋、传代维持、状态质控与防污染参考。' },
    { label: '免疫荧光实验指南', href: '/protocols/immunofluorescence', description: '用于类器官 marker 染色和成像验证。' },
    { label: 'CCK-8 细胞活力检测指南', href: '/protocols/cck8-cell-viability', description: '用于药物处理、毒性评估和 3D 模型活力读数参考。' },
  ],
  analysisSoftware: [
    { label: 'CellProfiler', href: 'https://cellprofiler.org/releases/', description: 'BSD-3 开源模块化细胞图像定量桌面软件，擅长高通量 2D/3D 视野特征提取与可复现分析流程。', category: '图像定量', licenseLabel: 'BSD-3' },
    { label: 'ilastik', href: 'https://www.ilastik.org/', description: 'GPL 开源交互式机器学习图像分割与分类软件，无需编程即可基于稀疏标注训练像素与细胞分类器。', category: '图像分析', licenseLabel: 'GPL' },
    { label: 'BioImage.IO', href: 'https://bioimage.io/', description: '开源生物显微图像深度学习模型共享平台，收录即用型分割、去噪与超分模型，兼容 Fiji/napari/ilastik。', category: 'AI 模型库', licenseLabel: '开源模型库' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源科研图像处理套件，可用于 z-stack 投影、类器官面积周长测量与宏脚本批量处理。', category: '图像定量', licenseLabel: 'GPL-2.0' },
    { label: 'napari', href: 'https://napari.org/', description: 'BSD-3 开源多维显微图像查看器，适合 3D 体积渲染、时序 z-stack 巡检与分割结果交互校对。', category: '图像查看', licenseLabel: 'BSD-3' },
    { label: 'BioImage Archive', href: 'https://www.ebi.ac.uk/bioimage-archive/', description: 'EMBL-EBI 公共生物影像数据归档库（CC0 政策为主），适合查阅公开参考数据集与元数据规范。', category: '图像数据', licenseLabel: 'CC0 开放归档' },
    { label: 'OrganoidTracker', href: 'https://github.com/jvzonlab/OrganoidTracker', description: 'MIT 开源三维时序类器官细胞核检测与谱系追踪软件，适合活细胞发育动力学分析。', category: '类器官分析', licenseLabel: 'MIT' },
    { label: 'OMERO', href: 'https://www.openmicroscopy.org/omero/', description: 'GPL 开源显微图像企业/课题组级数据管理平台，支持多格式影像归档、团队权限、ROI 标注与网页浏览。', category: '图像数据管理', licenseLabel: 'GPL' },
  ],
  supportLinks: [
    { label: '免疫荧光场景', href: '/scenes/immunofluorescence', description: '类器官 marker 染色、通道搭配和成像分析参考。' },
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: 'qPCR、克隆和表达验证资源。' },
    { label: '联系我们', href: '/contact', description: '需要 3D 培养材料清单或药筛读数建议时可留言。' },
  ],
  brands: ['Corning', 'STEMCELL Technologies', 'Thermo Fisher', 'R&D Systems', 'Sigma-Aldrich'],
  faqs: [
    { question: '类器官项目最先确认什么？', answer: '先确认细胞来源、模型目标、ECM 类型、培养基组成、生长因子和读数方式。' },
    { question: 'ECM 批次差异如何控制？', answer: '建议记录批号、蛋白浓度、凝胶条件和桥接质控结果，关键项目尽量使用稳定批次。' },
    { question: '药筛读数为什么波动大？', answer: '常见原因包括类器官大小不均、药物扩散不足、中心坏死、染色穿透不足和图像阈值不一致。' },
  ],
  bundles: organoid3dCultureBundles,
};

const magneticCellSeparationScene: SceneDefinition = {
  slug: 'magnetic-cell-separation',
  title: '免疫磁珠分选 / 细胞分离',
  eyebrow: '细胞富集、去除与 untouched 分离',
  summary: '在流式、FACS、单细胞建库和 ELISpot 前富集或去除目标细胞。',
  icon: Magnet,
  accentClass: 'bg-amber-50 text-amber-700 border-amber-100',
  overview: [
    { title: '实验用途', description: '在上机或功能实验前提高目标细胞比例、降低背景细胞和碎片干扰。' },
    { title: '策略核心', description: '正选、负选、depletion 和磁珠预富集后 FACS，对应不同纯度、活率和功能保留需求。' },
    { title: '实验重点', description: '样本解离、过滤、Fc Block、磁珠比例、孵育时间、洗涤和流式质控共同决定结果。' },
    { title: '实验顺序', description: '常见顺序为磁珠分选后进入流式、FACS 或单细胞建库；方法开发时可先用流式了解细胞组成。' },
  ],
  workflow: [
    {
      title: '样本制备与流式摸底',
      description: '制备单细胞悬液，必要时先用小样本流式确认目标细胞比例和 marker 表达。',
      checks: ['细胞活率和浓度已记录', '红细胞、碎片和聚团已评估', '目标细胞 marker 和抗体克隆号明确', '是否需要先做流式摸底已判断'],
      outputs: ['单细胞悬液质控记录', '目标细胞比例初判', '分选策略初稿'],
      productLinks: [
        { label: '流式细胞术场景', href: '/scenes/flow-cytometry' },
        { label: '细胞过滤器', href: '/products/catalog?q=cell%20strainer' },
        { label: '活率染料', href: '/products/catalog?q=viability%20dye' },
      ],
    },
    {
      title: '选择正选、负选或去除法',
      description: '按目标细胞丰度、后续用途和是否需要保留功能状态选择分离路线。',
      checks: ['后续是否做功能实验或培养', '目标细胞是否低丰度', '是否允许抗体直接结合目标细胞', '是否只需去除污染细胞'],
      outputs: ['正选/负选/depletion 判断', '磁珠和抗体需求清单', '对照样本安排'],
      productLinks: [
        { label: '磁珠分选相关产品', href: '/products/catalog?q=magnetic%20beads' },
        { label: 'Fc Block', href: '/products/catalog?q=Fc%20Block' },
        { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
      ],
    },
    {
      title: '磁珠孵育、分离与回收',
      description: '控制细胞密度、磁珠比例、孵育温度、洗涤强度和低吸附耗材，减少损失和非特异结合。',
      checks: ['细胞数和磁珠用量匹配', '缓冲液含 BSA/EDTA 等条件明确', '分离柱或磁架容量足够', '洗涤和回收步骤温和且可追溯'],
      outputs: ['富集或去除后的细胞群', '回收率和细胞数记录', '可复用操作参数'],
      productLinks: [
        { label: '分选缓冲液', href: '/products/catalog?q=cell%20separation%20buffer' },
        { label: '低吸附耗材', href: '/products/catalog?q=low%20binding' },
        { label: '死细胞去除', href: '/products/catalog?q=dead%20cell%20removal' },
      ],
    },
    {
      title: '纯度、活率与下游衔接',
      description: '用流式验证纯度和活率，再进入 FACS、单细胞建库、ELISpot、培养或功能实验。',
      checks: ['分选前后目标细胞比例已比较', '活率和回收率达到下游要求', 'FACS 或单细胞建库条件已确认', '功能实验避免激活偏差'],
      outputs: ['纯度/活率质控结果', '下游实验入口', '复购和优化建议'],
      productLinks: [
        { label: '单细胞组学场景', href: '/scenes/single-cell-omics' },
        { label: 'ELISpot 场景', href: '/scenes/elispot-fluorospot' },
        { label: '流式细胞术场景', href: '/scenes/flow-cytometry' },
      ],
    },
  ],
  decisionPoints: [
    { title: '要保持细胞功能状态吗', description: '后续做 ELISpot、培养或刺激实验时，优先考虑 untouched 负选，避免正选抗体影响目标细胞。', productLinks: [{ label: '负选磁珠相关产品', href: '/products/catalog?q=negative%20selection' }] },
    { title: '目标细胞是否低丰度', description: '低丰度细胞建议先磁珠富集，再流式验证或 FACS 精分选，降低上机时间和样本损失。', productLinks: [{ label: '磁珠富集', href: '/products/catalog?q=enrichment%20beads' }, { label: '流式细胞术场景', href: '/scenes/flow-cytometry' }] },
    { title: '只是去除污染细胞吗', description: '红细胞、死细胞、粒细胞或 CD45 阳性/阴性细胞干扰明显时，可选择 depletion 路线。', productLinks: [{ label: '死细胞去除', href: '/products/catalog?q=dead%20cell%20removal' }] },
    { title: '是否还需要 FACS', description: '磁珠适合粗富集和温和分离；需要极高纯度、多 marker 组合或亚群边界时，仍建议接 FACS。', productLinks: [{ label: '流式细胞术场景', href: '/scenes/flow-cytometry' }] },
  ],
  difficulties: [
    {
      id: 'low-purity',
      label: '纯度不足',
      symptom: '分选后目标细胞比例提升有限，流式质控仍显示大量杂细胞。',
      causes: ['marker 选择不准确', '磁珠或抗体用量不足', '样本团块和碎片多', '洗涤或磁分离时间不充分'],
      checks: ['比较分选前后流式比例', '复核 marker 和抗体克隆号', '检查细胞过滤和团块情况', '确认磁珠比例和孵育时间'],
      fixes: ['调整 marker 或组合去除策略', '优化磁珠用量和孵育条件', '增加过滤和 Fc Block', '低丰度目标先富集再 FACS'],
      productLinks: [{ label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' }, { label: '磁珠分选相关产品', href: '/products/catalog?q=magnetic%20beads' }],
      bundleHint: '建议优先补齐流式验证抗体、Fc Block、过滤器和合适的富集或去除磁珠。',
      inquiryNote: '磁珠分选难点：纯度不足。需要 marker 选择、磁珠比例、Fc Block、过滤和流式质控建议。',
    },
    {
      id: 'low-recovery',
      label: '回收率低或活率下降',
      symptom: '分选后细胞数明显不足，活率降低，无法满足单细胞、FACS 或功能实验需求。',
      causes: ['样本处理时间长', '离心和洗涤过强', '细胞团块堵塞', '缓冲液或温度不适合目标细胞'],
      checks: ['记录每一步细胞数和活率', '检查离心力和重悬方式', '显微镜查看团块和碎片', '核对缓冲液和温控条件'],
      fixes: ['缩短处理时间并温和操作', '优化离心和洗涤条件', '使用低吸附耗材和过滤器', '必要时改用负选或降低分选强度'],
      productLinks: [{ label: '低吸附耗材', href: '/products/catalog?q=low%20binding' }, { label: '活率染料', href: '/products/catalog?q=viability%20dye' }],
      bundleHint: '建议加入低吸附管、活率染料、过滤器和死细胞去除材料。',
      inquiryNote: '磁珠分选难点：回收率低或活率下降。需要温和分离、低吸附耗材、过滤和活率质控建议。',
    },
    {
      id: 'downstream-interference',
      label: '影响下游功能或检测',
      symptom: '分选后细胞刺激反应异常，或流式/FACS marker 被占位、背景升高。',
      causes: ['正选抗体结合目标细胞并影响功能', '磁珠残留或抗体占位', 'Fc 介导非特异结合', '分选过程激活细胞'],
      checks: ['确认后续是否做功能实验', '比较正选和负选方案', '检查流式检测抗体是否与分选抗体冲突', '设置未分选对照'],
      fixes: ['功能实验优先使用 untouched 负选', '更换非竞争 clone 或间接方案', '增加 Fc Block 和洗涤', '分选后用流式重新验证状态'],
      productLinks: [{ label: 'Fc Block', href: '/products/catalog?q=Fc%20Block' }, { label: 'ELISpot 场景', href: '/scenes/elispot-fluorospot' }],
      bundleHint: '功能实验建议优先配置负选试剂、Fc Block、未分选对照和流式状态验证抗体。',
      inquiryNote: '磁珠分选难点：影响下游功能或检测。需要负选策略、clone 冲突、Fc Block 和功能对照建议。',
    },
  ],
  productLinks: [
    { label: '样本制备', href: '/products/catalog?sub=样本制备' },
    { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
    { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
  ],
  protocols: [
    { label: '磁珠分选 MACS 实验指南', href: '/protocols/magnetic-bead-sorting', description: '正选/负选磁珠结合、过柱洗涤、洗脱与纯度评估步骤。' },
    { label: '流式细胞术实验指南', href: '/protocols/flow-cytometry', description: '用于分选前摸底和分选后纯度、活率验证。' },
    { label: '免疫细胞分离与纯化', href: '/protocols/immune-cell-isolation', description: 'PBMC、组织样本和目标细胞富集前处理参考。' },
    { label: '单细胞组学场景', href: '/scenes/single-cell-omics', description: '磁珠富集后进入建库前质控和公共图谱分析。' },
  ],
  analysisSoftware: [
    { label: 'CellMarker', href: 'https://bio-bigdata.hrbmu.edu.cn/CellMarker/', description: '公共细胞标志物知识库（已更新至 CellMarker 3.0）；适合筛选正/负选表面 marker 与组织分布参考。', category: '细胞 marker 参考', licenseLabel: '公共数据库' },
    { label: 'PanglaoDB', href: 'https://panglaodb.se/', description: '单细胞基因表达与细胞类型参考库；属早期静态存档资源，建议配合 CellMarker 3.0 与 CELLxGENE 复核。', category: '细胞 marker 参考', licenseLabel: '静态数据库' },
    { label: 'Human Cell Atlas', href: 'https://www.humancellatlas.org/', description: '国际公共细胞图谱项目；用于参考组织细胞组成与目标分选群体特征。', category: '公共细胞图谱', licenseLabel: '公共图谱' },
    { label: 'FlowRepository', href: 'http://flowrepository.org/', description: 'ISAC 公共流式 FCS 数据仓库；目前暂停新数据上传且 HTTPS 证书过期，存在访问不稳定情况。', category: '流式数据参考', licenseLabel: '公共数据', accessNote: '访问受限' },
  ],
  supportLinks: [
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: '分选前摸底、分选后纯度验证和 FACS 精分选。' },
    { label: '单细胞组学场景', href: '/scenes/single-cell-omics', description: '磁珠富集后进入单细胞建库前质控。' },
    { label: 'ELISpot 场景', href: '/scenes/elispot-fluorospot', description: 'untouched 细胞分离后进行免疫功能检测。' },
  ],
  brands: ['Miltenyi Biotec', 'STEMCELL Technologies', 'BioLegend', 'BD Biosciences', 'Thermo Fisher'],
  faqs: [
    { question: '正选和负选怎么选？', answer: '需要最高富集效率时可考虑正选；后续做功能实验、培养或刺激检测时优先考虑 untouched 负选。' },
    { question: '磁珠分选能替代 FACS 吗？', answer: '磁珠适合温和富集或去除，FACS 适合多 marker、高纯度和亚群边界明确的精分选；两者常组合使用。' },
    { question: '是否一定要先流式摸底？', answer: '不是必须，但样本复杂、目标细胞低丰度或 marker 不确定时，先做小样本流式摸底能显著降低路线选择风险。' },
  ],
  bundles: magneticCellSeparationBundles,
};

const elispotScene: SceneDefinition = {
  slug: 'elispot-fluorospot',
  title: 'ELISpot / FluoroSpot',
  eyebrow: '单细胞分泌功能检测',
  summary: '检测抗原特异性 T 细胞、B 细胞和细胞因子分泌细胞频率。',
  icon: CircleDot,
  accentClass: 'bg-green-50 text-green-700 border-green-100',
  overview: [
    { title: '实验用途', description: '在单细胞水平统计分泌反应细胞数量，结果通常以 SFU/well 或 SFU/百万细胞表示。' },
    { title: '区别 ELISA', description: 'ELISA 量化上清中总蛋白浓度，ELISpot 统计有分泌功能的细胞频率。' },
    { title: '实验重点', description: '细胞状态、刺激物、重复孔、阳性/阴性对照和 spot 计数规则决定结果可信度。' },
    { title: '结果重点', description: '需要背景扣除、复孔 CV、刺激指数、阳性对照和不可计数孔标记。' },
  ],
  workflow: [
    {
      title: '细胞来源与分离准备',
      description: '明确 PBMC、脾细胞、肿瘤浸润细胞或富集亚群来源，并保证活率和功能状态。',
      checks: ['样本采集和冻融记录完整', '细胞活率和计数已确认', '是否需要 untouched 磁珠分离已判断', '培养基和血清体系适合功能实验'],
      outputs: ['合格细胞悬液', '细胞数和活率记录', '分选或富集需求'],
      productLinks: [
        { label: '免疫磁珠分选场景', href: '/scenes/magnetic-cell-separation' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
    },
    {
      title: '板材包被、封闭与铺板',
      description: '按试剂盒或抗体对说明完成 PVDF 板预处理、捕获抗体包被、封闭和细胞铺板。',
      checks: ['板型和膜预处理方式明确', '捕获抗体浓度和包被时间记录完整', '每孔细胞数和重复孔已规划', '空白、阴性和阳性对照齐全'],
      outputs: ['包被和封闭记录', '孔位布局表', '细胞铺板方案'],
      productLinks: [
        { label: 'ELISpot 相关产品', href: '/products/catalog?q=ELISpot' },
        { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
      ],
    },
    {
      title: '刺激培养与检测显色',
      description: '加入抗原、肽库、刺激物或对照，孵育后完成检测抗体、酶标体系和底物显色。',
      checks: ['刺激物浓度和孵育时间明确', '阳性对照反应可预期', '洗板力度避免膜损伤', '显色终止时机一致'],
      outputs: ['可读 spot 板', '刺激条件记录', '异常孔标记'],
      productLinks: [
        { label: '刺激物 / 肽库', href: '/products/catalog?q=peptide%20pool' },
        { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
      ],
    },
    {
      title: 'spot 计数与结果归一化',
      description: '完成 spot 计数、背景扣除、SFU/百万细胞、刺激指数和复孔一致性判断。',
      checks: ['阴性背景可接受', '阳性对照有效', 'spot 未连片或过密不可计数', '复孔 CV 和异常孔已标记'],
      outputs: ['SFU 结果表', '质控结论', '可打印报告或导出数据'],
      productLinks: [
        { label: 'ELISpot 结果计算器', href: '/support?tab=calculators' },
        { label: 'ELISA 场景', href: '/scenes/elisa' },
      ],
    },
  ],
  decisionPoints: [
    { title: '检测细胞频率还是总浓度', description: '要知道“多少细胞有反应”选 ELISpot；要知道上清总量选 ELISA。', productLinks: [{ label: 'ELISA 场景', href: '/scenes/elisa' }] },
    { title: '是否需要 FluoroSpot', description: '同一样本需要同时检测 IFN-gamma、IL-2、TNF-alpha 等多指标时，可考虑 FluoroSpot。', productLinks: [{ label: '多指标检测', href: '/products/catalog?q=FluoroSpot' }] },
    { title: '细胞是否需要预富集', description: '抗原特异性细胞低丰度或样本背景复杂时，建议先做 untouched 分离或磁珠富集。', productLinks: [{ label: '免疫磁珠分选场景', href: '/scenes/magnetic-cell-separation' }] },
    { title: '孔位设计是否足够稳健', description: '应设置空白、阴性、阳性、刺激物和复孔，避免只凭单孔结果判断阳性。', productLinks: [{ label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' }] },
  ],
  difficulties: [
    {
      id: 'high-background',
      label: '阴性背景高',
      symptom: '未刺激孔 spot 多，背景扣除后阳性结果难以解释。',
      causes: ['细胞状态差或自发激活', '洗涤不足', '捕获/检测抗体浓度过高', '培养基或血清背景影响'],
      checks: ['检查细胞活率和冻融记录', '比较未刺激和空白孔', '复核抗体浓度和洗板条件', '确认培养体系和血清批次'],
      fixes: ['优化细胞处理和休整时间', '降低抗体浓度并加强洗涤', '更换低背景培养体系', '加入更多阴性对照'],
      productLinks: [{ label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' }, { label: 'ELISpot 相关产品', href: '/products/catalog?q=ELISpot' }],
      bundleHint: '建议补齐阴性对照、低背景培养材料、洗液和细胞状态质控材料。',
      inquiryNote: 'ELISpot 难点：阴性背景高。需要细胞状态、抗体浓度、洗板、培养体系和阴性对照建议。',
    },
    {
      id: 'weak-response',
      label: '阳性对照或刺激反应弱',
      symptom: '阳性对照 spot 少，抗原刺激孔无明显反应。',
      causes: ['细胞活率或功能状态差', '刺激物失效或浓度不合适', '每孔细胞数不足', '孵育时间或检测体系不匹配'],
      checks: ['复核细胞活率和计数', '确认阳性对照刺激物有效', '检查每孔细胞数和孵育时间', '核对捕获和检测抗体匹配'],
      fixes: ['提高细胞质量并优化铺板密度', '更换新鲜刺激物或肽库', '调整孵育时间', '使用已验证 ELISpot 试剂盒'],
      productLinks: [{ label: '刺激物 / 肽库', href: '/products/catalog?q=peptide%20pool' }, { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' }],
      bundleHint: '建议优先准备阳性对照刺激物、合适细胞密度梯度和已验证抗体对。',
      inquiryNote: 'ELISpot 难点：阳性对照或刺激反应弱。需要细胞状态、刺激物、铺板密度和试剂盒选择建议。',
    },
    {
      id: 'spot-counting',
      label: 'spot 连片或复孔差异大',
      symptom: 'spot 过密连片、大小不均，或复孔之间结果差异明显。',
      causes: ['细胞数过高', '显色时间过长', '洗板不均', '加样或铺板混匀不充分'],
      checks: ['比较不同细胞密度', '检查显色终止时间', '查看孔边缘效应', '复核加样和混匀流程'],
      fixes: ['降低每孔细胞数或刺激强度', '统一显色时间并及时终止', '优化洗板和加样一致性', '不可计数孔单独标记并重做'],
      productLinks: [{ label: 'ELISpot 板和耗材', href: '/products/catalog?q=ELISpot%20plate' }, { label: '低吸附耗材', href: '/products/catalog?q=low%20binding' }],
      bundleHint: '建议在预实验中设置细胞密度梯度、重复孔和统一显色条件。',
      inquiryNote: 'ELISpot 难点：spot 连片或复孔差异大。需要细胞密度、显色时间、洗板和孔位设计建议。',
    },
  ],
  productLinks: [
    { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
    { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
    { label: '样本制备', href: '/products/catalog?sub=样本制备' },
  ],
  protocols: [
    { label: 'ELISPOT 酶联免疫斑点检测指南', href: '/protocols/elispot', description: '从 PVDF 板活化包被、细胞刺激到显色与斑点计数的完整流程。' },
    { label: '免疫细胞分离与纯化指南', href: '/protocols/immune-cell-isolation', description: 'PBMC 与原代免疫细胞密度梯度分离参考。' },
    { label: 'ELISA 场景', href: '/scenes/elisa', description: '同类免疫检测中用于上清总量和标准曲线定量的路线。' },
    { label: '免疫磁珠分选场景', href: '/scenes/magnetic-cell-separation', description: 'ELISpot 前获得 untouched 目标细胞或降低背景细胞。' },
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: '用于检测细胞组成、活率和刺激后表型变化。' },
  ],
  analysisSoftware: [
    { label: 'ImmPort', href: 'https://www.immport.org/', description: 'NIH/NIAID 资助的免疫学公共数据共享平台，可查阅临床与基础免疫实验数据集（下载需注册）。', category: '免疫数据资源', licenseLabel: '公共数据' },
    { label: 'IEDB', href: 'https://www.iedb.org/', description: '免疫表位公共数据库；按物种、MHC 限制性与抗原来源检索经实验验证的 B/T 细胞表位数据。', category: '抗原和表位资源', licenseLabel: '公共数据库' },
    { label: 'IEDB Analysis Resource', href: 'https://tools.iedb.org/', description: '免疫表位预测与免疫原性在线分析套件，辅助设计 MHC 亲和力预测与多肽刺激方案。', category: '抗原和表位资源', licenseLabel: '免费在线工具' },
    { label: 'FlowRepository', href: 'http://flowrepository.org/', description: 'ISAC 公共流式 FCS 数据仓库；目前暂停新数据上传且 HTTPS 证书过期，存在访问不稳定情况。', category: '流式数据资源', licenseLabel: '公共数据', accessNote: '访问受限' },
  ],
  supportLinks: [
    { label: 'ELISA 场景', href: '/scenes/elisa', description: '区分上清总量定量和单细胞分泌频率检测。' },
    { label: '免疫磁珠分选场景', href: '/scenes/magnetic-cell-separation', description: 'ELISpot 前的细胞富集、去除和 untouched 分离。' },
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: 'ELISpot 前后细胞组成和表型验证。' },
  ],
  brands: ['Mabtech', 'Cellular Technology Limited', 'BD Biosciences', 'BioLegend', 'Thermo Fisher'],
  faqs: [
    { question: 'ELISpot 和 ELISA 怎么选？', answer: 'ELISpot 统计分泌细胞频率，ELISA 定量上清总浓度；免疫功能细胞频率优先选 ELISpot。' },
    { question: 'ELISpot 前需要磁珠分选吗？', answer: '不是所有样本都需要。低丰度目标细胞、背景复杂或功能亚群研究时，可先用 untouched 负选或富集策略。' },
    { question: '结果为什么要背景扣除？', answer: '未刺激孔代表自发分泌和背景信号，通常需要扣除后再计算 SFU、刺激指数和阳性判定。' },
  ],
  bundles: elispotBundles,
};

const crisprGeneEditingScene: SceneDefinition = {
  slug: 'crispr-gene-editing',
  title: 'CRISPR 基因编辑',
  eyebrow: '基因功能与编辑验证',
  summary: '设计 sgRNA，安排编辑递送、筛选富集、基因型鉴定和功能验证。',
  icon: Dna,
  accentClass: 'bg-cyan-50 text-cyan-700 border-cyan-100',
  overview: [
    { title: '实验用途', description: '用于基因敲除、敲入、碱基编辑、转录调控和功能筛选。' },
    { title: '设计核心', description: 'sgRNA 特异性、编辑方式、递送体系和验证路径共同决定项目成功率。' },
    { title: '实验重点', description: '载体或 RNP、转染/电转、药筛、单克隆和基因型鉴定需提前规划。' },
    { title: '数据分析', description: '结合测序、CRISPResso2、脱靶预测和功能读数判断编辑结果。' },
  ],
  workflow: [
    {
      title: '靶点与 sgRNA 设计',
      description: '明确编辑目标、转录本、外显子区域和 PAM 条件，优先设计多个候选 sgRNA。',
      checks: ['基因编号和转录本已确认', '编辑区域避开关键重复序列', '候选 sgRNA 脱靶风险已评估', '阳性/阴性对照已规划'],
      outputs: ['候选 sgRNA 列表', '脱靶预测记录', '引物和验证策略'],
      productLinks: [
        { label: 'CHOPCHOP', href: 'https://chopchop.cbu.uib.no/' },
        { label: 'CRISPOR', href: 'https://crispor.gi.ucsc.edu/' },
        { label: '引物设计资源', href: '/scenes/molecular-biology' },
      ],
    },
    {
      title: '构建、递送与筛选',
      description: '按细胞类型选择质粒、病毒、mRNA 或 RNP 递送方式，并设置筛选和富集条件。',
      checks: ['细胞状态和转染条件已验证', '筛选抗生素 kill curve 已完成', '递送对照和荧光/抗性标记明确', '低毒性操作窗口已记录'],
      outputs: ['编辑细胞群体', '筛选条件记录', '可复购递送材料清单'],
      productLinks: [
        { label: '转染试剂', href: '/products/catalog?q=transfection' },
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
    },
    {
      title: '基因型鉴定与克隆筛选',
      description: '通过 PCR、Sanger/amplicon 测序、限制性酶切或测序分析确认编辑效率和克隆基因型。',
      checks: ['验证引物覆盖编辑区域', '混池编辑效率已评估', '单克隆来源和传代记录完整', '可能的大片段缺失已纳入检查'],
      outputs: ['编辑效率结果', '单克隆基因型表', '后续扩增和冻存清单'],
      productLinks: [
        { label: 'PCR/qPCR 试剂', href: '/products/catalog?q=PCR' },
        { label: 'CRISPResso2', href: 'https://crispresso.pinellolab.org/submission' },
        { label: '分子生物学场景', href: '/scenes/molecular-biology' },
      ],
    },
    {
      title: '功能验证与风险控制',
      description: '结合 WB、qPCR、流式、表型或救援实验确认编辑造成的真实功能变化。',
      checks: ['蛋白或 RNA 层面验证已安排', '脱靶和克隆差异风险已评估', '救援或多 sgRNA 验证策略明确', '原始序列和分析参数可追溯'],
      outputs: ['功能验证数据', '风险排查记录', '论文或项目可复用方法表'],
      productLinks: [
        { label: 'Western Blot 场景', href: '/scenes/western-blot' },
        { label: '流式细胞术场景', href: '/scenes/flow-cytometry' },
        { label: 'Cas-OFFinder', href: 'http://www.rgenome.net/cas-offinder/' },
      ],
    },
  ],
  decisionPoints: [
    { title: '选择 KO、KI 还是调控', description: '敲除、敲入、CRISPRi/a 和碱基编辑对载体、筛选和验证要求不同。', productLinks: [{ label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' }] },
    { title: '递送方式如何确定', description: '难转染细胞优先评估电转、病毒或 RNP；普通细胞可先做质粒条件摸索。', productLinks: [{ label: '转染试剂', href: '/products/catalog?q=transfection' }] },
    { title: '是否需要单克隆', description: '机制研究通常需要单克隆；筛选或短期表型可先使用混池细胞评估。', productLinks: [{ label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' }] },
    { title: '如何降低脱靶风险', description: '使用多 sgRNA、脱靶预测、测序验证和救援实验提高结论可靠性。', productLinks: [{ label: 'Cas-OFFinder', href: 'http://www.rgenome.net/cas-offinder/' }] },
  ],
  difficulties: [
    {
      id: 'low-editing-efficiency',
      label: '编辑效率低',
      symptom: 'PCR 或测序显示 indel 比例低，药筛后阳性细胞不足。',
      causes: ['sgRNA 活性不足', '递送效率低', '细胞状态不佳', 'Cas 表达或 RNP 条件不合适'],
      checks: ['比较多个 sgRNA', '检查转染或电转效率', '复核细胞活率和 passage', '确认筛选强度和时间'],
      fixes: ['更换 sgRNA 或递送方式', '优化细胞密度和转染比例', '使用富集标记或药筛', '改用 RNP 或病毒递送'],
      productLinks: [{ label: '转染试剂', href: '/products/catalog?q=transfection' }, { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' }],
      bundleHint: '建议补齐多个 sgRNA、递送试剂、筛选材料和编辑效率检测工具。',
      inquiryNote: 'CRISPR 难点：编辑效率低。需要 sgRNA、转染/电转、筛选和测序验证建议。',
    },
    {
      id: 'clone-screening',
      label: '单克隆筛选困难',
      symptom: '单克隆生长慢、基因型复杂，或扩增后表型不稳定。',
      causes: ['单细胞压力大', '基因必需性影响增殖', '混合克隆未分离完全', '验证引物无法区分等位基因'],
      checks: ['复核克隆来源和孔记录', '检查细胞状态和培养条件', '设计多组鉴定引物', '保留混池对照'],
      fixes: ['优化单细胞铺板或流式分选', '增加克隆数量', '使用多位点 PCR 和测序', '必要时采用条件性编辑策略'],
      productLinks: [{ label: '流式细胞术场景', href: '/scenes/flow-cytometry' }, { label: 'PCR/qPCR 试剂', href: '/products/catalog?q=PCR' }],
      bundleHint: '建议准备单克隆培养耗材、PCR 鉴定试剂和冻存备份材料。',
      inquiryNote: 'CRISPR 难点：单克隆筛选困难。需要单克隆培养、PCR 鉴定和冻存策略建议。',
    },
    {
      id: 'off-target-risk',
      label: '脱靶或表型解释风险',
      symptom: '不同克隆表型不一致，或目标基因验证与功能读数不匹配。',
      causes: ['脱靶编辑', '克隆特异性适应', '补偿通路影响', '验证层级不足'],
      checks: ['比较多个 sgRNA 和多个克隆', '核对脱靶预测位点', '检查蛋白和 RNA 表达', '设置 rescue 或正交验证'],
      fixes: ['使用独立 sgRNA 重复验证', '增加救援实验', '测序关键脱靶位点', '结合 WB/qPCR/流式验证'],
      productLinks: [{ label: 'Western Blot 场景', href: '/scenes/western-blot' }, { label: '分子生物学场景', href: '/scenes/molecular-biology' }],
      bundleHint: '建议把功能验证抗体、qPCR 引物和脱靶位点测序纳入项目清单。',
      inquiryNote: 'CRISPR 难点：脱靶或表型解释风险。需要多 sgRNA、多克隆、rescue 和正交验证建议。',
    },
  ],
  productLinks: [
    { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
    { label: '转染试剂', href: '/products/catalog?q=transfection' },
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
    { label: 'PCR/qPCR 试剂', href: '/products/catalog?q=PCR' },
  ],
  protocols: [
    { label: '分子克隆与表达指南', href: '/protocols/molecular-cloning', description: '载体构建、转化、筛选和测序验证参考。' },
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: '引物设计、PCR/qPCR、克隆和表达验证资源。' },
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: '用于荧光富集、单克隆分选和功能读数。' },
  ],
  analysisSoftware: [
    { label: 'CHOPCHOP', href: 'https://chopchop.cbu.uib.no/', description: 'MIT 开源、广泛使用的基因编辑向导 RNA 在线设计工具，支持 Cas9/Cas12a 及多物种基因组敲除设计。', category: 'sgRNA 设计', licenseLabel: 'MIT' },
    { label: 'CRISPOR', href: 'https://crispor.gi.ucsc.edu/', description: '开源（GPL-3.0）CRISPR sgRNA 设计与特异性/脱靶评分平台，整合引物设计与多打分算法便于候选对比。', category: 'sgRNA 设计', licenseLabel: 'GPL-3.0' },
    { label: 'Cas-OFFinder', href: 'http://www.rgenome.net/cas-offinder/', description: '开源（BSD）全基因组错配与凸起潜在脱靶位点搜索工具；官网仅支持 HTTP 访问，亦可在本地离线运行。', category: '脱靶评估', licenseLabel: 'BSD', accessNote: '仅 HTTP' },
    { label: 'CRISPResso2', href: 'https://crispresso.pinellolab.org/submission', description: 'GPL-3.0 开源靶向深度测序 CRISPR 编辑定量工具，精准分析 NHEJ indel 比例、碱基编辑与 HDR 效率。', category: '编辑结果分析', licenseLabel: 'GPL-3.0' },
    { label: 'Addgene CRISPR Guide', href: 'https://www.addgene.org/guides/crispr/', description: '非营利质粒库 Addgene 整理的开放基因编辑实验手册，涵盖 Cas 酶选型、载体构建与递送策略参考。', category: '实验参考', licenseLabel: '开放参考' },
  ],
  supportLinks: [
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: 'PCR、克隆、引物和测序验证资源。' },
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: '蛋白层面验证目标基因编辑效果。' },
    { label: '联系我们', href: '/contact', description: '需要基因编辑材料清单或验证路径协助时可留言。' },
  ],
  brands: ['Addgene', 'Thermo Fisher', 'NEB', 'Promega', 'Takara'],
  faqs: [
    { question: 'CRISPR 项目最先确认什么？', answer: '先确认编辑目标、细胞类型、递送方式、筛选策略和验证层级。' },
    { question: '是否一定要做单克隆？', answer: '机制研究通常建议筛单克隆；初筛或短期表型可先用混池细胞评估。' },
    { question: '编辑结果如何判断可靠？', answer: '建议结合测序、蛋白/RNA 验证、多 sgRNA、多克隆和必要的 rescue 实验。' },
  ],
  bundles: crisprGeneEditingBundles,
};

const extracellularVesiclesScene: SceneDefinition = {
  slug: 'extracellular-vesicles',
  title: '细胞外囊泡研究',
  eyebrow: 'EV / 外泌体分离与表征',
  summary: '明确囊泡来源、完成分离富集，测定粒径浓度并验证 marker。',
  icon: Droplets,
  accentClass: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  overview: [
    { title: '实验用途', description: '研究细胞通讯、疾病标志物、药物递送或条件培养基中的 EV 信号。' },
    { title: '样本核心', description: '样本来源、前处理、富集方法和污染控制直接决定结果解释。' },
    { title: '验证重点', description: '建议同时记录粒径浓度、形态、蛋白 marker 和阴性污染指标。' },
    { title: '规范重点', description: '按照 EV-TRACK 和 MISEV 思路保留方法参数，提升可重复性。' },
  ],
  workflow: [
    {
      title: '样本来源与前处理',
      description: '明确细胞培养上清、血清、血浆、尿液或组织液来源，并控制采集和保存条件。',
      checks: ['样本来源和处理时间已记录', '培养体系已避免外源 EV 干扰', '离心、过滤和冻融次数可追溯', '低吸附耗材已准备'],
      outputs: ['可追溯样本记录', '前处理 SOP', '污染控制清单'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '低吸附耗材', href: '/products/catalog?q=low%20binding' },
      ],
    },
    {
      title: '分离富集与浓缩',
      description: '按样本量和用途选择差速离心、超速离心、沉淀、尺寸排阻或免疫捕获。',
      checks: ['分离方法与下游用途匹配', '蛋白/脂蛋白污染风险已评估', '回收率和纯度记录完整', '对照样本同步处理'],
      outputs: ['EV 富集样本', '分离参数记录', '可复购富集耗材清单'],
      productLinks: [
        { label: 'EV 富集相关产品', href: '/products/catalog?q=exosome' },
        { label: '过滤耗材', href: '/products/catalog?q=filter' },
      ],
    },
    {
      title: '表征与 marker 验证',
      description: '结合 NTA/纳米流式/TEM、WB、ELISA 或流式检测确认 EV 特征和污染水平。',
      checks: ['粒径和浓度数据已记录', '阳性 marker 和阴性 marker 已设置', '蛋白总量和颗粒数关系可解释', '图像或流式门控可追溯'],
      outputs: ['EV 表征报告', 'marker 验证结果', '质控结论'],
      productLinks: [
        { label: 'Western Blot 场景', href: '/scenes/western-blot' },
        { label: 'ELISA 场景', href: '/scenes/elisa' },
        { label: '流式细胞术场景', href: '/scenes/flow-cytometry' },
      ],
    },
    {
      title: '内容物与功能实验',
      description: '根据研究问题检测 miRNA、蛋白、细胞摄取、迁移、炎症或免疫调节等功能读数。',
      checks: ['输入量按颗粒数或蛋白量归一', '受体细胞状态一致', '摄取和功能对照明确', 'RNA/蛋白检测流程匹配 EV 样本'],
      outputs: ['功能实验结果', '归一化策略', '下游验证材料清单'],
      productLinks: [
        { label: '分子生物学场景', href: '/scenes/molecular-biology' },
        { label: '免疫荧光场景', href: '/scenes/immunofluorescence' },
      ],
    },
  ],
  decisionPoints: [
    { title: '样本类型决定分离方案', description: '培养上清和体液样本污染组成不同，应分别规划前处理和富集方法。', productLinks: [{ label: 'EV 富集相关产品', href: '/products/catalog?q=exosome' }] },
    { title: '纯度还是回收率优先', description: '功能实验常关注回收量，组学或机制验证更强调纯度和污染控制。', productLinks: [{ label: '过滤耗材', href: '/products/catalog?q=filter' }] },
    { title: '如何做 marker 组合', description: '建议设置阳性 EV marker、阴性污染 marker 和样本来源相关标志物。', productLinks: [{ label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' }] },
    { title: '结果如何规范记录', description: '记录样本来源、分离参数、粒径浓度、marker、归一化方式和数据版本。', productLinks: [{ label: 'EV-TRACK', href: 'https://evtrack.org/' }] },
  ],
  difficulties: [
    {
      id: 'low-yield',
      label: 'EV 回收量低',
      symptom: '粒子浓度低，蛋白量不足，无法完成后续验证或功能实验。',
      causes: ['起始样本量不足', '细胞状态或培养时间不合适', '富集方法回收率低', '冻融或转移损失'],
      checks: ['核对起始体积和细胞数量', '检查培养基和收集时间', '比较分离方法参数', '记录冻融和转移次数'],
      fixes: ['增加起始样本量', '优化收集时间窗', '减少转移和冻融', '改用更适合样本的富集方法'],
      productLinks: [{ label: '低吸附耗材', href: '/products/catalog?q=low%20binding' }, { label: 'EV 富集相关产品', href: '/products/catalog?q=exosome' }],
      bundleHint: '建议补齐低吸附耗材、富集试剂和样本处理记录模板。',
      inquiryNote: 'EV 难点：回收量低。需要样本量、培养条件、富集方法和低吸附耗材建议。',
    },
    {
      id: 'contamination',
      label: '污染或纯度不足',
      symptom: '蛋白污染高，脂蛋白或培养基成分干扰，下游组学结果难解释。',
      causes: ['前处理不足', '分离方法选择不当', '血清或体液污染复杂', '阴性 marker 未检测'],
      checks: ['检查过滤和预清步骤', '评估蛋白/颗粒比', '设置阴性污染 marker', '比较 SEC、超速或免疫捕获方案'],
      fixes: ['增加预清和过滤', '改进分离组合策略', '加入阴性 marker 验证', '按用途选择纯度更高方法'],
      productLinks: [{ label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' }, { label: '过滤耗材', href: '/products/catalog?q=filter' }],
      bundleHint: '建议将 marker 抗体、过滤耗材和纯度验证纳入进阶组合。',
      inquiryNote: 'EV 难点：污染或纯度不足。需要预处理、分离组合、阴性 marker 和纯度验证建议。',
    },
    {
      id: 'functional-variation',
      label: '功能实验波动大',
      symptom: '受体细胞反应不稳定，不同批次 EV 功能读数差异明显。',
      causes: ['EV 输入量归一不一致', '受体细胞状态差异', 'EV 批次和保存条件不同', '污染物参与功能读数'],
      checks: ['统一颗粒数或蛋白量归一', '记录受体细胞 passage', '核对 EV 保存和冻融', '设置去 EV 上清和载体对照'],
      fixes: ['统一归一化策略', '使用同批受体细胞', '设置桥接批次', '增加 marker 和污染验证'],
      productLinks: [{ label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' }, { label: '分子生物学场景', href: '/scenes/molecular-biology' }],
      bundleHint: '建议补充归一化质控、受体细胞读数和桥接样本材料。',
      inquiryNote: 'EV 难点：功能实验波动大。需要归一化、受体细胞状态、桥接批次和对照建议。',
    },
  ],
  productLinks: [
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
    { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
    { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
    { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
  ],
  protocols: [
    { label: '外泌体超速离心分离与鉴定指南', href: '/protocols/exosome-isolation', description: '差速离心与超离富集、粒径与电镜质控及标志蛋白验证。' },
    { label: 'Western Blot 实验指南', href: '/protocols/western-blot', description: 'EV 阳性/阴性标志物蛋白免疫印迹验证步骤。' },
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: 'EV marker 和污染 marker 的蛋白验证参考。' },
    { label: 'ELISA 场景', href: '/scenes/elisa', description: '特定蛋白或细胞因子定量检测参考。' },
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: 'EV RNA、miRNA 和 qPCR 验证资源。' },
  ],
  analysisSoftware: [
    { label: 'EV-TRACK', href: 'https://evtrack.org/', description: '细胞外囊泡实验参数透明度与报告规范知识库，用于记录分离方法、质控指标与评估 EV-METRIC 得分。', category: 'EV 规范与记录', licenseLabel: '公共规范库' },
    { label: 'MISEV Guidelines', href: 'https://www.isev.org/misev', description: '国际细胞外囊泡研究学会（ISEV）发布的 EV 最低研究与表征指南（含 MISEV2023 最新共识规范）。', category: 'EV 规范与记录', licenseLabel: '学术规范' },
    { label: 'ExoCarta', href: 'https://www.exocarta.org/', description: '经典外泌体蛋白、RNA 与脂质分子人工审编数据库；网页含浏览器人机校验，若遇拦截请直连浏览。', category: 'EV 数据库', licenseLabel: '公共数据库' },
    { label: 'Vesiclepedia', href: 'https://microvesicles.org/', description: '收录细胞外囊泡多组学蛋白、脂质及核酸分子目录的公共社区数据库，便于排查常见 EV 标志蛋白。', category: 'EV 数据库', licenseLabel: '公共数据库' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源科研图像处理套件，适合负染电镜（TEM）粒径统计、共定位及纳米粒子荧光摄取分析。', category: '图像分析', licenseLabel: 'GPL-2.0' },
  ],
  supportLinks: [
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: 'EV marker、阴性 marker 和蛋白定量验证。' },
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: '纳米流式或 bead-based EV 检测的门控思路参考。' },
    { label: '联系我们', href: '/contact', description: '需要 EV 分离或表征材料清单协助时可留言。' },
  ],
  brands: ['System Biosciences', 'Thermo Fisher', 'Abcam', 'BioLegend', 'Cell Signaling Technology'],
  faqs: [
    { question: 'EV 项目最先确认什么？', answer: '先确认样本来源、起始体积、分离方式、下游用途和表征指标。' },
    { question: '外泌体和 EV 能否混用？', answer: '建议优先使用细胞外囊泡/EV 表述，并根据分离和表征结果谨慎描述亚型。' },
    { question: '是否只做一个 marker 就够？', answer: '不建议。通常需要阳性 marker、阴性污染 marker、粒径浓度和形态或功能读数共同支持。' },
  ],
  bundles: extracellularVesiclesBundles,
};

const proteomicsMassSpecScene: SceneDefinition = {
  slug: 'proteomics-mass-spec',
  title: '蛋白组学与质谱分析',
  eyebrow: '蛋白组、修饰组与靶向验证',
  summary: '准备样本，完成酶解、标记、LC-MS 数据分析和候选蛋白验证。',
  icon: BarChart3,
  accentClass: 'bg-blue-50 text-blue-700 border-blue-100',
  overview: [
    { title: '实验用途', description: '用于差异蛋白筛选、通路分析、翻译后修饰研究和靶向质谱验证。' },
    { title: '样本核心', description: '蛋白提取、定量、去污、酶解效率和批次设计决定数据质量。' },
    { title: '实验重点', description: '控制样本随机化、质控标准、缺失值、标记策略和修饰富集条件。' },
    { title: '数据分析', description: '结合 PRIDE、UniProt、MaxQuant、FragPipe 和 Skyline 完成鉴定与验证。' },
  ],
  workflow: [
    {
      title: '样本设计与蛋白提取',
      description: '明确分组、重复、样本量和裂解体系，避免去垢剂、盐和核酸干扰质谱。',
      checks: ['分组和生物学重复明确', '裂解液兼容质谱', '蛋白量和浓度满足要求', '样本随机化和批次记录完整'],
      outputs: ['蛋白样本', '分组设计表', '裂解和定量记录'],
      productLinks: [
        { label: '裂解液', href: '/products/catalog?sub=裂解液' },
        { label: 'BCA 定量试剂', href: '/products/catalog?q=BCA' },
      ],
    },
    {
      title: '还原烷基化、酶解与脱盐',
      description: '按样本类型完成还原、烷基化、酶解、肽段清理和 LC-MS 上机前质控。',
      checks: ['还原烷基化条件稳定', '酶解比例和时间记录完整', '肽段脱盐和回收率可接受', '质控样本已加入'],
      outputs: ['合格肽段样本', '酶解和脱盐记录', '上机前质控信息'],
      productLinks: [
        { label: '胰蛋白酶相关产品', href: '/products/catalog?q=trypsin' },
        { label: '肽段脱盐耗材', href: '/products/catalog?q=desalting' },
      ],
    },
    {
      title: '数据检索与定量分析',
      description: '使用开放工具或平台流程完成谱图检索、FDR 控制、定量矩阵和差异分析。',
      checks: ['数据库版本和物种明确', 'FDR 阈值和缺失值策略记录完整', '批次效应和质控样本已检查', '候选蛋白筛选标准透明'],
      outputs: ['蛋白鉴定表', '差异蛋白清单', '通路和候选验证列表'],
      productLinks: [
        { label: 'PRIDE Archive', href: 'https://www.ebi.ac.uk/pride/' },
        { label: 'UniProt', href: 'https://www.uniprot.org/' },
      ],
    },
    {
      title: '候选蛋白与修饰验证',
      description: '通过 WB、ELISA、PRM/SRM、免疫荧光或功能实验验证关键候选蛋白。',
      checks: ['候选蛋白抗体验证信息明确', '验证样本与发现队列区分', '修饰位点和总蛋白同时考虑', '靶向质谱转itions可追溯'],
      outputs: ['验证结果', '候选蛋白证据链', '后续机制实验清单'],
      productLinks: [
        { label: 'Western Blot 场景', href: '/scenes/western-blot' },
        { label: 'ELISA 场景', href: '/scenes/elisa' },
        { label: 'Skyline', href: 'https://skyline.ms/project/home/software/Skyline/begin.view' },
      ],
    },
  ],
  decisionPoints: [
    { title: '非标记还是标记定量', description: 'Label-free 更灵活，TMT/iTRAQ 更适合多样本批量比较，但对设计和批次要求更高。', productLinks: [{ label: '蛋白定量相关产品', href: '/products/catalog?q=BCA' }] },
    { title: '是否做修饰组', description: '磷酸化、泛素化等修饰组需要富集材料、更多起始量和对应验证路径。', productLinks: [{ label: '磷酸化抗体', href: '/products/catalog?sub=磷酸化抗体&application=WB' }] },
    { title: '候选蛋白如何验证', description: '建议结合 WB、ELISA、PRM/SRM 或功能实验，避免只停留在发现阶段。', productLinks: [{ label: 'Western Blot 场景', href: '/scenes/western-blot' }] },
    { title: '数据如何归档复用', description: '保留原始谱图、数据库版本、搜索参数、定量矩阵和公共归档编号。', productLinks: [{ label: 'PRIDE Archive', href: 'https://www.ebi.ac.uk/pride/' }] },
  ],
  difficulties: [
    {
      id: 'poor-digestion',
      label: '酶解或上机质量差',
      symptom: '鉴定数量低，漏切比例高，肽段分布异常或质控样本波动大。',
      causes: ['样本污染或盐分高', '蛋白沉淀/去污不充分', '酶解条件不稳定', '肽段回收损失'],
      checks: ['检查裂解体系兼容性', '复核蛋白定量和去污步骤', '查看酶解比例和时间', '评估脱盐回收率'],
      fixes: ['优化样本清理', '统一还原烷基化和酶解条件', '加入质控标准品', '减少低吸附损失'],
      productLinks: [{ label: 'BCA 定量试剂', href: '/products/catalog?q=BCA' }, { label: '肽段脱盐耗材', href: '/products/catalog?q=desalting' }],
      bundleHint: '建议补齐质谱兼容裂解、定量、酶解、脱盐和质控标准品。',
      inquiryNote: '蛋白组学难点：酶解或上机质量差。需要裂解、去污、酶解、脱盐和质控建议。',
    },
    {
      id: 'batch-effect',
      label: '批次效应明显',
      symptom: '样本主要按上机批次或制备批次聚类，生物学差异被掩盖。',
      causes: ['样本随机化不足', '制备时间不一致', '标记批次差异', '质控样本缺失'],
      checks: ['核对样本随机化表', '查看 QC 样本稳定性', '检查缺失值和归一化策略', '比较批次内外变异'],
      fixes: ['重新规划随机化和桥接 QC', '统一制备流程', '采用合适归一化和批次校正', '保留完整元数据'],
      productLinks: [{ label: '低吸附耗材', href: '/products/catalog?q=low%20binding' }, { label: 'PRIDE Archive', href: 'https://www.ebi.ac.uk/pride/' }],
      bundleHint: '建议在项目开始前建立随机化、QC 和元数据记录表。',
      inquiryNote: '蛋白组学难点：批次效应明显。需要随机化、QC、归一化和元数据记录建议。',
    },
    {
      id: 'validation-gap',
      label: '候选蛋白验证困难',
      symptom: '质谱候选蛋白在 WB、ELISA 或功能实验中难以复现。',
      causes: ['抗体特异性不足', '样本队列差异', '肽段与蛋白水平不一致', '修饰位点和总蛋白混淆'],
      checks: ['核对候选肽段唯一性', '检查抗体验证信息', '区分总蛋白和修饰蛋白', '设置独立验证样本'],
      fixes: ['更换验证抗体或检测方法', '使用 PRM/SRM 靶向验证', '增加独立样本队列', '结合功能实验解释'],
      productLinks: [{ label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' }, { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' }],
      bundleHint: '建议将候选蛋白抗体、ELISA 或靶向质谱验证纳入后续清单。',
      inquiryNote: '蛋白组学难点：候选蛋白验证困难。需要抗体验证、独立样本和 PRM/SRM 验证建议。',
    },
  ],
  productLinks: [
    { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
    { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
    { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
    { label: '蛋白定量相关产品', href: '/products/catalog?q=BCA' },
  ],
  protocols: [
    { label: '邻近标记技术（TurboID / BioID）指南', href: '/protocols/turboid-proximity-labeling', description: '活细胞生物素标记弱瞬时互作蛋白组与链霉亲和素富集步骤。' },
    { label: '免疫共沉淀（Co-IP）实验指南', href: '/protocols/coip', description: '温和裂解富集蛋白复合物，衔接质谱鉴定与 WB 验证。' },
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: '候选蛋白和修饰位点验证参考。' },
    { label: 'ELISA 场景', href: '/scenes/elisa', description: '候选分泌蛋白或细胞因子定量验证参考。' },
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: '候选基因 qPCR 和下游机制验证资源。' },
  ],
  analysisSoftware: [
    { label: 'PRIDE Archive', href: 'https://www.ebi.ac.uk/pride/', description: 'EMBL-EBI 公共质谱蛋白质组学原始与检索数据归档库，支持按物种、疾病与修饰检索公开研究。', category: '公共数据归档', licenseLabel: 'CC0 / 公共归档' },
    { label: 'ProteomeXchange', href: 'https://www.proteomexchange.org/', description: '国际蛋白质组学数据交换联盟统一检索引擎，聚合 PRIDE、MassIVE、jPOST 与 iProX 等公共仓数据。', category: '公共数据归档', licenseLabel: '公共联盟' },
    { label: 'UniProt', href: 'https://www.uniprot.org/', description: 'CC BY 4.0 权威蛋白质序列、结构域与功能注释数据库，是质谱搜库 FASTA 建库标准参考来源。', category: '蛋白数据库', licenseLabel: 'CC BY 4.0' },
    { label: 'MaxQuant', href: 'https://maxquant.org/', description: '免费学术闭源的高分辨率定量蛋白质组学软件（含 Andromeda 与 LFQ/TMT 定量，需官方邮件注册下载）。', category: '质谱数据分析', licenseLabel: '学术免费闭源' },
    { label: 'FragPipe', href: 'https://fragpipe.nesvilab.org/', description: '学术免费开源前端与 MSFragger 极速搜库流程，支持开放式修饰搜库、LFQ、TMT 与 DIA-NN 串联定量。', category: '质谱数据分析', licenseLabel: '学术开源' },
    { label: 'OpenMS', href: 'https://openms.de/', description: 'BSD-3 开源高通量 LC-MS 数据处理库与工作流平台，覆盖肽段鉴定、保留时间对齐及代谢组特征定量。', category: '质谱数据分析', licenseLabel: 'BSD-3' },
    { label: 'AlphaDIA', href: 'https://github.com/MannLabs/alphadia', description: 'Apache-2.0 开源非标定量（DIA）蛋白质组深度学习检索框架，支持高速谱库或无库端到端定量。', category: '质谱数据分析', licenseLabel: 'Apache-2.0' },
    { label: 'MZmine', href: 'https://mzio.io/mzmine/', description: 'MIT 开源跨平台 LC-MS/GC-MS 峰提取与非靶向代谢组学桌面分析平台，支持分子网络与脂质注释。', category: '代谢组与质谱分析', licenseLabel: 'MIT' },
    { label: 'Skyline', href: 'https://skyline.ms/project/home/software/Skyline/begin.view', description: 'Apache-2.0 开源靶向质谱方法开发与色谱峰手工质控桌面软件，广泛应用于 PRM/SRM 与 DIA 验证。', category: '靶向质谱验证', licenseLabel: 'Apache-2.0' },
  ],
  supportLinks: [
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: '候选蛋白和修饰位点验证。' },
    { label: 'ELISA 场景', href: '/scenes/elisa', description: '候选分泌蛋白或细胞因子定量验证。' },
    { label: '联系我们', href: '/contact', description: '需要蛋白组验证材料清单协助时可留言。' },
  ],
  brands: ['Thermo Fisher', 'Cytiva', 'Promega', 'Cell Signaling Technology', 'Sigma-Aldrich'],
  faqs: [
    { question: '蛋白组学项目最先确认什么？', answer: '先确认样本类型、分组重复、起始蛋白量、定量策略和后续验证方式。' },
    { question: '发现结果是否必须验证？', answer: '建议验证关键候选蛋白，尤其是用于机制解释或论文核心结论的差异蛋白。' },
    { question: '修饰组和普通蛋白组有什么不同？', answer: '修饰组通常需要更多起始量、富集步骤、位点级解释和总蛋白对照验证。' },
  ],
  bundles: proteomicsMassSpecBundles,
};

const smallAnimalImagingScene: SceneDefinition = {
  slug: 'small-animal-imaging',
  title: '啮齿类体内实验与活体成像',
  eyebrow: '大小鼠给药、疾病模型与活体成像',
  summary: '围绕大小鼠给药、荷瘤与疾病模型，联动探针给药、麻醉监测、活体成像与定量分析。',
  icon: Microscope,
  accentClass: 'bg-sky-50 text-sky-700 border-sky-100',
  overview: [
    { title: '实验用途', description: '用于肿瘤负荷、感染进展、炎症反应、药效评价、器官分布和组织结构观察。' },
    { title: '动物准备', description: '品系、体重、建模方式、给药路线、麻醉保温和伦理记录需要在实验前统一。' },
    { title: '成像方式', description: '常见路线包括生物发光、荧光、PET/SPECT、Micro-CT、MRI、超声和光声。' },
    { title: '数据分析', description: '按固定时间点、采集参数、ROI 规则和背景扣除方式整理可比较数据。' },
  ],
  workflow: [
    {
      title: '实验设计与动物模型确认',
      description: '明确研究问题、动物模型、分组随机化、成像时间点和伦理审批要求。',
      checks: ['动物品系、性别、周龄和体重范围明确', '模型建立与分组标准一致', '成像时间点和终点标准已记录', '伦理审批和动物状态评分表已准备'],
      outputs: ['动物实验设计表', '分组和随机化记录', '成像时间表'],
      productLinks: [
        { label: '动物固定和记录耗材', href: '/products/catalog?q=animal%20holder' },
        { label: '实验支持', href: '/support' },
      ],
    },
    {
      title: '探针、底物或造影剂给药',
      description: '按成像模态准备 D-Luciferin、荧光探针、放射性示踪剂或 MRI/CT 造影剂。',
      checks: ['探针与模型和检测窗口匹配', '给药剂量、路线和采集间隔明确', '阳性和阴性对照已设置', '避光、半衰期和安全防护要求已确认'],
      outputs: ['给药记录', '探针或造影剂清单', '对照设置'],
      productLinks: [
        { label: '活体成像底物和探针', href: '/products/catalog?q=luciferin%20imaging' },
        { label: '注射给药耗材', href: '/products/catalog?q=注射器%20灌胃针' },
      ],
    },
    {
      title: '麻醉、保温与图像采集',
      description: '控制麻醉深度、体温、体位、曝光或扫描参数，保证批次之间数据可比。',
      checks: ['麻醉浓度和诱导时间已记录', '保温垫和体温监测可用', '动物体位和固定方式一致', '曝光、滤光片或扫描参数固定'],
      outputs: ['原始图像或扫描数据', '采集参数记录', '动物状态记录'],
      productLinks: [
        { label: '小动物麻醉与保温', href: '/products/catalog?q=小动物%20麻醉' },
        { label: '生理监测耗材', href: '/products/catalog?q=animal%20monitor' },
      ],
    },
    {
      title: 'ROI 定量、离体器官和数据归档',
      description: '统一 ROI、背景扣除和归一化方式，必要时结合离体器官成像或组织学验证。',
      checks: ['ROI 标注规则固定', '背景和曝光范围可追溯', '离体器官取材顺序一致', '原始数据、定量表和软件版本已归档'],
      outputs: ['定量结果表', 'ROI 标注文件', '验证实验清单'],
      productLinks: [
        { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/' },
        { label: '免疫荧光场景', href: '/scenes/immunofluorescence' },
        { label: 'IHC 场景', href: '/scenes/ihc' },
      ],
    },
  ],
  decisionPoints: [
    { title: '研究问题决定成像模态', description: '肿瘤负荷和转染报告常用生物发光；结构观察常用 Micro-CT 或 MRI；代谢和受体分布常用 PET/SPECT。', productLinks: [{ label: '活体成像底物和探针', href: '/products/catalog?q=animal%20imaging%20probe' }] },
    { title: '探针是否匹配模型', description: '确认探针靶点、给药路线、检测窗口、组织穿透深度和背景来源，再安排采集时间。', productLinks: [{ label: '荧光与发光试剂', href: '/products/catalog?q=fluorescent%20probe' }] },
    { title: '动物状态与伦理要求', description: '麻醉、保温、镇痛、终点标准和复苏观察会影响动物福利，也会影响图像稳定性。', productLinks: [{ label: '小动物麻醉与保温', href: '/products/catalog?q=小动物%20麻醉' }] },
    { title: '数据是否可定量比较', description: '采集参数、ROI 规则、背景扣除和归一化方式应在实验开始前固定。', productLinks: [{ label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/' }] },
  ],
  difficulties: [
    {
      id: 'weak-signal',
      label: '成像信号偏弱',
      symptom: '目标区域信号低，组间差异难以区分，或同一模型批次信号波动大。',
      causes: ['模型负荷不足或表达不稳定', '探针剂量或采集时间点不合适', '组织穿透深度超过模态能力', '麻醉和体温造成生理状态波动'],
      checks: ['核对模型建立时间和负荷', '检查探针批次、剂量和给药路线', '复核采集窗口和曝光参数', '保留体温和麻醉记录'],
      fixes: ['重新优化采集时间点', '增加阳性对照或离体器官验证', '调整探针剂量或给药路线', '统一麻醉、保温和体位'],
      productLinks: [
        { label: '活体成像探针', href: '/products/catalog?q=animal%20imaging%20probe' },
        { label: '小动物保温材料', href: '/products/catalog?q=animal%20warming' },
      ],
      bundleHint: '建议优先补齐探针阳性对照、保温材料和采集参数记录表。',
      inquiryNote: '小动物成像难点：信号偏弱。需要模型负荷、探针剂量、给药路线、采集窗口和麻醉保温记录。',
    },
    {
      id: 'high-background',
      label: '背景信号偏高',
      symptom: '非目标组织、皮毛或给药部位信号明显，影响 ROI 定量。',
      causes: ['皮毛或组织自发荧光强', '探针清除不足', '给药外漏或污染', '曝光或滤光片设置不合适'],
      checks: ['设置未给药和空白动物对照', '检查脱毛和皮肤准备', '核对给药外漏和污染记录', '比较不同滤光片和曝光参数'],
      fixes: ['优化脱毛和清洁流程', '延长或调整采集时间窗', '改进给药操作', '更换通道或探针组合'],
      productLinks: [
        { label: '脱毛和皮肤准备耗材', href: '/products/catalog?q=depilatory%20animal' },
        { label: '荧光光谱工具', href: '/support?tab=spectra' },
      ],
      bundleHint: '建议补充脱毛耗材、空白对照和单通道参数测试。',
      inquiryNote: '小动物成像难点：背景偏高。需要未给药对照、脱毛记录、给药状态、滤光片和曝光参数。',
    },
    {
      id: 'animal-instability',
      label: '麻醉或动物状态不稳定',
      symptom: '采集中动物呼吸、体位或体温波动，导致图像模糊、参数不可比或复苏异常。',
      causes: ['麻醉浓度或诱导时间变化', '保温不足', '固定方式不一致', '动物体重和健康状态差异大'],
      checks: ['记录诱导和维持麻醉参数', '监测体温和呼吸', '核对体位固定方式', '检查动物体重、评分和复苏状态'],
      fixes: ['统一麻醉流程', '加入保温和生理监测', '使用适配体型的固定器', '按动物状态调整采集顺序'],
      productLinks: [
        { label: '小动物麻醉系统', href: '/products/catalog?q=animal%20anesthesia' },
        { label: '动物固定器', href: '/products/catalog?q=animal%20restrainer' },
      ],
      bundleHint: '建议将麻醉系统、保温垫、体温探头、固定器和状态评分表纳入基础清单。',
      inquiryNote: '小动物成像难点：麻醉或动物状态不稳定。需要麻醉浓度、体温、固定方式、体重和复苏记录。',
    },
  ],
  productLinks: [
    { label: '小动物麻醉与保温', href: '/products/catalog?q=小动物%20麻醉' },
    { label: '活体成像底物和探针', href: '/products/catalog?q=luciferin%20imaging' },
    { label: '注射给药耗材', href: '/products/catalog?q=注射器%20灌胃针' },
    { label: '成像与显微耗材', href: '/products/catalog?sub=显微镜与成像耗材' },
  ],
  protocols: [
    { label: '大小鼠常用给药技术规程', href: '/protocols/rodent-dosing-routes', description: '覆盖腹腔 IP、尾静脉 IV、灌胃 PO 与皮下 SC 的操作与安全剂量。' },
    { label: '小鼠皮下荷瘤与终点采样指南', href: '/protocols/rodent-tumor-xenograft-syngeneic', description: 'CDX / 同源肿瘤接种、游标卡尺量瘤、体积计算与终点取材。' },
    { label: '免疫荧光场景', href: '/scenes/immunofluorescence', description: '离体组织验证、荧光通道和图像分析参考。' },
    { label: '空间生物学场景', href: '/scenes/spatial-biology', description: '组织切片、空间标记和图像配准参考。' },
  ],
  analysisSoftware: [
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源科研图像处理套件，适合活体生物发光 ROI 荧光强度定量、背景扣除与批处理。', category: '图像定量', licenseLabel: 'GPL-2.0' },
    { label: '3D Slicer', href: 'https://slicer.org/', description: 'BSD 兼容许可的开源三维医学与小动物影像工作平台，支持 Micro-CT、MRI 与 PET 配准及三维分割。', category: '三维影像', licenseLabel: 'BSD 兼容' },
    { label: 'ITK-SNAP', href: 'https://www.itksnap.org/', description: 'GPL-3.0 开源三维医学体数据半自动分割工具，适合结构影像器官 ROI 精确勾画与体积测定。', category: '三维影像', licenseLabel: 'GPL-3.0' },
    { label: 'napari', href: 'https://napari.org/', description: 'BSD-3 开源 Python 多维图像浏览器，适合离体透明化切片、荧光断层与多通道大图像巡检。', category: '图像分析', licenseLabel: 'BSD-3' },
    { label: 'QuPath', href: 'https://qupath.github.io/', description: 'GPL-3.0 开源数字病理图像分析软件，可用于离体组织验证切片 ROI 与阳性细胞密度统计。', category: '组织图像', licenseLabel: 'GPL-3.0' },
  ],
  supportLinks: [
    { label: '免疫荧光场景', href: '/scenes/immunofluorescence', description: '离体组织荧光验证、通道规划和封片成像。' },
    { label: '空间生物学场景', href: '/scenes/spatial-biology', description: '组织切片、多重标记和空间图像分析。' },
    { label: '联系我们', href: '/contact', description: '需要小动物成像材料清单或厂家选型协助时可留言。' },
  ],
  brands: ['Pancentry', 'RWD', 'Kent Scientific', 'Revvity IVIS', 'Bruker', 'FUJIFILM VisualSonics', 'MILabs'],
  faqs: [
    { question: '第一次做小动物成像先确认什么？', answer: '先确认研究问题、动物模型、成像模态、探针或造影剂、给药路线、采集时间点和伦理要求。' },
    { question: '生物发光和荧光怎么选？', answer: '生物发光背景低，适合报告基因和肿瘤负荷；荧光可选探针多，但需要更重视组织自发荧光和穿透深度。' },
    { question: '成像前为什么要控制麻醉和体温？', answer: '麻醉深度和体温会影响循环、代谢、呼吸和体位稳定性，进而影响信号强度和组间可比性。' },
  ],
  bundles: smallAnimalImagingBundles,
};

const viralDeliveryLnpBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '慢病毒/rAAV 实验室小试包装启动包',
      summary: '适合首次开展 293T 包装与初步感染滴度摸底的团队，补齐无内毒素抽提、转染、除菌过滤与基础安全防护。',
      required: ['低代次 HEK293T 配套 DMEM 与血清', '无内毒素（Endo-free）质粒中/大提试剂盒', 'PEI 或脂质体高效转染试剂', '0.45 μm 低蛋白吸附注射器过滤器（慢病毒）', '无菌滤芯吸头与生物安全废弃消毒耗材'],
      recommended: ['Polybrene 助转染试剂', 'GFP 阳性报告对照质粒', 'PEG8000 慢病毒浓缩试剂（或超滤管）', '滴度验证用 qPCR 试剂或流式管'],
      upgrades: ['rAAV ITR 校准用标准质粒参考品', '支原体快速检测试剂盒（包装株入库必检）'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
      ],
      inquiryNote: '病毒递送新手初购：无内毒素大提、293T 培养基、PEI/脂质体转染试剂、0.45 μm 低蛋白滤器、Polybrene 与安全废弃耗材。',
    },
    repeat: {
      title: '常规病毒包装与细胞感染耗材补货',
      summary: '适合已打通包装流程后的高频批次生产，仅补质粒抽提、转染试剂、过滤浓缩与培养皿耗材。',
      required: ['同品牌转染试剂与无血清减量培养基', '0.45 μm 低蛋白吸附针头/瓶顶滤器', '无菌细胞培养皿（10 cm / 15 cm）', 'PEG8000 或 100 kDa 超滤浓缩管'],
      recommended: ['无内毒素大提消耗柱补充', 'Polybrene 与基础 DMEM/FBS', '病毒分装用外旋冻存管与利器盒'],
      upgrades: ['大规格转染试剂降本装', '无菌瓶顶过滤器整箱采购'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
      ],
      inquiryNote: '病毒递送新手复购：转染试剂、0.45 μm 滤器、10/15 cm 培养皿、超滤浓缩管与冻存管。',
    },
  },
  intermediate: {
    first: {
      title: 'rAAV 碘克沙醇纯化与精准功能滴度方案',
      summary: '适合需要高纯度动物注射级 rAAV 或精确测定慢病毒 TU/mL、Ad5 TCID50 的团队，重点配置梯度纯化与核酸酶消化。',
      required: ['Benzonase 全能核酸酶（去除游离质粒 DNA）', '碘克沙醇（OptiPrep）梯度离心介质', '耐高压超离封口管与 100 kDa 超滤换液管', 'ITR 专用 qPCR / 探针法定量预混液', '无菌 0.22 μm 低吸附除菌过滤器（rAAV）'],
      recommended: ['DNase I 与 Proteinase K（提取衣壳基因组）', '含 0.001% Pluronic F-68 的 DPBS 稀释缓冲液', '低蛋白吸附微量离心管（防 rAAV 贴壁损失）', '慢病毒 p24 ELISA 物理滴度检测试剂盒'],
      upgrades: ['假病毒中和抗体（pVNT50）荧光素酶检测试剂', '氯化铯（CsCl）高纯腺病毒扩增耗材'],
      productLinks: [
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
      ],
      inquiryNote: '病毒递送进阶初购：Benzonase、碘克沙醇、超离封口管、ITR 探针 qPCR、Pluronic F-68 与 p24 ELISA 盒。',
    },
    repeat: {
      title: 'rAAV / 慢病毒纯化与滴度质控复购',
      summary: '适合多批次靶标病毒制备，保持核酸酶、梯度介质、定量预混液与低吸附防贴壁耗材规格统一。',
      required: ['Benzonase 与 Proteinase K 补充', '碘克沙醇介质与超滤换液管（100 kDa）', '探针法 qPCR Mix 与 96 孔光学反应板', '低吸附冻存管与 0.22 μm 低蛋白滤器'],
      recommended: ['含 Pluronic F-68 配制用 DPBS', 'p24 或荧光素酶报告底物补充', '无菌血清移液管与吸头整箱'],
      upgrades: ['批量碘克沙醇与超滤管锁批', 'qPCR 预混液大包装'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
      ],
      inquiryNote: '病毒递送进阶复购：Benzonase、碘克沙醇、100 kDa 超滤管、qPCR 预混液与低吸附冻存管。',
    },
  },
  expert: {
    first: {
      title: 'IVT 修饰 mRNA 合成与 LNP 微流控包封平台',
      summary: '面向 mRNA 疫苗、基因替代与体内 CRISPR 编辑递送，打通加帽修饰 IVT、dsRNA 去除、LNP 组装及 RiboGreen 包封率质控。',
      required: ['T7 RNA 聚合酶与共转录加帽类似物（CleanCap 类）', '修饰核苷酸（N1-甲基假尿苷 N1-Me-pUTP）', 'DNase I、焦磷酸酶与重组 RNase 抑制剂', 'dsRNA 去除用纤维素纯化柱/试剂及 J2 检测抗体', 'RiboGreen RNA 包封率定量荧光试剂盒'],
      recommended: ['无水乙醇与酸性柠檬酸/乙酸钠缓冲液（LNP 水相/油相）', '透析卡或 30/100 kDa 超滤换液管', 'RNase-free 黑底 96 孔板（RiboGreen 读板）', '动态光散射（DLS）粒径检测一次性微量比色皿'],
      upgrades: ['阳离子/可电离脂质组合（MC3/ALC-0315/SM-102 科研参考）', '内毒素定量（LAL）鲎试剂检测体系'],
      productLinks: [
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
      ],
      inquiryNote: 'LNP/mRNA 专家初购：T7 聚合酶、加帽类似物、N1-Me-pUTP、J2 抗 dsRNA 抗体、RiboGreen 定量与超滤换液/DLS 比色皿。',
    },
    repeat: {
      title: '核酸递送与 mRNA-LNP 连续生产补货',
      summary: '适合平台化 mRNA 合成与 LNP 配方筛选迭代，确保无核酸酶环境、酶批号与荧光定量试剂稳定供应。',
      required: ['高规格 RNase-free 水、缓冲液与滤芯吸头', 'T7 IVT 酶系与修饰 NTP 组合补充', 'RiboGreen 定量试剂与黑底 96 孔酶标板', '30/100 kDa 超滤管与无水乙醇（色谱/分析纯）'],
      recommended: ['纤维素柱及 dsRNA 质检用点杂交膜', 'LAL 内毒素检测一次性无热源管', 'DLS 一次性比色皿与 0.22 μm 除菌滤器'],
      upgrades: ['关键核苷酸与加帽原料批量备货', '批号质控证书留档与月结账期'],
      productLinks: [
        { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: 'LNP/mRNA 专家复购：大批量 RNase-free 耗材、IVT 酶系、RiboGreen 试剂、超滤管与无热源检测耗材。',
    },
  },
};

const proteinBiophysicsTpdBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '大肠杆菌重组表达与 Ni-NTA 纯化入门包',
      summary: '适合首次在大肠杆菌中表达 His 标签可溶蛋白并跑通亲和纯化，补齐诱导剂、裂解、纯化柱与考染质控件。',
      required: ['BL21(DE3) 等表达感受态与 TB/LB 培养基原料', 'IPTG 诱导剂与相应筛选抗生素', 'Ni-NTA 琼脂糖填料或预装空柱与层析架', '咪唑、Tris-HCl、NaCl 与甘油（缓冲盐）', 'SDS-PAGE 预制胶、蛋白 Marker 与考马斯亮蓝染液'],
      recommended: ['溶菌酶与无 EDTA 蛋白酶抑制剂片/液', 'Benzonase/DNase I（降低裂解液粘度）', '10/30 kDa 蛋白超滤浓缩管', 'BCA 蛋白定量试剂盒'],
      upgrades: ['GST 谷胱甘肽填料（用于 GST Pull-down）', 'His/GST 标签验证 WB 一抗'],
      productLinks: [
        { label: '标签抗体', href: '/products/catalog?sub=标签抗体&application=WB' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
      ],
      inquiryNote: '蛋白研究新手初购：IPTG、Ni-NTA 填料/空柱、无 EDTA 蛋白酶抑制剂、超滤浓缩管、咪唑及 SDS-PAGE 考染试剂。',
    },
    repeat: {
      title: '重组蛋白诱导与亲和纯化常规补货',
      summary: '适合已有层析架和基础容器后补充高频消耗试剂，聚焦缓冲盐、超滤管、SDS-PAGE 凝胶与定量耗材。',
      required: ['IPTG 与抗生素工作液原料', 'LB/TB 培养基与甘油/咪唑/Tris 盐', '10/30 kDa 离心超滤浓缩管', '0.22/0.45 μm 水系针头滤器'],
      recommended: ['SDS-PAGE 凝胶与预染蛋白 Marker', 'BCA 定量与考马斯亮蓝快速染液', 'Ni-NTA 填料再生用硫酸镍/EDTA 缓冲液'],
      upgrades: ['预装 Ni-NTA 柱整盒采购', '大规格无 EDTA 抑制剂'],
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '蛋白研究新手复购：IPTG、超滤管、针头滤器、咪唑缓冲盐与 SDS-PAGE 耗材。',
    },
  },
  intermediate: {
    first: {
      title: 'PROTAC / 分子胶降解评价与 CETSA 验证配置',
      summary: '面向靶向蛋白降解（TPD）项目的 DC50/Dmax 曲线、钩状效应、蛋白酶体挽救及药物胞内热稳定结合验证。',
      required: ['目标蛋白高特异性 WB 一抗与内参抗体', '蛋白酶体/NEDD8/溶酶体抑制剂对照（MG132/MLN4924/BafA1）', 'RIPA 温和裂解液与蛋白酶/磷酸酶抑制剂', 'DMSO 溶剂对照与低吸附化合物稀释板', '薄壁 96 孔 PCR 板（CETSA 梯度热变性用）'],
      recommended: ['HiBiT/NanoLuc 发光定量或高敏 ECL 底物', '泛素化（Ub）与 E3 连接酶（CRBN/VHL）一抗', 'CellTiter-Glo 细胞活力对照试剂（排除泛毒性）', 'BCA 定量与无膜背景封闭液'],
      upgrades: ['GST Pull-down 或 Co-IP 磁珠（验证三元复合物）', '放线菌酮（CHX）蛋白半衰期追踪试剂'],
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
        { label: 'ChIP和IP试剂', href: '/products/catalog?sub=ChIP和IP试剂' },
      ],
      inquiryNote: 'TPD/CETSA 进阶初购：MG132/MLN4924/CHX 对照、目标与 E3 抗体、低吸附稀释板、96 孔 PCR 板与活力对照试剂。',
    },
    repeat: {
      title: '降解动力学与热转变批量筛选补货',
      summary: '适合多化合物系列构效关系（SAR）与梯度验证，保持抑制剂对照、裂解体系与 WB 检测耗材批次稳定。',
      required: ['已验证目标蛋白及内参/CRBN/VHL 抗体', '低吸附聚丙烯 96 孔化合物板与 PCR 板', '高灵敏度 ECL 显影液与 PVDF 膜', '蛋白酶/磷酸酶抑制剂与 BCA 试剂'],
      recommended: ['DMSO（分子/细胞级）与 MG132/MLN4924 补充', '细胞活力检测试剂补充', '常规移液吸头与无菌培养板'],
      upgrades: ['批量化合物板与低吸附耗材锁货', '大包装温和封闭液与 TBST'],
      productLinks: [
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
      ],
      inquiryNote: 'TPD/CETSA 进阶复购：锁批抗体、高敏 ECL、低吸附稀释板、PCR 板与抑制剂对照。',
    },
  },
  expert: {
    first: {
      title: 'SPR/BLI 动力学表征与结构生物学制样平台',
      summary: '涵盖 Biacore/Octet 亲和动力学测定、SEC 寡聚态均一性质控及冷冻电镜（Cryo-EM）负染初筛与玻化制样。',
      required: ['高纯度无聚集重组靶标蛋白与对照配体', '低吸附 96 孔/384 孔测定板（BLI/SPR 适配）', '生物素化试剂盒（抗体/蛋白固定至 SA 传感器）', '运行缓冲液原料（HEPES/PBS + Tween-20 + 低内毒素 BSA）', 'DMSO 溶剂校正耗材与 0.22 μm 真空脱气滤器'],
      recommended: ['SEC 分子排阻预装柱与标准分子量校正蛋白', '负染电镜用乙酸双氧铀/甲酸双氧铀替代染液与铜网', 'TCEP/DTT 温和还原剂（防止二硫键交联聚集）', '去垢剂筛选套件（针对膜蛋白稳定性优化）'],
      upgrades: ['多标签亲和传感器耗材与再生缓冲液', '高纯度液氮转运与网格冷冻保存盒'],
      productLinks: [
        { label: 'Biotin偶联试剂盒', href: '/products/catalog?sub=Biotin偶联试剂盒' },
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '生物物理/电镜专家初购：Biotin 偶联试剂盒、低吸附 96/384 测定板、脱气瓶顶滤器、SEC 校正标准蛋白与温和还原剂。',
    },
    repeat: {
      title: '亲和筛选与蛋白结构质控平台长周期补货',
      summary: '适合药物发现早期高频动力学筛选与结构制样中心，稳定补给无尘过滤耗材、低吸附板与高纯缓冲原料。',
      required: ['SPR/BLI 兼容 96/384 孔低吸附测定板', '超纯 HEPES/PBS 与表面活性剂（P20/Tween-20）', '0.22 μm 真空瓶顶过滤系统（除颗粒脱气）', '超滤浓缩管与低蛋白吸附微量管整箱'],
      recommended: ['高纯 TCEP/甘油与蛋白稳定添加剂', '生物素偶联消耗试剂与脱盐柱', 'SEC 校准参考品补充'],
      upgrades: ['批量耗材分批锁价', '专用账期与项目清单管理'],
      productLinks: [
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: '生物物理专家复购：低吸附测定板、瓶顶脱气过滤器、超纯缓冲盐、脱盐柱与低吸附微量管。',
    },
  },
};

const cellMetabolismDeathBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '线粒体膜电位、ROS 与自噬凋亡入门套组',
      summary: '适合首次检测细胞应激、膜电位下降与死亡表型的实验室，配齐荧光探针、阳性对照诱导剂与基础成像/流式耗材。',
      required: ['JC-1 或 TMRE 线粒体膜电位荧光探针', 'DCFH-DA / MitoSOX 活性氧检测探针', 'Annexin V / PI 流式凋亡检测试剂盒', '阳性对照（CCCP 线粒体解偶联剂 / H2O2）', 'LC3B / p62 自噬核心 WB 一抗'],
      recommended: ['溶酶体阻断剂（Bafilomycin A1 或氯喹 CQ）', '无酚红基础培养液与 HBSS 洗液', '激光共聚焦玻璃底培养皿或黑底 96 孔板', 'SA-β-gal 细胞衰老染色试剂盒（pH 6.0）'],
      upgrades: ['6 孔板结晶紫染液（克隆形成实验）', 'Calcein-AM/PI 活死双染试剂盒'],
      productLinks: [
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
      ],
      inquiryNote: '细胞代谢与死亡新手初购：JC-1/TMRE、MitoSOX/DCFH-DA、Annexin V、CCCP、BafA1、LC3B/p62 抗体与 SA-β-gal 试剂盒。',
    },
    repeat: {
      title: '常规线粒体/氧化应激探针补货',
      summary: '适合已确立染色浓度与孵育时间后的日常重复检测，集中补充避光荧光探针、无酚红液与孔板耗材。',
      required: ['JC-1/TMRE 与 MitoSOX 避光探针补充', 'Annexin V/PI 凋亡检测补充装', '无酚红培养基与 HBSS 缓冲液', '黑壁透明底 96 孔板或流式管'],
      recommended: ['SA-β-gal 染色液与结晶紫补充', 'CCCP 与 BafA1 小分子分装', '低吸附吸头与避光离心管'],
      upgrades: ['探针小规格避光分装避免反复冻融', '多盒组合常备'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
      ],
      inquiryNote: '细胞代谢与死亡新手复购：JC-1/TMRE、MitoSOX、Annexin V、无酚红培养液与黑底板。',
    },
  },
  intermediate: {
    first: {
      title: '铁死亡机制鉴定与自噬流双标验证方案',
      summary: '适合深入证实细胞铁死亡（非凋亡/坏死）及完整自噬流通量，配齐脂质过氧化、亚铁离子探针与特异性抑制剂挽救对照。',
      required: ['BODIPY 581/591 C11 脂质过氧化探针', '铁死亡诱发剂（Erastin / RSL3）与挽救剂（Ferrostatin-1 / Liproxstatin-1）', 'GSH / MDA 氧化应激生化定量试剂盒', 'GPX4 / SLC7A11 / ACSL4 核心 WB 抗体', '坏死/凋亡排除抑制剂对照（Z-VAD-FMK / Necrostatin-1）'],
      recommended: ['FerroOrange 胞内亚铁离子荧光探针', 'mRFP-GFP-LC3 双标慢病毒或质粒转染试剂', '低熔点琼脂糖（软琼脂非锚定生长实验）', '无血清抗淬灭封片剂与共聚焦小皿'],
      upgrades: ['活性氧清除剂 NAC 与铁螯合剂 DFO', '铜死亡/焦亡标志物对照（GSDMD / FDX1 抗体）'],
      productLinks: [
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
      ],
      inquiryNote: '铁死亡与自噬进阶初购：BODIPY C11、Erastin/RSL3、Fer-1/Z-VAD/Nec-1 挽救对照、GSH/MDA 盒、GPX4/ACSL4 抗体。',
    },
    repeat: {
      title: '细胞死亡表型挽救与氧化指标批次补货',
      summary: '适合多株细胞/多浓度处理验证，锁定脂质过氧化探针与小分子诱发/挽救剂纯度及批号。',
      required: ['BODIPY 581/591 C11 与 FerroOrange 探针', 'GSH / MDA 生化测定试剂盒', 'Erastin / RSL3 / Fer-1 常规补充', 'GPX4/SLC7A11/LC3B 抗体与 ECL 发光液'],
      recommended: ['低熔点琼脂糖与结晶紫溶液', '细胞裂解液与 BCA 蛋白定量（归一化用）', '黑底 96 孔板与流式检测管'],
      upgrades: ['同批号抑制剂库小规格常备', '生化测定大包装板装'],
      productLinks: [
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
      ],
      inquiryNote: '铁死亡/自噬进阶复购：BODIPY C11、GSH/MDA 盒、RSL3/Fer-1、GPX4 抗体与归一化用 BCA。',
    },
  },
  expert: {
    first: {
      title: 'Seahorse XF 能量代谢（OCR/ECAR）与全通路剖析',
      summary: '面向实时线粒体呼吸/糖酵解压力测定、代谢重编程与多重死亡通路交叉研究，强调无缓冲液配制与细胞数归一化。',
      required: ['无碳酸氢盐 XF 基础检测培养液（pH 7.4 精确校正）', '底物补充剂（葡萄糖/丙酮酸钠/L-谷氨酰胺）', '呼吸链抑制剂组合（Oligomycin/FCCP/Rotenone/Antimycin A）', '2-DG 糖酵解抑制剂（Glycolytic Stress 必备）', '聚-D-赖氨酸（PDL）或细胞粘附包被剂（悬浮细胞用）'],
      recommended: ['Hoechst 33342 核染液或 CyQUANT（上机后细胞数归一化）', 'NAD+/NADH、ATP/ADP 与乳酸/丙酮酸酶活检测试剂盒', '无二氧化碳恒温平衡培养箱耗材与 pH 校液', '线粒体复合体 I–V 总 OXPHOS 抗体鸡尾酒'],
      upgrades: ['棕榈酸-BSA 脂肪酸氧化（FAO）底物与 Etomoxir', '高内涵活细胞代谢动力学成像专用孔板'],
      productLinks: [
        { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
      ],
      inquiryNote: '能量代谢专家初购：XF 无缓冲检测液、Oligomycin/FCCP/Rotenone/AA/2-DG 药物包、PDL 包被剂、OXPHOS 抗体与 Hoechst 归一化。',
    },
    repeat: {
      title: '能量代谢平台与多组生化测定持续补货',
      summary: '适合核心代谢平台高频上机，保持检测底物、标准呼吸链抑制剂、归一化染液与生化酶活盒批次连续。',
      required: ['XF 检测培养液与葡萄糖/丙酮酸/谷氨酰胺补充', 'Oligomycin / FCCP / Rotenone / AA 锁批补充', 'Hoechst 33342 或 BCA 归一化定量试剂', 'ATP/乳酸/NAD+ 高频酶活检测试剂盒'],
      recommended: ['无酚红 HBSS 与 PDL 包被液', '高通量 96 孔透明/黑底测定板', 'pH 电极校准缓冲液与无菌滤器'],
      upgrades: ['批量药物标准品季度锁价', '生化盒多板年度备货协议'],
      productLinks: [
        { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
      ],
      inquiryNote: '能量代谢专家复购：检测底物、锁批呼吸链抑制剂、ATP/乳酸/NAD+ 试剂盒与归一化耗材。',
    },
  },
};

const neuroscienceModelOrganismsBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '原代神经元培养与基础胶质分离入门包',
      summary: '适合首次分离海马/皮层神经元或混合胶质细胞，补齐 PDL 包被、无血清 Neurobasal/B27 维持液与解剖显微工具。',
      required: ['多聚-D-赖氨酸（PDL）或 Poly-L-lysine 包被液', 'Neurobasal 无血清基础液、B27 与 GlutaMAX', '木瓜蛋白酶（Papain）或胰酶 + DNase I 组织消化液', '精密眼科剪、弯头/直头显微镊子与玻璃盖玻片', '神经元/胶质鉴定一抗（MAP2/NeuN/GFAP/Iba1）'],
      recommended: ['无钙镁 HBSS 解剖平衡液与 HEPES', '40/70 μm 细胞滤网与冰盒', 'Ara-C 阿糖胞苷（抑制胶质过度增殖）', '含 DAPI 抗淬灭封片剂与 24 孔板'],
      upgrades: ['小胶质细胞摇床纯化用低吸附收集管', '神经元活率检测 Calcein-AM/PI'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
        { label: '温度、冷却与常用工具', href: '/products/catalog?sub=温度、冷却与常用工具' },
      ],
      inquiryNote: '神经培养新手初购：PDL 包被、Neurobasal/B27/GlutaMAX、Papain+DNase I、精细显微剪镊与 MAP2/GFAP/Iba1 抗体。',
    },
    repeat: {
      title: '原代神经元/胶质日常维持补货',
      summary: '适合已有显微器械后稳定换液与传批，集中补齐 B27 添加剂、PDL 包被玻片、消化酶与基础平衡液。',
      required: ['Neurobasal、B27（锁批）与 GlutaMAX', 'HBSS 平衡液与 Papain / DNase I', 'PDL 预包被或空白细胞爬片与 24 孔板', '荧光二抗与抗淬灭封片剂'],
      recommended: ['Ara-C 抑制剂分装', '40/70 μm 细胞滤网', '无菌滤芯吸头与巴氏吸管'],
      upgrades: ['B27 同批号备货（减少批次神经元状态波动）', '大包装 HBSS/PBS'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
      ],
      inquiryNote: '神经培养新手复购：锁批 B27、Neurobasal、GlutaMAX、Papain/DNase I 与细胞爬片。',
    },
  },
  intermediate: {
    first: {
      title: '小鼠脑立体定位注射、灌注与行为学配置',
      summary: '覆盖特定脑区 AAV 病毒微量递送、套管/光纤术后护理、经心 PBS/PFA 灌注固定与经典行为学前准备（与全身荷瘤/活体成像互补）。',
      required: ['微量注射玻璃毛细管或精密进样耗材', '异氟烷气体麻醉耗材、活性炭罐与护眼膏', '牙科水泥、颅骨钉（光纤/套管埋置用）与缝合线', '经心灌注用 PBS/4% PFA 固定液与 30% 蔗糖脱水液', '碘伏、无菌棉签、镇痛抗炎护理耗材与耳标'],
      recommended: ['OCT 包埋剂、冰冻切片防脱玻片与刀片', 'GFP/mCherry/c-Fos/NeuN 免疫荧光验证抗体', '乙醇消毒喷壶与手术器械灭菌袋', '水迷宫/旷场用无毒标记与记录耗材'],
      upgrades: ['颅骨钻头备件与止血海绵', '神经示踪/荧光顺逆行标记探针'],
      productLinks: [
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
        { label: '温度、冷却与常用工具', href: '/products/catalog?sub=温度、冷却与常用工具' },
      ],
      inquiryNote: '脑立体定位与灌注进阶初购：牙科水泥/颅骨钉、玻璃电极毛细管、护眼膏、4% PFA/蔗糖、OCT 防脱玻片与 c-Fos/NeuN 抗体。',
    },
    repeat: {
      title: '神经手术、灌注切片与行为学批次补货',
      summary: '适合连续造模与脑片验证批次，聚焦高频麻醉废气罐、无菌手术敷料、灌注固定液与脑片染色消耗品。',
      required: ['异氟烷与活性炭废气吸收罐', '4% PFA 固定液、蔗糖与 OCT 包埋剂', '无菌缝合线、碘伏棉签、护眼膏与牙科水泥', '防脱载玻片、超薄盖玻片与切片刀片'],
      recommended: ['鼠耳标与鼠笼记录卡', '免疫荧光二抗与含 DAPI 封片剂', '一次性丁腈手套、口罩与利器盒'],
      upgrades: ['PFA 与 PBS 大瓶整箱备货', '切片防脱玻片整箱采购'],
      productLinks: [
        { label: '显微镜与成像耗材', href: '/products/catalog?sub=显微镜与成像耗材' },
        { label: '个人防护与废弃物', href: '/products/catalog?sub=个人防护与废弃物' },
      ],
      inquiryNote: '神经手术进阶复购：废气过滤罐、缝合/消毒耗材、PFA/OCT/蔗糖、防脱玻片与切片刀片。',
    },
  },
  expert: {
    first: {
      title: '斑马鱼显微注射、果蝇遗传与脑片膜片钳联用',
      summary: '面向多模式生物跨物种功能验证：涵盖斑马鱼胚胎注射/幼鱼药筛、果蝇 GAL4/UAS 杂交与脑肠全组织 IF，以及急性脑片电生理灌流。',
      required: ['硼硅酸盐玻璃毛细管（膜片钳/斑马鱼显微注射）', '果蝇培养瓶/管、海绵塞与酵母/琼脂培养基原料', 'E3 斑马鱼培养盐类、PTU 防色素剂与 Tricaine 麻醉剂', '全组织透明化抗淬灭封片剂与高精细解剖镊', '切片/电生理用高纯度 ACSF 人工脑脊液无机盐'],
      recommended: ['96 孔透明平底成像板（斑马鱼幼鱼高通量药筛）', '低熔点琼脂糖（斑马鱼活体包埋定向成像）', '果蝇脑肠 Whole-mount IF 特异抗体与荧光二抗', '无菌 0.22 μm 过滤耗材与超纯水容器'],
      upgrades: ['细胞内电生理电极液高纯度 ATP/GTP/HEPES/EGTA 原料', '显微注射用矿物油与酚红示踪剂'],
      productLinks: [
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
      ],
      inquiryNote: '模式生物与电生理专家初购：果蝇瓶管塞、硼硅酸毛细管、E3/PTU/Tricaine、低熔点琼脂糖、高纯 ACSF 盐与电极内液 ATP/GTP。',
    },
    repeat: {
      title: '斑马鱼/果蝇养殖室与电生理台持续补货',
      summary: '适合长期维持多品系模式生物房与电生理实验台，稳定供应果蝇管塞、培养基原料、高纯电解质与显微玻璃耗材。',
      required: ['果蝇管/瓶与高透气海绵塞整箱', '琼脂、玉米粉/酵母/糖类基础配料', '高纯 ACSF 无机盐与 0.22 μm 除菌滤膜', '硼硅酸盐玻璃毛细管盒装与低熔点琼脂糖'],
      recommended: ['PTU、Tricaine 与低吸附 96 孔药筛板', 'Whole-mount IF 用封闭血清、Triton 与封片剂', '一次性精密解剖刀片与标签打印机色带'],
      upgrades: ['果蝇管塞季度集采锁价', '高纯电极内液试剂专项留档'],
      productLinks: [
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: '模式生物与电生理专家复购：大批量果蝇管瓶塞、ACSF 高纯盐、毛细管、低熔点琼脂糖与幼鱼药筛板。',
    },
  },
};

const plantBiologyBundles: SceneDefinition['bundles'] = {
  beginner: {
    first: {
      title: '拟南芥/烟草基础遗传转化与核酸提取启动包',
      summary: '适合首次开展植物 CTAB 抽提、烟草农杆菌瞬时注射或拟南芥蘸花转化的团队，补齐酶系、抗生素与基础研磨器具。',
      required: ['CTAB 植物基因组 DNA 提取缓冲液原料（CTAB/Tris/EDTA/PVP）', '玛瑙研钵/研杵或液氮研磨管与不锈钢珠', '农杆菌筛选抗生素（卡那霉素/利福平/庆大霉素）', '植物组织总 RNA 提取试剂盒（含多糖多酚清除）', 'Silwet L-77 表面活性剂与蔗糖（蘸花转化必备）'],
      recommended: ['1 mL 无针头一次性注射器（烟草叶片注射）', 'MES 缓冲液与乙酰丁香酮（Acetosyringone 诱导）', 'MS 固体培养基原料与植物凝胶/琼脂', '潮霉素 B / Basta 草铵膦抗性筛选试剂'],
      upgrades: ['液氮操作用低温防护手套与护目镜', '高纯度氯仿替代抽提耗材与 RNase-free 离心管'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '温度、冷却与常用工具', href: '/products/catalog?sub=温度、冷却与常用工具' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: '植物实验新手初购：CTAB/PVP 原料、研钵或研磨管、利福平/卡那/潮霉素、Silwet L-77、乙酰丁香酮与 1 mL 无针注射器。',
    },
    repeat: {
      title: '常规植物抽提与转基因筛选耗材补货',
      summary: '适合已有研钵与温控设施后补充高频消耗品，集中补给提取试剂、研磨管、培养基与抗性筛选剂。',
      required: ['植物多糖多酚总 RNA/DNA 提取柱补充', '研磨离心管、研磨珠与无核酸酶 EP 管', 'MS 培养基、蔗糖与琼脂/植物凝胶', '常用农杆菌与植物抗性筛选抗生素'],
      recommended: ['1 mL 无针注射器整盒与培养皿', 'β-巯基乙醇/DTT 与无水乙醇', 'PCR 鉴定预混液与滤芯吸头'],
      upgrades: ['常用筛选抗生素大规格分装', 'MS 培养基整箱采购'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
      ],
      inquiryNote: '植物实验新手复购：多糖多酚 RNA/DNA 试剂盒、研磨管珠、MS 培养基、筛选抗生素与注射器。',
    },
  },
  intermediate: {
    first: {
      title: '植物原生质体 PEG 转化与 BiFC/LCI 互作方案',
      summary: '适合亚细胞定位、双分子荧光互补（BiFC）及荧光素酶互补（LCI）活体互作验证，配齐高纯度细胞壁降解酶与荧光素底物。',
      required: ['纤维素酶（Cellulase R10）与离析酶（Macerozyme R10）', 'PEG4000（高纯分子级）与甘露醇/CaCl2 渗透平衡盐', '无内毒素高浓度质粒提取试剂盒（原生质体转化必备）', 'D-荧光素钾盐（LCI 叶片活体化学发光成像）', 'BSA 与低吸附宽口吸头（防止原生质体破裂）'],
      recommended: ['单面锋利剃须刀片与细胞滤网（70/100 μm）', '超薄盖玻片与共聚焦成像用玻璃底小皿', 'MES/MgCl2/KCl/NaCl（WI/W5/MMg 溶液全套）', '乙酰丁香酮（新鲜分装避光）'],
      upgrades: ['果胶酶 Pectolyase（适配玉米/水稻等单子叶顽拗组织）', '双荧光素酶报告基因（Dual-Luciferase）检测试剂盒'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      inquiryNote: '植物互作与原生质体进阶初购：Cellulase R10、Macerozyme R10、PEG4000、D-荧光素钾盐、无内毒素提质粒与 70/100 μm 滤网。',
    },
    repeat: {
      title: '原生质体转化与 LCI 成像常规补货',
      summary: '适合高频开展蛋白互作筛查与瞬时过表达，锁批保持细胞壁酶解活性稳定并补足荧光素底物与无内毒素耗材。',
      required: ['同批号纤维素酶与离析酶补充', '高纯 PEG4000 与甘露醇原料', 'D-荧光素钾盐（LCI 成像）', '无内毒素质粒提取耗材与 70/100 μm 滤网'],
      recommended: ['双荧光素酶检测试剂补充', '宽口低吸附吸头与 2 mL 圆底管', '超薄盖玻片与新剃刀片'],
      upgrades: ['酶类原料低温锁批分装', 'D-荧光素大规格避光备货'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      inquiryNote: '植物互作进阶复购：锁批 R10 酶系、PEG4000、D-荧光素钾盐、无内毒素耗材与圆底管。',
    },
  },
  expert: {
    first: {
      title: '植物逆境生理（Fv/Fm、ROS）与多组织组学前处理',
      summary: '面向作物/模式植物干旱、盐碱、高温或病原免疫生理剖析，结合 DAB/NBT 原位染色、抗氧化酶活与高难度木质素/多酚组学抽提。',
      required: ['DAB（二氨基联苯胺）与 NBT（氮蓝四唑）活性氧染色试剂', '植物抗坏血酸/过氧化氢酶/SOD/POD/MDA 生理生化盒', '95% 乙醇与冰醋酸/三氯乙醛（叶片叶绿素沸煮脱色用）', '高纯 PVP/PVPP（聚乙烯吡咯烷酮）与 β-巯基乙醇', '暗适应遮光夹具配套与无气泡真空抽滤耗材'],
      recommended: ['叶绿素与类胡萝卜素分光提取用丙酮/DMSO（比色皿配套）', '无菌玻璃匀浆器、石英比色皿与酶标板', '植物激素定量（ABA/JA/SA）固相萃取（SPE）前处理小柱', '高通量 96 孔研磨深孔板与金属珠（育种群体筛选）'],
      upgrades: ['高温灭菌密封袋与大容量组培方皿', '抗标签抗体（GFP/FLAG/HA，衔接植物 Co-IP 验证）'],
      productLinks: [
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
        { label: '显微镜与成像耗材', href: '/products/catalog?sub=显微镜与成像耗材' },
      ],
      inquiryNote: '植物生理专家初购：DAB/NBT 染液、SOD/POD/MDA/CAT 生化盒、PVPP、SPE 小柱、石英比色皿与 96 孔研磨板。',
    },
    repeat: {
      title: '作物育种群体筛选与生理表型长期补货',
      summary: '适合大规模突变体或自然群体逆境表型鉴定，保障 96 孔研磨、生理生化盒与原位染色消耗品批量不断档。',
      required: ['批量 96 孔研磨深孔板、密封硅胶垫与钢珠', '高频 SOD/POD/MDA/脯氨酸生理检测试剂盒', 'DAB/NBT 染色液与脱色用分析纯乙醇', '高纯 PVP/CTAB 抽提原料大包装'],
      recommended: ['一次性酶标板与微量比色皿', 'SPE 萃取柱与 0.22 μm 有机/水系针头滤器', '抗 GFP/FLAG 标签 WB 验证一抗'],
      upgrades: ['群体筛选年度集采模板', '多批次交付锁价与月结授信'],
      productLinks: [
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '微孔板与反应板', href: '/products/catalog?sub=微孔板与反应板' },
      ],
      inquiryNote: '植物生理专家复购：96 孔研磨板、批量生化酶活盒、DAB/NBT、乙醇与大包装 CTAB/PVP 原料。',
    },
  },
};

const viralDeliveryLnpScene: SceneDefinition = {
  slug: 'viral-delivery-lnp',
  title: '病毒包装与核酸递送',
  eyebrow: '病毒递送',
  summary: '覆盖 rAAV、慢病毒、Ad5 腺病毒包装纯化与滴度测定，以及 IVT 修饰 mRNA 合成与 LNP 微流控包封质控。',
  icon: Package,
  accentClass: 'bg-sky-50 text-sky-700 border-sky-100',
  overview: [
    { title: '适用范围', description: '聚焦基因治疗与递送研发中的 rAAV、慢病毒、腺病毒、假病毒中和效价（pVNT50）及 mRNA-LNP 全流程。' },
    { title: '核心质控', description: '区分物理滴度（vg/mL、p24）与感染功能滴度（TU/mL、TCID50），并严控空壳率、dsRNA 与游离核酸残留。' },
    { title: '纯化关键', description: '核酸酶消化、低蛋白吸附过滤、密度梯度离心与超滤换液直接影响最终回收率及体内耐受性。' },
    { title: '安全合规', description: '慢病毒、腺病毒与假病毒作业须遵守生物安全分级（BSL-2 等）与含氯消毒/高压灭菌废弃管理要求。' },
  ],
  workflow: [
    {
      title: '载体质粒 / IVT 模板设计制备',
      description: '确认血清型或包膜糖蛋白、启动子与目的序列完整性，采用无内毒素抽提或线性化模板合成修饰 mRNA。',
      checks: ['ITR 或 LTR 末端序列完整无缺失', '三质粒/四质粒比例与内毒素水平达标', 'IVT 加帽类似物与修饰核苷酸（N1-Me-pUTP）确认', '宿主 293T/293F 细胞无支原体污染'],
      outputs: ['高纯度无内毒素转染级质粒或修饰 mRNA', '模板线性化与电泳/浓度质控记录', '包装细胞状态档案'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: 'rAAV 包装纯化指南', href: '/protocols/aav-packaging-purification-titer' },
        { label: 'IVT 修饰 mRNA 合成指南', href: '/protocols/ivt-modified-mrna-synthesis' },
      ],
    },
    {
      title: '包装扩增与微流控包封',
      description: '通过转染参数优化收获病毒上清或细胞沉淀；核酸路线完成油水相微流控混合与 LNP 纳米组装。',
      checks: ['转染细胞汇合度与 PEI/脂质体 N/P 比已锁定', '收获时间窗口与裂解条件统一', 'LNP 微流控总流速与水油相比例固定', '生物安全柜操作与废弃消毒流程就位'],
      outputs: ['粗病毒液或初组装 LNP 悬液', '阳性 GFP 转染效率记录', '批次参数追踪表'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
        { label: '慢病毒浓缩滴度指南', href: '/protocols/lentivirus-concentration-functional-titer' },
        { label: 'LNP 微流控包封指南', href: '/protocols/lnp-mrna-encapsulation-qc' },
      ],
    },
    {
      title: '核酸酶消化、纯化与超滤换液',
      description: '去除残留质粒 DNA、游离脂质/乙醇与宿主蛋白，采用碘克沙醇梯度超离、PEG8000 浓缩或超滤换液。',
      checks: ['Benzonase 消化时间与温度已核对', '滤膜材质为低蛋白吸附（PES/PVDF，非硝酸纤维素）', '超滤截留分子量与换液倍数明确', '含表面活性剂缓冲液预防 rAAV 贴壁损失'],
      outputs: ['高纯度浓缩病毒或换液后 LNP 成品', '过滤/超滤回收率估算', '低吸附小规格避光分装'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
        { label: '腺病毒 Ad5 纯化指南', href: '/protocols/adenovirus-ad5-packaging-tcid50' },
      ],
    },
    {
      title: '滴度定量、包封率与功能验证',
      description: '完成 ITR qPCR、流式/qPCR 功能滴度、pVNT50 血清中和或 RiboGreen 包封率及 dsRNA 残留质控。',
      checks: ['物理滴度与功能滴度比例合理', 'qPCR 标准曲线斜率与 R² 合格', 'LNP 粒径、PDI 与 RiboGreen 包封率达标', 'mRNA 成品经 J2 抗体验证低 dsRNA 残留'],
      outputs: ['完整批次 QC 放行表', '感染复数（MOI）/ 给药剂量换算记录', '复购耗材优化清单'],
      productLinks: [
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '假病毒中和 pVNT50 指南', href: '/protocols/pseudovirus-neutralization-pvnt50' },
      ],
    },
  ],
  decisionPoints: [
    {
      title: '按表达时长与整合需求选载体',
      description: '长期稳定敲除/过表达优先慢病毒；体内低免疫原性组织靶向优先 rAAV；短时高表达或疫苗候选优先 mRNA-LNP 或 Ad5。',
      productLinks: [
        { label: 'rAAV 包装纯化指南', href: '/protocols/aav-packaging-purification-titer' },
        { label: '慢病毒浓缩滴度指南', href: '/protocols/lentivirus-concentration-functional-titer' },
      ],
    },
    {
      title: '物理滴度还是感染功能滴度',
      description: 'p24 ELISA 或 ITR qPCR 不能完全等同于真实活性感染能力；细胞/体内给药前建议配测 TU/mL、TCID50 或表达阳性率。',
      productLinks: [
        { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
      ],
    },
    {
      title: '滤膜与容器低吸附选型',
      description: '慢病毒使用 0.45 μm 低蛋白吸附 PES/PVDF 膜防止截留失活；rAAV 稀释需使用低吸附管并酌情添加微量 Pluronic F-68。',
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '管类与样本储存', href: '/products/catalog?sub=管类与样本储存' },
      ],
    },
    {
      title: 'IVT 修饰核苷酸与 dsRNA 控制',
      description: 'N1-Me-pUTP 替换与纤维素吸附纯化可显著降低先天免疫激活；转染前建议结合 J2 点杂交排查双链 RNA 残留。',
      productLinks: [
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: 'IVT 修饰 mRNA 指南', href: '/protocols/ivt-modified-mrna-synthesis' },
      ],
    },
    {
      title: 'LNP 换液与包封率质控策略',
      description: '微流控组装后需及时透析或超滤去除乙醇并调回中性 pH；同步测粒径、PDI 及加/不加 Triton 的 RiboGreen 荧光差值。',
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: 'LNP 包封质控指南', href: '/protocols/lnp-mrna-encapsulation-qc' },
      ],
    },
  ],
  difficulties: [
    {
      id: 'low-virus-titer',
      label: '包装滴度偏低 / 感染率差',
      symptom: 'GFP 报告转染效率低，或浓缩后 qPCR/TU 滴度显著低于预期。',
      causes: ['质粒发生 LTR/ITR 重组缺失', '293T 代次偏高、汇合度不适或支原体污染', '目的基因片段超过载体包装容量上限', '使用了高蛋白吸附滤膜或反复冻融'],
      checks: ['酶切/测序确认载体末端重复序列完整', '核对目的基因插入长度（慢病毒约 <9 kb，AAV 约 <4.7 kb）', '检测包装细胞支原体并检查转染后细胞状态', '核对 0.45/0.22 μm 滤膜材质与保存温度'],
      fixes: ['改用低重组感受态（Stbl3 等）重新抽提无内毒素质粒', '更换低代次高活性 293T 并优化转染试剂比例', '全程采用低蛋白吸附滤器并单次使用分装冻存', '添加 Polybrene 或适当提高离心感染条件'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      bundleHint: '建议查看“病毒递送进阶初购方案”，补齐无内毒素大提、Benzonase 与低吸附纯化耗材。',
      inquiryNote: '病毒递送难点：包装滴度偏低。需要无内毒素抽提、转染试剂、低吸附滤膜与滴度定量建议。',
    },
    {
      id: 'aav-qpcr-inflated',
      label: 'rAAV 滴度虚高 / 体内表达弱',
      symptom: 'ITR qPCR 测得高滴度，但动物注射或细胞转导后蛋白表达微弱。',
      causes: ['游离质粒 DNA 消化不彻底导致虚高', '空壳或部分衣壳比例偏高', '稀释与挂壁造成有效病毒大量损失', '靶组织血清型亲和力不匹配'],
      checks: ['确认 Benzonase 及蛋白酶 K 分步处理充分', '检查超离梯度取样层位（40% 界面）准确性', '复查标准品线性与退火温度（避免 ITR 二级结构干扰）', '检查缓冲液中是否含 Pluronic F-68 抗吸附成分'],
      fixes: ['加强无核酸酶消化并设置质粒阴性对照验证效率', '采用碘克沙醇梯度超离去除空壳颗粒', '换用低吸附离心管与微量非离子表面活性剂稀释液', '根据目标器官核对 AAV 血清型文献选择'],
      productLinks: [
        { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
        { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
      ],
      bundleHint: '建议配置含 Benzonase、碘克沙醇及低吸附冻存管的进阶纯化方案。',
      inquiryNote: '病毒递送难点：rAAV 滴度虚高或表达弱。需要核酸酶消化、梯度超离介质与抗吸附稀释建议。',
    },
    {
      id: 'lnp-low-ee',
      label: 'LNP 包封率低 / 粒径过大',
      symptom: 'RiboGreen 包封率低于 80%、PDI 偏高或换液后出现絮凝沉淀。',
      causes: ['水相 pH 偏离酸性范围影响脂质电离', 'mRNA 发生 RNase 降解或浓度测量失真', '微流控混匀流速不足或乙醇去除延迟', '冻融保护剂缺失导致颗粒聚并'],
      checks: ['复测酸性柠檬酸/乙酸缓冲液 pH 与浓度', '通过变性电泳或毛细管确认 IVT mRNA 完整性', '确认组装后及时进入透析或超滤换液步骤', '检查 RiboGreen 读板是否同步设置 Triton 裂解组'],
      fixes: ['严格控制水相酸性 pH 与 N/P 电荷比', '强化全程 RNase-free 耗材与操作防护', '加快微流控混匀后乙醇稀释与中性缓冲换液', '优化蔗糖低温保护配方避免直接冻结沉淀'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      bundleHint: '推荐“IVT 修饰 mRNA 合成与 LNP 微流控包封平台”配套质控试剂与超滤耗材。',
      inquiryNote: '核酸递送难点：LNP 包封率低或粒径异常。需要 RiboGreen 质控、RNase-free 耗材与超滤换液建议。',
    },
  ],
  productLinks: [
    { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
    { label: '修饰酶', href: '/products/catalog?sub=修饰酶' },
    { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
    { label: '分子探针', href: '/products/catalog?sub=分子探针' },
  ],
  protocols: [
    { label: 'rAAV 三质粒包装、碘克沙醇纯化与 ITR qPCR 指南', href: '/protocols/aav-packaging-purification-titer', description: '从包装收获、核酸酶消化、梯度超离到精确滴度测定全流程。' },
    { label: '慢病毒浓缩与流式/qPCR 功能滴度测定指南', href: '/protocols/lentivirus-concentration-functional-titer', description: '超离/PEG8000 浓缩与 TU/mL 功能滴度规范测定。' },
    { label: 'LNP 微流控包封 mRNA 与 RiboGreen 质控指南', href: '/protocols/lnp-mrna-encapsulation-qc', description: '水油相组装、超滤换液、粒径与包封率荧光定量质控。' },
    { label: 'IVT 修饰 mRNA 合成与 dsRNA 纯化质控指南', href: '/protocols/ivt-modified-mrna-synthesis', description: '共转录加帽、修饰核苷酸、DNase 消化与 dsRNA 去除。' },
    { label: '重组腺病毒 Ad5 包装纯化与 TCID50 指南', href: '/protocols/adenovirus-ad5-packaging-tcid50', description: '高滴度 Ad5 扩增、氯化铯/层析纯化与感染滴度测定。' },
    { label: '假病毒包装与血清中和效价 pVNT50 指南', href: '/protocols/pseudovirus-neutralization-pvnt50', description: '安全评估血清中和抗体效价与 IC50/pVNT50 曲线拟合。' },
    { label: 'shRNA 慢病毒包装与稳转株构建指南', href: '/protocols/shrna-virus-packaging', description: '靶点敲降病毒包装与嘌呤霉素筛选稳转细胞株参考。' },
  ],
  analysisSoftware: [
    { label: 'Addgene Vector Database', href: 'https://www.addgene.org/vector-database/', description: '非营利质粒载体图谱数据库，查询常见 AAV、慢病毒与腺病毒骨架、启动子和抗性信息。', category: '载体设计', licenseLabel: '开放参考' },
    { label: 'UGENE', href: 'https://ugene.net/', description: 'GPL-2.0 开源序列编辑与质粒图谱工具，适合比对 ITR/LTR 完整性与测序验证。', category: '载体设计', licenseLabel: 'GPL-2.0' },
    { label: 'NCBI BLAST', href: 'https://blast.ncbi.nlm.nih.gov/Blast.cgi', description: '公共序列局部比对引擎，核验包装插入片段、引物与探针特异性。', category: '序列校验', licenseLabel: '公共服务' },
    { label: 'ViennaRNA / RNAfold', href: 'https://www.tbi.univie.ac.at/RNA/', description: '开源 RNA 二级结构预测工具套件，用于评估 IVT mRNA 5′/3′ UTR 折叠与发夹风险。', category: 'mRNA 设计', licenseLabel: '开源科研许可' },
    { label: 'FlowKit', href: 'https://github.com/whitews/FlowKit', description: 'BSD-3 开源 Python 流式分析工具包，辅助自动化解析慢病毒 GFP 转导阳性率与 TU/mL 滴度。', category: '滴度分析', licenseLabel: 'BSD-3' },
    { label: 'R / drc', href: 'https://cran.r-project.org/package=drc', description: 'GPL 开源剂量-反应曲线拟合包，适合假病毒中和 pVNT50 / IC50 四参数回归分析。', category: '中和效价', licenseLabel: 'GPL' },
  ],
  supportLinks: [
    { label: 'CRISPR 基因编辑场景', href: '/scenes/crispr-gene-editing', description: '结合慢病毒/AAV/LNP 递送实现高效基因敲除或编辑。' },
    { label: '神经科学与模式生物场景', href: '/scenes/neuroscience-model-organisms', description: '脑立体定位 AAV 病毒微量注射与神经环路标记参考。' },
    { label: '联系我们', href: '/contact', description: '需要病毒纯化介质、无内毒素提取或 LNP 质控耗材选型协助时可留言。' },
  ],
  brands: ['Thermo Fisher', 'Sigma-Aldrich', 'Takara', 'QIAGEN', 'NEB', 'Biosharp', 'Labselect'],
  faqs: [
    { question: '慢病毒过滤为什么必须用低蛋白吸附 0.45 μm 滤膜？', answer: '慢病毒包膜易被普通硝酸纤维素或过小孔径滤膜非特异吸附或剪切失活，选用低蛋白吸附 PES/PVDF 0.45 μm 滤膜可显著提升回收率。' },
    { question: 'rAAV 的物理滴度（vg/mL）和功能滴度有什么区别？', answer: '物理滴度反映含基因组衣壳总量，但包含部分无活性或失活颗粒；在开展不同批次比较或精密动物实验前，建议同步关注空壳率与细胞表达活性。' },
    { question: 'IVT 合成的 mRNA 为什么需要去除 dsRNA？', answer: 'T7 RNA 聚合酶副反应会产生微量双链 RNA，在细胞内强烈激活 TLR3/RIG-I/MDA5 通路引发翻译抑制与细胞毒性，纯化可大幅提升表达效率。' },
  ],
  bundles: viralDeliveryLnpBundles,
};

const proteinBiophysicsTpdScene: SceneDefinition = {
  slug: 'protein-biophysics-tpd',
  title: '蛋白互作与靶向降解',
  eyebrow: '蛋白研究',
  summary: '涵盖重组蛋白表达纯化、SEC 寡聚体质控、SPR/BLI 亲和动力学、冷冻电镜制样及 PROTAC/分子胶降解与 CETSA 验证。',
  icon: Atom,
  accentClass: 'bg-indigo-50 text-indigo-700 border-indigo-100',
  overview: [
    { title: '适用范围', description: '贯通蛋白制备（Ni-NTA/GST）、结构质控（SEC/Cryo-EM）、生物物理结合（SPR/BLI）及胞内靶向降解（PROTAC/CETSA）。' },
    { title: '核心关注', description: '以单体均一性、低聚集、精准动力学常数（ka/kd/KD）和胞内降解参数（DC50/Dmax/钩状效应）作为证据核心。' },
    { title: '正交验证', description: '体外纯化蛋白互作与胞内 Co-IP、CETSA 热转变及蛋白酶体挽救实验互相印证，避免假阳性结合结论。' },
    { title: '计算协同', description: '可直接联动 AlphaFold、Boltz、Chai-1、RCSB PDB、RDKit 等开放结构与化学信息学工具提出假说。' },
  ],
  workflow: [
    {
      title: '重组蛋白表达、纯化与寡聚态 QC',
      description: '通过低温诱导表达、Ni-NTA/GST 亲和捕获与 SEC 分子排阻去除聚集体，为下游互作和结构制样准备均一蛋白。',
      checks: ['诱导温度、IPTG 浓度与溶解度小试确认', '裂解液不含破坏金属配位的 EDTA', 'SEC 主峰对称且无明显空隙体积聚集峰', '冻融分装浓度与还原剂（TCEP/DTT）记录'],
      outputs: ['均一高纯度重组蛋白样本', 'SDS-PAGE 与 SEC 色谱质控记录', '标签与缓冲液配方档案'],
      productLinks: [
        { label: '标签抗体', href: '/products/catalog?sub=标签抗体&application=WB' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: 'Ni-NTA 亲和纯化指南', href: '/protocols/ecoli-recombinant-protein-ni-nta' },
        { label: 'SEC 寡聚体质控指南', href: '/protocols/sec-protein-oligomer-qc' },
      ],
    },
    {
      title: '体外亲和力动力学与直接互作测定',
      description: '利用 SPR/BLI 无标记实时监测结合与解离速率（ka/kd/KD），或用 GST Pull-down 验证纯化蛋白直接物理结合。',
      checks: ['运行缓冲液经 0.22 μm 过滤脱气处理', '配体偶联水平控制在合理 Rmax 范围防质量传输限制', '设置空白参比通道与 DMSO 溶剂校正', '曲线拟合残差与 1:1 / 双态模型核验'],
      outputs: ['实测 ka / kd / KD 动力学报告', '表位竞争分箱（Epitope Binning）矩阵', '直接结合 Pull-down 证据图'],
      productLinks: [
        { label: 'Biotin偶联试剂盒', href: '/products/catalog?sub=Biotin偶联试剂盒' },
        { label: 'SPR Biacore 动力学指南', href: '/protocols/spr-biacore-kinetics' },
        { label: 'BLI Octet 动力学指南', href: '/protocols/bli-octet-kinetics' },
        { label: 'GST Pull-down 指南', href: '/protocols/gst-pulldown-direct-interaction' },
      ],
    },
    {
      title: '胞内靶点结合（CETSA）与降解评价',
      description: '验证化合物在完整细胞内直接稳定靶蛋白（CETSA 热位移），测定 PROTAC/分子胶 DC50、Dmax 及蛋白酶体挽救。',
      checks: ['设置多浓度梯度观察高浓度钩状效应（Hook Effect）', '同步配备 MG132/MLN4924 抑制剂证明 UPS 依赖', '检查细胞活力排除广谱细胞毒性导致的蛋白下降', 'CETSA 各温度点热处理时间与升温速率严格一致'],
      outputs: ['DC50 / Dmax 剂量与时间降解曲线', '热稳定性熔解位移曲线（ΔTm）', 'E3 连接酶依赖与 Co-IP 三元复合物记录'],
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
        { label: 'PROTAC 靶向降解指南', href: '/protocols/protac-molecular-glue-degradation' },
        { label: 'CETSA 热转变分析指南', href: '/protocols/cetsa-thermal-shift-assay' },
      ],
    },
    {
      title: '结构解析制样与下游复核',
      description: '经负染初筛确认颗粒均一后开展冷冻电镜玻化制样（Vitrification），或衔接 Co-IP 验证生理条件复合物。',
      checks: ['负染图像颗粒单分散无大块堆积', '冰层厚度与蛋白浓度滴定区间确定', '复合体结合配体摩尔过量比确认', '关键互作界面突变体功能对照设计'],
      outputs: ['可上机筛网玻化冷冻样本', '生理环境 Co-IP 验证结果', '结构-功能机制假说汇总'],
      productLinks: [
        { label: 'ChIP和IP试剂', href: '/products/catalog?sub=ChIP和IP试剂' },
        { label: '冷冻电镜制样指南', href: '/protocols/cryo-em-sample-prep-vitrification' },
        { label: 'Co-IP 实验指南', href: '/protocols/coip' },
      ],
    },
  ],
  decisionPoints: [
    {
      title: 'SPR 与 BLI 动力学平台怎么选',
      description: 'SPR 灵敏度极高、适合小分子片段（MW <500 Da）及精确低 KD 测定；BLI 无需微流路、耐粗裂解液，适合抗体筛选与表位分箱。',
      productLinks: [
        { label: 'SPR Biacore 动力学指南', href: '/protocols/spr-biacore-kinetics' },
        { label: 'BLI Octet 动力学指南', href: '/protocols/bli-octet-kinetics' },
      ],
    },
    {
      title: '如何确认降解确实来自 UPS 途径',
      description: '单看靶蛋白条带减少不足以定性；需联合 MG132（蛋白酶体）、MLN4924（NEDD8 化）、CHX 与细胞活力检测排除毒性或转录抑制。',
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: 'PROTAC 靶向降解指南', href: '/protocols/protac-molecular-glue-degradation' },
      ],
    },
    {
      title: '大肠杆菌包涵体还是低温可溶表达',
      description: '二硫键复杂或真核修饰依赖蛋白易形成包涵体，先尝试 16°C 低温低 IPTG、促溶标签（MBP/SUMO）或换用真核表达体系。',
      productLinks: [
        { label: 'Ni-NTA 亲和纯化指南', href: '/protocols/ecoli-recombinant-protein-ni-nta' },
        { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
      ],
    },
    {
      title: '体外 Pull-down 与胞内 Co-IP 区别',
      description: 'GST Pull-down 证明两个纯化蛋白间可直接结合；Co-IP 反映细胞内真实环境，但可能包含中间桥接蛋白介导的间接复合物。',
      productLinks: [
        { label: 'GST Pull-down 指南', href: '/protocols/gst-pulldown-direct-interaction' },
        { label: 'Co-IP 实验指南', href: '/protocols/coip' },
      ],
    },
    {
      title: '制样前是否必须过 SEC 质控',
      description: '聚集体会严重扭曲 SPR/BLI 动力学曲率并毁掉电镜视野；进入亲和定量或玻化制样前强烈建议先过 SEC 取单分散主峰。',
      productLinks: [
        { label: 'SEC 寡聚体质控指南', href: '/protocols/sec-protein-oligomer-qc' },
        { label: '冷冻电镜制样指南', href: '/protocols/cryo-em-sample-prep-vitrification' },
      ],
    },
  ],
  difficulties: [
    {
      id: 'spr-drift-nonspecific',
      label: 'SPR/BLI 基线漂移或非特异吸附',
      symptom: '参比通道信号持续上升、解离不回落或高浓度出现异常阶跃。',
      causes: ['缓冲液未充分脱气或与样本溶媒 DMSO 失配', '目标蛋白存在微量聚集或疏水表面非特异结合', '芯片表面配体固定过高引发质量传输限制', '分析物溶液 pH 或离子强度波动'],
      checks: ['复查缓冲液是否统一经 0.22 μm 真空脱气并补足 P20/Tween-20', '通过 SEC 检查蛋白单分散性', '检查 DMSO 溶剂校正曲线覆盖区间', '降低偶联密度并观察空白通道信号'],
      fixes: ['适量提高运行液中 NaCl、Tween-20 或低内毒素 BSA 比例', '重新过 SEC 取单体峰现配现测', '将 Rmax 控制在推荐低响应区间避免质量传输伪影', '优化再生液条件避免配体失活漂移'],
      productLinks: [
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      bundleHint: '建议查看“SPR/BLI 动力学与结构制样平台”，配齐低吸附板、脱气瓶顶滤器与校正标准品。',
      inquiryNote: '生物物理难点：SPR/BLI 基线漂移或非特异吸附。需要低吸附耗材、运行缓冲液与脱气滤器建议。',
    },
    {
      id: 'protac-hook-effect',
      label: 'PROTAC 高浓度不降解（钩状效应）',
      symptom: '中低浓度降解明显，但升高浓度后靶蛋白条带反而恢复。',
      causes: ['过量双功能分子分别饱和靶蛋白和 E3 连接酶形成二元复合物', '细胞内目标 E3 连接酶（CRBN/VHL）表达水平不足', '溶解度极限导致高浓度药物析出', '药物孵育时间点不匹配蛋白再合成速率'],
      checks: ['拉宽 10 倍梯度浓度区间定位最大降解平台（Dmax）', '同步 WB 检测 CRBN/VHL 及目标蛋白本底表达', '设置 4 h / 8 h / 24 h 时间梯度观察动力学拐点', '排除高浓度析出与 DMSO 超标毒性'],
      fixes: ['在中低活性区间细化梯度精确拟合 DC50', '搭配 MG132/MLN4924 确认有效窗口内确属降解', '尝试更换 E3 配体类型或优化连接链（Linker）', '对比阴性非活性对映体或 E3 结合失活对照'],
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
      ],
      bundleHint: '推荐“PROTAC/分子胶降解评价与 CETSA 配置”，补齐 UPS 抑制剂对照与高敏显影体系。',
      inquiryNote: 'TPD 难点：钩状效应或降解弱。需要 MG132/MLN4924 挽救对照、E3 连接酶抗体与低吸附稀释板。',
    },
    {
      id: 'ni-nta-impure',
      label: 'Ni-NTA 纯化杂蛋白多或目标蛋白沉淀',
      symptom: '洗脱条带杂带严重、目标蛋白进入包涵体，或透析浓缩时析出。',
      causes: ['上样缓冲液咪唑浓度过低导致弱结合杂蛋白滞留', '大肠杆菌裂解液粘度过高或表达温度太高', '纯化缓冲液盐浓度/pH 不匹配蛋白等电点', '缺少还原剂导致表面半胱氨酸二硫键聚集'],
      checks: ['确认结合与洗涤缓冲液是否含 20–40 mM 咪唑梯度', '对比全菌、上清与沉淀电泳条带判定可溶性', '核算目标蛋白等电点（pI）与缓冲液 pH 差值', '观察浓缩前溶液浊度与 Benzonase 消化充分度'],
      fixes: ['降低诱导温度至 16–18°C 并降低 IPTG 浓度', '加入溶菌酶、Benzonase 与无 EDTA 抑制剂', '优化咪唑梯度洗涤并在缓冲液中添加 0.5–1 mM TCEP', '亲和洗脱后及时串联 SEC 进一步精纯除聚'],
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
      ],
      bundleHint: '建议查看“重组表达与 Ni-NTA 纯化入门/补货”配齐无 EDTA 抑制剂、咪唑与 TCEP。',
      inquiryNote: '蛋白纯化难点：杂蛋白多或沉淀。需要 Ni-NTA 填料、无 EDTA 抑制剂、Benzonase 与超滤管建议。',
    },
  ],
  productLinks: [
    { label: '标签抗体', href: '/products/catalog?sub=标签抗体&application=WB' },
    { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
    { label: 'Biotin偶联试剂盒', href: '/products/catalog?sub=Biotin偶联试剂盒' },
    { label: '重组蛋白', href: '/products/catalog?sub=重组蛋白' },
  ],
  protocols: [
    { label: 'SPR / Biacore 亲和力动力学测定指南', href: '/protocols/spr-biacore-kinetics', description: '芯片偶联、DMSO 溶剂校正与 ka/kd/KD 动力学拟合。' },
    { label: 'BLI / Octet 无标记亲和与表位分箱指南', href: '/protocols/bli-octet-kinetics', description: '传感器装载、快速筛选与 Epitope Binning 策略。' },
    { label: 'PROTAC / 分子胶靶向降解评价指南', href: '/protocols/protac-molecular-glue-degradation', description: 'DC50/Dmax 测定、钩状效应识别与蛋白酶体挽救验证。' },
    { label: 'CETSA 细胞热转变分析实验指南', href: '/protocols/cetsa-thermal-shift-assay', description: '完整细胞内药物-靶蛋白直接结合热稳定验证。' },
    { label: '大肠杆菌重组蛋白 Ni-NTA 亲和纯化指南', href: '/protocols/ecoli-recombinant-protein-ni-nta', description: 'IPTG 低温诱导、超声破菌与咪唑梯度洗脱纯化。' },
    { label: 'SEC 分子排阻色谱寡聚态均一性质控指南', href: '/protocols/sec-protein-oligomer-qc', description: '评估单体比例、分子量与聚集体残留。' },
    { label: '单颗粒冷冻电镜负染与玻化制样指南', href: '/protocols/cryo-em-sample-prep-vitrification', description: '负染初筛颗粒分散度与 Vitrification 冷冻制样要点。' },
    { label: 'GST Pull-down 体外直接互作验证指南', href: '/protocols/gst-pulldown-direct-interaction', description: '重组融合蛋白直接物理结合检测与对照设计。' },
    { label: '免疫共沉淀（Co-IP）实验指南', href: '/protocols/coip', description: '生理条件下蛋白复合物富集与 WB 互作验证。' },
  ],
  analysisSoftware: [
    { label: 'UniProt', href: 'https://www.uniprot.org/', description: 'EMBL-EBI 等共建的权威蛋白序列、结构域与翻译后修饰数据库。', category: '蛋白信息', licenseLabel: 'CC BY 4.0' },
    { label: 'ExPASy ProtParam', href: 'https://web.expasy.org/protparam/', description: '免费在线理化参数计算工具，快速估算分子量、等电点（pI）、消光系数与不稳定指数。', category: '蛋白信息', licenseLabel: '免费在线工具' },
    { label: 'STRING', href: 'https://string-db.org/', description: '公共蛋白-蛋白相互作用网络数据库，辅助挖掘候选互作伙伴与 E3 连接酶通路。', category: '互作网络', licenseLabel: 'CC BY 4.0' },
    { label: 'BioGRID', href: 'https://thebiogrid.org/', description: '人工审编的开放蛋白与遗传互作数据库，适合检索已知复合物实验证据。', category: '互作网络', licenseLabel: '开放数据库' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源科研图像处理软件，用于定量 PROTAC 降解及 CETSA 热转变 WB 条带灰度。', category: '条带定量', licenseLabel: 'GPL-2.0' },
    ...computationalMolecularResearchTools,
  ],
  supportLinks: [
    { label: '蛋白组学与质谱场景', href: '/scenes/proteomics-mass-spec', description: 'Co-IP 质谱联用与全局降解蛋白质组学验证入口。' },
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: 'PROTAC 降解与 CETSA 条带显影及背景排查参考。' },
    { label: '联系我们', href: '/contact', description: '需要抑制剂对照、标签抗体、偶联试剂盒或纯化填料协助时可留言。' },
  ],
  brands: ['Thermo Fisher', 'Sigma-Aldrich', 'Cytiva', 'Abcam', 'CST', 'Proteintech', '近岸蛋白'],
  faqs: [
    { question: 'SPR 和 BLI 测出来的 KD 值可以直接横向比较吗？', answer: '即使同一对分子，因微流路传质、固定方式、缓冲液盐度及温度差异，绝对 KD 可能存在数倍偏差；建议在同一平台统一条件下比较相对排序。' },
    { question: '做 CETSA 实验时一定要用高浓度的抑制剂吗？', answer: '通常先用明显高于生化 IC50 的 saturating 浓度（如 1–10 μM，兼顾无溶解沉淀和短时无毒性）做初步热位移筛查，确认有偏移后再补做等温剂量反应（ITDRF）。' },
    { question: '验证 PROTAC 是否通过泛素-蛋白酶体降解需要哪些必备对照？', answer: '建议至少设置溶媒 DMSO 对照、MG132（阻断蛋白酶体）或 MLN4924（阻断 Cullin-RING E3 活性）挽救组，以及只含弹头/配体的竞争抑制对照组。' },
  ],
  bundles: proteinBiophysicsTpdBundles,
};

const cellMetabolismDeathScene: SceneDefinition = {
  slug: 'cell-metabolism-death',
  title: '细胞代谢与死亡机制',
  eyebrow: '细胞代谢',
  summary: '覆盖 Seahorse XF 线粒体能量代谢、铁死亡脂质过氧化、自噬流双标追踪、膜电位/ROS 检测、克隆形成与细胞衰老染色。',
  icon: Flame,
  accentClass: 'bg-rose-50 text-rose-700 border-rose-100',
  overview: [
    { title: '适用范围', description: '整合细胞能量代谢（OCR/ECAR）、线粒体功能、氧化应激、多种程序性死亡（凋亡/铁死亡）、自噬流通量与衰老/克隆评估。' },
    { title: '机制确证', description: '死亡表型判定不能依赖单一指标，需联合特异性抑制剂挽救（如 Fer-1、Z-VAD-FMK、Nec-1）及分子标志物交叉验证。' },
    { title: '动态追踪', description: '自噬流检测必须对比溶酶体阻断（BafA1/CQ）前后 LC3B-II 增量或双荧光（mRFP-GFP-LC3）淬灭差值。' },
    { title: '数据归一化', description: '代谢测定（Seahorse、GSH、MDA、ATP）须严格依据细胞计数、Hoechst 核荧光或 BCA 总蛋白量完成组间归一化。' },
  ],
  workflow: [
    {
      title: '表型初筛、代谢状态与克隆评估',
      description: '利用细胞活力、平板克隆/软琼脂、SA-β-gal 衰老染色及 Seahorse OCR/ECAR 初筛细胞代谢重编程与命运变化。',
      checks: ['铺板细胞密度处于对数生长期', 'Seahorse 无缓冲液 pH 精确校正至 7.4', 'SA-β-gal 显色液 pH 严格控制在 6.0', '设置阳性对照与归一化染色方案'],
      outputs: ['增殖、克隆形成率或衰老阳性率数据', '线粒体基础/最大呼吸与糖酵解能力曲线', '下游机制聚焦方向'],
      productLinks: [
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
        { label: 'Seahorse XF 代谢指南', href: '/protocols/seahorse-xf-ocr-ecar' },
        { label: 'SA-β-gal 衰老染色指南', href: '/protocols/cellular-senescence-sa-beta-gal' },
        { label: '克隆形成与软琼脂指南', href: '/protocols/colony-formation-soft-agar' },
      ],
    },
    {
      title: '线粒体膜电位与 ROS 氧化应激检测',
      description: '通过 JC-1/TMRE 评估线粒体膜电位去极化，结合 DCFH-DA 与 MitoSOX 区分胞质与线粒体来源活性氧。',
      checks: ['探针全程避光加载并及时用无酚红缓冲液洗净', '配备 CCCP 或 H2O2 阳性对照核验通道', '上机或成像时间窗一致防探针光漂白', '避开高荧光培养基成分干扰'],
      outputs: ['膜电位红绿比例或 TMRE 荧光均值', '胞内与线粒体 ROS 变化对比', '线粒体损伤时间窗口'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '膜电位与 ROS 检测指南', href: '/protocols/mitochondrial-membrane-potential-ros' },
      ],
    },
    {
      title: '自噬流动态与死亡通路鉴别',
      description: '联合 BafA1 溶酶体阻断、mRFP-GFP-LC3 双标、Annexin V/PI 与 BODIPY C11 脂质过氧化区分自噬、凋亡与铁死亡。',
      checks: ['自噬阻断剂（BafA1/CQ）浓度与时程适宜', '铁死亡同步测定 GSH/MDA 或 FerroOrange 亚铁', 'Annexin V/PI 染色严格控制消化损伤', '记录单荧光通道补偿与荧光阈值'],
      outputs: ['LC3B-II 通量增量与双标黄/红点统计', '脂质过氧化 510/590 荧光偏移比率', '凋亡早期/晚期分群图'],
      productLinks: [
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '铁死亡脂质过氧化指南', href: '/protocols/ferroptosis-lipid-peroxidation' },
        { label: '自噬流检测指南', href: '/protocols/autophagy-flux-assay' },
        { label: 'Annexin V 凋亡指南', href: '/protocols/annexin-v-apoptosis' },
      ],
    },
    {
      title: '特异性抑制剂挽救与蛋白复核',
      description: '使用通路特异抑制剂验证死亡/应激因果关系，并通过 GPX4、SLC7A11、LC3B、p62、OXPHOS 抗体完成蛋白层面闭环。',
      checks: ['并行设置 Fer-1/Z-VAD-FMK/Nec-1 等挽救对照', '抑制剂自身本底毒性对照已排除', 'WB 裂解加入蛋白酶/磷酸酶抑制剂', '所有生化指标按总蛋白或细胞数归一化'],
      outputs: ['可发表的机制挽救与正交验证证据链', '代谢关键蛋白表达定量图', '批次优化记录'],
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
      ],
    },
  ],
  decisionPoints: [
    {
      title: 'JC-1 还是 TMRE 测线粒体膜电位',
      description: 'JC-1 双波长比率可部分抵消细胞大小差异，但通道跨度宽且易受聚集影响；多色流式联检时单色远红/橙红染料 TMRE 更易配通道。',
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '膜电位与 ROS 指南', href: '/protocols/mitochondrial-membrane-potential-ros' },
      ],
    },
    {
      title: '如何严格证明发生了铁死亡',
      description: '除 BODIPY C11 脂质过氧化升高及 GPX4/GSH 下降外，必须展示 Fer-1/Lip-1 或 DFO 能显著挽救细胞死亡，而 Z-VAD/Nec-1 无效。',
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: '铁死亡脂质过氧化指南', href: '/protocols/ferroptosis-lipid-peroxidation' },
      ],
    },
    {
      title: '为什么单看 LC3B-II 升高不能说明自噬增强',
      description: 'LC3B-II 升高既可能是自噬体生成增多，也可能是溶酶体降解受阻导致堆积；需结合 BafA1 阻断比较前后差值及 mRFP-GFP-LC3 双标。',
      productLinks: [
        { label: '自噬流检测指南', href: '/protocols/autophagy-flux-assay' },
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
      ],
    },
    {
      title: 'Seahorse 呼吸抑制剂浓度为何需先滴定',
      description: 'FCCP 过低无法激发最大呼吸，过高则会直接崩溃线粒体膜电位压低 OCR；新细胞株正式上机前必须先做 FCCP 浓度滴定。',
      productLinks: [
        { label: 'Seahorse XF 指南', href: '/protocols/seahorse-xf-ocr-ecar' },
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
      ],
    },
    {
      title: 'SA-β-gal 衰老染色假阳性怎么避开',
      description: '细胞过度汇合接触抑制会诱发非衰老性 β-半乳糖苷酶假阳性，务必控制密度处于亚融合状态（约 50%–70%），并严控 pH 在 6.0。',
      productLinks: [
        { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
        { label: 'SA-β-gal 染色指南', href: '/protocols/cellular-senescence-sa-beta-gal' },
      ],
    },
  ],
  difficulties: [
    {
      id: 'bodipy-weak-shift',
      label: 'BODIPY C11 脂质过氧化位移不明显',
      symptom: 'RSL3/Erastin 处理组与对照组在绿色氧化通道几乎无差异。',
      causes: ['处理时间过长导致死细胞膜破裂探针外漏', '培养液血清含抗氧化成分或酚红干扰', '探针孵育超时导致非特异光氧化升高基线', '缺少阳性对照核验流式/荧光补偿'],
      checks: ['在显微镜下观察处理组是否仍有大部分贴壁活细胞', '核对孵育时是否切换为无酚红无血清缓冲液', '检查 FITC/PE 双通道荧光串色补偿设置', '设置 RSL3/Fer-1 对照验证动态范围'],
      fixes: ['将采样时间前移至明显死亡发生前的早中期窗口', '严格限制 C11 加载时间为 20–30 分钟并全程避光', '用不含抗氧化剂的 HBSS 清洗并在 1 小时内完成上机', '同步测定 GSH/MDA 生化指标做正交互证'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
      ],
      bundleHint: '推荐“铁死亡机制鉴定与自噬流双标方案”，补齐 C11、GSH/MDA 与 Fer-1 挽救对照。',
      inquiryNote: '铁死亡难点：BODIPY C11 位移不明显。需要脂质过氧化探针、阳性诱发/挽救剂与 GSH/MDA 试剂盒建议。',
    },
    {
      id: 'seahorse-flat-ocr',
      label: 'Seahorse OCR 曲线平坦 / 孔间差异大',
      symptom: '加药后呼吸无明显下跌或回弹，平行复孔误差棒过大。',
      causes: ['传感器探针卡未提前水化或加药孔内残留气泡', '细胞在无 CO2 平衡过程中脱壁或密度不均', 'FCCP 浓度不适导致解偶联失败或线粒体崩解', '细胞数未做孔间归一化校正'],
      checks: ['确认无缓冲检测液当日调 pH 并经 37°C 无 CO2 平衡', '检查悬浮/弱贴壁细胞是否预包被 PDL', '核查加药前显微成像各孔细胞单层均匀度', '回看孔内 Hoechst 核计数归一化后 CV 值'],
      fixes: ['悬浮/脆弱株提前做 PDL 包被并轻柔换液', '新细胞系先做 FCCP 多梯度预实验', '规范移液角度避免卡匣加药口出现气泡', '强制执行上机后原位 Hoechst 或蛋白归一化'],
      productLinks: [
        { label: '小分子化合物', href: '/products/catalog?sub=小分子化合物' },
        { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
      ],
      bundleHint: '建议查看“Seahorse XF 能量代谢方案”，配齐检测底物、呼吸链抑制剂与归一化试剂。',
      inquiryNote: '能量代谢难点：OCR 曲线异常或波动大。需要呼吸链抑制剂包、PDL 包被与归一化方案建议。',
    },
    {
      id: 'autophagy-flux-ambiguous',
      label: '自噬流 LC3B-II 与 p62 变化矛盾',
      symptom: '处理后 LC3B-II 升高但 p62 不降反升，难以判定激活还是阻断。',
      causes: ['处理同时损伤了溶酶体酸化导致降解阻断', '未设置 BafA1/CQ 阻断对照直接解读静态条带', '细胞处于应激诱导 p62 转录上调期', '转印膜孔径不适（LC3B 约 14–16 kDa 小蛋白漏膜）'],
      checks: ['核对 WB 是否使用 0.22 μm PVDF 膜防止小蛋白穿透', '对比「药物+BafA1」与「单用 BafA1」的 LC3B-II 增量', '用 qPCR 排查 p62 是否因 Nrf2 等通路发生转录诱导', '检查处理细胞内溶酶体 pH 或组织蛋白酶活性'],
      fixes: ['改用 0.22 μm PVDF 膜缩短转膜时间', '补做 mRFP-GFP-LC3 双荧光斑点定量（黄点 vs 红点）', '增设 2 h/6 h/12 h 多时间点观察早期动态通量', '配合 LysoTracker 等探针核验溶酶体酸性状态'],
      productLinks: [
        { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
        { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
      ],
      bundleHint: '推荐配齐 LC3B/p62 抗体、BafA1 与 0.22 μm PVDF 膜进行完整通量验证。',
      inquiryNote: '自噬流难点：LC3B-II 与 p62 矛盾。需要阻断剂、双标验证及小分子量 WB 转膜建议。',
    },
  ],
  productLinks: [
    { label: '细胞健康检测试剂盒', href: '/products/catalog?sub=细胞健康检测试剂盒' },
    { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
    { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
    { label: '分子探针', href: '/products/catalog?sub=分子探针' },
  ],
  protocols: [
    { label: 'Seahorse XF 能量代谢（OCR / ECAR）实测指南', href: '/protocols/seahorse-xf-ocr-ecar', description: '线粒体压力与糖酵解压力实测、加药顺序及归一化。' },
    { label: '铁死亡脂质过氧化与抑制剂挽救实验指南', href: '/protocols/ferroptosis-lipid-peroxidation', description: 'BODIPY 581/591 C11、GSH/MDA 与 Fer-1 挽救规范。' },
    { label: '细胞自噬流检测（阻断与双标追踪）指南', href: '/protocols/autophagy-flux-assay', description: 'LC3B-II 溶酶体阻断定量与 mRFP-GFP-LC3 双荧光判读。' },
    { label: '线粒体膜电位与活性氧（ROS）检测指南', href: '/protocols/mitochondrial-membrane-potential-ros', description: 'JC-1/TMRE 与 DCFH-DA/MitoSOX 联检与补偿参考。' },
    { label: '细胞衰老 SA-β-gal（pH 6.0）染色指南', href: '/protocols/cellular-senescence-sa-beta-gal', description: '避免密度假阳性的标准固定显色与成像定量。' },
    { label: '平板克隆形成与软琼脂生长实验指南', href: '/protocols/colony-formation-soft-agar', description: '锚定依赖与非依赖克隆形成、结晶紫定量流程。' },
    { label: 'Annexin V / PI 流式凋亡检测指南', href: '/protocols/annexin-v-apoptosis', description: '凋亡早晚期区分与消化损伤控制。' },
  ],
  analysisSoftware: [
    { label: 'FerrDb', href: 'http://www.zhounan.org/ferrdb/', description: '公共铁死亡调控基因、标志物与小分子数据库，便于快速筛选候选机制靶点。', category: '死亡机制', licenseLabel: '公共数据库' },
    { label: 'CellProfiler', href: 'https://cellprofiler.org/', description: 'BSD-3 开源高通量细胞图像定量分析软件，适合批量统计 mRFP-GFP-LC3 双标斑点与衰老细胞比例。', category: '图像定量', licenseLabel: 'BSD-3' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源图像处理工具，用于结晶紫克隆面积、SA-β-gal 染色与线粒体形态定量。', category: '图像定量', licenseLabel: 'GPL-2.0' },
    { label: 'MetaboAnalyst', href: 'https://www.metaboanalyst.ca/', description: '开源代谢组与通路富集分析平台，适合整合 OCR/ECAR 与代谢物矩阵做功能富集。', category: '代谢分析', licenseLabel: '开源平台' },
    { label: 'Reactome', href: 'https://reactome.org/', description: 'CC BY 4.0 开放生物通路数据库，检索糖酵解、三羧酸循环、氧化磷酸化与铁死亡通路。', category: '通路数据库', licenseLabel: 'CC BY 4.0' },
    { label: 'KEGG Pathway', href: 'https://www.genome.jp/kegg/pathway.html', description: '经典代谢与信号通路参考图谱，辅助规划下游代谢酶活与蛋白验证位点。', category: '通路数据库', licenseLabel: '公共参考' },
  ],
  supportLinks: [
    { label: '流式细胞术场景', href: '/scenes/flow-cytometry', description: 'JC-1、BODIPY C11、Annexin V/PI 流式多色通道搭配与补偿。' },
    { label: 'Western Blot 场景', href: '/scenes/western-blot', description: 'LC3B、p62、GPX4 及 OXPHOS 蛋白条带检测与小分子膜材选择。' },
    { label: '联系我们', href: '/contact', description: '需要荧光探针、代谢生化盒或小分子挽救剂组合选型时可留言。' },
  ],
  brands: ['Thermo Fisher', 'Abcam', 'CST', 'Sigma-Aldrich', 'Promega', 'Proteintech', 'Biosharp'],
  faqs: [
    { question: '检测胞内脂质过氧化为什么建议避开长时间高浓度处理？', answer: '铁死亡进程较快，严重质膜破裂后细胞会失去脂质膜定位与荧光保留能力，因此必须在明显崩解前（通常细胞开始皱缩早期）采样才能拿到清晰信号偏移。' },
    { question: '平板克隆形成和软琼脂克隆有什么核心区别？', answer: '平板克隆衡量贴壁细胞在低密度下的持续存活增殖能力；软琼脂克隆用于评估细胞在脱离基质锚定后（非锚定依赖）的恶性转化与成瘤潜能。' },
    { question: '做自噬 WB 时为什么经常推荐 0.22 μm PVDF 膜？', answer: 'LC3B-I/II 分子量仅约 14–16 kDa，使用常规 0.45 μm 膜在大电流或长时间转膜下极易发生穿透漏膜（Blow-through），导致信号丢失或定量失真。' },
  ],
  bundles: cellMetabolismDeathBundles,
};

const neuroscienceModelOrganismsScene: SceneDefinition = {
  slug: 'neuroscience-model-organisms',
  title: '神经科学与模式生物',
  eyebrow: '神经模式',
  summary: '聚焦原代神经元/胶质细胞培养、小鼠脑立体定位与膜片钳、神经行为学，以及斑马鱼与果蝇遗传成像模型。',
  icon: Brain,
  accentClass: 'bg-purple-50 text-purple-700 border-purple-100',
  overview: [
    { title: '与全身成像互补', description: '本场景专攻中枢神经环路、原代神经细胞、电生理行为学及斑马鱼/果蝇模式生物；大小鼠全身给药、荷瘤及多模态活体成像请查阅「小动物实验与成像」。' },
    { title: '原代与环路', description: '涵盖原代海马/皮层神经元、摇床纯化星形/小胶质细胞、脑立体定位病毒注射、经心灌注与急性脑片全细胞膜片钳。' },
    { title: '模式生物优势', description: '利用斑马鱼一细胞期显微注射与透明幼鱼药筛、果蝇 GAL4/UAS 二元条件遗传与脑肠全组织 IF 加速体内功能解析。' },
    { title: '批次一致性', description: '重点把控 B27 添加剂批次、脑区坐标/灌注固定质量、ACSF 渗透压/pH 及模式生物饲养光周期与温度。' },
  ],
  workflow: [
    {
      title: '细胞培养或模式生物品系准备',
      description: '包被爬片分离原代神经元/胶质细胞；同步建立果蝇 GAL4/UAS 杂交或采集斑马鱼一细胞期胚胎。',
      checks: ['PDL 包被充分洗净并确认无毒性残留', 'B27/GlutaMAX 为已验证批次', '果蝇处女蝇收集与杂交温度（18/25/29°C）明确', '斑马鱼受精卵发育同期且 E3 液新鲜'],
      outputs: ['健康原代神经培养体系', '基因型清晰的杂交果蝇或同步斑马鱼胚胎', '饲养与伦理批件记录'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '原代神经元培养指南', href: '/protocols/primary-neuron-culture' },
        { label: '胶质细胞摇床纯化指南', href: '/protocols/primary-astrocyte-microglia-culture' },
        { label: '果蝇杂交与处女蝇指南', href: '/protocols/drosophila-crosses-virgin-collection' },
      ],
    },
    {
      title: '环路递送、显微注射与在体造模',
      description: '执行小鼠脑立体定位 AAV 注射或光纤/套管埋置，以及斑马鱼一细胞期 mRNA/Morpholino/RNP 显微注射。',
      checks: ['Bregma/Lambda 调平误差及注射速度受控', '术中麻醉深度、保温垫与护眼膏就位', '斑马鱼注射针尖口径与液滴体积经标尺校准', '设置空白/对照病毒或未注射胚胎对照'],
      outputs: ['精确脑区表达或植入动物队列', '显微注射存活与畸形率记录', '术后镇痛护理追踪表'],
      productLinks: [
        { label: '病毒包装与核酸递送场景', href: '/scenes/viral-delivery-lnp' },
        { label: '小鼠脑立体定位指南', href: '/protocols/mouse-stereotaxic-brain-injection' },
        { label: '斑马鱼胚胎显微注射指南', href: '/protocols/zebrafish-embryo-microinjection' },
      ],
    },
    {
      title: '电生理记录、行为学与幼鱼药筛',
      description: '开展急性脑片全细胞膜片钳记录、小鼠旷场/EPM/水迷宫行为测试或斑马鱼幼鱼高通量小分子活体成像筛选。',
      checks: ['ACSF 碳氧混合气持续饱和且渗透压/pH 匹配', '行为学前充分适应环境并控制声光气味干扰', '斑马鱼幼鱼 PTU 防色素时机准确', '各实验组随机化与盲法分析安排'],
      outputs: ['兴奋/抑制突触电流与动作电位曲线', '运动轨迹、焦虑及空间记忆定量指标', '幼鱼高内涵药筛表型矩阵'],
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '脑片膜片钳记录指南', href: '/protocols/brain-slice-whole-cell-patch-clamp' },
        { label: '神经行为学测试指南', href: '/protocols/rodent-behavioral-oft-epm-mwm' },
        { label: '斑马鱼幼鱼药筛指南', href: '/protocols/zebrafish-larval-drug-imaging' },
      ],
    },
    {
      title: '经心灌注、全组织解剖与成像验证',
      description: '通过 PBS 冲血与 4% PFA 经心灌注获取脑片，或显微解剖果蝇成虫脑/中肠完成 Whole-mount IF 共聚焦验证。',
      checks: ['灌注冲血彻底后切换 4% PFA，动物肢体变硬', '脑组织蔗糖梯度沉底后防脱切片', '果蝇脑肠解剖完整、抗体穿透封闭时间充足', '验证病毒注射位点、光纤埋置轨与目标神经元标记'],
      outputs: ['注射位点/环路共定位高清荧光图', '全组织三维 Z-stack 成像数据', '神经细胞谱系与激活标志物（c-Fos）定量'],
      productLinks: [
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
        { label: '经心灌注固定指南', href: '/protocols/rodent-anesthesia-transcardial-perfusion' },
        { label: '果蝇脑肠全组织 IF 指南', href: '/protocols/drosophila-brain-gut-wholemount-if' },
      ],
    },
  ],
  decisionPoints: [
    {
      title: '原代神经元 vs 胶质细胞摇床纯化',
      description: '原代神经元取材于胚胎/新生早期且需 Ara-C 抑制胶质分裂；星形/小胶质则依赖含血清培养与分步摇床振荡剥离纯化。',
      productLinks: [
        { label: '原代神经元培养指南', href: '/protocols/primary-neuron-culture' },
        { label: '胶质细胞纯化指南', href: '/protocols/primary-astrocyte-microglia-culture' },
      ],
    },
    {
      title: '小鼠中枢神经研究与全身动物成像边界',
      description: '脑立体定位、电生理、灌注切片与行为学聚焦中枢功能；若涉及皮下/原位荷瘤、代谢炎症全身药效及多模态活体成像，请联动小动物成像场景。',
      productLinks: [
        { label: '小动物实验与成像场景', href: '/scenes/small-animal-imaging' },
      ],
    },
    {
      title: '斑马鱼、果蝇还是小鼠模型',
      description: '果蝇适合低成本大规模遗传互作筛选；斑马鱼兼顾脊椎动物器官透明与高通量化合物药筛；小鼠适合复杂行为学与环路光遗传学。',
      productLinks: [
        { label: '斑马鱼胚胎显微注射', href: '/protocols/zebrafish-embryo-microinjection' },
        { label: '果蝇 GAL4/UAS 杂交', href: '/protocols/drosophila-crosses-virgin-collection' },
      ],
    },
    {
      title: '膜片钳电极内液与 ACSF 配制细节',
      description: '外液 ACSF 需实时通 95% O2 / 5% CO2 维持 pH 7.3–7.4；记录前核对内液高纯 ATP/GTP、EGTA 缓冲与微渗压（280–290 mOsm）。',
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '脑片膜片钳指南', href: '/protocols/brain-slice-whole-cell-patch-clamp' },
      ],
    },
    {
      title: '行为学顺序为什么不能随便打乱',
      description: '应激强度低的旷场（OFT）优先执行，其次高架十字迷宫（EPM），最后做高应激的 Morris 水迷宫，避免前序恐惧干扰后序基线。',
      productLinks: [
        { label: '神经行为学测试指南', href: '/protocols/rodent-behavioral-oft-epm-mwm' },
      ],
    },
  ],
  difficulties: [
    {
      id: 'neuron-low-survival',
      label: '原代神经元贴壁差或早衰死亡',
      symptom: 'DIV 3–7 天神经元突触萎缩、胞体变圆脱落或胶质过度占满视野。',
      causes: ['PDL 包被清洗不净产生残余毒性', '组织酶解超时或吹打过猛产生机械损伤', 'B27 批号活性波动或培养基渗透压偏高', '胚胎离开母体时间过长缺氧酸化'],
      checks: ['复查 PDL 包被后无菌水漂洗次数与晾干时间', '记录冰上解剖耗时与 Papain 消化时长', '确认换液方式为半量轻柔换液（避免全换抽干）', '核对 Ara-C 添加时间节点与浓度'],
      fixes: ['改用预冷含 HEPES 缓冲液快速解剖减少酸中毒', '选用温和 Papain + DNase I 并控制宽口吹打力度', '锁定经预测试高存活的 B27 批号并实行半量换液', '按密度精准控制 DIV 2–3 天 Ara-C 抑制窗口'],
      productLinks: [
        { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
        { label: '细胞培养器皿', href: '/products/catalog?sub=细胞培养器皿' },
      ],
      bundleHint: '建议查看“原代神经元培养入门/补货”，重点锁定 B27 批号与 PDL 包被体系。',
      inquiryNote: '神经培养难点：神经元贴壁差或早衰。需要锁批 B27、PDL 包被、Papain/DNase I 建议。',
    },
    {
      id: 'stereotaxic-off-target',
      label: '立体定位注射偏靶或光纤脱落',
      symptom: '灌注验证发现病毒表达偏离目标核团，或动物清醒后帽体松脱。',
      causes: ['颅骨 Bregma/Lambda 前后左右未完全调平', '进针速度过快引发脑组织弹性形变下陷', '注射完毕停针时间不足造成病毒沿针道回流', '颅骨表面擦拭不干或缺少固定颅骨钉'],
      checks: ['核对成年小鼠品系体重及对应标准脑图谱坐标', '检查调平误差是否控制在 ±0.03–0.05 mm 内', '确认注射流速 ≤50–100 nL/min 且留针 ≥5–10 分钟', '检查颅骨钉固定深度与牙科水泥凝固状态'],
      fixes: ['在定位前重新标定耳棒水平度与前囟后囟高度差', '先用染料（如 DiI 或墨水）验证新坐标再正式打病毒', '严格分段慢速退针并擦干颅骨表面出血', '合理布置骨钉三角支撑提高光纤/套管长期稳固性'],
      productLinks: [
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
        { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      ],
      bundleHint: '推荐“小鼠脑立体定位注射与灌注方案”，补齐牙科水泥、颅骨钉与 PFA/蔗糖验证耗材。',
      inquiryNote: '脑立体定位难点：注射偏靶或脱落。需要毛细管、牙科水泥、颅骨钉与灌注验证耗材建议。',
    },
    {
      id: 'zebrafish-drosophila-if',
      label: '模式生物注射畸形或全组织 IF 穿透差',
      symptom: '斑马鱼胚胎高死亡/畸形，或果蝇脑/肠内部荧光抗体信号微弱。',
      causes: ['mRNA/RNP 注射浓度过高或错过了 1 细胞期窗口', '斑马鱼胚胎注射针口过粗造成卵黄破裂', '果蝇全组织 IF 固定过硬或 Triton 通透封闭不足', '标本内部自发荧光与抗体非特异粘附'],
      checks: ['核对显微注射是否严格控制在受精后一细胞阶段', '检查胚胎培养液 E3 清洁度及每日换液清理死卵', '复核果蝇脑肠固定时长（通常 20–30 min）与 PBST 浓度', '检查抗淬灭封片剂与共聚焦激光穿透深度'],
      fixes: ['先做剂量梯度标定注射液无毒安全上限', '采用梯度拉针并配合酚红示踪控制注射体积', '延长全组织一抗 4°C 摇床孵育至 48–72 h 并加强洗涤', '调整封闭血清比例降低外壳与气管自发荧光干扰'],
      productLinks: [
        { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
        { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
      ],
      bundleHint: '建议查看“斑马鱼/果蝇与脑片电生理联用”方案，配齐毛细管、E3/PTU 与 Whole-mount IF 试剂。',
      inquiryNote: '模式生物难点：注射存活低或全组织染色穿透差。需要硼硅酸毛细管、E3/PTU 与 IF 封片建议。',
    },
  ],
  productLinks: [
    { label: '细胞培养试剂', href: '/products/catalog?sub=细胞培养试剂' },
    { label: '专用实验耗材', href: '/products/catalog?sub=专用实验耗材' },
    { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
    { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
  ],
  protocols: [
    { label: '原代海马与皮层神经元无血清培养指南', href: '/protocols/primary-neuron-culture', description: '包被、分离、维持换液与突触成熟质控流程。' },
    { label: '原代星形/小胶质细胞摇床振荡纯化指南', href: '/protocols/primary-astrocyte-microglia-culture', description: '混合胶质培养与分步摇床分离纯化操作。' },
    { label: '小鼠脑立体定位注射与埋置手术指南', href: '/protocols/mouse-stereotaxic-brain-injection', description: '坐标调平、AAV 微量递送及光纤/套管固定。' },
    { label: '急性脑片全细胞膜片钳电生理记录指南', href: '/protocols/brain-slice-whole-cell-patch-clamp', description: '切片准备、碳氧灌流与高阻封接记录要点。' },
    { label: '小鼠经典神经行为学测试规范指南', href: '/protocols/rodent-behavioral-oft-epm-mwm', description: '旷场 OFT、高架十字迷宫 EPM 与 Morris 水迷宫。' },
    { label: '小鼠麻醉镇痛与经心灌注固定指南', href: '/protocols/rodent-anesthesia-transcardial-perfusion', description: 'PBS 冲血、4% PFA 灌注取脑与脏器后固定。' },
    { label: '斑马鱼胚胎收集与一细胞期显微注射指南', href: '/protocols/zebrafish-embryo-microinjection', description: 'E3 培养与 mRNA/Morpholino/RNP 注射标定。' },
    { label: '斑马鱼幼鱼高通量药筛与活体成像指南', href: '/protocols/zebrafish-larval-drug-imaging', description: '96 孔药筛阵列、低熔点琼脂糖包埋与荧光定量。' },
    { label: '果蝇饲养、处女蝇收集与 GAL4/UAS 杂交指南', href: '/protocols/drosophila-crosses-virgin-collection', description: '平衡子识别、处女蝇分拣与二元条件遗传杂交。' },
    { label: '果蝇脑与中肠全组织免疫荧光指南', href: '/protocols/drosophila-brain-gut-wholemount-if', description: '成虫脑/肠显微解剖、Whole-mount IF 穿透染色与封片。' },
  ],
  analysisSoftware: [
    { label: 'Allen Brain Atlas', href: 'https://portal.brain-map.org/', description: '开放脑图谱与基因表达参考数据库，辅助校验小鼠脑立体定位核团坐标与神经细胞分型。', category: '脑图谱', licenseLabel: '开放数据' },
    { label: 'DeepLabCut', href: 'https://github.com/DeepLabCut/DeepLabCut', description: 'LGPL-3.0 开源深度学习动物姿态追踪框架，用于行为学无标记运动轨迹与姿势定量。', category: '行为学分析', licenseLabel: 'LGPL-3.0' },
    { label: 'SpikeInterface', href: 'https://spikeinterface.readthedocs.io/', description: 'MIT 开源电生理信号预处理、漂移校正与 Spike Sorting 统一分析生态。', category: '电生理分析', licenseLabel: 'MIT' },
    { label: 'pyABF', href: 'https://swharden.com/pyabf/', description: 'MIT 开源 Python 库，用于批量读取与分析膜片钳 ABF 原始电流/电压波形数据。', category: '电生理分析', licenseLabel: 'MIT' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源图像分析平台，用于神经元树突 Sholl 分析、c-Fos 计数与斑马鱼荧光定量。', category: '图像定量', licenseLabel: 'GPL-2.0' },
    { label: 'napari', href: 'https://napari.org/', description: 'BSD-3 开源多维图像浏览器，适合观察果蝇脑肠 Z-stack 与透明化全脑三维成像。', category: '三维成像', licenseLabel: 'BSD-3' },
    { label: 'ZFIN', href: 'https://zfin.org/', description: '斑马鱼模式生物权威基因、品系与发育表型公共数据库。', category: '模式生物库', licenseLabel: '公共数据库' },
    { label: 'FlyBase', href: 'https://flybase.org/', description: '黑腹果蝇权威基因组、GAL4/UAS 驱动品系、突变体与文献注释数据库。', category: '模式生物库', licenseLabel: 'CC BY 4.0' },
    { label: 'Virtual Fly Brain', href: 'https://www.virtualflybrain.org/', description: '开源交互式果蝇脑神经环路与 GAL4 表达图谱查询平台。', category: '模式生物库', licenseLabel: '开源平台' },
  ],
  supportLinks: [
    { label: '小动物实验与成像场景', href: '/scenes/small-animal-imaging', description: '大小鼠全身给药、荷瘤疾病模型与活体生物发光/多模态成像参考。' },
    { label: '免疫荧光场景', href: '/scenes/immunofluorescence', description: '脑片及组织多通道荧光抗体选择与通道防串色。' },
    { label: '联系我们', href: '/contact', description: '需要神经培养试剂、模式生物专用耗材或定位耗材选型时可留言。' },
  ],
  brands: ['Thermo Fisher', 'Sigma-Aldrich', 'Abcam', 'CST', 'RWD', 'Biosharp', 'Labselect'],
  faqs: [
    { question: '「神经科学与模式生物」和「小动物实验与成像」怎么分工使用？', answer: '涉及原代神经元/胶质、脑立体定位 AAV 注射、脑片膜片钳、神经行为学以及斑马鱼和果蝇模型请在本场景检索；涉及全身药效给药、肿瘤/代谢疾病模型与多模态活体光学/CT/MRI 成像请前往「小动物实验与成像」。' },
    { question: '原代神经元培养为什么推荐锁批 B27 添加剂？', answer: 'B27 含多种神经营养因子与抗氧化成分，不同生产批次对低密度海马神经元突触成熟和长期存活影响明显，锁定已验证批号能显著提高重复性。' },
    { question: '斑马鱼高通量药筛前为什么常加 PTU？', answer: 'PTU 可抑制幼鱼黑色素合成，维持受精后 2–5 天鱼体高度透明，避免色素遮挡心脏、血管与荧光报告蛋白的活体成像信号。' },
  ],
  bundles: neuroscienceModelOrganismsBundles,
};

const plantBiologyScene: SceneDefinition = {
  slug: 'plant-biology',
  title: '植物分子与生理实验',
  eyebrow: '植物实验',
  summary: '覆盖拟南芥/烟草原生质体 PEG 转化、农杆菌瞬时与蘸花转化、BiFC/LCI 蛋白互作、CTAB 高多糖多酚提取及叶绿素荧光/ROS 染色。',
  icon: Sprout,
  accentClass: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  overview: [
    { title: '适用范围', description: '专为植物分子遗传、蛋白定位互作、逆境生理及多糖多酚难提组织设计的实验指南与材料方案。' },
    { title: '高质核酸', description: '针对淀粉、多糖与多酚丰富的成熟叶片、根茎或果实，借助 CTAB/PVP/β-巯基乙醇清除干扰并保证 PCR 与测序质量。' },
    { title: '转化与互作', description: '灵活选择原生质体 PEG-Ca²⁺ 瞬时表达、本氏烟草农杆菌注射（BiFC/LCI）或拟南芥蘸花法稳定遗传转化。' },
    { title: '生理表型', description: '结合暗适应叶绿素荧光参数（Fv/Fm）与 DAB/NBT 原位活性氧染色，直观呈现植物光合损伤及氧化应激响应。' },
  ],
  workflow: [
    {
      title: '植物材料准备与高纯核酸提取',
      description: '采集健康嫩叶或特定逆境处理组织，液氮速冻研磨后使用 CTAB 或多糖多酚专提体系获得洁净 DNA/RNA。',
      checks: ['植物株龄、光周期与采样时间点一致（防昼夜节律波动）', '液氮预冷研钵或研磨珠彻底粉碎防解冻降解', '多酚易褐化组织补加 PVP/PVPP 或 β-巯基乙醇', '检测 A260/280 与 A260/230 排除多糖盐残留'],
      outputs: ['无褐化洁净基因组 DNA 或完整总 RNA', '纯度与完整性电泳记录', '可复现植物基因型/表达模板'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '温度、冷却与常用工具', href: '/products/catalog?sub=温度、冷却与常用工具' },
        { label: 'CTAB 高多糖多酚提取指南', href: '/protocols/plant-ctab-dna-polysaccharide-rna' },
      ],
    },
    {
      title: '原生质体转化与农杆菌递送',
      description: '酶解叶肉细胞制备高活性原生质体执行 PEG 转化，或利用乙酰丁香酮诱导农杆菌开展烟草注射及拟南芥蘸花。',
      checks: ['酶解用叶片处于嫩绿健壮阶段且无病害', '纤维素酶/离析酶现配并经温和过滤澄清', '农杆菌 OD600 与乙酰丁香酮重悬静置时间达标', '蘸花液含适量蔗糖与 Silwet L-77 湿润剂'],
      outputs: ['高转化率原生质体荧光样本', '烟草瞬时表达叶片或 T0 蘸花收种植株', '转化效率阳性对照记录'],
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '过滤与分离耗材', href: '/products/catalog?sub=过滤与分离耗材' },
        { label: '原生质体 PEG 转化指南', href: '/protocols/plant-protoplast-peg-transformation' },
        { label: '农杆菌注射与蘸花指南', href: '/protocols/agrobacterium-infiltration-floral-dip' },
      ],
    },
    {
      title: '植物活体蛋白互作验证（BiFC / LCI）',
      description: '在本氏烟草叶片同一注射区内共表达成对融合蛋白，结合共聚焦 BiFC 荧光与 D-荧光素 LCI 化学发光验证互作。',
      checks: ['同时设置空载/突变蛋白阴性对照及已知阳性对', '不同菌液混合比平衡蛋白表达水平', 'LCI 涂抹 D-荧光素后短暂暗处理消除叶绿素自发荧光', '必要时补充 anti-GFP/Tag WB 证实阴性组蛋白正常表达'],
      outputs: ['亚细胞定位与 BiFC/LCI 互作图像', '荧光强度定量与重复叶片统计', '正交阴性对照表达证实记录'],
      productLinks: [
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
        { label: '标签抗体', href: '/products/catalog?sub=标签抗体&application=WB' },
        { label: 'BiFC / LCI 互作指南', href: '/protocols/plant-bifc-split-luc-interaction' },
      ],
    },
    {
      title: '光合生理与活性氧原位表型检测',
      description: '暗适应后测定叶绿素荧光 Fv/Fm，配合 DAB（H2O2）/ NBT（O2·⁻）抽真空染色脱色评估逆境响应。',
      checks: ['Fv/Fm 测试前叶片充分暗适应（通常 20–30 min）', 'DAB/NBT 染色时真空渗透彻底消除气泡阻挡', '染色完成后充分乙醇沸煮脱色暴露清晰棕/蓝斑', '保留对照与处理组同一拍摄光线与白平衡参数'],
      outputs: ['Fv/Fm 假彩图与数值统计表', 'DAB/NBT 叶片原位 ROS 染色高清对照图', '生理生化指标汇总'],
      productLinks: [
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
        { label: '酶活检测试剂盒', href: '/products/catalog?sub=酶活检测试剂盒' },
        { label: '叶绿素荧光与 ROS 染色指南', href: '/protocols/plant-chlorophyll-fluorescence-ros' },
      ],
    },
  ],
  decisionPoints: [
    {
      title: '选原生质体瞬时转化还是烟草注射',
      description: '原生质体适合快速高通量验证亚细胞定位与双荧光素酶启动子活性；烟草农杆菌注射操作更简便、成本低，适合 BiFC/LCI 互作和蛋白提取。',
      productLinks: [
        { label: '原生质体 PEG 转化指南', href: '/protocols/plant-protoplast-peg-transformation' },
        { label: '农杆菌瞬时注射指南', href: '/protocols/agrobacterium-infiltration-floral-dip' },
      ],
    },
    {
      title: 'BiFC 与 LCI 互补怎么搭配减少假阳性',
      description: 'BiFC 自发重构背景较高，必须配严谨阴性对照；推荐与可逆、信噪比极高的 LCI（Split-LUC）互相验证，并检查 fusion 蛋白表达水平。',
      productLinks: [
        { label: 'BiFC / LCI 互作指南', href: '/protocols/plant-bifc-split-luc-interaction' },
        { label: '分子探针', href: '/products/catalog?sub=分子探针' },
      ],
    },
    {
      title: '多糖多酚组织用常规柱提还是 CTAB',
      description: '常规裂解液易被植物淀粉胶体和多酚氧化产物堵柱或降解 RNA；顽拗材料优先选 CTAB/PVP/LiCl 沉淀法或专用多糖多酚植物提取盒。',
      productLinks: [
        { label: 'CTAB 高多糖多酚提取指南', href: '/protocols/plant-ctab-dna-polysaccharide-rna' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
    },
    {
      title: 'DAB 和 NBT 分别检测什么活性氧',
      description: 'DAB 被过氧化氢（H2O2）氧化形成红棕色沉淀；NBT 被超氧阴离子（O2·⁻）还原生成深蓝色甲臜斑点，常配合用于区分氧化应激来源。',
      productLinks: [
        { label: '叶绿素荧光与 ROS 染色指南', href: '/protocols/plant-chlorophyll-fluorescence-ros' },
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
      ],
    },
    {
      title: '拟南芥蘸花提高阳性率的要点',
      description: '剪除首批已授粉果荚后 5–7 天新抽花序最易侵染；避免过久暗培养导致植株徒长黄化，隔 1 周重复蘸花可进一步提升 T1 筛选阳性率。',
      productLinks: [
        { label: '农杆菌蘸花转化指南', href: '/protocols/agrobacterium-infiltration-floral-dip' },
      ],
    },
  ],
  difficulties: [
    {
      id: 'plant-rna-brown',
      label: '植物提取褐化、粘稠或 A260/230 极低',
      symptom: '核酸沉淀呈棕褐色胶冻状、难溶解，或 qPCR 扩增受严重抑制。',
      causes: ['多酚氧化酶迅速氧化酚类与核酸交联', '成熟叶片/果实富含多糖果胶共沉淀', '液氮研磨过程中样本意外解冻', '洗涤液乙醇挥发或残留异硫氰酸胍/酚盐'],
      checks: ['观察研磨匀浆是否迅速变黄褐', '核对样本量与提取液比例是否过高（避免超载）', '复查 A260/230 比值（正常约 1.8–2.2）', '检查是否在裂解前新鲜加入 β-巯基乙醇/DTT 和 PVP'],
      fixes: ['改用 CTAB-LiCl 或多糖多酚专用提取试剂盒', '裂解阶段额外补充 1%–2% 不溶性 PVPP 吸附多酚', '全程保持深低温快磨，适当减少单管投料量', '增加一次 75% 乙醇洗涤并充分晾干后重悬'],
      productLinks: [
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
      ],
      bundleHint: '推荐“植物遗传转化与核酸提取启动/补货”，配备 CTAB/PVP 原料及多糖多酚专用柱。',
      inquiryNote: '植物提取难点：核酸褐化或多糖污染。需要 CTAB/PVPP、多糖多酚专用提取盒与研磨耗材建议。',
    },
    {
      id: 'protoplast-fragile',
      label: '原生质体裂解碎裂 / 转化效率低',
      symptom: '镜下碎片多、圆整叶肉细胞少，或 PEG 转化后荧光细胞不足 10%。',
      causes: ['甘露醇渗透压不匹配导致细胞涨破或皱缩', '叶片过老/强光脱水造成酶解效率低且活力差', '质粒纯度低含内毒素或细菌基因组污染', '使用了普通细口吸头暴力吹打造成机械破裂'],
      checks: ['核对酶解液与 W5/WI/MMg 溶液的甘露醇浓度', '检查 PEG4000 批号是否受潮氧化且现配现用', '复测质粒浓度（通常 >1 μg/μL，A260/280 约 1.8–1.9）', '观察转移全程是否使用剪口/宽口低吸附吸头'],
      fixes: ['选用健壮短日照幼嫩叶片切成 0.5–1 mm 细条真空酶解', '采用无内毒素纯化柱浓缩高纯质粒减少毒害', '控制 PEG 孵育时间（10–15 min）并缓慢逐滴稀释', '使用 2 mL 圆底管温和重悬减少角部剪切力'],
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      ],
      bundleHint: '建议查看“原生质体 PEG 转化与 BiFC/LCI 方案”，配齐 R10 酶系、PEG4000 与无内毒素提取。',
      inquiryNote: '原生质体难点：碎裂或转化效率低。需要 Cellulase/Macerozyme R10、PEG4000 与宽口管耗材建议。',
    },
    {
      id: 'ros-stain-uneven',
      label: 'DAB/NBT 染色不均或脱色不彻底',
      symptom: '叶缘深染内部空白，或叶绿素残余绿底遮盖棕/蓝斑点难以定量。',
      causes: ['叶片表面蜡质疏水，未抽真空导致染液无法渗透', 'DAB 工作液未调节至微酸性或暴露于强光下自氧化', '乙醇脱色温度偏低或未及时更换新乙醇', '取样叶片大小与发育时期差异过大'],
      checks: ['确认染色管是否置于真空干燥器抽气排泡直至叶片下沉', '检查 DAB 溶液 pH（通常 3.8 左右助溶并避光）', '复查脱色乙醇澄清度与沸水浴时间', '确认叶片剪口对称与对照植株同期光温条件'],
      fixes: ['在染液中添加微量（0.05%–0.1%）Tween-20 破除蜡质张力', '反复温和抽气—放气 2–3 次确保染液浸透叶肉间隙', '使用 95% 乙醇沸水浴脱色并更换 1–2 次至叶片完全泛白', '统一放置白底光板以固定曝光拍摄供 ImageJ 定量'],
      productLinks: [
        { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
        { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
      ],
      bundleHint: '推荐“植物逆境生理与群体筛选”方案，配齐 DAB/NBT、分析纯乙醇与酶活检测试剂盒。',
      inquiryNote: '植物染色难点：DAB/NBT 渗透不均或脱色不全。需要 DAB/NBT 染液、乙醇与生化检测试剂盒建议。',
    },
  ],
  productLinks: [
    { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
    { label: '常规化学试剂', href: '/products/catalog?sub=常规化学试剂' },
    { label: '分子探针', href: '/products/catalog?sub=分子探针' },
    { label: '代谢检测试剂盒', href: '/products/catalog?sub=代谢检测试剂盒' },
  ],
  protocols: [
    { label: '拟南芥/烟草叶肉原生质体酶解与 PEG 转化指南', href: '/protocols/plant-protoplast-peg-transformation', description: '高活性叶肉原生质体制备、渗透平衡与 PEG-Ca²⁺ 转化。' },
    { label: '农杆菌叶片瞬时注射与拟南芥蘸花转化指南', href: '/protocols/agrobacterium-infiltration-floral-dip', description: '本氏烟草瞬时表达与拟南芥 Floral Dip 稳定转化。' },
    { label: '植物蛋白互作活体验证（BiFC / LCI）指南', href: '/protocols/plant-bifc-split-luc-interaction', description: '双分子荧光互补与荧光素酶互补成像对照设计及定量。' },
    { label: '高多糖多酚植物组织 CTAB 与总 RNA 提取指南', href: '/protocols/plant-ctab-dna-polysaccharide-rna', description: '克服淀粉多糖和褐化干扰的高质量 DNA/RNA 抽提。' },
    { label: '植物叶绿素荧光 Fv/Fm 与 DAB/NBT 染色指南', href: '/protocols/plant-chlorophyll-fluorescence-ros', description: '暗适应光合参数测定及叶片原位活性氧真空渗透染色。' },
  ],
  analysisSoftware: [
    { label: 'TAIR', href: 'https://www.arabidopsis.org/', description: '拟南芥信息资源权威库，检索基因注释、T-DNA 插入突变体、表达谱与种子品系。', category: '植物数据库', licenseLabel: '公共参考' },
    { label: 'Phytozome', href: 'https://phytozome-next.jgi.doe.gov/', description: 'JGI 植物比较基因组学门户，覆盖数十种作物与模式植物的基因组序列和同源基因家族。', category: '植物数据库', licenseLabel: '开放门户' },
    { label: 'PlantCARE', href: 'https://bioinformatics.psb.ugent.be/webtools/plantcare/html/', description: '植物顺式作用调控元件在线数据库，用于预测启动子区域的激素与逆境响应元件。', category: '调控分析', licenseLabel: '免费在线工具' },
    { label: 'PlantCV', href: 'https://plantcv.danforthcenter.org/', description: 'MIT 开源 Python 植物表型图像分析工具包，适合自动提取叶面积、黄化比率与染色斑点定量。', category: '表型定量', licenseLabel: 'MIT' },
    { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/', description: 'GPL 开源科研图像处理套件，适合 DAB/NBT 斑点灰度和 BiFC 荧光定量分析。', category: '表型定量', licenseLabel: 'GPL-2.0' },
    { label: 'CHOPCHOP', href: 'https://chopchop.cbu.uib.no/', description: 'MIT 开源 CRISPR sgRNA 设计工具，支持拟南芥、水稻、大豆、烟草等植物基因组。', category: '基因编辑', licenseLabel: 'MIT' },
    { label: 'NCBI Primer-BLAST', href: 'https://www.ncbi.nlm.nih.gov/tools/primer-blast/', description: '公共特异性引物设计与全基因组脱靶核验工具，适合 RT-qPCR 和转基因鉴定。', category: '引物设计', licenseLabel: '公共服务' },
    { label: 'UGENE', href: 'https://ugene.net/', description: 'GPL-2.0 开源序列比对与载体构建套件，辅助植物双元表达载体（pCAMBIA/pGreen 等）设计。', category: '克隆构建', licenseLabel: 'GPL-2.0' },
  ],
  supportLinks: [
    { label: '分子生物学场景', href: '/scenes/molecular-biology', description: '双元载体构建、RT-qPCR 定量与基因型鉴定引物参考。' },
    { label: 'CRISPR 基因编辑场景', href: '/scenes/crispr-gene-editing', description: '植物 Cas9 靶点设计与转化编辑验证流程联动。' },
    { label: '联系我们', href: '/contact', description: '需要纤维素酶/离析酶、CTAB/PVP、荧光素或抗性筛选试剂协助时可留言。' },
  ],
  brands: ['Sigma-Aldrich', 'Thermo Fisher', 'Takara', 'Biosharp', 'Labselect', 'Abcam', 'QIAGEN'],
  faqs: [
    { question: '为什么拟南芥叶片提取总 RNA 常常比动物细胞更容易降解或扩增失败？', answer: '植物液泡中富含多糖、单宁和多酚化合物，研磨时易氧化交联核酸或抑制反转录酶；选用多糖多酚专用方案并新鲜补加 β-巯基乙醇/PVPP 可显著改善。' },
    { question: 'BiFC 和 LCI 验证植物蛋白互作时一定要测 Fusion 蛋白表达吗？', answer: '非常建议。若阴性对照组荧光弱仅仅是因为蛋白未成功表达或降解，会误判为阳性互作有效，配合抗 GFP/LUC 或标签抗体做 WB 核验能大幅提升结论严谨度。' },
    { question: '测叶绿素荧光 Fv/Fm 前为什么必须先暗适应？', answer: '只有让光系统 II（PSII）反应中心在黑暗中充分氧化处于开放状态，测得的初始荧光 F0 与最大荧光 Fm 才能真实反映最大光化学量子效率，避免环境光压低数值。' },
  ],
  bundles: plantBiologyBundles,
};

export const scenes: SceneDefinition[] = [
  {
    slug: 'western-blot',
    title: 'Western Blot',
    eyebrow: '蛋白表达检测与验证',
    summary: '验证蛋白表达、分子量、修饰状态和处理组差异。',
    icon: BarChart3,
    accentClass: 'bg-blue-50 text-blue-700 border-blue-100',
    overview: [
      { title: '实验用途', description: '验证目标蛋白表达、分子量、修饰状态和处理组差异。' },
      { title: '材料准备', description: '一抗/二抗、显影体系、膜材、Marker、裂解和定量试剂。' },
      { title: '首次实验', description: '优先补齐一抗、二抗、ECL、膜、Marker、裂解液和洗膜试剂。' },
      { title: '补货记录', description: '按已验证抗体、ECL、PVDF 膜和缓冲液记录补货。' },
    ],
    workflow: [
      {
        title: '样本裂解与定量',
        description: '选择裂解液、抑制剂和 BCA 试剂，确认上样量一致。',
        checks: ['样本来源和处理组已记录', '裂解液匹配细胞/组织类型', '蛋白酶或磷酸酶抑制剂现用现加', 'BCA 标准曲线和上样量已确认'],
        outputs: ['统一浓度的蛋白样本', '可追溯的样本处理记录', '可用于后续复购的裂解和定量清单'],
        productLinks: [
          { label: '裂解液', href: '/products/catalog?sub=裂解液' },
          { label: 'BCA 定量试剂', href: '/products/catalog?q=BCA' },
          { label: '抑制剂', href: '/products/catalog?q=inhibitor' },
        ],
      },
      {
        title: '电泳与转膜',
        description: '按蛋白分子量选择胶浓度、膜材和转膜条件。',
        checks: ['目标蛋白分子量已确认', '胶浓度或预制胶规格匹配', 'PVDF/NC 膜材选择明确', '转膜后有总蛋白或 Ponceau S 复核'],
        outputs: ['分离清晰的蛋白条带', '转膜效率判断结果', '膜材和转膜条件记录'],
        productLinks: [
          { label: 'PVDF 膜', href: '/products/catalog?q=PVDF' },
          { label: '蛋白 Marker', href: '/products/catalog?q=marker' },
          { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
        ],
      },
      {
        title: '封闭与抗体孵育',
        description: '匹配一抗来源、二抗宿主和封闭体系，降低非特异背景。',
        checks: ['一抗应用包含 WB 和目标物种', '二抗宿主和标记类型匹配', '封闭液适合目标类型', '一抗/二抗稀释比例已做记录'],
        outputs: ['抗体孵育条件表', '可复用的一抗/二抗组合', '背景控制策略'],
        productLinks: [
          { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
          { label: 'HRP偶联二抗', href: '/products/catalog?sub=HRP偶联二抗' },
          { label: '封闭液', href: '/products/catalog?sub=WB辅助试剂' },
        ],
      },
      {
        title: '显影与复核',
        description: '根据丰度选择 ECL 灵敏度，并配置内参和阳性对照。',
        checks: ['内参条带稳定', '阳性/阴性对照可解释', '曝光时间未过曝', 'ECL 灵敏度匹配目标丰度'],
        outputs: ['可解释的目标条带', '内参归一化基础', '下一次复购的显影和对照需求'],
        productLinks: [
          { label: 'ECL 发光液', href: '/products/catalog?sub=WB辅助试剂' },
          { label: '内参抗体', href: '/products/catalog?sub=内参抗体&application=WB' },
          { label: '阳性对照', href: '/products/catalog?q=positive%20control' },
          { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/' },
        ],
      },
    ],
    decisionPoints: [
      {
        title: '一抗是否已验证 WB',
        description: '优先选择明确标注 WB 应用、样本物种和文献引用的抗体。',
        productLinks: [
          { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
          { label: '内参抗体', href: '/products/catalog?sub=内参抗体&application=WB' },
        ],
      },
      {
        title: '目标蛋白丰度',
        description: '低丰度目标建议搭配高灵敏 ECL、低背景封闭液和阳性对照。',
        productLinks: [
          { label: '高灵敏 ECL', href: '/products/catalog?sub=WB辅助试剂' },
          { label: '阳性对照', href: '/products/catalog?q=positive%20control' },
        ],
      },
      {
        title: '膜材与转膜条件',
        description: '按分子量选择 PVDF 或 NC 膜，并记录转膜条件便于复购对照。',
        productLinks: [
          { label: 'PVDF 膜', href: '/products/catalog?q=PVDF' },
          { label: '蛋白 Marker', href: '/products/catalog?q=marker' },
        ],
      },
      {
        title: '二抗与封闭体系',
        description: '二抗宿主需与一抗来源匹配；背景高时可换低背景封闭液或交叉吸附二抗。',
        productLinks: [
          { label: 'HRP偶联二抗', href: '/products/catalog?sub=HRP偶联二抗' },
          { label: '封闭液', href: '/products/catalog?sub=WB辅助试剂' },
        ],
      },
      {
        title: '复购是否需要批次备注',
        description: '关键项目建议保留品牌、货号、批号或近批次需求，便于数据可比。',
        productLinks: [
          { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
          { label: '选购组合', href: '#bundle-selector' },
        ],
      },
    ],
    difficulties: [
      {
        id: 'weak-signal',
        label: '条带弱 / 没有条带',
        symptom: '曝光后目标条带很弱，或内参正常但目标蛋白不可见。',
        causes: ['目标蛋白丰度低或样本裂解不充分', '一抗不适用于 WB 或稀释比例过高', '转膜效率不足，特别是高分子量蛋白', 'ECL 灵敏度不够或底物失效'],
        checks: ['确认一抗说明书是否标注 WB、物种和样本类型', '检查内参、阳性对照和上样量是否正常', '用 Ponceau S 或总蛋白染色确认转膜', '缩短一抗稀释倍数或延长孵育时间做小范围对比'],
        fixes: ['优先补充高验证等级一抗和阳性对照', '低丰度目标改用高灵敏 ECL', '高分子量蛋白延长转膜或调整膜材', '加入蛋白酶/磷酸酶抑制剂保护样本'],
        productLinks: [
          { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
          { label: '高灵敏 ECL', href: '/products/catalog?sub=WB辅助试剂' },
          { label: '阳性对照相关产品', href: '/products/catalog?q=positive%20control' },
        ],
        bundleHint: '推荐从“进阶 WB 初购组合”开始，重点补一抗验证、阳性对照和高灵敏显影。',
        inquiryNote: 'Western Blot 难点：条带弱/无条带。需要协助筛选 WB 验证一抗、高灵敏 ECL、阳性对照和转膜相关试剂。',
      },
      {
        id: 'high-background',
        label: '背景高 / 杂带多',
        symptom: '整张膜发灰、杂带很多，目标条带不清晰或重复性差。',
        causes: ['封闭体系不匹配或封闭时间不足', '一抗/二抗浓度过高', '洗膜强度不足', '抗体特异性不够或样本降解'],
        checks: ['分别降低一抗和二抗浓度，不要一次改太多变量', '比较 BSA、脱脂奶粉和商业封闭液', '延长 TBST 洗膜时间并确认 Tween 浓度', '查看同靶点抗体的 WB 图片和引用记录'],
        fixes: ['换低背景封闭液或优化封闭条件', '选择交叉吸附二抗减少非特异信号', '补充新鲜 TBST、封闭液和抑制剂', '同靶点准备替代品牌做验证'],
        productLinks: [
          { label: 'HRP偶联二抗', href: '/products/catalog?sub=HRP偶联二抗' },
          { label: '封闭/洗膜试剂', href: '/products/catalog?sub=WB辅助试剂' },
          { label: '同靶点抗体筛选', href: '/products/catalog?sub=WB抗体&application=WB' },
        ],
        bundleHint: '推荐“进阶 WB 复购补货”，优先补低背景封闭体系、二抗和已验证抗体。',
        inquiryNote: 'Western Blot 难点：背景高/杂带多。需要低背景封闭液、交叉吸附二抗、TBST 和同靶点替代抗体建议。',
      },
      {
        id: 'phospho-unstable',
        label: '磷酸化信号不稳定',
        symptom: '同一处理组磷酸化条带波动大，复现实验时强弱不一致。',
        causes: ['样本处理没有及时抑制磷酸酶', '磷酸化抗体特异性或保存状态不稳定', '处理时间窗和样本收集节奏不一致', '总蛋白和磷酸化蛋白没有成对验证'],
        checks: ['裂解时是否加入磷酸酶抑制剂', '同时检测 total protein 和 phospho protein', '确认刺激/抑制处理时间点是否固定', '避免反复冻融抗体和样本'],
        fixes: ['补充磷酸酶抑制剂和低温裂解流程', '选择成对验证的 phospho/total 抗体', '建立阳性处理对照', '关键抗体按小包装或分装管理'],
        productLinks: [
          { label: '磷酸化抗体', href: '/products/catalog?sub=磷酸化抗体&application=WB' },
          { label: '蛋白酶/磷酸酶抑制剂', href: '/products/catalog?q=phosphatase%20inhibitor' },
          { label: '内参抗体', href: '/products/catalog?sub=内参抗体&application=WB' },
        ],
        bundleHint: '推荐“专家 WB 初购组合”，把磷酸化保护体系和成对抗体一起配置。',
        inquiryNote: 'Western Blot 难点：磷酸化信号不稳定。需要 phospho/total 抗体、磷酸酶抑制剂、阳性对照和样本保护方案。',
      },
    ],
    productLinks: [
      { label: 'WB抗体', href: '/products/catalog?sub=WB抗体&application=WB' },
      { label: 'WB辅助试剂', href: '/products/catalog?sub=WB辅助试剂' },
      { label: 'HRP偶联二抗', href: '/products/catalog?sub=HRP偶联二抗' },
      { label: '裂解液', href: '/products/catalog?sub=裂解液' },
    ],
    protocols: [
      { label: 'Western Blot 实验指南', href: '/protocols/western-blot', description: '从蛋白提取到显影的完整流程。' },
      { label: '免疫沉淀 IP/Co-IP', href: '/protocols/immunoprecipitation', description: '用于蛋白互作和富集验证。' },
      { label: '磷酸化蛋白检测', href: '/products/catalog?sub=磷酸化抗体&application=WB', description: '保护磷酸化状态并降低背景。' },
    ],
    analysisSoftware: [
      ...antibodyPublicResources,
      {
        label: 'ImageJ/Fiji',
        href: 'https://imagej.net/software/fiji/',
        description: 'GPL 开源科研图像处理套件，适合 WB 条带灰度密度定量、滚球背景扣除、ROI 框选与批量分析。',
        category: '条带定量',
        licenseLabel: 'GPL-2.0',
      },
    ],
    supportLinks: [
      { label: '实验与支持', href: '/support', description: '常见问题、售后与实验协助入口。' },
      { label: '常见问题', href: '/support?tab=faqs', description: '采购、账户与实验相关问答汇总。' },
      { label: '开放平台', href: '/open-platform', description: '面向机构采购、目录对接和长期供货协作。' },
    ],
    brands: ['Abcam', 'CST', 'Proteintech', 'Thermo Fisher', 'Bio-Rad'],
    faqs: [
      { question: '第一次做 WB 应该先买什么？', answer: '先对照上方「实验流程」与「选型决策」，补齐一抗、二抗、ECL、膜、Marker、裂解液、BCA、封闭液和 TBST。' },
      { question: '复购时如何控制成本？', answer: '优先补 ECL、膜、二抗、TBST 等消耗品；已验证一抗建议保持品牌和批次备注。' },
      { question: '低丰度蛋白怎么选？', answer: '选择高特异性一抗、高灵敏 ECL、低背景封闭体系，并增加阳性对照；可参考疑难协助中的条带弱场景。' },
    ],
    bundles: wbBundles,
  },
  {
    slug: 'elisa',
    title: 'ELISA',
    eyebrow: '酶联免疫吸附试验',
    summary: '定量检测血清、血浆、细胞上清和组织匀浆样本。',
    icon: TestTube,
    accentClass: 'bg-green-50 text-green-700 border-green-100',
    overview: [
      { title: '实验用途', description: '完成血清、血浆、细胞上清、组织匀浆等样本的定量检测。' },
      { title: '材料准备', description: '试剂盒、标准品、酶标板、洗液、底物和样本处理相关耗材。' },
      { title: '首次实验', description: '优先选择完整试剂盒，减少抗体对、标准曲线和包被条件摸索。' },
      { title: '补货记录', description: '记录已验证指标、同批次需求、检测范围和耗材消耗。' },
    ],
    workflow: [
      {
        title: '确认检测指标',
        description: '明确因子名称、物种、样本类型、预期浓度和检测范围。',
        checks: ['指标英文名和别名已确认', '物种和样本类型已确认', '预期浓度或文献范围已确认', '是否需要高灵敏检测已判断'],
        outputs: ['可筛选的指标关键词', '样本类型和物种约束', '检测范围需求'],
        productLinks: [
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: '高灵敏 ELISA', href: '/products/catalog?q=high%20sensitivity%20ELISA' },
        ],
      },
      {
        title: '选择试剂盒类型',
        description: '按夹心法、竞争法、预包被板或抗体对匹配实验目标。',
        checks: ['夹心法/竞争法是否适合目标分子', '是否需要预包被板', '说明书是否验证目标样本', '是否需要抗体对做方法开发'],
        outputs: ['试剂盒类型判断', '候选品牌和货号', '是否需要定制或方法开发'],
        productLinks: [
          { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
          { label: '竞争法ELISA', href: '/products/catalog?sub=竞争法ELISA' },
          { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        ],
      },
      {
        title: '样本与标准曲线',
        description: '规划稀释倍数、重复孔、标准品梯度和质控样本。',
        checks: ['标准品复溶和梯度方案已确定', '样本预稀释倍数已规划', '重复孔数量满足统计需求', '质控样本或桥接样本已准备'],
        outputs: ['标准曲线设计', '样本加样计划', '辅助试剂和耗材清单'],
        productLinks: [
          { label: '标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
          { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
          { label: '板材耗材', href: '/products/catalog?q=ELISA%20plate' },
          { label: 'ELISA 曲线拟合计算器', href: '#elisa-calculator' },
        ],
      },
      {
        title: '读数与复购管理',
        description: '记录品牌、货号、批次、检测范围和复购时的现货需求。',
        checks: ['读板波长和终止时间一致', 'CV 和 R2 达到项目标准', '品牌/货号/批号已记录', '后续样本量和复购周期已估算'],
        outputs: ['可复用的检测记录', '复购批次需求', '项目备货或授信采购建议'],
        productLinks: [
          { label: 'ELISA 曲线拟合计算器', href: '#elisa-calculator' },
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: '品牌目录', href: '/brands' },
          { label: '选购组合', href: '#bundle-selector' },
        ],
      },
    ],
    decisionPoints: [
      {
        title: '物种和样本是否匹配',
        description: '优先确认说明书中的验证样本类型，复杂样本关注基质效应。',
        productLinks: [
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
        ],
      },
      {
        title: '检测范围是否覆盖预期浓度',
        description: '样本浓度未知时，建议准备预实验或选择更宽检测窗口。',
        productLinks: [
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: '标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        ],
      },
      {
        title: '夹心法还是竞争法',
        description: '多数蛋白因子适合夹心法；小分子、激素等常选竞争法，不确定时可先浏览两类目录。',
        productLinks: [
          { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
          { label: '竞争法ELISA', href: '/products/catalog?sub=竞争法ELISA' },
        ],
      },
      {
        title: '是否需要高灵敏检测',
        description: '目标浓度接近检测下限时，优先选择高灵敏试剂盒或预留预实验小包装。',
        productLinks: [
          { label: '高灵敏 ELISA', href: '/products/catalog?q=high%20sensitivity%20ELISA' },
          { label: '抗体对和标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        ],
      },
      {
        title: '是否需要长期批次稳定',
        description: '大样本项目建议提前备注同批次、近批次或项目备货需求。',
        productLinks: [
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: '选购组合', href: '#bundle-selector' },
        ],
      },
    ],
    difficulties: [
      {
        id: 'range-mismatch',
        label: '标准曲线不好 / 超出范围',
        symptom: '标准曲线 R2 不理想，样本 OD 落在检测范围外，结果无法定量。',
        causes: ['试剂盒检测范围和样本真实浓度不匹配', '标准品复溶、梯度稀释或加样误差', '样本没有做预稀释摸底', '读板波长或终止时间不一致'],
        checks: ['核对说明书检测范围、灵敏度和样本推荐稀释倍数', '用 2-3 个稀释倍数做预实验', '检查标准品复溶体积、梯度和重复孔 CV', '确认酶标仪波长、终止液和读数时间'],
        fixes: ['更换检测范围更匹配的试剂盒', '补充标准品、样本稀释液和重复孔耗材', '样本浓度未知时先做预实验小包装', '大样本前锁定同一品牌和批次'],
        productLinks: [
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: '抗体对和蛋白标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
          { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
        ],
        bundleHint: '可参考「进阶 ELISA 初购组合」，或使用上方选型决策缩小试剂盒范围。',
        inquiryNote: 'ELISA 难点：标准曲线不好/样本超出范围。需要匹配检测范围的试剂盒、标准品、样本稀释液和预实验建议。',
      },
      {
        id: 'matrix-effect',
        label: '复杂样本干扰大',
        symptom: '血清、血浆、组织匀浆或细胞上清结果波动大，稀释后不平行。',
        causes: ['样本基质影响抗原抗体结合或酶反应', '样本处理、离心、冻融次数不一致', '目标指标接近检测下限', '试剂盒没有验证该样本类型'],
        checks: ['确认说明书是否验证对应样本类型', '做稀释线性和平行性测试', '记录采样、离心、冻存和冻融次数', '加入质控样本判断板间差'],
        fixes: ['选择明确支持该样本类型的试剂盒', '补充样本预处理试剂和质控材料', '低丰度指标选择高灵敏试剂盒', '大样本项目优先要求同批次或项目备货'],
        productLinks: [
          { label: '高灵敏 ELISA', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: '样本预处理/辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
          { label: '质控与标准品', href: '/products/catalog?sub=抗体对和蛋白标准品' },
        ],
        bundleHint: '可参考「专家 ELISA 初购组合」，侧重基质效应、灵敏度与质控配套。',
        inquiryNote: 'ELISA 难点：复杂样本干扰大。需要支持对应样本类型的试剂盒、样本预处理、质控材料和高灵敏方案。',
      },
      {
        id: 'batch-consistency',
        label: '复购批次不一致',
        symptom: '同一指标复购后结果偏移，历史数据和新批次数据难以合并。',
        causes: ['试剂盒批次变化导致标准曲线或回收率偏移', '没有保留上次品牌、货号和批号', '大样本项目分批采购，没有提前锁定备货', '辅助试剂或操作窗口发生变化'],
        checks: ['整理上次品牌、货号、批号、检测范围和样本稀释倍数', '新旧批次做桥接样本对比', '确认辅助试剂、酶标仪和读数窗口是否一致', '评估剩余样本量和后续批量需求'],
        fixes: ['复购时备注同批次/近批次需求', '对大样本项目申请项目备货', '保留桥接质控样本', '批量采购时同步锁定辅助试剂'],
        productLinks: [
          { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
          { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
          { label: '品牌目录', href: '/brands' },
        ],
        bundleHint: '复购时可参考「专家 ELISA 复购补货」组合，或备注批次与备货需求由顾问跟进。',
        inquiryNote: 'ELISA 难点：复购批次不一致。需要同批次/近批次试剂盒、项目备货、质控样本和辅助试剂锁定。',
      },
    ],
    productLinks: [
      { label: 'ELISA试剂盒', href: '/products/catalog?cat=ELISA试剂盒' },
      { label: '夹心法ELISA', href: '/products/catalog?sub=夹心法ELISA' },
      { label: '竞争法ELISA', href: '/products/catalog?sub=竞争法ELISA' },
      { label: 'ELISA辅助试剂', href: '/products/catalog?sub=ELISA辅助试剂' },
    ],
    protocols: [
      { label: 'ELISA 操作指南', href: '/protocols/elisa-sandwich', description: '标准曲线、加样、孵育、洗板和读数。' },
      { label: 'ELISPOT 实验指南', href: '/protocols/elispot', description: '用于细胞分泌因子的单细胞检测。' },
      { label: '抗体对和标准品', href: '/products/catalog?sub=抗体对和蛋白标准品', description: '适合方法开发和定制检测。' },
    ],
    analysisSoftware: [
      {
        label: 'ELISA 曲线拟合计算器',
        href: '/scenes/elisa#elisa-calculator',
        description: '站内免费浏览器本地计算工具，支持标准品 OD 四参数（4PL）拟合、浓度回算、质控提示与结果导出。',
        category: '站内计算器',
        licenseLabel: '站内免费',
      },
    ],
    supportLinks: [
      { label: '实验与支持', href: '/support', description: '常见问题、售后与实验协助入口。' },
      { label: '常见问题', href: '/support?tab=faqs', description: '采购、账户与实验相关问答汇总。' },
      { label: '联系我们', href: '/contact', description: '需要人工协助时可留言，我们会尽快回复。' },
    ],
    brands: ['R&D Systems', 'Abcam', 'Thermo Fisher', 'BioLegend', 'Elabscience'],
    faqs: [
      { question: '不确定选哪款试剂盒？', answer: '先对照页面上方「选型决策」与「检测流程」确认物种、样本类型和检测范围，再至产品中心按类目筛选。' },
      { question: '复购时需要备注什么？', answer: '备注上次品牌、货号、样本类型、同批次需求和项目备货需求，便于核对历史数据。' },
      { question: '复杂样本结果不稳怎么办？', answer: '可先对照本页疑难协助，或通过支持中心说明样本来源与读板数据，协助排查与换型。' },
    ],
    bundles: elisaBundles,
  },
  {
    slug: 'ihc',
    title: 'IHC / 免疫组化',
    eyebrow: '组织定位与表达评估',
    summary: '在 FFPE 与冰冻切片中定位并观察蛋白表达。',
    icon: Microscope,
    accentClass: 'bg-rose-50 text-rose-700 border-rose-100',
    overview: [
      { title: '实验用途', description: '在组织切片中观察目标蛋白定位、表达强度和细胞/组织分布。' },
      { title: '材料准备', description: 'IHC 验证一抗、检测系统、抗原修复液、封闭液、DAB、复染和封片耗材。' },
      { title: '首次实验', description: '先确认样本类型、抗体 IHC 验证、阳性组织对照和检测系统兼容性。' },
      { title: '补货记录', description: '保持固定、修复、抗体批次、显色时间和封片体系一致，降低评分波动。' },
    ],
    workflow: [
      {
        title: '样本与切片确认',
        description: '明确 FFPE 或冰冻切片、固定条件、组织来源和目标蛋白定位。',
        checks: ['组织固定方式和时间已记录', '切片厚度与防脱片需求已确认', '目标蛋白定位和阳性组织已查证', '阴性对照和同型对照需求已规划'],
        outputs: ['样本条件记录', '对照切片需求', '基础耗材清单'],
        productLinks: [
          { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
          { label: '防脱载玻片', href: '/products/catalog?q=adhesion%20slides' },
          { label: '阳性对照', href: '/products/catalog?q=positive%20control' },
        ],
      },
      {
        title: '抗体与检测系统',
        description: '选择 IHC 验证一抗，并匹配宿主、二抗、HRP/AP 或荧光检测系统。',
        checks: ['一抗说明书包含 IHC 或 IHC-P/IHC-Fr 应用', '物种反应性和组织来源匹配', '二抗或聚合物系统匹配一抗宿主', '是否需要 DAB、AP 或荧光检测已确定'],
        outputs: ['一抗候选清单', '检测系统搭配', '对照和替代抗体方案'],
        productLinks: [
          { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
          { label: '二抗', href: '/products/catalog?cat=二抗' },
          { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        ],
      },
      {
        title: '修复与封闭条件',
        description: '按样本和靶点选择柠檬酸或 EDTA 修复、内源酶封闭和非特异封闭。',
        checks: ['抗原修复 pH 和热修复方式已记录', '内源性过氧化物酶封闭已纳入 HRP 流程', '封闭液和抗体稀释液兼容', '洗液体系 PBS/TBS 已统一'],
        outputs: ['可复用修复条件', '封闭和洗涤方案', '背景控制策略'],
        productLinks: [
          { label: '抗原修复液', href: '/products/catalog?q=antigen%20retrieval' },
          { label: '封闭液', href: '/products/catalog?q=blocking%20buffer' },
          { label: 'PBS/TBS', href: '/products/catalog?q=PBS%20TBS' },
        ],
      },
      {
        title: '显色、复染与成像',
        description: '控制 DAB 显色时间、苏木素复染、封片和扫描/显微成像条件。',
        checks: ['DAB 显色时间未过度延长', '苏木素复染和返蓝条件一致', '封片剂匹配明场或荧光成像', '图像采集参数和评分标准已固定'],
        outputs: ['可解释染色图像', '评分和成像记录', '后续复购与批次管理清单'],
        productLinks: [
          { label: 'DAB 显色液', href: '/products/catalog?q=DAB' },
          { label: '封片剂', href: '/products/catalog?q=mounting%20medium' },
          { label: '成像相关试剂', href: '/products/catalog?sub=IHC和成像试剂' },
          { label: 'QuPath', href: 'https://qupath.github.io/' },
          { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/' },
        ],
      },
    ],
    decisionPoints: [
      {
        title: '抗体是否验证 IHC 应用',
        description: '优先选择明确标注 IHC、IHC-P 或 IHC-Fr，并有组织图片或文献支持的抗体。',
        productLinks: [
          { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
          { label: '单抗和重组抗体', href: '/products/catalog?sub=单抗和重组抗体&application=IHC' },
        ],
      },
      {
        title: 'FFPE 还是冰冻切片',
        description: 'FFPE 通常需要抗原修复；冰冻切片更关注固定方式、组织形态和荧光背景。',
        productLinks: [
          { label: '抗原修复液', href: '/products/catalog?q=antigen%20retrieval' },
          { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        ],
      },
      {
        title: '检测系统和显色方式',
        description: '明场 IHC 常用 HRP-DAB；共定位或多重检测可考虑荧光二抗或多重染色体系。',
        productLinks: [
          { label: '二抗', href: '/products/catalog?cat=二抗' },
          { label: 'DAB 显色液', href: '/products/catalog?q=DAB' },
        ],
      },
      {
        title: '阳性和阴性对照是否齐全',
        description: '弱信号或新靶点项目需要阳性组织对照；背景判断需设置无一抗或同型对照。',
        productLinks: [
          { label: '阳性对照', href: '/products/catalog?q=positive%20control' },
          { label: '同型对照', href: '/products/catalog?q=isotype%20control' },
        ],
      },
      {
        title: '是否需要评分一致性',
        description: '大样本或临床队列建议锁定批次、桥接对照切片和统一成像参数。',
        productLinks: [
          { label: '选购组合', href: '#bundle-selector' },
          { label: '联系我们', href: '/contact' },
        ],
      },
    ],
    difficulties: [
      {
        id: 'weak-staining',
        label: '染色弱 / 无信号',
        symptom: '阳性区域信号很淡，或对照组织也没有明确染色。',
        causes: ['一抗未验证 IHC 或稀释过高', '抗原修复条件不足', '组织固定过度或抗原丢失', '检测系统灵敏度不够或底物失效'],
        checks: ['确认一抗应用、组织物种和阳性组织图片', '比较柠檬酸 pH6 与 EDTA pH9 修复条件', '检查阳性组织对照和无一抗对照', '延长一抗孵育或降低稀释倍数做小范围对比'],
        fixes: ['更换 IHC 验证等级更高的一抗', '补充阳性组织对照和高灵敏检测系统', '优化热修复时间和 pH', '更换新鲜 DAB 或底物体系'],
        productLinks: [
          { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
          { label: '抗原修复液', href: '/products/catalog?q=antigen%20retrieval' },
          { label: 'DAB 显色液', href: '/products/catalog?q=DAB' },
        ],
        bundleHint: '推荐从“进阶 IHC 初购组合”开始，重点补 IHC 验证一抗、对照切片和修复体系。',
        inquiryNote: 'IHC 难点：染色弱/无信号。需要 IHC 验证一抗、阳性组织对照、抗原修复液、高灵敏检测系统和 DAB 建议。',
      },
      {
        id: 'high-background',
        label: '背景高 / 非特异染色',
        symptom: '整片发棕、间质或阴性区域染色明显，目标定位难以判断。',
        causes: ['一抗浓度过高或孵育过长', '内源性过氧化物酶或生物素未充分封闭', '封闭液不匹配或洗涤不足', '组织坏死、脱蜡不彻底或切片干片'],
        checks: ['做无一抗对照和同型对照', '降低一抗浓度并缩短孵育时间', '确认 H2O2 封闭和血清封闭步骤', '延长 PBS/TBS 洗涤并检查脱蜡水化流程'],
        fixes: ['补充内源酶封闭液和合适封闭液', '选择聚合物检测系统降低非特异背景', '更换交叉吸附二抗或预吸附抗体', '统一切片脱蜡、水化和洗涤条件'],
        productLinks: [
          { label: '封闭液', href: '/products/catalog?q=blocking%20buffer' },
          { label: '二抗', href: '/products/catalog?cat=二抗' },
          { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
        ],
        bundleHint: '推荐“进阶 IHC 复购补货”，优先补封闭体系、检测系统和已验证抗体。',
        inquiryNote: 'IHC 难点：背景高/非特异染色。需要封闭液、内源酶封闭、聚合物检测系统、二抗和洗涤条件建议。',
      },
      {
        id: 'section-quality',
        label: '脱片 / 边缘染色 / 显色不均',
        symptom: '组织从玻片脱落，边缘颜色更深，或同一切片不同区域信号差异大。',
        causes: ['载玻片附着力不足或烤片不充分', '修复过强导致组织脱落', '孵育液覆盖不均或切片干燥', '手工加液和洗涤节奏不一致'],
        checks: ['使用防脱载玻片并检查烤片条件', '降低修复强度或缩短修复时间', '确保切片全程被液体覆盖', '同批次切片采用统一加液体积和洗涤时间'],
        fixes: ['更换防脱载玻片和新鲜封片耗材', '优化修复方式和缓冲液 pH', '使用湿盒孵育并避免干片', '批量项目可考虑自动染色或统一操作模板'],
        productLinks: [
          { label: '防脱载玻片', href: '/products/catalog?q=adhesion%20slides' },
          { label: '抗原修复液', href: '/products/catalog?q=antigen%20retrieval' },
          { label: '封片剂', href: '/products/catalog?q=mounting%20medium' },
        ],
        bundleHint: '推荐“新手 IHC 初购组合”，把防脱片、修复液、湿盒孵育和封片耗材一起补齐。',
        inquiryNote: 'IHC 难点：脱片/边缘染色/显色不均。需要防脱载玻片、抗原修复条件、湿盒孵育、封片剂和操作一致性建议。',
      },
    ],
    productLinks: [
      { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IHC' },
      { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
      { label: '二抗', href: '/products/catalog?cat=二抗' },
      { label: '抗原修复液', href: '/products/catalog?q=antigen%20retrieval' },
    ],
    protocols: [
      { label: 'IHC 实验指南', href: '/protocols/ihc', description: '脱蜡、水化、抗原修复、封闭、孵育、显色和封片。' },
      { label: '免疫荧光实验指南', href: '/protocols/immunofluorescence', description: '用于荧光二抗、多重标记和共定位观察。' },
      { label: '抗体应用筛选', href: '/products/catalog?sub=IHC和成像抗体&application=IHC', description: '按靶点、物种、组织和 IHC 应用筛选抗体。' },
    ],
    analysisSoftware: [
      ...antibodyPublicResources,
      {
        label: 'QuPath',
        href: 'https://qupath.github.io/',
        description: 'GPL-3.0 开源数字病理全切片图像分析平台，适合 DAB/H&E 染色评分、组织区域标注与阳性细胞定量。',
        category: '组织图像分析',
        licenseLabel: 'GPL-3.0',
      },
      {
        label: 'ImageJ/Fiji',
        href: 'https://imagej.net/software/fiji/',
        description: 'GPL 开源科研图像处理套件，可用于 IHC 颜色反卷积（H-DAB）、光密度定量与批量视场分析。',
        category: '通用图像分析',
        licenseLabel: 'GPL-2.0',
      },
    ],
    supportLinks: [
      { label: '实验与支持', href: '/support', description: '常见问题、售后与实验协助入口。' },
      { label: '常见问题', href: '/support?tab=faqs', description: '采购、账户与实验相关问答汇总。' },
      { label: '联系我们', href: '/contact', description: '需要人工协助时可留言，我们会尽快回复。' },
    ],
    brands: ['Abcam', 'CST', 'Proteintech', 'Thermo Fisher', 'BioLegend'],
    faqs: [
      { question: 'IHC 一抗怎么选？', answer: '优先选择明确标注 IHC/IHC-P/IHC-Fr 的抗体，并核对组织物种、阳性组织图片和文献记录。' },
      { question: 'FFPE 一定要抗原修复吗？', answer: '多数 FFPE 样本需要热修复；修复液 pH 和时间要按抗体说明书或预实验优化。' },
      { question: '背景高先改什么？', answer: '先设置无一抗对照，逐步调整一抗浓度、封闭、内源酶封闭和洗涤条件，避免一次改太多变量。' },
    ],
    bundles: ihcBundles,
  },
  {
    slug: 'immunofluorescence',
    title: '免疫荧光',
    eyebrow: '荧光定位与共定位成像',
    summary: '观察细胞、冰冻切片和部分 FFPE 样本中的荧光定位。',
    icon: Droplets,
    accentClass: 'bg-purple-50 text-purple-700 border-purple-100',
    overview: [
      { title: '实验用途', description: '观察目标蛋白在细胞或组织中的定位、表达差异和多靶点共定位关系。' },
      { title: '材料准备', description: 'IF 验证一抗、荧光二抗、DAPI、固定/通透/封闭、抗淬灭封片和成像耗材。' },
      { title: '首次实验', description: '先确认样本类型、一抗 IF 验证、二抗宿主和显微镜激发/发射通道。' },
      { title: '补货记录', description: '保持抗体批次、荧光通道、封片剂、曝光参数和对照样本一致。' },
    ],
    workflow: [
      {
        title: '样本与固定方式',
        description: '明确贴壁细胞、悬浮细胞、冰冻切片或 FFPE 样本，并选择固定和通透条件。',
        checks: ['样本类型和目标定位已确认', 'PFA、甲醇或丙酮固定方式已选择', '胞内/核内靶点通透条件已规划', '载玻片、爬片或孔板成像方式已确认'],
        outputs: ['样本处理条件记录', '固定/通透材料清单', '成像载体选择'],
        productLinks: [
          { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
          { label: '爬片/载玻片', href: '/products/catalog?q=coverslip' },
          { label: '固定液', href: '/products/catalog?q=paraformaldehyde' },
        ],
      },
      {
        title: '抗体与通道规划',
        description: '按一抗宿主、荧光二抗和显微镜通道设计单标、双标或多标组合。',
        checks: ['一抗说明书包含 IF/ICC 或 IF-Fr 应用', '多靶点一抗宿主不冲突', '二抗荧光通道与显微镜滤块匹配', 'DAPI、FITC/Alexa 488、TRITC/Cy3、Cy5 等通道已分配'],
        outputs: ['抗体与荧光通道表', '二抗搭配方案', '串色风险提示'],
        productLinks: [
          { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
          { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
          { label: '荧光标记试剂盒', href: '/products/catalog?sub=荧光偶联试剂盒' },
          { label: '荧光光谱查看器', href: '/support?tab=spectra' },
        ],
      },
      {
        title: '封闭、孵育与洗涤',
        description: '通过封闭、抗体稀释、避光孵育和洗涤降低背景并保护荧光信号。',
        checks: ['封闭液与二抗宿主兼容', '一抗/二抗稀释比例已记录', '避光孵育和洗涤时间一致', '无一抗对照和单染对照已设置'],
        outputs: ['可复用孵育条件', '背景控制策略', '对照设置清单'],
        productLinks: [
          { label: '封闭液', href: '/products/catalog?q=blocking%20buffer' },
          { label: '抗体稀释液', href: '/products/catalog?q=antibody%20diluent' },
          { label: 'PBS/TBS', href: '/products/catalog?q=PBS%20TBS' },
        ],
      },
      {
        title: '封片与成像',
        description: '选择 DAPI、抗淬灭封片剂和合适曝光参数，记录原始图像用于比较。',
        checks: ['DAPI 或核染通道已设置', '抗淬灭封片剂匹配荧光染料', '曝光、增益和激光强度未过曝', '多通道采集顺序和单染对照已核对'],
        outputs: ['可解释荧光图像', '成像参数记录', '后续复购和批次管理清单'],
        productLinks: [
          { label: 'DAPI', href: '/products/catalog?q=DAPI' },
          { label: '抗淬灭封片剂', href: '/products/catalog?q=antifade%20mounting%20medium' },
          { label: '成像相关试剂', href: '/products/catalog?sub=IHC和成像试剂' },
          { label: 'ImageJ/Fiji', href: 'https://imagej.net/software/fiji/' },
          { label: 'CellProfiler', href: 'https://cellprofiler.org/releases/' },
        ],
      },
    ],
    decisionPoints: [
      {
        title: '一抗是否验证 IF/ICC',
        description: '优先选择明确标注 IF、ICC 或 IF-Fr，并有细胞/组织荧光图像支持的抗体。',
        productLinks: [
          { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
          { label: '单抗和重组抗体', href: '/products/catalog?sub=单抗和重组抗体&application=IF' },
        ],
      },
      {
        title: '一抗宿主是否冲突',
        description: '双标/多标时避免多个一抗来自同一宿主；无法避免时考虑直接偶联或顺序染色。',
        productLinks: [
          { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
          { label: '荧光标记试剂盒', href: '/products/catalog?sub=荧光偶联试剂盒' },
        ],
      },
      {
        title: '通道是否匹配显微镜',
        description: '荧光染料要匹配滤块或激光线，并和 DAPI、FITC、TRITC、Cy5 等通道错开。',
        productLinks: [
          { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
          { label: 'DAPI', href: '/products/catalog?q=DAPI' },
        ],
      },
      {
        title: '样本自发荧光是否明显',
        description: '组织、固定时间长或含血红素/脂褐素样本要预留自发荧光淬灭或远红通道方案。',
        productLinks: [
          { label: '自发荧光淬灭剂', href: '/products/catalog?q=autofluorescence%20quencher' },
          { label: '抗淬灭封片剂', href: '/products/catalog?q=antifade%20mounting%20medium' },
        ],
      },
      {
        title: '是否需要定量可比',
        description: '定量项目建议固定曝光、增益、激光强度、批次和桥接对照样本。',
        productLinks: [
          { label: '选购组合', href: '#bundle-selector' },
          { label: '联系我们', href: '/contact' },
        ],
      },
    ],
    difficulties: [
      {
        id: 'weak-fluorescence',
        label: '荧光弱 / 无信号',
        symptom: '目标通道信号很弱，阳性样本也难以看到明确定位。',
        causes: ['一抗未验证 IF 或稀释过高', '固定/通透条件破坏抗原或进入不足', '二抗通道不匹配或荧光淬灭', '曝光参数过低或滤块不匹配'],
        checks: ['确认一抗 IF/ICC 应用和阳性样本图片', '比较 PFA 与甲醇固定、Triton 与 saponin 通透', '确认荧光二抗宿主和显微镜通道', '用阳性对照和单染对照排除成像设置问题'],
        fixes: ['更换 IF 验证一抗或降低稀释倍数', '优化固定和通透条件', '补充高亮荧光二抗和抗淬灭封片剂', '固定曝光和增益后重新采集'],
        productLinks: [
          { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
          { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
          { label: '抗淬灭封片剂', href: '/products/catalog?q=antifade%20mounting%20medium' },
        ],
        bundleHint: '推荐从“进阶免疫荧光初购组合”开始，重点补 IF 验证一抗、高亮二抗和对照体系。',
        inquiryNote: '免疫荧光难点：荧光弱/无信号。需要 IF 验证一抗、高亮荧光二抗、固定/通透优化、抗淬灭封片和阳性对照建议。',
      },
      {
        id: 'high-background',
        label: '背景高 / 自发荧光强',
        symptom: '阴性区域或整张图都有亮背景，目标定位不清晰。',
        causes: ['二抗非特异结合或封闭不足', '组织自发荧光强', '抗体浓度过高或洗涤不足', '固定液残留或样本干片'],
        checks: ['设置无一抗对照和二抗单独对照', '降低一抗/二抗浓度并延长洗涤', '用未染样本判断自发荧光通道', '确认切片或细胞全程未干燥'],
        fixes: ['换交叉吸附荧光二抗或低背景封闭液', '使用自发荧光淬灭剂或避开强背景通道', '优化抗体稀释和洗涤时间', '减少固定残留并使用新鲜缓冲液'],
        productLinks: [
          { label: '交叉吸附荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
          { label: '封闭液', href: '/products/catalog?q=blocking%20buffer' },
          { label: '自发荧光淬灭剂', href: '/products/catalog?q=autofluorescence%20quencher' },
        ],
        bundleHint: '推荐“进阶免疫荧光复购补货”，优先补交叉吸附二抗、封闭体系和自发荧光处理材料。',
        inquiryNote: '免疫荧光难点：背景高/自发荧光强。需要交叉吸附二抗、封闭液、自发荧光淬灭剂和对照设置建议。',
      },
      {
        id: 'channel-bleedthrough',
        label: '串色 / 共定位假阳性',
        symptom: '不同通道信号互相污染，合并图看似共定位但单通道不可靠。',
        causes: ['荧光染料光谱重叠', '采集顺序或曝光设置不合适', '缺少单染对照', '多个一抗宿主相同导致二抗交叉结合'],
        checks: ['检查每个染料的激发/发射谱', '用单染样本设置采集参数', '确认多标一抗宿主和二抗交叉吸附情况', '降低过曝通道曝光或激光强度'],
        fixes: ['更换光谱分离更好的荧光二抗', '增加单染和无一抗对照', '同宿主一抗改用直接偶联或顺序染色', '采用顺序扫描并固定参数'],
        productLinks: [
          { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
          { label: '荧光标记试剂盒', href: '/products/catalog?sub=荧光偶联试剂盒' },
          { label: '同型对照', href: '/products/catalog?q=isotype%20control' },
        ],
        bundleHint: '推荐“专家免疫荧光初购组合”，把多通道二抗、直接偶联和完整对照一起配置。',
        inquiryNote: '免疫荧光难点：串色/共定位假阳性。需要多通道荧光二抗、直接偶联试剂、单染对照和采集参数建议。',
      },
    ],
    productLinks: [
      { label: 'IHC和成像抗体', href: '/products/catalog?sub=IHC和成像抗体&application=IF' },
      { label: '荧光二抗', href: '/products/catalog?sub=荧光偶联二抗' },
      { label: '荧光标记试剂盒', href: '/products/catalog?sub=荧光偶联试剂盒' },
      { label: 'IHC和成像试剂', href: '/products/catalog?sub=IHC和成像试剂' },
    ],
    protocols: [
      { label: '免疫荧光实验指南', href: '/protocols/immunofluorescence', description: '固定、通透、封闭、抗体孵育、核染、封片和成像。' },
      { label: 'IHC 实验指南', href: '/protocols/ihc', description: '组织样本染色与抗原修复条件可作为切片 IF 参考。' },
      { label: '抗体应用筛选', href: '/products/catalog?sub=IHC和成像抗体&application=IF', description: '按靶点、物种、样本和 IF 应用筛选抗体。' },
    ],
    analysisSoftware: [
      ...antibodyPublicResources,
      {
        label: 'ImageJ/Fiji',
        href: 'https://imagej.net/software/fiji/',
        description: 'GPL 开源科研图像处理套件，适合多通道荧光合成、共定位（Pearson/Manders）与强度批量测量。',
        category: '通用图像分析',
        licenseLabel: 'GPL-2.0',
      },
      {
        label: 'CellProfiler',
        href: 'https://cellprofiler.org/releases/',
        description: 'BSD-3 开源模块化细胞图像定量平台，适合核/质分室定量、共定位测量与高内涵批量分析。',
        category: '细胞图像分析',
        licenseLabel: 'BSD-3',
      },
      {
        label: 'Cellpose',
        href: 'https://www.cellpose.org/',
        description: 'BSD-3 开源深度学习通用细胞分割软件（含 GUI 与 Python API），免手动调参即可精准分割不规则荧光细胞。',
        category: '细胞与核分割',
        licenseLabel: 'BSD-3',
      },
      {
        label: 'StarDist',
        href: 'https://github.com/stardist/stardist',
        description: 'BSD-3 开源星凸多边形深度学习细胞核分割工具，兼容 Fiji/QuPath/napari，擅长致密组织与荧光核检测。',
        category: '细胞与核分割',
        licenseLabel: 'BSD-3',
      },
      {
        label: 'QuPath',
        href: 'https://qupath.github.io/',
        description: 'GPL-3.0 开源数字病理图像分析平台，适合组织切片多色免疫荧光细胞表型识别与空间注释。',
        category: '组织图像分析',
        licenseLabel: 'GPL-3.0',
      },
    ],
    supportLinks: [
      { label: '实验与支持', href: '/support', description: '常见问题、售后与实验协助入口。' },
      { label: '常见问题', href: '/support?tab=faqs', description: '采购、账户与实验相关问答汇总。' },
      { label: '联系我们', href: '/contact', description: '需要人工协助时可留言，我们会尽快回复。' },
    ],
    brands: ['Abcam', 'CST', 'Proteintech', 'Thermo Fisher', 'Jackson ImmunoResearch'],
    faqs: [
      { question: '免疫荧光二抗怎么选？', answer: '先看一抗宿主，再匹配显微镜通道；多标实验优先选择交叉吸附二抗并设置单染对照。' },
      { question: 'DAPI 和目标通道会冲突吗？', answer: 'DAPI 通常在蓝色通道，需和 488、555/594、647 等目标通道分开采集，避免过曝影响合并图判断。' },
      { question: '背景高先改什么？', answer: '先做无一抗对照和未染样本，区分二抗背景与自发荧光，再调整封闭、抗体浓度、洗涤和通道选择。' },
    ],
    bundles: immunofluorescenceBundles,
  },
  elispotScene,
  magneticCellSeparationScene,
  {
    slug: 'flow-cytometry',
    title: '流式细胞术',
    eyebrow: '单细胞多参数分析',
    summary: '分析免疫分型、细胞周期、凋亡、胞内因子和分选前样本。',
    icon: Activity,
    accentClass: 'bg-amber-50 text-amber-700 border-amber-100',
    overview: [
      { title: '实验用途', description: '在单细胞层面分析表面 marker、胞内蛋白、死活状态、细胞周期和细胞群比例。' },
      { title: '材料准备', description: '流式验证抗体、荧光素搭配、死活染、补偿/FMO 对照、样本制备和上机耗材。' },
      { title: '首次实验', description: '先确认样本类型、目标细胞群、抗体克隆号、仪器激光和滤光片配置。' },
      { title: '补货记录', description: '保持克隆号、荧光素、抗体滴度、补偿设置和仪器模板一致。' },
    ],
    workflow: [
      {
        title: '样本制备与计数',
        description: '制备单细胞悬液，控制细胞活率、聚团、红细胞和碎片干扰。',
        checks: ['样本来源和处理时间已记录', '细胞活率和浓度已确认', '红细胞裂解或组织消化条件已规划', '过滤、洗涤和低温避光流程已准备'],
        outputs: ['可上机单细胞悬液', '细胞浓度和活率记录', '样本制备耗材清单'],
        productLinks: [
          { label: '样本制备', href: '/products/catalog?sub=样本制备' },
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
          { label: '细胞滤网', href: '/products/catalog?q=cell%20strainer' },
        ],
      },
      {
        title: 'Panel 与荧光搭配',
        description: '按 marker 表达强弱、抗体克隆号、荧光亮度和仪器通道设计 panel。',
        checks: ['marker 列表和目标细胞群已确认', '抗体应用包含 Flow/FCM', '荧光素匹配仪器激光和滤光片', '低表达 marker 优先分配高亮染料'],
        outputs: ['抗体 panel 表', '荧光通道搭配', '替代荧光素方案'],
        productLinks: [
          { label: '荧光光谱查看器', href: '#spectrum-viewer' },
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '直标抗体', href: '/products/catalog?sub=直标抗体&application=Flow%20Cytometry' },
          { label: '抗体组合套装', href: '/products/catalog?sub=抗体组合套装' },
        ],
      },
      {
        title: '染色与对照设置',
        description: '设置死活染、Fc Block、表面/胞内染色、补偿、FMO 和同型对照。',
        checks: ['死活染和固定兼容性已确认', '每个荧光通道有单染补偿', '关键边界 marker 设置 FMO', '胞内染色有固定/通透方案'],
        outputs: ['染色流程表', '补偿和门控对照', '质控样本安排'],
        productLinks: [
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
          { label: '同型对照抗体', href: '/products/catalog?sub=同型对照抗体' },
          { label: '细胞凋亡', href: '/products/catalog?sub=细胞凋亡' },
        ],
      },
      {
        title: '上机与数据质控',
        description: '控制流速、事件数、补偿矩阵、门控策略和批间桥接样本。',
        checks: ['仪器质控和电压模板已确认', '单细胞、活细胞和目标群门控顺序固定', '事件数满足统计需求', '批间桥接样本和原始 FCS 已保存'],
        outputs: ['可解释 FCS 数据', '门控和补偿记录', '复购和批次管理需求'],
        productLinks: [
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '仪器配件', href: '/products/catalog?sub=配件' },
          { label: 'Cytoflow 用户手册', href: 'https://cytoflow.readthedocs.io/en/stable/user_manual/user_manual.html' },
          { label: '选购组合', href: '#bundle-selector' },
        ],
      },
    ],
    decisionPoints: [
      {
        title: '抗体是否验证 Flow',
        description: '优先选择明确标注 Flow/FCM 应用、样本物种和目标细胞类型的抗体。',
        productLinks: [
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '直标抗体', href: '/products/catalog?sub=直标抗体&application=Flow%20Cytometry' },
        ],
      },
      {
        title: '仪器通道是否匹配',
        description: '荧光素必须匹配仪器激光和滤光片；高参数 panel 需提前规划光谱重叠。',
        productLinks: [
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '荧光染料参考', href: '/support?tab=spectra' },
        ],
      },
      {
        title: 'marker 表达强弱如何分配',
        description: '低表达或关键分群 marker 优先分配 PE、APC、BV421 等高亮染料。',
        productLinks: [
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '抗体组合套装', href: '/products/catalog?sub=抗体组合套装' },
        ],
      },
      {
        title: '对照是否齐全',
        description: '多色实验至少准备单染补偿；边界不清的 marker 需要 FMO，对非特异结合可加同型对照。',
        productLinks: [
          { label: '同型对照抗体', href: '/products/catalog?sub=同型对照抗体' },
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
        ],
      },
      {
        title: '是否做胞内或分选',
        description: '胞内染色需要固定通透体系；分选项目需关注无菌、低内毒素和分选级缓冲液。',
        productLinks: [
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
          { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        ],
      },
    ],
    difficulties: [
      {
        id: 'weak-signal',
        label: '信号弱 / 阳性群不清',
        symptom: '阳性群和阴性群分不开，或目标 marker 信号接近背景。',
        causes: ['抗体克隆或荧光素不适合该 marker', '抗体滴度过低或染色时间不足', '低表达 marker 分配了较暗染料', '样本处理导致抗原丢失或细胞状态差'],
        checks: ['确认抗体说明书是否标注 Flow/FCM 和样本物种', '做抗体滴定而不是直接沿用默认浓度', '查看 marker 表达强弱并调整荧光素亮度', '加入阳性对照细胞或已知阳性样本'],
        fixes: ['更换 Flow 验证抗体或同克隆高亮荧光素', '补充阳性对照和死活染', '优化样本处理时间和温度', '低表达 marker 优先使用高亮通道'],
        productLinks: [
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '直标抗体', href: '/products/catalog?sub=直标抗体&application=Flow%20Cytometry' },
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
        ],
        bundleHint: '推荐从“进阶流式初购组合”开始，重点补高亮抗体、阳性对照、死活染和补偿材料。',
        inquiryNote: '流式难点：信号弱/阳性群不清。需要 Flow 验证抗体、高亮荧光素、抗体滴定、阳性对照和样本制备建议。',
      },
      {
        id: 'high-background',
        label: '背景高 / 非特异结合',
        symptom: '阴性群整体偏高，多个通道背景抬升，门控边界不清。',
        causes: ['Fc 受体介导非特异结合', '死细胞多导致抗体吸附', '洗涤不足或抗体浓度过高', '补偿或自发荧光处理不当'],
        checks: ['加入 Fc Block 并比较封闭前后', '用死活染排除死细胞', '降低抗体用量并增加洗涤', '查看未染、单染和 FMO 对照'],
        fixes: ['补充 Fc Block、死活染和低背景缓冲液', '优化样本制备和过滤', '重新做补偿矩阵', '设置 FMO 辅助门控'],
        productLinks: [
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
          { label: '同型对照抗体', href: '/products/catalog?sub=同型对照抗体' },
          { label: '样本制备', href: '/products/catalog?sub=样本制备' },
        ],
        bundleHint: '推荐“进阶流式复购补货”，优先补 Fc Block、死活染、补偿/FMO 和样本制备耗材。',
        inquiryNote: '流式难点：背景高/非特异结合。需要 Fc Block、死活染、FMO/同型对照、低背景缓冲和样本制备建议。',
      },
      {
        id: 'compensation-panel',
        label: '补偿异常 / 串色严重',
        symptom: '补偿后数据倾斜、阴性群扩散，或多色 panel 中通道互相污染。',
        causes: ['单染补偿不完整或亮度不匹配', '荧光素光谱重叠过强', '电压设置或采集模板不一致', '抗体 panel 未按表达量和亮度分配'],
        checks: ['每个荧光通道准备单染补偿样本或补偿微球', '检查低表达 marker 是否使用高亮染料', '确认仪器模板、电压和补偿矩阵对应同一批实验', '增加 FMO 判断真实阳性边界'],
        fixes: ['补充补偿微球和单染对照', '调整 panel 中重叠严重的荧光素', '固定仪器模板和采集顺序', '复杂 panel 先做小规模预实验'],
        productLinks: [
          { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
          { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
          { label: '抗体组合套装', href: '/products/catalog?sub=抗体组合套装' },
        ],
        bundleHint: '推荐“专家流式初购组合”，把 panel 设计、补偿微球、FMO 和高亮抗体一起配置。',
        inquiryNote: '流式难点：补偿异常/串色严重。需要 panel 调整、补偿微球、单染/FMO 对照、高亮荧光素和仪器模板建议。',
      },
    ],
    productLinks: [
      { label: '流式抗体', href: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry' },
      { label: '流式实验试剂', href: '/products/catalog?sub=流式实验试剂' },
      { label: '样本制备', href: '/products/catalog?sub=样本制备' },
      { label: '同型对照抗体', href: '/products/catalog?sub=同型对照抗体' },
    ],
    protocols: [
      { label: '流式细胞术实验指南', href: '/protocols/flow-cytometry', description: '样本制备、染色、补偿、上机和门控分析。' },
      { label: '免疫细胞分离与纯化', href: '/protocols/immune-cell-isolation', description: 'PBMC、组织样本和后续流式前处理参考。' },
      { label: '磁珠分选 MACS', href: '/protocols/magnetic-bead-sorting', description: '流式前富集或去除特定细胞群。' },
    ],
    analysisSoftware: [
      ...antibodyPublicResources,
      {
        label: 'Cytoflow',
        href: 'https://cytoflow.github.io/',
        description: 'GPL-3.0 开源定量流式细胞术分析软件（提供桌面 GUI 与 Python 库），支持荧光补偿、门控与可复用分析流程。',
        category: 'FCS 数据分析',
        licenseLabel: 'GPL-3.0',
      },
      {
        label: 'FlowKit',
        href: 'https://github.com/whitews/FlowKit',
        description: 'BSD-3 开源 Python 流式细胞术工具包，支持 FCS 3.0/3.1 读写、GatingML 2.0 门控、补偿矩阵与 FlowJo 工作区解析。',
        category: 'FCS 数据分析',
        licenseLabel: 'BSD-3',
      },
      {
        label: '支持 Cytoflow 维护者 Leah',
        href: 'https://ko-fi.com/lrteague',
        description: 'Cytoflow 为免费开源软件；如该工具对您的数据分析有帮助，可通过 Ko-fi 支持维护者持续维护。',
        category: '项目支持',
        licenseLabel: '社区赞助',
      },
    ],
    supportLinks: [
      { label: '实验与支持', href: '/support', description: '常见问题、售后与实验协助入口。' },
      { label: '常见问题', href: '/support?tab=faqs', description: '流式补偿、对照和样本制备相关问答。' },
      { label: '联系我们', href: '/contact', description: '需要 panel 选型或人工协助时可留言。' },
    ],
    brands: ['BD Biosciences', 'BioLegend', 'Thermo Fisher', 'CST', 'Abcam'],
    faqs: [
      { question: '流式抗体怎么选？', answer: '先确认 Flow/FCM 应用、物种、克隆号和目标细胞类型，再按仪器通道选择荧光素。' },
      { question: '什么时候需要 FMO？', answer: '多色 panel 中边界不清、连续表达或低丰度 marker 建议设置 FMO，用于确定门控边界。' },
      { question: '背景高先查什么？', answer: '先看死活染、无染/单染/FMO、Fc Block 和样本碎片聚团，再调整抗体滴度与洗涤。' },
    ],
    bundles: flowCytometryBundles,
  },
  singleCellOmicsScene,
  spatialBiologyScene,
  smallAnimalImagingScene,
  organoid3dCultureScene,
  crisprGeneEditingScene,
  extracellularVesiclesScene,
  proteomicsMassSpecScene,
  viralDeliveryLnpScene,
  proteinBiophysicsTpdScene,
  cellMetabolismDeathScene,
  neuroscienceModelOrganismsScene,
  plantBiologyScene,
  {
    slug: 'molecular-biology',
    title: '分子生物学',
    eyebrow: '核酸扩增、克隆与表达验证',
    summary: '提取核酸、完成 PCR/qPCR 与反转录，开展克隆构建和表达验证。',
    icon: Dna,
    accentClass: 'bg-cyan-50 text-cyan-700 border-cyan-100',
    overview: [
      { title: '实验用途', description: '核酸提取、终点 PCR、RT-PCR/qPCR、载体构建、转染和表达验证。' },
      { title: '材料准备', description: '提取纯化、PCR/qPCR 酶体系、引物/探针、反转录、电泳、克隆和无核酸酶耗材。' },
      { title: '首次实验', description: '先补齐提取、扩增、电泳确认和污染控制，避免因缺少基础材料中断实验。' },
      { title: '补货记录', description: '按已验证 Mix、引物、纯化试剂和耗材规格补货。' },
    ],
    workflow: [
      {
        title: '样本与核酸提取',
        description: '按样本类型选择 DNA/RNA/miRNA 提取方案，控制降解、污染和产量波动。',
        checks: ['样本来源、保存和冻融次数已记录', 'DNA、RNA 或 miRNA 类型已确认', 'RNase/DNase-free 操作材料已准备', '浓度、纯度和完整性检测方式已规划'],
        outputs: ['可用于扩增的核酸模板', '浓度与纯度记录', '提取和纯化材料清单'],
        productLinks: [
          { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
          { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
          { label: 'NCBI Gene', href: 'https://www.ncbi.nlm.nih.gov/gene/' },
          { label: 'NCBI BLAST', href: 'https://blast.ncbi.nlm.nih.gov/Blast.cgi' },
          { label: 'RNAcentral', href: 'https://rnacentral.org/' },
          { label: 'miRNA 提取指南', href: '/protocols/mirna-extraction' },
        ],
      },
      {
        title: 'PCR/qPCR 体系设计',
        description: '确认引物、模板、酶体系、退火温度、阴性对照和定量策略。',
        checks: ['引物特异性和产物长度已确认', '模板量和稀释倍数已确定', '阴性/无模板/阳性对照已设置', 'qPCR 内参和重复孔方案已规划'],
        outputs: ['扩增体系表', '引物与对照清单', 'qPCR 数据可比方案'],
        productLinks: [
          { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
          { label: '反转录试剂', href: '/products/catalog?sub=反转录试剂' },
          { label: 'qPCR 试剂', href: '/products/catalog?q=qPCR' },
          { label: 'PrimerBank', href: 'https://pga.mgh.harvard.edu/primerbank/' },
          { label: 'NCBI Primer-BLAST', href: 'https://www.ncbi.nlm.nih.gov/tools/primer-blast/' },
          { label: 'UCSC In-Silico PCR', href: 'https://genome.ucsc.edu/cgi-bin/hgPcr' },
          { label: 'qRT-PCR 指南', href: '/protocols/qpcr-qrtpcr' },
        ],
      },
      {
        title: '克隆、转染或构建',
        description: '根据目的选择限制性酶切连接、无缝组装、突变、质粒提取和细胞转染。',
        checks: ['载体图谱和插入片段已核对', '酶切位点或组装重叠序列已设计', '感受态、筛选抗性和测序引物已准备', '转染细胞状态和对照已规划'],
        outputs: ['构建路线图', '克隆与质粒制备清单', '后续表达验证安排'],
        productLinks: [
          { label: '限制性内切酶', href: '/products/catalog?sub=限制性内切酶' },
          { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
          { label: '转染相关产品', href: '/products/catalog?q=transfection' },
          { label: 'Addgene Vector Database', href: 'https://www.addgene.org/vector-database/' },
          { label: 'Sequence Manipulation Suite', href: 'https://www.bioinformatics.org/sms2/' },
          { label: '分子克隆指南', href: '/protocols/molecular-cloning' },
        ],
      },
      {
        title: '验证与结果复核',
        description: '通过电泳、熔解曲线、测序、qPCR、WB 或功能实验确认结果可靠。',
        checks: ['电泳条带大小和阴性对照已核对', 'qPCR Ct、熔解曲线和重复孔 CV 已检查', '克隆构建已测序确认', '表达层面验证路径已确定'],
        outputs: ['可解释的扩增或构建结果', '异常复核记录', '下一轮补货和优化需求'],
        productLinks: [
          { label: 'DNA分子量标准', href: '/products/catalog?sub=DNA分子量标准' },
          { label: 'PCR 产物纯化', href: '/products/catalog?sub=核酸纯化' },
          { label: 'ENCORI / starBase', href: 'https://rnasysu.com/encori/' },
          { label: 'miRTarBase', href: 'https://mirtarbase.cuhk.edu.cn/' },
          { label: 'TargetScan', href: 'https://www.targetscan.org/' },
          { label: 'Western Blot 场景', href: '/scenes/western-blot' },
          { label: 'ELISA 场景', href: '/scenes/elisa' },
        ],
      },
    ],
    decisionPoints: [
      {
        title: '模板是 DNA 还是 RNA',
        description: 'DNA 项目关注纯度和抑制物；RNA 项目必须控制 RNase、反转录效率和完整性。',
        productLinks: [
          { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
          { label: '反转录试剂', href: '/products/catalog?sub=反转录试剂' },
        ],
      },
      {
        title: '终点 PCR 还是 qPCR',
        description: '终点 PCR 更适合片段确认；表达定量、拷贝数或低丰度检测优先 qPCR。',
        productLinks: [
          { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
          { label: 'qPCR 试剂', href: '/products/catalog?q=qPCR' },
        ],
      },
      {
        title: '是否需要高保真扩增',
        description: '克隆、突变或测序验证项目建议使用高保真酶，减少扩增引入突变。',
        productLinks: [
          { label: '高保真 PCR 酶', href: '/products/catalog?q=high%20fidelity%20polymerase' },
          { label: '分子克隆指南', href: '/protocols/molecular-cloning' },
        ],
      },
      {
        title: '是否做克隆或转染',
        description: '克隆项目需提前准备纯化、连接/组装、感受态、筛选和测序；转染项目还需评估细胞状态。',
        productLinks: [
          { label: '限制性内切酶', href: '/products/catalog?sub=限制性内切酶' },
          { label: 'siRNA 转染指南', href: '/protocols/sirna-transfection' },
        ],
      },
      {
        title: '污染控制是否到位',
        description: 'PCR/qPCR 对污染非常敏感，建议分区操作、滤芯吸头、阴性对照和模板后加样。',
        productLinks: [
          { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
          { label: 'Nuclease-free 试剂', href: '/products/catalog?q=nuclease%20free' },
        ],
      },
    ],
    difficulties: [
      {
        id: 'no-band',
        label: 'PCR 无条带 / 条带弱',
        symptom: '电泳后目标片段不可见，或条带明显弱于预期。',
        causes: ['模板质量差或含抑制物', '引物设计或退火温度不合适', '酶体系不适合 GC-rich/长片段模板', '循环数、Mg2+ 或模板量不足'],
        checks: ['检测模板浓度、A260/280 和完整性', '用阳性模板或 housekeeping 片段排除体系问题', '做退火温度梯度和模板量梯度', '检查引物二聚体、产物长度和 GC 含量'],
        fixes: ['重新纯化模板或稀释抑制物', '更换热启动或高保真/GC-rich 专用酶', '优化退火温度和循环数', '准备阳性对照和新鲜 dNTP/Mix'],
        productLinks: [
          { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
          { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
          { label: 'DNA Marker', href: '/products/catalog?sub=DNA分子量标准' },
        ],
        bundleHint: '推荐从“进阶分子生物学初购组合”开始，重点补高保真酶、模板纯化和对照体系。',
        inquiryNote: '分子生物学难点：PCR 无条带/条带弱。需要模板纯化、引物优化、PCR 酶体系和阳性对照建议。',
      },
      {
        id: 'qpcr-cv',
        label: 'qPCR Ct 异常 / 重复差',
        symptom: '重复孔 Ct 差异大，熔解曲线异常，或内参波动明显。',
        causes: ['加样误差或板膜密封不好', '引物二聚体或非特异扩增', '反转录效率不稳定', '模板量过高、过低或含抑制物'],
        checks: ['检查重复孔、NTC、熔解曲线和扩增效率', '确认 qPCR 板膜、离心和气泡处理', '比较 RNA 质量和反转录批次', '做模板稀释曲线判断抑制物'],
        fixes: ['更换 qPCR 专用板膜和低吸附吸头', '重设计引物或改用探针法', '统一 RNA 输入量和反转录体系', '补充阴性、阳性和内参对照'],
        productLinks: [
          { label: 'qPCR 试剂', href: '/products/catalog?q=qPCR' },
          { label: '反转录试剂', href: '/products/catalog?sub=反转录试剂' },
          { label: '分子生物学耗材', href: '/products/catalog?sub=分子生物学耗材' },
        ],
        bundleHint: '推荐“进阶分子生物学复购补货”，优先补已验证 qPCR Mix、板膜、引物和反转录试剂。',
        inquiryNote: '分子生物学难点：qPCR Ct 异常/重复差。需要 qPCR Mix、板膜耗材、引物优化、反转录和对照设置建议。',
      },
      {
        id: 'cloning-low',
        label: '克隆 / 转染效率低',
        symptom: '转化后菌落少、阳性率低，或转染后表达/敲降效果不明显。',
        causes: ['插入片段或载体纯度不足', '酶切、连接或组装比例不合适', '感受态细胞效率低或抗性筛选错误', '细胞状态、转染试剂或 DNA/RNA 质量不适合'],
        checks: ['电泳确认载体和插入片段大小及纯度', '设置载体自连、阳性连接和空白对照', '核对抗性、培养温度和感受态保存', '评估细胞密度、活率和转染对照'],
        fixes: ['更换高效感受态和新鲜连接/组装试剂', '优化插入片段与载体摩尔比', '使用胶回收或 PCR 产物纯化提升质量', '转染前优化细胞密度和试剂比例'],
        productLinks: [
          { label: '限制性内切酶', href: '/products/catalog?sub=限制性内切酶' },
          { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
          { label: '转染试剂', href: '/products/catalog?q=transfection' },
        ],
        bundleHint: '推荐“专家分子生物学初购组合”，把高效克隆、质粒纯化、测序验证和转染优化一起规划。',
        inquiryNote: '分子生物学难点：克隆/转染效率低。需要高效感受态、连接/组装、纯化回收、质粒制备和转染优化建议。',
      },
    ],
    productLinks: [
      { label: '分子生物学试剂', href: '/products/catalog?sub=分子生物学试剂' },
      { label: 'PCR试剂', href: '/products/catalog?sub=PCR试剂' },
      { label: '核酸纯化', href: '/products/catalog?sub=核酸纯化' },
      { label: '反转录试剂', href: '/products/catalog?sub=反转录试剂' },
    ],
    protocols: [
      { label: 'PCR/RT-PCR 实验指南', href: '/protocols/pcr', description: '模板、引物、体系配置、扩增和电泳确认。' },
      { label: 'qRT-PCR 实验指南', href: '/protocols/qpcr-qrtpcr', description: '反转录、qPCR、内参、重复孔和结果判断。' },
      { label: '分子克隆与表达指南', href: '/protocols/molecular-cloning', description: '载体构建、转化、筛选和表达验证。' },
      { label: 'siRNA 转染实验指南', href: '/protocols/sirna-transfection', description: '细胞转染、敲降和后续验证参考。' },
    ],
    analysisSoftware: [
      {
        label: 'PrimerBank',
        href: 'https://pga.mgh.harvard.edu/primerbank/',
        description: '哈佛/MGH 公共人/鼠 qPCR 引物库，收录大量经实验验证的定量引物，适合基因表达项目快速初筛。',
        category: '引物设计',
        licenseLabel: '公共数据库',
      },
      {
        label: 'NCBI Primer-BLAST',
        href: 'https://www.ncbi.nlm.nih.gov/tools/primer-blast/',
        description: 'NCBI 公共 PCR/qPCR 引物设计与特异比对在线工具，整合 Primer3 与全库 BLAST 检查脱靶扩增。',
        category: '引物设计',
        licenseLabel: '免费在线工具',
      },
      {
        label: 'Primer3',
        href: 'https://primer3.ut.ee/',
        description: 'GPL-2.0 开源经典引物设计引擎与网页版（Primer3Plus），支持自定义产物长度、Tm、GC 与探针约束。',
        category: '引物设计',
        licenseLabel: 'GPL-2.0',
      },
      {
        label: 'UCSC In-Silico PCR',
        href: 'https://genome.ucsc.edu/cgi-bin/hgPcr',
        description: 'UCSC 基因组浏览器电子模拟扩增工具，快速检查正反向引物在参考基因组中的预期产物与位置。',
        category: '引物检查',
        licenseLabel: '免费在线工具',
      },
      {
        label: 'NCBI Gene',
        href: 'https://www.ncbi.nlm.nih.gov/gene/',
        description: 'NCBI 公共基因核心库，查询标准基因名（Symbol）、转录本异构体（RefSeq）、基因组位置及物种注释。',
        category: '序列查询',
        licenseLabel: '公共数据库',
      },
      {
        label: 'NCBI BLAST',
        href: 'https://blast.ncbi.nlm.nih.gov/Blast.cgi',
        description: 'NCBI 开源序列局部比对引擎（BLAST+），用于验证引物特异性、测序插入片段与跨物种同源性。',
        category: '序列查询',
        licenseLabel: '公共服务',
      },
      {
        label: 'IGV',
        href: 'https://igv.org/',
        description: 'MIT 开源集成基因组浏览器（桌面版与 Web 版），支持 BAM/VCF/BED/BigWig 测序比对轨道高速交互查看。',
        category: '基因组浏览与质控',
        licenseLabel: 'MIT',
      },
      {
        label: 'nf-core',
        href: 'https://nf-co.re/',
        description: 'MIT 开源标准化 Nextflow 生物信息学分析流程集（覆盖 RNA-seq、ChIP-seq、单细胞等），支持容器化可重复运行。',
        category: '生信分析流程',
        licenseLabel: 'MIT',
      },
      {
        label: 'MultiQC',
        href: 'https://seqera.io/multiqc/',
        description: 'GPL-3.0 开源生信质控报告聚合工具，自动汇集 FastQC、STAR、Salmon 等上百种工具统计生成单一 HTML 报告。',
        category: '基因组浏览与质控',
        licenseLabel: 'GPL-3.0',
      },
      {
        label: 'Addgene Vector Database',
        href: 'https://www.addgene.org/vector-database/',
        description: '非营利质粒库 Addgene 整理的常用实验载体图谱数据库，查询骨架序列、抗性标记与启动子特性。',
        category: '克隆构建',
        licenseLabel: '开放参考',
      },
      {
        label: 'UGENE',
        href: 'https://ugene.net/',
        description: 'GPL-2.0 开源免费跨平台桌面生物信息学套件，支持序列查看编辑、多序列比对、进化树、酶切位点与质粒设计。',
        category: '克隆构建',
        licenseLabel: 'GPL-2.0',
      },
      {
        label: 'Sequence Manipulation Suite',
        href: 'https://www.bioinformatics.org/sms2/',
        description: 'GPL 开源轻量级网页序列处理工具集，支持反向互补、开放阅读框翻译、酶切图谱与常见格式转换。',
        category: '克隆构建',
        licenseLabel: 'GPL-2.0',
      },
      {
        label: 'ENCORI / starBase',
        href: 'https://rnasysu.com/encori/',
        description: '基于 CLIP-seq 实验证据的 RNA 互作与泛癌共表达公共平台，检索 miRNA/lncRNA/circRNA 与 RBP 调控网络。',
        category: 'RNA 调控与靶标',
        licenseLabel: '公共平台',
      },
      {
        label: 'TargetScan',
        href: 'https://www.targetscan.org/',
        description: '经典的哺乳动物 miRNA 靶基因保守位点预测数据库，适合候选结合位点评估与家族保守性初筛。',
        category: 'RNA 调控与靶标',
        licenseLabel: '公共数据库',
      },
      {
        label: 'miRDB',
        href: 'https://mirdb.org/',
        description: '基于 MirTarget 机器学习模型的 miRNA 靶标在线预测数据库，可与 TargetScan、ENCORI 交叉比对候选基因。',
        category: 'RNA 调控与靶标',
        licenseLabel: '公共数据库',
      },
      {
        label: 'miRTarBase',
        href: 'https://mirtarbase.cuhk.edu.cn/',
        description: '人工审编、经实验验证的 miRNA-target 互作数据库；新版界面查询与下载需注册登录后使用。',
        category: 'RNA 调控与靶标',
        licenseLabel: '公共数据库',
        accessNote: '需登录',
      },
      {
        label: 'RNAcentral',
        href: 'https://rnacentral.org/',
        description: 'EMBL-EBI 运营的非编码 RNA（ncRNA）综合序列与注释联合数据库，统一汇总 50 余个专门 RNA 数据库条目。',
        category: 'RNA 调控与靶标',
        licenseLabel: 'CC0 / 公共联盟',
      },
      {
        label: 'CHOPCHOP',
        href: 'https://chopchop.cbu.uib.no/',
        description: 'MIT 开源 CRISPR sgRNA 设计与靶点评估在线工具，适合基因编辑实验前期向导设计。',
        category: '基因编辑',
        licenseLabel: 'MIT',
      },
      ...computationalMolecularResearchTools,
    ],
    supportLinks: [
      { label: '实验与支持', href: '/support', description: '常见问题、售后与实验协助入口。' },
      { label: '常见问题', href: '/support?tab=faqs', description: 'PCR、qPCR、克隆和采购相关问答。' },
      { label: '联系我们', href: '/contact', description: '需要引物、酶体系或构建方案协助时可留言。' },
    ],
    brands: ['NEB', 'Thermo Fisher', 'Takara', 'QIAGEN', 'Sigma-Aldrich'],
    faqs: [
      { question: '第一次做 PCR/qPCR 先买什么？', answer: '先准备核酸提取、PCR/qPCR Mix、引物、无核酸酶水、PCR 管板、滤芯吸头、电泳和对照材料。' },
      { question: 'qPCR 重复孔差异大先查什么？', answer: '先看加样、板膜密封、气泡、熔解曲线、NTC 和模板质量，再调整引物、反转录和 Mix。' },
      { question: '克隆项目如何降低失败率？', answer: '优先确认载体图谱、插入片段纯度、连接/组装比例、感受态效率、抗性筛选和测序验证。' },
    ],
    bundles: molecularBiologyBundles,
  },
];

export function getSceneBySlug(slug: string) {
  return scenes.find((scene) => scene.slug === slug);
}
