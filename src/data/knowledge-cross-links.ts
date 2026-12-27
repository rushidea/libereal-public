import {
  PROTOCOL_TO_SCHEMATIC_ID,
  type ProtocolSchematicId,
} from '@/components/protocols/schematics/schematic-types';
import { getBufferById } from './buffers-detail';
import { getProtocolById, protocols } from './protocols-detail';
import { RESEARCH_TREND_CROSS_LINKS } from './protocol-shards/legacy-enrichment';
import { researchTrendTopics } from './research-trends-navigation';

export type CrossLinkedBuffer = {
  id: string;
  name: string;
  category: string;
};

export type CrossLinkedTrend = {
  id: string;
  label: string;
  href: string;
  sectionLabel: string;
};

export type CrossLinkedProtocol = {
  id: string;
  title: string;
  category: string;
  difficulty: '基础' | '中级' | '高级';
};

export type SceneEmbeddedToolId =
  | 'elisa'
  | 'spectra'
  | 'cd-markers'
  | 'buffer-calc'
  | 'dilution-calc'
  | 'solution-calc'
  | 'mw-calc'
  | 'unit-calc';

export type CrossLinkedScene = {
  slug: string;
  title: string;
  eyebrow: string;
};

export type CrossLinkedBufferDetail = {
  id: string;
  name: string;
  category: string;
  description: string;
  components: readonly { name: string; amount: string }[];
  storage: string;
  concentrationMultipliers?: readonly number[];
};

export type SceneWorkbenchLinks = {
  protocols: CrossLinkedProtocol[];
  buffers: CrossLinkedBufferDetail[];
  trends: CrossLinkedTrend[];
  schematicIds: ProtocolSchematicId[];
  schematicProtocolIds: string[];
  wechatArticleSlugs: string[];
  experimentFaqCategoryId: string | null;
  embeddedTools: SceneEmbeddedToolId[];
};

type SceneWorkbenchConfig = {
  meta: CrossLinkedScene;
  protocolIds: readonly string[];
  bufferIds: readonly string[];
  trendIds: readonly string[];
  wechatArticleSlugs: readonly string[];
  experimentFaqCategoryId: string | null;
  embeddedTools: readonly SceneEmbeddedToolId[];
  schematicIds: readonly ProtocolSchematicId[];
};

const SCENE_WORKBENCH_CONFIGS: readonly SceneWorkbenchConfig[] = [
  {
    meta: {
      slug: 'western-blot',
      title: 'Western Blot',
      eyebrow: '蛋白表达检测与验证',
    },
    protocolIds: [
      'western-blot',
      'phospho-western-blot',
      'bca-protein-assay',
      'coomassie-silver-staining',
      'nuclear-cytoplasmic-fractionation',
      'native-page-blue-native',
      'immunoprecipitation',
      'coip',
      'autophagy-flux-assay',
      'protac-molecular-glue-degradation',
    ],
    bufferIds: [
      'tbst',
      'tbs-buffer',
      'ripa',
      'sds-loading',
      'sds-running-buffer',
      'transfer-buffer',
      'blocking-buffer',
      'bsa-blocking-buffer',
      'ponceau-s',
      'stripping',
      'stripping-buffer',
      'tris-hcl-8-8',
      'tris-hcl-6-8',
      'mops-sds-running-buffer',
      'mes-sds-running-buffer',
      'caps-transfer-buffer',
      'coomassie',
      'coomassie-gel',
    ],
    trendIds: ['H050', 'H018', 'H040', 'H027'],
    wechatArticleSlugs: ['004-antibody-storage-myths'],
    experimentFaqCategoryId: 'western-blot',
    embeddedTools: ['buffer-calc', 'mw-calc', 'dilution-calc'],
    schematicIds: ['wb-transfer-sandwich'],
  },
  {
    meta: {
      slug: 'elisa',
      title: 'ELISA',
      eyebrow: '酶联免疫吸附试验',
    },
    protocolIds: [
      'elisa-sandwich',
      'indirect-elisa-antibody-titer',
      'multiplex-bead-cytokine-assay',
      'radioimmunoassay',
      'elispot',
      'pseudovirus-neutralization-pvnt50',
    ],
    bufferIds: [
      'pbs',
      'pbst',
      'carbonate-coating-buffer',
      'elisa-blocking-diluent',
      'citrate-phosphate-buffer',
    ],
    trendIds: ['H032', 'H037', 'H038', 'H035'],
    wechatArticleSlugs: [
      '024-elisa-kit-selection',
      '003-pipette-calibration',
      '004-antibody-storage-myths',
    ],
    experimentFaqCategoryId: 'elisa',
    embeddedTools: ['elisa', 'dilution-calc', 'buffer-calc'],
    schematicIds: [],
  },
  {
    meta: {
      slug: 'elispot-fluorospot',
      title: 'ELISpot / FluoroSpot',
      eyebrow: '单细胞分泌功能检测',
    },
    protocolIds: [
      'elispot',
      'immune-cell-isolation',
      'primary-t-cell-activation-car',
      'intracellular-cytokine-staining-ics',
      'multiplex-bead-cytokine-assay',
      'ldh-cytotoxicity-immune-killing',
    ],
    bufferIds: [
      'pbs',
      'dpbs',
      'rbc-lysis-buffer',
      'elisa-blocking-diluent',
      'pbst',
      'cell-freezing-medium',
    ],
    trendIds: ['H023', 'H024', 'H032', 'H048'],
    wechatArticleSlugs: [
      '024-elisa-kit-selection',
      '003-pipette-calibration',
      '010-serum-batch-difference',
    ],
    experimentFaqCategoryId: 'elisa',
    embeddedTools: ['dilution-calc', 'buffer-calc', 'unit-calc'],
    schematicIds: ['density-gradient-layers'],
  },
  {
    meta: {
      slug: 'ihc',
      title: 'IHC / 免疫组化',
      eyebrow: '组织定位与表达评估',
    },
    protocolIds: [
      'ihc',
      'he-staining-paraffin-frozen',
      'multiplex-ihc-tsa',
      'tunel-tissue-cell-apoptosis',
      'special-histology-masson-sirius-oilredo',
      'tissue-clearing-light-sheet-imaging',
      'rodent-anesthesia-transcardial-perfusion',
    ],
    bufferIds: [
      'pbs',
      'pbst',
      'tbs-buffer',
      'tbst',
      'fixative',
      'citrate-antigen-retrieval',
      'edta-antigen-retrieval',
      'dapi-solution',
      'if-blocking-buffer',
    ],
    trendIds: ['H022', 'H025', 'H008', 'H029'],
    wechatArticleSlugs: [
      '008-ihc-background-troubleshooting',
      '004-antibody-storage-myths',
      '018-nuclear-stain-choice',
    ],
    experimentFaqCategoryId: 'ihc',
    embeddedTools: ['buffer-calc', 'dilution-calc'],
    schematicIds: ['mihc-tsa-cycle'],
  },
  {
    meta: {
      slug: 'immunofluorescence',
      title: '免疫荧光',
      eyebrow: '荧光定位与共定位成像',
    },
    protocolIds: [
      'immunofluorescence',
      'multiplex-ihc-tsa',
      'live-cell-organelle-fluorescent-probes',
      'cell-painting-high-content-imaging',
      'fish',
      'tunel-tissue-cell-apoptosis',
      'tissue-clearing-light-sheet-imaging',
      'drosophila-brain-gut-wholemount-if',
    ],
    bufferIds: [
      'pbs',
      'pbt',
      'triton-pbt',
      'fixative',
      'dapi-solution',
      'if-blocking-buffer',
      'mes-tris',
      'codistaining',
      'drosophila-hl3-pbs',
    ],
    trendIds: ['H018', 'H022', 'H009', 'H014'],
    wechatArticleSlugs: ['018-nuclear-stain-choice', '004-antibody-storage-myths'],
    experimentFaqCategoryId: 'ihc',
    embeddedTools: ['spectra', 'buffer-calc', 'dilution-calc'],
    schematicIds: ['mihc-tsa-cycle'],
  },
  {
    meta: {
      slug: 'flow-cytometry',
      title: '流式细胞术',
      eyebrow: '单细胞多参数分析',
    },
    protocolIds: [
      'flow-cytometry',
      'annexin-v-apoptosis',
      'cell-cycle-pi-flow',
      'intracellular-cytokine-staining-ics',
      'edu-click-cell-proliferation',
      'mitochondrial-membrane-potential-ros',
      'ferroptosis-lipid-peroxidation',
      'multiplex-bead-cytokine-assay',
      'primary-t-cell-activation-car',
      'ldh-cytotoxicity-immune-killing',
    ],
    bufferIds: [
      'facs-staining-buffer',
      'macs-buffer',
      'pbs',
      'dpbs',
      'rbc-lysis-buffer',
      'fixative',
      'hbss-ca-mg-free',
    ],
    trendIds: ['H023', 'H024', 'H048', 'H025'],
    wechatArticleSlugs: ['004-antibody-storage-myths'],
    experimentFaqCategoryId: 'flow-cytometry',
    embeddedTools: ['spectra', 'cd-markers', 'buffer-calc'],
    schematicIds: ['annexin-pi-quadrants'],
  },
  {
    meta: {
      slug: 'magnetic-cell-separation',
      title: '免疫磁珠分选 / 细胞分离',
      eyebrow: '细胞富集、去除与 untouched 分离',
    },
    protocolIds: [
      'magnetic-bead-sorting',
      'immune-cell-isolation',
      'solid-tissue-enzymatic-dissociation',
      'primary-t-cell-activation-car',
      'mouse-bmdm-bmdc-differentiation',
      'flow-cytometry',
      'hemocytometer-trypan-blue-counting',
    ],
    bufferIds: [
      'macs-buffer',
      'facs-staining-buffer',
      'rbc-lysis-buffer',
      'isotonic-percoll',
      'collagenase-digestion-buffer',
      'hbss',
      'hbss-ca-mg-free',
      'dpbs',
    ],
    trendIds: ['H023', 'H048', 'H025', 'H035'],
    wechatArticleSlugs: ['010-serum-batch-difference'],
    experimentFaqCategoryId: 'flow-cytometry',
    embeddedTools: ['cd-markers', 'buffer-calc', 'dilution-calc'],
    schematicIds: ['density-gradient-layers', 'hemocytometer-grid'],
  },
  {
    meta: {
      slug: 'extracellular-vesicles',
      title: '细胞外囊泡研究',
      eyebrow: 'EV / 外泌体分离与表征',
    },
    protocolIds: [
      'exosome-isolation',
      'mirna-extraction',
      'mirna-body-fluid-ultrasensitive',
      'cfdna-ctdna-liquid-biopsy',
      'western-blot',
      'bca-protein-assay',
      'elisa-sandwich',
      'sec-protein-oligomer-qc',
    ],
    bufferIds: [
      'pbs',
      'dpbs',
      'ripa',
      'tbst',
      'iodixanol-gradient-buffer',
      'te-buffer',
    ],
    trendIds: ['H037', 'H038', 'H041', 'H034'],
    wechatArticleSlugs: [
      '005-cell-culture-contamination',
      '010-serum-batch-difference',
    ],
    experimentFaqCategoryId: 'cell-culture',
    embeddedTools: ['buffer-calc', 'dilution-calc', 'unit-calc'],
    schematicIds: ['trizol-three-phase'],
  },
  {
    meta: {
      slug: 'single-cell-omics',
      title: '单细胞组学',
      eyebrow: '单细胞测序与细胞图谱',
    },
    protocolIds: [
      'single-cell-rna-seq',
      'single-cell-multiomics',
      'single-nuclei-isolation-snrnaseq',
      'cite-seq-cell-hashing',
      'perturb-seq-single-cell-crispr',
      'solid-tissue-enzymatic-dissociation',
      'trizol-total-rna-extraction',
      'cut-and-tag-assay',
      'flow-cytometry',
      'hemocytometer-trypan-blue-counting',
    ],
    bufferIds: [
      'nuclei-ez-tst-buffer',
      'collagenase-digestion-buffer',
      'macs-buffer',
      'facs-staining-buffer',
      'dpbs',
      'hbss',
      'hbss-ca-mg-free',
      'rbc-lysis-buffer',
      'te-buffer',
    ],
    trendIds: ['H007', 'H005', 'H009', 'H016', 'H028', 'H046'],
    wechatArticleSlugs: ['015-primer-design-pitfalls'],
    experimentFaqCategoryId: 'flow-cytometry',
    embeddedTools: ['cd-markers', 'dilution-calc', 'buffer-calc'],
    schematicIds: ['density-gradient-layers', 'hemocytometer-grid'],
  },
  {
    meta: {
      slug: 'spatial-biology',
      title: '空间生物学',
      eyebrow: '空间转录组与空间蛋白组',
    },
    protocolIds: [
      'spatial-transcriptomics-visium-ish',
      'multiplex-ihc-tsa',
      'single-cell-multiomics',
      'single-nuclei-isolation-snrnaseq',
      'fish',
      'he-staining-paraffin-frozen',
      'tissue-clearing-light-sheet-imaging',
      'ihc',
      'immunofluorescence',
    ],
    bufferIds: [
      'ssc-buffer',
      'fixative',
      'citrate-antigen-retrieval',
      'edta-antigen-retrieval',
      'pbt',
      'if-blocking-buffer',
      'dapi-solution',
      'pbs',
      'nuclei-ez-tst-buffer',
    ],
    trendIds: ['H008', 'H009', 'H022', 'H028', 'H029'],
    wechatArticleSlugs: [
      '008-ihc-background-troubleshooting',
      '018-nuclear-stain-choice',
    ],
    experimentFaqCategoryId: 'ihc',
    embeddedTools: ['spectra', 'buffer-calc', 'dilution-calc'],
    schematicIds: ['spatial-visium-capture', 'mihc-tsa-cycle'],
  },
  {
    meta: {
      slug: 'organoid-3d-culture',
      title: '类器官与 3D 细胞培养',
      eyebrow: '三维模型与疾病模拟',
    },
    protocolIds: [
      'spheroid-3d-organoid-culture',
      'organoid-pdo-coculture',
      'organ-on-a-chip-teer',
      'cell-cultivation',
      'cell-revival-cryopreservation',
      'suspension-cell-culture',
      'primary-adherent-cell-isolation',
      'hpsc-ipsc-feeder-free-culture',
      'cck8-cell-viability',
      'colony-formation-soft-agar',
      'mycoplasma-detection-elimination',
      'cell-contamination-troubleshooting',
      'seahorse-xf-ocr-ecar',
      'serum-starvation-sync-coculture',
      'hypoxia-ogd-reoxygenation',
      'cellular-senescence-sa-beta-gal',
      'transwell-migration-invasion',
      'wound-healing-assay',
      'primary-neuron-culture',
      'primary-astrocyte-microglia-culture',
    ],
    bufferIds: [
      'organoid-washing-medium',
      'dpbs',
      'pbs',
      'hbss',
      'hbss-ca-mg-free',
      'ebss',
      'trypsin-edta',
      'cell-freezing-medium',
      'hepes-buffer',
      'krebs-ringer-buffer',
      'collagenase-digestion-buffer',
    ],
    trendIds: ['H019', 'H020', 'H021', 'H042', 'H017'],
    wechatArticleSlugs: [
      '005-cell-culture-contamination',
      '010-serum-batch-difference',
    ],
    experimentFaqCategoryId: 'cell-culture',
    embeddedTools: ['solution-calc', 'dilution-calc', 'mw-calc'],
    schematicIds: ['organoid-dome-chip', 'hemocytometer-grid'],
  },
  {
    meta: {
      slug: 'small-animal-imaging',
      title: '啮齿类体内实验与活体成像',
      eyebrow: '大小鼠给药、疾病模型与活体成像',
    },
    protocolIds: [
      'rodent-dosing-routes',
      'rodent-blood-collection-processing',
      'rodent-anesthesia-transcardial-perfusion',
      'rodent-tumor-xenograft-syngeneic',
      'mouse-metabolic-hfd-stz-gtt-itt',
      'mouse-dss-colitis-model',
      'mouse-sepsis-lung-injury-balf',
      'mouse-stereotaxic-brain-injection',
      'rodent-behavioral-oft-epm-mwm',
      'brain-slice-whole-cell-patch-clamp',
      'tissue-clearing-light-sheet-imaging',
      'zebrafish-embryo-microinjection',
      'zebrafish-larval-drug-imaging',
      'drosophila-crosses-virgin-collection',
      'drosophila-brain-gut-wholemount-if',
    ],
    bufferIds: [
      'pbs',
      'dpbs',
      'fixative',
      'acsf-buffer',
      'krebs-ringer-buffer',
      'zebrafish-e3-medium',
      'drosophila-hl3-pbs',
      'hepes-buffer',
    ],
    trendIds: ['H030', 'H028', 'H029', 'H036', 'H042', 'H049'],
    wechatArticleSlugs: [],
    experimentFaqCategoryId: null,
    embeddedTools: ['dilution-calc', 'unit-calc', 'solution-calc'],
    schematicIds: ['mouse-dosing-routes'],
  },
  {
    meta: {
      slug: 'molecular-biology',
      title: '分子生物学',
      eyebrow: '核酸扩增、克隆与表达验证',
    },
    protocolIds: [
      'pcr',
      'qpcr-qrtpcr',
      'trizol-total-rna-extraction',
      'dna-agarose-electrophoresis',
      'plasmid-extraction-transformation',
      'molecular-cloning',
      'gibson-assembly-site-directed-mutagenesis',
      'mirna-extraction',
      'mirna-qpcr-lna',
      'mirna-seq',
      'mirna-mimics-inhibitors',
      'mirna-target-validation',
      'lncrna-transcriptome-seq',
      'lncrna-gain-loss',
      'lncrna-subcellular-localization',
      'lncrna-interaction-capture',
      'dual-luciferase-reporter',
      'chip-seq',
      'cut-and-tag-assay',
      'cfdna-ctdna-liquid-biopsy',
      'ddpcr-crispr-diagnostics',
      'bacterial-growth-mic-cfu',
      'ivt-modified-mrna-synthesis',
      'lnp-mrna-encapsulation-qc',
      'plant-ctab-dna-polysaccharide-rna',
      'plant-protoplast-peg-transformation',
      'agrobacterium-infiltration-floral-dip',
      'plant-bifc-split-luc-interaction',
      'plant-chlorophyll-fluorescence-ros',
    ],
    bufferIds: [
      'tae',
      'tbe',
      'te-buffer',
      'hac-buffer',
      'borate-buffer',
      'ssc-buffer',
      'edta-stock',
      'tris-hcl-stock',
      'dna-loading-buffer',
      'lb-medium',
      'soc-medium',
      'lnp-citrate-buffer',
      'hmw-dna-lysis-buffer',
      'plant-ctab-buffer',
      'protoplast-enzyme-buffer',
      'ms-plant-medium',
    ],
    trendIds: ['H004', 'H031', 'H033', 'H038', 'H041', 'H010', 'H011', 'H012'],
    wechatArticleSlugs: [
      '015-primer-design-pitfalls',
      '020-plasmid-yield',
      '003-pipette-calibration',
    ],
    experimentFaqCategoryId: null,
    embeddedTools: ['buffer-calc', 'solution-calc', 'dilution-calc', 'mw-calc', 'unit-calc'],
    schematicIds: ['trizol-three-phase'],
  },
  {
    meta: {
      slug: 'crispr-gene-editing',
      title: 'CRISPR 基因编辑',
      eyebrow: '基因功能与编辑验证',
    },
    protocolIds: [
      'crispr-cas9',
      'base-editing-prime-editing',
      'perturb-seq-single-cell-crispr',
      'lncrna-crispr-screen',
      'sirna-transfection',
      'sirna-knockdown-validation',
      'shrna-virus-packaging',
      'plasmid-transfection-lipo-electro',
      'monoclonal-stable-cell-line',
      'aav-packaging-purification-titer',
      'adenovirus-ad5-packaging-tcid50',
      'lentivirus-concentration-functional-titer',
      'ddpcr-crispr-diagnostics',
      'plasmid-extraction-transformation',
      'gibson-assembly-site-directed-mutagenesis',
    ],
    bufferIds: [
      'te-buffer',
      'tae',
      'tbe',
      'lb-medium',
      'soc-medium',
      'dna-loading-buffer',
      'iodixanol-gradient-buffer',
      'edta-stock',
      'tris-hcl-stock',
      'hmw-dna-lysis-buffer',
    ],
    trendIds: ['H006', 'H047', 'H041', 'H007', 'H003'],
    wechatArticleSlugs: [
      '020-plasmid-yield',
      '015-primer-design-pitfalls',
      '005-cell-culture-contamination',
    ],
    experimentFaqCategoryId: 'cell-culture',
    embeddedTools: ['solution-calc', 'dilution-calc', 'mw-calc'],
    schematicIds: ['perturb-seq-ddpcr'],
  },
  {
    meta: {
      slug: 'proteomics-mass-spec',
      title: '蛋白组学与质谱分析',
      eyebrow: '蛋白组、修饰组与靶向验证',
    },
    protocolIds: [
      'turboid-proximity-labeling',
      'coip',
      'immunoprecipitation',
      'gst-pulldown-direct-interaction',
      'spr-biacore-kinetics',
      'bli-octet-kinetics',
      'protac-molecular-glue-degradation',
      'cetsa-thermal-shift-assay',
      'sec-protein-oligomer-qc',
      'ecoli-recombinant-protein-ni-nta',
      'cryo-em-sample-prep-vitrification',
      'bca-protein-assay',
      'coomassie-silver-staining',
      'phospho-western-blot',
      'native-page-blue-native',
    ],
    bufferIds: [
      'lysis-buffer',
      'chaps-buffer',
      'ripa',
      'ni-nta-purification-buffers',
      'hbs-ep-spr-buffer',
      'bli-kinetics-buffer',
      'coomassie',
      'coomassie-gel',
      'sds-running-buffer',
      'sds-loading',
      'mops-sds-running-buffer',
      'mes-sds-running-buffer',
      'tbst',
      'pbs',
    ],
    trendIds: ['H001', 'H002', 'H014', 'H015', 'H050', 'H026', 'H010', 'H034'],
    wechatArticleSlugs: [],
    experimentFaqCategoryId: 'ip',
    embeddedTools: ['mw-calc', 'solution-calc', 'buffer-calc', 'unit-calc'],
    schematicIds: [],
  },
  {
    meta: {
      slug: 'viral-delivery-lnp',
      title: '病毒包装与核酸递送',
      eyebrow: '病毒递送',
    },
    protocolIds: [
      'aav-packaging-purification-titer',
      'lentivirus-concentration-functional-titer',
      'adenovirus-ad5-packaging-tcid50',
      'lnp-mrna-encapsulation-qc',
      'ivt-modified-mrna-synthesis',
      'pseudovirus-neutralization-pvnt50',
      'plasmid-transfection-lipo-electro',
      'monoclonal-stable-cell-line',
    ],
    bufferIds: [
      'iodixanol-gradient-buffer',
      'lnp-citrate-buffer',
      'hepes-buffer',
      'pbs',
      'dpbs',
      'te-buffer',
    ],
    trendIds: ['H041', 'H032', 'H048', 'H047', 'H023'],
    wechatArticleSlugs: [
      '020-plasmid-yield',
      '005-cell-culture-contamination',
    ],
    experimentFaqCategoryId: 'cell-culture',
    embeddedTools: ['dilution-calc', 'solution-calc', 'unit-calc'],
    schematicIds: ['aav-iodixanol-gradient', 'lnp-microfluidic-mixing'],
  },
  {
    meta: {
      slug: 'protein-biophysics-tpd',
      title: '蛋白互作与靶向降解',
      eyebrow: '蛋白研究',
    },
    protocolIds: [
      'spr-biacore-kinetics',
      'bli-octet-kinetics',
      'protac-molecular-glue-degradation',
      'cetsa-thermal-shift-assay',
      'cryo-em-sample-prep-vitrification',
      'sec-protein-oligomer-qc',
      'ecoli-recombinant-protein-ni-nta',
      'gst-pulldown-direct-interaction',
      'coip',
      'immunoprecipitation',
      'turboid-proximity-labeling',
    ],
    bufferIds: [
      'hbs-ep-spr-buffer',
      'bli-kinetics-buffer',
      'ni-nta-purification-buffers',
      'chaps-buffer',
      'lysis-buffer',
      'tbs-buffer',
      'pbs',
    ],
    trendIds: ['H050', 'H001', 'H002', 'H014', 'H015', 'H040'],
    wechatArticleSlugs: ['004-antibody-storage-myths'],
    experimentFaqCategoryId: 'ip',
    embeddedTools: ['mw-calc', 'solution-calc', 'buffer-calc'],
    schematicIds: ['spr-bli-sensorgram', 'protac-ternary-cycle'],
  },
  {
    meta: {
      slug: 'cell-metabolism-death',
      title: '细胞代谢与死亡机制',
      eyebrow: '细胞代谢',
    },
    protocolIds: [
      'seahorse-xf-ocr-ecar',
      'ferroptosis-lipid-peroxidation',
      'autophagy-flux-assay',
      'mitochondrial-membrane-potential-ros',
      'colony-formation-soft-agar',
      'cellular-senescence-sa-beta-gal',
      'annexin-v-apoptosis',
      'cck8-cell-viability',
      'hypoxia-ogd-reoxygenation',
    ],
    bufferIds: [
      'ebss',
      'krebs-ringer-buffer',
      'hbss',
      'dpbs',
      'pbs',
      'ripa',
    ],
    trendIds: ['H018', 'H017', 'H035', 'H036', 'H049'],
    wechatArticleSlugs: [
      '005-cell-culture-contamination',
      '010-serum-batch-difference',
    ],
    experimentFaqCategoryId: 'cell-culture',
    embeddedTools: ['solution-calc', 'dilution-calc', 'spectra'],
    schematicIds: ['seahorse-mito-stress', 'autophagy-tandem-lc3'],
  },
  {
    meta: {
      slug: 'neuroscience-model-organisms',
      title: '神经科学与模式生物',
      eyebrow: '神经模式',
    },
    protocolIds: [
      'primary-neuron-culture',
      'primary-astrocyte-microglia-culture',
      'mouse-stereotaxic-brain-injection',
      'brain-slice-whole-cell-patch-clamp',
      'rodent-behavioral-oft-epm-mwm',
      'zebrafish-embryo-microinjection',
      'zebrafish-larval-drug-imaging',
      'drosophila-crosses-virgin-collection',
      'drosophila-brain-gut-wholemount-if',
      'tissue-clearing-light-sheet-imaging',
    ],
    bufferIds: [
      'acsf-buffer',
      'zebrafish-e3-medium',
      'drosophila-hl3-pbs',
      'hbss',
      'fixative',
      'pbs',
      'pbt',
    ],
    trendIds: ['H028', 'H029', 'H030', 'H042'],
    wechatArticleSlugs: [
      '018-nuclear-stain-choice',
      '008-ihc-background-troubleshooting',
    ],
    experimentFaqCategoryId: 'ihc',
    embeddedTools: ['buffer-calc', 'solution-calc', 'dilution-calc'],
    schematicIds: ['stereotaxic-patch-clamp', 'zebrafish-one-cell-injection'],
  },
  {
    meta: {
      slug: 'plant-biology',
      title: '植物分子与生理实验',
      eyebrow: '植物实验',
    },
    protocolIds: [
      'plant-protoplast-peg-transformation',
      'agrobacterium-infiltration-floral-dip',
      'plant-bifc-split-luc-interaction',
      'plant-ctab-dna-polysaccharide-rna',
      'plant-chlorophyll-fluorescence-ros',
      'pcr',
      'qpcr-qrtpcr',
      'gibson-assembly-site-directed-mutagenesis',
    ],
    bufferIds: [
      'plant-ctab-buffer',
      'protoplast-enzyme-buffer',
      'ms-plant-medium',
      'te-buffer',
      'tae',
      'lb-medium',
      'edta-stock',
    ],
    trendIds: ['H006', 'H047', 'H015', 'H010'],
    wechatArticleSlugs: [
      '015-primer-design-pitfalls',
      '020-plasmid-yield',
    ],
    experimentFaqCategoryId: null,
    embeddedTools: ['buffer-calc', 'solution-calc', 'dilution-calc'],
    schematicIds: ['plant-protoplast-agro'],
  },
];

const researchTrendById = new Map(researchTrendTopics.map((item) => [item.id, item]));
const sceneConfigBySlug = new Map(SCENE_WORKBENCH_CONFIGS.map((cfg) => [cfg.meta.slug, cfg]));

const scenesByProtocolId = new Map<string, CrossLinkedScene[]>();
const scenesByBufferId = new Map<string, CrossLinkedScene[]>();
const scenesByTrendId = new Map<string, CrossLinkedScene[]>();

for (const cfg of SCENE_WORKBENCH_CONFIGS) {
  for (const pid of cfg.protocolIds) {
    const list = scenesByProtocolId.get(pid) ?? [];
    if (!list.some((item) => item.slug === cfg.meta.slug)) {
      list.push(cfg.meta);
      scenesByProtocolId.set(pid, list);
    }
  }
  for (const bid of cfg.bufferIds) {
    const list = scenesByBufferId.get(bid) ?? [];
    if (!list.some((item) => item.slug === cfg.meta.slug)) {
      list.push(cfg.meta);
      scenesByBufferId.set(bid, list);
    }
  }
  for (const tid of cfg.trendIds) {
    const list = scenesByTrendId.get(tid) ?? [];
    if (!list.some((item) => item.slug === cfg.meta.slug)) {
      list.push(cfg.meta);
      scenesByTrendId.set(tid, list);
    }
  }
}

export function getRelatedBuffersForProtocol(protocolId: string): CrossLinkedBuffer[] {
  const protocol = getProtocolById(protocolId);
  if (!protocol?.relatedBufferIds?.length) return [];

  const seen = new Set<string>();
  const results: CrossLinkedBuffer[] = [];

  for (const bufferId of protocol.relatedBufferIds) {
    if (seen.has(bufferId)) continue;
    const buffer = getBufferById(bufferId);
    if (!buffer) continue;
    seen.add(bufferId);
    results.push({
      id: buffer.id,
      name: buffer.name,
      category: buffer.category,
    });
  }

  return results;
}

export function getRelatedTrendsForProtocol(protocolId: string): CrossLinkedTrend[] {
  const protocol = getProtocolById(protocolId);
  if (!protocol) return [];

  const candidateTrendIds: string[] = [...(protocol.relatedTrendIds ?? [])];

  for (const [trendId, links] of Object.entries(RESEARCH_TREND_CROSS_LINKS)) {
    if (links.protocolIds.includes(protocolId)) {
      candidateTrendIds.push(trendId);
    }
  }

  const seen = new Set<string>();
  const results: CrossLinkedTrend[] = [];

  for (const trendId of candidateTrendIds) {
    if (seen.has(trendId)) continue;
    const trend = researchTrendById.get(trendId);
    if (!trend) continue;
    seen.add(trendId);
    results.push({
      id: trend.id,
      label: trend.label,
      href: trend.href,
      sectionLabel: `${trend.groupLabel} · ${trend.sectionLabel}`,
    });
    if (results.length >= 4) break;
  }

  return results;
}

export function getApplicableProtocolsForBuffer(bufferId: string): CrossLinkedProtocol[] {
  const buffer = getBufferById(bufferId);
  if (!buffer) return [];

  const seen = new Set<string>();
  const results: CrossLinkedProtocol[] = [];

  for (const explicit of buffer.relatedProtocols ?? []) {
    const protocol = getProtocolById(explicit.id);
    if (!protocol || seen.has(protocol.id)) continue;
    seen.add(protocol.id);
    results.push({
      id: protocol.id,
      title: protocol.title,
      category: protocol.category,
      difficulty: protocol.difficulty,
    });
  }

  for (const protocol of protocols) {
    if (seen.has(protocol.id)) continue;
    if (protocol.relatedBufferIds?.includes(bufferId)) {
      seen.add(protocol.id);
      results.push({
        id: protocol.id,
        title: protocol.title,
        category: protocol.category,
        difficulty: protocol.difficulty,
      });
    }
  }

  return results;
}

export function getWetLabLinksForResearchTrend(topicId: string): {
  protocols: CrossLinkedProtocol[];
  buffers: CrossLinkedBuffer[];
} {
  const mapping = RESEARCH_TREND_CROSS_LINKS[topicId];
  const candidateProtocolIds: string[] = [...(mapping?.protocolIds ?? [])];
  const candidateBufferIds: string[] = [...(mapping?.bufferIds ?? [])];

  for (const protocol of protocols) {
    if (protocol.relatedTrendIds?.includes(topicId)) {
      candidateProtocolIds.push(protocol.id);
    }
  }

  const seenProtocols = new Set<string>();
  const resolvedProtocols: CrossLinkedProtocol[] = [];
  for (const pid of candidateProtocolIds) {
    if (seenProtocols.has(pid)) continue;
    const protocol = getProtocolById(pid);
    if (!protocol) continue;
    seenProtocols.add(pid);
    resolvedProtocols.push({
      id: protocol.id,
      title: protocol.title,
      category: protocol.category,
      difficulty: protocol.difficulty,
    });
    if (resolvedProtocols.length >= 5) break;
  }

  const seenBuffers = new Set<string>();
  const resolvedBuffers: CrossLinkedBuffer[] = [];
  for (const bid of candidateBufferIds) {
    if (seenBuffers.has(bid)) continue;
    const buffer = getBufferById(bid);
    if (!buffer) continue;
    seenBuffers.add(bid);
    resolvedBuffers.push({
      id: buffer.id,
      name: buffer.name,
      category: buffer.category,
    });
    if (resolvedBuffers.length >= 4) break;
  }

  return {
    protocols: resolvedProtocols,
    buffers: resolvedBuffers,
  };
}

export function getSceneWorkbenchLinks(sceneSlug: string): SceneWorkbenchLinks {
  const cfg = sceneConfigBySlug.get(sceneSlug);
  if (!cfg) {
    return {
      protocols: [],
      buffers: [],
      trends: [],
      schematicIds: [],
      schematicProtocolIds: [],
      wechatArticleSlugs: [],
      experimentFaqCategoryId: null,
      embeddedTools: [],
    };
  }

  const seenProtocols = new Set<string>();
  const resolvedProtocols: CrossLinkedProtocol[] = [];
  const schematicProtocolIds: string[] = [];

  for (const pid of cfg.protocolIds) {
    if (seenProtocols.has(pid)) continue;
    const protocol = getProtocolById(pid);
    if (!protocol) continue;
    seenProtocols.add(pid);
    resolvedProtocols.push({
      id: protocol.id,
      title: protocol.title,
      category: protocol.category,
      difficulty: protocol.difficulty,
    });
    if (protocol.schematicId || PROTOCOL_TO_SCHEMATIC_ID[protocol.id]) {
      schematicProtocolIds.push(protocol.id);
    }
  }

  const seenBuffers = new Set<string>();
  const resolvedBuffers: CrossLinkedBufferDetail[] = [];

  for (const bid of cfg.bufferIds) {
    if (seenBuffers.has(bid)) continue;
    const buffer = getBufferById(bid);
    if (!buffer) continue;
    seenBuffers.add(bid);
    resolvedBuffers.push({
      id: buffer.id,
      name: buffer.name,
      category: buffer.category,
      description: buffer.description,
      components: buffer.components,
      storage: buffer.storage ?? '',
      ...(buffer.concentrationMultipliers?.length
        ? { concentrationMultipliers: buffer.concentrationMultipliers }
        : {}),
    });
  }

  const seenTrends = new Set<string>();
  const resolvedTrends: CrossLinkedTrend[] = [];

  for (const tid of cfg.trendIds) {
    if (seenTrends.has(tid)) continue;
    const trend = researchTrendById.get(tid);
    if (!trend) continue;
    seenTrends.add(tid);
    resolvedTrends.push({
      id: trend.id,
      label: trend.label,
      href: trend.href,
      sectionLabel: `${trend.groupLabel} · ${trend.sectionLabel}`,
    });
  }

  return {
    protocols: resolvedProtocols,
    buffers: resolvedBuffers,
    trends: resolvedTrends,
    schematicIds: [...cfg.schematicIds],
    schematicProtocolIds,
    wechatArticleSlugs: [...cfg.wechatArticleSlugs],
    experimentFaqCategoryId: cfg.experimentFaqCategoryId,
    embeddedTools: [...cfg.embeddedTools],
  };
}

export function getRelatedScenesForProtocol(protocolId: string): CrossLinkedScene[] {
  return [...(scenesByProtocolId.get(protocolId) ?? [])];
}

export function getRelatedScenesForBuffer(bufferId: string): CrossLinkedScene[] {
  return [...(scenesByBufferId.get(bufferId) ?? [])];
}

export function getRelatedScenesForTrend(topicId: string): CrossLinkedScene[] {
  return [...(scenesByTrendId.get(topicId) ?? [])];
}
