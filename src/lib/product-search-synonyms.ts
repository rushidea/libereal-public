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
 * Strictly equivalent bidirectional synonyms (same molecular target, chemical,
 * experiment method, or exact consumable). Never place broader/sibling concepts here.
 */
export const BIDIRECTIONAL_LAB_SYNONYMS: ReadonlyArray<readonly string[]> = [
  // Biomarkers, CD aliases, and Greek/hyphenated target equivalents
  ['PD-L1', 'PDL1', 'CD274', 'B7-H1'],
  ['PD-1', 'PD1', 'CD279'],
  ['CD31', 'PECAM-1', 'PECAM1'],
  ['CD90', 'Thy1', 'Thy-1'],
  ['β-actin', 'beta-actin', 'beta actin', 'ACTB'],
  ['TNF-α', 'TNF alpha', 'TNF-alpha', 'TNFα', 'TNFa'],
  ['IL-1β', 'IL-1 beta', 'IL-1b', 'IL1B'],
  ['IL-1α', 'IL-1 alpha', 'IL-1a', 'IL1A'],
  ['IFN-γ', 'IFN gamma', 'IFN-gamma', 'IFNg', 'IFNG'],
  ['IFN-α', 'IFN alpha', 'IFN-alpha', 'IFNA'],
  ['TGF-β', 'TGF beta', 'TGF-beta', 'TGFb', 'TGFB'],
  ['TGF-β1', 'TGF beta 1', 'TGF-beta1', 'TGFB1'],
  ['NF-κB', 'NF-kB', 'NFkB', 'NF kappa B'],
  ['Ki-67', 'Ki67', 'MKI67'],
  ['p53', 'TP53'],

  // Cell culture & reagents (strictly equivalent)
  ['胎牛血清', 'FBS', 'Fetal Bovine Serum'],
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
  ['磷酸化', 'Phospho'],
  ['一抗', 'Primary Antibody'],
  ['二抗', 'Secondary Antibody'],
  ['单抗', '单克隆抗体', 'Monoclonal'],
  ['多抗', '多克隆抗体', 'Polyclonal'],
  ['发光液', '显影液', 'ECL', '化学发光'],

  // Species & hosts
  ['人源', 'Human', '人'],
  ['小鼠', '鼠源', 'Mouse'],
  ['大鼠', 'Rat'],
  ['兔源', '兔抗', '兔', 'Rabbit'],
  ['山羊', '羊抗', 'Goat'],
  ['羊驼', 'Alpaca'],

  // Molecular biology
  ['反转录', '逆转录', 'cDNA'],
  ['qPCR', '定量PCR', '荧光定量'],
  ['跑胶', '电泳', 'SDS-PAGE', '凝胶'],
  ['分子量标准', 'Marker', 'Ladder'],
  ['限制性内切酶', '内切酶'],

  // Cell assays & common biochemicals
  ['CCK8', 'CCK-8'],
  ['凋亡', 'Annexin'],
  ['活性氧', 'ROS'],
  ['PBS', '磷酸盐缓冲液'],
  ['BSA', '牛血清白蛋白'],
  ['DMSO', '二甲基亚砜'],
  ['SDS', '十二烷基硫酸钠'],
  ['Tris', '三羟甲基氨基甲烷'],

  // Microbiology & culture media (standard textbook/GB abbreviations <-> names)
  ['PDA', '马铃薯葡萄糖', 'Potato Dextrose'],
  ['PDB', 'PD水', '马铃薯葡萄糖水', 'Potato Dextrose Broth'],
  ['PCA', '平板计数琼脂', 'Plate Count Agar'],
  ['MPC', '乳平板计数琼脂'],
  ['EMB', '伊红美蓝', 'Eosin Methylene Blue'],
  ['SDA', '沙氏葡萄糖琼脂', '沙氏琼脂', 'Sabouraud Dextrose Agar'],
  ['NA', '营养琼脂', 'Nutrient Agar'],
  ['NB', '营养肉汤', 'Nutrient Broth'],
  ['MAC', '麦康凯', 'MacConkey'],
  ['CT-SMAC', '改良山梨醇麦康凯'],
  ['XLD', '木糖赖氨酸脱氧胆盐'],
  ['TTB', '四硫磺酸钠煌绿'],
  ['SC', '亚硒酸盐胱氨酸'],
  ['SF', '亚硒酸盐增菌液'],
  ['BS', '亚硫酸铋琼脂'],
  ['TSA', '胰蛋白胨大豆琼脂', '胰酪胨大豆琼脂', '大豆酪蛋白琼脂', 'Tryptic Soy Agar'],
  ['TSB', '胰蛋白胨大豆肉汤', '胰酪胨大豆肉汤', '胰酪大豆胨液体培养基', 'Tryptic Soy Broth'],
  ['FTG', '液体硫乙醇酸盐培养基', '硫乙醇酸盐流体培养基', 'Fluid Thioglycollate'],
  ['BHI', '脑心浸出液', '脑心浸液', 'Brain Heart Infusion'],
  ['BHIA', '脑心浸液琼脂', '脑心浸出液琼脂'],
  ['BPW', '缓冲蛋白胨水', 'Buffered Peptone Water'],
  ['APW', '碱性蛋白胨水', 'Alkaline Peptone Water'],
  ['BGB', '亮绿乳糖胆盐'],
  ['BGLB', '煌绿乳糖胆盐'],
  ['EE肉汤', '肠道菌增菌肉汤', '煌绿胆盐葡萄糖肉汤'],
  ['LST', '月桂基硫酸盐胰蛋白胨'],
  ['TSI', '三糖铁'],
  ['CMM', '庖肉培养基'],
  ['VRBA', '结晶紫中性红胆盐琼脂'],
  ['VRBGA', '结晶紫中性红胆盐葡萄糖琼脂'],
  ['MYP', '甘露醇卵黄多粘菌素B琼脂'],
  ['TSC', '胰胨-亚硫酸盐-环丝氨酸'],
  ['TSSB', '胰酪胨大豆羊血琼脂'],
  ['TPGYT', '胰蛋白胨葡萄糖酵母浸膏肉汤'],
  ['PNCC', '蛋白胨-氯化钠-纤维二糖-多粘菌素E'],
  ['DFI', '阪崎肠杆菌显色培养基'],
  ['mCCDA', '改良CCD琼脂'],
  ['TB', 'Terrific Broth'],

  // Lab consumables
  ['枪头', '吸头', '移液器吸头'],
  ['滤芯枪头', '滤芯吸头'],
  ['EP管', '微量离心管'],
  ['离心管', 'Centrifuge Tube'],
  ['冻存管', '细胞冻存管'],
  ['酶标板', '微孔板'],
  ['培养板', '细胞培养板', '微孔板'],
  ['培养瓶', '细胞培养瓶'],
  ['培养皿', '细胞培养皿'],
  ['滤器', '过滤', '针头过滤器'],
  ['移液管', '血清移液管'],
  ['移液器', '移液枪', 'Pipette'],
];

/**
 * One-way concept expansions: broad user-intent phrases expand downward to
 * concrete products/targets, while specific targets (e.g. GAPDH, DMEM, BCA, PVDF)
 * NEVER expand upward or sideways into sibling products.
 */
export const ONE_WAY_CONCEPT_EXPANSIONS: Readonly<Record<string, readonly string[]>> = {
  内参: ['内参', 'GAPDH', 'Actin', 'Tubulin'],
  内参抗体: ['内参抗体', '内参', 'GAPDH', 'Actin', 'Tubulin'],
  血清: ['血清', 'FBS', 'Serum'],
  养细胞: ['养细胞', '细胞培养', '细胞生物学'],
  培养基: ['培养基', '培养液', 'Medium', 'DMEM', 'RPMI'],
  培养液: ['培养液', '培养基', 'Medium', 'DMEM', 'RPMI'],
  测蛋白浓度: ['测蛋白浓度', '蛋白定量', '蛋白浓度', 'BCA', 'Bradford'],
  蛋白定量: ['蛋白定量', 'BCA', 'Bradford'],
  蛋白浓度: ['蛋白浓度', '蛋白定量', 'BCA', 'Bradford'],
  封闭液: ['封闭液', '封闭', '脱脂奶粉'],
  裂解液: ['裂解液', 'RIPA', 'Lysis'],
  转印膜: ['转印膜', 'PVDF', 'NC膜'],
  提质粒: ['提质粒', '质粒提取', '质粒', 'Plasmid'],
  质粒提取: ['质粒提取', '质粒', 'Plasmid'],
  提rna: ['提RNA', 'RNA提取', 'RNA', 'TRIzol'],
  rna提取: ['RNA提取', 'RNA', 'TRIzol'],
  提dna: ['提DNA', 'DNA提取', 'DNA'],
  蓝枪头: ['蓝枪头', '移液器吸头', '吸头'],
  黄枪头: ['黄枪头', '移液器吸头', '吸头'],
  白枪头: ['白枪头', '移液器吸头', '吸头'],
  养细胞板: ['细胞培养板', '微孔板'],
};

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
  '马铃薯葡萄糖', '平板计数琼脂', '平板计数', '乳平板计数', '伊红美蓝', '沙氏葡萄糖',
  '沙氏琼脂', '沙氏', '营养琼脂', '营养肉汤', '麦康凯', '木糖赖氨酸', '脱氧胆盐',
  '四硫磺酸钠', '亚硒酸盐', '亚硫酸铋', '胰蛋白胨', '胰酪胨', '大豆酪蛋白',
  '硫乙醇酸盐', '脑心浸出液', '脑心浸液', '缓冲蛋白胨', '碱性蛋白胨', '亮绿乳糖',
  '煌绿乳糖', '肠道菌增菌', '月桂基', '三糖铁', '庖肉培养基', '结晶紫', '甘露醇',
  '羊血琼脂', '阪崎肠杆菌', '显色培养基', '琼脂', '肉汤',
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
  for (const group of BIDIRECTIONAL_LAB_SYNONYMS) {
    for (const item of group) add(item);
  }
  for (const key of Object.keys(ONE_WAY_CONCEPT_EXPANSIONS)) add(key);
  for (const [key, info] of Object.entries(brandDescriptions)) {
    add(key);
    add(info.name);
    for (const alias of info.aliases ?? []) add(alias);
  }

  return [...set].sort((a, b) => b.length - a.length || a.localeCompare(b));
})();

/**
 * Short ASCII microbiology/culture media abbreviations that must be matched on
 * word boundaries in core identity fields (not as substrings inside gene names
 * like NTPDase/GNPDA1/YPDA/SDAD1 or catalog prefixes like LB-CM-* / BS-PDB-*).
 */
export const BOUNDED_MEDIA_ABBREVIATIONS: ReadonlySet<string> = new Set([
  'pda', 'pdb', 'pca', 'mpc', 'emb', 'sda', 'na', 'nb', 'mac', 'ct-smac',
  'xld', 'ttb', 'sc', 'sf', 'bs', 'tsa', 'tsb', 'ftg', 'bhi', 'bhia',
  'bpw', 'apw', 'bgb', 'bglb', 'lst', 'tsi', 'cmm', 'vrba', 'vrbga',
  'myp', 'tsc', 'tssb', 'tpgyt', 'pncc', 'dfi', 'mccda', 'tb', 'lb', 'ypd', 'ypda', 'mrs',
]);

export function isBoundedMediaAbbreviation(term: string): boolean {
  return BOUNDED_MEDIA_ABBREVIATIONS.has(term.trim().toLowerCase());
}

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
  for (const group of BIDIRECTIONAL_LAB_SYNONYMS) registerGroup(group);

  return new Map(
    [...index.entries()].map(([key, bucket]) => [key, [...bucket]]),
  );
})();

const UNIT_PATTERN = /^(\d+(?:\.\d+)?)(ml|ul|μl|l|mg|ug|μg|g|kg|mm|um|μm|nm|cm|孔)$/i;
const COMPACT_CODE_PATTERN = /^([a-z]{2,6})(\d{1,3})$/i;
const CAS_RE = /^\d{2,7}-\d{2}-\d$/;

const GREEK_TO_LATIN: Readonly<Record<string, string>> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  κ: 'kappa',
};

const LATIN_TO_GREEK: Readonly<Record<string, string>> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  kappa: 'κ',
};

function expandGreekAndHyphenVariants(token: string, add: (candidate: string) => void): void {
  if (CAS_RE.test(token)) return;

  // Replace Greek letters with Latin words (with/without hyphen/space)
  if (/[αβγδκ]/.test(token)) {
    const latinHyphen = token
      .replace(/([A-Za-z0-9])([αβγδκ])/g, '$1-$2')
      .replace(/[αβγδκ]/g, (g) => GREEK_TO_LATIN[g] ?? g);
    add(latinHyphen);
    add(latinHyphen.replace(/-/g, ' '));
    add(token.replace(/[αβγδκ]/g, (g) => GREEK_TO_LATIN[g] ?? g));
  }

  // Replace Latin Greek words (alpha/beta/gamma/delta/kappa) with Greek letters
  const latinGreekRe = /(?<=^|[-_\s])(alpha|beta|gamma|delta|kappa)(?=$|[-_\s0-9])/gi;
  if (latinGreekRe.test(token)) {
    const withGreek = token.replace(latinGreekRe, (word) => LATIN_TO_GREEK[word.toLowerCase()] ?? word);
    add(withGreek);
    add(withGreek.replace(/\s+/g, '-'));
    add(token.replace(/\s+/g, '-'));
  }

  // Alphanumeric hyphenated bio-names / catalog codes (PD-L1 <-> PDL1, A5256-701 <-> A5256701, Bcl-2 <-> Bcl2)
  if (/^[a-zA-Z0-9αβγδκ]+(?:-[a-zA-Z0-9αβγδκ]+)+$/i.test(token) && !/^\d+(?:-\d+)+$/.test(token)) {
    add(token.replace(/-/g, ''));
  }
}

/**
 * Expand a single search token into bounded synonym & formatting variants.
 * Always keeps the original token first and caps total variants to keep SQL queries lean.
 */
export function expandSearchToken(token: string): string[] {
  const trimmed = token.trim();
  if (!trimmed) return [];

  const results: string[] = [];
  const seenLower = new Set<string>();
  const add = (candidate: string) => {
    const clean = candidate.trim();
    if (!clean || results.length >= MAX_TOKEN_VARIANTS) return;
    const key = clean.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    results.push(clean);
  };

  add(trimmed);
  const lower = trimmed.toLowerCase();

  // Unit spacing variants: "500ml" <-> "500 ml", "96孔" <-> "96 孔"
  const unitMatch = UNIT_PATTERN.exec(trimmed);
  if (unitMatch) {
    add(`${unitMatch[1]} ${unitMatch[2]}`);
    add(`${unitMatch[1]}${unitMatch[2].toLowerCase()}`);
    if (unitMatch[2].toLowerCase() === 'ul') {
      add(`${unitMatch[1]}μl`);
      add(`${unitMatch[1]} μl`);
    } else if (unitMatch[2].toLowerCase() === 'ug') {
      add(`${unitMatch[1]}μg`);
      add(`${unitMatch[1]} μg`);
    }
  }

  // Hyphenation variants for common short bio targets/assays: "cck8" -> "CCK-8", "il6" -> "IL-6"
  const compactMatch = COMPACT_CODE_PATTERN.exec(trimmed);
  if (compactMatch && !/^(?:ab|cd)\d+$/i.test(trimmed)) {
    add(`${compactMatch[1].toUpperCase()}-${compactMatch[2]}`);
  }

  const groupMatches = SYNONYM_INDEX.get(lower);
  if (groupMatches) {
    for (const candidate of groupMatches) add(candidate);
  }

  if (Object.hasOwn(ONE_WAY_CONCEPT_EXPANSIONS, lower)) {
    for (const candidate of ONE_WAY_CONCEPT_EXPANSIONS[lower]) add(candidate);
  }

  expandGreekAndHyphenVariants(trimmed, add);

  return results;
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
  for (const group of BIDIRECTIONAL_LAB_SYNONYMS) {
    for (const entry of group) addFromText(entry);
  }

  return [...words];
}
