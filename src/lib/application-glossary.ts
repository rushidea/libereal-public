import { normalizeApplicationToken } from '@/lib/product-facet-profiles';

export type ApplicationGlossaryGroup =
  | '免疫印迹'
  | '免疫组化与荧光'
  | '流式细胞术'
  | '免疫沉淀与表观遗传'
  | '其他常用应用';

export interface ApplicationGlossaryEntry {
  code: string;
  cn: string;
  en: string;
  group: ApplicationGlossaryGroup;
  description: string;
  searchAliases: readonly string[];
}

export const APPLICATION_GLOSSARY_GROUPS: readonly ApplicationGlossaryGroup[] = [
  '免疫印迹',
  '免疫组化与荧光',
  '流式细胞术',
  '免疫沉淀与表观遗传',
  '其他常用应用',
];

export const APPLICATION_GLOSSARY: readonly ApplicationGlossaryEntry[] = [
  {
    code: 'WB',
    cn: '蛋白质免疫印迹',
    en: 'Western Blot',
    group: '免疫印迹',
    description: '经凝胶电泳分离并转膜后，利用特异性抗体检测目标蛋白的表达与分子量。',
    searchAliases: ['蛋白印迹', '免疫印迹', 'Western', 'Western Blotting', 'WesternBlot', 'Fluorescent Western'],
  },
  {
    code: 'Simple Western',
    cn: '自动化毛细管免疫印迹',
    en: 'Simple Western (Capillary Electrophoresis)',
    group: '免疫印迹',
    description: '基于全自动毛细管电泳与原位免疫检测的定量蛋白印迹平台，样本消耗少且重复性高。',
    searchAliases: ['毛细管', '毛细管电泳', '自动印迹', 'Wes', 'Jess', 'Sally Sue', 'Peggy Sue', 'ProteinSimple'],
  },
  {
    code: 'Dot Blot',
    cn: '斑点印迹',
    en: 'Dot Blot',
    group: '免疫印迹',
    description: '将蛋白或核酸样本直接点样至膜上，用于快速半定量筛查抗体特异性或修饰水平。',
    searchAliases: ['点样印迹', '斑点杂交', 'Dot', 'DNA Dot Blot', 'RNA Dot Blot'],
  },
  {
    code: 'IHC',
    cn: '免疫组织化学（总称）',
    en: 'Immunohistochemistry',
    group: '免疫组化与荧光',
    description: '在组织切片上定位检测抗原表达的汇总筛选项，勾选后同步包含石蜡切片与冰冻切片。',
    searchAliases: ['免疫组化', '组化', '组织切片', 'Immunohistochemistry', 'IHC - Wmt', 'PFA fixed'],
  },
  {
    code: 'IHC-P',
    cn: '石蜡切片免疫组化',
    en: 'Immunohistochemistry (Paraffin)',
    group: '免疫组化与荧光',
    description: '用于福尔马林固定石蜡包埋组织切片的原位抗原染色，兼顾组织形态保存与病理判读。',
    searchAliases: ['石蜡', '石蜡切片', 'FFPE', 'Paraffin', 'Leica Bond', 'IHC Leica Bond', 'DISCOVERY', 'IHC-DISCOVERY', '组化'],
  },
  {
    code: 'IHC-Fr',
    cn: '冰冻切片免疫组化',
    en: 'Immunohistochemistry (Frozen)',
    group: '免疫组化与荧光',
    description: '用于低温冰冻或漂浮组织切片的抗原染色，可较好保留对固定敏感的构象表位。',
    searchAliases: ['冰冻', '冰冻切片', '漂片', 'Frozen', 'Free-floating', 'IHC-FoFr', '组化'],
  },
  {
    code: 'IF/ICC',
    cn: '免疫荧光 / 细胞免疫化学',
    en: 'Immunofluorescence / Immunocytochemistry',
    group: '免疫组化与荧光',
    description: '结合荧光标记抗体与显微镜成像，直观显示蛋白在培养细胞或组织中的亚细胞定位。',
    searchAliases: [
      '免疫荧光',
      '荧光',
      '细胞免疫荧光',
      '爬片',
      '细胞爬片',
      'IF',
      'ICC',
      'ICC/IF',
      'Immunofluorescence',
      'Immunocytochemistry',
      'Fluorescence Microscopy',
    ],
  },
  {
    code: 'mIHC',
    cn: '多重免疫组化',
    en: 'Multiplex Immunohistochemistry',
    group: '免疫组化与荧光',
    description: '在同一张组织切片上实现多种靶标的原位共染，常用于肿瘤微环境与免疫分型研究。',
    searchAliases: ['多重组化', '多色免疫组化', 'Multiplex IHC', 'TSA'],
  },
  {
    code: 'IMC',
    cn: '成像质谱流式',
    en: 'Imaging Mass Cytometry',
    group: '免疫组化与荧光',
    description: '利用金属同位素标记抗体结合激光剥蚀质谱，在组织切片上同时成像数十种蛋白靶标。',
    searchAliases: ['质谱成像', '金属标签成像', 'Hyperion', 'Mass Cytometry Imaging'],
  },
  {
    code: 'FRET',
    cn: '荧光共振能量转移',
    en: 'Förster Resonance Energy Transfer',
    group: '免疫组化与荧光',
    description: '通过供体与受体荧光基团间的非辐射能量转移，检测分子间近距离相互作用或构象变化。',
    searchAliases: ['能量转移', '荧光转移', 'TR-FRET', 'HTRF'],
  },
  {
    code: 'EM',
    cn: '免疫电镜',
    en: 'Electron Microscopy',
    group: '免疫组化与荧光',
    description: '借助胶体金等电子致密标记在透射或扫描电镜下解析抗原的超微结构定位。',
    searchAliases: ['电镜', '免疫电子显微镜', '胶体金', 'IEM', 'TEM'],
  },
  {
    code: 'Flow Cytometry',
    cn: '流式细胞术',
    en: 'Flow Cytometry',
    group: '流式细胞术',
    description: '在单细胞悬液流动过程中对细胞表面或胞内标志物进行高通量多参数定量分析与分选。',
    searchAliases: ['流式', '流式细胞', 'FC', 'FACS', 'Flow Cyt', 'Flow', '胞内流式', 'Intracellular'],
  },
  {
    code: 'IP',
    cn: '免疫沉淀',
    en: 'Immunoprecipitation',
    group: '免疫沉淀与表观遗传',
    description: '利用固定化抗体从裂解液中特异富集目标蛋白及其复合物，供下游印迹或质谱验证。',
    searchAliases: ['免疫共沉淀', 'Co-IP', 'CoIP', '沉淀', 'Immunoprecipitation'],
  },
  {
    code: 'ChIP',
    cn: '染色质免疫沉淀',
    en: 'Chromatin Immunoprecipitation',
    group: '免疫沉淀与表观遗传',
    description: '交联并片段化染色质后富集特定蛋白或组蛋白修饰结合的 DNA 区域，用于转录调控研究。',
    searchAliases: ['染色质', '染色质沉淀', 'Chromatin IP', 'ChIP/Chip'],
  },
  {
    code: 'ChIP-seq',
    cn: '染色质免疫沉淀测序',
    en: 'ChIP-Sequencing',
    group: '免疫沉淀与表观遗传',
    description: '将染色质免疫沉淀与高通量测序结合，在全基因组尺度绘制蛋白结合位点与修饰图谱。',
    searchAliases: ['染色质测序', 'ChIP测序', 'Chromatin IP-seq'],
  },
  {
    code: 'CUT&RUN',
    cn: '靶向核酸酶切割与释放',
    en: 'Cleavage Under Targets & Release Using Nuclease',
    group: '免疫沉淀与表观遗传',
    description: '利用抗体引导微球菌核酸酶原位切割靶标结合的染色质，背景低且所需细胞量少。',
    searchAliases: ['染色质切割', 'ChIC/CUT&RUN-seq', '低细胞量表观'],
  },
  {
    code: 'CUT&Tag',
    cn: '靶向转座酶标记与测序',
    en: 'Cleavage Under Targets & Tagmentation',
    group: '免疫沉淀与表观遗传',
    description: '利用抗体引导 Tn5 转座酶在染色质原位完成切割与接头连接，适合超低细胞量乃至单细胞分析。',
    searchAliases: ['转座酶标记', 'CUT&Tag-seq', 'Tn5', '表观测序'],
  },
  {
    code: 'eCLIP',
    cn: '增强型交联免疫沉淀测序',
    en: 'Enhanced Crosslinking and Immunoprecipitation',
    group: '免疫沉淀与表观遗传',
    description: '通过紫外交联与抗体富集解析 RNA 结合蛋白在转录组范围内的精确结合位点。',
    searchAliases: ['RNA结合蛋白', '交联免疫沉淀', 'CLIP', 'RBP'],
  },
  {
    code: 'ELISA',
    cn: '酶联免疫吸附测定',
    en: 'Enzyme-Linked Immunosorbent Assay',
    group: '其他常用应用',
    description: '通过固相载体捕获与酶促显色反应，高灵敏度定量检测样本中的蛋白、抗体或小分子浓度。',
    searchAliases: ['酶联免疫', '夹心法', '双抗夹心', 'Sandwich ELISA', 'Indirect ELISA', 'sELISA', 'I-ELISA'],
  },
  {
    code: 'Single Cell Analysis',
    cn: '单细胞分析',
    en: 'Single Cell Analysis',
    group: '其他常用应用',
    description: '在单个细胞分辨率下同步解析基因表达或蛋白信号状态，揭示细胞群体异质性。',
    searchAliases: ['单细胞', '单细胞多组学', 'InTraSeq', 'scRNA-seq', 'CITE-seq'],
  },
  {
    code: 'Peptide Array',
    cn: '肽芯片 / 肽阵列',
    en: 'Peptide Array',
    group: '其他常用应用',
    description: '在高密度固定化多肽阵列上验证抗体表位特异性及对修饰位点的交叉反应。',
    searchAliases: ['肽阵列', '多肽芯片', 'PepArr', '表位验证'],
  },
  {
    code: 'Functional Studies',
    cn: '功能实验',
    en: 'Functional Studies',
    group: '其他常用应用',
    description: '用于活细胞或体内模型中的中和、阻断、激动或耗竭等功能性干预实验。',
    searchAliases: ['功能验证', '中和', '阻断', '激动', 'FuncS', 'Functional', 'Blocking', 'Neutralizing'],
  },
  {
    code: 'Mass Spectrometry',
    cn: '质谱分析',
    en: 'Mass Spectrometry',
    group: '其他常用应用',
    description: '配合免疫富集或酶解流程，对蛋白鉴定、定量及翻译后修饰进行高精度质谱检测。',
    searchAliases: ['质谱', 'LC-MS', 'MS', 'Mass Spec', 'IP-MS'],
  },
  {
    code: 'LFA',
    cn: '侧向层析检测',
    en: 'Lateral Flow Assay',
    group: '其他常用应用',
    description: '基于硝酸纤维素膜毛细流动原理的快速试纸条免疫检测，常用于即时检验配对筛选。',
    searchAliases: ['层析', '侧流层析', '试纸条', '胶体金试纸', 'LFIA'],
  },
  {
    code: 'RIA',
    cn: '放射免疫测定',
    en: 'Radioimmunoassay',
    group: '其他常用应用',
    description: '利用放射性核素标记抗原与抗体竞争结合的原理，定量测定痕量生物活性分子。',
    searchAliases: ['放免', '放射免疫'],
  },
  {
    code: 'SPR',
    cn: '表面等离子体共振',
    en: 'Surface Plasmon Resonance',
    group: '其他常用应用',
    description: '无需荧光标记即可实时测定抗体与抗原间的结合速率、解离速率及亲和力常数。',
    searchAliases: ['亲和力', '等离子共振', 'Biacore', '动力学检测'],
  },
];

const glossaryByCode = new Map<string, ApplicationGlossaryEntry>(
  APPLICATION_GLOSSARY.map((entry) => [entry.code.toLowerCase(), entry]),
);

export function getApplicationGlossaryEntry(code: string): ApplicationGlossaryEntry | undefined {
  const trimmed = code.trim();
  if (!trimmed) return undefined;
  const direct = glossaryByCode.get(trimmed.toLowerCase());
  if (direct) return direct;
  const normalized = normalizeApplicationToken(trimmed);
  if (!normalized) return undefined;
  return glossaryByCode.get(normalized.toLowerCase());
}

export function matchesApplicationSearch(code: string, label: string, query: string): boolean {
  const needle = query.normalize('NFKC').trim().toLowerCase();
  if (!needle) return true;
  if (code.toLowerCase().includes(needle) || label.toLowerCase().includes(needle)) return true;
  const entry = getApplicationGlossaryEntry(code);
  if (!entry) return false;
  return (
    entry.code.toLowerCase().includes(needle)
    || entry.cn.toLowerCase().includes(needle)
    || entry.en.toLowerCase().includes(needle)
    || entry.description.toLowerCase().includes(needle)
    || entry.searchAliases.some((alias) => alias.toLowerCase().includes(needle))
  );
}
