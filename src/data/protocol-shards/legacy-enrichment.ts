import type { ProtocolEnrichmentMeta } from '../protocol-taxonomy';

export const LEGACY_PROTOCOL_ENRICHMENT: Readonly<Record<string, ProtocolEnrichmentMeta>> = {
  'western-blot': {
    aliases: ['WB', 'Western', '免疫印迹', '蛋白印迹', 'Immunoblot', 'SDS-PAGE转膜'],
    relatedBufferIds: ['ripa', 'tbst', 'sds-running-buffer', 'transfer-buffer'],
    relatedTrendIds: ['H040', 'H050'],
  },
  'elisa-sandwich': {
    aliases: ['ELISA', '双抗夹心', '酶联免疫', 'Sandwich ELISA', '细胞因子定量', 'TMB显色'],
    relatedBufferIds: ['carbonate-coating-buffer', 'pbst', 'elisa-blocking-diluent', 'pbs'],
    relatedTrendIds: ['H032', 'H035', 'H038'],
  },
  'cell-cultivation': {
    aliases: ['细胞培养', '传代', '贴壁细胞', 'Cell culture', 'Passaging', '细胞换液'],
    relatedBufferIds: ['dpbs', 'trypsin-edta', 'pbs', 'cell-freezing-medium'],
    relatedTrendIds: ['H019', 'H021'],
  },
  'immunofluorescence': {
    aliases: ['IF', '免疫荧光', 'ICC', '细胞爬片染色', '共聚焦染色', 'Immunofluorescence'],
    relatedBufferIds: ['fixative', 'triton-pbt', 'if-blocking-buffer', 'dapi-solution'],
    relatedTrendIds: ['H003', 'H022'],
  },
  'ihc': {
    aliases: ['IHC', '免疫组化', '石蜡切片染色', '抗原修复', 'Immunohistochemistry', 'DAB显色'],
    relatedBufferIds: ['citrate-antigen-retrieval', 'edta-antigen-retrieval', 'pbs', 'bsa-blocking-buffer'],
    relatedTrendIds: ['H022', 'H025', 'H027'],
  },
  'fish': {
    aliases: ['FISH', '荧光原位杂交', '染色体杂交', '原位杂交', 'RNA-FISH', 'DNA-FISH'],
    relatedBufferIds: ['ssc-buffer', 'fixative', 'dapi-solution', 'pbs'],
    relatedTrendIds: ['H008', 'H009', 'H026'],
  },
  'pcr': {
    aliases: ['PCR', '聚合酶链式反应', '常规PCR', 'DNA扩增', 'Polymerase Chain Reaction'],
    relatedBufferIds: ['tae', 'tbe', 'dna-loading-buffer', 'te-buffer'],
    relatedTrendIds: ['H031', 'H038'],
  },
  'immunoprecipitation': {
    aliases: ['IP', '免疫沉淀', '蛋白沉淀', 'Protein A/G磁珠', 'Immunoprecipitation'],
    relatedBufferIds: ['lysis-buffer', 'pbs', 'sds-loading', 'tbs-buffer'],
    relatedTrendIds: ['H001', 'H040', 'H050'],
  },
  'flow-cytometry': {
    aliases: ['FCM', 'FACS', '流式细胞术', '多色流式', 'Flow cytometry', '免疫分型'],
    relatedBufferIds: ['facs-staining-buffer', 'pbs', 'rbc-lysis-buffer', 'fixative'],
    relatedTrendIds: ['H023', 'H024', 'H025'],
  },
  'elispot': {
    aliases: ['ELISPOT', '酶联免疫斑点', 'T细胞分泌检测', 'IFN-gamma斑点', '斑点计数'],
    relatedBufferIds: ['pbs', 'pbst', 'bsa-blocking-buffer'],
    relatedTrendIds: ['H023', 'H024', 'H032'],
  },
  'single-cell-rna-seq': {
    aliases: ['scRNA-seq', '单细胞转录组', '10x Genomics', '单细胞测序', 'Single-cell RNA-seq'],
    relatedBufferIds: ['dpbs', 'collagenase-digestion-buffer', 'rbc-lysis-buffer'],
    relatedTrendIds: ['H007', 'H025', 'H028'],
  },
  'magnetic-bead-sorting': {
    aliases: ['MACS', '磁珠分选', '阳性分选', '阴性分选', 'Magnetic cell sorting', 'LS柱分选'],
    relatedBufferIds: ['macs-buffer', 'dpbs', 'rbc-lysis-buffer'],
    relatedTrendIds: ['H023', 'H048'],
  },
  'radioimmunoassay': {
    aliases: ['RIA', '放射免疫', '放免分析', '同位素免疫检测', 'Radioimmunoassay'],
    relatedBufferIds: ['pbs', 'bsa-blocking-buffer', 'tbs-buffer'],
    relatedTrendIds: ['H035', 'H049'],
  },
  'immune-cell-isolation': {
    aliases: ['PBMC分离', '免疫细胞分离', 'Ficoll', 'Percoll', '密度梯度淋巴细胞', 'TIL分离'],
    relatedBufferIds: ['isotonic-percoll', 'rbc-lysis-buffer', 'hbss-ca-mg-free', 'macs-buffer'],
    relatedTrendIds: ['H023', 'H024', 'H048'],
  },
  'sirna-transfection': {
    aliases: ['siRNA转染', 'RNAi', '基因沉默', 'siRNA敲降', 'Lipofectamine RNAiMAX'],
    relatedBufferIds: ['dpbs', 'hbss-ca-mg-free', 'te-buffer'],
    relatedTrendIds: ['H040', 'H041'],
  },
  'sirna-knockdown-validation': {
    aliases: ['siRNA验证', '敲降效率验证', 'RNAi验证', 'mRNA敲降', 'Knockdown validation'],
    relatedBufferIds: ['ripa', 'tbst', 'pbs', 'te-buffer'],
    relatedTrendIds: ['H040', 'H041'],
  },
  'shrna-virus-packaging': {
    aliases: ['shRNA', '慢病毒包装', 'shRNA稳定敲降', '三质粒包装', 'Lentivirus shRNA'],
    relatedBufferIds: ['dpbs', 'trypsin-edta', 'te-buffer'],
    relatedTrendIds: ['H006', 'H040'],
  },
  'crispr-cas9': {
    aliases: ['CRISPR', 'Cas9', '基因敲除', 'KO细胞株', 'sgRNA编辑', 'Gene knockout'],
    relatedBufferIds: ['te-buffer', 'tae', 'dpbs', 'lb-medium'],
    relatedTrendIds: ['H006', 'H040', 'H047'],
  },
  'mirna-extraction': {
    aliases: ['miRNA提取', '小RNA提取', 'microRNA', 'miRNeasy', 'Small RNA extraction'],
    relatedBufferIds: ['te-buffer', 'pbs'],
    relatedTrendIds: ['H037', 'H038'],
  },
  'mirna-seq': {
    aliases: ['miRNA-seq', '小RNA测序', 'Small RNA-seq', 'microRNA测序', 'sRNA建库'],
    relatedBufferIds: ['te-buffer', 'tbe'],
    relatedTrendIds: ['H010', 'H037'],
  },
  'mirna-qpcr-lna': {
    aliases: ['miRNA qPCR', '茎环qPCR', 'LNA qPCR', 'Stem-loop', 'microRNA定量'],
    relatedBufferIds: ['te-buffer'],
    relatedTrendIds: ['H037', 'H038'],
  },
  'mirna-mimics-inhibitors': {
    aliases: ['miRNA mimics', 'miRNA inhibitor', '过表达模拟物', 'antagomir', '小RNA转染'],
    relatedBufferIds: ['dpbs', 'te-buffer'],
    relatedTrendIds: ['H040', 'H041'],
  },
  'mirna-target-validation': {
    aliases: ['miRNA靶基因验证', '3-UTR结合', 'ceRNA验证', 'Target validation', 'RISC验证'],
    relatedBufferIds: ['ripa', 'tbst', 'pbs', 'te-buffer'],
    relatedTrendIds: ['H010', 'H040'],
  },
  'dual-luciferase-reporter': {
    aliases: ['双荧光素酶', 'Dual-Luciferase', '报告基因', '启动子活性', 'Firefly Renilla'],
    relatedBufferIds: ['pbs', 'dpbs', 'te-buffer'],
    relatedTrendIds: ['H005', 'H040'],
  },
  'mirna-body-fluid-ultrasensitive': {
    aliases: ['体液miRNA', '血清miRNA', '外泌体miRNA', '超灵敏miRNA', '循环小RNA'],
    relatedBufferIds: ['edta-stock', 'te-buffer', 'pbs'],
    relatedTrendIds: ['H037', 'H038'],
  },
  'lncrna-transcriptome-seq': {
    aliases: ['lncRNA测序', '链特异性转录组', 'Strand-specific RNA-seq', '长链非编码RNA'],
    relatedBufferIds: ['te-buffer', 'tae'],
    relatedTrendIds: ['H010', 'H011'],
  },
  'lncrna-crispr-screen': {
    aliases: ['lncRNA筛选', 'CRISPRi筛选', 'CRISPRa', '非编码RNA文库', 'Pooled screen'],
    relatedBufferIds: ['dpbs', 'te-buffer', 'lb-medium'],
    relatedTrendIds: ['H006', 'H007'],
  },
  'lncrna-gain-loss': {
    aliases: ['lncRNA过表达', 'ASO敲降', 'GapmeR', 'LNA GapmeR', 'lncRNA功能验证'],
    relatedBufferIds: ['dpbs', 'te-buffer', 'ripa'],
    relatedTrendIds: ['H040', 'H047'],
  },
  'lncrna-subcellular-localization': {
    aliases: ['lncRNA核质定位', '亚细胞定位', '核质分离RNA', 'RNA-FISH定位', 'Subcellular fractionation'],
    relatedBufferIds: ['pbs', 'ssc-buffer', 'fixative', 'te-buffer'],
    relatedTrendIds: ['H009', 'H010'],
  },
  'lncrna-interaction-capture': {
    aliases: ['ChIRP', 'RAP', 'RNA pull-down', 'RIP', 'lncRNA互作蛋白', 'ChIRP-MS'],
    relatedBufferIds: ['pbs', 'lysis-buffer', 'ssc-buffer', 'te-buffer'],
    relatedTrendIds: ['H001', 'H010'],
  },
  'chip-seq': {
    aliases: ['ChIP-seq', 'ChIP', '染色质免疫共沉淀', '转录因子结合', '组蛋白修饰测序'],
    relatedBufferIds: ['fixative', 'te-buffer', 'pbs', 'tae'],
    relatedTrendIds: ['H005', 'H016'],
  },
  'coip': {
    aliases: ['Co-IP', 'CoIP', '免疫共沉淀', '蛋白互作验证', 'Protein-protein interaction'],
    relatedBufferIds: ['lysis-buffer', 'pbs', 'sds-loading', 'tbst'],
    relatedTrendIds: ['H001', 'H050'],
  },
  'molecular-cloning': {
    aliases: ['分子克隆', '酶切连接', '载体构建', 'Subcloning', '限制性内切酶', 'T4连接'],
    relatedBufferIds: ['tae', 'te-buffer', 'lb-medium', 'soc-medium'],
    relatedTrendIds: ['H006', 'H015'],
  },
  'single-cell-multiomics': {
    aliases: ['单细胞多组学', 'Multiome', 'scRNA+scATAC', '单细胞联合测序', 'Single-cell multiomics'],
    relatedBufferIds: ['nuclei-ez-tst-buffer', 'dpbs', 'pbs'],
    relatedTrendIds: ['H005', 'H009', 'H010'],
  },
  'qpcr-qrtpcr': {
    aliases: ['qPCR', 'qRT-PCR', 'RT-qPCR', '荧光定量PCR', 'SYBR Green', 'ΔΔCt', 'TaqMan'],
    relatedBufferIds: ['te-buffer', 'pbs'],
    relatedTrendIds: ['H031', 'H038', 'H040'],
  },
  'bca-protein-assay': {
    aliases: ['BCA', '蛋白定量', 'BCA浓度测定', 'Bradford替代', 'Protein quantification', 'OD562'],
    relatedBufferIds: ['ripa', 'pbs', 'lysis-buffer'],
    relatedTrendIds: ['H040', 'H050'],
  },
  'cck8-cell-viability': {
    aliases: ['CCK-8', 'CCK8', 'MTT', '细胞增殖', '细胞活性', 'IC50毒理', 'Cell viability'],
    relatedBufferIds: ['dpbs', 'pbs', 'trypsin-edta'],
    relatedTrendIds: ['H019', 'H027', 'H040'],
  },
  'transwell-migration-invasion': {
    aliases: ['Transwell', '细胞迁移', '细胞侵袭', 'Matrigel侵袭', 'Migration', 'Invasion'],
    relatedBufferIds: ['dpbs', 'fixative', 'pbs', 'trypsin-edta'],
    relatedTrendIds: ['H025', 'H026'],
  },
  'wound-healing-assay': {
    aliases: ['划痕实验', 'Wound healing', 'Scratch assay', '平面迁移', '愈合速率'],
    relatedBufferIds: ['dpbs', 'pbs', 'hbss'],
    relatedTrendIds: ['H003', 'H026'],
  },
  'annexin-v-apoptosis': {
    aliases: ['Annexin V', '细胞凋亡', 'PI双染', 'Apoptosis', '流式凋亡', '早期凋亡'],
    relatedBufferIds: ['dpbs', 'facs-staining-buffer', 'pbs'],
    relatedTrendIds: ['H018', 'H027', 'H040'],
  },
  'cell-cycle-pi-flow': {
    aliases: ['细胞周期', 'Cell cycle', 'PI染色', 'G0/G1/S/G2', 'DNA倍体分析', 'RNase A'],
    relatedBufferIds: ['pbs', 'facs-staining-buffer', 'fixative'],
    relatedTrendIds: ['H017', 'H026', 'H040'],
  },
  'plasmid-extraction-transformation': {
    aliases: ['质粒提取', '大肠杆菌转化', '小提中提', '热激转化', 'Plasmid miniprep', 'Transformation'],
    relatedBufferIds: ['lb-medium', 'soc-medium', 'te-buffer', 'tae'],
    relatedTrendIds: ['H006', 'H015'],
  },
  'dna-agarose-electrophoresis': {
    aliases: ['琼脂糖电泳', '跑胶', 'DNA电泳', 'Agarose gel', '凝胶成像', '核酸电泳'],
    relatedBufferIds: ['tae', 'tbe', 'dna-loading-buffer', 'te-buffer'],
    relatedTrendIds: ['H004', 'H031'],
  },
  'exosome-isolation': {
    aliases: ['外泌体', 'Exosome', '细胞外囊泡', 'EV分离', '超速离心', 'NTA粒径'],
    relatedBufferIds: ['pbs', 'dpbs', 'ripa'],
    relatedTrendIds: ['H037', 'H041'],
  },
  'coomassie-silver-staining': {
    aliases: ['考马斯亮蓝', '银染', 'Coomassie', 'Silver stain', 'SDS-PAGE染色', '蛋白胶染'],
    relatedBufferIds: ['coomassie-gel', 'sds-running-buffer', 'tris-hcl-8-8', 'tris-hcl-6-8'],
    relatedTrendIds: ['H014', 'H015'],
  },
};

export const RESEARCH_TREND_CROSS_LINKS: Readonly<
  Record<string, { protocolIds: readonly string[]; bufferIds: readonly string[] }>
> = {
  H001: {
    protocolIds: ['cryo-em-sample-prep-vitrification', 'spr-biacore-kinetics', 'bli-octet-kinetics', 'coip'],
    bufferIds: ['hbs-ep-spr-buffer', 'bli-kinetics-buffer', 'ni-nta-purification-buffers'],
  },
  H002: {
    protocolIds: ['spr-biacore-kinetics', 'bli-octet-kinetics', 'cetsa-thermal-shift-assay', 'protac-molecular-glue-degradation'],
    bufferIds: ['hbs-ep-spr-buffer', 'bli-kinetics-buffer', 'pbs'],
  },
  H003: {
    protocolIds: ['cell-painting-high-content-imaging', 'live-cell-organelle-fluorescent-probes', 'immunofluorescence', 'wound-healing-assay'],
    bufferIds: ['fixative', 'triton-pbt', 'dapi-solution'],
  },
  H004: {
    protocolIds: ['dna-agarose-electrophoresis', 'trizol-total-rna-extraction', 'cfdna-ctdna-liquid-biopsy'],
    bufferIds: ['hmw-dna-lysis-buffer', 'te-buffer', 'tae'],
  },
  H005: {
    protocolIds: ['cut-and-tag-assay', 'chip-seq', 'single-nuclei-isolation-snrnaseq', 'single-cell-multiomics'],
    bufferIds: ['nuclei-ez-tst-buffer', 'te-buffer', 'fixative'],
  },
  H006: {
    protocolIds: ['crispr-cas9', 'base-editing-prime-editing', 'perturb-seq-single-cell-crispr', 'lncrna-crispr-screen'],
    bufferIds: ['te-buffer', 'tae', 'dpbs'],
  },
  H007: {
    protocolIds: ['single-cell-rna-seq', 'perturb-seq-single-cell-crispr', 'cite-seq-cell-hashing', 'single-nuclei-isolation-snrnaseq'],
    bufferIds: ['nuclei-ez-tst-buffer', 'collagenase-digestion-buffer', 'dpbs'],
  },
  H008: {
    protocolIds: ['spatial-transcriptomics-visium-ish', 'multiplex-ihc-tsa', 'tissue-clearing-light-sheet-imaging', 'fish'],
    bufferIds: ['ssc-buffer', 'fixative', 'citrate-antigen-retrieval'],
  },
  H009: {
    protocolIds: ['single-cell-multiomics', 'cite-seq-cell-hashing', 'cut-and-tag-assay', 'spatial-transcriptomics-visium-ish'],
    bufferIds: ['nuclei-ez-tst-buffer', 'facs-staining-buffer', 'ssc-buffer'],
  },
  H010: {
    protocolIds: ['single-cell-multiomics', 'turboid-proximity-labeling', 'lncrna-transcriptome-seq', 'trizol-total-rna-extraction'],
    bufferIds: ['lysis-buffer', 'te-buffer', 'pbs'],
  },
  H011: {
    protocolIds: ['cite-seq-cell-hashing', 'seahorse-xf-ocr-ecar', 'live-cell-organelle-fluorescent-probes', 'lncrna-transcriptome-seq'],
    bufferIds: ['dpbs', 'krebs-ringer-buffer', 'te-buffer'],
  },
  H012: {
    protocolIds: ['cell-painting-high-content-imaging', 'mycoplasma-detection-elimination', 'qpcr-qrtpcr', 'bca-protein-assay'],
    bufferIds: ['pbs', 'te-buffer', 'ripa'],
  },
  H014: {
    protocolIds: ['cryo-em-sample-prep-vitrification', 'sec-protein-oligomer-qc', 'ecoli-recombinant-protein-ni-nta', 'native-page-blue-native'],
    bufferIds: ['ni-nta-purification-buffers', 'hepes-buffer', 'tbs-buffer'],
  },
  H015: {
    protocolIds: ['ecoli-recombinant-protein-ni-nta', 'sec-protein-oligomer-qc', 'gibson-assembly-site-directed-mutagenesis', 'spr-biacore-kinetics'],
    bufferIds: ['ni-nta-purification-buffers', 'hbs-ep-spr-buffer', 'lb-medium'],
  },
  H016: {
    protocolIds: ['single-cell-rna-seq', 'perturb-seq-single-cell-crispr', 'base-editing-prime-editing', 'cut-and-tag-assay'],
    bufferIds: ['nuclei-ez-tst-buffer', 'dpbs', 'te-buffer'],
  },
  H017: {
    protocolIds: ['cellular-senescence-sa-beta-gal', 'single-nuclei-isolation-snrnaseq', 'seahorse-xf-ocr-ecar', 'rodent-behavioral-oft-epm-mwm'],
    bufferIds: ['nuclei-ez-tst-buffer', 'fixative', 'pbs'],
  },
  H018: {
    protocolIds: ['ferroptosis-lipid-peroxidation', 'mitochondrial-membrane-potential-ros', 'autophagy-flux-assay', 'live-cell-organelle-fluorescent-probes'],
    bufferIds: ['hbss', 'dpbs', 'pbs'],
  },
  H019: {
    protocolIds: ['spheroid-3d-organoid-culture', 'organoid-pdo-coculture', 'he-staining-paraffin-frozen', 'cck8-cell-viability'],
    bufferIds: ['organoid-washing-medium', 'dpbs', 'fixative'],
  },
  H020: {
    protocolIds: ['organ-on-a-chip-teer', 'spheroid-3d-organoid-culture', 'hypoxia-ogd-reoxygenation', 'immunofluorescence'],
    bufferIds: ['organoid-washing-medium', 'hbss', 'dpbs'],
  },
  H021: {
    protocolIds: ['hpsc-ipsc-feeder-free-culture', 'suspension-cell-culture', 'spheroid-3d-organoid-culture', 'cell-revival-cryopreservation'],
    bufferIds: ['organoid-washing-medium', 'cell-freezing-medium', 'dpbs'],
  },
  H022: {
    protocolIds: ['multiplex-ihc-tsa', 'spatial-transcriptomics-visium-ish', 'solid-tissue-enzymatic-dissociation', 'ihc'],
    bufferIds: ['citrate-antigen-retrieval', 'edta-antigen-retrieval', 'collagenase-digestion-buffer'],
  },
  H023: {
    protocolIds: ['primary-t-cell-activation-car', 'ldh-cytotoxicity-immune-killing', 'intracellular-cytokine-staining-ics', 'lentivirus-concentration-functional-titer'],
    bufferIds: ['facs-staining-buffer', 'macs-buffer', 'dpbs'],
  },
  H024: {
    protocolIds: ['intracellular-cytokine-staining-ics', 'flow-cytometry', 'rodent-tumor-xenograft-syngeneic', 'multiplex-bead-cytokine-assay'],
    bufferIds: ['facs-staining-buffer', 'collagenase-digestion-buffer', 'pbs'],
  },
  H025: {
    protocolIds: ['solid-tissue-enzymatic-dissociation', 'single-cell-rna-seq', 'spatial-transcriptomics-visium-ish', 'organoid-pdo-coculture'],
    bufferIds: ['collagenase-digestion-buffer', 'isotonic-percoll', 'organoid-washing-medium'],
  },
  H026: {
    protocolIds: ['transwell-migration-invasion', 'colony-formation-soft-agar', 'cfdna-ctdna-liquid-biopsy', 'rodent-tumor-xenograft-syngeneic'],
    bufferIds: ['dpbs', 'edta-stock', 'fixative'],
  },
  H027: {
    protocolIds: ['organoid-pdo-coculture', 'cck8-cell-viability', 'multiplex-ihc-tsa', 'ddpcr-crispr-diagnostics'],
    bufferIds: ['organoid-washing-medium', 'citrate-antigen-retrieval', 'te-buffer'],
  },
  H028: {
    protocolIds: ['single-nuclei-isolation-snrnaseq', 'tissue-clearing-light-sheet-imaging', 'spatial-transcriptomics-visium-ish', 'mouse-stereotaxic-brain-injection'],
    bufferIds: ['nuclei-ez-tst-buffer', 'fixative', 'pbs'],
  },
  H029: {
    protocolIds: ['primary-neuron-culture', 'primary-astrocyte-microglia-culture', 'brain-slice-whole-cell-patch-clamp', 'rodent-anesthesia-transcardial-perfusion'],
    bufferIds: ['acsf-buffer', 'hbss', 'fixative'],
  },
  H030: {
    protocolIds: ['brain-slice-whole-cell-patch-clamp', 'mouse-stereotaxic-brain-injection', 'rodent-behavioral-oft-epm-mwm', 'aav-packaging-purification-titer'],
    bufferIds: ['acsf-buffer', 'iodixanol-gradient-buffer', 'pbs'],
  },
  H031: {
    protocolIds: ['ddpcr-crispr-diagnostics', 'qpcr-qrtpcr', 'bacterial-growth-mic-cfu', 'pcr'],
    bufferIds: ['te-buffer', 'hmw-dna-lysis-buffer', 'lb-medium'],
  },
  H032: {
    protocolIds: ['lnp-mrna-encapsulation-qc', 'ivt-modified-mrna-synthesis', 'pseudovirus-neutralization-pvnt50', 'indirect-elisa-antibody-titer'],
    bufferIds: ['lnp-citrate-buffer', 'carbonate-coating-buffer', 'elisa-blocking-diluent'],
  },
  H033: {
    protocolIds: ['bacterial-growth-mic-cfu', 'mouse-sepsis-lung-injury-balf', 'ldh-cytotoxicity-immune-killing', 'adenovirus-ad5-packaging-tcid50'],
    bufferIds: ['lb-medium', 'pbs', 'dpbs'],
  },
  H034: {
    protocolIds: ['mouse-dss-colitis-model', 'bacterial-growth-mic-cfu', 'multiplex-bead-cytokine-assay', 'mouse-bmdm-bmdc-differentiation'],
    bufferIds: ['pbs', 'facs-staining-buffer', 'collagenase-digestion-buffer'],
  },
  H035: {
    protocolIds: ['mouse-bmdm-bmdc-differentiation', 'multiplex-bead-cytokine-assay', 'elisa-sandwich', 'seahorse-xf-ocr-ecar'],
    bufferIds: ['rbc-lysis-buffer', 'pbst', 'elisa-blocking-diluent'],
  },
  H036: {
    protocolIds: ['mouse-metabolic-hfd-stz-gtt-itt', 'special-histology-masson-sirius-oilredo', 'seahorse-xf-ocr-ecar', 'single-nuclei-isolation-snrnaseq'],
    bufferIds: ['nuclei-ez-tst-buffer', 'fixative', 'krebs-ringer-buffer'],
  },
  H037: {
    protocolIds: ['cfdna-ctdna-liquid-biopsy', 'ddpcr-crispr-diagnostics', 'exosome-isolation', 'mirna-body-fluid-ultrasensitive'],
    bufferIds: ['edta-stock', 'te-buffer', 'pbs'],
  },
  H038: {
    protocolIds: ['ddpcr-crispr-diagnostics', 'multiplex-bead-cytokine-assay', 'indirect-elisa-antibody-titer', 'qpcr-qrtpcr'],
    bufferIds: ['te-buffer', 'pbst', 'carbonate-coating-buffer'],
  },
  H040: {
    protocolIds: ['cell-painting-high-content-imaging', 'cetsa-thermal-shift-assay', 'phospho-western-blot', 'cck8-cell-viability'],
    bufferIds: ['ripa', 'tbst', 'pbs'],
  },
  H041: {
    protocolIds: ['lnp-mrna-encapsulation-qc', 'ivt-modified-mrna-synthesis', 'aav-packaging-purification-titer', 'exosome-isolation'],
    bufferIds: ['lnp-citrate-buffer', 'iodixanol-gradient-buffer', 'pbs'],
  },
  H042: {
    protocolIds: ['rodent-dosing-routes', 'rodent-blood-collection-processing', 'organ-on-a-chip-teer', 'zebrafish-larval-drug-imaging'],
    bufferIds: ['zebrafish-e3-medium', 'organoid-washing-medium', 'edta-stock'],
  },
  H043: {
    protocolIds: ['rodent-behavioral-oft-epm-mwm', 'indirect-elisa-antibody-titer', 'multiplex-bead-cytokine-assay', 'cfdna-ctdna-liquid-biopsy'],
    bufferIds: ['pbs', 'edta-stock', 'elisa-blocking-diluent'],
  },
  H044: {
    protocolIds: ['rodent-blood-collection-processing', 'cfdna-ctdna-liquid-biopsy', 'ddpcr-crispr-diagnostics', 'he-staining-paraffin-frozen'],
    bufferIds: ['edta-stock', 'fixative', 'te-buffer'],
  },
  H045: {
    protocolIds: ['cfdna-ctdna-liquid-biopsy', 'single-cell-rna-seq', 'spatial-transcriptomics-visium-ish', 'indirect-elisa-antibody-titer'],
    bufferIds: ['edta-stock', 'dpbs', 'ssc-buffer'],
  },
  H046: {
    protocolIds: ['perturb-seq-single-cell-crispr', 'cell-painting-high-content-imaging', 'single-cell-multiomics', 'seahorse-xf-ocr-ecar'],
    bufferIds: ['nuclei-ez-tst-buffer', 'dpbs', 'fixative'],
  },
  H047: {
    protocolIds: ['base-editing-prime-editing', 'cut-and-tag-assay', 'ivt-modified-mrna-synthesis', 'crispr-cas9'],
    bufferIds: ['lnp-citrate-buffer', 'te-buffer', 'tae'],
  },
  H048: {
    protocolIds: ['primary-t-cell-activation-car', 'lnp-mrna-encapsulation-qc', 'immune-cell-isolation', 'magnetic-bead-sorting'],
    bufferIds: ['lnp-citrate-buffer', 'macs-buffer', 'facs-staining-buffer'],
  },
  H049: {
    protocolIds: ['mouse-metabolic-hfd-stz-gtt-itt', 'rodent-dosing-routes', 'rodent-blood-collection-processing', 'elisa-sandwich'],
    bufferIds: ['krebs-ringer-buffer', 'pbs', 'elisa-blocking-diluent'],
  },
  H050: {
    protocolIds: ['protac-molecular-glue-degradation', 'cetsa-thermal-shift-assay', 'turboid-proximity-labeling', 'phospho-western-blot'],
    bufferIds: ['ripa', 'tbst', 'hbs-ep-spr-buffer'],
  },
};
