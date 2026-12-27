import { PROTOCOL_CATEGORY_SLUGS } from '@/data/protocol-taxonomy';
import { getSceneTheme } from '@/lib/scene-theme';

export type ResearchTrendArtwork = {
  webp: string;
  avif: string;
  liveWebp: string;
  alt: string;
};

export type TopicCardMediaDescriptor = {
  staticSrc: string;
  liveSrc?: string;
  avifSrc?: string;
  tone: 'editorial-light' | 'photo';
  accentColor?: string;
};

/**
 * Unique 1-to-1 filename stem map for all 48 published research trends (H001-H050, excluding H013/H039).
 * Matches public/images/research/trends/<stem>.{webp,avif} and
 * public/images/live-photo/trends/<stem>.webp.
 */
const RESEARCH_TREND_STEM_BY_ID: Readonly<Record<string, string>> = {
  H001: 'h001-structure-interaction',
  H002: 'h002-ai-molecular-design',
  H003: 'h003-ai-phenotyping',
  H004: 'h004-long-read-pangenome',
  H005: 'h005-single-cell-epigenomics',
  H006: 'h006-crispr-precision-editing',
  H007: 'b02-single-cell-perturbation',
  H008: 'h008-spatial-multiomics',
  H009: 'h009-single-cell-multimodal',
  H010: 'b07-multiomics-networks',
  H011: 'h011-longitudinal-omics-dynamics',
  H012: 'h012-biomedical-knowledge-graphs',
  H014: 'h014-cryo-em',
  H015: 'h015-de-novo-design',
  H016: 'h016-molecular-lineage-tracing',
  H017: 'h017-multi-organ-aging-healthspan',
  H018: 'h018-organelle-ferroptosis',
  H019: 'b03-organoid-organ-chip',
  H020: 'h020-organ-chips-microphysiological',
  H021: 'h021-organoid-stem-cell-manufacturing',
  H022: 'h022-tumor-spatial-immunity',
  H023: 'b05-tumor-immune-therapy',
  H024: 'h024-immune-checkpoints-combination',
  H025: 'b01-tumor-ecosystem',
  H026: 'h026-clonal-evolution-metastasis',
  H027: 'h027-molecular-stratification-oncology',
  H028: 'b08-aging-neural-atlas',
  H029: 'h029-neurodegenerative-atlas',
  H030: 'h030-neural-interfaces-neuromodulation',
  H031: 'h031-pathogen-genomics-surveillance',
  H032: 'b09-pathogen-vaccine-delivery',
  H033: 'h033-antimicrobial-resistance-strategies',
  H034: 'b04-microbiome-metabolism',
  H035: 'h035-metabolic-inflammation',
  H036: 'h036-obesity-fatty-liver-cardiometabolic',
  H037: 'h037-liquid-biopsy-biomarkers',
  H038: 'b10-neurodiagnostic-clinical-data',
  H040: 'h040-phenotypic-screening',
  H041: 'h041-rna-lnp-targeted-delivery',
  H042: 'h042-human-pkpd-adme-tox',
  H043: 'h043-decentralized-clinical-trials',
  H044: 'h044-real-world-evidence-target-trial',
  H045: 'h045-multicenter-clinical-cohorts',
  H046: 'h046-ai-virtual-cells',
  H047: 'h047-rna-epigenetic-editing',
  H048: 'h048-autoimmune-in-vivo-cart',
  H049: 'h049-incretin-metabolic-regulation',
  H050: 'h050-protein-degradation-molecular-glues',
};

const RESEARCH_TREND_GROUP_COLOR_BY_ID: Readonly<Record<string, string>> = {
  F01: '#0284c7', // 计算、结构与分子工程
  F02: '#0d9488', // 基因组、单细胞与系统生物学
  F03: '#059669', // 人体模型与生物制造
  F04: '#047857', // 免疫与肿瘤
  F05: '#7c3aed', // 神经、感染与代谢
  F06: '#2563eb', // 分子检测与临床证据
  F07: '#d97706', // 药物发现、递送与转化
};

const RESEARCH_TREND_GROUP_BY_TOPIC_ID: Readonly<Record<string, string>> = {
  H001: 'F01', H002: 'F01', H003: 'F01', H014: 'F01', H015: 'F01', H046: 'F01',
  H004: 'F02', H005: 'F02', H006: 'F02', H007: 'F02', H008: 'F02', H009: 'F02',
  H010: 'F02', H011: 'F02', H012: 'F02', H016: 'F02', H017: 'F02', H018: 'F02', H047: 'F02',
  H019: 'F03', H020: 'F03', H021: 'F03',
  H022: 'F04', H023: 'F04', H024: 'F04', H025: 'F04', H026: 'F04', H027: 'F04', H048: 'F04',
  H028: 'F05', H029: 'F05', H030: 'F05', H031: 'F05', H032: 'F05', H033: 'F05',
  H034: 'F05', H035: 'F05', H036: 'F05', H049: 'F05',
  H037: 'F06', H038: 'F06', H043: 'F06', H044: 'F06', H045: 'F06',
  H040: 'F07', H041: 'F07', H042: 'F07', H050: 'F07',
};

export const UNIQUE_RESEARCH_TREND_STEMS: readonly string[] = Array.from(
  new Set(Object.values(RESEARCH_TREND_STEM_BY_ID)),
).sort();

export function getResearchTrendArtwork(topicId: string): ResearchTrendArtwork | undefined {
  const stem = RESEARCH_TREND_STEM_BY_ID[topicId];
  if (!stem) return undefined;
  return {
    webp: `/images/research/trends/${stem}.webp`,
    avif: `/images/research/trends/${stem}.avif`,
    liveWebp: `/images/live-photo/trends/${stem}.webp`,
    alt: '',
  };
}

export function getResearchTrendAccentColor(topicId: string): string {
  const groupId = RESEARCH_TREND_GROUP_BY_TOPIC_ID[topicId] ?? 'F04';
  return RESEARCH_TREND_GROUP_COLOR_BY_ID[groupId] ?? '#047857';
}

export function getResearchTrendCardMedia(topicId: string): TopicCardMediaDescriptor | undefined {
  const artwork = getResearchTrendArtwork(topicId);
  if (!artwork) return undefined;
  return {
    staticSrc: artwork.webp,
    liveSrc: artwork.liveWebp,
    avifSrc: artwork.avif,
    tone: 'editorial-light',
    accentColor: getResearchTrendAccentColor(topicId),
  };
}

export function getProtocolCategoryLivePhotoArtwork(
  category: string,
): TopicCardMediaDescriptor | undefined {
  const slug = (PROTOCOL_CATEGORY_SLUGS as Readonly<Record<string, string>>)[category];
  if (!slug) return undefined;
  return {
    staticSrc: `/images/protocols/categories/${slug}.webp`,
    liveSrc: `/images/live-photo/protocols/${slug}.webp`,
    tone: 'editorial-light',
    accentColor: '#047857',
  };
}

function protocolMediaFromPath(kind: 'protocols' | 'trends', stem: string): TopicCardMediaDescriptor {
  return {
    staticSrc:
      kind === 'protocols'
        ? `/images/protocols/categories/${stem}.webp`
        : `/images/research/trends/${stem}.webp`,
    liveSrc: `/images/live-photo/${kind}/${stem}.webp`,
    tone: 'editorial-light',
    accentColor: '#047857',
  };
}

const PROTOCOL_KEYWORD_CANDIDATES: readonly {
  pattern: RegExp;
  media: readonly [kind: 'protocols' | 'trends', stem: string][];
}[] = [
  {
    pattern: /car-t|ldh|cytotoxicity|immune-killing|杀伤|细胞毒性/i,
    media: [
      ['trends', 'b05-tumor-immune-therapy'],
      ['trends', 'h048-autoimmune-in-vivo-cart'],
      ['trends', 'h022-tumor-spatial-immunity'],
    ],
  },
  {
    pattern: /原代\s*t\s*细胞|primary-t-cell|磁珠激活|treg|car\s*病毒/i,
    media: [
      ['protocols', 'magnetic-bead-sorting'],
      ['trends', 'h048-autoimmune-in-vivo-cart'],
      ['protocols', 'cell-isolation'],
    ],
  },
  {
    pattern: /ics|foxp3|intracellular-cytokine|胞内细胞因子|破膜固定/i,
    media: [
      ['protocols', 'cell-structure-function'],
      ['protocols', 'immunoassay'],
      ['trends', 'b05-tumor-immune-therapy'],
    ],
  },
  {
    pattern: /edu|click-chemistry|dna\s*合成|cell-cycle|细胞周期|pi\s*染色|增殖/i,
    media: [
      ['protocols', 'molecular-biology'],
      ['trends', 'h004-long-read-pangenome'],
      ['protocols', 'cell-culture'],
    ],
  },
  {
    pattern: /annexin|apoptosis|凋亡|铁死亡|ferroptosis|bodipy|gsh|mda/i,
    media: [
      ['protocols', 'cell-metabolism'],
      ['trends', 'b01-tumor-ecosystem'],
      ['protocols', 'cell-structure-function'],
    ],
  },
  {
    pattern: /jc-1|tmre|mito|线粒体|ros|活性氧|seahorse|ocr|ecar|糖酵解/i,
    media: [
      ['trends', 'b04-microbiome-metabolism'],
      ['protocols', 'cell-metabolism'],
      ['trends', 'h049-incretin-metabolic-regulation'],
    ],
  },
  {
    pattern: /cba|luminex|液相芯片|微球|multiplex-bead|多因子/i,
    media: [
      ['protocols', 'immunoassay'],
      ['trends', 'b10-neurodiagnostic-clinical-data'],
      ['protocols', 'radioimmunoassay'],
    ],
  },
  {
    pattern: /flow-cytometry|流式/i,
    media: [
      ['protocols', 'cell-analysis'],
      ['trends', 'h009-single-cell-multimodal'],
      ['trends', 'b02-single-cell-perturbation'],
    ],
  },
  {
    pattern: /elispot|elisa|夹心|效价|radioimmunoassay|放射免疫/i,
    media: [
      ['protocols', 'immunoassay'],
      ['protocols', 'radioimmunoassay'],
      ['trends', 'b09-pathogen-vaccine-delivery'],
    ],
  },
  {
    pattern: /spatial|空间转录组|空间多组学|ihc|免疫组化|mIHC|tsa|免疫荧光|fish/i,
    media: [
      ['trends', 'h008-spatial-multiomics'],
      ['protocols', 'cell-imaging'],
      ['trends', 'h022-tumor-spatial-immunity'],
    ],
  },
  {
    pattern: /single-cell|scrna|snrna|cite-seq|单细胞/i,
    media: [
      ['protocols', 'single-cell-analysis'],
      ['trends', 'h009-single-cell-multimodal'],
      ['trends', 'b02-single-cell-perturbation'],
    ],
  },
  {
    pattern: /cryo-em|冷冻电镜|负染|vitrification/i,
    media: [
      ['trends', 'h014-cryo-em'],
      ['trends', 'h001-structure-interaction'],
      ['trends', 'h015-de-novo-design'],
      ['protocols', 'protein-research'],
    ],
  },
  {
    pattern: /spr|biacore|bli|octet|动力学|亲和力|epitope/i,
    media: [
      ['trends', 'h001-structure-interaction'],
      ['trends', 'h015-de-novo-design'],
      ['protocols', 'protein-research'],
      ['trends', 'h002-ai-molecular-design'],
    ],
  },
  {
    pattern: /co-ip|coip|immunoprecipitation|免疫共沉淀|免疫沉淀/i,
    media: [
      ['protocols', 'protein-research'],
      ['protocols', 'protein-detection'],
      ['trends', 'h001-structure-interaction'],
      ['trends', 'b07-multiomics-networks'],
    ],
  },
  {
    pattern: /sec|凝胶过滤|size-exclusion|寡聚|ni-nta|iptg|咪唑|亲和纯化|重组蛋白|gst|pull-down|pulldown|turboid|bioid|邻近标记|cetsa|热转变/i,
    media: [
      ['protocols', 'protein-research'],
      ['trends', 'h002-ai-molecular-design'],
      ['trends', 'h015-de-novo-design'],
      ['trends', 'h001-structure-interaction'],
      ['protocols', 'protein-detection'],
      ['trends', 'b07-multiomics-networks'],
    ],
  },
  {
    pattern: /coomassie|银染|native-page|核质分级|fractionation|bca|bradford|2d-gel|质谱|lc-ms|tmt|dia|proteomics/i,
    media: [
      ['protocols', 'protein-detection'],
      ['trends', 'b07-multiomics-networks'],
      ['protocols', 'protein-research'],
      ['trends', 'h014-cryo-em'],
      ['trends', 'h002-ai-molecular-design'],
    ],
  },
  {
    pattern: /protac|分子胶|degradation|泛素|互作/i,
    media: [
      ['trends', 'h050-protein-degradation-molecular-glues'],
      ['trends', 'h001-structure-interaction'],
      ['protocols', 'protein-research'],
    ],
  },
  {
    pattern: /western|wb|phospho|转膜|电泳/i,
    media: [
      ['protocols', 'protein-detection'],
      ['protocols', 'protein-research'],
      ['trends', 'h014-cryo-em'],
    ],
  },
  {
    pattern: /mirna|lncrna|sirna|shrna|luciferase|双荧光素酶|cfdna|ctdna|plasmid|质粒|gibson|无缝克隆|转化|大肠杆菌|colony|菌落|琼脂糖/i,
    media: [
      ['protocols', 'molecular-biology'],
      ['trends', 'h004-long-read-pangenome'],
      ['trends', 'h047-rna-epigenetic-editing'],
      ['trends', 'b10-neurodiagnostic-clinical-data'],
      ['trends', 'b07-multiomics-networks'],
      ['protocols', 'viral-delivery'],
    ],
  },
  {
    pattern: /histology|masson|he-staining|h&e|组织透明化|clearing|cell-painting|石蜡|冰冻切片|共聚焦|confocal|活细胞成像/i,
    media: [
      ['protocols', 'cell-imaging'],
      ['trends', 'h008-spatial-multiomics'],
      ['trends', 'h003-ai-phenotyping'],
      ['protocols', 'cell-structure-function'],
      ['trends', 'h022-tumor-spatial-immunity'],
    ],
  },
  {
    pattern: /xenograft|移植瘤|colitis|结肠炎|sepsis|脓毒症|behavioral|行为学|hfd|高脂|糖尿病|给药|采血|尾静脉|麻醉/i,
    media: [
      ['protocols', 'animal-model-organisms'],
      ['trends', 'b01-tumor-ecosystem'],
      ['trends', 'h049-incretin-metabolic-regulation'],
      ['trends', 'b08-aging-neural-atlas'],
      ['trends', 'b05-tumor-immune-therapy'],
      ['trends', 'b09-pathogen-vaccine-delivery'],
    ],
  },
  {
    pattern: /autophagy|自噬|senescence|衰老|hypoxia|缺氧|wound-healing|划痕|transwell|侵袭|迁移|revival|复苏|冻存|suspension|悬浮|ipsc|干细胞|contamination|支原体|astrocyte|星形胶质|bmdm|巨噬细胞/i,
    media: [
      ['protocols', 'cell-culture'],
      ['protocols', 'cell-structure-function'],
      ['trends', 'b03-organoid-organ-chip'],
      ['trends', 'h046-ai-virtual-cells'],
      ['trends', 'h040-phenotypic-screening'],
      ['trends', 'b08-aging-neural-atlas'],
    ],
  },
  {
    pattern: /aav|lnp|mrna|lentiv|慢病毒|腺病毒|递送|封装|转导/i,
    media: [
      ['protocols', 'viral-delivery'],
      ['trends', 'b09-pathogen-vaccine-delivery'],
      ['trends', 'h048-autoimmune-in-vivo-cart'],
    ],
  },
  {
    pattern: /crispr|cut-and-tag|rna\s*编辑|epigenetic|表观|gene-editing/i,
    media: [
      ['trends', 'h047-rna-epigenetic-editing'],
      ['trends', 'b02-single-cell-perturbation'],
      ['protocols', 'molecular-biology'],
    ],
  },
  {
    pattern: /organoid|类器官|器官芯片|chip|teer|3d|球体/i,
    media: [
      ['trends', 'b03-organoid-organ-chip'],
      ['protocols', 'cell-culture'],
      ['trends', 'h040-phenotypic-screening'],
    ],
  },
  {
    pattern: /pcr|qpcr|qrt|rna\s*提取|trizol|克隆|ddpcr|核酸/i,
    media: [
      ['protocols', 'molecular-biology'],
      ['trends', 'h004-long-read-pangenome'],
      ['trends', 'b10-neurodiagnostic-clinical-data'],
    ],
  },
  {
    pattern: /植物|原生质体|农杆菌|拟南芥|ctab/i,
    media: [
      ['protocols', 'plant-biology'],
      ['trends', 'b04-microbiome-metabolism'],
    ],
  },
  {
    pattern: /神经|neuron|脑片|斑马鱼|果蝇|动物|灌注|造模|立体定位/i,
    media: [
      ['protocols', 'animal-model-organisms'],
      ['trends', 'b08-aging-neural-atlas'],
      ['trends', 'h003-ai-phenotyping'],
    ],
  },
];

type ProtocolMediaRef = readonly [kind: 'protocols' | 'trends', stem: string];

const PROTOCOL_CATEGORY_NEIGHBOR_MEDIA: Readonly<Record<string, readonly ProtocolMediaRef[]>> = {
  分子生物学: [
    ['trends', 'h004-long-read-pangenome'],
    ['trends', 'h047-rna-epigenetic-editing'],
    ['trends', 'b07-multiomics-networks'],
    ['trends', 'b10-neurodiagnostic-clinical-data'],
    ['trends', 'b02-single-cell-perturbation'],
    ['protocols', 'viral-delivery'],
    ['protocols', 'single-cell-analysis'],
    ['protocols', 'protein-detection'],
    ['protocols', 'cell-culture'],
    ['trends', 'h002-ai-molecular-design'],
  ],
  细胞培养: [
    ['trends', 'b03-organoid-organ-chip'],
    ['protocols', 'cell-structure-function'],
    ['trends', 'h046-ai-virtual-cells'],
    ['trends', 'h040-phenotypic-screening'],
    ['protocols', 'cell-imaging'],
    ['protocols', 'cell-analysis'],
    ['protocols', 'cell-isolation'],
    ['protocols', 'cell-metabolism'],
    ['trends', 'h003-ai-phenotyping'],
    ['trends', 'b01-tumor-ecosystem'],
  ],
  蛋白检测: [
    ['protocols', 'protein-research'],
    ['trends', 'h014-cryo-em'],
    ['trends', 'h001-structure-interaction'],
    ['trends', 'b07-multiomics-networks'],
    ['protocols', 'immunoassay'],
    ['protocols', 'cell-imaging'],
    ['trends', 'h050-protein-degradation-molecular-glues'],
    ['protocols', 'radioimmunoassay'],
    ['trends', 'h002-ai-molecular-design'],
    ['protocols', 'molecular-biology'],
  ],
  蛋白研究: [
    ['trends', 'h001-structure-interaction'],
    ['trends', 'h015-de-novo-design'],
    ['trends', 'h014-cryo-em'],
    ['trends', 'h050-protein-degradation-molecular-glues'],
    ['protocols', 'protein-detection'],
    ['trends', 'h002-ai-molecular-design'],
    ['trends', 'b07-multiomics-networks'],
    ['protocols', 'immunoassay'],
    ['protocols', 'cell-structure-function'],
    ['protocols', 'radioimmunoassay'],
  ],
  细胞成像: [
    ['trends', 'h008-spatial-multiomics'],
    ['trends', 'h003-ai-phenotyping'],
    ['protocols', 'cell-structure-function'],
    ['trends', 'h022-tumor-spatial-immunity'],
    ['protocols', 'cell-culture'],
    ['protocols', 'cell-analysis'],
    ['trends', 'h046-ai-virtual-cells'],
    ['trends', 'b03-organoid-organ-chip'],
    ['trends', 'b08-aging-neural-atlas'],
    ['protocols', 'single-cell-analysis'],
  ],
  动物与模式生物: [
    ['trends', 'b08-aging-neural-atlas'],
    ['trends', 'b01-tumor-ecosystem'],
    ['trends', 'b05-tumor-immune-therapy'],
    ['trends', 'h049-incretin-metabolic-regulation'],
    ['trends', 'b09-pathogen-vaccine-delivery'],
    ['trends', 'h003-ai-phenotyping'],
    ['protocols', 'cell-imaging'],
    ['protocols', 'viral-delivery'],
    ['trends', 'b04-microbiome-metabolism'],
    ['trends', 'b10-neurodiagnostic-clinical-data'],
  ],
  细胞分析: [
    ['trends', 'h009-single-cell-multimodal'],
    ['trends', 'b02-single-cell-perturbation'],
    ['protocols', 'single-cell-analysis'],
    ['protocols', 'cell-isolation'],
    ['protocols', 'magnetic-bead-sorting'],
    ['protocols', 'cell-structure-function'],
    ['protocols', 'immunoassay'],
    ['trends', 'b05-tumor-immune-therapy'],
    ['trends', 'h040-phenotypic-screening'],
    ['trends', 'h046-ai-virtual-cells'],
  ],
  细胞代谢: [
    ['trends', 'b04-microbiome-metabolism'],
    ['trends', 'h049-incretin-metabolic-regulation'],
    ['protocols', 'cell-structure-function'],
    ['trends', 'b01-tumor-ecosystem'],
    ['protocols', 'cell-analysis'],
    ['protocols', 'cell-culture'],
    ['trends', 'h046-ai-virtual-cells'],
    ['trends', 'b07-multiomics-networks'],
    ['trends', 'b08-aging-neural-atlas'],
    ['protocols', 'immunoassay'],
  ],
  病毒与递送: [
    ['trends', 'b09-pathogen-vaccine-delivery'],
    ['trends', 'h048-autoimmune-in-vivo-cart'],
    ['protocols', 'molecular-biology'],
    ['trends', 'h047-rna-epigenetic-editing'],
    ['protocols', 'cell-culture'],
    ['trends', 'b02-single-cell-perturbation'],
    ['trends', 'h002-ai-molecular-design'],
    ['protocols', 'animal-model-organisms'],
    ['protocols', 'cell-isolation'],
    ['trends', 'b05-tumor-immune-therapy'],
  ],
  单细胞分析: [
    ['trends', 'h009-single-cell-multimodal'],
    ['trends', 'b02-single-cell-perturbation'],
    ['trends', 'h008-spatial-multiomics'],
    ['trends', 'b07-multiomics-networks'],
    ['protocols', 'cell-analysis'],
    ['protocols', 'molecular-biology'],
    ['trends', 'h046-ai-virtual-cells'],
    ['trends', 'h022-tumor-spatial-immunity'],
    ['trends', 'h004-long-read-pangenome'],
    ['protocols', 'cell-isolation'],
  ],
  细胞分离: [
    ['protocols', 'magnetic-bead-sorting'],
    ['protocols', 'cell-analysis'],
    ['protocols', 'single-cell-analysis'],
    ['trends', 'h048-autoimmune-in-vivo-cart'],
    ['trends', 'b05-tumor-immune-therapy'],
    ['protocols', 'cell-culture'],
    ['trends', 'h009-single-cell-multimodal'],
    ['protocols', 'immunoassay'],
    ['trends', 'b01-tumor-ecosystem'],
    ['protocols', 'cell-structure-function'],
  ],
  植物生物学: [
    ['trends', 'b04-microbiome-metabolism'],
    ['protocols', 'molecular-biology'],
    ['protocols', 'cell-culture'],
    ['protocols', 'cell-imaging'],
    ['trends', 'h004-long-read-pangenome'],
    ['trends', 'b07-multiomics-networks'],
    ['protocols', 'cell-metabolism'],
    ['trends', 'h003-ai-phenotyping'],
  ],
  免疫检测: [
    ['protocols', 'radioimmunoassay'],
    ['trends', 'b09-pathogen-vaccine-delivery'],
    ['trends', 'b05-tumor-immune-therapy'],
    ['trends', 'h022-tumor-spatial-immunity'],
    ['protocols', 'protein-detection'],
    ['protocols', 'cell-analysis'],
    ['trends', 'b10-neurodiagnostic-clinical-data'],
    ['trends', 'h048-autoimmune-in-vivo-cart'],
    ['protocols', 'protein-research'],
    ['protocols', 'cell-imaging'],
  ],
  细胞结构与功能: [
    ['protocols', 'cell-imaging'],
    ['protocols', 'cell-culture'],
    ['protocols', 'cell-metabolism'],
    ['protocols', 'cell-analysis'],
    ['trends', 'h003-ai-phenotyping'],
    ['trends', 'h046-ai-virtual-cells'],
    ['trends', 'b03-organoid-organ-chip'],
    ['trends', 'h008-spatial-multiomics'],
    ['trends', 'b01-tumor-ecosystem'],
    ['protocols', 'protein-detection'],
  ],
  磁珠分选: [
    ['protocols', 'cell-isolation'],
    ['protocols', 'cell-analysis'],
    ['trends', 'h048-autoimmune-in-vivo-cart'],
    ['trends', 'b05-tumor-immune-therapy'],
    ['protocols', 'single-cell-analysis'],
    ['protocols', 'immunoassay'],
    ['protocols', 'cell-culture'],
    ['trends', 'h009-single-cell-multimodal'],
    ['trends', 'h022-tumor-spatial-immunity'],
    ['protocols', 'protein-research'],
  ],
  放射免疫: [
    ['protocols', 'immunoassay'],
    ['protocols', 'protein-detection'],
    ['trends', 'b10-neurodiagnostic-clinical-data'],
    ['trends', 'b09-pathogen-vaccine-delivery'],
    ['protocols', 'protein-research'],
    ['trends', 'b05-tumor-immune-therapy'],
    ['trends', 'h001-structure-interaction'],
    ['protocols', 'cell-analysis'],
    ['trends', 'h049-incretin-metabolic-regulation'],
    ['trends', 'b04-microbiome-metabolism'],
  ],
};

const ALL_PROTOCOL_MECHANISM_POOL: readonly TopicCardMediaDescriptor[] = [
  ...Array.from(new Set(Object.values(PROTOCOL_CATEGORY_SLUGS))).map((stem) =>
    protocolMediaFromPath('protocols', stem),
  ),
  ...UNIQUE_RESEARCH_TREND_STEMS.map((stem) => protocolMediaFromPath('trends', stem)),
];

/**
 * Resolves per-card artwork for a list of protocols in one section while enforcing
 * zero duplicate liveSrc entries inside that grid (up to the 40 unique mechanism WebPs).
 * Falls back through keyword-matched mechanism animations -> category artwork ->
 * category neighbors -> remaining global mechanism pool -> first candidate if > 40.
 */
export function resolveProtocolCardMediaList(
  protocols: readonly { id: string; title: string; category: string }[],
): (TopicCardMediaDescriptor | undefined)[] {
  const usedLiveSrcs = new Set<string>();

  return protocols.map((protocol) => {
    const haystack = `${protocol.id} ${protocol.title} ${protocol.category}`;
    const candidates: TopicCardMediaDescriptor[] = [];

    for (const rule of PROTOCOL_KEYWORD_CANDIDATES) {
      if (rule.pattern.test(haystack)) {
        for (const [kind, stem] of rule.media) {
          candidates.push(protocolMediaFromPath(kind, stem));
        }
      }
    }

    const categoryDefault = getProtocolCategoryLivePhotoArtwork(protocol.category);
    if (categoryDefault) {
      candidates.push(categoryDefault);
    }

    const neighbors = PROTOCOL_CATEGORY_NEIGHBOR_MEDIA[protocol.category] ?? [];
    for (const [kind, stem] of neighbors) {
      candidates.push(protocolMediaFromPath(kind, stem));
    }

    candidates.push(...ALL_PROTOCOL_MECHANISM_POOL);

    for (const candidate of candidates) {
      if (candidate.liveSrc && !usedLiveSrcs.has(candidate.liveSrc)) {
        usedLiveSrcs.add(candidate.liveSrc);
        return candidate;
      }
    }

    return candidates[0];
  });
}

const SCENE_LIVE_PHOTO_VERSION = 'v2';

export function getSceneLivePhotoArtwork(slug: string): TopicCardMediaDescriptor {
  const theme = getSceneTheme(slug);
  return {
    staticSrc: theme.heroIllustration ?? theme.heroImage,
    liveSrc: `/images/live-photo/scenes/${slug}.webp?v=${SCENE_LIVE_PHOTO_VERSION}`,
    tone: 'photo',
    accentColor: '#047857',
  };
}

export function getResearchTrendHeroArtworkMap(): Readonly<Record<string, { webp: string; avif: string; alt: string }>> {
  const map: Record<string, { webp: string; avif: string; alt: string }> = {};
  for (const topicId of Object.keys(RESEARCH_TREND_STEM_BY_ID)) {
    const artwork = getResearchTrendArtwork(topicId);
    if (artwork) {
      map[topicId] = { webp: artwork.webp, avif: artwork.avif, alt: artwork.alt };
    }
  }
  return map;
}

export { RESEARCH_TREND_STEM_BY_ID };
