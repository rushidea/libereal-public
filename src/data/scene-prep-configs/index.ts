export type PrepCategory = 'kit' | 'reagent' | 'consumable' | 'control';

export const PREP_CATEGORY_LABELS: Record<PrepCategory, string> = {
  kit: '核心试剂 / 抗体',
  reagent: '试剂与缓冲液',
  consumable: '实验耗材 / 器材',
  control: '对照与质控',
};

export type PrepItem = {
  name: string;
  category: PrepCategory;
  reason: string;
  href?: string;
  productHref?: string;
  quantity?: string;
  numericQty?: number;
  swapCategory?: string;
  swapSubcategory?: string;
};

export type ProcurementItem = {
  id?: string;
  name: string;
  category: PrepCategory;
  quantity: number;
  unit: string;
  catalogNumber: string;
  searchQuery: string;
  note: string;
  numericQty?: number;
  productHref?: string;
  swapCategory?: string;
  swapSubcategory?: string;
};

export type PrepOption = {
  id: string;
  label: string;
  description: string;
  items: PrepItem[];
};

export type PrepOptionGroup = {
  id: string;
  label: string;
  options: PrepOption[];
};

export type PrepConfig = {
  title: string;
  summary: string;
  baseItems: PrepItem[];
  groups: PrepOptionGroup[];
};

export type PrepMetric = {
  label: string;
  value: string;
};

export type PrepEstimateResult = {
  metrics: PrepMetric[];
  items: ProcurementItem[];
};

export type ScenePrepEstimateParams = {
  sceneSlug: string;
  sampleCount: number;
  replicates: number;
  standardPoints: number;
  includeControls: boolean;
  reserveWells: number;
  species: string;
  activeTargetMolecules: string[];
  lanesPerGel: number;
  reservedLanes: number;
  wbBlotCount: number;
  selectedConditionExtras: PrepItem[];
};

export function parsePositiveIntQuantity(value?: string | number): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 1 ? Math.round(value) : 1;
  }
  if (typeof value === 'string') {
    const match = value.match(/\d+/);
    if (match) {
      const parsed = Number.parseInt(match[0], 10);
      if (Number.isFinite(parsed) && parsed >= 1) return parsed;
    }
  }
  return 1;
}

export function parseSwapTaxonomyFromHref(href?: string): {
  swapCategory?: string;
  swapSubcategory?: string;
} {
  if (!href || !href.startsWith('/products/catalog')) return {};
  const query = href.split('?')[1];
  if (!query) return {};
  const params = new URLSearchParams(query);
  const cat = params.get('cat') ?? params.get('category') ?? undefined;
  const sub = params.get('sub') ?? undefined;
  return {
    ...(cat ? { swapCategory: cat } : {}),
    ...(sub ? { swapSubcategory: sub } : {}),
  };
}

function enrichPrepItem(item: PrepItem): PrepItem {
  const effectiveHref = item.productHref ?? item.href;
  const taxonomy = parseSwapTaxonomyFromHref(effectiveHref);
  return {
    ...item,
    ...(effectiveHref && !item.productHref ? { productHref: effectiveHref } : {}),
    numericQty: item.numericQty ?? parsePositiveIntQuantity(item.quantity),
    ...(item.swapCategory ? {} : taxonomy.swapCategory ? { swapCategory: taxonomy.swapCategory } : {}),
    ...(item.swapSubcategory ? {} : taxonomy.swapSubcategory ? { swapSubcategory: taxonomy.swapSubcategory } : {}),
  };
}

function enrichConfig(config: PrepConfig): PrepConfig {
  return {
    ...config,
    baseItems: config.baseItems.map(enrichPrepItem),
    groups: config.groups.map((group) => ({
      ...group,
      options: group.options.map((option) => ({
        ...option,
        items: option.items.map(enrichPrepItem),
      })),
    })),
  };
}

const configs: Record<string, PrepConfig> = {
  'western-blot': {
    title: 'Western Blot 材料准备',
    summary: '告诉我们样本量与跑胶安排，我们为您估算通用耗材与常备器材；一抗、二抗等核心试剂请自行选购。',
    baseItems: [
      { name: '目标蛋白一抗', category: 'kit', reason: 'WB 信号来源，需确认应用、物种和样本类型。', href: '/products/catalog?sub=WB抗体' },
      { name: 'HRP 偶联二抗', category: 'kit', reason: '需匹配一抗宿主来源。', href: '/products/catalog?sub=HRP偶联二抗' },
      { name: 'ECL 发光液', category: 'reagent', reason: '用于化学发光检测。', href: '/products/catalog?sub=WB辅助试剂' },
      { name: 'PVDF/NC 膜', category: 'consumable', reason: '按蛋白大小和转膜条件选择膜材。', href: '/products/catalog?keyword=PVDF' },
      { name: '预染蛋白 Marker', category: 'consumable', reason: '判断分子量和转膜效率。', href: '/products/catalog?keyword=marker' },
      { name: '裂解液 + BCA 定量试剂', category: 'reagent', reason: '保证样本提取和上样量一致。', href: '/products/catalog?keyword=BCA' },
      { name: '封闭液 / TBST', category: 'reagent', reason: '控制背景和洗膜一致性。', href: '/products/catalog?sub=WB辅助试剂' },
    ],
    groups: [
      {
        id: 'sample',
        label: '样本类型',
        options: [
          {
            id: 'cell',
            label: '细胞样本',
            description: '常规细胞裂解和表达检测。',
            items: [
              { name: '蛋白酶抑制剂', category: 'reagent', reason: '减少裂解过程中的蛋白降解，细胞样本必备。', href: '/products/catalog?keyword=protease%20inhibitor' },
            ],
          },
          {
            id: 'tissue',
            label: '组织样本',
            description: '组织匀浆和复杂样本裂解。',
            items: [
              { name: '蛋白酶抑制剂', category: 'reagent', reason: '组织样本降解风险更高，建议高浓度或鸡尾酒抑制剂。', href: '/products/catalog?keyword=protease%20inhibitor' },
              { name: '匀浆耗材 / 低吸附管', category: 'consumable', reason: '减少样本损失并提升裂解一致性。' },
            ],
          },
          {
            id: 'phospho-sample',
            label: '磷酸化样本',
            description: '关注信号通路或修饰状态。',
            items: [
              { name: '磷酸酶抑制剂', category: 'reagent', reason: '保护磷酸化状态，避免裂解后快速丢失信号。', href: '/products/catalog?keyword=phosphatase%20inhibitor' },
              { name: 'BSA 封闭液', category: 'reagent', reason: '磷酸化抗体检测应避免含酪蛋白的奶粉封闭，改用 BSA。', href: '/products/catalog?sub=WB辅助试剂' },
            ],
          },
        ],
      },
      {
        id: 'target',
        label: '检测目标',
        options: [
          {
            id: 'routine',
            label: '常规丰度蛋白',
            description: '表达量稳定，基础清单已覆盖。',
            items: [],
          },
          {
            id: 'low-abundance',
            label: '低丰度蛋白',
            description: '条带弱或曝光时间长。',
            items: [
              { name: '高灵敏 ECL（升级常规 ECL）', category: 'reagent', reason: '低丰度目标建议高灵敏版本以提升信噪比。', href: '/products/catalog?sub=WB辅助试剂' },
              { name: '阳性对照样本', category: 'control', reason: '区分抗体问题和样本表达问题，弱信号场景尤其重要。', href: '/products/catalog?keyword=positive%20control' },
            ],
          },
          {
            id: 'phospho-target',
            label: '磷酸化蛋白',
            description: '同时检测 total 与 phospho。',
            items: [
              { name: '刺激 / 抑制处理阳性对照', category: 'control', reason: '验证通路响应是否成立，缺少对照难以解释结果。' },
            ],
          },
          {
            id: 'high-mw',
            label: '高分子量蛋白',
            description: '转膜效率和胶浓度更关键。',
            items: [
              { name: '高分子量专用转膜缓冲液', category: 'reagent', reason: '提高大蛋白转膜效率，降低信号损失。', href: '/products/catalog?sub=WB辅助试剂' },
            ],
          },
        ],
      },
      {
        id: 'stage',
        label: '实验阶段',
        options: [
          {
            id: 'first',
            label: '首次搭建',
            description: '需要完整跑通链路。',
            items: [
              { name: '内参抗体', category: 'control', reason: '判断上样量和转膜一致性，首次搭建必备。', href: '/products/catalog?sub=内参抗体' },
              { name: '上样缓冲液和还原剂', category: 'reagent', reason: '完整样本制备链路必备，Laemmli buffer 等。', href: '/products/catalog?sub=WB辅助试剂' },
            ],
          },
          {
            id: 'optimize',
            label: '条件优化',
            description: '已有结果，调整背景或信号。',
            items: [
              { name: '低背景封闭液（替代常规封闭液）', category: 'reagent', reason: '商业低背景封闭液可有效减少背景和杂带。', href: '/products/catalog?sub=WB辅助试剂' },
              { name: '交叉吸附 HRP 二抗', category: 'reagent', reason: '降低非特异结合风险，适合多抗或种属相近样本。', href: '/products/catalog?sub=HRP偶联二抗' },
            ],
          },
          {
            id: 'repeat',
            label: '复购补货',
            description: '已跑通体系，保证一致性。',
            items: [],
          },
        ],
      },
    ],
  },
  elisa: {
    title: 'ELISA 材料准备',
    summary: '告诉我们样本类型、目标分子与项目规模，我们为您整理试剂盒、标准品、耗材与常备器材建议。',
    baseItems: [
      { name: '目标指标 ELISA 试剂盒', category: 'kit', reason: '核心检测产品，需匹配物种、样本和检测范围。', href: '/products/catalog?cat=ELISA试剂盒' },
      { name: '标准品 / 标准曲线材料', category: 'control', reason: '定量检测的基础。', href: '/products/catalog?sub=抗体对和蛋白标准品' },
      { name: '洗液、TMB 底物、终止液', category: 'reagent', reason: '影响背景、显色和读数窗口。', href: '/products/catalog?sub=ELISA辅助试剂' },
      { name: '封板膜、吸头、酶标板相关耗材', category: 'consumable', reason: '保证加样和孵育一致性。', href: '/products/catalog?sub=ELISA辅助试剂' },
    ],
    groups: [
      {
        id: 'sample',
        label: '样本类型',
        options: [
          {
            id: 'serum-plasma',
            label: '血清 / 血浆',
            description: '常见体液样本，关注基质效应。',
            items: [
              { name: '验证血清/血浆样本的试剂盒', category: 'kit', reason: '优先选择说明书明确验证的样本类型。', href: '/products/catalog?cat=ELISA试剂盒' },
              { name: '样本稀释液', category: 'reagent', reason: '降低基质干扰并让 OD 落入检测范围。', href: '/products/catalog?sub=ELISA辅助试剂' },
            ],
          },
          {
            id: 'supernatant',
            label: '细胞上清',
            description: '关注分泌因子和低丰度指标。',
            items: [
              { name: '高灵敏或低检测下限试剂盒', category: 'kit', reason: '细胞上清目标浓度可能较低。', href: '/products/catalog?keyword=high%20sensitivity%20ELISA' },
              { name: '无菌收集管和低吸附耗材', category: 'consumable', reason: '降低样本损失和污染风险。' },
            ],
          },
          {
            id: 'tissue-lysate',
            label: '组织匀浆',
            description: '样本处理差异会显著影响结果。',
            items: [
              { name: '样本预处理/提取试剂', category: 'reagent', reason: '提高组织样本提取一致性。', href: '/products/catalog?sub=ELISA辅助试剂' },
              { name: '质控样本', category: 'control', reason: '用于判断板间差和处理批次差异。' },
            ],
          },
        ],
      },
      {
        id: 'goal',
        label: '检测目标',
        options: [
          {
            id: 'known-range',
            label: '浓度范围明确',
            description: '已有文献或预实验范围。',
            items: [
              { name: '检测范围匹配的完整试剂盒', category: 'kit', reason: '避免样本 OD 超出标准曲线。', href: '/products/catalog?cat=ELISA试剂盒' },
            ],
          },
          {
            id: 'unknown-range',
            label: '浓度未知',
            description: '第一次做该指标或样本。',
            items: [
              { name: '预实验小包装或宽范围试剂盒', category: 'kit', reason: '先确定样本稀释倍数和检测窗口。', href: '/products/catalog?cat=ELISA试剂盒' },
              { name: '额外样本稀释液', category: 'reagent', reason: '用于 2-3 个稀释梯度摸底。', href: '/products/catalog?sub=ELISA辅助试剂' },
            ],
          },
          {
            id: 'method-dev',
            label: '方法开发',
            description: '需要抗体对或自建检测体系。',
            items: [
              { name: '抗体对', category: 'kit', reason: '用于自建夹心法或方法优化。', href: '/products/catalog?sub=抗体对和蛋白标准品' },
              { name: '重组蛋白标准品', category: 'control', reason: '用于标准曲线和回收率评估。', href: '/products/catalog?sub=抗体对和蛋白标准品' },
            ],
          },
        ],
      },
      {
        id: 'scale',
        label: '项目规模',
        options: [
          {
            id: 'pilot',
            label: '预实验',
            description: '先验证指标和样本兼容性。',
            items: [
              { name: '1 盒试剂盒 + 预留重复孔耗材', category: 'kit', reason: '用于确认检测范围和样本稀释倍数。', href: '/products/catalog?cat=ELISA试剂盒' },
            ],
          },
          {
            id: 'batch',
            label: '批量检测',
            description: '多样本或多批次项目。',
            items: [
              { name: '同批次/近批次试剂盒', category: 'kit', reason: '降低批间差异。', href: '/products/catalog?cat=ELISA试剂盒' },
              { name: '桥接质控样本', category: 'control', reason: '用于连接不同检测批次。' },
              { name: '批量吸头、封板膜、洗液', category: 'consumable', reason: '高频消耗项需要提前估算。', href: '/products/catalog?sub=ELISA辅助试剂' },
            ],
          },
          {
            id: 'multi-target',
            label: '多指标检测',
            description: '同一批样本检测多个因子。',
            items: [
              { name: '多指标联检或抗体芯片', category: 'kit', reason: '提高样本利用率并统一检测窗口。', href: '/products/catalog?sub=抗体芯片' },
              { name: '统一质控材料', category: 'control', reason: '便于比较多个指标结果。' },
            ],
          },
        ],
      },
    ],
  },
  ihc: {
    title: 'IHC 免疫组化材料准备',
    summary: '告诉我们切片量、靶标数量和样本类型，我们为您整理一抗、修复、封闭、检测、显色与封片相关建议。',
    baseItems: [
      { name: 'IHC 验证一抗', category: 'kit', reason: '核心染色试剂，需确认 IHC/IHC-P/IHC-Fr 应用、物种和组织图片。', href: '/products/catalog?sub=IHC和成像抗体' },
      { name: 'HRP 聚合物检测系统 / 二抗', category: 'kit', reason: '需匹配一抗宿主来源和明场/荧光检测方式。', href: '/products/catalog?cat=二抗' },
      { name: '抗原修复液', category: 'reagent', reason: 'FFPE 样本通常需要热修复，pH 和时间会影响信号。', href: '/products/catalog?keyword=antigen%20retrieval' },
      { name: '封闭液与内源酶封闭液', category: 'reagent', reason: '降低非特异背景和内源性过氧化物酶干扰。', href: '/products/catalog?keyword=blocking%20buffer' },
      { name: 'DAB 显色液 / 复染 / 封片剂', category: 'reagent', reason: '控制最终显色、组织形态和图像保存。', href: '/products/catalog?sub=IHC和成像试剂' },
    ],
    groups: [
      {
        id: 'sample',
        label: '样本类型',
        options: [
          {
            id: 'ffpe',
            label: 'FFPE 石蜡切片',
            description: '常规 IHC-P，重点关注脱蜡和抗原修复。',
            items: [
              { name: '柠檬酸/EDTA 抗原修复液', category: 'reagent', reason: 'FFPE 样本多数需要热修复，建议准备不同 pH 条件对比。', href: '/products/catalog?keyword=antigen%20retrieval' },
              { name: '脱蜡透明和水化相关试剂', category: 'reagent', reason: '脱蜡不彻底会导致背景高和染色不均。' },
            ],
          },
          {
            id: 'frozen',
            label: '冰冻切片',
            description: '更关注固定方式、组织形态和荧光背景。',
            items: [
              { name: '组织固定液（PFA/丙酮等）', category: 'reagent', reason: '冰冻切片固定方式直接影响抗原保留和形态。' },
              { name: '抗荧光淬灭封片剂', category: 'reagent', reason: '若做免疫荧光或荧光二抗，需降低荧光衰减。', href: '/products/catalog?keyword=antifade%20mounting%20medium' },
            ],
          },
          {
            id: 'tma',
            label: '组织芯片 / 队列样本',
            description: '大批量样本，重点控制批间一致性。',
            items: [
              { name: '桥接质控切片', category: 'control', reason: '用于连接不同染色批次和评分窗口。' },
              { name: '批量防脱载玻片', category: 'consumable', reason: '减少高温修复和批量洗涤时脱片风险。', href: '/products/catalog?keyword=adhesion%20slides' },
            ],
          },
        ],
      },
      {
        id: 'detection',
        label: '检测方式',
        options: [
          {
            id: 'hrp-dab',
            label: 'HRP-DAB 明场',
            description: '最常用 IHC 显色方式。',
            items: [
              { name: 'DAB 显色液', category: 'reagent', reason: 'HRP 检测系统的常用底物，显色时间需固定。', href: '/products/catalog?keyword=DAB' },
              { name: '苏木素复染液', category: 'reagent', reason: '显示细胞核形态，便于组织定位判断。' },
            ],
          },
          {
            id: 'fluorescence',
            label: '荧光 / 共定位',
            description: '用于免疫荧光、共定位或多标记观察。',
            items: [
              { name: '荧光二抗', category: 'kit', reason: '需匹配一抗宿主和显微镜通道。', href: '/products/catalog?cat=二抗' },
              { name: 'DAPI / 抗淬灭封片剂', category: 'reagent', reason: '核染和图像保存常用配套。', href: '/products/catalog?keyword=DAPI' },
            ],
          },
          {
            id: 'multiplex',
            label: '多重 IHC',
            description: '同一切片检测多个靶点。',
            items: [
              { name: '多重 IHC 检测试剂', category: 'kit', reason: '多靶点顺序染色需避免通道串扰和抗体交叉反应。', href: '/products/catalog?sub=IHC和成像试剂' },
              { name: '交叉吸附二抗 / 同型对照', category: 'control', reason: '降低多抗体体系中的非特异信号。', href: '/products/catalog?keyword=isotype%20control' },
            ],
          },
        ],
      },
      {
        id: 'stage',
        label: '实验阶段',
        options: [
          {
            id: 'first',
            label: '首次搭建',
            description: '先跑通完整染色链路。',
            items: [
              { name: '阳性组织对照', category: 'control', reason: '判断抗体、修复和检测系统是否有效。', href: '/products/catalog?keyword=positive%20control' },
              { name: '无一抗阴性对照材料', category: 'control', reason: '用于判断检测系统和组织背景。' },
            ],
          },
          {
            id: 'optimize',
            label: '条件优化',
            description: '已有结果，调整信号或背景。',
            items: [
              { name: '不同 pH 抗原修复液对比', category: 'reagent', reason: '弱信号或背景高时常需要比较 pH6 与 pH9。', href: '/products/catalog?keyword=antigen%20retrieval' },
              { name: '抗体稀释液 / 低背景封闭液', category: 'reagent', reason: '帮助控制非特异染色和边缘背景。', href: '/products/catalog?keyword=antibody%20diluent' },
            ],
          },
          {
            id: 'repeat',
            label: '复购补货',
            description: '体系已稳定，保证批次和评分一致。',
            items: [
              { name: '同批次或近批次抗体备注', category: 'control', reason: '长期项目建议保留批号并做桥接对照。' },
            ],
          },
        ],
      },
    ],
  },
  immunofluorescence: {
    title: '免疫荧光材料准备',
    summary: '告诉我们样本量、荧光通道和实验阶段，我们为您整理一抗、荧光二抗、核染、封闭通透、抗淬灭封片与成像材料。',
    baseItems: [
      { name: 'IF 验证一抗', category: 'kit', reason: '核心染色试剂，需确认 IF/ICC 或 IF-Fr 应用、物种和定位图片。', href: '/products/catalog?sub=IHC和成像抗体' },
      { name: '荧光二抗', category: 'kit', reason: '需匹配一抗宿主、显微镜通道和多标实验的交叉吸附要求。', href: '/products/catalog?sub=荧光偶联二抗' },
      { name: 'DAPI / 核染料', category: 'reagent', reason: '用于细胞核定位和图像配准。', href: '/products/catalog?keyword=DAPI' },
      { name: '固定、通透和封闭试剂', category: 'reagent', reason: '决定抗原保留、抗体进入和背景水平。', href: '/products/catalog?sub=IHC和成像试剂' },
      { name: '抗淬灭封片剂', category: 'reagent', reason: '保护荧光信号，延长图像保存时间。', href: '/products/catalog?keyword=antifade%20mounting%20medium' },
    ],
    groups: [
      {
        id: 'sample',
        label: '样本类型',
        options: [
          {
            id: 'cells',
            label: '贴壁细胞 / 爬片',
            description: '常规 IF/ICC，重点关注固定、通透和爬片。',
            items: [
              { name: '细胞爬片 / 成像孔板', category: 'consumable', reason: '贴壁细胞成像常用载体，需匹配显微镜载物台。', href: '/products/catalog?keyword=coverslip' },
              { name: '4% PFA 固定液', category: 'reagent', reason: '大多数胞内蛋白 IF 的常用固定方式。', href: '/products/catalog?keyword=paraformaldehyde' },
            ],
          },
          {
            id: 'frozen-section',
            label: '冰冻切片',
            description: '关注组织形态、自发荧光和防脱片。',
            items: [
              { name: '防脱载玻片', category: 'consumable', reason: '减少洗涤和孵育过程中的组织脱落。', href: '/products/catalog?keyword=adhesion%20slides' },
              { name: '自发荧光淬灭剂', category: 'reagent', reason: '组织样本背景较强时用于降低非特异荧光。', href: '/products/catalog?keyword=autofluorescence%20quencher' },
            ],
          },
          {
            id: 'ffpe-if',
            label: 'FFPE 切片 IF',
            description: '需要兼顾抗原修复和荧光背景。',
            items: [
              { name: '抗原修复液', category: 'reagent', reason: 'FFPE 样本通常需要热修复以恢复抗原表位。', href: '/products/catalog?keyword=antigen%20retrieval' },
              { name: '低背景封闭液', category: 'reagent', reason: '降低组织自发荧光和非特异结合造成的背景。', href: '/products/catalog?keyword=blocking%20buffer' },
            ],
          },
        ],
      },
      {
        id: 'channels',
        label: '通道规划',
        options: [
          {
            id: 'single',
            label: '单标 + DAPI',
            description: '一个目标蛋白，基础通道组合。',
            items: [
              { name: '匹配单通道荧光二抗', category: 'kit', reason: '按一抗宿主和显微镜滤块选择 488/555/594/647 等通道。', href: '/products/catalog?sub=荧光偶联二抗' },
            ],
          },
          {
            id: 'double',
            label: '双标 / 共定位',
            description: '两个目标蛋白，需要避免宿主和光谱冲突。',
            items: [
              { name: '交叉吸附荧光二抗', category: 'kit', reason: '降低多标体系中的二抗交叉结合。', href: '/products/catalog?sub=荧光偶联二抗' },
              { name: '单染对照材料', category: 'control', reason: '用于设置采集参数并判断串色。' },
            ],
          },
          {
            id: 'multiplex',
            label: '多标 / 多重成像',
            description: '多个靶点或低丰度目标，通道和信号放大更关键。',
            items: [
              { name: '直接偶联抗体试剂盒', category: 'kit', reason: '同宿主一抗或多重染色时可降低二抗交叉反应。', href: '/products/catalog?sub=荧光偶联试剂盒' },
              { name: 'TSA 信号放大试剂', category: 'reagent', reason: '低丰度靶点或多重 IF 可考虑放大信号。', href: '/products/catalog?keyword=TSA' },
            ],
          },
        ],
      },
      {
        id: 'stage',
        label: '实验阶段',
        options: [
          {
            id: 'first',
            label: '首次搭建',
            description: '先跑通染色和成像链路。',
            items: [
              { name: '阳性对照样本', category: 'control', reason: '判断抗体和成像通道是否有效。', href: '/products/catalog?keyword=positive%20control' },
              { name: '无一抗阴性对照', category: 'control', reason: '用于判断二抗背景和样本自发荧光。' },
            ],
          },
          {
            id: 'optimize',
            label: '条件优化',
            description: '已有图像，调整信号、背景或串色。',
            items: [
              { name: '抗体稀释液 / 低背景封闭液', category: 'reagent', reason: '帮助降低背景并保持抗体孵育一致。', href: '/products/catalog?keyword=antibody%20diluent' },
              { name: '自发荧光淬灭剂', category: 'reagent', reason: '组织样本背景强时可用于优化信噪比。', href: '/products/catalog?keyword=autofluorescence%20quencher' },
            ],
          },
          {
            id: 'repeat',
            label: '复购补货',
            description: '体系已稳定，保持通道和批次一致。',
            items: [
              { name: '桥接对照样本', category: 'control', reason: '用于连接不同染色批次和成像参数。' },
            ],
          },
        ],
      },
    ],
  },
  'flow-cytometry': {
    title: '流式细胞术材料准备',
    summary: '告诉我们样本量、上机批次和 panel marker 数，我们为您整理抗体、死活染、补偿/FMO、流式管、滤网与样本制备建议。',
    baseItems: [
      { name: '流式验证抗体', category: 'kit', reason: '核心染色试剂，需确认 Flow/FCM 应用、克隆号、物种和荧光素。', href: '/products/catalog?sub=流式抗体' },
      { name: '死活染料', category: 'reagent', reason: '用于排除死细胞非特异吸附，提升门控可靠性。', href: '/products/catalog?sub=流式实验试剂' },
      { name: 'FACS Buffer / 染色缓冲液', category: 'reagent', reason: '保持细胞状态并降低非特异结合。', href: '/products/catalog?sub=流式实验试剂' },
      { name: '流式管、细胞滤网和低吸附耗材', category: 'consumable', reason: '减少聚团、堵针和样本损失。', href: '/products/catalog?sub=样本制备' },
      { name: '补偿、FMO 和同型对照', category: 'control', reason: '多色实验判断补偿矩阵、门控边界和非特异背景。', href: '/products/catalog?sub=同型对照抗体' },
    ],
    groups: [
      {
        id: 'sample',
        label: '样本类型',
        options: [
          {
            id: 'pbmc',
            label: 'PBMC / 血液样本',
            description: '关注红细胞裂解、Fc 受体和细胞活率。',
            items: [
              { name: '红细胞裂解液', category: 'reagent', reason: '全血或骨髓样本常需去除红细胞。', href: '/products/catalog?keyword=RBC%20lysis' },
              { name: 'Fc Block', category: 'reagent', reason: '免疫细胞 Fc 受体丰富，建议封闭降低背景。', href: '/products/catalog?keyword=Fc%20Block' },
            ],
          },
          {
            id: 'tissue',
            label: '组织消化样本',
            description: '重点控制消化、过滤和碎片干扰。',
            items: [
              { name: '组织消化酶 / DNase', category: 'reagent', reason: '提升单细胞悬液质量并减少黏连。', href: '/products/catalog?keyword=collagenase%20DNase' },
              { name: '细胞滤网', category: 'consumable', reason: '去除组织碎片和细胞团，降低堵针风险。', href: '/products/catalog?keyword=cell%20strainer' },
            ],
          },
          {
            id: 'cell-line',
            label: '细胞系',
            description: '常规表面染色或功能检测。',
            items: [
              { name: '无酶细胞解离液', category: 'reagent', reason: '表面 marker 易受胰酶影响时可降低抗原丢失。', href: '/products/catalog?keyword=cell%20dissociation' },
              { name: '细胞计数和活率试剂', category: 'reagent', reason: '上机前确认浓度和活率，便于统一染色体积。', href: '/products/catalog?sub=细胞健康检测试剂盒' },
            ],
          },
        ],
      },
      {
        id: 'panel',
        label: 'Panel 类型',
        options: [
          {
            id: 'surface',
            label: '表面 marker',
            description: '常规免疫分型或表面抗原检测。',
            items: [
              { name: 'Fc Block', category: 'reagent', reason: '表面染色常见非特异结合来源。', href: '/products/catalog?keyword=Fc%20Block' },
            ],
          },
          {
            id: 'intracellular',
            label: '胞内 / 核内染色',
            description: '胞内因子、转录因子或磷酸化信号。',
            items: [
              { name: '固定/通透试剂盒', category: 'reagent', reason: '胞内或核内靶点需要与抗体和死活染兼容的固定通透体系。', href: '/products/catalog?sub=流式实验试剂' },
              { name: '蛋白运输阻断剂', category: 'reagent', reason: '胞内因子检测常需刺激和阻断分泌。', href: '/products/catalog?keyword=protein%20transport%20inhibitor' },
            ],
          },
          {
            id: 'sorting',
            label: '细胞分选',
            description: '需要保活、无菌和分选后培养。',
            items: [
              { name: '分选级缓冲液', category: 'reagent', reason: '降低剪切应激并维持分选后细胞活性。', href: '/products/catalog?sub=流式实验试剂' },
              { name: '无菌低吸附收集管', category: 'consumable', reason: '用于分选后细胞回收和后续培养。' },
            ],
          },
        ],
      },
      {
        id: 'stage',
        label: '实验阶段',
        options: [
          {
            id: 'first',
            label: '首次搭建',
            description: '先跑通 panel、补偿和门控链路。',
            items: [
              { name: '补偿微球 / 单染对照', category: 'control', reason: '每个荧光通道都需要补偿参考。', href: '/products/catalog?keyword=compensation%20beads' },
              { name: 'FMO 对照材料', category: 'control', reason: '用于确定边界 marker 的门控位置。' },
            ],
          },
          {
            id: 'optimize',
            label: 'Panel 优化',
            description: '已有数据，调整信号、背景或串色。',
            items: [
              { name: '抗体滴定耗材', category: 'consumable', reason: '用于优化抗体用量和信噪比。' },
              { name: '替代荧光素抗体', category: 'kit', reason: '串色严重或低表达 marker 可替换通道。', href: '/products/catalog?sub=流式抗体' },
            ],
          },
          {
            id: 'repeat',
            label: '复购补货',
            description: '体系已稳定，保持克隆号和荧光素一致。',
            items: [
              { name: '桥接质控样本', category: 'control', reason: '用于连接不同批次抗体和仪器模板。' },
            ],
          },
        ],
      },
    ],
  },
  'molecular-biology': {
    title: '分子生物学材料准备',
    summary: '告诉我们样本量、反应批次和靶标/构建数量，我们为您整理核酸提取、PCR/qPCR、反转录、电泳、纯化、克隆和无核酸酶耗材建议。',
    baseItems: [
      { name: '核酸提取/纯化试剂盒', category: 'kit', reason: '模板质量直接决定 PCR/qPCR、克隆和测序结果。', href: '/products/catalog?sub=核酸纯化' },
      { name: 'PCR/qPCR Master Mix', category: 'reagent', reason: '扩增核心体系，需按终点 PCR、qPCR 或高保真扩增选择。', href: '/products/catalog?sub=PCR试剂' },
      { name: '引物 / 探针', category: 'reagent', reason: '决定扩增特异性、效率和定量可靠性。' },
      { name: 'Nuclease-free 水、滤芯吸头、低吸附管', category: 'consumable', reason: '降低 RNase/DNase 和扩增污染风险。', href: '/products/catalog?sub=分子生物学耗材' },
      { name: '琼脂糖、DNA Marker、凝胶染料', category: 'consumable', reason: '用于 PCR 产物大小与质量确认。', href: '/products/catalog?sub=DNA分子量标准' },
    ],
    groups: [
      {
        id: 'sample',
        label: '模板类型',
        options: [
          {
            id: 'dna',
            label: 'DNA 模板',
            description: '基因分型、克隆片段或常规 PCR。',
            items: [
              { name: '基因组 DNA / PCR 产物纯化试剂盒', category: 'kit', reason: '去除盐、蛋白和抑制物，提高扩增一致性。', href: '/products/catalog?sub=核酸纯化' },
            ],
          },
          {
            id: 'rna',
            label: 'RNA / cDNA',
            description: 'RT-PCR、qRT-PCR 或表达定量。',
            items: [
              { name: 'RNA 提取试剂盒', category: 'kit', reason: 'RNA 容易降解，建议使用专用提取和保护体系。', href: '/products/catalog?sub=核酸纯化' },
              { name: '反转录试剂', category: 'reagent', reason: 'qRT-PCR 或 RT-PCR 必备，需按模板量和引物类型选择。', href: '/products/catalog?sub=反转录试剂' },
            ],
          },
          {
            id: 'low-input',
            label: '低起始量 / 复杂模板',
            description: '低拷贝、GC-rich、长片段或抑制物较多样本。',
            items: [
              { name: '高灵敏或 GC-rich PCR 酶体系', category: 'reagent', reason: '复杂模板建议使用更耐受的扩增体系。', href: '/products/catalog?keyword=GC-rich%20PCR' },
              { name: '模板浓缩/清理试剂', category: 'kit', reason: '减少抑制物并提高有效模板输入。', href: '/products/catalog?sub=核酸纯化' },
            ],
          },
        ],
      },
      {
        id: 'assay',
        label: '实验类型',
        options: [
          {
            id: 'pcr',
            label: '终点 PCR / 电泳确认',
            description: '片段确认、基因分型或克隆前扩增。',
            items: [
              { name: '热启动 PCR Master Mix', category: 'reagent', reason: '提升特异性并降低非特异扩增。', href: '/products/catalog?sub=PCR试剂' },
            ],
          },
          {
            id: 'qpcr',
            label: 'qPCR / qRT-PCR',
            description: '表达定量、拷贝数或低丰度检测。',
            items: [
              { name: 'qPCR 专用板膜 / 管条', category: 'consumable', reason: '密封和光学质量影响 Ct 重复性。', href: '/products/catalog?keyword=qPCR%20plate' },
              { name: '内参和阴性对照材料', category: 'control', reason: '用于判断模板污染、扩增效率和表达归一化。' },
            ],
          },
          {
            id: 'cloning',
            label: '克隆 / 构建 / 转染',
            description: '载体构建、突变、质粒制备或表达验证。',
            items: [
              { name: '高保真 DNA 聚合酶', category: 'reagent', reason: '克隆和测序验证项目应减少扩增引入突变。', href: '/products/catalog?keyword=high%20fidelity%20polymerase' },
              { name: '限制性内切酶 / 连接或组装试剂', category: 'reagent', reason: '按载体构建路线选择酶切连接或无缝组装。', href: '/products/catalog?sub=限制性内切酶' },
              { name: '感受态细胞和质粒小提试剂盒', category: 'kit', reason: '用于转化、筛选和后续测序验证。', href: '/products/catalog?keyword=competent%20cells' },
            ],
          },
        ],
      },
      {
        id: 'stage',
        label: '实验阶段',
        options: [
          {
            id: 'first',
            label: '首次搭建',
            description: '需要完整跑通提取、扩增和验证链路。',
            items: [
              { name: '阳性模板和无模板阴性对照', category: 'control', reason: '用于区分模板问题、体系问题和污染问题。' },
              { name: 'PCR 工作区防污染耗材', category: 'consumable', reason: '首次搭建建议分区操作并使用滤芯吸头。', href: '/products/catalog?sub=分子生物学耗材' },
            ],
          },
          {
            id: 'optimize',
            label: '条件优化',
            description: '已有结果，调整特异性、效率或构建成功率。',
            items: [
              { name: '温度梯度 / Mg2+ / 添加剂优化材料', category: 'reagent', reason: '用于处理非特异扩增、弱扩增和 GC-rich 模板。', href: '/products/catalog?sub=PCR试剂' },
              { name: '替代引物或探针', category: 'reagent', reason: '非特异、二聚体或效率不佳时常需重新设计。' },
            ],
          },
          {
            id: 'repeat',
            label: '复购补货',
            description: '体系已稳定，保持酶、耗材和引物批次一致。',
            items: [
              { name: '同批次或近批次 Mix 备注', category: 'control', reason: '长期 qPCR 或项目验证建议记录批次，便于数据可比。' },
            ],
          },
        ],
      },
    ],
  },
};

configs['single-cell-omics'] = {
  title: '单细胞组学材料准备',
  summary: '根据组织来源、目标捕获细胞数与建库策略，整理单细胞解离、活率质控、微流控捕获与文库构建所需材料。',
  baseItems: [
    { name: '单细胞建库核心试剂盒', category: 'kit', reason: '按建库平台和通量匹配捕获、逆转录与文库扩增体系。', href: '/products/catalog?keyword=single%20cell%20RNA-seq' },
    { name: '温和组织解离酶与消化缓冲液', category: 'reagent', reason: '降低解离应激和细胞碎片，维持转录本完整性。', href: '/products/catalog?keyword=tissue%20dissociation' },
    { name: '细胞筛网与低吸附离心耗材', category: 'consumable', reason: '去除细胞团块并减少珍贵细胞挂壁损失。', href: '/products/catalog?keyword=cell%20strainer' },
    { name: '活率染色与细胞计数耗材', category: 'reagent', reason: '上机前确认细胞浓度、活率及结团率达标。', href: '/products/catalog?keyword=trypan%20blue' },
    { name: '不含 Ca²⁺/Mg²⁺ 的 PBS 与 BSA 重悬液', category: 'reagent', reason: '标准洗涤和低粘附重悬缓冲，避免微流控通道堵塞。', href: '/products/catalog?keyword=PBS%20BSA' },
  ],
  groups: [
    {
      id: 'tissue',
      label: '组织类型 / 解离路线',
      options: [
        {
          id: 'soft-tissue',
          label: '常规软组织 / 免疫样本',
          description: 'PBMC、脾脏或常规肿瘤组织，优先保持细胞活率。',
          items: [
            { name: '红细胞裂解液与密度梯度分离液', category: 'reagent', reason: '去除红细胞和碎片，提高目标细胞捕获纯度。', href: '/products/catalog?keyword=RBC%20lysis' },
          ],
        },
        {
          id: 'fibrotic',
          label: '致密 / 纤维化组织',
          description: '皮肤、肺、心肌等难解离组织，需强化机械与酶解配合。',
          items: [
            { name: '胶原酶 / 透明质酸酶 / DNase I 组合', category: 'reagent', reason: '消化致密基质并降解游离 DNA，减少细胞成团。', href: '/products/catalog?keyword=collagenase%20DNase' },
            { name: '碎片去除液与死细胞去除磁珠', category: 'kit', reason: '提升上机悬液洁净度和最终有效细胞占比。', href: '/products/catalog?keyword=dead%20cell%20removal' },
          ],
        },
        {
          id: 'frozen-nuclei',
          label: '冻存组织 / 细胞核提取',
          description: '适用于无法获取新鲜组织的回顾性样本。',
          items: [
            { name: '细胞核裂解提取缓冲液与 RNase 抑制剂', category: 'reagent', reason: '完整提取细胞核并抑制游离核糖核酸酶降解。', href: '/products/catalog?keyword=RNase%20inhibitor' },
          ],
        },
      ],
    },
    {
      id: 'throughput',
      label: '目标捕获细胞数 / 通道数',
      options: [
        {
          id: 'standard-capture',
          label: '常规通量（单通道 5,000–10,000）',
          description: '适用于常规分群和差异表达分析。',
          items: [
            { name: '标准单细胞微流控芯片与油相耗材', category: 'consumable', reason: '按通道数预留 1–2 个备用孔位以防堵孔。', href: '/products/catalog?keyword=microfluidic%20chip' },
          ],
        },
        {
          id: 'high-capture',
          label: '高通量混样（多样本 Multiplexing）',
          description: '使用抗体寡核苷酸标签合并多样本上机。',
          items: [
            { name: '样本混样标签（HTO / CMO）', category: 'reagent', reason: '降低单样本通道成本并减轻批次效应。', href: '/products/catalog?keyword=cell%20hashing' },
          ],
        },
        {
          id: 'low-input',
          label: '微量样本（< 5,000 细胞）',
          description: '穿刺活检或分选稀有亚群，需重点防损耗。',
          items: [
            { name: '低吸附管与专用微量缓冲液', category: 'consumable', reason: '最大程度回收稀有细胞，减少管壁残留。', href: '/products/catalog?keyword=low%20binding%20tube' },
          ],
        },
      ],
    },
    {
      id: 'library',
      label: '建库类型',
      options: [
        {
          id: '3-prime',
          label: "3' RNA-seq",
          description: '最通用转录组单细胞建库路线。',
          items: [
            { name: '文库质控定量试剂（Qubit / 片段分析）', category: 'control', reason: '上机测序前确认文库片段分布与有效浓度。', href: '/products/catalog?keyword=Qubit%20dsDNA' },
          ],
        },
        {
          id: 'snrna',
          label: 'snRNA-seq',
          description: '单核转录组，兼容冻存组织和易受损细胞类型。',
          items: [
            { name: 'DAPI / 7-AAD 核染质控与过滤耗材', category: 'reagent', reason: '分选纯化完整细胞核，排除双核和碎片。', href: '/products/catalog?keyword=DAPI' },
          ],
        },
        {
          id: 'cite-seq',
          label: 'CITE-seq（转录组 + 蛋白）',
          description: '同步捕获 mRNA 与细胞表面蛋白标签。',
          items: [
            { name: '寡核苷酸偶联抗体面板与 Fc 封闭剂', category: 'kit', reason: '避免表面非特异结合，保障蛋白标签信噪比。', href: '/products/catalog?keyword=Fc%20block' },
            { name: 'SPRIselect 纯化磁珠', category: 'reagent', reason: '用于分离 mRNA 文库与 ADT 蛋白标签文库。', href: '/products/catalog?keyword=SPRI%20beads' },
          ],
        },
      ],
    },
  ],
};

configs['spatial-biology'] = {
  title: '空间生物学材料准备',
  summary: '按样本类型、玻片通量与检测模式，规划组织切片固定、抗原修复、多重染色或空间转录组捕获相关材料。',
  baseItems: [
    { name: '空间捕获玻片或多重成像专用载玻片', category: 'consumable', reason: '保证组织贴附稳固并兼容光学成像与原位杂交。', href: '/products/catalog?keyword=adhesion%20slides' },
    { name: '组织质控与 RNA 完整性评估试剂', category: 'control', reason: '空间转录组前需核实 DV200 / RIN 以保障捕获效率。', href: '/products/catalog?keyword=RNA%20extraction' },
    { name: '无核酸酶 PBS、TBST 与缓冲液', category: 'reagent', reason: '保持原位操作环境洁净，降低 RNA 降解与背景。', href: '/products/catalog?keyword=nuclease-free%20PBS' },
    { name: '封片剂与盖玻片耗材', category: 'consumable', reason: '保护组织形态和荧光信号，便于高倍扫描成像。', href: '/products/catalog?keyword=antifade%20mounting%20medium' },
    { name: '组织定位与 ROI 规划记录模板', category: 'control', reason: '统一标记感兴趣区域、方向与连续切片编号。' },
  ],
  groups: [
    {
      id: 'sample',
      label: '样本类型',
      options: [
        {
          id: 'ffpe',
          label: 'FFPE 石蜡切片',
          description: '回顾性队列常用，重点控制脱蜡与交联解除。',
          items: [
            { name: '脱蜡透明与乙醇梯度水化试剂', category: 'reagent', reason: '确保石蜡彻底脱除，避免原位探针结合受阻。', href: '/products/catalog?keyword=deparaffinization' },
            { name: '柠檬酸 / EDTA 抗原修复液', category: 'reagent', reason: '恢复表位可及性并减少组织脱片风险。', href: '/products/catalog?keyword=antigen%20retrieval' },
          ],
        },
        {
          id: 'fresh-frozen',
          label: '新鲜冰冻切片（OCT）',
          description: 'RNA 质量高，适合高灵敏空间转录组与原位捕获。',
          items: [
            { name: 'OCT 包埋剂与低温切片保护耗材', category: 'consumable', reason: '保持组织低温完整，减少冻融导致的 RNA 降解。', href: '/products/catalog?keyword=OCT%20compound' },
            { name: '预冷甲醇 / PFA 固定液', category: 'reagent', reason: '固定组织形态并防止透化过程中转录本扩散。', href: '/products/catalog?keyword=paraformaldehyde' },
          ],
        },
      ],
    },
    {
      id: 'capture-scale',
      label: '捕获区域 / 玻片数',
      options: [
        {
          id: 'pilot-slide',
          label: '预实验（1–2 张玻片 / 透化优化）',
          description: '先确定组织透化时间或抗体稀释度。',
          items: [
            { name: '组织透化优化试纸 / 测试载玻片', category: 'consumable', reason: '正式上片前筛选最佳透化窗口，降低正式玻片浪费。', href: '/products/catalog?keyword=slide%20chamber' },
          ],
        },
        {
          id: 'cohort-slides',
          label: '批量队列（4–12 张玻片）',
          description: '多例患者或时间点对照，强调批间可比性。',
          items: [
            { name: '湿盒、批量染色架与桥接质控切片', category: 'control', reason: '统一孵育温度湿度并校准不同批次间的信号强度。', href: '/products/catalog?keyword=staining%20rack' },
          ],
        },
      ],
    },
    {
      id: 'mode',
      label: '检测模式',
      options: [
        {
          id: 'spatial-tx',
          label: '空间转录组',
          description: '全转录组或靶向探针空间条形码捕获与建库。',
          items: [
            { name: '空间转录组文库构建与扩增试剂', category: 'kit', reason: '包含探针连接、洗脱、PCR 扩增与索引接头。', href: '/products/catalog?keyword=spatial%20transcriptomics' },
            { name: 'H&E 染色与成像校准试剂', category: 'reagent', reason: '提供组织形态底图，用于与空间表达矩阵配准。', href: '/products/catalog?keyword=hematoxylin%20eosin' },
          ],
        },
        {
          id: 'mihc-tsa',
          label: 'mIHC-TSA 多重染色',
          description: '基于酪酰胺信号放大在同一切片实现多靶标共定位。',
          items: [
            { name: 'TSA 多色荧光染料与 HRP 聚合物二抗', category: 'kit', reason: '逐轮放大信号后洗脱抗体，支持同源一抗多重染色。', href: '/products/catalog?cat=二抗' },
            { name: 'DAPI 核染与光谱拆分单染对照', category: 'control', reason: '用于消除组织自发荧光与邻近通道串色。', href: '/products/catalog?keyword=DAPI' },
          ],
        },
      ],
    },
  ],
};

configs['organoid-3d-culture'] = {
  title: '类器官与 3D 培养材料准备',
  summary: '依据培养体系、孔板规模及药敏/共培养需求，准备基质胶、专用培养基、细胞因子与 3D 活性检测材料。',
  baseItems: [
    { name: '类器官基础培养基与无血清添加剂（B27/N2）', category: 'reagent', reason: '维持干性和组织谱系分化平衡的核心营养体系。', href: '/products/catalog?keyword=organoid%20medium' },
    { name: '关键生长因子组合（EGF/Noggin/R-spondin 等）', category: 'reagent', reason: '按器官类型调节 Wnt、BMP 等通路活性。', href: '/products/catalog?keyword=growth%20factor' },
    { name: '低吸附吸头与细胞刮刀', category: 'consumable', reason: '减少类器官球体挂壁与机械剪切损伤。', href: '/products/catalog?keyword=low%20binding%20tips' },
    { name: '支原体检测与无菌质控试剂', category: 'control', reason: '长期 3D 扩增建议定期排查污染与交叉混杂。', href: '/products/catalog?keyword=mycoplasma%20detection' },
    { name: '类器官传代消化液与复苏缓冲', category: 'reagent', reason: '温和解离基质与球体，提高传代存活率。', href: '/products/catalog?keyword=TrypLE' },
  ],
  groups: [
    {
      id: 'system',
      label: '培养体系',
      options: [
        {
          id: 'matrigel-dome',
          label: 'Matrigel 穹顶培养',
          description: '经典 3D 细胞外基质包埋体系，适合大多数上皮类器官。',
          items: [
            { name: '低生长因子基质胶（GFR Matrigel）', category: 'reagent', reason: '提供稳定三维支撑并减少外源生长因子干扰。', href: '/products/catalog?keyword=Matrigel' },
            { name: '预冷分装耗材与冰盒操作配件', category: 'consumable', reason: '全程低温操作避免基质胶提前凝固。', href: '/products/catalog?keyword=cryovial' },
          ],
        },
        {
          id: 'ula-spheroid',
          label: '超低吸附球体（ULA）',
          description: '无基质悬浮聚球，便于高通量成像与药物筛选。',
          items: [
            { name: '超低吸附 U/V 底培养板', category: 'consumable', reason: '形成尺寸均一的单一肿瘤或干细胞球体。', href: '/products/catalog?keyword=ultra%20low%20attachment%20plate' },
          ],
        },
        {
          id: 'organ-on-chip',
          label: '器官芯片 / 微流控灌流',
          description: '模拟流体剪切力、屏障结构或血管化微环境。',
          items: [
            { name: '微流控芯片通道预涂覆基质与无气泡连接件', category: 'consumable', reason: '保证细胞贴附均匀并维持长期稳定灌流。', href: '/products/catalog?keyword=microfluidic%20chip' },
          ],
        },
      ],
    },
    {
      id: 'plate-scale',
      label: '孔板规模',
      options: [
        {
          id: 'plate-24',
          label: '24 / 48 孔扩增建库',
          description: '适合建系、扩增、冻存与免疫荧光染色取材。',
          items: [
            { name: '类器官专用冻存液与程序降温耗材', category: 'reagent', reason: '保护多细胞三维结构，提高复苏后成球率。', href: '/products/catalog?keyword=freezing%20medium' },
          ],
        },
        {
          id: 'plate-96-384',
          label: '96 / 384 孔筛选通量',
          description: '适合多浓度梯度药敏测试与高内涵成像。',
          items: [
            { name: '黑色透明底光学板与多通道排枪耗材', category: 'consumable', reason: '降低孔间荧光串扰并提升高通量加样一致性。', href: '/products/catalog?keyword=black%20plate%2096' },
          ],
        },
      ],
    },
    {
      id: 'assay',
      label: '下游应用扩展',
      options: [
        {
          id: 'maintenance',
          label: '常规扩增与鉴定',
          description: '基础形态学观察、HE 与谱系 marker 染色。',
          items: [
            { name: '3D 免疫荧光透化与组织透明化试剂', category: 'reagent', reason: '提升抗体穿透深度并减少球体中心散射。', href: '/products/catalog?keyword=tissue%20clearing' },
          ],
        },
        {
          id: 'drug-screening',
          label: '药敏评价（IC₅₀）',
          description: '评估化疗、靶向药对类器官活性的抑制曲线。',
          items: [
            { name: '3D 细胞活力检测试剂（CellTiter-Glo 3D 等）', category: 'kit', reason: '强裂解力兼容致密球体 ATP 定量读数。', href: '/products/catalog?keyword=cell%20viability%203D' },
          ],
        },
        {
          id: 'immune-coculture',
          label: '免疫细胞共培养',
          description: 'T 细胞 / NK 细胞杀伤或免疫检查点评估。',
          items: [
            { name: '无动物源荧光示踪染料与杀伤检测底物', category: 'reagent', reason: '动态区分效应免疫细胞与靶类器官死亡信号。', href: '/products/catalog?keyword=cell%20tracker' },
          ],
        },
      ],
    },
  ],
};

configs['magnetic-cell-separation'] = {
  title: '免疫磁珠分选材料准备',
  summary: '按分选策略、起始细胞总量与下游衔接方式，整理磁珠试剂、分选柱/磁架、缓冲液与纯度质控耗材。',
  baseItems: [
    { name: '目标细胞磁珠分选试剂盒', category: 'kit', reason: '匹配物种、靶细胞群及是否保留未标记表面表位。', href: '/products/catalog?keyword=magnetic%20cell%20separation' },
    { name: '无菌分选缓冲液（PBS + BSA/EDTA）', category: 'reagent', reason: 'EDTA 减少细胞粘连，BSA 降低非特异吸附并保护活率。', href: '/products/catalog?keyword=MACS%20buffer' },
    { name: '细胞过滤筛网（30–70 μm）', category: 'consumable', reason: '上柱前去除细胞团块，防止分选柱堵塞影响回收率。', href: '/products/catalog?keyword=cell%20strainer' },
    { name: '分选纯度验证流式抗体与死活染料', category: 'control', reason: '分选前后取少量样本比对目标亚群纯度与活率。', href: '/products/catalog?keyword=flow%20cytometry%20antibody' },
    { name: '低吸附收集管与离心管', category: 'consumable', reason: '减少珍贵分选亚群在管壁的残留损耗。', href: '/products/catalog?keyword=low%20binding%20tube' },
  ],
  groups: [
    {
      id: 'strategy',
      label: '分选策略',
      options: [
        {
          id: 'positive',
          label: '正选（Positive Selection）',
          description: '直接标记目标细胞，纯度高、操作快。',
          items: [
            { name: '与磁珠兼容的磁力架与分选柱', category: 'consumable', reason: '按细胞总量选择合适载量的分离柱规格。', href: '/products/catalog?keyword=MACS%20column' },
          ],
        },
        {
          id: 'negative',
          label: '负选（Untouched Isolation）',
          description: '去除非目标细胞，获得未结合抗体的纯净目标群。',
          items: [
            { name: '生物素抗体鸡尾酒与链霉亲和素磁珠', category: 'kit', reason: '避免抗体结合激活细胞，适合下游培养与单细胞。', href: '/products/catalog?keyword=biotin%20antibody%20cocktail' },
          ],
        },
        {
          id: 'depletion',
          label: '去除法（Depletion）',
          description: '定向去除特定干扰细胞（如 CD45⁺ 或死细胞）。',
          items: [
            { name: '死细胞去除或特定去除磁珠', category: 'kit', reason: '改善复杂组织样本上机质量与背景表现。', href: '/products/catalog?keyword=dead%20cell%20removal' },
          ],
        },
      ],
    },
    {
      id: 'cell-input',
      label: '起始细胞总量',
      options: [
        {
          id: 'small-input',
          label: '微量（< 1×10⁷ 细胞）',
          description: '小鼠外周血、穿刺样本或分选后二次纯化。',
          items: [
            { name: '小载量分选柱（MS 等）与 2 mL 收集管', category: 'consumable', reason: '降低死体积，提高微量细胞回收效率。', href: '/products/catalog?keyword=MS%20column' },
          ],
        },
        {
          id: 'medium-input',
          label: '常规（1×10⁷ – 2×10⁸ 细胞）',
          description: '标准 PBMC、脾脏或肿瘤浸润淋巴细胞分选。',
          items: [
            { name: '标准载量分选柱（LS 等）与 15 mL 离心管', category: 'consumable', reason: '保证流速稳定，避免过载造成纯度下降。', href: '/products/catalog?keyword=LS%20column' },
          ],
        },
        {
          id: 'large-input',
          label: '高通量（> 2×10⁸ 细胞）',
          description: '大体积白膜层或细胞治疗工艺开发。',
          items: [
            { name: '大规格缓冲液与多柱并行支架耗材', category: 'consumable', reason: '缩短分选停留时间，保持高细胞活率。', href: '/products/catalog?keyword=PBS%20BSA' },
          ],
        },
      ],
    },
    {
      id: 'downstream',
      label: '下游衔接',
      options: [
        {
          id: 'flow',
          label: '流式分析 / 多色分型',
          description: '验证纯度、亚群表型或胞内因子检测。',
          items: [
            { name: 'Fc 受体封闭剂（表位兼容性确认）', category: 'reagent', reason: '降低髓系细胞非特异吸附，注意避开磁珠识别表位。', href: '/products/catalog?keyword=Fc%20block' },
          ],
        },
        {
          id: 'culture',
          label: '体外扩增 / 功能培养',
          description: 'T 细胞激活、分化诱导或共培养杀伤实验。',
          items: [
            { name: '完全培养基与细胞因子补充剂', category: 'reagent', reason: '分选后立即转移至预温培养基促进细胞恢复。', href: '/products/catalog?keyword=cell%20culture%20medium' },
          ],
        },
        {
          id: 'single-cell',
          label: '单细胞测序（scRNA-seq）',
          description: '强调超洁净悬液、无核酸酶与高活率。',
          items: [
            { name: '不含 EDTA 的重悬洗涤缓冲液', category: 'reagent', reason: '分选后及时换液去除 EDTA，防止抑制微流控酶反应。', href: '/products/catalog?keyword=PBS%20BSA' },
          ],
        },
      ],
    },
  ],
};

configs['elispot-fluorospot'] = {
  title: 'ELISpot / FluoroSpot 材料准备',
  summary: '根据检测模式（单色/多色）、96 孔板数量与刺激条件，估算包被板、配对抗体、显色/荧光底物与对照材料。',
  baseItems: [
    { name: 'ELISpot / FluoroSpot 试剂盒或预包被 PVDF 板', category: 'kit', reason: '优先选择配套已验证的膜板、捕获抗体与检测抗体对。', href: '/products/catalog?keyword=ELISpot' },
    { name: '无血清细胞培养基与洗涤 PBS', category: 'reagent', reason: '减少血清内源蛋白引起的背景斑点并维持分泌活性。', href: '/products/catalog?keyword=serum-free%20medium' },
    { name: '刺激物阳性对照（PMA/Ionomycin、PHA 或 CEF）', category: 'control', reason: '验证细胞活力与整个显色系统的有效性。', href: '/products/catalog?keyword=PMA%20ionomycin' },
    { name: '乙醇活化液（仅未预湿 PVDF 板需要）', category: 'reagent', reason: '提高疏水 PVDF 膜亲水性以确保包被抗体均匀结合。', href: '/products/catalog?keyword=PVDF' },
    { name: '排枪无菌吸头与板封膜耗材', category: 'consumable', reason: '确保孔间加样体积一致并避免孵育期间边缘蒸发。', href: '/products/catalog?keyword=pipette%20tips' },
  ],
  groups: [
    {
      id: 'assay-type',
      label: '检测类型',
      options: [
        {
          id: 'single-elispot',
          label: '单色 ELISpot（HRP / ALP 显色）',
          description: '常规 IFN-γ 或单一细胞因子分泌频率测定。',
          items: [
            { name: '即用型 TMB 或 BCIP/NBT 显色底物', category: 'reagent', reason: '膜显色底物必须匹配酶标体系，避免使用溶液法底物。', href: '/products/catalog?keyword=BCIP%20NBT' },
          ],
        },
        {
          id: 'multi-fluorospot',
          label: '多色 FluoroSpot（双/三因子同孔）',
          description: '单细胞水平同步检测 IFN-γ/IL-2/TNF-α 多功能分泌。',
          items: [
            { name: '低自发荧光 PVDF 板与荧光检测二抗', category: 'kit', reason: '降低膜背景并实现多通道独立读数。', href: '/products/catalog?keyword=FluoroSpot' },
            { name: '荧光增强剂（Fluorescence Enhancer）', category: 'reagent', reason: '稳定荧光斑点亮度，延长扫描读板窗口。', href: '/products/catalog?keyword=fluorescence%20enhancer' },
          ],
        },
      ],
    },
    {
      id: 'plate-scale',
      label: '96 孔板数量',
      options: [
        {
          id: '1-plate',
          label: '单板预实验（1 块板）',
          description: '细胞浓度梯度滴定与刺激时间窗口摸索。',
          items: [
            { name: '活细胞计数与台盼蓝染色试剂', category: 'control', reason: '严格校准每孔输入活细胞数，减少孔间变异。', href: '/products/catalog?keyword=trypan%20blue' },
          ],
        },
        {
          id: 'multi-plate',
          label: '批量队列（2–5 块板）',
          description: '临床免疫原性或疫苗反应队列筛查。',
          items: [
            { name: '同批次底物备液与质控供体 PBMC', category: 'control', reason: '控制跨板显色时间与批次稳定性，便于横向比较。', href: '/products/catalog?keyword=PBMC' },
          ],
        },
      ],
    },
    {
      id: 'stimulation',
      label: '刺激条件与对照设置',
      options: [
        {
          id: 'antigen-peptide',
          label: '抗原肽库 / 特异抗原刺激',
          description: '需设置 DMSO 溶剂阴性对照以扣除背景。',
          items: [
            { name: '细胞培养级 DMSO 与抗原稀释液', category: 'reagent', reason: '保证各组溶剂终浓度完全一致，避免细胞毒性。', href: '/products/catalog?keyword=DMSO' },
          ],
        },
        {
          id: 'rest-recovery',
          label: '冻存 PBMC 复苏静置',
          description: '建议复苏后静置过夜并加入核酸酶去除细胞粘连。',
          items: [
            { name: 'Benzonase / DNase I 复苏保护酶', category: 'reagent', reason: '降解死细胞释放的 DNA，防止 PBMC 成团影响铺孔均匀性。', href: '/products/catalog?keyword=DNase%20I' },
          ],
        },
      ],
    },
  ],
};

configs['crispr-gene-editing'] = {
  title: 'CRISPR 基因编辑材料准备',
  summary: '根据递送路线、编辑类型与筛选验证规模，整理 Cas 核酸酶/质粒、sgRNA、递送耗材与基因型/表型验证试剂。',
  baseItems: [
    { name: 'Cas9 / Cas12a 核酸酶或表达载体', category: 'kit', reason: '根据编辑方式选择高保真蛋白、mRNA 或慢病毒质粒。', href: '/products/catalog?keyword=Cas9' },
    { name: '靶向 sgRNA 与阴性非靶向对照 sgRNA', category: 'reagent', reason: '建议每个靶基因设计 2–3 条独立 sgRNA 并配阴性对照。', href: '/products/catalog?keyword=sgRNA' },
    { name: '无支原体细胞培养基与无菌冻存耗材', category: 'consumable', reason: '保障转染/电转后细胞恢复与单克隆扩增存活率。', href: '/products/catalog?keyword=cell%20culture%20medium' },
    { name: '基因组 DNA 快速提取与测序 PCR 酶', category: 'kit', reason: '用于扩增编辑位点并送测 Sanger 或 NGS 评估效率。', href: '/products/catalog?cat=分子生物学' },
    { name: '目标蛋白验证抗体（WB / 流式 / IF）', category: 'control', reason: '从蛋白水平确认敲除或编辑的最终功能表型。', href: '/products/catalog?cat=一抗' },
  ],
  groups: [
    {
      id: 'delivery',
      label: '递送方式',
      options: [
        {
          id: 'lipofection',
          label: '脂质体转染',
          description: '操作简便，适用于贴壁易转染细胞系。',
          items: [
            { name: 'CRISPR 专用脂质体转染试剂与 Opti-MEM', category: 'reagent', reason: '兼容质粒或 RNP 复合物递送，降低细胞毒性。', href: '/products/catalog?keyword=transfection%20reagent' },
          ],
        },
        {
          id: 'electroporation-rnp',
          label: '电转 RNP 核糖核蛋白',
          description: '脱靶率低、无外源 DNA 整合，适合原代细胞与干细胞。',
          items: [
            { name: '电转缓冲液与电转杯 / 芯片耗材', category: 'consumable', reason: '匹配细胞类型选择对应电转体系以平衡效率与活率。', href: '/products/catalog?keyword=electroporation' },
            { name: 'NLS-Cas9 重组蛋白与化学修饰 sgRNA', category: 'kit', reason: '化学修饰可延长 sgRNA 半衰期，提升原代编辑效率。', href: '/products/catalog?keyword=Cas9%20protein' },
          ],
        },
        {
          id: 'lentivirus',
          label: '慢病毒稳转 / 文库筛选',
          description: '适用于难转染细胞系与长期稳定表达 sgRNA。',
          items: [
            { name: '慢病毒包装质粒套组与浓缩试剂', category: 'kit', reason: '提高病毒滴度以控制 MOI 并减少多拷贝整合。', href: '/products/catalog?keyword=lentivirus' },
            { name: 'Polybrene 助转剂与抗生素筛药（Puromycin 等）', category: 'reagent', reason: '提高感染效率并筛选稳定整合阳性细胞池。', href: '/products/catalog?keyword=puromycin' },
          ],
        },
      ],
    },
    {
      id: 'edit-type',
      label: '编辑类型',
      options: [
        {
          id: 'ko',
          label: '基因敲除（KO / NHEJ）',
          description: '产生移码突变实现靶基因功能失活。',
          items: [
            { name: 'T7E1 / 错配酶切割检测试剂盒', category: 'kit', reason: '低成本快速初筛 Pool 细胞编辑效率。', href: '/products/catalog?keyword=T7E1' },
          ],
        },
        {
          id: 'hdr-ki',
          label: '同源修复敲入（KI / HDR）',
          description: '精准引入标签、点突变或报告基因。',
          items: [
            { name: 'ssODN / 双链供体模板与 HDR 增强剂', category: 'reagent', reason: '提高精准同源重组比例，抑制非同源末端连接竞争。', href: '/products/catalog?keyword=HDR%20enhancer' },
          ],
        },
        {
          id: 'base-prime',
          label: '碱基编辑 / 先导编辑（BE / PE）',
          description: '不产生双链断裂，精准实现单碱基替换或小片段改写。',
          items: [
            { name: '高保真扩增酶与靶向扩增子测序引物', category: 'reagent', reason: '通过深度测序精准定量碱基转换率与旁观者编辑。', href: '/products/catalog?keyword=high%20fidelity%20polymerase' },
          ],
        },
      ],
    },
    {
      id: 'validation',
      label: '筛选验证规模',
      options: [
        {
          id: 'pool-check',
          label: '细胞池（Pool）快速验证',
          description: '直接评估混合群体的编辑效率与表型趋势。',
          items: [
            { name: 'PCR 产物纯化回收试剂盒', category: 'kit', reason: '去除引物与盐离子，保障 Sanger 测序峰图清晰用于 ICE/TIDE 分析。', href: '/products/catalog?keyword=PCR%20purification' },
          ],
        },
        {
          id: 'single-clone',
          label: '单克隆筛选与扩增（96 孔）',
          description: '获得纯合敲除或杂合点突变稳定株。',
          items: [
            { name: '单克隆条件培养基与 96 孔平底板', category: 'consumable', reason: '提高单个细胞落孔后的增殖成活率。', href: '/products/catalog?keyword=96-well%20plate' },
          ],
        },
      ],
    },
  ],
};

configs['extracellular-vesicles'] = {
  title: '细胞外囊泡材料准备',
  summary: '依据起始样本类型、分离纯化路线与 MISEV 表征项目，整理外泌体/EV 提取、浓缩、定量与鉴定所需材料。',
  baseItems: [
    { name: '0.22 μm / 0.45 μm 无菌针式滤器或瓶顶滤器', category: 'consumable', reason: '预去除细胞碎片与大颗粒，保护下游柱材或超离管。', href: '/products/catalog?keyword=syringe%20filter%200.22' },
    { name: '0.22 μm 预过滤 PBS（低颗粒背景）', category: 'reagent', reason: '避免缓冲液自带颗粒干扰 NTA 粒径检测结果。', href: '/products/catalog?keyword=PBS' },
    { name: '低蛋白吸附离心管与避光冻存管', category: 'consumable', reason: '减少囊泡在管壁吸附损失并避免反复冻融。', href: '/products/catalog?keyword=low%20binding%20tube' },
    { name: 'BCA / Micro-BCA 蛋白定量试剂盒', category: 'kit', reason: '用于测定 EV 总蛋白浓度与计算颗粒/蛋白纯度比。', href: '/products/catalog?keyword=BCA' },
    { name: 'EV 阳性/阴性 Marker 验证抗体组合', category: 'control', reason: '按 MISEV 指南同时检测 CD9/CD63/CD81/TSG101 及阴性标志 Calnexin。', href: '/products/catalog?cat=一抗' },
  ],
  groups: [
    {
      id: 'source',
      label: '起始样本',
      options: [
        {
          id: 'supernatant',
          label: '细胞培养上清',
          description: '大体积低浓度，需先去除血清来源外泌体干扰。',
          items: [
            { name: '去外泌体胎牛血清（Exosome-depleted FBS）或无血清培养基', category: 'reagent', reason: '防止牛血清背景 EV 混杂影响功能与组学解释。', href: '/products/catalog?keyword=exosome-depleted%20FBS' },
          ],
        },
        {
          id: 'plasma-serum',
          label: '血浆 / 血清体液',
          description: '高蛋白与脂蛋白背景，分离时需重点控制杂质共沉淀。',
          items: [
            { name: '抗凝采血管与梯度低温离心耗材', category: 'consumable', reason: '快速制备贫血小板血浆（PPP），避免血小板释放伪 EV。', href: '/products/catalog?keyword=centrifuge%20tube' },
          ],
        },
      ],
    },
    {
      id: 'isolation',
      label: '分离路线',
      options: [
        {
          id: 'uc',
          label: '差速超速离心（UC）',
          description: '金标准物理分离，适合大体积上清制备。',
          items: [
            { name: '超速离心管与配平耗材', category: 'consumable', reason: '确认管材耐受离心力及转子适配器规格。', href: '/products/catalog?keyword=ultracentrifuge%20tube' },
          ],
        },
        {
          id: 'sec',
          label: '尺寸排阻色谱（SEC）',
          description: '结构完整度高，能有效分离游离蛋白与囊泡组分。',
          items: [
            { name: 'SEC 尺寸排阻分离柱与洗脱收集管', category: 'kit', reason: '适合高纯度血浆 EV 及下游功能/质谱实验。', href: '/products/catalog?keyword=size%20exclusion%20column' },
          ],
        },
        {
          id: 'uf-precip',
          label: '超滤浓缩 + 沉淀试剂盒',
          description: '通量高、无需超离设备，适合临床小样本快速筛选。',
          items: [
            { name: '超滤离心管（10–100 kDa MWCO）', category: 'consumable', reason: '按目标囊泡尺寸截留浓缩，去除多余水分和小分子盐。', href: '/products/catalog?keyword=centrifugal%20filter' },
            { name: '外泌体提取沉淀试剂盒', category: 'kit', reason: '快速回收 EV 沉淀用于常规 RNA/蛋白检测。', href: '/products/catalog?keyword=exosome%20isolation' },
          ],
        },
      ],
    },
    {
      id: 'characterization',
      label: '表征鉴定项目',
      options: [
        {
          id: 'wb-nta',
          label: 'WB 标志物 + NTA 粒径',
          description: '基础表征组合，确认粒径峰与膜蛋白/胞内蛋白标志。',
          items: [
            { name: 'RIPA 裂解液与高灵敏 ECL 发光液', category: 'reagent', reason: 'EV 蛋白量通常较低，建议配合高灵敏化学发光检测。', href: '/products/catalog?keyword=ECL' },
          ],
        },
        {
          id: 'tem-morphology',
          label: 'TEM 透射电镜形态学',
          description: '直观验证典型杯托状双层膜囊泡结构。',
          items: [
            { name: '铜网载网、戊二醛固定液与负染试剂', category: 'consumable', reason: '规范制样避免囊泡干缩破裂影响镜检形态。', href: '/products/catalog?keyword=glutaraldehyde' },
          ],
        },
        {
          id: 'cargo-omics',
          label: '核酸 / 蛋白组学内容物',
          description: 'miRNA 提取、测序或 LC-MS/MS 蛋白质谱分析。',
          items: [
            { name: '微量外泌体 RNA 提取试剂盒与 RNase 抑制剂', category: 'kit', reason: '提升低丰度小 RNA 回收效率并防止降解。', href: '/products/catalog?keyword=miRNA%20extraction' },
          ],
        },
      ],
    },
  ],
};

configs['proteomics-mass-spec'] = {
  title: '蛋白组学质谱前处理材料准备',
  summary: '按前处理策略、定量模式与样本规模，估算蛋白提取、还原烷基化、酶解、除盐与同位素标记所需材料。',
  baseItems: [
    { name: '蛋白裂解液（含尿素 / SDS / SDC）与蛋白酶抑制剂', category: 'reagent', reason: '充分释放全细胞或组织蛋白并防止样本降解。', href: '/products/catalog?keyword=protease%20inhibitor' },
    { name: 'BCA / Bradford 蛋白定量试剂盒', category: 'kit', reason: '确保每个样本进入酶解步骤的蛋白总量严格一致。', href: '/products/catalog?keyword=BCA' },
    { name: 'DTT/TCEP 还原剂与 IAA/CAA 烷基化试剂', category: 'reagent', reason: '打开二硫键并封闭半胱氨酸巯基，避免重氧化干扰鉴定。', href: '/products/catalog?keyword=DTT%20iodoacetamide' },
    { name: '测序级胰蛋白酶（Trypsin / Lys-C）', category: 'reagent', reason: '保证酶切位点特异性高、自切峰低，提升肽段覆盖率。', href: '/products/catalog?keyword=trypsin%20sequencing' },
    { name: 'C18 固相萃取除盐柱 / StageTip 耗材', category: 'consumable', reason: '去除去污剂、盐离子及缓冲液杂质，保护质谱离子源与色谱柱。', href: '/products/catalog?keyword=C18%20desalting' },
    { name: 'LC-MS 级水、乙腈与甲酸（FA）', category: 'reagent', reason: '减少背景离子污染与色谱基线漂移。', href: '/products/catalog?keyword=LC-MS%20water' },
  ],
  groups: [
    {
      id: 'prep-strategy',
      label: '前处理策略',
      options: [
        {
          id: 'in-solution',
          label: '溶液内酶解（In-solution）',
          description: '经典简洁，适合温和去污剂或低复杂度样本。',
          items: [
            { name: '低吸附蛋白管与碳酸氢铵（ABC）缓冲液', category: 'consumable', reason: '维持适宜 pH 环境并减少疏水肽段挂壁损耗。', href: '/products/catalog?keyword=low%20binding%20tube' },
          ],
        },
        {
          id: 'fasp',
          label: 'FASP / S-Trap 超滤酶解',
          description: '高效去除强去污剂（如 SDS），提升膜蛋白鉴定深度。',
          items: [
            { name: '10 / 30 kDa 超滤离心管', category: 'consumable', reason: '在滤膜上完成缓冲置换、还原烷基化与过夜酶切。', href: '/products/catalog?keyword=centrifugal%20filter' },
          ],
        },
        {
          id: 'turboid',
          label: '邻近标记（TurboID / BioID）',
          description: '捕获动态互作蛋白网络，需强背景洗涤质控。',
          items: [
            { name: '生物素与链霉亲和素磁珠（Streptavidin）', category: 'kit', reason: '富集生物素化邻近蛋白并承受高盐/尿素严苛洗涤。', href: '/products/catalog?keyword=streptavidin%20beads' },
          ],
        },
      ],
    },
    {
      id: 'quant',
      label: '定量方式',
      options: [
        {
          id: 'label-free',
          label: 'Label-free（DDA / DIA）',
          description: '无需同位素标记，适合大队列独立进样定量。',
          items: [
            { name: 'iRT 保留时间校准肽段或标准品', category: 'control', reason: 'DIA 数据采集与跨批次保留时间对齐必备。', href: '/products/catalog?keyword=peptide%20standard' },
          ],
        },
        {
          id: 'tmt',
          label: 'TMT / iTRAQ 同位素标记',
          description: '多样本混标同步检测，显著降低批次变异与缺失值。',
          items: [
            { name: 'TMT 标记试剂盒与羟胺终止液', category: 'kit', reason: '精确配平标记比例并及时淬灭游离标签。', href: '/products/catalog?keyword=TMT' },
            { name: '高 pH 反相肽段分级柱', category: 'consumable', reason: '降低混合样本复杂度，提高低丰度蛋白检出数。', href: '/products/catalog?keyword=peptide%20fractionation' },
          ],
        },
      ],
    },
    {
      id: 'ptm-qc',
      label: '富集与验证扩展',
      options: [
        {
          id: 'global',
          label: '全蛋白组表达谱',
          description: '常规差异蛋白鉴定与通路富集分析。',
          items: [
            { name: '磷酸酶/蛋白酶抑制剂与进样内标记录表', category: 'control', reason: '追踪样本制备损耗与 LC-MS 系统稳定性。', href: '/products/catalog?keyword=protein%20standard' },
          ],
        },
        {
          id: 'phospho',
          label: '磷酸化修饰组（TiO₂ / IMAC）',
          description: '需先大输入量酶解再进行修饰肽段特异性富集。',
          items: [
            { name: '磷酸酶抑制剂鸡尾酒与 IMAC/TiO₂ 富集耗材', category: 'kit', reason: '防止内源磷酸酶去磷酸化并提高修饰位点鉴定深度。', href: '/products/catalog?keyword=phosphatase%20inhibitor' },
          ],
        },
        {
          id: 'validation-wb',
          label: '候选蛋白 WB / PRM 验证',
          description: '质谱筛选后对关键差异靶点进行正交验证。',
          items: [
            { name: '候选靶点一抗或内参抗体', category: 'control', reason: '用于独立样本集正交验证差异蛋白表达趋势。', href: '/products/catalog?cat=一抗' },
          ],
        },
      ],
    },
  ],
};

configs['small-animal-imaging'] = {
  title: '啮齿类体内实验与活体成像材料准备',
  summary: '填写动物只数、成像批次和模态数量，整理动物品系准备、成像底物/探针、麻醉保温与造模给药所需材料。',
  baseItems: [
    { name: '活体成像底物、近红外荧光探针或造影剂', category: 'reagent', reason: '按成像模态和模型选择，影响信号强度和采集窗口。', href: '/products/catalog?keyword=animal%20imaging%20probe' },
    { name: '小动物麻醉与保温材料', category: 'consumable', reason: '保持麻醉深度、体温和体位稳定。', href: '/products/catalog?keyword=小动物%20麻醉' },
    { name: '注射器、针头和灌胃针', category: 'consumable', reason: '用于腹腔、尾静脉、皮下或灌胃给药。', href: '/products/catalog?keyword=注射器%20灌胃针' },
    { name: '动物固定器和生理监测耗材', category: 'consumable', reason: '减少体位差异并保留呼吸、体温等状态记录。', href: '/products/catalog?keyword=animal%20monitor' },
    { name: '图像定量与伦理观察记录模板', category: 'control', reason: '统一 ROI、背景扣除、曝光参数与体重终点标准。' },
  ],
  groups: [
    {
      id: 'strain',
      label: '动物品系与准备',
      options: [
        {
          id: 'nude-balbc',
          label: '裸鼠 / 免疫缺陷鼠（皮下或原位）',
          description: '无毛背景低，常用于异种移植肿瘤负荷监测。',
          items: [
            { name: '无菌垫料与低自发荧光饲料备注', category: 'control', reason: '减少叶绿素相关消化道自发荧光干扰。', href: '/products/catalog?keyword=sterile%20saline' },
          ],
        },
        {
          id: 'c57-hair',
          label: 'C57BL/6 / 有毛品系',
          description: '深色皮毛会强吸收光信号，成像前需充分脱毛。',
          items: [
            { name: '动物脱毛膏与温和清洁棉签', category: 'consumable', reason: '降低毛发遮挡和皮肤背景，提升体表成像可比性。', href: '/products/catalog?keyword=depilatory%20animal' },
          ],
        },
      ],
    },
    {
      id: 'modality',
      label: '成像模态',
      options: [
        {
          id: 'bli',
          label: '生物发光（BLI）',
          description: '荧光素酶报告基因、肿瘤负荷或感染追踪常用。',
          items: [
            { name: 'D-Luciferin 底物与避光分装耗材', category: 'reagent', reason: '生物发光核心底物，需严格控制剂量与采集间隔。', href: '/products/catalog?keyword=luciferin' },
          ],
        },
        {
          id: 'fli-nir',
          label: '近红外荧光（FLI）',
          description: '近红外探针、纳米药物分布或离体器官成像。',
          items: [
            { name: '近红外荧光探针与未给药空白对照', category: 'reagent', reason: '用于评估组织自发荧光与背景扣除窗口。', href: '/products/catalog?keyword=fluorescent%20probe' },
          ],
        },
        {
          id: 'tomography',
          label: 'CT / MRI / PET 模态',
          description: '解剖结构、代谢或示踪剂分布定量成像。',
          items: [
            { name: '造影剂或示踪剂给药记录材料', category: 'reagent', reason: '用于记录剂量、批次、半衰期、防护与采集窗口。', href: '/products/catalog?keyword=contrast%20agent' },
          ],
        },
      ],
    },
    {
      id: 'cycle',
      label: '造模 / 给药周期',
      options: [
        {
          id: 'acute',
          label: '单次 / 急性分布（1–3 天）',
          description: '药物早期药代分布或短时程信号动态验证。',
          items: [
            { name: '尾静脉注射固定器和细针头', category: 'consumable', reason: '减少外漏，提高给药成功率和信号一致性。', href: '/products/catalog?keyword=tail%20vein%20injection' },
          ],
        },
        {
          id: 'chronic',
          label: '连续造模 / 多周期随访（2–6 周）',
          description: '药效评价、多次复扫与终点离体组织学验证。',
          items: [
            { name: '胰岛素针 / 小动物灌胃针与耳标标识耗材', category: 'consumable', reason: '维持个体长期追踪编号准确与给药体积一致。', href: '/products/catalog?keyword=gavage%20needle' },
            { name: '角膜保护眼膏与复苏保温耗材', category: 'consumable', reason: '高频多次麻醉成像期间保护角膜与维持体温。', href: '/products/catalog?keyword=eye%20ointment' },
          ],
        },
      ],
    },
  ],
};

configs['viral-delivery-lnp'] = {
  title: '病毒包装与核酸递送材料准备',
  summary: '根据包装与递送路线、培养或反应规模以及纯化滴度方式，整理质粒制备、转染或包封、浓缩纯化与定量质控材料。',
  baseItems: [
    { name: '转染试剂或 LNP 混合递送试剂', category: 'kit', reason: '决定病毒包装效率或 mRNA 包封率，需匹配细胞类型与载量。', href: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=transfection' },
    { name: '无内毒素质粒提取试剂盒', category: 'kit', reason: '低内毒素质粒可显著降低包装细胞毒性并提高批次滴度。', href: '/products/catalog?cat=分子生物学&sub=核酸纯化&keyword=plasmid%20maxiprep' },
    { name: 'Benzonase 全能核酸酶', category: 'reagent', reason: '去除残余游离质粒 DNA 与宿主核酸，降低黏度并防止堵柱。', href: '/products/catalog?cat=分子生物学&sub=修饰酶&keyword=Benzonase' },
    { name: '超滤浓缩离心管（100 kDa MWCO）', category: 'consumable', reason: '用于病毒浓缩或 LNP 缓冲置换，按处理体积选择截留规格。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=centrifugal%20filter' },
    { name: '低蛋白吸附冻存管与超离管耗材', category: 'consumable', reason: '减少颗粒管壁吸附并分装保存，避免反复冻融造成滴度下降。', href: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=cryovial' },
  ],
  groups: [
    {
      id: 'route',
      label: '包装路线',
      options: [
        {
          id: 'raav',
          label: 'rAAV 腺相关病毒',
          description: '三质粒瞬转包装体系，关注血清型匹配、核酸酶消化与纯化回收。',
          items: [
            { name: '碘克沙醇梯度离心液', category: 'reagent', reason: '分离完整病毒颗粒与空壳颗粒，提升制备纯度。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=iodixanol' },
            { name: 'Opti-MEM 无血清转染培养基', category: 'reagent', reason: '稳定形成转染复合物，提升多质粒共转效率。', href: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=Opti-MEM' },
          ],
        },
        {
          id: 'lentivirus',
          label: '慢病毒（LVV）',
          description: '适合难转染细胞与长期稳转表达株构建。',
          items: [
            { name: '0.45 μm 低蛋白吸附针式/瓶顶滤器', category: 'consumable', reason: '温和澄清病毒上清并去除细胞碎片，减少滴度损失。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=syringe%20filter' },
            { name: 'Polybrene 助转剂与抗生素筛药', category: 'reagent', reason: '提高靶细胞感染效率并支持稳转池筛选。', href: '/products/catalog?cat=化学试剂&sub=实验用药品&keyword=puromycin' },
          ],
        },
        {
          id: 'lnp-mrna',
          label: 'LNP-mRNA 递送',
          description: '关注脂质比例、低 pH 包封缓冲液与中性 PBS 透析置换。',
          items: [
            { name: '柠檬酸缓冲液与 PBS 置换体系', category: 'reagent', reason: '酸性条件促进 mRNA 静电包封，随后快速中和置换以保护活性。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=citrate%20buffer' },
            { name: 'RNase-free 低吸附离心管与滤芯吸头', category: 'consumable', reason: '降低 mRNA 降解与脂质体挂壁损耗。', href: '/products/catalog?cat=分子生物学&sub=分子生物学耗材&keyword=filter%20tips' },
          ],
        },
      ],
    },
    {
      id: 'scale',
      label: '培养 / 反应规模',
      options: [
        {
          id: 'pilot-dish',
          label: '小规模预实验（10 cm 皿 / 微量包封）',
          description: '验证构建表达、血清型亲和性或配方比例。',
          items: [
            { name: '无菌细胞培养皿与常规耗材', category: 'consumable', reason: '适合并行比较不同构建或质粒配比条件。', href: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=culture%20dish' },
          ],
        },
        {
          id: 'medium-flask',
          label: '常规制备（多皿 / T175 培养瓶）',
          description: '满足常规体外功能验证与小批次体内预实验用量。',
          items: [
            { name: '大面积细胞培养瓶与 50 mL 离心管', category: 'consumable', reason: '保障贴壁细胞汇合度一致与上清集中收集。', href: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=culture%20flask' },
          ],
        },
        {
          id: 'large-factory',
          label: '放大制备（细胞工厂 / 悬浮摇瓶）',
          description: '适合多动物队列或高滴度浓缩需求。',
          items: [
            { name: '真空瓶顶过滤系统与大容量储液瓶', category: 'consumable', reason: '快速澄清大体积收获液并减少操作暴露时间。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=vacuum%20filter' },
          ],
        },
      ],
    },
    {
      id: 'purification-titer',
      label: '纯化与滴度检测方式',
      options: [
        {
          id: 'iodixanol-qpcr',
          label: '梯度超离 + qPCR 基因组滴度',
          description: '精准定量病毒基因组拷贝数（vg/mL）。',
          items: [
            { name: 'qPCR 滴度定量 Master Mix', category: 'reagent', reason: '配合标准曲线质粒定量病毒基因组滴度，保证实验重复性。', href: '/products/catalog?cat=分子生物学&sub=PCR试剂&keyword=qPCR' },
            { name: '96 孔光学 qPCR 板与封板膜', category: 'consumable', reason: '降低挥发与孔间光路干扰。', href: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=qPCR%20plate' },
          ],
        },
        {
          id: 'ultrafilter-flow',
          label: '超滤浓缩 + 流式功能滴度',
          description: '评估实际感染效率与报告基因表达占比（TU/mL）。',
          items: [
            { name: 'FACS 缓冲液与死活染料', category: 'reagent', reason: '上机排除死细胞背景并准确计算感染阳性率。', href: '/products/catalog?cat=样本制备和检测试剂盒&sub=流式实验试剂&keyword=FACS%20buffer' },
          ],
        },
        {
          id: 'lnp-qc',
          label: '透析置换 + 包封率 / 粒径质控',
          description: '验证纳米颗粒均一性与游离核酸残留水平。',
          items: [
            { name: '透析袋或微量核酸荧光定量试剂', category: 'control', reason: '确认置换后 pH 稳定并测定 mRNA 总量与包封率。', href: '/products/catalog?cat=化学试剂&sub=分子探针&keyword=RNA%20quantification' },
          ],
        },
      ],
    },
  ],
};

configs['protein-biophysics-tpd'] = {
  title: '蛋白互作与靶向降解材料准备',
  summary: '根据结合动力学、靶向蛋白降解或热漂移研究路线，规划重组蛋白、纯化介质、缓冲体系与验证对照材料。',
  baseItems: [
    { name: '重组靶蛋白或融合标签蛋白', category: 'kit', reason: '作为亲和动力学测定、竞争实验或标准对照的核心原料。', href: '/products/catalog?cat=蛋白和细胞系&sub=重组蛋白&keyword=recombinant%20protein' },
    { name: 'Ni-NTA / 亲和纯化层析填料与空柱', category: 'consumable', reason: '完成重组蛋白初步富集与高纯度制备。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=Ni-NTA' },
    { name: 'SPR / BLI 低表面活性剂运行缓冲液', category: 'reagent', reason: '减少非特异吸附与基线漂移，提升动力学拟合可靠性。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=HBS%20buffer' },
    { name: '标签抗体与靶蛋白验证一抗', category: 'kit', reason: '用于纯化过程追踪、标签确认及降解效率验证。', href: '/products/catalog?cat=一抗&sub=标签抗体&keyword=tag%20antibody' },
    { name: '96 / 384 孔低吸附光学微孔板', category: 'consumable', reason: '适配 BLI 样品板与体外降解/热漂移筛查操作。', href: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=microplate' },
  ],
  groups: [
    {
      id: 'route',
      label: '研究路线',
      options: [
        {
          id: 'spr-bli',
          label: 'SPR / BLI 结合动力学',
          description: '测定亲和力 KD 与结合/解离速率常数 kon/koff。',
          items: [
            { name: '高纯度 BSA 载体与封闭蛋白', category: 'reagent', reason: '降低低浓度蛋白在管壁和传感表面的非特异损耗。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=BSA' },
            { name: '超滤浓缩管与针头过滤耗材', category: 'consumable', reason: '上机前去除微量聚集体，防止微流路通道堵塞。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=centrifugal%20filter' },
          ],
        },
        {
          id: 'protac-glue',
          label: 'PROTAC / 分子胶降解',
          description: '评估三元复合物诱导能力、DC₅₀ 与蛋白酶体依赖机制。',
          items: [
            { name: '蛋白酶体抑制剂对照（如 MG132）', category: 'control', reason: '验证靶蛋白下调是否依赖泛素-蛋白酶体途径。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=MG132' },
            { name: '温和细胞裂解液与蛋白酶抑制剂', category: 'reagent', reason: '在药效处理终点完整回收剩余靶蛋白用于定量分析。', href: '/products/catalog?cat=蛋白和细胞系&sub=裂解液&keyword=lysis%20buffer' },
          ],
        },
        {
          id: 'recomb-cetsa',
          label: '重组纯化与 CETSA 热漂移',
          description: '验证活细胞内小分子直接靶标结合与热稳定性变化。',
          items: [
            { name: '蛋白酶抑制剂鸡尾酒与热变性 PCR 管', category: 'reagent', reason: '保障升温退火梯度后可溶组分稳定回收，减少降解。', href: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=PCR%20tubes' },
          ],
        },
      ],
    },
    {
      id: 'gradient',
      label: '配体 / 靶标梯度数',
      options: [
        {
          id: 'single-point',
          label: '单点初筛（1–3 个浓度）',
          description: '快速排查阳性结合或初步降解响应。',
          items: [
            { name: '细胞培养级 DMSO 溶剂对照', category: 'control', reason: '统一各样本溶剂终浓度，排除溶剂效应干扰。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=DMSO' },
          ],
        },
        {
          id: 'dose-response',
          label: '动力学 / DC₅₀ 曲线（6–8 个梯度）',
          description: '获得可靠的 KD 或半数降解浓度曲线。',
          items: [
            { name: '低吸附梯度稀释 EP 管与滤芯吸头', category: 'consumable', reason: '减少高倍倍比稀释过程中的累计误差与吸附损耗。', href: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=low%20binding%20tube' },
          ],
        },
        {
          id: 'panel-screen',
          label: '多靶点 / 多化合物比对（≥ 10 梯度）',
          description: '并行评估选择性谱或时间动力学变化。',
          items: [
            { name: '封板膜与多通道排枪加样耗材', category: 'consumable', reason: '防止多孔板长期采集或孵育期间边缘孔蒸发。', href: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=plate%20seal' },
          ],
        },
      ],
    },
    {
      id: 'validation-qc',
      label: '验证与质控项',
      options: [
        {
          id: 'tag-purity',
          label: 'WB 标签验证与纯度质控',
          description: '确认蛋白分子量、完整度与内参一致。',
          items: [
            { name: '预染蛋白 Marker 与 WB 辅助试剂', category: 'control', reason: '评估洗脱组分纯度与靶蛋白降解条带比例。', href: '/products/catalog?cat=样本制备和检测试剂盒&sub=WB辅助试剂&keyword=ECL' },
          ],
        },
        {
          id: 'rescue-ctrl',
          label: '竞争配体 / 酶抑制剂回补对照',
          description: '区分特异性靶标结合降解与非特异细胞毒性。',
          items: [
            { name: '小分子工具化合物对照', category: 'control', reason: '阻断 E3 连接酶或蛋白酶体以验证作用机制。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=inhibitor' },
          ],
        },
        {
          id: 'buffer-qc',
          label: '缓冲置换与蛋白定量校准',
          description: '上机前统一蛋白浓度并匹配对照缓冲液。',
          items: [
            { name: 'BCA / Bradford 蛋白定量试剂', category: 'control', reason: '校准裂解液与纯化组分实际输入量。', href: '/products/catalog?cat=样本制备和检测试剂盒&sub=WB辅助试剂&keyword=BCA' },
          ],
        },
      ],
    },
  ],
};

configs['cell-metabolism-death'] = {
  title: '细胞代谢与死亡机制材料准备',
  summary: '按能量代谢、铁死亡或自噬/线粒体 ROS 检测路线，规划微孔板规模、荧光探针、检测试剂盒与对照诱导体系。',
  baseItems: [
    { name: '活性氧（ROS）检测试剂盒', category: 'kit', reason: '定量胞内氧化应激水平变化，建议同步设置阳性刺激对照。', href: '/products/catalog?cat=生化和细胞检测试剂盒&sub=细胞健康检测试剂盒&keyword=ROS' },
    { name: '脂质过氧化（MDA / C11-BODIPY）与 GSH 试剂盒', category: 'kit', reason: '铁死亡核心代谢表型验证，建议多指标互补确认。', href: '/products/catalog?cat=生化和细胞检测试剂盒&sub=代谢检测试剂盒&keyword=lipid%20peroxidation' },
    { name: '线粒体膜电位与定位探针', category: 'reagent', reason: '监测线粒体功能状态与早期去极化损伤。', href: '/products/catalog?cat=化学试剂&sub=分子探针&keyword=MitoTracker' },
    { name: 'CCK-8 / ATP 细胞活力检测试剂盒', category: 'control', reason: '用于代谢或死亡读数的细胞数归一化与毒性窗口判定。', href: '/products/catalog?cat=生化和细胞检测试剂盒&sub=细胞健康检测试剂盒&keyword=CCK-8' },
    { name: '无酚红 HBSS / 无糖检测缓冲液', category: 'reagent', reason: '降低荧光读板背景干扰并支持基质切换测定。', href: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=HBSS' },
  ],
  groups: [
    {
      id: 'route',
      label: '检测路线',
      options: [
        {
          id: 'seahorse-xf',
          label: 'Seahorse XF 代谢',
          description: '同步测定耗氧率（OCR）与胞外酸化率（ECAR）。',
          items: [
            { name: '能量代谢底物与呼吸链抑制剂组合', category: 'reagent', reason: '按方案依次加药评估基础呼吸、ATP 耦合与糖酵解能力。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=oligomycin' },
            { name: '完全培养基与测定专用添加剂', category: 'reagent', reason: '提前准备匹配 pH 与底物浓度的测定液。', href: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=cell%20culture%20medium' },
          ],
        },
        {
          id: 'ferroptosis',
          label: '铁死亡脂质过氧化',
          description: '检测脂质 ROS 累积、GPX4 表达变化及铁依赖性细胞死亡。',
          items: [
            { name: '铁死亡诱导剂与抑制剂（如 Erastin / Fer-1）', category: 'control', reason: '通过特异性回补确认死亡方式属于铁死亡而非凋亡或坏死。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=Ferrostatin' },
            { name: 'GPX4 / ACSL4 验证一抗', category: 'kit', reason: '从关键蛋白水平佐证脂质过氧化调控通路变化。', href: '/products/catalog?cat=一抗&sub=WB抗体&keyword=GPX4' },
          ],
        },
        {
          id: 'autophagy-ros',
          label: '自噬流与线粒体 ROS',
          description: '追踪 LC3B-II/I 转换、p62 降解与线粒体超氧化物变化。',
          items: [
            { name: '自噬标志物一抗（LC3B / p62）', category: 'kit', reason: '区分自噬体生成增多与溶酶体降解受阻。', href: '/products/catalog?cat=一抗&sub=细胞凋亡&keyword=LC3B' },
            { name: '溶酶体阻断剂（如氯喹 / BafA1）', category: 'control', reason: '用于自噬流阻断对照，避免仅凭稳态条带误判。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=chloroquine' },
          ],
        },
      ],
    },
    {
      id: 'plate-scale',
      label: '微孔板规模',
      options: [
        {
          id: 'plate-24',
          label: '24 孔板（兼顾蛋白提取与流式）',
          description: '适合多指标并行取材与形态观察。',
          items: [
            { name: '24 孔透明细胞培养板', category: 'consumable', reason: '预留复孔并确保单孔细胞量足够裂解定量。', href: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=24%20well%20plate' },
          ],
        },
        {
          id: 'plate-96',
          label: '96 孔板（荧光 / 化学发光通量）',
          description: '适合多浓度梯度与时间点同步读板。',
          items: [
            { name: '黑色透明底 96 孔光学板', category: 'consumable', reason: '显著降低邻孔荧光串扰并支持底部显微观察。', href: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=96%20well%20plate' },
          ],
        },
        {
          id: 'dish-imaging',
          label: '共聚焦成像皿（活细胞追踪）',
          description: '适合高分辨率观察线粒体形态与自噬小体定位。',
          items: [
            { name: '玻璃底共聚焦培养皿', category: 'consumable', reason: '保证高倍物镜成像清晰度并减少背景荧光。', href: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=confocal%20dish' },
          ],
        },
      ],
    },
    {
      id: 'controls',
      label: '对照与诱导剂设置',
      options: [
        {
          id: 'inducer-rescue',
          label: '诱导剂 + 特异抑制剂回补对照',
          description: '明确死亡或代谢表型的通路特异性。',
          items: [
            { name: '死亡通路抑制剂对照套装', category: 'control', reason: '平行比较铁死亡、凋亡或坏死性凋亡抑制剂挽救效果。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=inhibitor' },
          ],
        },
        {
          id: 'viability-norm',
          label: '活力与蛋白总量归一化',
          description: '消除处理导致细胞脱落造成的表观代谢差异。',
          items: [
            { name: 'BCA 蛋白定量试剂盒', category: 'control', reason: '推荐以每孔总蛋白或活细胞数校正代谢读数。', href: '/products/catalog?cat=样本制备和检测试剂盒&sub=WB辅助试剂&keyword=BCA' },
          ],
        },
        {
          id: 'positive-ros',
          label: '氧化应激阳性刺激对照',
          description: '确认荧光探针灵敏度与仪器增益窗口正常。',
          items: [
            { name: '氧化应激对照试剂与空白缓冲液', category: 'control', reason: '标定探针检测动态范围并扣除自发荧光背景。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=hydrogen%20peroxide' },
          ],
        },
      ],
    },
  ],
};

configs['neuroscience-model-organisms'] = {
  title: '神经科学与模式生物材料准备',
  summary: '按原代神经细胞、脑立体定位与膜片钳或斑马鱼/果蝇模式体系，规划培养因子、缓冲液、荧光染色与电生理耗材。',
  baseItems: [
    { name: '神经与胶质标志物一抗（NeuN / GFAP / Iba1）', category: 'kit', reason: '用于确认神经元、星形胶质与小胶质细胞亚群定位及激活状态。', href: '/products/catalog?cat=一抗&sub=IHC和成像抗体&keyword=NeuN' },
    { name: '神经元基础培养基与无血清添加剂', category: 'reagent', reason: '维持原代神经细胞长期存活、轴突生长与突触网络成熟。', href: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=Neurobasal' },
    { name: '交叉吸附 Alexa Fluor 荧光二抗', category: 'kit', reason: '适用于脑片及原代细胞多重免疫荧光共定位成像。', href: '/products/catalog?cat=二抗&sub=Alexa%20Fluor偶联二抗&keyword=Alexa%20Fluor' },
    { name: '4% PFA 组织固定液', category: 'reagent', reason: '快速稳定神经组织与模式生物胚胎超微形态。', href: '/products/catalog?cat=样本制备和检测试剂盒&sub=IHC和成像试剂&keyword=paraformaldehyde' },
    { name: '防脱载玻片与细胞爬片耗材', category: 'consumable', reason: '保护脆弱脑片与原代细胞在多次洗涤中不易脱落。', href: '/products/catalog?cat=合成材料&sub=显微镜与成像耗材&keyword=adhesion%20slides' },
  ],
  groups: [
    {
      id: 'model',
      label: '模型体系',
      options: [
        {
          id: 'primary-neuron',
          label: '原代神经元与胶质细胞',
          description: '强调无血清营养维护、多聚赖氨酸包被与污染防控。',
          items: [
            { name: '神经营养因子（BDNF / GDNF）', category: 'reagent', reason: '促进原代神经突触形成并提高长期培养存活率。', href: '/products/catalog?cat=蛋白和细胞系&sub=细胞因子&keyword=BDNF' },
            { name: '包被级培养皿与细胞爬片', category: 'consumable', reason: '增强神经元贴壁稳固度并适配荧光显微镜成像。', href: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=coverslip' },
          ],
        },
        {
          id: 'stereotaxic-patch',
          label: '脑立体定位与膜片钳',
          description: '关注急性脑片活率、人工脑脊液电解质与药理学阻断剂。',
          items: [
            { name: 'ACSF 人工脑脊液基础盐类与 HEPES', category: 'reagent', reason: '精准维持渗透压、离子梯度与 pH 缓冲能力。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=HEPES' },
            { name: '离子通道与受体调控小分子', category: 'reagent', reason: '用于分离兴奋性/抑制性突触电流或药理学干预。', href: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=receptor%20antagonist' },
          ],
        },
        {
          id: 'zebrafish-drosophila',
          label: '斑马鱼与果蝇模式生物',
          description: '兼顾遗传筛查饲养耗材与整体透明荧光成像。',
          items: [
            { name: '果蝇管、果蝇瓶与专用塞耗材', category: 'consumable', reason: '支撑杂交建系、表型筛选与世代扩增管理。', href: '/products/catalog?cat=合成材料&sub=专用实验耗材&keyword=drosophila' },
            { name: '无荧光干扰成像培养皿', category: 'consumable', reason: '便于胚胎发育时程连续活体观察与定位。', href: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=petri%20dish' },
          ],
        },
      ],
    },
    {
      id: 'cohort',
      label: '样本与动物批次',
      options: [
        {
          id: 'pilot-batch',
          label: '单窝预实验 / 条件摸索',
          description: '确认解剖定位、抗体稀释度或刺激强度。',
          items: [
            { name: '无菌解剖与显微样品收集管', category: 'consumable', reason: '快速分装少量珍贵脑区组织或胚胎样本。', href: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=microcentrifuge%20tube' },
          ],
        },
        {
          id: 'standard-cohort',
          label: '标准分组队列（对照与模型并行）',
          description: '保障同一批染色与记录条件的可比性。',
          items: [
            { name: '湿盒、染色架与批次质控切片', category: 'control', reason: '统一孵育时间与荧光采集参数，减少批次波动。', href: '/products/catalog?cat=合成材料&sub=显微镜与成像耗材&keyword=staining%20rack' },
          ],
        },
        {
          id: 'long-term',
          label: '多时间点发育 / 长期追踪',
          description: '覆盖多个发育阶段或慢性造模随访窗口。',
          items: [
            { name: '抗淬灭封片剂与避光玻片保存盒', category: 'consumable', reason: '延长早期批次切片荧光信号稳定保存期。', href: '/products/catalog?cat=样本制备和检测试剂盒&sub=IHC和成像试剂&keyword=antifade' },
          ],
        },
      ],
    },
    {
      id: 'consumables',
      label: '染色 / 电生理耗材',
      options: [
        {
          id: 'if-imaging',
          label: '神经标志物多重荧光染色',
          description: '关注通道分配、自发荧光淬灭与清晰核染。',
          items: [
            { name: 'DAPI 核染与组织自发荧光封闭试剂', category: 'reagent', reason: '降低老年脑组织脂褐素背景并清晰标注细胞层结构。', href: '/products/catalog?cat=化学试剂&sub=分子探针&keyword=DAPI' },
          ],
        },
        {
          id: 'electrophys',
          label: '电生理缓冲与低噪声耗材',
          description: '确保内/外液配制高纯度与无颗粒残留。',
          items: [
            { name: '0.22 μm 溶液除菌滤器', category: 'consumable', reason: '过滤内液与人工脑脊液，避免电极尖端堵塞。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=syringe%20filter%200.22' },
          ],
        },
        {
          id: 'model-housing',
          label: '模式生物饲养与样本储存',
          description: '支持规模化系谱维护与终点分子样本留存。',
          items: [
            { name: '耐低温样本冻存管与标识耗材', category: 'consumable', reason: '长期保存脑组织与胚胎 RNA/蛋白抽提样本。', href: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=cryovial' },
          ],
        },
      ],
    },
  ],
};

configs['plant-biology'] = {
  title: '植物分子与生理实验材料准备',
  summary: '依据原生质体转化、农杆菌注射与蘸花或 CTAB 核酸提取路线，整理酶解试剂、筛选抗生素、激素对照与提取耗材。',
  baseItems: [
    { name: 'CTAB 植物基因组 DNA 提取试剂', category: 'reagent', reason: '有效去除植物组织中的多糖与多酚干扰，保障扩增稳定。', href: '/products/catalog?cat=分子生物学&sub=核酸纯化&keyword=CTAB' },
    { name: '植物筛选与抑菌抗生素', category: 'reagent', reason: '用于农杆菌维持、瞬时表达控菌及转基因植株阳性筛选。', href: '/products/catalog?cat=化学试剂&sub=实验用药品&keyword=kanamycin' },
    { name: '植物耐抑制 PCR Master Mix', category: 'reagent', reason: '适合叶片粗提模板及复杂植物基因组快速分型。', href: '/products/catalog?cat=分子生物学&sub=PCR试剂&keyword=PCR%20master%20mix' },
    { name: '植物蛋白标签抗体（GFP / Flag / HA）', category: 'kit', reason: '验证瞬时表达、融合蛋白定位及 BiFC 互作表达量。', href: '/products/catalog?cat=一抗&sub=标签抗体&keyword=GFP%20antibody' },
    { name: '研磨离心管与无菌提取耗材', category: 'consumable', reason: '耐受液氮低温与机械珠磨，提高植物组织裂解效率。', href: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=centrifuge%20tube' },
  ],
  groups: [
    {
      id: 'route',
      label: '实验路线',
      options: [
        {
          id: 'protoplast-peg',
          label: '原生质体 PEG 转化',
          description: '适合亚细胞定位、启动子双荧光素酶与快速基因功能筛选。',
          items: [
            { name: '纤维素酶 / 离析酶温和酶解组合', category: 'reagent', reason: '高效分解细胞壁并维持原生质体球形完整性与活率。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=cellulase' },
            { name: 'PEG 4000 / 甘露醇渗透稳定转换试剂', category: 'reagent', reason: '诱导质粒跨膜吸收并防止渗透压失衡导致细胞破裂。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=PEG%204000' },
          ],
        },
        {
          id: 'agro-infiltration',
          label: '农杆菌注射与蘸花',
          description: '适用于烟草瞬时表达与拟南芥稳定遗传转化。',
          items: [
            { name: '乙酰丁香酮与重悬缓冲液成分', category: 'reagent', reason: '活化农杆菌 Vir 基因，显著提高 T-DNA 转移效率。', href: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=acetosyringone' },
            { name: '无针注射器与菌液 OD 测定耗材', category: 'consumable', reason: '统一菌液浓度并温和压入叶片背面气孔。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=syringe' },
          ],
        },
        {
          id: 'ctab-bifc',
          label: 'CTAB 核酸提取与 BiFC',
          description: '兼顾多糖多酚组织提取与双分子荧光互补验证。',
          items: [
            { name: '多糖多酚植物总 RNA 提取试剂盒', category: 'kit', reason: '提升富含次生代谢物叶片与果实组织的 RNA 纯度。', href: '/products/catalog?cat=分子生物学&sub=核酸纯化&keyword=plant%20RNA' },
            { name: '反转录与 qRT-PCR 试剂', category: 'reagent', reason: '验证目的基因表达量变化并配合内参基因归一化。', href: '/products/catalog?cat=分子生物学&sub=反转录试剂&keyword=reverse%20transcription' },
          ],
        },
      ],
    },
    {
      id: 'sample-scale',
      label: '植株 / 样本数',
      options: [
        {
          id: 'pilot-plants',
          label: '小批量预筛（6–12 株）',
          description: '验证转化效率、荧光信号强度与引物特异性。',
          items: [
            { name: 'DNA 分子量标准 / Ladder', category: 'control', reason: '快速核对目的条带大小及阳性对照扩增状态。', href: '/products/catalog?cat=分子生物学&sub=DNA分子量标准&keyword=DNA%20ladder' },
          ],
        },
        {
          id: 'batch-lines',
          label: '常规转化株系批次（24–48 份）',
          description: '并行筛查独立转基因株系与野生型对照。',
          items: [
            { name: 'PCR 8 联管 / 96 孔反应板', category: 'consumable', reason: '提升批量株系基因型鉴定的加样效率与一致性。', href: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=PCR%20plate' },
          ],
        },
        {
          id: 'population',
          label: '群体分型筛选（≥ 96 份）',
          description: '大规模遗传群体或 CRISPR 编辑株系筛选。',
          items: [
            { name: '滤芯吸头与防交叉污染耗材', category: 'consumable', reason: '降低高通量分型扩增过程中的气溶胶假阳性风险。', href: '/products/catalog?cat=分子生物学&sub=分子生物学耗材&keyword=filter%20tips' },
          ],
        },
      ],
    },
    {
      id: 'system-additives',
      label: '抗生素与酶解体系',
      options: [
        {
          id: 'selection-ab',
          label: '筛选与抑菌抗生素',
          description: '匹配载体抗性标记与农杆菌菌株背景。',
          items: [
            { name: '卡那霉素 / 潮霉素 / 利福平储备液成分', category: 'reagent', reason: '按载体说明书精确配制筛选浓度并避光保存。', href: '/products/catalog?cat=化学试剂&sub=实验用药品&keyword=hygromycin' },
          ],
        },
        {
          id: 'enzyme-mix',
          label: '温和原生质体酶解体系',
          description: '按叶片嫩度与物种调整酶解时间与温度。',
          items: [
            { name: '细胞筛网与温和洗涤液缓冲', category: 'consumable', reason: '去除未消化组织残渣并回收纯净原生质体悬液。', href: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=cell%20strainer' },
          ],
        },
        {
          id: 'hormone-reg',
          label: '植物激素与调节剂处理',
          description: '用于胁迫响应、生长发育或愈伤诱导对照。',
          items: [
            { name: '植物激素标准品（IAA / ABA / 6-BA）', category: 'control', reason: '准确设置处理浓度梯度与溶剂空白对照。', href: '/products/catalog?cat=化学试剂&sub=标准品&keyword=auxin' },
          ],
        },
      ],
    },
  ],
};

function estimateElisaItems(
  sampleCount: number,
  replicates: number,
  standardPoints: number,
  includeControls: boolean,
  reserveWells: number,
  species: string,
  targetMolecules: string[],
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const plateWells = 96;
  const standardWells = standardPoints * replicates;
  const blankWells = replicates;
  const controlWells = includeControls ? 4 : 0;
  const nonSampleWells = standardWells + blankWells + controlWells + reserveWells;
  const sampleCapacityPerPlate = Math.max(1, Math.floor((plateWells - nonSampleWells) / replicates));
  const plates = Math.max(1, Math.ceil(sampleCount / sampleCapacityPerPlate));
  const sampleWells = sampleCount * replicates;
  const totalUsedWells = sampleWells + plates * nonSampleWells;
  const normalizedSpecies = species.trim() || 'Human';
  const normalizedTargets = targetMolecules.map((target) => target.trim()).filter(Boolean);
  const effectiveTargets = normalizedTargets.length > 0 ? normalizedTargets : ['TNF alpha'];
  const coreKitItems: ProcurementItem[] = effectiveTargets.map((target, index) => ({
    name: `${target} ${normalizedSpecies} ELISA 试剂盒（96T）`,
    category: 'kit',
    quantity: plates,
    unit: '盒',
    catalogNumber: `SCENE-ELISA-96T-${index + 1}`,
    searchQuery: `${target} ${normalizedSpecies} ELISA Kit`,
    note: `按 ${sampleCount} 个样本、${replicates} 复孔、${normalizedSpecies} ${target}、每板约 ${sampleCapacityPerPlate} 个样本估算。`,
  }));

  const baseItems = ([
      ...coreKitItems,
      {
        name: '96 孔酶标板（U 型/V 型，按试剂盒要求）',
        category: 'consumable',
        quantity: plates,
        unit: '块',
        catalogNumber: 'SCENE-ELISA-PLATE',
        searchQuery: 'ELISA plate 96 well',
        note: '若试剂盒已预包被，通常无需另购；自建体系或预实验需确认板型。',
      },
      {
        name: '洗涤缓冲液（10× 浓缩液）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(plates / 2)),
        unit: '瓶',
        catalogNumber: 'SCENE-ELISA-WASH',
        searchQuery: 'ELISA wash buffer',
        note: '按洗板次数预留；手工洗板建议配洗瓶或洗板机。',
      },
      {
        name: 'TMB 底物液',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(plates / 2)),
        unit: '瓶',
        catalogNumber: 'SCENE-ELISA-TMB',
        searchQuery: 'TMB substrate',
        note: '单组分或 A/B 双液；若试剂盒已含足量可去除。',
      },
      {
        name: '终止液（如 2M H₂SO₄）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(plates / 3)),
        unit: '瓶',
        catalogNumber: 'SCENE-ELISA-STOP',
        searchQuery: 'ELISA stop solution',
        note: '显色后终止反应；部分试剂盒已包含。',
      },
      {
        name: '样本/标准品稀释液',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(plates / 2)),
        unit: '瓶',
        catalogNumber: 'SCENE-ELISA-DILUENT',
        searchQuery: 'sample diluent ELISA',
        note: '浓度未知或复杂样本建议额外准备 2–3 个稀释梯度。',
      },
      {
        name: '封板膜（铝膜或塑料密封膜）',
        category: 'consumable',
        quantity: plates * 2,
        unit: '张',
        catalogNumber: 'SCENE-ELISA-SEAL',
        searchQuery: 'plate seal',
        note: '包被、孵育过程防蒸发；每板建议至少 2 张。',
      },
      {
        name: '移液吸头（10 μL，排枪/单道）',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(totalUsedWells / 200)),
        unit: '盒',
        catalogNumber: 'SCENE-ELISA-TIPS-10',
        searchQuery: 'pipette tips 10ul',
        note: '标准曲线与样本加样；按总孔数估算。',
      },
      {
        name: '移液吸头（200 μL）',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(totalUsedWells / 150)),
        unit: '盒',
        catalogNumber: 'SCENE-ELISA-TIPS-200',
        searchQuery: 'pipette tips 200ul',
        note: '洗液、稀释液、试剂分装常用规格。',
      },
      {
        name: '移液吸头（1000 μL）',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(plates / 2)),
        unit: '盒',
        catalogNumber: 'SCENE-ELISA-TIPS-1000',
        searchQuery: 'pipette tips 1000ul',
        note: '洗涤液、大量稀释操作备用。',
      },
      {
        name: '加样槽 / 试剂槽',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(plates / 3)),
        unit: '个',
        catalogNumber: 'SCENE-ELISA-RESERVOIR',
        searchQuery: 'reagent reservoir',
        note: '多头移液器分装洗液、稀释液时使用。',
      },
      {
        name: '1.5 mL / 2 mL EP 管',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(sampleCount / 25)),
        unit: '包',
        catalogNumber: 'SCENE-ELISA-TUBES',
        searchQuery: 'microcentrifuge tubes',
        note: '样本分装、标准品复溶与梯度稀释。',
      },
      {
        name: '无粉乳胶手套',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(plates / 2)),
        unit: '盒',
        catalogNumber: 'SCENE-ELISA-GLOVES',
        searchQuery: 'nitrile gloves',
        note: '避免污染酶标板与样本。',
      },
      {
        name: '酶标仪（450 nm 滤光片）',
        category: 'consumable',
        quantity: 1,
        unit: '台',
        catalogNumber: 'SCENE-ELISA-READER',
        searchQuery: 'microplate reader',
        note: '常备器材，实验前确认读数波长与软件可用。',
      },
      {
        name: '洗板机或洗瓶',
        category: 'consumable',
        quantity: 1,
        unit: '套',
        catalogNumber: 'SCENE-ELISA-WASHER',
        searchQuery: 'plate washer',
        note: '手工洗板需准备洗瓶；批量项目建议洗板机。',
      },
      {
        name: '恒温摇床 / 孵育箱',
        category: 'consumable',
        quantity: 1,
        unit: '台',
        catalogNumber: 'SCENE-ELISA-SHAKER',
        searchQuery: 'plate shaker incubator',
        note: '37°C 或室温孵育时保持混匀；确认温度与转速。',
      },
      {
        name: '多通道移液器（8/12 道）',
        category: 'consumable',
        quantity: 1,
        unit: '支',
        catalogNumber: 'SCENE-ELISA-MULTIPIPET',
        searchQuery: 'multichannel pipette',
        note: '常备器材，确认量程覆盖 10–200 μL。',
      },
      {
        name: '桥接质控样本',
        category: 'control',
        quantity: plates > 1 ? 1 : 0,
        unit: '套',
        catalogNumber: 'SCENE-ELISA-QC',
        searchQuery: 'ELISA control',
        note: '多板或多批次检测建议保留桥接质控。',
      },
    ] satisfies ProcurementItem[]).filter((item) => item.quantity > 0);

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-ELISA-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '单板可测样本', value: `${sampleCapacityPerPlate} 个` },
      { label: '样本占用孔', value: `${sampleWells} 孔` },
      { label: '非样本孔/板', value: `${nonSampleWells} 孔` },
      { label: '需要 96 孔板', value: `${plates} 块` },
      { label: '总占用孔数', value: `${totalUsedWells} 孔` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

function estimateWbItems(
  sampleCount: number,
  lanesPerGel: number,
  reservedLanes: number,
  blotCount: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const effectiveBlotCount = Math.max(1, blotCount);
  const sampleCapacityPerGel = Math.max(1, lanesPerGel - reservedLanes);
  const gelsPerBlot = Math.max(1, Math.ceil(sampleCount / sampleCapacityPerGel));
  const totalGels = gelsPerBlot * effectiveBlotCount;

  const baseItems = ([
      {
        name: '预制 SDS-PAGE 胶（浓度按分子量选择）',
        category: 'consumable',
        quantity: totalGels,
        unit: '块',
        catalogNumber: 'SCENE-WB-GEL',
        searchQuery: 'precast gel',
        note: `每胶预留 ${reservedLanes} 个泳道用于 Marker/对照；大分子量建议低浓度胶。`,
      },
      {
        name: 'SDS-PAGE 电泳缓冲液（Running buffer）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(totalGels / 4)),
        unit: '套',
        catalogNumber: 'SCENE-WB-RUN-BUF',
        searchQuery: 'SDS PAGE running buffer',
        note: '10× 浓缩或预制液；每块胶约 1 L 1× 工作液。',
      },
      {
        name: '转膜缓冲液（Transfer buffer）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(totalGels / 4)),
        unit: '套',
        catalogNumber: 'SCENE-WB-TRANS-BUF',
        searchQuery: 'western transfer buffer',
        note: '湿转/半干转按方法选择；含甲醇配方需现配现用。',
      },
      {
        name: 'PVDF 膜（0.45 μm，需甲醇预活化）',
        category: 'consumable',
        quantity: totalGels,
        unit: '张',
        catalogNumber: 'SCENE-WB-PVDF',
        searchQuery: 'PVDF membrane',
        note: '低分子量或磷酸化蛋白也可选 NC 膜；按每胶一张估算。',
      },
      {
        name: '转膜滤纸（Whatman 3MM 或同等）',
        category: 'consumable',
        quantity: totalGels * 4,
        unit: '张',
        catalogNumber: 'SCENE-WB-FILTER',
        searchQuery: 'blotting filter paper',
        note: '湿转 sandwich 每层 2 张，按转膜次数预留。',
      },
      {
        name: '转膜海绵垫 / 纤维垫',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(totalGels / 5)),
        unit: '套',
        catalogNumber: 'SCENE-WB-SPONGE',
        searchQuery: 'western blot sponge',
        note: '老化或压痕明显时更换，保证转膜压力均匀。',
      },
      {
        name: '预染蛋白 Marker（Broad/Plus）',
        category: 'control',
        quantity: Math.max(1, Math.ceil(totalGels / 10)),
        unit: '支',
        catalogNumber: 'SCENE-WB-MARKER',
        searchQuery: 'protein marker',
        note: '每胶至少 1 个 Marker 泳道，用于分子量对照。',
      },
      {
        name: '2× SDS 上样缓冲液 + 还原剂（DTT/β-ME）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(sampleCount / 40)),
        unit: '套',
        catalogNumber: 'SCENE-WB-LOADING',
        searchQuery: 'SDS loading buffer',
        note: '煮样 95–100°C 5 min；还原剂现加现用。',
      },
      {
        name: 'RIPA / NP-40 裂解液',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(sampleCount / 50)),
        unit: '瓶',
        catalogNumber: 'SCENE-WB-LYSIS',
        searchQuery: 'RIPA lysis buffer',
        note: '细胞/组织总蛋白提取；组织样本建议配合匀浆。',
      },
      {
        name: 'BCA 蛋白定量试剂盒',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(sampleCount / 50)),
        unit: '套',
        catalogNumber: 'SCENE-WB-BCA',
        searchQuery: 'BCA protein assay',
        note: '上样前统一蛋白浓度，保证条带可比性。',
      },
      {
        name: '蛋白酶抑制剂 cocktail',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(sampleCount / 80)),
        unit: '套',
        catalogNumber: 'SCENE-WB-PI',
        searchQuery: 'protease inhibitor cocktail',
        note: '裂解时加入，减少蛋白降解。',
      },
      {
        name: '封闭液（5% BSA 或脱脂奶粉）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(totalGels / 6)),
        unit: '套',
        catalogNumber: 'SCENE-WB-BLOCK',
        searchQuery: 'blocking buffer western',
        note: '磷酸化抗体优先 BSA 封闭；常规靶点可用奶粉。',
      },
      {
        name: 'TBST 洗液（含 0.1% Tween-20）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(totalGels / 6)),
        unit: '套',
        catalogNumber: 'SCENE-WB-TBST',
        searchQuery: 'TBST',
        note: '一抗/二抗孵育后洗膜；建议 1× 工作液足量准备。',
      },
      {
        name: 'ECL 化学发光液（A+B 液）',
        category: 'reagent',
        quantity: Math.max(1, Math.ceil(totalGels / 4)),
        unit: '套',
        catalogNumber: 'SCENE-WB-ECL',
        searchQuery: 'ECL',
        note: '低丰度目标建议高灵敏 ECL；现配现用。',
      },
      {
        name: '抗体孵育袋 / 密封盒',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(totalGels / 3)),
        unit: '个',
        catalogNumber: 'SCENE-WB-BAG',
        searchQuery: 'western blot incubation bag',
        note: '减少一抗/二抗用量，避免膜干燥。',
      },
      {
        name: '无粉乳胶手套',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(totalGels / 4)),
        unit: '盒',
        catalogNumber: 'SCENE-WB-GLOVES',
        searchQuery: 'nitrile gloves',
        note: '接触膜与抗体时佩戴，避免 RNase/蛋白酶污染。',
      },
      {
        name: '低吸附 EP 管（1.5 / 2 mL）',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(sampleCount / 30)),
        unit: '包',
        catalogNumber: 'SCENE-WB-TUBES',
        searchQuery: 'low binding tubes',
        note: '样本分装、抗体稀释与上样准备。',
      },
      {
        name: '移液吸头（10 / 200 / 1000 μL）',
        category: 'consumable',
        quantity: Math.max(1, Math.ceil(sampleCount / 25)),
        unit: '盒',
        catalogNumber: 'SCENE-WB-TIPS',
        searchQuery: 'pipette tips',
        note: '裂解、定量、上样全流程消耗；按样本量估算。',
      },
      {
        name: '垂直电泳槽 + 电泳仪',
        category: 'consumable',
        quantity: 1,
        unit: '套',
        catalogNumber: 'SCENE-WB-ELECTRO',
        searchQuery: 'electrophoresis cell',
        note: '常备器材，确认可用及兼容胶规格。',
      },
      {
        name: '转膜装置（湿转/半干转槽）',
        category: 'consumable',
        quantity: 1,
        unit: '套',
        catalogNumber: 'SCENE-WB-TRANSFER',
        searchQuery: 'western blot transfer system',
        note: '常备器材，确认转膜夹与冷却模块可用。',
      },
      {
        name: '化学发光成像仪 / 暗室曝光设备',
        category: 'consumable',
        quantity: 1,
        unit: '台',
        catalogNumber: 'SCENE-WB-IMAGER',
        searchQuery: 'chemiluminescence imager',
        note: '常备器材，确认 CCD 或胶片曝光条件。',
      },
      {
        name: '水平摇床（抗体孵育）',
        category: 'consumable',
        quantity: 1,
        unit: '台',
        catalogNumber: 'SCENE-WB-SHAKER',
        searchQuery: 'lab rocker shaker',
        note: '封闭与一抗/二抗孵育时缓慢摇动。',
      },
  ] satisfies ProcurementItem[]);

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-WB-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '单胶可跑样本', value: `${sampleCapacityPerGel} 个` },
      { label: '检测目标数', value: `${effectiveBlotCount} 个` },
      { label: '预计胶数', value: `${totalGels} 块` },
      { label: '预计膜数', value: `${totalGels} 张` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

function estimateIhcItems(
  slideCount: number,
  slidesPerBatch: number,
  targetCount: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const effectiveSlideCount = Math.max(1, slideCount);
  const effectiveSlidesPerBatch = Math.max(1, slidesPerBatch);
  const effectiveTargetCount = Math.max(1, targetCount);
  const batches = Math.max(1, Math.ceil(effectiveSlideCount / effectiveSlidesPerBatch));
  const stainRuns = batches * effectiveTargetCount;
  const controlSlides = Math.max(effectiveTargetCount * 2, batches);
  const totalSlides = effectiveSlideCount + controlSlides;

  const baseItems = ([
    {
      name: 'IHC 验证一抗（按靶标分别选型）',
      category: 'kit',
      quantity: effectiveTargetCount,
      unit: '支',
      catalogNumber: 'SCENE-IHC-PRIMARY',
      searchQuery: 'IHC antibody',
      note: `按 ${effectiveTargetCount} 个靶标估算；优先确认 IHC/IHC-P/IHC-Fr、组织图片和阳性组织。`,
    },
    {
      name: 'HRP 聚合物检测系统 / 匹配二抗',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(stainRuns / 6)),
      unit: '套',
      catalogNumber: 'SCENE-IHC-DETECTION',
      searchQuery: 'IHC detection system HRP',
      note: '需匹配一抗宿主；明场 IHC 常用 HRP-DAB，荧光体系请换荧光二抗。',
    },
    {
      name: '防脱载玻片',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(totalSlides / 72)),
      unit: '盒',
      catalogNumber: 'SCENE-IHC-SLIDES',
      searchQuery: 'adhesion microscope slides',
      note: `按样本切片和对照切片共约 ${totalSlides} 张估算，高温修复建议使用防脱片。`,
    },
    {
      name: '抗原修复液（pH6 / pH9 视抗体选择）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainRuns / 8)),
      unit: '瓶',
      catalogNumber: 'SCENE-IHC-RETRIEVAL',
      searchQuery: 'antigen retrieval buffer',
      note: 'FFPE 样本常用；弱信号或背景高时建议比较不同 pH 条件。',
    },
    {
      name: '内源性过氧化物酶封闭液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainRuns / 10)),
      unit: '瓶',
      catalogNumber: 'SCENE-IHC-PEROXIDASE',
      searchQuery: 'peroxidase blocking solution',
      note: 'HRP-DAB 体系建议纳入，减少组织内源酶背景。',
    },
    {
      name: '封闭液 / 抗体稀释液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainRuns / 8)),
      unit: '瓶',
      catalogNumber: 'SCENE-IHC-BLOCK',
      searchQuery: 'IHC blocking buffer antibody diluent',
      note: '用于降低非特异染色，建议与检测系统兼容。',
    },
    {
      name: 'PBS/TBS 洗液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainRuns / 8)),
      unit: '套',
      catalogNumber: 'SCENE-IHC-WASH',
      searchQuery: 'PBS TBS buffer',
      note: '脱蜡后洗涤、抗体孵育后洗涤和显色前后均需使用。',
    },
    {
      name: 'DAB 显色液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainRuns / 10)),
      unit: '套',
      catalogNumber: 'SCENE-IHC-DAB',
      searchQuery: 'DAB substrate',
      note: '显色时间需固定；低丰度靶点可考虑高灵敏检测系统。',
    },
    {
      name: '苏木素复染液 / 返蓝液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainRuns / 12)),
      unit: '套',
      catalogNumber: 'SCENE-IHC-HEMATOXYLIN',
      searchQuery: 'hematoxylin counterstain',
      note: '明场 IHC 常用核复染，便于组织结构判断。',
    },
    {
      name: '封片剂与盖玻片',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(totalSlides / 100)),
      unit: '套',
      catalogNumber: 'SCENE-IHC-MOUNT',
      searchQuery: 'mounting medium coverslips',
      note: '明场和荧光封片剂不同，需按检测方式选择。',
    },
    {
      name: '湿盒 / 染色缸 / 切片架',
      category: 'consumable',
      quantity: 1,
      unit: '套',
      catalogNumber: 'SCENE-IHC-HUMID',
      searchQuery: 'IHC humidified chamber slide rack',
      note: '孵育时避免切片干燥，批量染色保持加液和洗涤一致。',
    },
    {
      name: '阳性组织对照和无一抗阴性对照',
      category: 'control',
      quantity: controlSlides,
      unit: '张',
      catalogNumber: 'SCENE-IHC-CONTROL',
      searchQuery: 'IHC positive control tissue',
      note: '每个靶标建议至少保留阳性和阴性对照，便于解释弱信号和背景。',
    },
  ] satisfies ProcurementItem[]);

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-IHC-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '染色批次', value: `${batches} 批` },
      { label: '检测靶标', value: `${effectiveTargetCount} 个` },
      { label: '染色运行', value: `${stainRuns} 次` },
      { label: '对照切片', value: `${controlSlides} 张` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

function estimateImmunofluorescenceItems(
  sampleCount: number,
  samplesPerBatch: number,
  channelCount: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const effectiveSampleCount = Math.max(1, sampleCount);
  const effectiveSamplesPerBatch = Math.max(1, samplesPerBatch);
  const effectiveChannelCount = Math.max(1, channelCount);
  const batches = Math.max(1, Math.ceil(effectiveSampleCount / effectiveSamplesPerBatch));
  const stainingUnits = batches * effectiveChannelCount;
  const controlSamples = Math.max(effectiveChannelCount + 1, batches);
  const imagingSamples = effectiveSampleCount + controlSamples;

  const baseItems: ProcurementItem[] = [
    {
      name: 'IF 验证一抗（按靶标分别选型）',
      category: 'kit',
      quantity: effectiveChannelCount,
      unit: '支',
      catalogNumber: 'SCENE-IF-PRIMARY',
      searchQuery: 'immunofluorescence primary antibody',
      note: `按 ${effectiveChannelCount} 个目标通道估算；优先确认 IF/ICC 或 IF-Fr 应用和阳性图像。`,
    },
    {
      name: '荧光二抗（488/555/594/647 等）',
      category: 'kit',
      quantity: effectiveChannelCount,
      unit: '支',
      catalogNumber: 'SCENE-IF-SECONDARY',
      searchQuery: 'fluorescent secondary antibody',
      note: '需匹配一抗宿主和显微镜通道；多标实验建议交叉吸附二抗。',
    },
    {
      name: 'DAPI / 核染料',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 8)),
      unit: '瓶',
      catalogNumber: 'SCENE-IF-DAPI',
      searchQuery: 'DAPI nuclear stain',
      note: '用于核染和图像配准，注意避光保存和固定稀释比例。',
    },
    {
      name: '4% PFA 固定液或甲醇固定试剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 8)),
      unit: '瓶',
      catalogNumber: 'SCENE-IF-FIX',
      searchQuery: 'paraformaldehyde immunofluorescence',
      note: '按抗原特性选择 PFA、甲醇或丙酮固定方式。',
    },
    {
      name: '通透液（Triton X-100 / saponin）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 8)),
      unit: '瓶',
      catalogNumber: 'SCENE-IF-PERM',
      searchQuery: 'Triton X-100 saponin permeabilization',
      note: '胞内或核内靶点需要通透；膜蛋白需谨慎选择强度。',
    },
    {
      name: '封闭液 / 抗体稀释液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainingUnits / 8)),
      unit: '瓶',
      catalogNumber: 'SCENE-IF-BLOCK',
      searchQuery: 'immunofluorescence blocking buffer antibody diluent',
      note: '用于降低二抗非特异结合，建议与二抗宿主和样本类型兼容。',
    },
    {
      name: 'PBS/TBS 洗液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainingUnits / 8)),
      unit: '套',
      catalogNumber: 'SCENE-IF-WASH',
      searchQuery: 'PBS TBS buffer',
      note: '固定、通透、抗体孵育和核染后均需洗涤；多标实验建议足量准备。',
    },
    {
      name: '抗淬灭封片剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(imagingSamples / 100)),
      unit: '瓶',
      catalogNumber: 'SCENE-IF-ANTIFADE',
      searchQuery: 'antifade mounting medium',
      note: '保护荧光信号；共聚焦或长期保存建议选择抗淬灭版本。',
    },
    {
      name: '细胞爬片 / 载玻片 / 盖玻片',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(imagingSamples / 72)),
      unit: '盒',
      catalogNumber: 'SCENE-IF-COVERSLIP',
      searchQuery: 'coverslip microscope slides',
      note: `按样本和对照共约 ${imagingSamples} 个成像样本估算。`,
    },
    {
      name: '无一抗、单染和阳性对照',
      category: 'control',
      quantity: controlSamples,
      unit: '份',
      catalogNumber: 'SCENE-IF-CONTROL',
      searchQuery: 'immunofluorescence control',
      note: '用于判断二抗背景、串色、自发荧光和成像参数。',
    },
    {
      name: '避光湿盒 / 铝箔 / 染色盒',
      category: 'consumable',
      quantity: 1,
      unit: '套',
      catalogNumber: 'SCENE-IF-LIGHT-PROTECT',
      searchQuery: 'immunofluorescence humidified chamber',
      note: '二抗孵育、核染和封片前后需避光，避免荧光淬灭。',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-IF-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '染色批次', value: `${batches} 批` },
      { label: '荧光通道', value: `${effectiveChannelCount} 个` },
      { label: '染色运行', value: `${stainingUnits} 次` },
      { label: '对照样本', value: `${controlSamples} 份` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

function estimateFlowCytometryItems(
  sampleCount: number,
  samplesPerBatch: number,
  markerCount: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const effectiveSampleCount = Math.max(1, sampleCount);
  const effectiveSamplesPerBatch = Math.max(1, samplesPerBatch);
  const effectiveMarkerCount = Math.max(1, markerCount);
  const batches = Math.max(1, Math.ceil(effectiveSampleCount / effectiveSamplesPerBatch));
  const stainingTubes = effectiveSampleCount + effectiveMarkerCount + 2;
  const controlTubes = effectiveMarkerCount + 2;

  const baseItems: ProcurementItem[] = [
    {
      name: '流式验证抗体（按 marker 分别选型）',
      category: 'kit',
      quantity: effectiveMarkerCount,
      unit: '支',
      catalogNumber: 'SCENE-FLOW-ANTIBODY',
      searchQuery: 'flow cytometry antibody',
      note: `按 ${effectiveMarkerCount} 个 marker 估算；需确认 Flow/FCM 应用、克隆号和荧光素。`,
    },
    {
      name: '死活染料（Fixable viability dye 或 PI/7-AAD）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 8)),
      unit: '支',
      catalogNumber: 'SCENE-FLOW-VIABILITY',
      searchQuery: 'flow viability dye',
      note: '用于排除死细胞；固定通透实验需选择 fixable 版本。',
    },
    {
      name: 'FACS Buffer / 染色缓冲液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(stainingTubes / 40)),
      unit: '瓶',
      catalogNumber: 'SCENE-FLOW-BUFFER',
      searchQuery: 'FACS buffer',
      note: '常用 PBS + BSA/FBS + EDTA；用于染色、洗涤和重悬。',
    },
    {
      name: '流式管 / 5 mL 圆底管',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(stainingTubes / 100)),
      unit: '包',
      catalogNumber: 'SCENE-FLOW-TUBES',
      searchQuery: 'flow cytometry tubes',
      note: `按样本、单染补偿和对照共约 ${stainingTubes} 管估算。`,
    },
    {
      name: '细胞滤网（40/70 μm）',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(effectiveSampleCount / 30)),
      unit: '包',
      catalogNumber: 'SCENE-FLOW-STRAINER',
      searchQuery: 'cell strainer',
      note: '上机前过滤单细胞悬液，降低聚团和堵针风险。',
    },
    {
      name: '补偿微球 / 单染补偿材料',
      category: 'control',
      quantity: effectiveMarkerCount,
      unit: '份',
      catalogNumber: 'SCENE-FLOW-COMP',
      searchQuery: 'flow compensation beads',
      note: '每个荧光通道建议准备单染补偿，复杂 panel 尤其必要。',
    },
    {
      name: 'FMO / 同型对照材料',
      category: 'control',
      quantity: Math.max(1, Math.ceil(controlTubes / 4)),
      unit: '套',
      catalogNumber: 'SCENE-FLOW-FMO',
      searchQuery: 'FMO isotype control flow cytometry',
      note: '用于判断门控边界和非特异背景；关键 marker 优先设置 FMO。',
    },
    {
      name: 'Fc Block',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 8)),
      unit: '支',
      catalogNumber: 'SCENE-FLOW-FC-BLOCK',
      searchQuery: 'Fc Block',
      note: '免疫细胞样本建议加入，降低 Fc 受体介导的非特异结合。',
    },
    {
      name: '低吸附 EP 管和移液吸头',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(stainingTubes / 80)),
      unit: '套',
      catalogNumber: 'SCENE-FLOW-CONSUMABLE',
      searchQuery: 'low binding tubes pipette tips',
      note: '抗体分装、染色混合和洗涤过程常用。',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-FLOW-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '上机批次', value: `${batches} 批` },
      { label: 'Panel marker', value: `${effectiveMarkerCount} 个` },
      { label: '预计染色管', value: `${stainingTubes} 管` },
      { label: '对照管', value: `${controlTubes} 管` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

function estimateMolecularBiologyItems(
  sampleCount: number,
  reactionsPerBatch: number,
  targetCount: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const effectiveSampleCount = Math.max(1, sampleCount);
  const effectiveReactionsPerBatch = Math.max(1, reactionsPerBatch);
  const effectiveTargetCount = Math.max(1, targetCount);
  const batches = Math.max(1, Math.ceil((effectiveSampleCount * effectiveTargetCount) / effectiveReactionsPerBatch));
  const baseReactions = effectiveSampleCount * effectiveTargetCount;
  const controlReactions = Math.max(effectiveTargetCount * 2, batches * 2);
  const reserveReactions = Math.ceil((baseReactions + controlReactions) * 0.15);
  const totalReactions = baseReactions + controlReactions + reserveReactions;

  const usesQpcr = conditionExtras.some((item) => item.name.includes('qPCR'));
  const usesCloning = conditionExtras.some((item) => item.name.includes('感受态') || item.name.includes('限制性内切酶') || item.name.includes('连接'));
  const usesRna = conditionExtras.some((item) => item.name.includes('RNA') || item.name.includes('反转录'));

  const baseItems = ([
    {
      name: usesRna ? 'RNA 提取/纯化试剂盒' : 'DNA / PCR 产物提取纯化试剂盒',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(effectiveSampleCount / 50)),
      unit: '盒',
      catalogNumber: 'SCENE-MOL-EXTRACTION',
      searchQuery: usesRna ? 'RNA extraction kit' : 'DNA purification kit',
      note: `按 ${effectiveSampleCount} 个样本估算；RNA 项目需全程 RNase-free 操作。`,
    },
    {
      name: usesQpcr ? 'qPCR Master Mix（SYBR/Probe 按方案选择）' : 'PCR Master Mix / DNA Polymerase',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(totalReactions / 500)),
      unit: '套',
      catalogNumber: 'SCENE-MOL-PCR-MIX',
      searchQuery: usesQpcr ? 'qPCR master mix' : 'PCR master mix',
      note: `按约 ${totalReactions} 个反应估算，已包含对照和 15% 预留。`,
    },
    {
      name: '引物 / 探针（按靶标或构建分别设计）',
      category: 'reagent',
      quantity: effectiveTargetCount,
      unit: '对/套',
      catalogNumber: 'SCENE-MOL-PRIMER',
      searchQuery: 'PCR primers probes',
      note: `按 ${effectiveTargetCount} 个靶标/构建估算；qPCR 建议同时确认扩增效率和熔解曲线。`,
    },
    {
      name: 'Nuclease-free 水',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(totalReactions / 800)),
      unit: '瓶',
      catalogNumber: 'SCENE-MOL-WATER',
      searchQuery: 'nuclease free water',
      note: 'PCR/qPCR、反转录、引物稀释和阴性对照均需使用。',
    },
    {
      name: '滤芯吸头（10 / 200 / 1000 μL）',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(totalReactions / 150)),
      unit: '盒',
      catalogNumber: 'SCENE-MOL-FILTER-TIPS',
      searchQuery: 'filter pipette tips',
      note: '用于降低气溶胶污染；PCR/qPCR 建议固定专区使用。',
    },
    {
      name: usesQpcr ? 'qPCR 光学板膜 / 管条' : 'PCR 管 / 8 联管 / PCR 板',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(totalReactions / 96)),
      unit: usesQpcr ? '板/套' : '盒',
      catalogNumber: 'SCENE-MOL-PCR-PLATE',
      searchQuery: usesQpcr ? 'qPCR optical plate seal' : 'PCR tubes plate',
      note: usesQpcr ? '密封、离心和无气泡会影响 Ct 重复性。' : '需匹配 PCR 仪模块规格。',
    },
    {
      name: '琼脂糖、凝胶染料和电泳缓冲液',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(batches / 8)),
      unit: '套',
      catalogNumber: 'SCENE-MOL-GEL',
      searchQuery: 'agarose gel stain TAE TBE',
      note: '用于终点 PCR、克隆片段和纯化前后确认。',
    },
    {
      name: 'DNA 分子量标准 / Ladder',
      category: 'control',
      quantity: Math.max(1, Math.ceil(batches / 12)),
      unit: '支',
      catalogNumber: 'SCENE-MOL-LADDER',
      searchQuery: 'DNA ladder',
      note: '按片段大小选择 100 bp、1 kb 或宽范围 Marker。',
    },
    {
      name: '阳性模板、NTC 和阴性对照材料',
      category: 'control',
      quantity: Math.max(1, effectiveTargetCount),
      unit: '套',
      catalogNumber: 'SCENE-MOL-CONTROL',
      searchQuery: 'PCR control template',
      note: '用于区分模板问题、体系问题和污染问题。',
    },
    {
      name: '反转录试剂',
      category: 'reagent',
      quantity: usesRna ? Math.max(1, Math.ceil(effectiveSampleCount / 50)) : 0,
      unit: '套',
      catalogNumber: 'SCENE-MOL-RT',
      searchQuery: 'reverse transcription kit',
      note: 'RNA/qRT-PCR 项目必备，建议统一 RNA 输入量和反转录批次。',
    },
    {
      name: 'PCR 产物纯化 / 胶回收试剂盒',
      category: 'kit',
      quantity: usesCloning ? Math.max(1, Math.ceil(baseReactions / 50)) : Math.max(1, Math.ceil(batches / 12)),
      unit: '盒',
      catalogNumber: 'SCENE-MOL-CLEANUP',
      searchQuery: 'PCR cleanup gel extraction kit',
      note: usesCloning ? '克隆或测序前建议纯化片段，去除引物、酶和小片段。' : '用于必要的条带回收或测序前清理。',
    },
    {
      name: '限制性内切酶 / 连接或无缝组装试剂',
      category: 'reagent',
      quantity: usesCloning ? Math.max(1, effectiveTargetCount) : 0,
      unit: '套',
      catalogNumber: 'SCENE-MOL-CLONING',
      searchQuery: 'restriction enzyme ligase Gibson assembly',
      note: '按载体图谱、插入片段和构建路线选择酶切连接或无缝组装。',
    },
    {
      name: '感受态细胞和质粒小提试剂盒',
      category: 'kit',
      quantity: usesCloning ? Math.max(1, Math.ceil(effectiveTargetCount / 5)) : 0,
      unit: '套',
      catalogNumber: 'SCENE-MOL-COMPETENT',
      searchQuery: 'competent cells plasmid miniprep kit',
      note: '用于转化、筛选、挑克隆和后续测序验证。',
    },
  ] satisfies ProcurementItem[]).filter((item) => item.quantity > 0);

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-MOL-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '实验批次', value: `${batches} 批` },
      { label: '检测靶标', value: `${effectiveTargetCount} 个` },
      { label: '基础反应', value: `${baseReactions} 个` },
      { label: '总预估反应', value: `${totalReactions} 个` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

function estimateSmallAnimalImagingItems(
  animalCount: number,
  animalsPerBatch: number,
  probeCount: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const batches = Math.max(1, Math.ceil(animalCount / Math.max(1, animalsPerBatch)));
  const effectiveProbeCount = Math.max(1, probeCount);
  const imagingRuns = batches * effectiveProbeCount;

  const baseItems = ([
    {
      name: '活体成像底物、探针或造影剂',
      category: 'reagent',
      quantity: effectiveProbeCount,
      unit: '种',
      catalogNumber: 'SCENE-ANIMAL-PROBE',
      searchQuery: 'animal imaging probe luciferin contrast agent',
      note: `按 ${effectiveProbeCount} 个探针或成像模态准备，需记录剂量、批次和采集窗口。`,
    },
    {
      name: '小动物麻醉材料',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(imagingRuns / 6)),
      unit: '套',
      catalogNumber: 'SCENE-ANIMAL-ANESTHESIA',
      searchQuery: 'animal anesthesia',
      note: '包含诱导、维持、废气处理或替代麻醉材料；按设备和伦理要求确认。',
    },
    {
      name: '保温垫、体温探头或保温仓',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(animalsPerBatch / 5)),
      unit: '套',
      catalogNumber: 'SCENE-ANIMAL-WARMING',
      searchQuery: 'animal warming pad temperature probe',
      note: '维持采集期间体温稳定，降低信号和复苏波动。',
    },
    {
      name: '注射器、胰岛素针和给药耗材',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(animalCount * effectiveProbeCount / 50)),
      unit: '盒',
      catalogNumber: 'SCENE-ANIMAL-INJECTION',
      searchQuery: 'insulin syringe gavage needle animal',
      note: '按腹腔、皮下、尾静脉或灌胃路线选择规格，并预留操作损耗。',
    },
    {
      name: '动物固定器和体位辅助材料',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(animalsPerBatch / 4)),
      unit: '套',
      catalogNumber: 'SCENE-ANIMAL-HOLDER',
      searchQuery: 'animal holder restrainer imaging',
      note: '保证体位和 ROI 可比，适配动物体型和成像设备。',
    },
    {
      name: '脱毛、皮肤清洁和眼膏',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(animalCount / 20)),
      unit: '套',
      catalogNumber: 'SCENE-ANIMAL-PREP',
      searchQuery: 'animal depilatory eye ointment',
      note: '体表荧光或长时间麻醉建议准备，降低背景并保护角膜。',
    },
    {
      name: 'PBS 或无菌生理盐水',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(animalCount / 30)),
      unit: '瓶',
      catalogNumber: 'SCENE-ANIMAL-PBS',
      searchQuery: 'PBS sterile saline',
      note: '用于稀释、冲洗、给药前后处理或离体器官成像准备。',
    },
    {
      name: '离体器官取材与成像耗材',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(animalCount / 24)),
      unit: '套',
      catalogNumber: 'SCENE-ANIMAL-EXVIVO',
      searchQuery: 'dissection tools sterile petri dish',
      note: '用于终点组织取材、离体器官成像和后续组织学验证。',
    },
    {
      name: 'ROI、背景扣除和采集参数记录表',
      category: 'control',
      quantity: 1,
      unit: '份',
      catalogNumber: 'SCENE-ANIMAL-ROI',
      searchQuery: 'image analysis ROI template',
      note: '统一 ROI、曝光或扫描参数、背景扣除、软件版本和原始数据编号。',
    },
  ] satisfies ProcurementItem[]).filter((item) => item.quantity > 0);

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-ANIMAL-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '动物数量', value: `${animalCount} 只` },
      { label: '成像批次', value: `${batches} 批` },
      { label: '探针或模态', value: `${effectiveProbeCount} 个` },
      { label: '预估采集轮次', value: `${imagingRuns} 轮` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export function estimateProteomicsMassSpecItems(
  sampleCount: number,
  samplesPerBatch: number,
  validationTargets: number,
  conditionExtras: PrepItem[],
): {
  metrics: Array<{ label: string; value: string }>;
  items: ProcurementItem[];
} {
  const effectiveSamples = Math.max(1, sampleCount);
  const batches = Math.max(1, Math.ceil(effectiveSamples / Math.max(1, samplesPerBatch)));
  const effectiveTargets = Math.max(1, validationTargets);
  const estimatedTipsBoxes = Math.max(1, Math.ceil((effectiveSamples * 12) / 96));

  const baseItems: ProcurementItem[] = [
    {
      name: '蛋白裂解液与蛋白酶抑制剂鸡尾酒',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 24)),
      unit: '套',
      catalogNumber: 'SCENE-PROT-LYSIS',
      searchQuery: 'protein lysis buffer protease inhibitor',
      note: `按 ${effectiveSamples} 个样本估算，兼容尿素/SDS/SDC 提取并防止蛋白降解。`,
    },
    {
      name: 'BCA 蛋白定量试剂盒',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 40)),
      unit: '盒',
      catalogNumber: 'SCENE-PROT-BCA',
      searchQuery: 'BCA protein assay kit',
      note: '确保各样本进入还原烷基化与酶解环节的上样蛋白量一致。',
    },
    {
      name: 'DTT / TCEP 还原剂与 IAA / CAA 烷基化试剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 30)),
      unit: '套',
      catalogNumber: 'SCENE-PROT-REDUCE',
      searchQuery: 'DTT iodoacetamide',
      note: '烷基化反应需避光进行，现配现用避免巯基副反应。',
    },
    {
      name: '测序级胰蛋白酶（Trypsin / Lys-C）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 16)),
      unit: '支',
      catalogNumber: 'SCENE-PROT-TRYPSIN',
      searchQuery: 'sequencing grade trypsin',
      note: '按酶:蛋白 ≈ 1:50 估算，分批解冻避免反复冻融失活。',
    },
    {
      name: 'C18 固相萃取除盐柱 / StageTip',
      category: 'consumable',
      quantity: effectiveSamples + batches * 2,
      unit: '支',
      catalogNumber: 'SCENE-PROT-C18',
      searchQuery: 'C18 desalting column',
      note: '含 QC 空白与备用除盐柱，有效去除盐离子与去污剂。',
    },
    {
      name: '低蛋白吸附离心管与 LC-MS 级溶剂（水/乙腈/甲酸）',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 20)),
      unit: '套',
      catalogNumber: 'SCENE-PROT-SOLVENT',
      searchQuery: 'low binding tube LC-MS acetonitrile',
      note: '减少疏水肽段挂壁损耗与质谱背景离子干扰。',
    },
    {
      name: '低吸附无菌吸头（滤芯规格）',
      category: 'consumable',
      quantity: estimatedTipsBoxes,
      unit: '盒',
      catalogNumber: 'SCENE-PROT-TIPS',
      searchQuery: 'low retention pipette tips',
      note: '覆盖裂解定量、缓冲置换、酶解加样及除盐洗涤全程操作。',
    },
    {
      name: '候选靶点正交验证抗体预留（WB / PRM 参考）',
      category: 'control',
      quantity: effectiveTargets,
      unit: '个',
      catalogNumber: 'SCENE-PROT-VALIDATE',
      searchQuery: 'primary antibody western blot',
      note: `预估 ${effectiveTargets} 个关键差异蛋白用于下游独立队列正交验证。`,
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-PROT-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
    }));

  return {
    metrics: [
      { label: '处理样本数', value: `${effectiveSamples} 个` },
      { label: '酶解批次', value: `${batches} 批` },
      { label: '除盐柱（含备用）', value: `${effectiveSamples + batches * 2} 支` },
      { label: '待验证靶标', value: `${effectiveTargets} 个` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export function estimateViralDeliveryItems(
  prepCount: number,
  prepsPerBatch: number,
  constructCount: number,
  conditionExtras: PrepItem[],
): PrepEstimateResult {
  const effectivePreps = Math.max(1, prepCount);
  const batches = Math.max(1, Math.ceil(effectivePreps / Math.max(1, prepsPerBatch)));
  const effectiveConstructs = Math.max(1, constructCount);
  const ultrafilterCount = effectivePreps + batches;
  const qpcrReactions = effectivePreps * 6 + effectiveConstructs * 12;

  const baseItems: ProcurementItem[] = [
    {
      name: '转染试剂 / LNP 递送核心试剂',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(effectivePreps / 4)),
      unit: '套',
      catalogNumber: 'SCENE-VIRAL-TRANSFECTION',
      searchQuery: 'transfection reagent PEI LNP',
      note: `按 ${effectivePreps} 批/份制备与 ${effectiveConstructs} 个构建估算，建议预留比例优化余量。`,
      productHref: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=transfection',
    },
    {
      name: '无内毒素质粒提取试剂盒',
      category: 'kit',
      quantity: Math.max(1, Math.ceil((effectiveConstructs * 3) / 10)),
      unit: '盒',
      catalogNumber: 'SCENE-VIRAL-PLASMID-KIT',
      searchQuery: 'endotoxin free plasmid maxiprep',
      note: '三质粒包装或 IVT 模板建议选用低内毒素规格以提升滴度与细胞存活。',
      productHref: '/products/catalog?cat=分子生物学&sub=核酸纯化&keyword=plasmid%20maxiprep',
    },
    {
      name: '碘克沙醇梯度离心液（纯化介质）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectivePreps / 6)),
      unit: '瓶',
      catalogNumber: 'SCENE-VIRAL-IODIXANOL',
      searchQuery: 'iodixanol',
      note: '用于 rAAV 密度梯度分离完整颗粒与空壳；非梯度路线可按需调整。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=iodixanol',
    },
    {
      name: '超滤浓缩离心管（100 kDa MWCO）',
      category: 'consumable',
      quantity: ultrafilterCount,
      unit: '支',
      catalogNumber: 'SCENE-VIRAL-ULTRAFILTER',
      searchQuery: 'centrifugal filter 100 kDa',
      note: `含 ${batches} 支备用管，覆盖病毒浓缩或 LNP 缓冲液置换。`,
      productHref: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=centrifugal%20filter',
    },
    {
      name: 'Benzonase 全能核酸酶',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectivePreps / 8)),
      unit: '支',
      catalogNumber: 'SCENE-VIRAL-NUCLEASE',
      searchQuery: 'Benzonase nuclease',
      note: '用于消化游离宿主核酸与残留质粒 DNA，降低收获液黏度。',
      productHref: '/products/catalog?cat=分子生物学&sub=修饰酶&keyword=Benzonase',
    },
    {
      name: 'Opti-MEM / 病毒包装专用培养基',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectivePreps / 3)),
      unit: '瓶',
      catalogNumber: 'SCENE-VIRAL-MEDIA',
      searchQuery: 'Opti-MEM cell culture medium',
      note: '用于转染复合物配制与换液维护，降低血清干扰。',
      productHref: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=Opti-MEM',
    },
    {
      name: 'qPCR 滴度定量 Master Mix 与标准品',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(qpcrReactions / 200)),
      unit: '套',
      catalogNumber: 'SCENE-VIRAL-QPCR',
      searchQuery: 'qPCR master mix',
      note: `按约 ${qpcrReactions} 个滴度检测反应（含梯度标准曲线与复孔）估算。`,
      productHref: '/products/catalog?cat=分子生物学&sub=PCR试剂&keyword=qPCR',
    },
    {
      name: '柠檬酸包封缓冲液 / PBS 置换缓冲体系',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectivePreps / 4)),
      unit: '瓶',
      catalogNumber: 'SCENE-VIRAL-LNP-BUFFER',
      searchQuery: 'citrate buffer PBS',
      note: '支持低 pH 包封与中性置换，建议提前除菌过滤并核验 pH。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=citrate%20buffer',
    },
    {
      name: '低蛋白吸附冻存管与超离管耗材',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil((effectivePreps * 12) / 50)),
      unit: '包',
      catalogNumber: 'SCENE-VIRAL-TUBES',
      searchQuery: 'low binding cryovial tubes',
      note: '建议小体积单次分装冻存，避免反复冻融影响活性与滴度。',
      productHref: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=cryovial',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-VIRAL-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
      ...(extra.productHref ?? extra.href ? { productHref: extra.productHref ?? extra.href } : {}),
    }));

  return {
    metrics: [
      { label: '制备批次', value: `${batches} 批` },
      { label: '目标构建数', value: `${effectiveConstructs} 个` },
      { label: '预估超滤耗材', value: `${ultrafilterCount} 支` },
      { label: '滴度测定反应', value: `${qpcrReactions} 个` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export function estimateProteinBiophysicsItems(
  sampleCount: number,
  samplesPerBatch: number,
  targetCount: number,
  conditionExtras: PrepItem[],
): PrepEstimateResult {
  const effectiveSamples = Math.max(1, sampleCount);
  const batches = Math.max(1, Math.ceil(effectiveSamples / Math.max(1, samplesPerBatch)));
  const effectiveTargets = Math.max(1, targetCount);
  const plateCount = Math.max(1, Math.ceil((effectiveSamples * effectiveTargets) / 24));

  const baseItems: ProcurementItem[] = [
    {
      name: '重组靶蛋白 / 融合标签蛋白',
      category: 'kit',
      quantity: effectiveTargets,
      unit: '支',
      catalogNumber: 'SCENE-BIOPHYS-RECOMB-PROT',
      searchQuery: 'recombinant protein',
      note: `按 ${effectiveTargets} 个靶标/对照蛋白估算；上机前建议确认纯度与无聚集状态。`,
      productHref: '/products/catalog?cat=蛋白和细胞系&sub=重组蛋白&keyword=recombinant%20protein',
    },
    {
      name: 'Ni-NTA / 亲和纯化层析填料与空柱',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(effectiveTargets / 2)),
      unit: '套',
      catalogNumber: 'SCENE-BIOPHYS-NINTA-RESIN',
      searchQuery: 'Ni-NTA affinity column',
      note: '适用于 His/GST/Flag 标签重组蛋白富集及阶段性换柱避免交叉污染。',
      productHref: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=Ni-NTA',
    },
    {
      name: '蛋白酶体抑制剂 / 工具化合物对照（MG132 等）',
      category: 'control',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '支',
      catalogNumber: 'SCENE-BIOPHYS-INHIBITOR',
      searchQuery: 'MG132 proteasome inhibitor',
      note: '用于 PROTAC / 分子胶降解机制验证与竞争阻断回补对照。',
      productHref: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=MG132',
    },
    {
      name: '标签抗体与内源靶蛋白验证一抗',
      category: 'kit',
      quantity: effectiveTargets,
      unit: '支',
      catalogNumber: 'SCENE-BIOPHYS-TAG-AB',
      searchQuery: 'tag antibody',
      note: '配合 WB/CETSA 定量验证重组表达、纯化回收率与靶标降解曲线。',
      productHref: '/products/catalog?cat=一抗&sub=标签抗体&keyword=tag%20antibody',
    },
    {
      name: 'SPR / BLI 低表面活性剂运行缓冲液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 12)),
      unit: '瓶',
      catalogNumber: 'SCENE-BIOPHYS-SPR-BUFFER',
      searchQuery: 'HBS buffer PBS-P',
      note: '推荐 0.22 μm 过滤并脱气处理，减少传感通道漂移与气泡干扰。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=HBS%20buffer',
    },
    {
      name: '温和蛋白裂解液与蛋白酶抑制剂鸡尾酒',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 24)),
      unit: '套',
      catalogNumber: 'SCENE-BIOPHYS-LYSIS',
      searchQuery: 'protein lysis buffer protease inhibitor',
      note: '适用于靶向降解细胞处理终点回收或 CETSA 热稳定性裂解。',
      productHref: '/products/catalog?cat=蛋白和细胞系&sub=裂解液&keyword=lysis%20buffer',
    },
    {
      name: '超滤浓缩管与针头过滤耗材',
      category: 'consumable',
      quantity: Math.max(2, effectiveTargets * 2),
      unit: '支',
      catalogNumber: 'SCENE-BIOPHYS-CENTRIFUGE-FILTER',
      searchQuery: 'centrifugal filter',
      note: '用于纯化后浓缩、脱盐缓冲置换及去除微量聚集蛋白颗粒。',
      productHref: '/products/catalog?cat=合成材料&sub=过滤与分离耗材&keyword=centrifugal%20filter',
    },
    {
      name: '高纯度 BSA 封闭与载体蛋白',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 3)),
      unit: '瓶',
      catalogNumber: 'SCENE-BIOPHYS-BSA',
      searchQuery: 'BSA bovine serum albumin',
      note: '作为运行缓冲液载体或封闭剂，降低低浓度样本管壁吸附。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=BSA',
    },
    {
      name: '96 / 384 孔低吸附光学微孔板',
      category: 'consumable',
      quantity: plateCount,
      unit: '块',
      catalogNumber: 'SCENE-BIOPHYS-MICROPLATE',
      searchQuery: 'microplate low binding',
      note: `按 ${effectiveSamples} 个梯度/样本及 ${effectiveTargets} 个靶标组合估算。`,
      productHref: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=microplate',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-BIOPHYS-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
      ...(extra.productHref ?? extra.href ? { productHref: extra.productHref ?? extra.href } : {}),
    }));

  return {
    metrics: [
      { label: '样本/梯度数', value: `${effectiveSamples} 个` },
      { label: '检测批次', value: `${batches} 批` },
      { label: '靶标/配体数', value: `${effectiveTargets} 个` },
      { label: '预估微孔板', value: `${plateCount} 块` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export function estimateCellMetabolismItems(
  sampleCount: number,
  samplesPerBatch: number,
  targetCount: number,
  conditionExtras: PrepItem[],
): PrepEstimateResult {
  const effectiveSamples = Math.max(1, sampleCount);
  const batches = Math.max(1, Math.ceil(effectiveSamples / Math.max(1, samplesPerBatch)));
  const effectiveTargets = Math.max(1, targetCount);
  const plateCount = Math.max(1, Math.ceil((effectiveSamples * 3) / 60));

  const baseItems: ProcurementItem[] = [
    {
      name: '活性氧（ROS）/ 线粒体超氧化物检测试剂盒',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 48)),
      unit: '盒',
      catalogNumber: 'SCENE-METAB-ROS-KIT',
      searchQuery: 'ROS assay kit',
      note: `按 ${effectiveSamples} 个样本/处理组估算；建议同步留出空白与阳性刺激孔。`,
      productHref: '/products/catalog?cat=生化和细胞检测试剂盒&sub=细胞健康检测试剂盒&keyword=ROS',
    },
    {
      name: '脂质过氧化（MDA / C11-BODIPY）与 GSH 检测试剂盒',
      category: 'kit',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 48)),
      unit: '盒',
      catalogNumber: 'SCENE-METAB-FERRO-KIT',
      searchQuery: 'lipid peroxidation assay kit',
      note: '用于铁死亡表型确认与抗氧化防御体系评估。',
      productHref: '/products/catalog?cat=生化和细胞检测试剂盒&sub=代谢检测试剂盒&keyword=lipid%20peroxidation',
    },
    {
      name: '线粒体膜电位与定位探针（JC-1 / MitoTracker）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '套',
      catalogNumber: 'SCENE-METAB-MITO-PROBE',
      searchQuery: 'MitoTracker JC-1',
      note: '注意全程避光孵育，并在固定染色前按探针说明书核实兼容性。',
      productHref: '/products/catalog?cat=化学试剂&sub=分子探针&keyword=MitoTracker',
    },
    {
      name: '自噬与死亡通路验证一抗（LC3B / p62 / GPX4）',
      category: 'kit',
      quantity: effectiveTargets,
      unit: '支',
      catalogNumber: 'SCENE-METAB-AUTOPHAGY-AB',
      searchQuery: 'LC3B antibody',
      note: `按 ${effectiveTargets} 个关注通路指标预估，建议搭配内参蛋白定量对照。`,
      productHref: '/products/catalog?cat=一抗&sub=细胞凋亡&keyword=LC3B',
    },
    {
      name: '通路诱导剂与特异抑制剂对照（Erastin / Fer-1 / 氯喹）',
      category: 'control',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '套',
      catalogNumber: 'SCENE-METAB-INHIBITOR',
      searchQuery: 'Ferrostatin Erastin chloroquine',
      note: '通过特异抑制剂回补或阻断对照区分死亡与代谢表型机制。',
      productHref: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=Ferrostatin',
    },
    {
      name: 'CCK-8 / ATP 细胞活力归一化检测试剂盒',
      category: 'control',
      quantity: Math.max(1, Math.ceil(plateCount / 2)),
      unit: '盒',
      catalogNumber: 'SCENE-METAB-CCK8',
      searchQuery: 'CCK-8 cell viability',
      note: '用于校正不同药物处理造成的细胞数量波动。',
      productHref: '/products/catalog?cat=生化和细胞检测试剂盒&sub=细胞健康检测试剂盒&keyword=CCK-8',
    },
    {
      name: '无酚红 HBSS / 无糖检测缓冲液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(plateCount / 2)),
      unit: '瓶',
      catalogNumber: 'SCENE-METAB-HBSS',
      searchQuery: 'HBSS phenol red free',
      note: '降低荧光读数自发背景，并支持能量底物依赖实验。',
      productHref: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=HBSS',
    },
    {
      name: '黑色透明底 96 孔光学板 / 培养板',
      category: 'consumable',
      quantity: plateCount,
      unit: '块',
      catalogNumber: 'SCENE-METAB-PLATE',
      searchQuery: 'black 96 well plate',
      note: `按每组三复孔估算约需 ${plateCount} 块微孔板，并可减少孔间光串扰。`,
      productHref: '/products/catalog?cat=合成材料&sub=微孔板与反应板&keyword=96%20well%20plate',
    },
    {
      name: '完全培养基与代谢测定专用补充剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '瓶',
      catalogNumber: 'SCENE-METAB-MEDIA',
      searchQuery: 'cell culture medium',
      note: '实验前统一预温平衡并避免使用过期含酚红陈旧培养基。',
      productHref: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=cell%20culture%20medium',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-METAB-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
      ...(extra.productHref ?? extra.href ? { productHref: extra.productHref ?? extra.href } : {}),
    }));

  return {
    metrics: [
      { label: '样本/处理组', value: `${effectiveSamples} 个` },
      { label: '检测批次', value: `${batches} 批` },
      { label: '指标/通路数', value: `${effectiveTargets} 个` },
      { label: '预计微孔板', value: `${plateCount} 块` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export function estimateNeuroscienceModelItems(
  sampleCount: number,
  samplesPerBatch: number,
  markerCount: number,
  conditionExtras: PrepItem[],
): PrepEstimateResult {
  const effectiveSamples = Math.max(1, sampleCount);
  const batches = Math.max(1, Math.ceil(effectiveSamples / Math.max(1, samplesPerBatch)));
  const effectiveMarkers = Math.max(1, markerCount);
  const slideBoxes = Math.max(1, Math.ceil((effectiveSamples * 2) / 50));

  const baseItems: ProcurementItem[] = [
    {
      name: '神经与胶质标志物一抗（NeuN / GFAP / Iba1 / MAP2）',
      category: 'kit',
      quantity: effectiveMarkers,
      unit: '支',
      catalogNumber: 'SCENE-NEURO-AB',
      searchQuery: 'NeuN GFAP Iba1 antibody',
      note: `按 ${effectiveMarkers} 个标志物估算；多重染色前需核对宿主来源避免冲突。`,
      productHref: '/products/catalog?cat=一抗&sub=IHC和成像抗体&keyword=NeuN',
    },
    {
      name: '神经元基础培养基与 B27/N2 无血清添加剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 12)),
      unit: '套',
      catalogNumber: 'SCENE-NEURO-MEDIA',
      searchQuery: 'Neurobasal B27',
      note: '维持原代神经细胞生长及突触成熟，建议分装避光保存添加剂。',
      productHref: '/products/catalog?cat=细胞生物学&sub=细胞培养试剂&keyword=Neurobasal',
    },
    {
      name: '神经营养因子（BDNF / GDNF / NGF）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '支',
      catalogNumber: 'SCENE-NEURO-FACTOR',
      searchQuery: 'BDNF GDNF',
      note: '原代培养早期促进轴突延伸并提高细胞长期存活率。',
      productHref: '/products/catalog?cat=蛋白和细胞系&sub=细胞因子&keyword=BDNF',
    },
    {
      name: 'ACSF 人工脑脊液基础盐类与 HEPES 缓冲剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '套',
      catalogNumber: 'SCENE-NEURO-ACSF-SALTS',
      searchQuery: 'HEPES buffer salts',
      note: '脑切片维护与膜片钳记录前请核验渗透压与混合气充氧平衡。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=HEPES',
    },
    {
      name: '4% PFA 多聚甲醛组织固定液',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 16)),
      unit: '瓶',
      catalogNumber: 'SCENE-NEURO-PFA',
      searchQuery: 'paraformaldehyde',
      note: '适用于脑组织灌注固定、原代细胞爬片固定及斑马鱼胚胎固定。',
      productHref: '/products/catalog?cat=样本制备和检测试剂盒&sub=IHC和成像试剂&keyword=paraformaldehyde',
    },
    {
      name: '交叉吸附 Alexa Fluor 荧光二抗',
      category: 'kit',
      quantity: effectiveMarkers,
      unit: '支',
      catalogNumber: 'SCENE-NEURO-FLUOR-SEC',
      searchQuery: 'Alexa Fluor secondary antibody',
      note: '按检测通道一一匹配并避光分装，降低多色交叉吸附背景。',
      productHref: '/products/catalog?cat=二抗&sub=Alexa%20Fluor偶联二抗&keyword=Alexa%20Fluor',
    },
    {
      name: '包被级共聚焦培养皿 / 细胞爬片',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 12)),
      unit: '盒',
      catalogNumber: 'SCENE-NEURO-DISH',
      searchQuery: 'coverslip culture dish',
      note: '神经元贴壁与高倍显微成像常用载体，使用前确认包被完整性。',
      productHref: '/products/catalog?cat=合成材料&sub=细胞培养器皿&keyword=coverslip',
    },
    {
      name: '离子通道 / 受体调控小分子对照',
      category: 'control',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '支',
      catalogNumber: 'SCENE-NEURO-INHIBITOR',
      searchQuery: 'receptor antagonist ion channel',
      note: '用于电生理电流分离验证或通路药理学干预对照。',
      productHref: '/products/catalog?cat=分子生物学&sub=小分子化合物&keyword=receptor%20antagonist',
    },
    {
      name: '防脱载玻片与免疫组化笔耗材',
      category: 'consumable',
      quantity: slideBoxes,
      unit: '盒',
      catalogNumber: 'SCENE-NEURO-SLIDES',
      searchQuery: 'adhesion microscope slides',
      note: `按 ${effectiveSamples} 份样本双切片备份估算，防止反复洗涤脱片。`,
      productHref: '/products/catalog?cat=合成材料&sub=显微镜与成像耗材&keyword=adhesion%20slides',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-NEURO-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
      ...(extra.productHref ?? extra.href ? { productHref: extra.productHref ?? extra.href } : {}),
    }));

  return {
    metrics: [
      { label: '样本/动物数', value: `${effectiveSamples} 份` },
      { label: '实验批次', value: `${batches} 批` },
      { label: '检测标志物', value: `${effectiveMarkers} 个` },
      { label: '预估载玻片盒', value: `${slideBoxes} 盒` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export function estimatePlantBiologyItems(
  sampleCount: number,
  samplesPerBatch: number,
  targetCount: number,
  conditionExtras: PrepItem[],
): PrepEstimateResult {
  const effectiveSamples = Math.max(1, sampleCount);
  const batches = Math.max(1, Math.ceil(effectiveSamples / Math.max(1, samplesPerBatch)));
  const effectiveTargets = Math.max(1, targetCount);
  const extractKits = Math.max(1, Math.ceil(effectiveSamples / 50));

  const baseItems: ProcurementItem[] = [
    {
      name: '纤维素酶 / 离析酶原生质体酶解组合',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '套',
      catalogNumber: 'SCENE-PLANT-ENZYME',
      searchQuery: 'cellulase macerozyme',
      note: '适用于叶片原生质体制备；建议按物种嫩度摸索酶解时间与渗透压。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=cellulase',
    },
    {
      name: 'CTAB 植物基因组 DNA 提取缓冲液',
      category: 'reagent',
      quantity: extractKits,
      unit: '瓶',
      catalogNumber: 'SCENE-PLANT-CTAB',
      searchQuery: 'CTAB plant DNA',
      note: `按 ${effectiveSamples} 份植株样本估算，有效去除多糖多酚干扰。`,
      productHref: '/products/catalog?cat=分子生物学&sub=核酸纯化&keyword=CTAB',
    },
    {
      name: '植物筛选与农杆菌抑菌抗生素（Kan / Hyg / Rif）',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(effectiveTargets / 2)),
      unit: '支',
      catalogNumber: 'SCENE-PLANT-ANTIBIOTIC',
      searchQuery: 'kanamycin hygromycin',
      note: '按载体抗性标记配制储备液，建议避光冷冻分装。',
      productHref: '/products/catalog?cat=化学试剂&sub=实验用药品&keyword=kanamycin',
    },
    {
      name: '植物激素与生长调节剂（IAA / ABA / 6-BA）',
      category: 'control',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '支',
      catalogNumber: 'SCENE-PLANT-HORMONE',
      searchQuery: 'auxin ABA cytokinin',
      note: '用于组织培养诱导或非生物胁迫生理响应实验对照。',
      productHref: '/products/catalog?cat=化学试剂&sub=标准品&keyword=auxin',
    },
    {
      name: 'PEG 4000 / 甘露醇渗透稳定转换试剂',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil(batches / 2)),
      unit: '瓶',
      catalogNumber: 'SCENE-PLANT-PEG',
      searchQuery: 'PEG 4000 mannitol',
      note: '原生质体转化核心介质，建议现配现用并控制 pH 稳定。',
      productHref: '/products/catalog?cat=化学试剂&sub=常规化学试剂&keyword=PEG%204000',
    },
    {
      name: '植物耐抑制 PCR Master Mix 与分型酶',
      category: 'reagent',
      quantity: Math.max(1, Math.ceil((effectiveSamples * effectiveTargets) / 100)),
      unit: '套',
      catalogNumber: 'SCENE-PLANT-PCR',
      searchQuery: 'PCR master mix',
      note: '支持转基因阳性筛选与多株系基因型快速扩增鉴定。',
      productHref: '/products/catalog?cat=分子生物学&sub=PCR试剂&keyword=PCR%20master%20mix',
    },
    {
      name: '植物蛋白标签抗体（GFP / Flag / HA / Myc）',
      category: 'kit',
      quantity: effectiveTargets,
      unit: '支',
      catalogNumber: 'SCENE-PLANT-TAG-AB',
      searchQuery: 'GFP Flag HA antibody',
      note: `按 ${effectiveTargets} 个融合构建估算，用于验证瞬时表达与 BiFC 互作蛋白。`,
      productHref: '/products/catalog?cat=一抗&sub=标签抗体&keyword=GFP%20antibody',
    },
    {
      name: '多糖多酚植物总 RNA 提取试剂盒',
      category: 'kit',
      quantity: extractKits,
      unit: '盒',
      catalogNumber: 'SCENE-PLANT-RNA-KIT',
      searchQuery: 'plant RNA extraction kit',
      note: '适合富含次生代谢物组织提取高质量 RNA 用于 qRT-PCR 验证。',
      productHref: '/products/catalog?cat=分子生物学&sub=核酸纯化&keyword=plant%20RNA',
    },
    {
      name: '研磨离心管与无菌提取耗材',
      category: 'consumable',
      quantity: Math.max(1, Math.ceil(effectiveSamples / 25)),
      unit: '包',
      catalogNumber: 'SCENE-PLANT-TUBES',
      searchQuery: 'centrifuge tubes',
      note: '兼容液氮速冻与机械珠磨匀浆，防止离心破裂渗漏。',
      productHref: '/products/catalog?cat=合成材料&sub=管类与样本储存&keyword=centrifuge%20tube',
    },
  ];

  const extraItems: ProcurementItem[] = conditionExtras
    .filter((extra) => extra.name.trim().length > 0)
    .map((extra, i) => ({
      name: extra.name,
      category: extra.category,
      quantity: 1,
      unit: '套',
      catalogNumber: `SCENE-PLANT-COND-${i}`,
      searchQuery: extra.name,
      note: extra.reason,
      ...(extra.productHref ?? extra.href ? { productHref: extra.productHref ?? extra.href } : {}),
    }));

  return {
    metrics: [
      { label: '植株/样本数', value: `${effectiveSamples} 份` },
      { label: '处理批次', value: `${batches} 批` },
      { label: '构建/基因数', value: `${effectiveTargets} 个` },
      { label: '预估提取试剂盒', value: `${extractKits} 盒` },
    ],
    items: [...baseItems, ...extraItems],
  };
}

export const scenePrepConfigs: Record<string, PrepConfig> = Object.fromEntries(
  Object.entries(configs).map(([slug, config]) => [slug, enrichConfig(config)]),
);

export const SCENE_PREP_CONFIG_SLUGS = Object.keys(scenePrepConfigs);

export function getScenePrepConfig(sceneSlug: string): PrepConfig {
  return scenePrepConfigs[sceneSlug] ?? scenePrepConfigs['western-blot'];
}

export function getSceneDefaultSampleCount(sceneSlug: string): number {
  if (sceneSlug === 'elisa' || sceneSlug === 'elispot-fluorospot') return 30;
  if (
    sceneSlug === 'small-animal-imaging' ||
    sceneSlug === 'ihc' ||
    sceneSlug === 'spatial-biology' ||
    sceneSlug === 'protein-biophysics-tpd' ||
    sceneSlug === 'neuroscience-model-organisms'
  ) {
    return 12;
  }
  if (
    sceneSlug === 'immunofluorescence' ||
    sceneSlug === 'flow-cytometry' ||
    sceneSlug === 'magnetic-cell-separation' ||
    sceneSlug === 'single-cell-omics' ||
    sceneSlug === 'organoid-3d-culture' ||
    sceneSlug === 'crispr-gene-editing' ||
    sceneSlug === 'extracellular-vesicles' ||
    sceneSlug === 'proteomics-mass-spec' ||
    sceneSlug === 'molecular-biology' ||
    sceneSlug === 'cell-metabolism-death' ||
    sceneSlug === 'plant-biology'
  ) {
    return 24;
  }
  return 8;
}

function buildFallbackCatalogHref(item: ProcurementItem): string {
  if (item.productHref) return item.productHref;
  const params = new URLSearchParams();
  if (item.swapCategory) params.set('cat', item.swapCategory);
  if (item.swapSubcategory) params.set('sub', item.swapSubcategory);
  if (item.searchQuery.trim()) params.set('keyword', item.searchQuery.trim());
  const qs = params.toString();
  return qs ? `/products/catalog?${qs}` : '/products/catalog';
}

function enrichProcurementItems(
  items: ProcurementItem[],
  config: PrepConfig,
  conditionExtras: PrepItem[],
): ProcurementItem[] {
  const hrefByName = new Map<string, string>();
  for (const base of config.baseItems) {
    const href = base.productHref ?? base.href;
    if (href) hrefByName.set(base.name.trim(), href);
  }
  for (const extra of conditionExtras) {
    const href = extra.productHref ?? extra.href;
    if (href) hrefByName.set(extra.name.trim(), href);
  }

  return items.map((item) => {
    const matchedHref =
      item.productHref ??
      hrefByName.get(item.name.trim()) ??
      config.baseItems.find(
        (base) =>
          (base.productHref ?? base.href) &&
          (item.name.includes(base.name) || base.name.includes(item.name)),
      )?.href;
    const taxonomy = parseSwapTaxonomyFromHref(matchedHref);
    const swapCategory = item.swapCategory ?? taxonomy.swapCategory;
    const swapSubcategory = item.swapSubcategory ?? taxonomy.swapSubcategory;
    const numericQty = item.numericQty ?? parsePositiveIntQuantity(item.quantity);
    const enriched: ProcurementItem = {
      ...item,
      id: item.id ?? item.catalogNumber,
      numericQty,
      ...(swapCategory ? { swapCategory } : {}),
      ...(swapSubcategory ? { swapSubcategory } : {}),
    };
    enriched.productHref = matchedHref ?? buildFallbackCatalogHref(enriched);
    return enriched;
  });
}

export function estimateScenePrep(params: ScenePrepEstimateParams): PrepEstimateResult {
  const {
    sceneSlug,
    sampleCount,
    replicates,
    standardPoints,
    includeControls,
    reserveWells,
    species,
    activeTargetMolecules,
    lanesPerGel,
    reservedLanes,
    wbBlotCount,
    selectedConditionExtras,
  } = params;

  let result: PrepEstimateResult;
  if (sceneSlug === 'elisa' || sceneSlug === 'elispot-fluorospot') {
    result = estimateElisaItems(
      sampleCount,
      replicates,
      standardPoints,
      includeControls,
      reserveWells,
      species,
      activeTargetMolecules,
      selectedConditionExtras,
    );
  } else if (sceneSlug === 'ihc') {
    result = estimateIhcItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (
    sceneSlug === 'immunofluorescence' ||
    sceneSlug === 'spatial-biology' ||
    sceneSlug === 'organoid-3d-culture'
  ) {
    result = estimateImmunofluorescenceItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (
    sceneSlug === 'flow-cytometry' ||
    sceneSlug === 'magnetic-cell-separation' ||
    sceneSlug === 'single-cell-omics' ||
    sceneSlug === 'extracellular-vesicles'
  ) {
    result = estimateFlowCytometryItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'small-animal-imaging') {
    result = estimateSmallAnimalImagingItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'molecular-biology' || sceneSlug === 'crispr-gene-editing') {
    result = estimateMolecularBiologyItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'proteomics-mass-spec') {
    result = estimateProteomicsMassSpecItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'viral-delivery-lnp') {
    result = estimateViralDeliveryItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'protein-biophysics-tpd') {
    result = estimateProteinBiophysicsItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'cell-metabolism-death') {
    result = estimateCellMetabolismItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'neuroscience-model-organisms') {
    result = estimateNeuroscienceModelItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else if (sceneSlug === 'plant-biology') {
    result = estimatePlantBiologyItems(sampleCount, lanesPerGel, wbBlotCount, selectedConditionExtras);
  } else {
    result = estimateWbItems(sampleCount, lanesPerGel, reservedLanes, wbBlotCount, selectedConditionExtras);
  }

  const config = getScenePrepConfig(sceneSlug);
  return {
    metrics: result.metrics,
    items: enrichProcurementItems(result.items, config, selectedConditionExtras),
  };
}

export function getScenePrepParamLabels(sceneSlug: string): {
  isCompactStainingScene: boolean;
  sampleCountLabel: string;
  batchSizeLabel: string;
  targetCountLabel: string;
} {
  const isFluorescenceScene = sceneSlug === 'immunofluorescence';
  const isFlowScene = sceneSlug === 'flow-cytometry';
  const isMagneticCellSeparationScene = sceneSlug === 'magnetic-cell-separation';
  const isSingleCellScene = sceneSlug === 'single-cell-omics';
  const isSpatialBiologyScene = sceneSlug === 'spatial-biology';
  const isOrganoidScene = sceneSlug === 'organoid-3d-culture';
  const isMolecularBiologyScene = sceneSlug === 'molecular-biology';
  const isCrisprScene = sceneSlug === 'crispr-gene-editing';
  const isExtracellularVesiclesScene = sceneSlug === 'extracellular-vesicles';
  const isProteomicsScene = sceneSlug === 'proteomics-mass-spec';
  const isSmallAnimalImagingScene = sceneSlug === 'small-animal-imaging';
  const isElispotScene = sceneSlug === 'elispot-fluorospot';
  const isViralDeliveryScene = sceneSlug === 'viral-delivery-lnp';
  const isProteinBiophysicsScene = sceneSlug === 'protein-biophysics-tpd';
  const isCellMetabolismScene = sceneSlug === 'cell-metabolism-death';
  const isNeuroscienceScene = sceneSlug === 'neuroscience-model-organisms';
  const isPlantBiologyScene = sceneSlug === 'plant-biology';

  const isCompactStainingScene =
    sceneSlug === 'ihc' ||
    isElispotScene ||
    isFluorescenceScene ||
    isFlowScene ||
    isMagneticCellSeparationScene ||
    isSingleCellScene ||
    isSpatialBiologyScene ||
    isOrganoidScene ||
    isMolecularBiologyScene ||
    isCrisprScene ||
    isExtracellularVesiclesScene ||
    isProteomicsScene ||
    isSmallAnimalImagingScene ||
    isViralDeliveryScene ||
    isProteinBiophysicsScene ||
    isCellMetabolismScene ||
    isNeuroscienceScene ||
    isPlantBiologyScene;

  const sampleCountLabel = isElispotScene
    ? '样本/孔组数量'
    : isSmallAnimalImagingScene
      ? '动物数量'
      : isViralDeliveryScene
        ? '包装/制备批数'
        : isProteinBiophysicsScene
          ? '配体/梯度数量'
          : isCellMetabolismScene
            ? '样本/处理组数'
            : isNeuroscienceScene
              ? '样本/动物数量'
              : isPlantBiologyScene
                ? '植株/样本数量'
                : isMolecularBiologyScene || isCrisprScene || isProteomicsScene
                  ? '样本数量'
                  : isExtracellularVesiclesScene
                    ? '样本/批次数量'
                    : isSpatialBiologyScene
                      ? '组织切片数量'
                      : isFlowScene || isMagneticCellSeparationScene || isSingleCellScene || isFluorescenceScene || isOrganoidScene
                        ? '样本数量'
                        : '样本切片数量';

  const batchSizeLabel = isElispotScene
    ? '每批检测孔数'
    : isSmallAnimalImagingScene
      ? '每批成像动物'
      : isViralDeliveryScene
        ? '每批制备规模'
        : isProteinBiophysicsScene
          ? '每批检测梯度'
          : isCellMetabolismScene
            ? '每批检测样本'
            : isNeuroscienceScene
              ? '每批处理样本'
              : isPlantBiologyScene
                ? '每批处理植株'
                : isMolecularBiologyScene || isCrisprScene
                  ? '每批反应数'
                  : isProteomicsScene
                    ? '每批样本数'
                    : isExtracellularVesiclesScene
                      ? '每批处理样本'
                      : isMagneticCellSeparationScene
                        ? '每批分选样本'
                        : isFlowScene
                          ? '每批上机样本'
                          : isSingleCellScene
                            ? '每批建库样本'
                            : isSpatialBiologyScene
                              ? '每批检测切片'
                              : isFluorescenceScene || isOrganoidScene
                                ? '每批处理样本'
                                : '每批染色切片';

  const targetCountLabel = isElispotScene
    ? '检测因子/刺激物数量'
    : isSmallAnimalImagingScene
      ? '探针/成像模态数量'
      : isViralDeliveryScene
        ? '目标构建/血清型数'
        : isProteinBiophysicsScene
          ? '靶标/化合物数量'
          : isCellMetabolismScene
            ? '检测指标/通路数量'
            : isNeuroscienceScene
              ? '检测标志物数量'
              : isPlantBiologyScene
                ? '目标构建/基因数量'
                : isMolecularBiologyScene || isCrisprScene
                  ? '检测基因/构建数量'
                  : isProteomicsScene
                    ? '候选蛋白/验证靶标'
                    : isExtracellularVesiclesScene
                      ? '检测 marker/指标数量'
                      : isMagneticCellSeparationScene
                        ? '目标/去除 marker 数量'
                        : isFlowScene
                          ? 'Panel marker 数量'
                          : isSingleCellScene
                            ? '目标 marker/标签数量'
                            : isSpatialBiologyScene
                              ? '检测靶标/通道数量'
                              : isFluorescenceScene || isOrganoidScene
                                ? '荧光通道数量'
                                : '检测靶标数量';

  return {
    isCompactStainingScene,
    sampleCountLabel,
    batchSizeLabel,
    targetCountLabel,
  };
}
