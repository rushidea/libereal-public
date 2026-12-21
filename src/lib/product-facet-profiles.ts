import { productCategories } from '@/data/categories';
import { canonicalizeCategoryName } from '@/data/category-aliases';

export type FacetKind = 'category' | 'type' | 'host' | 'application' | 'species'
  | 'storageTemp' | 'purity' | 'brand' | 'availability' | 'attribute';

export const PRODUCT_ATTRIBUTE_FACET_REGISTRY = {
  clonality: '克隆性',
  conjugate: '偶联标记',
  isotype: '亚型',
  targetSpecies: '抗目标种属',
  sampleType: '样本类型',
  expressionSystem: '表达系统',
  tag: '蛋白标签',
  detectionMethod: '检测方法',
  pathway: '信号通路',
  grade: '试剂级别',
  sterility: '洁净/无菌级别',
  material: '材质',
  volume: '容积/规格',
  equipmentType: '设备类型',
  tempRange: '温区/通量',
} as const;

export type ProductAttributeFacetKey = keyof typeof PRODUCT_ATTRIBUTE_FACET_REGISTRY;
export type FacetFilterKey = Exclude<FacetKind, 'availability' | 'attribute'>
  | 'subBrand' | 'inStock' | 'promotion' | `attr.${string}`;

export interface FacetOption {
  value: string;
  label: string;
  count: number;
  selected: boolean;
  subOptions?: FacetOption[];
}

interface FacetGroupDefinition {
  key: FacetFilterKey | 'availability';
  kind: FacetKind;
  label: string;
  mode: 'single' | 'multi' | 'boolean';
  defaultVisibleCount: number;
}

export interface FacetGroup extends FacetGroupDefinition {
  options: FacetOption[];
}

export interface FacetProfile {
  label: string;
  dimensions: readonly FacetGroupDefinition[];
  attributeKeys: readonly ProductAttributeFacetKey[];
}

export interface ResolvedFacetContext {
  mode: 'explicit' | 'inferred' | 'mixed';
  profileKey: keyof typeof FACET_PROFILES;
  profileLabel: string;
  category?: string;
  subcategory?: string;
}

function dimension(
  key: Exclude<FacetKind, 'attribute'>,
  label: string,
  mode: FacetGroupDefinition['mode'] = 'multi',
): FacetGroupDefinition {
  return { key, kind: key, label, mode, defaultVisibleCount: key === 'brand' ? 10 : 8 };
}

const category = dimension('category', '产品分类', 'single');
const brand = dimension('brand', '品牌');
const availability = dimension('availability', '供应与活动', 'boolean');
const application = dimension('application', '实验应用');
const reactivity = dimension('species', '反应种属');
const species = dimension('species', '适用种属');
const host = dimension('host', '宿主来源');
const storage = dimension('storageTemp', '储存温度');
const purity = dimension('purity', '纯度');
const type = dimension('type', '细分类型');
const mixed = [category, brand, availability];

export const AVAILABILITY_FACET_OPTIONS = {
  inStock: '仅看现货',
  promotion: '仅看促销',
} as const;

export const FACET_PROFILES = {
  'default-mixed': { label: '通用筛选', dimensions: mixed, attributeKeys: [] },
  一抗: { label: '一抗', dimensions: [application, reactivity, host, brand, availability], attributeKeys: ['clonality', 'conjugate', 'isotype'] },
  二抗: { label: '二抗', dimensions: [host, reactivity, application, brand, availability], attributeKeys: ['conjugate', 'targetSpecies'] },
  ELISA试剂盒: { label: 'ELISA试剂盒', dimensions: [dimension('type', '检测靶标'), species, brand, storage, availability], attributeKeys: ['sampleType'] },
  蛋白和细胞系: { label: '蛋白和细胞系', dimensions: [species, purity, storage, application, brand, availability], attributeKeys: ['expressionSystem', 'tag'] },
  生化和细胞检测试剂盒: { label: '生化和细胞检测试剂盒', dimensions: [type, application, species, storage, brand, availability], attributeKeys: ['detectionMethod'] },
  样本制备和检测试剂盒: { label: '样本制备和检测试剂盒', dimensions: [type, application, storage, brand, availability], attributeKeys: ['sampleType'] },
  '分子生物学::小分子化合物': { label: '小分子化合物', dimensions: [dimension('type', '作用机制'), purity, storage, brand, availability], attributeKeys: ['pathway', 'grade'] },
  分子生物学: { label: '分子生物学', dimensions: [type, application, storage, brand, availability], attributeKeys: ['grade'] },
  化学试剂: { label: '化学试剂', dimensions: [dimension('purity', '纯度与级别'), storage, brand, availability], attributeKeys: ['grade'] },
  细胞生物学: { label: '细胞生物学', dimensions: [type, storage, brand, availability], attributeKeys: ['sterility'] },
  微生物学: { label: '微生物学', dimensions: [type, storage, brand, availability], attributeKeys: ['sterility', 'grade'] },
  合成材料: { label: '合成材料', dimensions: [dimension('type', '耗材细分'), brand, availability], attributeKeys: ['material', 'volume', 'sterility'] },
  仪器设备: { label: '仪器设备', dimensions: [dimension('type', '设备细分'), brand, availability], attributeKeys: ['equipmentType', 'tempRange'] },
  抗体偶联试剂盒: { label: '抗体偶联试剂盒', dimensions: [dimension('type', '标记/类型'), application, storage, brand, availability], attributeKeys: ['conjugate'] },
  新产品: { label: '新产品', dimensions: mixed, attributeKeys: [] },
} as const satisfies Record<string, FacetProfile>;

type CategoryCount = { category: string | null; count: number };

function knownProfile(key: string): key is keyof typeof FACET_PROFILES {
  return Object.hasOwn(FACET_PROFILES, key);
}

export function resolveFacetProfile({
  category: explicitCategory,
  subcategory,
  categoryDistribution = [],
}: {
  category?: string;
  subcategory?: string;
  categoryDistribution?: readonly CategoryCount[];
} = {}): ResolvedFacetContext {
  const normalizedCategory = explicitCategory ? canonicalizeCategoryName(explicitCategory) : '';
  const cat = normalizedCategory || (subcategory
    ? productCategories.find((item) => item.sub.some((sub) => sub.name === subcategory))?.name
    : undefined);
  const context = (
    mode: ResolvedFacetContext['mode'],
    profileKey: ResolvedFacetContext['profileKey'],
    category?: string,
  ): ResolvedFacetContext => ({
    mode,
    profileKey,
    profileLabel: FACET_PROFILES[profileKey].label,
    ...(category ? { category } : {}),
    ...(subcategory ? { subcategory } : {}),
  });

  if (cat || subcategory) {
    const subProfile = `${cat}::${subcategory}`;
    if (cat && subcategory && knownProfile(subProfile)) return context('explicit', subProfile, cat);
    return context('explicit', cat && knownProfile(cat) ? cat : 'default-mixed', cat);
  }

  const mergedCounts = new Map<string, number>();
  let total = 0;
  for (const entry of categoryDistribution) {
    total += entry.count;
    const key = entry.category ? canonicalizeCategoryName(entry.category) : '';
    if (key) mergedCounts.set(key, (mergedCounts.get(key) ?? 0) + entry.count);
  }
  const dominant = [...mergedCounts.entries()].find(([, count]) => count >= total * 0.75)?.[0];
  if (total > 0 && dominant && knownProfile(dominant)) {
    return context('inferred', dominant, dominant);
  }
  return context('mixed', 'default-mixed');
}

export function getFacetGroupDefinitions(profile: FacetProfile): FacetGroupDefinition[] {
  return [
    ...profile.dimensions,
    ...profile.attributeKeys.map((key): FacetGroupDefinition => ({
      kind: 'attribute',
      key: `attr.${key}`,
      label: PRODUCT_ATTRIBUTE_FACET_REGISTRY[key],
      mode: 'multi',
      defaultVisibleCount: 8,
    })),
  ];
}

export function getAllowedFilterKeysForProfile(profile: FacetProfile): ReadonlySet<FacetFilterKey> {
  return new Set(getFacetGroupDefinitions(profile).flatMap(({ key }): FacetFilterKey[] => {
    if (key === 'availability') return ['inStock', 'promotion'];
    if (key === 'brand') return ['brand', 'subBrand'];
    return [key];
  }));
}

export function safeParseStringArray(input: string | null | undefined): string[] {
  if (!input) return [];
  try {
    const parsed: unknown = JSON.parse(input);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

const speciesAliases = [
  ['Human', '人', '人类'], ['Mouse', '小鼠', 'Mice'], ['Rat', '大鼠', 'Rats'],
  ['Rabbit', '兔', '兔子'], ['Pig', '猪', 'Swine'], ['Monkey', '猴', '猴子', 'Mk'],
  ['Zebrafish', '斑马鱼'], ['Chicken', '鸡'], ['Bovine', '牛', 'Cow'],
  ['Goat', '羊', 'Sheep', '山羊', '绵羊'], ['Hamster', '仓鼠'],
  ['Dog', '犬', 'Canine', '狗'], ['Guinea Pig', '豚鼠', 'Cavy'],
  ['Cat', '猫', 'Feline'], ['Horse', '马', 'Equine'],
  ['Yeast', '酵母', 'S. cerevisiae', 'Saccharomyces cerevisiae'],
  ['Drosophila', '果蝇', 'D. melanogaster', 'Drosophila melanogaster'],
  ['E. coli', '大肠杆菌', 'Escherichia coli'],
  ['C. elegans', '秀丽隐杆线虫', 'Caenorhabditis elegans'],
  ['通用', '通用', 'Universal', 'All Species Expected', 'All Species', 'Species independent'],
];
const speciesByAlias = new Map(speciesAliases.flatMap((aliases) => [
  ...aliases.map((alias) => [alias.toLowerCase(), aliases] as const),
  [`${aliases[1]} (${aliases[0]})`.toLowerCase(), aliases] as const,
]));

export function normalizeSpeciesToken(value: string): string | null {
  const token = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const known = speciesByAlias.get(token.toLowerCase());
  if (known) return known[0];
  if (token.length < 2 || token.length > 48 || /折|%|^\p{Number}|^(?:discount|unknown|n\/a|na|none|未注明|未知)$/iu.test(token)) return null;
  if (!/^\p{Letter}[\p{Letter}\p{Mark}\s().'-]*$/u.test(token)) return null;
  return token;
}

export function splitSpeciesValues(value: string | readonly string[] | null | undefined): string[] {
  const values = typeof value === 'string' ? [value] : value ?? [];
  const tokens = values.flatMap((entry) => entry.split(/[,，、;；/／\n]+/u));
  return [...new Set(tokens.map(normalizeSpeciesToken).filter((token): token is string => token !== null))];
}

export function expandSpeciesQueryTokens(values: string | readonly string[]): string[] {
  return [...new Set(splitSpeciesValues(values).flatMap((token) => {
    const aliases = speciesByAlias.get(token.toLowerCase());
    return aliases ? [...aliases, formatSpeciesLabel(token)] : [token];
  }))];
}

export function formatSpeciesLabel(value: string): string {
  const aliases = speciesByAlias.get(value.toLowerCase());
  return aliases && aliases[0] !== aliases[1] ? `${aliases[1]} (${aliases[0]})` : value;
}

const applicationAliases: ReadonlyArray<readonly [string, ...string[]]> = [
  ['WB', 'Western Blot', 'Western Blotting', 'WesternBlot', 'Fluorescent Western', 'Western'],
  ['Simple Western'],
  [
    'ELISA', 'Sandwich ELISA', 'Indirect ELISA', 'I-ELISA', 'sELISA', 'Sandwich',
    'Competitive ELISA', 'In-Cell ELISA', 'Peptide ELISA', 'Peptide ELISA (DELFIA)',
    'ELISA and/or ELISA-like Assays',
  ],
  ['IHC', 'Immunohistochemistry', 'IHC - Wmt', 'IHC (PFA fixed)', 'Immunohistochemistry (PFA fixed)'],
  ['IHC-P', 'Immunohistochemistry (Paraffin)', 'IHC (Paraffin)', 'IHC Leica Bond', 'IHC-DISCOVERY'],
  ['IHC-Fr', 'Immunohistochemistry (Frozen)', 'Immunohistochemistry (Free-floating)', 'IHC-FoFr'],
  ['mIHC', 'Multiplex Immunohistochemistry', 'Multiplex IHC'],
  [
    'IF/ICC',
    'IF',
    'ICC/IF',
    'ICC',
    'Immunofluorescence',
    'Immunofluorescence (Immunocytochemistry)',
    'Immunocytochemistry/Immunofluorescence',
    'Immunofluorescence (Frozen)',
    'Immunocytochemistry',
    'Fluorescence Microscopy',
  ],
  ['IP', 'Immunoprecipitation'],
  [
    'Flow Cytometry', 'Flow Cytometry (Fixed/Permeabilized)', 'Flow Cytometry (Intracellular)',
    'Flow Cytometry (Live)', 'Flow Cyt (Intra)', 'Flow Cyt', 'FC', 'FACS',
  ],
  ['ChIP', 'CHIP', 'Chromatin IP', 'Chromatin Immunoprecipitation', 'ChIP/Chip'],
  ['ChIP-seq', 'Chromatin IP-seq'],
  ['CUT&RUN', 'ChIC/CUT&RUN-seq'],
  ['CUT&Tag', 'Cut&Tag', 'CUT&Tag-seq'],
  ['Dot Blot', 'Dot blot', 'Dot', 'DNA Dot Blot', 'RNA Dot Blot'],
  ['Functional Studies', 'FuncS', 'Functional'],
  ['Mass Spectrometry', 'Mass Spec'],
  ['Peptide Array', 'PepArr'],
  ['Single Cell Analysis', "Single Cell Analysis - InTraSeq 3'"],
  ['eCLIP'],
];
export const APPLICATION_PARENT_CHILDREN: Readonly<Record<string, readonly string[]>> = {
  IHC: ['IHC-P', 'IHC-Fr'],
};
const applicationByAlias = new Map(applicationAliases.flatMap((aliases) =>
  aliases.map((alias) => [alias.toLowerCase(), aliases] as const),
));
const excludedApplicationTokens = new Set([
  'target/specificity', 'purification', 'description', 'epitope specificity',
  'background descriptions', 'shipping condition', 'shipping', 'post-translational modifications',
  'packing specification', 'conjugation', 'detection principle', 'antibody specificity',
  'specificity', 'species reactivity', 'host species', 'isotype', 'storage', 'immunogen',
  'bl', 'id', 'im', 'ie', 'did', 'ia', 'agg', 'ap', 'sds-page',
]);

/** Canonicalize application tags, dropping scraped metadata headings and placeholders. */
export function normalizeApplicationToken(value: string): string | null {
  const token = value.split(':')[0].replace(/[™®]/g, '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (token.length < 2 || token.length > 80) return null;
  const lower = token.toLowerCase();
  if (
    excludedApplicationTokens.has(lower)
    || /折|^[\d.%]+$|^(?:discount\b|n\/a|na|none|null|unknown|untested|n\.?t\.?|not\s+tested|未知|未注明|不适用|无)$/iu.test(token)
  ) {
    return null;
  }
  const known = applicationByAlias.get(lower);
  if (known) return known[0];
  if (!/^non[-\s]?elisa/iu.test(lower) && /\belisa\b/iu.test(lower)) return 'ELISA';
  if (token.length > 48 || !/\p{Letter}/u.test(token)) return null;
  return token;
}

export function splitApplicationValues(value: string | readonly string[] | null | undefined): string[] {
  const values = typeof value === 'string' ? [value] : value ?? [];
  const deduped = new Map<string, string>();
  for (const entry of values) {
    const normalized = normalizeApplicationToken(entry);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (!deduped.has(key)) deduped.set(key, normalized);
  }
  return [...deduped.values()];
}

export function expandCanonicalApplicationFilterValues(values: string | readonly string[]): string[] {
  const canonical = splitApplicationValues(values);
  const deduped = new Map<string, string>();
  const add = (token: string) => {
    const key = token.toLowerCase();
    if (!deduped.has(key)) deduped.set(key, token);
  };
  for (const token of canonical) {
    add(token);
    const children = Object.hasOwn(APPLICATION_PARENT_CHILDREN, token)
      ? APPLICATION_PARENT_CHILDREN[token]
      : undefined;
    if (children) {
      for (const child of children) add(child);
    }
  }
  return [...deduped.values()];
}

export function expandApplicationQueryTokens(values: string | readonly string[]): string[] {
  return [...new Set(expandCanonicalApplicationFilterValues(values).flatMap((token) => {
    const aliases = applicationByAlias.get(token.toLowerCase());
    return aliases ? [...aliases] : [token];
  }))];
}

const hostAliases: ReadonlyArray<readonly [string, ...string[]]> = [
  ['Rabbit', 'Rabblt', 'Polyclonal, Rabbit,IgG'],
  ['Mouse', 'Monoclonal, Mouse'],
  ['Rat', 'Rat Lewis'],
  ['Goat'], ['Chicken'], ['Sheep'], ['Donkey'], ['Guinea Pig'],
  ['Armenian Hamster'], ['Hamster'], ['Human'], ['Human/Mouse Chimeric'],
  ['Llama'], ['Alpaca'], ['Horse'], ['Feline'],
];
const hostByAlias = new Map(hostAliases.flatMap((aliases) =>
  aliases.map((alias) => [alias.toLowerCase(), aliases] as const),
));
const excludedHostTokens = new Set([
  'recombinant', 'cho cells', 'cho cell', 'cho', 'hek293', 'hek 293', 'e. coli', 'ga',
]);

/** Canonicalize host species values, filtering expression-system and noise labels. */
export function normalizeHostToken(value: string): string | null {
  const token = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!token || token.length > 48) return null;
  const lower = token.toLowerCase();
  if (
    excludedHostTokens.has(lower)
    || /折|^[\d.%]+$|^(?:discount\b|n\/a|na|none|null|unknown|未知|未注明|不适用|无)$/iu.test(token)
  ) {
    return null;
  }
  const known = hostByAlias.get(lower);
  if (known) return known[0];
  return /^[A-Za-z][A-Za-z\s/-]*$/.test(token) ? token : null;
}

export function expandHostQueryTokens(values: readonly string[]): string[] {
  return [...new Set(values.flatMap((entry) => {
    const normalized = normalizeHostToken(entry);
    if (!normalized) return [];
    const aliases = hostByAlias.get(normalized.toLowerCase());
    return aliases ? [...aliases, ...aliases.map((alias) => alias.toLowerCase())] : [normalized];
  }))];
}

export const STORAGE_TEMP_QUERY_VALUES = {
  '-80°C': ['-80°C', '-80℃', '-80 °C', '-80 ℃', '-80C', '-80度'],
  '-20°C': ['-20°C', '-20℃', '-20 °C', '-20 ℃', '-20C', '-20度'],
  '2-8°C': ['2-8°C', '2-8℃', '2–8°C', '2~8℃', '2至8℃', '4°C', '4℃', '4 °C', '4 ℃', '4C', '4度'],
  室温: ['室温', '常温', '室温保存', '常温保存', 'RT', 'rt', 'Room Temperature', 'room temperature', 'Room Temp', 'room temp'],
} as const;
export type StorageTempBucket = keyof typeof STORAGE_TEMP_QUERY_VALUES;

export function normalizeStorageTempBucket(value: string): StorageTempBucket | null {
  const token = value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '').replace(/[−–—]/g, '-');
  if (/^(?:室温|常温)(?:保存|储存)?$|^(?:rt|roomtemperature|roomtemp\.?)$/.test(token)) return '室温';
  if (/^-80(?:°?c|°|度)?$/.test(token)) return '-80°C';
  if (/^-20(?:°?c|°|度)?$/.test(token)) return '-20°C';
  if (/^(?:4|2(?:°?c|°|度)?[-~至到]8)(?:°?c|°|度)?$/.test(token)) return '2-8°C';
  return null;
}

const purityAliases: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:affinity\s+purifi(?:cation|ed)(?:\s+by)?\s+protein\s*a\s*[\/&]\s*g|protein\s*a\s*[\/&]\s*g(?:\s+affinity)?\s+purifi(?:ed|cation)|the\s+antibody\s+was\s+purified\s+by\s+protein\s*a\s*[\/&]\s*g\s+affinity\s+chromatography\.?)$/iu, 'Protein A/G Affinity'],
  [/^(?:affinity\s+purifi(?:cation|ed)(?:\s+by)?\s+protein\s*a|protein\s*a(?:\s+affinity)?\s+purifi(?:ed|cation))$/iu, 'Protein A Affinity'],
  [/^(?:affinity\s+purifi(?:cation|ed)(?:\s+by)?\s+protein\s*g|protein\s*g(?:\s+affinity)?\s+purifi(?:ed|cation))$/iu, 'Protein G Affinity'],
  [/^(?:affinity[\s-]+purifi(?:ed|cation)|(?:immuno)?affinity[\s-]+chromatography|the\s+antibody\s+was\s+isolated\s+from\s+(?:antisera|ascitic|serum)\s+by\s+immunoaffinity\s+chromatography.*)$/iu, 'Affinity Purified'],
];
const PURITY_ASSAY_CLAUSE = String.raw`(?:\((?:SDS-PAGE|Bis-Tris\s+PAGE|HPLC|GC|LC-MS)[^)]*\)|(?:and\s+)?(?:as\s+(?:analyzed|determined)\s+)?by\s+(?:SDS-PAGE|Bis-Tris\s+PAGE|HPLC|GC|LC-MS)|(?:<=|>=|[<>≤≥~≈])?\s*\d+(?:\.\d+)?\s*%\s*as\s+(?:analyzed|determined)\s+by\s+(?:SDS-PAGE|Bis-Tris\s+PAGE|HPLC|GC|LC-MS)|and\s+(?:SDS-PAGE|Bis-Tris\s+PAGE|HPLC|GC|LC-MS)|[.,;])`;
const PURITY_PERCENTAGE_PATTERN = new RegExp(
  String.raw`^(<=|>=|[<>≤≥~≈])?\s*(\d+(?:\.\d+)?)\s*%(?:\s+${PURITY_ASSAY_CLAUSE}|\s*[.,;])*$`,
  'iu',
);

export const PURITY_THRESHOLD_OPTIONS = ['≥99%', '≥98%', '≥95%', '≥90%', '<90%'] as const;

/** Extract main-component purity percentage (0 < p <= 100), rejecting upper-bound impurity specs like ≤0.03%. */
export function parsePurityPercentage(value: string): number | null {
  const token = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!token || /折|^discount\b/iu.test(token)) return null;
  const match = token.match(PURITY_PERCENTAGE_PATTERN);
  if (!match) return null;
  const operator = match[1];
  if (operator === '<' || operator === '<=' || operator === '≤') return null;
  const amount = Number(match[2]);
  return Number.isFinite(amount) && amount > 0 && amount <= 100 ? amount : null;
}

export function isPercentagePurityFilter(value: string): boolean {
  return /^(?:(?:≥|≤|<)\d+(?:\.\d+)?%|\d+(?:\.\d+)?%-\d+(?:\.\d+)?%)$/.test(value);
}

/** Normalize preset thresholds, single-sided limits, custom ranges, or purification labels for filtering. */
export function normalizePurityFilterToken(value: string): string | null {
  const token = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!token || /折|^discount\b|^(?:n\/a|na|none|null|unknown|未知|未注明|不适用|无)$/iu.test(token)) return null;

  const range = token.match(/^(\d+(?:\.\d+)?)\s*%?\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*%?$/);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    return low >= 0 && high > 0 && high <= 100 ? `${low}%-${high}%` : null;
  }

  const below = token.match(/^(?:<\s*(\d+(?:\.\d+)?)\s*%?|(\d+(?:\.\d+)?)\s*%?\s*以下)$/iu);
  if (below) {
    const amount = Number(below[1] ?? below[2]);
    return Number.isFinite(amount) && amount > 0 && amount <= 100 ? `<${amount}%` : null;
  }

  const maxBound = token.match(/^(?:<=|≤)\s*(\d+(?:\.\d+)?)\s*%?$/);
  if (maxBound) {
    const amount = Number(maxBound[1]);
    return Number.isFinite(amount) && amount > 0 && amount <= 100 ? `≤${amount}%` : null;
  }

  const minBound = token.match(/^(?:(?:>=|[>≥])\s*(\d+(?:\.\d+)?)\s*%?|(\d+(?:\.\d+)?)\s*(?:%?\s*\+|%?\s*以上))$/iu);
  if (minBound) {
    const amount = Number(minBound[1] ?? minBound[2]);
    return Number.isFinite(amount) && amount > 0 && amount <= 100 ? `≥${amount}%` : null;
  }

  const parsed = parsePurityPercentage(token);
  if (parsed !== null) return `≥${parsed}%`;

  return normalizePurityToken(token);
}

export function formatPurityLabel(value: string): string {
  if (value === '<90%') return '90% 以下';
  const below = value.match(/^<(\d+(?:\.\d+)?)%$/);
  if (below) return `${below[1]}% 以下`;
  const range = value.match(/^(\d+(?:\.\d+)?)%-(\d+(?:\.\d+)?)%$/);
  if (range) return `${range[1]}%–${range[2]}%`;
  return value;
}

export function matchesPurityPercentage(percent: number, normalizedFilter: string): boolean {
  const threshold = normalizedFilter.match(/^≥(\d+(?:\.\d+)?)%$/);
  if (threshold) return percent >= Number(threshold[1]);
  const below = normalizedFilter.match(/^<(\d+(?:\.\d+)?)%$/);
  if (below) return percent < Number(below[1]);
  const maxOnly = normalizedFilter.match(/^≤(\d+(?:\.\d+)?)%$/);
  if (maxOnly) return percent <= Number(maxOnly[1]);
  const range = normalizedFilter.match(/^(\d+(?:\.\d+)?)%-(\d+(?:\.\d+)?)%$/);
  if (range) return percent >= Number(range[1]) && percent <= Number(range[2]);
  return false;
}

export function matchesPurityFilter(rawProductPurity: string, filterToken: string): boolean {
  const filter = normalizePurityFilterToken(filterToken);
  if (!filter) return false;
  const percent = parsePurityPercentage(rawProductPurity);
  if (isPercentagePurityFilter(filter)) {
    return percent !== null && matchesPurityPercentage(percent, filter);
  }
  return percent === null && normalizePurityToken(rawProductPurity)?.toLowerCase() === filter.toLowerCase();
}

export function normalizePurityToken(value: string): string | null {
  const token = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!token || /折|^discount\b|^(?:n\/a|na|none|null|unknown|未知|未注明|不适用|无)$/iu.test(token)) return null;
  for (const [pattern, canonical] of purityAliases) {
    if (pattern.test(token)) return canonical;
  }
  const percentage = token.match(PURITY_PERCENTAGE_PATTERN);
  if (percentage) {
    const amount = parsePurityPercentage(token);
    if (amount === null) return null;
    const operator = percentage[1] === '>=' ? '≥' : (percentage[1] ?? '');
    return `${operator}${amount}%`;
  }
  if (token.length > 28) return null;
  return /\p{Letter}/u.test(token) ? token : null;
}

export function normalizeAttributeFacetValue(value: string): string {
  return value.trim().toLowerCase();
}
