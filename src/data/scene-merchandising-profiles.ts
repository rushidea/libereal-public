export type SceneMerchandisingQuery = {
  category?: string;
  sub?: string;
  application?: string;
  search?: string;
};

export type SceneMerchandisingSlotConfig = {
  id: string;
  label: string;
  catalogHref: string;
  query: SceneMerchandisingQuery;
};

export type SceneMerchandisingProfile = {
  slots: readonly SceneMerchandisingSlotConfig[];
  prepItemQueries: Readonly<Record<string, SceneMerchandisingQuery>>;
};

function buildCatalogHref(query: SceneMerchandisingQuery): string {
  const params = new URLSearchParams();
  if (query.category) params.set('category', query.category);
  if (query.sub) params.set('sub', query.sub);
  if (query.application) params.set('application', query.application);
  if (query.search) params.set('search', query.search);
  const qs = params.toString();
  return qs ? `/products/catalog?${qs}` : '/products/catalog';
}

function slot(
  id: string,
  label: string,
  query: SceneMerchandisingQuery,
): SceneMerchandisingSlotConfig {
  return {
    id,
    label,
    catalogHref: buildCatalogHref(query),
    query,
  };
}

/**
 * 各估算器对应的基础备货项查询映射。
 * 所有 category / sub 严格对齐 src/data/categories.ts 现行规范名称。
 */
const WB_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-WB-GEL': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '预制胶' },
  'SCENE-WB-RUN-BUF': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '电泳缓冲液' },
  'SCENE-WB-TRANS-BUF': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '转膜缓冲液' },
  'SCENE-WB-PVDF': { category: '合成材料', sub: '过滤与分离耗材', search: 'PVDF' },
  'SCENE-WB-FILTER': { category: '合成材料', sub: '过滤与分离耗材', search: '滤纸' },
  'SCENE-WB-SPONGE': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '海绵' },
  'SCENE-WB-MARKER': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: 'marker' },
  'SCENE-WB-LOADING': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '上样缓冲液' },
  'SCENE-WB-LYSIS': { category: '蛋白和细胞系', sub: '裂解液', search: 'RIPA' },
  'SCENE-WB-BCA': { category: '生化和细胞检测试剂盒', search: 'BCA' },
  'SCENE-WB-PI': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '蛋白酶抑制剂' },
  'SCENE-WB-BLOCK': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: '封闭液' },
  'SCENE-WB-TBST': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: 'TBST' },
  'SCENE-WB-ECL': { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂', search: 'ECL' },
  'SCENE-WB-BAG': { category: '合成材料', sub: '专用实验耗材', search: '孵育盒' },
  'SCENE-WB-GLOVES': { category: '合成材料', sub: '个人防护与废弃物', search: '手套' },
  'SCENE-WB-TUBES': { category: '合成材料', sub: '管类与样本储存', search: '离心管' },
  'SCENE-WB-TIPS': { category: '合成材料', sub: '移液与液体处理', search: '吸头' },
  'SCENE-WB-ELECTRO': { category: '仪器设备', sub: '生命科学仪器', search: '电泳' },
  'SCENE-WB-TRANSFER': { category: '仪器设备', sub: '生命科学仪器', search: '转膜' },
  'SCENE-WB-IMAGER': { category: '仪器设备', sub: '光学仪器', search: '成像' },
  'SCENE-WB-SHAKER': { category: '仪器设备', sub: '实验室常规仪器', search: '摇床' },
};

const ELISA_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-ELISA-96T-1': { category: 'ELISA试剂盒', sub: '夹心法ELISA' },
  'SCENE-ELISA-PLATE': { category: '合成材料', sub: '微孔板与反应板', search: '酶标板' },
  'SCENE-ELISA-WASH': { category: 'ELISA试剂盒', sub: 'ELISA辅助试剂', search: '洗液' },
  'SCENE-ELISA-TMB': { category: 'ELISA试剂盒', sub: 'ELISA辅助试剂', search: 'TMB' },
  'SCENE-ELISA-STOP': { category: 'ELISA试剂盒', sub: 'ELISA辅助试剂', search: '终止液' },
  'SCENE-ELISA-DILUENT': { category: 'ELISA试剂盒', sub: 'ELISA辅助试剂', search: '稀释液' },
  'SCENE-ELISA-SEAL': { category: '合成材料', sub: '微孔板与反应板', search: '封板膜' },
  'SCENE-ELISA-TIPS-10': { category: '合成材料', sub: '移液与液体处理', search: '吸头 10' },
  'SCENE-ELISA-TIPS-200': { category: '合成材料', sub: '移液与液体处理', search: '吸头 200' },
  'SCENE-ELISA-TIPS-1000': { category: '合成材料', sub: '移液与液体处理', search: '吸头 1000' },
  'SCENE-ELISA-RESERVOIR': { category: '合成材料', sub: '样品瓶与容器', search: '加样槽' },
  'SCENE-ELISA-TUBES': { category: '合成材料', sub: '管类与样本储存', search: '离心管' },
  'SCENE-ELISA-GLOVES': { category: '合成材料', sub: '个人防护与废弃物', search: '手套' },
  'SCENE-ELISA-READER': { category: '仪器设备', sub: '分析仪器', search: '酶标仪' },
  'SCENE-ELISA-WASHER': { category: '仪器设备', sub: '实验室常规仪器', search: '洗板' },
  'SCENE-ELISA-SHAKER': { category: '仪器设备', sub: '实验室常规仪器', search: '摇床' },
  'SCENE-ELISA-MULTIPIPET': { category: '合成材料', sub: '移液与液体处理', search: '移液器' },
  'SCENE-ELISA-QC': { category: 'ELISA试剂盒', sub: '抗体对和蛋白标准品' },
};

const IHC_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-IHC-PRIMARY': { category: '一抗', sub: 'IHC和成像抗体', application: 'IHC' },
  'SCENE-IHC-DETECTION': { category: '二抗', sub: 'HRP偶联二抗' },
  'SCENE-IHC-SLIDES': { category: '合成材料', sub: '显微镜与成像耗材', search: '载玻片' },
  'SCENE-IHC-RETRIEVAL': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '修复液' },
  'SCENE-IHC-PEROXIDASE': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '过氧化物酶' },
  'SCENE-IHC-BLOCK': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '封闭' },
  'SCENE-IHC-WASH': { category: '化学试剂', sub: '常规化学试剂', search: 'PBS' },
  'SCENE-IHC-DAB': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: 'DAB' },
  'SCENE-IHC-HEMATOXYLIN': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '苏木素' },
  'SCENE-IHC-MOUNT': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '封片' },
  'SCENE-IHC-HUMID': { category: '合成材料', sub: '显微镜与成像耗材', search: '染色' },
  'SCENE-IHC-CONTROL': { category: '一抗', sub: '同型对照抗体' },
};

const IF_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-IF-PRIMARY': { category: '一抗', sub: 'IHC和成像抗体', application: 'IF' },
  'SCENE-IF-SECONDARY': { category: '二抗', sub: '荧光偶联二抗' },
  'SCENE-IF-DAPI': { category: '化学试剂', sub: '分子探针', search: 'DAPI' },
  'SCENE-IF-FIX': { category: '化学试剂', sub: '常规化学试剂', search: '多聚甲醛' },
  'SCENE-IF-PERM': { category: '化学试剂', sub: '常规化学试剂', search: 'Triton' },
  'SCENE-IF-BLOCK': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '封闭' },
  'SCENE-IF-WASH': { category: '化学试剂', sub: '常规化学试剂', search: 'PBS' },
  'SCENE-IF-ANTIFADE': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '封片' },
  'SCENE-IF-COVERSLIP': { category: '合成材料', sub: '显微镜与成像耗材', search: '载玻片' },
  'SCENE-IF-CONTROL': { category: '一抗', sub: '同型对照抗体' },
  'SCENE-IF-LIGHT-PROTECT': { category: '合成材料', sub: '显微镜与成像耗材', search: '染色' },
};

const FLOW_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-FLOW-ANTIBODY': { category: '一抗', sub: '流式抗体', application: 'Flow Cytometry' },
  'SCENE-FLOW-VIABILITY': { category: '样本制备和检测试剂盒', sub: '流式实验试剂', search: '死活' },
  'SCENE-FLOW-BUFFER': { category: '样本制备和检测试剂盒', sub: '流式实验试剂', search: '缓冲液' },
  'SCENE-FLOW-TUBES': { category: '合成材料', sub: '管类与样本储存', search: '流式' },
  'SCENE-FLOW-STRAINER': { category: '合成材料', sub: '过滤与分离耗材', search: '细胞滤网' },
  'SCENE-FLOW-COMP': { category: '样本制备和检测试剂盒', sub: '流式实验试剂', search: '微球' },
  'SCENE-FLOW-FMO': { category: '一抗', sub: '同型对照抗体' },
  'SCENE-FLOW-FC-BLOCK': { category: '样本制备和检测试剂盒', sub: '流式实验试剂', search: 'Fc' },
  'SCENE-FLOW-CONSUMABLE': { category: '合成材料', sub: '移液与液体处理', search: '吸头' },
};

const MOL_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-MOL-EXTRACTION': { category: '分子生物学', sub: '核酸纯化' },
  'SCENE-MOL-PCR-MIX': { category: '分子生物学', sub: 'PCR试剂' },
  'SCENE-MOL-PRIMER': { category: '分子生物学', sub: '分子生物学试剂', search: '引物' },
  'SCENE-MOL-WATER': { category: '分子生物学', sub: '分子生物学试剂', search: '无酶水' },
  'SCENE-MOL-FILTER-TIPS': { category: '合成材料', sub: '移液与液体处理', search: '滤芯吸头' },
  'SCENE-MOL-PCR-PLATE': { category: '合成材料', sub: '微孔板与反应板', search: 'PCR' },
  'SCENE-MOL-GEL': { category: '分子生物学', sub: '分子生物学试剂', search: '琼脂糖' },
  'SCENE-MOL-LADDER': { category: '分子生物学', sub: 'DNA分子量标准' },
  'SCENE-MOL-CONTROL': { category: '分子生物学', sub: 'PCR试剂', search: '对照' },
  'SCENE-MOL-RT': { category: '分子生物学', sub: '反转录试剂' },
  'SCENE-MOL-CLEANUP': { category: '分子生物学', sub: '核酸纯化', search: '纯化' },
  'SCENE-MOL-CLONING': { category: '分子生物学', sub: '限制性内切酶' },
  'SCENE-MOL-COMPETENT': { category: '分子生物学', sub: '分子生物学试剂', search: '质粒' },
};

const ANIMAL_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-ANIMAL-PROBE': { category: '化学试剂', sub: '分子探针' },
  'SCENE-ANIMAL-ANESTHESIA': { category: '仪器设备', sub: '模型相关设备', search: '麻醉' },
  'SCENE-ANIMAL-WARMING': { category: '仪器设备', sub: '模型相关设备', search: '保温' },
  'SCENE-ANIMAL-INJECTION': { category: '合成材料', sub: '温度、冷却与常用工具', search: '灌胃针' },
  'SCENE-ANIMAL-HOLDER': { category: '合成材料', sub: '架子、盒子与固定工具', search: '夹具' },
  'SCENE-ANIMAL-PREP': { category: '合成材料', sub: '专用实验耗材', search: '耳标' },
  'SCENE-ANIMAL-PBS': { category: '化学试剂', sub: '常规化学试剂', search: 'PBS' },
  'SCENE-ANIMAL-EXVIVO': { category: '合成材料', sub: '细胞培养器皿', search: '培养皿' },
  'SCENE-ANIMAL-ROI': { category: '仪器设备', sub: '光学仪器', search: '成像' },
};

const PROT_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-PROT-LYSIS': { category: '蛋白和细胞系', sub: '裂解液' },
  'SCENE-PROT-BCA': { category: '生化和细胞检测试剂盒', search: 'BCA' },
  'SCENE-PROT-REDUCE': { category: '化学试剂', sub: '常规化学试剂', search: 'DTT' },
  'SCENE-PROT-TRYPSIN': { category: '细胞生物学', sub: '细胞培养试剂', search: '胰蛋白酶' },
  'SCENE-PROT-C18': { category: '合成材料', sub: '过滤与分离耗材', search: 'SPE' },
  'SCENE-PROT-SOLVENT': { category: '化学试剂', sub: '常规化学试剂', search: '乙腈' },
  'SCENE-PROT-TIPS': { category: '合成材料', sub: '移液与液体处理', search: '低吸附吸头' },
  'SCENE-PROT-VALIDATE': { category: '一抗', sub: 'WB抗体', application: 'WB' },
};

const VIRAL_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-VIRAL-TRANSFECTION': { category: '细胞生物学', sub: '细胞培养试剂', search: '转染' },
  'SCENE-VIRAL-PLASMID-KIT': { category: '分子生物学', sub: '核酸纯化', search: '质粒' },
  'SCENE-VIRAL-IODIXANOL': { category: '化学试剂', sub: '常规化学试剂', search: '碘克沙醇' },
  'SCENE-VIRAL-ULTRAFILTER': { category: '合成材料', sub: '过滤与分离耗材', search: '超滤' },
  'SCENE-VIRAL-NUCLEASE': { category: '分子生物学', sub: '修饰酶', search: '核酸酶' },
  'SCENE-VIRAL-MEDIA': { category: '细胞生物学', sub: '细胞培养试剂', search: 'DMEM' },
  'SCENE-VIRAL-QPCR': { category: '分子生物学', sub: 'PCR试剂', search: 'qPCR' },
  'SCENE-VIRAL-LNP-BUFFER': { category: '化学试剂', sub: '常规化学试剂', search: '柠檬酸' },
  'SCENE-VIRAL-TUBES': { category: '合成材料', sub: '管类与样本储存', search: '离心管' },
};

const BIOPHYS_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-BIOPHYS-RECOMB-PROT': { category: '蛋白和细胞系', sub: '重组蛋白' },
  'SCENE-BIOPHYS-NINTA-RESIN': { category: '合成材料', sub: '过滤与分离耗材', search: '层析柱' },
  'SCENE-BIOPHYS-INHIBITOR': { category: '分子生物学', sub: '小分子化合物', search: '抑制剂' },
  'SCENE-BIOPHYS-TAG-AB': { category: '一抗', sub: '标签抗体' },
  'SCENE-BIOPHYS-SPR-BUFFER': { category: '化学试剂', sub: '常规化学试剂', search: 'HEPES' },
  'SCENE-BIOPHYS-LYSIS': { category: '蛋白和细胞系', sub: '裂解液' },
  'SCENE-BIOPHYS-CENTRIFUGE-FILTER': { category: '合成材料', sub: '过滤与分离耗材', search: '超滤' },
  'SCENE-BIOPHYS-BSA': { category: '化学试剂', sub: '常规化学试剂', search: 'BSA' },
  'SCENE-BIOPHYS-MICROPLATE': { category: '合成材料', sub: '微孔板与反应板', search: '微孔板' },
};

const METAB_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-METAB-ROS-KIT': { category: '生化和细胞检测试剂盒', sub: '代谢检测试剂盒', search: 'ROS' },
  'SCENE-METAB-FERRO-KIT': { category: '生化和细胞检测试剂盒', sub: '代谢检测试剂盒', search: '铁' },
  'SCENE-METAB-MITO-PROBE': { category: '化学试剂', sub: '分子探针', search: 'JC-1' },
  'SCENE-METAB-AUTOPHAGY-AB': { category: '一抗', sub: 'WB抗体', search: 'LC3' },
  'SCENE-METAB-INHIBITOR': { category: '分子生物学', sub: '小分子化合物', search: '抑制剂' },
  'SCENE-METAB-CCK8': { category: '生化和细胞检测试剂盒', sub: '细胞健康检测试剂盒', search: 'CCK-8' },
  'SCENE-METAB-HBSS': { category: '细胞生物学', sub: '细胞培养试剂', search: 'HBSS' },
  'SCENE-METAB-PLATE': { category: '合成材料', sub: '细胞培养器皿', search: '培养板' },
  'SCENE-METAB-MEDIA': { category: '细胞生物学', sub: '细胞培养试剂' },
};

const NEURO_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-NEURO-AB': { category: '一抗', sub: 'IHC和成像抗体', application: 'IHC' },
  'SCENE-NEURO-MEDIA': { category: '细胞生物学', sub: '细胞培养试剂' },
  'SCENE-NEURO-FACTOR': { category: '蛋白和细胞系', sub: '细胞因子' },
  'SCENE-NEURO-ACSF-SALTS': { category: '化学试剂', sub: '常规化学试剂', search: 'HEPES' },
  'SCENE-NEURO-PFA': { category: '化学试剂', sub: '常规化学试剂', search: '多聚甲醛' },
  'SCENE-NEURO-FLUOR-SEC': { category: '二抗', sub: '荧光偶联二抗' },
  'SCENE-NEURO-DISH': { category: '合成材料', sub: '细胞培养器皿', search: '培养皿' },
  'SCENE-NEURO-INHIBITOR': { category: '分子生物学', sub: '小分子化合物', search: '抑制剂' },
  'SCENE-NEURO-SLIDES': { category: '合成材料', sub: '显微镜与成像耗材', search: '载玻片' },
};

const PLANT_PREP_QUERIES: Readonly<Record<string, SceneMerchandisingQuery>> = {
  'SCENE-PLANT-ENZYME': { category: '分子生物学', sub: '修饰酶', search: '酶' },
  'SCENE-PLANT-CTAB': { category: '化学试剂', sub: '常规化学试剂', search: 'CTAB' },
  'SCENE-PLANT-ANTIBIOTIC': { category: '分子生物学', sub: '小分子化合物', search: '卡那霉素' },
  'SCENE-PLANT-HORMONE': { category: '分子生物学', sub: '小分子化合物', search: '植物' },
  'SCENE-PLANT-PEG': { category: '化学试剂', sub: '常规化学试剂', search: 'PEG' },
  'SCENE-PLANT-PCR': { category: '分子生物学', sub: 'PCR试剂' },
  'SCENE-PLANT-TAG-AB': { category: '一抗', sub: '标签抗体' },
  'SCENE-PLANT-RNA-KIT': { category: '分子生物学', sub: '核酸纯化', search: 'RNA' },
  'SCENE-PLANT-TUBES': { category: '合成材料', sub: '管类与样本储存', search: '离心管' },
};

/**
 * 全部 20 个实验场景的结构化选品槽位与备货项查询档案。
 * 每个场景配置 3–4 个核心实验环节槽位，所有分类严格引用 src/data/categories.ts。
 */
export const SCENE_MERCHANDISING_PROFILES: Readonly<Record<string, SceneMerchandisingProfile>> = {
  'western-blot': {
    slots: [
      slot('wb-primary', 'WB 一抗', { category: '一抗', sub: 'WB抗体', application: 'WB' }),
      slot('wb-secondary-ecl', 'HRP 二抗与显影', { category: '二抗', sub: 'HRP偶联二抗' }),
      slot('wb-reagents', 'WB 辅助试剂', { category: '样本制备和检测试剂盒', sub: 'WB辅助试剂' }),
      slot('wb-consumables', '电泳与转膜耗材', { category: '合成材料', sub: '过滤与分离耗材', search: 'PVDF' }),
    ],
    prepItemQueries: WB_PREP_QUERIES,
  },
  elisa: {
    slots: [
      slot('elisa-sandwich', '夹心法试剂盒', { category: 'ELISA试剂盒', sub: '夹心法ELISA' }),
      slot('elisa-pairs', '抗体对与标准品', { category: 'ELISA试剂盒', sub: '抗体对和蛋白标准品' }),
      slot('elisa-aux', '显色与辅助试剂', { category: 'ELISA试剂盒', sub: 'ELISA辅助试剂' }),
      slot('elisa-plates', '酶标板与移液耗材', { category: '合成材料', sub: '微孔板与反应板', search: '酶标板' }),
    ],
    prepItemQueries: ELISA_PREP_QUERIES,
  },
  'elispot-fluorospot': {
    slots: [
      slot('elispot-kits', '细胞因子检测盒', { category: 'ELISA试剂盒', sub: '夹心法ELISA' }),
      slot('elispot-pairs', '配对抗体与标准品', { category: 'ELISA试剂盒', sub: '抗体对和蛋白标准品' }),
      slot('elispot-cytokines', '刺激因子与蛋白', { category: '蛋白和细胞系', sub: '细胞因子' }),
      slot('elispot-membranes', '膜板与培养耗材', { category: '合成材料', sub: '过滤与分离耗材', search: 'PVDF' }),
    ],
    prepItemQueries: {
      ...ELISA_PREP_QUERIES,
      'SCENE-ELISA-96T-1': { category: 'ELISA试剂盒', sub: '抗体对和蛋白标准品' },
      'SCENE-ELISA-TMB': { category: 'ELISA试剂盒', sub: 'ELISA辅助试剂', search: '显色' },
    },
  },
  ihc: {
    slots: [
      slot('ihc-primary', 'IHC 验证一抗', { category: '一抗', sub: 'IHC和成像抗体', application: 'IHC' }),
      slot('ihc-secondary', 'HRP 偶联二抗', { category: '二抗', sub: 'HRP偶联二抗' }),
      slot('ihc-reagents', '修复显色与封片', { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂' }),
      slot('ihc-slides', '载玻片与染色耗材', { category: '合成材料', sub: '显微镜与成像耗材' }),
    ],
    prepItemQueries: IHC_PREP_QUERIES,
  },
  immunofluorescence: {
    slots: [
      slot('if-primary', 'IF 验证一抗', { category: '一抗', sub: 'IHC和成像抗体', application: 'IF' }),
      slot('if-secondary', '荧光偶联二抗', { category: '二抗', sub: '荧光偶联二抗' }),
      slot('if-alexa', 'Alexa Fluor 二抗', { category: '二抗', sub: 'Alexa Fluor偶联二抗' }),
      slot('if-reagents', '固定封闭与核染', { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂' }),
    ],
    prepItemQueries: IF_PREP_QUERIES,
  },
  'flow-cytometry': {
    slots: [
      slot('flow-primary', '流式验证抗体', { category: '一抗', sub: '流式抗体', application: 'Flow Cytometry' }),
      slot('flow-direct', '直标抗体', { category: '一抗', sub: '直标抗体' }),
      slot('flow-isotype', '同型对照抗体', { category: '一抗', sub: '同型对照抗体' }),
      slot('flow-reagents', '染色与缓冲试剂', { category: '样本制备和检测试剂盒', sub: '流式实验试剂' }),
    ],
    prepItemQueries: FLOW_PREP_QUERIES,
  },
  'molecular-biology': {
    slots: [
      slot('mol-purification', '核酸提取纯化', { category: '分子生物学', sub: '核酸纯化' }),
      slot('mol-pcr', 'PCR 与扩增试剂', { category: '分子生物学', sub: 'PCR试剂' }),
      slot('mol-rt-enzyme', '反转录与修饰酶', { category: '分子生物学', sub: '反转录试剂' }),
      slot('mol-ladder', '分子量标准与耗材', { category: '分子生物学', sub: 'DNA分子量标准' }),
    ],
    prepItemQueries: MOL_PREP_QUERIES,
  },
  'single-cell-omics': {
    slots: [
      slot('sc-sample', '解离与样本制备', { category: '样本制备和检测试剂盒', sub: '样本制备' }),
      slot('sc-flow-ab', '分选与标记抗体', { category: '一抗', sub: '流式抗体', application: 'Flow Cytometry' }),
      slot('sc-purification', '核酸提取纯化', { category: '分子生物学', sub: '核酸纯化' }),
      slot('sc-consumables', '滤网与低吸附耗材', { category: '合成材料', sub: '过滤与分离耗材', search: '细胞滤网' }),
    ],
    prepItemQueries: {
      ...FLOW_PREP_QUERIES,
      'SCENE-FLOW-BUFFER': { category: '样本制备和检测试剂盒', sub: '样本制备' },
      'SCENE-FLOW-VIABILITY': { category: '生化和细胞检测试剂盒', sub: '细胞健康检测试剂盒' },
    },
  },
  'spatial-biology': {
    slots: [
      slot('spatial-ab', '多重染色一抗', { category: '一抗', sub: 'IHC和成像抗体', application: 'IHC' }),
      slot('spatial-reagents', '修复与成像试剂', { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂' }),
      slot('spatial-fluor', '荧光偶联二抗', { category: '二抗', sub: '荧光偶联二抗' }),
      slot('spatial-slides', '防脱玻片与成像耗材', { category: '合成材料', sub: '显微镜与成像耗材' }),
    ],
    prepItemQueries: {
      ...IF_PREP_QUERIES,
      'SCENE-IF-ANTIFADE': { category: '样本制备和检测试剂盒', sub: 'IHC和成像试剂', search: '封片' },
    },
  },
  'organoid-3d-culture': {
    slots: [
      slot('org-medium', '细胞培养试剂', { category: '细胞生物学', sub: '细胞培养试剂' }),
      slot('org-cytokines', '生长因子与蛋白', { category: '蛋白和细胞系', sub: '细胞因子' }),
      slot('org-viability', '3D 活性检测试剂', { category: '生化和细胞检测试剂盒', sub: '细胞健康检测试剂盒' }),
      slot('org-ware', '培养器皿与低吸附板', { category: '合成材料', sub: '细胞培养器皿' }),
    ],
    prepItemQueries: {
      ...IF_PREP_QUERIES,
      'SCENE-IF-WASH': { category: '细胞生物学', sub: '细胞培养试剂', search: 'PBS' },
      'SCENE-IF-COVERSLIP': { category: '合成材料', sub: '细胞培养器皿' },
    },
  },
  'magnetic-cell-separation': {
    slots: [
      slot('macs-flow-ab', '表型验证抗体', { category: '一抗', sub: '流式抗体', application: 'Flow Cytometry' }),
      slot('macs-sample', '样本制备试剂', { category: '样本制备和检测试剂盒', sub: '样本制备' }),
      slot('macs-reagents', '流式分选辅助试剂', { category: '样本制备和检测试剂盒', sub: '流式实验试剂' }),
      slot('macs-consumables', '滤网与磁力架工具', { category: '合成材料', sub: '架子、盒子与固定工具', search: '磁力架' }),
    ],
    prepItemQueries: {
      ...FLOW_PREP_QUERIES,
      'SCENE-FLOW-COMP': { category: '合成材料', sub: '架子、盒子与固定工具', search: '磁力架' },
    },
  },
  'crispr-gene-editing': {
    slots: [
      slot('crispr-compound', '小分子筛选化合物', { category: '分子生物学', sub: '小分子化合物' }),
      slot('crispr-pcr', '基因型 PCR 验证', { category: '分子生物学', sub: 'PCR试剂' }),
      slot('crispr-culture', '细胞培养与筛选', { category: '细胞生物学', sub: '细胞培养试剂' }),
      slot('crispr-wb-ab', '蛋白敲除验证一抗', { category: '一抗', sub: 'WB抗体', application: 'WB' }),
    ],
    prepItemQueries: {
      ...MOL_PREP_QUERIES,
      'SCENE-MOL-COMPETENT': { category: '细胞生物学', sub: '细胞培养试剂' },
    },
  },
  'extracellular-vesicles': {
    slots: [
      slot('ev-filter', '滤器与超滤耗材', { category: '合成材料', sub: '过滤与分离耗材' }),
      slot('ev-lysate', '裂解与蛋白定量', { category: '蛋白和细胞系', sub: '裂解液' }),
      slot('ev-markers', 'EV 标志物一抗', { category: '一抗', sub: 'WB抗体', application: 'WB' }),
      slot('ev-tubes', '低吸附管与储存', { category: '合成材料', sub: '管类与样本储存' }),
    ],
    prepItemQueries: {
      ...FLOW_PREP_QUERIES,
      'SCENE-FLOW-STRAINER': { category: '合成材料', sub: '过滤与分离耗材', search: '过滤器' },
      'SCENE-FLOW-BUFFER': { category: '化学试剂', sub: '常规化学试剂', search: 'PBS' },
    },
  },
  'proteomics-mass-spec': {
    slots: [
      slot('prot-lysate', '裂解液与提取', { category: '蛋白和细胞系', sub: '裂解液' }),
      slot('prot-assay', '定量与酶活检测', { category: '生化和细胞检测试剂盒', sub: '酶活检测试剂盒' }),
      slot('prot-sep', '除盐与层析耗材', { category: '合成材料', sub: '过滤与分离耗材', search: 'SPE' }),
      slot('prot-validation', '正交验证一抗', { category: '一抗', sub: '磷酸化抗体' }),
    ],
    prepItemQueries: PROT_PREP_QUERIES,
  },
  'small-animal-imaging': {
    slots: [
      slot('animal-probes', '荧光与成像探针', { category: '化学试剂', sub: '分子探针' }),
      slot('animal-equipment', '模型与成像设备', { category: '仪器设备', sub: '模型相关设备' }),
      slot('animal-optics', '光学成像仪器', { category: '仪器设备', sub: '光学仪器' }),
      slot('animal-tools', '给药与实验耗材', { category: '合成材料', sub: '专用实验耗材' }),
    ],
    prepItemQueries: ANIMAL_PREP_QUERIES,
  },
  'viral-delivery-lnp': {
    slots: [
      slot('viral-transfection', '转染与培养试剂', { category: '细胞生物学', sub: '细胞培养试剂', search: '转染' }),
      slot('viral-plasmid-purification', '质粒与核酸纯化', { category: '分子生物学', sub: '核酸纯化', search: '质粒' }),
      slot('viral-titer-qpcr', '滴度定量 PCR', { category: '分子生物学', sub: 'PCR试剂', search: 'qPCR' }),
      slot('viral-concentration', '超滤与浓缩耗材', { category: '合成材料', sub: '过滤与分离耗材', search: '超滤' }),
    ],
    prepItemQueries: VIRAL_PREP_QUERIES,
  },
  'protein-biophysics-tpd': {
    slots: [
      slot('biophys-recomb', '重组蛋白与靶标', { category: '蛋白和细胞系', sub: '重组蛋白' }),
      slot('biophys-compounds', '降解剂与小分子', { category: '分子生物学', sub: '小分子化合物' }),
      slot('biophys-tag-ab', '标签与互作抗体', { category: '一抗', sub: '标签抗体' }),
      slot('biophys-purification', '层析与超滤耗材', { category: '合成材料', sub: '过滤与分离耗材', search: '层析柱' }),
    ],
    prepItemQueries: BIOPHYS_PREP_QUERIES,
  },
  'cell-metabolism-death': {
    slots: [
      slot('metab-assays', '代谢检测试剂盒', { category: '生化和细胞检测试剂盒', sub: '代谢检测试剂盒' }),
      slot('metab-health', '活性与死亡检测', { category: '生化和细胞检测试剂盒', sub: '细胞健康检测试剂盒' }),
      slot('metab-probes', '线粒体与荧光探针', { category: '化学试剂', sub: '分子探针' }),
      slot('metab-inhibitors', '通路调控小分子', { category: '分子生物学', sub: '小分子化合物' }),
    ],
    prepItemQueries: METAB_PREP_QUERIES,
  },
  'neuroscience-model-organisms': {
    slots: [
      slot('neuro-ab', '神经标志物一抗', { category: '一抗', sub: 'IHC和成像抗体', application: 'IHC' }),
      slot('neuro-fluor-sec', '荧光偶联二抗', { category: '二抗', sub: '荧光偶联二抗' }),
      slot('neuro-factors', '神经营养与因子', { category: '蛋白和细胞系', sub: '细胞因子' }),
      slot('neuro-slides', '成像与模式生物耗材', { category: '合成材料', sub: '显微镜与成像耗材' }),
    ],
    prepItemQueries: NEURO_PREP_QUERIES,
  },
  'plant-biology': {
    slots: [
      slot('plant-extraction', '植物核酸提取纯化', { category: '分子生物学', sub: '核酸纯化' }),
      slot('plant-pcr', 'PCR 与扩增试剂', { category: '分子生物学', sub: 'PCR试剂' }),
      slot('plant-tag-ab', '标签与表达验证抗体', { category: '一抗', sub: '标签抗体' }),
      slot('plant-reagents', '转化与常规化学试剂', { category: '化学试剂', sub: '常规化学试剂' }),
    ],
    prepItemQueries: PLANT_PREP_QUERIES,
  },
};

export function getSceneMerchandisingProfile(sceneSlug: string): SceneMerchandisingProfile | null {
  return Object.hasOwn(SCENE_MERCHANDISING_PROFILES, sceneSlug)
    ? SCENE_MERCHANDISING_PROFILES[sceneSlug]
    : null;
}
