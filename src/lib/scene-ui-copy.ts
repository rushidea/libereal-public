export type SceneHeroHighlight = {
  title: string;
  description: string;
  href?: string;
};

export type SceneUiCopy = {
  heroTitle?: string;
  heroHighlights: SceneHeroHighlight[];
  prep: {
    sectionBadge?: string;
    planTitle: string;
    planHint?: string;
    paramsTitle: string;
    conditionsTitle: string;
    conditionsHint?: string;
    estimateTitle: string;
    estimateHint?: string;
    copyListButton: string;
    copyListDone: string;
    listTitle: string;
  };
  difficulty: {
    sectionBadge?: string;
    title: string;
    subtitle?: string;
    progressPrefix: string;
    causesTitle: string;
    checksTitle: string;
    fixesTitle: string;
    adviceTitle: string;
    adviceLead?: string;
    resourcesTitle: string;
  };
  resources: {
    sectionBadge?: string;
    title: string;
    subtitle?: string;
    tabProtocols?: string;
    tabSoftware?: string;
    tabSupport?: string;
    tabBrands?: string;
    brandLinkDescription?: string;
  };
  faqTitle: string;
  workflow?: {
    sectionBadge?: string;
    title: string;
    subtitle?: string;
    checksTitle: string;
    outputsTitle: string;
    productsTitle: string;
  };
  decisions?: {
    sectionBadge?: string;
    title: string;
    subtitle?: string;
    browseProducts: string;
    browseProductsHref: string;
    viewBundles: string;
  };
  calculatorGuide?: {
    sectionTitle: string;
    title: string;
    items: string[];
    toolTitle: string;
    toolSummary: string;
  };
};

const elisaUiCopy: SceneUiCopy = {
  heroTitle: 'ELISA 检测工作台',
  heroHighlights: [
    {
      title: '选试剂盒',
      description: '按指标、物种与样本选型',
      href: '#product-decisions',
    },
    {
      title: '算结果',
      description: '4PL 曲线反算样本浓度',
      href: '#elisa-calculator',
    },
    {
      title: '排查问题',
      description: '标准曲线与异常对照排查',
      href: '#difficulty',
    },
  ],
  prep: {
    planTitle: '项目信息',
    paramsTitle: '基础信息',
    conditionsTitle: '补充说明',
    estimateTitle: '材料准备建议',
    copyListButton: '复制材料清单',
    copyListDone: '已复制到剪贴板',
    listTitle: '材料准备清单',
  },
  difficulty: {
    title: '异常排查',
    progressPrefix: '已勾选',
    causesTitle: '常见原因',
    checksTitle: '核对项',
    fixesTitle: '调整建议',
    adviceTitle: '处理建议',
    resourcesTitle: '相关产品与资料',
  },
  resources: {
    title: '延伸资料',
    tabProtocols: '操作指南',
    tabSoftware: '免费开源工具',
    tabSupport: '帮助',
    tabBrands: '品牌',
    brandLinkDescription: '查看 {brand} 的 ELISA 试剂盒与相关产品。',
  },
  faqTitle: '常见问题',
  workflow: {
    title: '实验流程',
    checksTitle: '核对项',
    outputsTitle: '本步产出',
    productsTitle: '相关产品/工具',
  },
  decisions: {
    title: '选型要点',
    browseProducts: '浏览产品',
    browseProductsHref: '/products/catalog?cat=ELISA试剂盒',
    viewBundles: '查看选购组合',
  },
  calculatorGuide: {
    sectionTitle: '4PL 标准曲线拟合与浓度回算',
    title: '工具说明',
    toolTitle: '标准曲线拟合与浓度回算',
    toolSummary: '录入标准品与样本 OD 后完成 4PL 拟合并估算浓度。',
    items: [
      '标准品：填写各浓度点及 OD 复孔（建议 ≥4 点；多个复孔用逗号分隔）。',
      '样本：填写名称、OD 复孔与稀释倍数（未稀释可填 1）。',
      '拟合完成后可查看 R²、质控提示与回算浓度；超出曲线范围会有标注。',
      '支持上传 Excel/CSV，或在粘贴区按示例格式批量导入。',
    ],
  },
};

const westernBlotUiCopy: SceneUiCopy = {
  heroTitle: 'Western Blot 实验工作台',
  heroHighlights: [
    {
      title: '选抗体',
      description: '一抗验证与二抗搭配',
      href: '#product-decisions',
    },
    {
      title: '备材料',
      description: '按样本量估算胶膜耗材',
      href: '#prep-assistant',
    },
    {
      title: '排查问题',
      description: '条带与背景异常排查',
      href: '#difficulty',
    },
  ],
  prep: {
    planTitle: '项目信息',
    paramsTitle: '基础信息',
    conditionsTitle: '实验条件',
    estimateTitle: '通用材料估算',
    copyListButton: '复制材料清单',
    copyListDone: '已复制到剪贴板',
    listTitle: '材料准备清单',
  },
  difficulty: {
    title: '异常排查',
    progressPrefix: '已勾选',
    causesTitle: '常见原因',
    checksTitle: '核对项',
    fixesTitle: '调整建议',
    adviceTitle: '处理建议',
    resourcesTitle: '相关产品与资料',
  },
  resources: {
    title: '延伸资料',
    tabProtocols: 'Protocol',
    tabSoftware: '免费开源工具',
    tabSupport: '帮助',
    tabBrands: '品牌',
    brandLinkDescription: '查看 {brand} 的 WB 抗体与相关产品。',
  },
  faqTitle: '常见问题',
  workflow: {
    title: '实验流程',
    checksTitle: '核对项',
    outputsTitle: '本步产出',
    productsTitle: '相关产品/工具',
  },
  decisions: {
    title: '选型要点',
    browseProducts: '浏览 WB 产品',
    browseProductsHref: '/products/catalog?sub=WB抗体&application=WB',
    viewBundles: '查看选购组合',
  },
};

function createResearchSceneUiCopy({
  heroTitle,
  heroHighlights,
  estimateTitle,
  browseProducts,
  browseProductsHref,
  brandLinkDescription,
}: {
  heroTitle: string;
  heroHighlights: SceneHeroHighlight[];
  estimateTitle: string;
  browseProducts: string;
  browseProductsHref: string;
  brandLinkDescription: string;
}): SceneUiCopy {
  return {
    heroTitle,
    heroHighlights,
    prep: {
      planTitle: '项目信息',
      paramsTitle: '基础信息',
      conditionsTitle: '实验条件',
      estimateTitle,
      copyListButton: '复制材料清单',
      copyListDone: '已复制到剪贴板',
      listTitle: '材料准备清单',
    },
    difficulty: {
      title: '异常排查',
      progressPrefix: '已勾选',
      causesTitle: '常见原因',
      checksTitle: '核对项',
      fixesTitle: '调整建议',
      adviceTitle: '处理建议',
      resourcesTitle: '相关产品与资料',
    },
    resources: {
      title: '延伸资料',
      tabProtocols: '操作指南',
      tabSoftware: '免费开源工具',
      tabSupport: '帮助',
      tabBrands: '品牌',
      brandLinkDescription,
    },
    faqTitle: '常见问题',
    workflow: {
      title: '实验流程',
      checksTitle: '核对项',
      outputsTitle: '本步产出',
      productsTitle: '相关产品/工具',
    },
    decisions: {
      title: '选型要点',
      browseProducts,
      browseProductsHref,
      viewBundles: '查看选购组合',
    },
  };
}

const sceneUiCopies: Record<string, SceneUiCopy> = {
  elisa: elisaUiCopy,
  'elispot-fluorospot': createResearchSceneUiCopy({
    heroTitle: 'ELISpot / FluoroSpot 工作台',
    heroHighlights: [
      { title: '设计孔位', description: '样本、刺激物与对照排布', href: '#workflow' },
      { title: '判断细胞功能', description: 'SFU、背景扣除与复孔质控', href: '#product-decisions' },
      { title: '衔接细胞分离', description: '磁珠预富集与流式验证', href: '#support' },
    ],
    estimateTitle: 'ELISpot 材料准备',
    browseProducts: '浏览 ELISpot 相关产品',
    browseProductsHref: '/products/catalog?q=ELISpot',
    brandLinkDescription: '查看 {brand} 的 ELISpot、抗体对、细胞培养和免疫检测相关产品。',
  }),
  'magnetic-cell-separation': createResearchSceneUiCopy({
    heroTitle: '免疫磁珠分选工作台',
    heroHighlights: [
      { title: '先定分离路线', description: '正选、负选与预富集策略', href: '#product-decisions' },
      { title: '保纯度与活率', description: '解离、过滤与温和洗涤控制', href: '#workflow' },
      { title: '衔接下游实验', description: '流式质控、单细胞与功能检测', href: '#support' },
    ],
    estimateTitle: '磁珠分选材料准备',
    browseProducts: '浏览样本制备产品',
    browseProductsHref: '/products/catalog?sub=样本制备',
    brandLinkDescription: '查看 {brand} 的磁珠分选、流式抗体、样本制备和细胞处理相关产品。',
  }),
  'single-cell-omics': createResearchSceneUiCopy({
    heroTitle: '单细胞组学工作台',
    heroHighlights: [
      { title: '控样本质量', description: '活率、浓度与双细胞控制', href: '#workflow' },
      { title: '定富集策略', description: 'FACS、磁珠富集与死活染', href: '#product-decisions' },
      { title: '查公共图谱', description: '参考图谱与注释工具', href: '#support' },
    ],
    estimateTitle: '单细胞样本制备材料',
    browseProducts: '浏览样本制备产品',
    browseProductsHref: '/products/catalog?sub=样本制备',
    brandLinkDescription: '查看 {brand} 的单细胞样本制备、流式抗体和细胞处理相关产品。',
  }),
  'spatial-biology': createResearchSceneUiCopy({
    heroTitle: '空间生物学工作台',
    heroHighlights: [
      { title: '评估切片质量', description: '样本保存与 RNA/抗原保留', href: '#workflow' },
      { title: '规划空间检测', description: '空间组学与多重 IF 验证', href: '#product-decisions' },
      { title: '组织图像分析', description: 'ROI 标注与图像配准', href: '#support' },
    ],
    estimateTitle: '空间检测材料准备',
    browseProducts: '浏览成像相关产品',
    browseProductsHref: '/products/catalog?sub=IHC和成像试剂',
    brandLinkDescription: '查看 {brand} 的组织成像、IHC/IF 抗体和空间验证相关产品。',
  }),
  'organoid-3d-culture': createResearchSceneUiCopy({
    heroTitle: '类器官与 3D 细胞培养工作台',
    heroHighlights: [
      { title: '建立培养体系', description: '细胞来源、ECM 与因子配比', href: '#workflow' },
      { title: '控制批次差异', description: '传代、基质批号与质控记录', href: '#difficulty' },
      { title: '设计读数方式', description: '活力检测与免疫荧光成像', href: '#support' },
    ],
    estimateTitle: '3D 培养材料准备',
    browseProducts: '浏览细胞培养产品',
    browseProductsHref: '/products/catalog?sub=细胞培养试剂',
    brandLinkDescription: '查看 {brand} 的细胞培养、重组蛋白和细胞健康检测相关产品。',
  }),
  'crispr-gene-editing': createResearchSceneUiCopy({
    heroTitle: 'CRISPR 基因编辑工作台',
    heroHighlights: [
      { title: '设计 sgRNA', description: '靶点、PAM 与脱靶评估', href: '#workflow' },
      { title: '规划递送筛选', description: '质粒、病毒与 RNP 递送', href: '#product-decisions' },
      { title: '验证编辑结果', description: '测序、WB 与 qPCR 验证', href: '#support' },
    ],
    estimateTitle: '基因编辑材料准备',
    browseProducts: '浏览分子生物学试剂',
    browseProductsHref: '/products/catalog?sub=分子生物学试剂',
    brandLinkDescription: '查看 {brand} 的克隆、转染、PCR 和基因编辑验证相关产品。',
  }),
  'extracellular-vesicles': createResearchSceneUiCopy({
    heroTitle: '细胞外囊泡研究工作台',
    heroHighlights: [
      { title: '控制样本来源', description: '培养体系、冻融与低吸附耗材', href: '#workflow' },
      { title: '选择分离方式', description: '超速、沉淀、SEC 与免疫捕获', href: '#product-decisions' },
      { title: '完成规范表征', description: '粒径浓度、marker 与形态验证', href: '#support' },
    ],
    estimateTitle: 'EV 分离与表征材料',
    browseProducts: '浏览细胞培养产品',
    browseProductsHref: '/products/catalog?sub=细胞培养试剂',
    brandLinkDescription: '查看 {brand} 的 EV、细胞培养、抗体和分子检测相关产品。',
  }),
  'proteomics-mass-spec': createResearchSceneUiCopy({
    heroTitle: '蛋白组学与质谱分析工作台',
    heroHighlights: [
      { title: '设计样本批次', description: '分组随机化与 QC 控制', href: '#workflow' },
      { title: '控制制备质量', description: '裂解定量、酶解与脱盐', href: '#product-decisions' },
      { title: '连接公共数据', description: 'PRIDE、UniProt 与 MaxQuant', href: '#support' },
    ],
    estimateTitle: '蛋白组学材料准备',
    browseProducts: '浏览蛋白检测产品',
    browseProductsHref: '/products/catalog?sub=WB辅助试剂',
    brandLinkDescription: '查看 {brand} 的蛋白提取、定量、抗体验证和 ELISA 相关产品。',
  }),
  'small-animal-imaging': createResearchSceneUiCopy({
    heroTitle: '啮齿类体内实验与活体成像工作台',
    heroHighlights: [
      { title: '确定成像路线', description: '生物发光、荧光、CT 与 MRI', href: '#product-decisions' },
      { title: '整理动物准备', description: '麻醉、保温、给药与监测', href: '#prep-assistant' },
      { title: '统一采集参数', description: '时间点、ROI 与原始定量', href: '#workflow' },
    ],
    estimateTitle: '啮齿类体内实验与活体成像材料准备',
    browseProducts: '浏览小动物实验相关产品',
    browseProductsHref: '/products/catalog?q=animal%20imaging',
    brandLinkDescription: '查看 {brand} 的小动物成像、麻醉、行为学、给药和手术相关产品。',
  }),
  'viral-delivery-lnp': createResearchSceneUiCopy({
    heroTitle: '病毒包装与核酸递送工作台',
    heroHighlights: [
      { title: '包装与纯化路线', description: 'rAAV、慢病毒、Ad5 与 LNP', href: '#workflow' },
      { title: '滴度与包封质控', description: '低吸附滤膜与包封率检测', href: '#product-decisions' },
      { title: '配方与工具', description: '缓冲配方与载体分析工具', href: '#recipes-tools' },
      { title: '异常排查', description: '低滴度与 LNP 聚并排查', href: '#difficulty' },
    ],
    estimateTitle: '病毒包装与 LNP 递送材料准备',
    browseProducts: '浏览核酸纯化与递送试剂',
    browseProductsHref: '/products/catalog?sub=核酸纯化',
    brandLinkDescription: '查看 {brand} 的无内毒素提取、修饰酶、过滤浓缩与滴度验证相关产品。',
  }),
  'protein-biophysics-tpd': createResearchSceneUiCopy({
    heroTitle: '蛋白互作与靶向降解工作台',
    heroHighlights: [
      { title: '制备到结构质控', description: '亲和纯化、SEC 与电镜制样', href: '#workflow' },
      { title: '互作与降解路线', description: 'SPR、BLI、CETSA 与 PROTAC', href: '#product-decisions' },
      { title: '抑制剂与对照', description: 'MG132/MLN4924 与标签抗体', href: '#prep-assistant' },
      { title: '异常排查', description: '基线漂移与钩状效应排查', href: '#difficulty' },
    ],
    estimateTitle: '蛋白互作与靶向降解材料准备',
    browseProducts: '浏览重组蛋白与标签抗体',
    browseProductsHref: '/products/catalog?sub=重组蛋白',
    brandLinkDescription: '查看 {brand} 的重组蛋白、标签抗体、小分子化合物与偶联/纯化相关产品。',
  }),
  'cell-metabolism-death': createResearchSceneUiCopy({
    heroTitle: '细胞代谢与死亡机制工作台',
    heroHighlights: [
      { title: '代谢与死亡流程', description: 'Seahorse、ROS、自噬与铁死亡', href: '#workflow' },
      { title: '挽救与排除对照', description: 'Fer-1、Z-VAD-FMK 与 BafA1', href: '#product-decisions' },
      { title: '配方与工具', description: '无缓冲液配比与定量工具', href: '#recipes-tools' },
      { title: '异常排查', description: '探针弱信号与曲线波动排查', href: '#difficulty' },
    ],
    estimateTitle: '细胞代谢与死亡检测材料准备',
    browseProducts: '浏览细胞健康与代谢试剂盒',
    browseProductsHref: '/products/catalog?sub=细胞健康检测试剂盒',
    brandLinkDescription: '查看 {brand} 的分子探针、代谢与酶活检测试剂盒及信号通路抗体。',
  }),
  'neuroscience-model-organisms': createResearchSceneUiCopy({
    heroTitle: '神经科学与模式生物工作台',
    heroHighlights: [
      { title: '实验与模型边界', description: '原代神经、膜片钳与斑马鱼/果蝇', href: '#product-decisions' },
      { title: '环路与发育流程', description: '包被、脑区注射与灌注成像', href: '#workflow' },
      { title: '工具与数据库', description: 'Allen Brain、DLC 与 ZFIN', href: '#recipes-tools' },
      { title: '异常排查', description: '存活差、偏靶与穿透不足排查', href: '#difficulty' },
    ],
    estimateTitle: '神经科学与模式生物材料准备',
    browseProducts: '浏览神经与模式生物常用耗材',
    browseProductsHref: '/products/catalog?sub=专用实验耗材',
    brandLinkDescription: '查看 {brand} 的神经培养、成像抗体、实验工具与模式生物专用耗材。',
  }),
  'plant-biology': createResearchSceneUiCopy({
    heroTitle: '植物分子与生理实验工作台',
    heroHighlights: [
      { title: '提取转化到表型', description: 'CTAB、原生质体与农杆菌转化', href: '#workflow' },
      { title: '互作与提取路线', description: '柱提/CTAB 与 BiFC/LCI 选择', href: '#product-decisions' },
      { title: '酶系与研磨耗材', description: 'R10、PEG4000 与液氮研磨', href: '#prep-assistant' },
      { title: '异常排查', description: '褐化、碎裂与染色不均排查', href: '#difficulty' },
    ],
    estimateTitle: '植物分子与生理实验材料准备',
    browseProducts: '浏览植物提取与常规化学试剂',
    browseProductsHref: '/products/catalog?sub=常规化学试剂',
    brandLinkDescription: '查看 {brand} 的核酸纯化、常规化学试剂、分子探针与生理代谢检测试剂盒。',
  }),
  'molecular-biology': {
    heroTitle: '分子生物学工作台',
    heroHighlights: [
      {
        title: '定方案',
        description: '核酸提取、PCR/qPCR 与克隆',
        href: '#workflow',
      },
      {
        title: '备材料',
        description: '按样本量与批次估算耗材',
        href: '#prep-assistant',
      },
      {
        title: '排查扩增',
        description: '无条带、Ct 与克隆异常排查',
        href: '#difficulty',
      },
    ],
    prep: {
      planTitle: '项目信息',
      paramsTitle: '基础信息',
      conditionsTitle: '实验条件',
      estimateTitle: '分子实验材料估算',
      copyListButton: '复制材料清单',
      copyListDone: '已复制到剪贴板',
      listTitle: '材料准备清单',
    },
    difficulty: {
      title: '异常排查',
      progressPrefix: '已勾选',
      causesTitle: '常见原因',
      checksTitle: '核对项',
      fixesTitle: '调整建议',
      adviceTitle: '处理建议',
      resourcesTitle: '相关产品与资料',
    },
    resources: {
      title: '延伸资料',
      tabProtocols: '操作指南',
      tabSoftware: '免费开源工具',
      tabSupport: '帮助',
      tabBrands: '品牌',
      brandLinkDescription: '查看 {brand} 的分子生物学试剂、酶和耗材。',
    },
    faqTitle: '常见问题',
    workflow: {
      title: '实验流程',
      checksTitle: '核对项',
      outputsTitle: '本步产出',
      productsTitle: '相关产品/工具',
    },
    decisions: {
      title: '选型要点',
      browseProducts: '浏览分子产品',
      browseProductsHref: '/products/catalog?cat=分子生物学',
      viewBundles: '查看选购组合',
    },
  },
  'flow-cytometry': {
    heroTitle: '流式细胞术工作台',
    heroHighlights: [
      {
        title: '设计 panel',
        description: 'marker、克隆号与通道搭配',
        href: '#product-decisions',
      },
      {
        title: '查光谱',
        description: '激光滤光片与光谱兼容',
        href: '#spectrum-viewer',
      },
      {
        title: '备样本',
        description: '按样本数整理染色与对照',
        href: '#prep-assistant',
      },
      {
        title: '排查上机',
        description: '弱信号、背景与补偿排查',
        href: '#difficulty',
      },
    ],
    prep: {
      planTitle: '项目信息',
      paramsTitle: '基础信息',
      conditionsTitle: '实验条件',
      estimateTitle: '流式材料估算',
      copyListButton: '复制材料清单',
      copyListDone: '已复制到剪贴板',
      listTitle: '材料准备清单',
    },
    difficulty: {
      title: '异常排查',
      progressPrefix: '已勾选',
      causesTitle: '常见原因',
      checksTitle: '核对项',
      fixesTitle: '调整建议',
      adviceTitle: '处理建议',
      resourcesTitle: '相关产品与资料',
    },
    resources: {
      title: '延伸资料',
      tabProtocols: '操作指南',
      tabSoftware: '免费开源工具',
      tabSupport: '帮助',
      tabBrands: '品牌',
      brandLinkDescription: '查看 {brand} 的流式抗体、试剂与样本制备产品。',
    },
    faqTitle: '常见问题',
    workflow: {
      title: '实验流程',
      checksTitle: '核对项',
      outputsTitle: '本步产出',
      productsTitle: '相关产品/工具',
    },
    decisions: {
      title: '选型要点',
      browseProducts: '浏览流式产品',
      browseProductsHref: '/products/catalog?sub=流式抗体&application=Flow%20Cytometry',
      viewBundles: '查看选购组合',
    },
  },
  immunofluorescence: {
    heroTitle: '免疫荧光染色工作台',
    heroHighlights: [
      {
        title: '选抗体',
        description: 'IF 验证、宿主与荧光通道',
        href: '#product-decisions',
      },
      {
        title: '配通道',
        description: 'DAPI、二抗与封片材料',
        href: '#prep-assistant',
      },
      {
        title: '排查成像',
        description: '串色、自发荧光与淬灭排查',
        href: '#difficulty',
      },
    ],
    prep: {
      planTitle: '项目信息',
      paramsTitle: '基础信息',
      conditionsTitle: '实验条件',
      estimateTitle: '荧光染色材料估算',
      copyListButton: '复制材料清单',
      copyListDone: '已复制到剪贴板',
      listTitle: '材料准备清单',
    },
    difficulty: {
      title: '异常排查',
      progressPrefix: '已勾选',
      causesTitle: '常见原因',
      checksTitle: '核对项',
      fixesTitle: '调整建议',
      adviceTitle: '处理建议',
      resourcesTitle: '相关产品与资料',
    },
    resources: {
      title: '延伸资料',
      tabProtocols: '操作指南',
      tabSoftware: '免费开源工具',
      tabSupport: '帮助',
      tabBrands: '品牌',
      brandLinkDescription: '查看 {brand} 的 IF 抗体、荧光二抗与成像相关产品。',
    },
    faqTitle: '常见问题',
    workflow: {
      title: '实验流程',
      checksTitle: '核对项',
      outputsTitle: '本步产出',
      productsTitle: '相关产品/工具',
    },
    decisions: {
      title: '选型要点',
      browseProducts: '浏览 IF 产品',
      browseProductsHref: '/products/catalog?sub=荧光偶联二抗',
      viewBundles: '查看选购组合',
    },
  },
  ihc: {
    heroTitle: 'IHC 免疫组化工作台',
    heroHighlights: [
      {
        title: '选抗体',
        description: 'IHC 验证、物种与阳性组织',
        href: '#product-decisions',
      },
      {
        title: '定条件',
        description: '修复、封闭、显色与封片',
        href: '#prep-assistant',
      },
      {
        title: '排查染色',
        description: '弱信号、背景与脱片排查',
        href: '#difficulty',
      },
    ],
    prep: {
      planTitle: '项目信息',
      paramsTitle: '基础信息',
      conditionsTitle: '实验条件',
      estimateTitle: '染色材料估算',
      copyListButton: '复制材料清单',
      copyListDone: '已复制到剪贴板',
      listTitle: '材料准备清单',
    },
    difficulty: {
      title: '异常排查',
      progressPrefix: '已勾选',
      causesTitle: '常见原因',
      checksTitle: '核对项',
      fixesTitle: '调整建议',
      adviceTitle: '处理建议',
      resourcesTitle: '相关产品与资料',
    },
    resources: {
      title: '延伸资料',
      tabProtocols: '操作指南',
      tabSoftware: '免费开源工具',
      tabSupport: '帮助',
      tabBrands: '品牌',
      brandLinkDescription: '查看 {brand} 的 IHC 抗体与成像相关产品。',
    },
    faqTitle: '常见问题',
    workflow: {
      title: '实验流程',
      checksTitle: '核对项',
      outputsTitle: '本步产出',
      productsTitle: '相关产品/工具',
    },
    decisions: {
      title: '选型要点',
      browseProducts: '浏览 IHC 产品',
      browseProductsHref: '/products/catalog?sub=IHC和成像抗体&application=IHC',
      viewBundles: '查看选购组合',
    },
  },
  'western-blot': westernBlotUiCopy,
};

export function getSceneUiCopy(slug: string): SceneUiCopy {
  return sceneUiCopies[slug] ?? westernBlotUiCopy;
}
