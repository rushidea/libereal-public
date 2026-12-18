import { brandDescriptions } from '@/data/brands';
import { productCategories } from '@/data/categories';

const MAX_TOKEN_VARIANTS = 6;

/**
 * Bidirectional brand & sub-brand alias groups (public catalog entities only).
 * Used for both query synonym expansion and spell-correction dictionary seeding.
 */
export const BRAND_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = [
  ['Thermo Fisher', 'Thermo Fisher Scientific', 'Thermo', 'Thermo Scientific', '赛默飞'],
  ['Gibco', '吉布科', '吉博科'],
  ['Invitrogen', '英杰'],
  ['Fisher BioReagents', 'Fisher'],
  ['Abcam', '艾博抗'],
  ['Sigma-Aldrich', 'Sigma', 'Aldrich', 'MilliporeSigma', 'Millipore', 'Merck', '西格玛', '默克'],
  ['CST', 'Cell Signaling', 'Cell Signaling Technology'],
  ['Biosharp', '白鲨'],
  ['Labselect', '甄选'],
  ['Proteintech', 'Proteintech Group', 'PTG', '武汉三鹰', '三鹰'],
  ['Dojindo', '同仁', '同仁化学'],
  ['近岸蛋白', 'NovoProtein'],
  ['Abcepta'],
  ['Corning', '康宁'],
  ['Eppendorf', '艾本德'],
  ['Beyotime', '碧云天'],
  ['Vazyme', '诺唯赞'],
  ['Takara', '宝生物'],
  ['Bio-Rad', '伯乐'],
  ['Roche', '罗氏'],
  ['QIAGEN', '凯杰'],
];

/**
 * Bidirectional natural-language biomedical/lab synonym groups.
 * Maps everyday researcher phrasing to canonical catalog vocabulary.
 */
export const LAB_SYNONYM_GROUPS: ReadonlyArray<readonly string[]> = [
  // Cell culture & serum
  ['胎牛血清', 'FBS', 'Fetal Bovine Serum'],
  ['血清', 'FBS', 'Serum'],
  ['养细胞', '细胞培养', '细胞生物学'],
  ['培养基', '培养液', 'Medium', 'DMEM', 'RPMI'],
  ['胰酶', '胰蛋白酶', 'Trypsin'],
  ['双抗', '青霉素', '链霉素', 'Pen-Strep'],
  ['冻存液', '细胞冻存'],
  ['基质胶', 'Matrigel'],
  ['支原体', 'Mycoplasma'],

  // Antibodies & immunoassays
  ['WB', 'Western Blot', '免疫印迹'],
  ['IHC', '免疫组化'],
  ['IF', '免疫荧光'],
  ['FC', 'FACS', '流式', '流式细胞'],
  ['IP', '免疫沉淀'],
  ['ChIP', '染色质免疫沉淀'],
  ['ELISA', '酶联免疫'],
  ['内参', 'GAPDH', 'Actin', 'Tubulin'],
  ['磷酸化', 'Phospho'],
  ['一抗', 'Primary Antibody'],
  ['二抗', 'Secondary Antibody'],
  ['单抗', '单克隆抗体', 'Monoclonal'],
  ['多抗', '多克隆抗体', 'Polyclonal'],
  ['发光液', '显影液', 'ECL', '化学发光'],
  ['测蛋白浓度', '蛋白定量', '蛋白浓度', 'BCA', 'Bradford'],
  ['封闭液', '封闭', '脱脂奶粉'],
  ['蛋白酶抑制剂', '磷酸酶抑制剂', 'Cocktail'],
  ['裂解液', 'RIPA', 'Lysis'],

  // Species & hosts
  ['人源', 'Human', '人'],
  ['小鼠', '鼠源', 'Mouse'],
  ['大鼠', 'Rat'],
  ['兔源', '兔抗', '兔', 'Rabbit'],
  ['山羊', '羊抗', 'Goat'],
  ['羊驼', 'Alpaca'],

  // Molecular biology
  ['提质粒', '质粒提取', '质粒', 'Plasmid'],
  ['提RNA', 'RNA提取', 'RNA', 'TRIzol'],
  ['提DNA', 'DNA提取', 'DNA'],
  ['反转录', '逆转录', 'cDNA'],
  ['qPCR', '定量PCR', '荧光定量'],
  ['跑胶', '电泳', 'SDS-PAGE', '凝胶'],
  ['分子量标准', 'Marker', 'Ladder'],
  ['限制性内切酶', '内切酶'],

  // Cell assays & common biochemicals
  ['CCK8', 'CCK-8', '细胞增殖'],
  ['凋亡', 'Annexin'],
  ['活性氧', 'ROS'],
  ['PBS', '磷酸盐缓冲液'],
  ['BSA', '牛血清白蛋白'],
  ['DMSO', '二甲基亚砜'],
  ['SDS', '十二烷基硫酸钠'],
  ['Tris', '三羟甲基氨基甲烷'],

  // Lab consumables
  ['枪头', '吸头', '移液器吸头'],
  ['蓝枪头', '黄枪头', '白枪头', '移液器吸头', '吸头'],
  ['滤芯枪头', '滤芯吸头'],
  ['EP管', '微量离心管', '离心管'],
  ['离心管', 'Centrifuge Tube'],
  ['冻存管', '细胞冻存管'],
  ['酶标板', '微孔板'],
  ['培养板', '细胞培养板', '微孔板'],
  ['养细胞板', '细胞培养板', '微孔板'],
  ['培养瓶', '细胞培养瓶'],
  ['培养皿', '细胞培养皿'],
  ['滤器', '过滤', '针头过滤器'],
  ['移液管', '血清移液管'],
  ['移液器', '移液枪', 'Pipette'],
  ['转印膜', 'PVDF', 'NC膜'],
];

/**
 * Additional multi-character CJK domain words for greedy longest-match
 * segmentation on unspaced Chinese natural-language queries.
 */
const EXTRA_CJK_TERMS: readonly string[] = [
  '细胞培养板', '细胞培养瓶', '细胞培养皿', '细胞培养液', '细胞培养基',
  '细胞冻存液', '细胞冻存管', '细胞生物学', '细胞增殖', '细胞凋亡',
  '测蛋白浓度', '胎牛血清', '小牛血清', '马血清', '山羊血清',
  '巴西血源', '澳洲血源', '北美血源', '南美血源', '乌拉圭',
  '蛋白定量', '蛋白浓度', '蛋白酶抑制剂', '磷酸酶抑制剂', '牛血清白蛋白',
  '磷酸盐缓冲液', '胰蛋白酶', '抗体稀释液', '显影液', '发光液', '封闭液',
  '裂解液', '缓冲液', '培养基', '培养液', '培养板', '培养瓶', '培养皿',
  '养细胞', '微量离心管', '移液器吸头', '滤芯吸头', '滤芯枪头',
  '低吸附', '无酶无菌', '无热源', '热灭活', '免疫印迹', '免疫组化',
  '免疫荧光', '免疫沉淀', '酶联免疫', '流式细胞', '质粒提取', '提质粒',
  '分子量标准', '限制性内切酶', '反转录', '逆转录', '活性氧',
  '吉布科', '吉博科', '赛默飞', '艾博抗', '西格玛', '武汉三鹰', '近岸蛋白', '同仁化学',
  '优级', '特级', '南美', '巴西', '澳洲', '北美', '国产', '进口',
  '无菌', '滤芯', '灭菌', '无酶', '冻存', '冻干', '现货', '原装',
  '试剂盒', '一抗', '二抗', '单抗', '多抗', '内参', '抗体', '抗原',
  '血清', '蛋白', '多肽', '酶标板', '微孔板', '离心管', '冻存管',
  '吸头', '枪头', '移液器', '移液枪', '滤器', '滤膜', '载玻片', '试管',
  '锥形瓶', '试剂瓶', '烧杯', '量筒', '质粒', '核酸', '电泳', '跑胶',
  '凝胶', '试剂', '耗材', '标准品', '抑制剂', '拮抗剂', '激动剂',
  '磷酸化', '荧光', '偶联', '标记', '纯化', '提取', '定量', '检测',
  '凋亡', '双抗', '胰酶', '基质胶', '支原体', '小鼠', '大鼠', '人源',
  '鼠源', '兔源', '山羊', '兔', '人', '鼠', '羊',
];

function buildCategoryTerms(): string[] {
  const terms: string[] = [];
  for (const category of productCategories) {
    terms.push(category.name);
    for (const sub of category.sub) {
      terms.push(sub.name);
      if (sub.child) {
        for (const child of sub.child) {
          terms.push(...child.split(/[/、]/).map((part) => part.trim()).filter(Boolean));
        }
      }
    }
  }
  return terms;
}

const CJK_ONLY_RE = /^[\u4e00-\u9fff]{2,}$/;

export const DOMAIN_CJK_TERMS: readonly string[] = (() => {
  const set = new Set<string>();
  const add = (value: string) => {
    const trimmed = value.trim();
    if (CJK_ONLY_RE.test(trimmed)) set.add(trimmed);
  };

  for (const term of EXTRA_CJK_TERMS) add(term);
  for (const term of buildCategoryTerms()) add(term);
  for (const group of BRAND_ALIAS_GROUPS) {
    for (const item of group) add(item);
  }
  for (const group of LAB_SYNONYM_GROUPS) {
    for (const item of group) add(item);
  }
  for (const [key, info] of Object.entries(brandDescriptions)) {
    add(key);
    add(info.name);
    for (const alias of info.aliases ?? []) add(alias);
  }

  return [...set].sort((a, b) => b.length - a.length || a.localeCompare(b));
})();

const SYNONYM_INDEX: Map<string, readonly string[]> = (() => {
  const index = new Map<string, Set<string>>();
  const registerGroup = (group: readonly string[]) => {
    for (const rawTerm of group) {
      const key = rawTerm.trim().toLowerCase();
      if (!key) continue;
      let bucket = index.get(key);
      if (!bucket) {
        bucket = new Set<string>();
        index.set(key, bucket);
      }
      for (const candidate of group) {
        const trimmed = candidate.trim();
        if (trimmed) bucket.add(trimmed);
      }
    }
  };

  for (const group of BRAND_ALIAS_GROUPS) registerGroup(group);
  for (const group of LAB_SYNONYM_GROUPS) registerGroup(group);

  return new Map(
    [...index.entries()].map(([key, bucket]) => [key, [...bucket]]),
  );
})();

const UNIT_PATTERN = /^(\d+(?:\.\d+)?)(ml|ul|μl|l|mg|ug|μg|g|kg|mm|um|μm|nm|cm|孔)$/i;
const COMPACT_CODE_PATTERN = /^([a-z]{2,6})(\d{1,3})$/i;

/**
 * Expand a single search token into bounded synonym & formatting variants.
 * Always keeps the original token first and caps total variants to keep SQL queries lean.
 */
export function expandSearchToken(token: string): string[] {
  const trimmed = token.trim();
  if (!trimmed) return [];

  const results = new Set<string>([trimmed]);
  const lower = trimmed.toLowerCase();

  // Unit spacing variants: "500ml" <-> "500 ml", "96孔" <-> "96 孔"
  const unitMatch = UNIT_PATTERN.exec(trimmed);
  if (unitMatch) {
    results.add(`${unitMatch[1]} ${unitMatch[2]}`);
    results.add(`${unitMatch[1]}${unitMatch[2].toLowerCase()}`);
    if (unitMatch[2].toLowerCase() === 'ul') {
      results.add(`${unitMatch[1]}μl`);
      results.add(`${unitMatch[1]} μl`);
    } else if (unitMatch[2].toLowerCase() === 'ug') {
      results.add(`${unitMatch[1]}μg`);
      results.add(`${unitMatch[1]} μg`);
    }
  }

  // Hyphenation variants for common short bio targets/assays: "cck8" -> "CCK-8", "il6" -> "IL-6"
  const compactMatch = COMPACT_CODE_PATTERN.exec(trimmed);
  if (compactMatch && !/^ab\d+$/i.test(trimmed)) {
    results.add(`${compactMatch[1].toUpperCase()}-${compactMatch[2]}`);
  }
  if (trimmed.includes('-') && /^[a-z]+-\d+$/i.test(trimmed)) {
    results.add(trimmed.replace('-', ''));
  }

  const groupMatches = SYNONYM_INDEX.get(lower);
  if (groupMatches) {
    for (const candidate of groupMatches) {
      if (results.size >= MAX_TOKEN_VARIANTS) break;
      results.add(candidate);
    }
  }

  return [...results].slice(0, MAX_TOKEN_VARIANTS);
}

const ASCII_WORD_RE = /^[a-zA-Z][a-zA-Z0-9-]{2,}$/;

/**
 * Static dictionary words for spell correction (merged with dynamic DB terms at runtime).
 */
export function getStaticFuzzyDictionary(): string[] {
  const words = new Set<string>();
  const addFromText = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (ASCII_WORD_RE.test(trimmed)) words.add(trimmed);
    for (const part of trimmed.split(/[\s/&,]+/)) {
      if (ASCII_WORD_RE.test(part)) words.add(part);
    }
  };

  for (const [key, info] of Object.entries(brandDescriptions)) {
    addFromText(key);
    addFromText(info.name);
    for (const alias of info.aliases ?? []) addFromText(alias);
    for (const sb of info.subBrands ?? []) addFromText(sb.name);
  }
  for (const group of BRAND_ALIAS_GROUPS) {
    for (const entry of group) addFromText(entry);
  }
  for (const group of LAB_SYNONYM_GROUPS) {
    for (const entry of group) addFromText(entry);
  }

  return [...words];
}
