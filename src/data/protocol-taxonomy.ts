export const PROTOCOL_CATEGORY_ORDER = [
  '分子生物学',
  '细胞培养',
  '蛋白检测',
  '蛋白研究',
  '细胞成像',
  '动物与模式生物',
  '细胞分析',
  '细胞代谢',
  '病毒与递送',
  '单细胞分析',
  '细胞分离',
  '植物生物学',
  '免疫检测',
  '细胞结构与功能',
  '磁珠分选',
  '放射免疫',
] as const;

export type ProtocolCategory = (typeof PROTOCOL_CATEGORY_ORDER)[number];

export type ProtocolDifficulty = '基础' | '中级' | '高级';

export type ProtocolIconName =
  | 'Dna'
  | 'Activity'
  | 'Brain'
  | 'Microscope'
  | 'BarChart3'
  | 'FlaskConical'
  | 'BookOpen'
  | 'Droplets'
  | 'CircleDot';

export const PROTOCOL_CATEGORY_SLUGS: Readonly<Record<ProtocolCategory, string>> = {
  分子生物学: 'molecular-biology',
  细胞培养: 'cell-culture',
  蛋白检测: 'protein-detection',
  蛋白研究: 'protein-research',
  细胞成像: 'cell-imaging',
  动物与模式生物: 'animal-model-organisms',
  细胞分析: 'cell-analysis',
  细胞代谢: 'cell-metabolism',
  病毒与递送: 'viral-delivery',
  单细胞分析: 'single-cell-analysis',
  细胞分离: 'cell-isolation',
  植物生物学: 'plant-biology',
  免疫检测: 'immunoassay',
  细胞结构与功能: 'cell-structure-function',
  磁珠分选: 'magnetic-bead-sorting',
  放射免疫: 'radioimmunoassay',
};

export type ProtocolDisciplineGroupId =
  | 'cell-organoid'
  | 'molecular-viral'
  | 'protein-immune'
  | 'singlecell-metab'
  | 'animal-plant';

export type ProtocolDisciplineGroup = {
  id: ProtocolDisciplineGroupId;
  label: string;
  shortLabel: string;
  description: string;
  categories: readonly ProtocolCategory[];
  featuredIds: readonly string[];
};

export const PROTOCOL_DISCIPLINE_GROUPS: readonly ProtocolDisciplineGroup[] = [
  {
    id: 'cell-organoid',
    label: '细胞与类器官',
    shortLabel: '细胞培养 / 成像',
    description: '涵盖贴壁与悬浮传代、支原体排查、原代神经元、多能干细胞、3D 类器官芯片及多色显微成像。',
    categories: ['细胞培养', '细胞成像', '细胞结构与功能'],
    featuredIds: [
      'cell-cultivation',
      'mycoplasma-detection-elimination',
      'primary-neuron-culture',
      'organoid-pdo-coculture',
      'organ-on-a-chip-teer',
      'multiplex-ihc-tsa',
    ],
  },
  {
    id: 'molecular-viral',
    label: '分子与病毒递送',
    shortLabel: '分子 / 基因 / 递送',
    description: '涵盖核酸提取、qRT-PCR、CUT&Tag、精准基因编辑、液体活检数字 PCR、rAAV 包装与 LNP-mRNA 递送。',
    categories: ['分子生物学', '病毒与递送'],
    featuredIds: [
      'qpcr-qrtpcr',
      'trizol-total-rna-extraction',
      'cut-and-tag-assay',
      'aav-packaging-purification-titer',
      'lnp-mrna-encapsulation-qc',
      'ddpcr-crispr-diagnostics',
    ],
  },
  {
    id: 'protein-immune',
    label: '蛋白与免疫',
    shortLabel: '蛋白 / 互作 / 免疫',
    description: '涵盖 Western Blot、磷酸化与核质分离、Co-IP、SPR/BLI 结合动力学、靶向蛋白降解及多因子免疫检测。',
    categories: ['蛋白检测', '蛋白研究', '免疫检测', '放射免疫'],
    featuredIds: [
      'western-blot',
      'phospho-western-blot',
      'spr-biacore-kinetics',
      'bli-octet-kinetics',
      'protac-molecular-glue-degradation',
      'elisa-sandwich',
    ],
  },
  {
    id: 'singlecell-metab',
    label: '单细胞与代谢',
    shortLabel: '单细胞 / 流式 / 代谢',
    description: '涵盖单细胞核与空间转录组、Perturb-seq、多色流式、原代免疫细胞分选扩增及 Seahorse 能量代谢。',
    categories: ['细胞代谢', '细胞分析', '单细胞分析', '细胞分离', '磁珠分选'],
    featuredIds: [
      'single-cell-rna-seq',
      'spatial-transcriptomics-visium-ish',
      'seahorse-xf-ocr-ecar',
      'flow-cytometry',
      'autophagy-flux-assay',
      'primary-t-cell-activation-car',
    ],
  },
  {
    id: 'animal-plant',
    label: '动物与植物模型',
    shortLabel: '模式动物 / 植物',
    description: '涵盖大小鼠给药采血、立体定位与疾病造模、斑马鱼显微注射、果蝇遗传杂交及植物原生质体转化。',
    categories: ['动物与模式生物', '植物生物学'],
    featuredIds: [
      'rodent-dosing-routes',
      'rodent-tumor-xenograft-syngeneic',
      'mouse-stereotaxic-brain-injection',
      'zebrafish-embryo-microinjection',
      'drosophila-crosses-virgin-collection',
      'plant-protoplast-peg-transformation',
    ],
  },
] as const;

export function getDisciplineGroupForCategory(
  category: string,
): ProtocolDisciplineGroup | undefined {
  return PROTOCOL_DISCIPLINE_GROUPS.find((group) =>
    (group.categories as readonly string[]).includes(category),
  );
}

export type ProtocolRelatedProduct = {
  name: string;
  cat: string;
  code: string;
};

export type ProtocolShardRecord = {
  id: string;
  title: string;
  category: ProtocolCategory;
  iconName: ProtocolIconName;
  iconColor: string;
  bgColor: string;
  difficulty: ProtocolDifficulty;
  duration: string;
  description: string;
  aliases: string[];
  relatedBufferIds?: string[];
  relatedTrendIds?: string[];
  schematicId?: string;
  steps: string[];
  tips: string[];
  communityTips: string[];
  relatedProducts?: ProtocolRelatedProduct[];
};

export type ProtocolEnrichmentMeta = {
  aliases: string[];
  relatedBufferIds?: string[];
  relatedTrendIds?: string[];
  schematicId?: string;
};
