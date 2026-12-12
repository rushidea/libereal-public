import { productCategories } from '@/data/categories';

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
  材料合成: { label: '材料合成', dimensions: [dimension('type', '耗材细分'), brand, availability], attributeKeys: ['material', 'volume', 'sterility'] },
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
  const cat = explicitCategory || (subcategory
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

  const total = categoryDistribution.reduce((sum, entry) => sum + entry.count, 0);
  const dominant = categoryDistribution.find((entry) => entry.count >= total * 0.75)?.category;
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
  ['Rabbit', '兔', '兔子'], ['Pig', '猪', 'Swine'], ['Monkey', '猴', '猴子'],
  ['Zebrafish', '斑马鱼'], ['Chicken', '鸡'], ['Bovine', '牛', 'Cow'],
  ['Goat', '羊', 'Sheep', '山羊', '绵羊'], ['Hamster', '仓鼠'],
  ['Dog', '犬', 'Canine', '狗'], ['通用', '通用', 'Universal'],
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

export function normalizePurityToken(value: string): string | null {
  const token = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!token || token.length > 28 || /折|^discount\b|^(?:n\/a|na|none|null|unknown|未知|未注明|不适用|无)$/iu.test(token)) return null;
  const percentage = token.match(/^(<=|>=|[<>≤≥~≈])?\s*(\d+(?:\.\d+)?)\s*%$/);
  if (percentage && Number(percentage[2]) <= 100) return `${percentage[1] ?? ''}${percentage[2]}%`;
  return /\p{Letter}/u.test(token) ? token : null;
}

export function normalizeAttributeFacetValue(value: string): string {
  return value.trim().toLowerCase();
}
