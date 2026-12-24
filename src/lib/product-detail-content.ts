import type { Product, ProductAttributeItem, ProductDocumentItem } from '@/types/Product';

type ProductTechnicalValue = Pick<ProductAttributeItem, 'id' | 'value' | 'unit'>;

export function formatProductAttributeValue(value: string, unit?: string | null): string {
  const trimmedValue = value.trim();
  const trimmedUnit = unit?.trim();
  if (!trimmedValue) return '';
  if (!trimmedUnit) return trimmedValue;

  const compactUnitComparable = (text: string) =>
    text
      .toLowerCase()
      .replace(/µ/g, 'μ')
      .replace(/u(?=[lgm](?:$|\b))/g, 'μ')
      .replace(/\s+/g, '');

  if (compactUnitComparable(trimmedValue).endsWith(compactUnitComparable(trimmedUnit))) {
    return trimmedValue;
  }
  return `${trimmedValue} ${trimmedUnit}`;
}

function compactAttributeComparable(value: string, unit?: string | null): string {
  return formatProductAttributeValue(value, unit)
    .toLowerCase()
    .replace(/µ/g, 'μ')
    .replace(/u(?=[lgm](?:$|\b))/g, 'μ')
    .replace(/\s+/g, '');
}

const PHYSICAL_PRODUCT_CATEGORIES = new Set(['材料合成', '合成材料', '仪器设备']);
const PHYSICAL_PRODUCT_SUBCATEGORY_RE = /耗材|仪器|设备|器皿|移液|容器|手套|冻存|离心管|微孔板|比色皿|载玻片/;

export type ProductDetailProfile = 'antibody' | 'physical' | 'general';

export type ProductDetailCopy = {
  profile: ProductDetailProfile;
  usageHeading: string;
  usageSubtitle?: string;
  usageNavLabel: string;
  legacyUsageGroupName: string;
  legacyUsageFieldLabel: string;
  specsHeading: string;
  storageHeading: string;
  backgroundHeading: string;
  backgroundNavLabel: string;
};

type ProductProfileSubject = Pick<
  Product,
  'category' | 'subcategory' | 'type' | 'host' | 'target' | 'applications' | 'reactivity'
> & { name?: string | null };

const NON_ANTIBODY_RE = /试剂盒|缓冲液|稀释液|封闭液|洗液|培养基|血清|耗材|仪器|设备|磁珠|微球|酶标板|培养皿|离心管|移液|\b(?:elisa|kit|buffer|diluent|blocking|beads|plate|tube|pipette)\b/i;
const ANTIBODY_LABEL_RE = /一抗|二抗|单抗|多抗|抗体|\b(?:antibod(?:y|ies)|mAb|pAb|anti-(?:human|mouse|rat|rabbit|goat|bovine|porcine|canine|monkey))\b/i;

export function isAntibodyProduct(product: ProductProfileSubject): boolean {
  const category = product.category?.trim() ?? '';
  const subcategory = product.subcategory?.trim() ?? '';
  const type = product.type?.trim() ?? '';
  const name = product.name?.trim() ?? '';

  if (PHYSICAL_PRODUCT_CATEGORIES.has(category) || PHYSICAL_PRODUCT_SUBCATEGORY_RE.test(subcategory)) {
    return false;
  }
  if (/^(?:一抗|二抗|抗体|antibod(?:y|ies)|(?:primary|secondary) antibodies)$/i.test(category)) {
    return true;
  }
  if (NON_ANTIBODY_RE.test(category) || NON_ANTIBODY_RE.test(subcategory) || NON_ANTIBODY_RE.test(type)) {
    return false;
  }
  if (ANTIBODY_LABEL_RE.test(category) || ANTIBODY_LABEL_RE.test(subcategory) || ANTIBODY_LABEL_RE.test(type)) {
    return true;
  }
  if (Boolean(product.host && (product.target || product.applications?.length || product.reactivity?.length))) {
    return true;
  }
  if (name && !NON_ANTIBODY_RE.test(name) && ANTIBODY_LABEL_RE.test(name)) {
    return true;
  }
  return false;
}

export function getProductDetailProfile(product?: ProductProfileSubject): ProductDetailProfile {
  if (!product) return 'antibody';
  if (isAntibodyProduct(product)) return 'antibody';
  if (
    PHYSICAL_PRODUCT_CATEGORIES.has(product.category?.trim() ?? '') ||
    PHYSICAL_PRODUCT_SUBCATEGORY_RE.test(product.subcategory ?? '')
  ) {
    return 'physical';
  }
  return 'general';
}

export function getProductDetailCopy(product?: ProductProfileSubject): ProductDetailCopy {
  const profile = getProductDetailProfile(product);
  if (profile === 'physical') {
    return {
      profile,
      usageHeading: '适用场景',
      usageSubtitle: undefined,
      usageNavLabel: '适用场景',
      legacyUsageGroupName: '',
      legacyUsageFieldLabel: '适用范围',
      specsHeading: '产品规格与参数',
      storageHeading: '储存与运输',
      backgroundHeading: '产品补充信息',
      backgroundNavLabel: '补充信息',
    };
  }
  if (profile === 'general') {
    return {
      profile,
      usageHeading: '适用范围与实验应用',
      usageSubtitle: '先看适用实验与检测体系',
      usageNavLabel: '适用应用',
      legacyUsageGroupName: '',
      legacyUsageFieldLabel: '推荐用途',
      specsHeading: '产品规格与参数',
      storageHeading: '储存与运输',
      backgroundHeading: '产品背景与补充信息',
      backgroundNavLabel: '背景说明',
    };
  }
  return {
    profile: 'antibody',
    usageHeading: '应用与推荐稀释比例',
    usageSubtitle: '先看适用实验与工作浓度',
    usageNavLabel: '应用与稀释比',
    legacyUsageGroupName: '抗体资料',
    legacyUsageFieldLabel: '推荐用途',
    specsHeading: '产品规格与特性',
    storageHeading: '储存与运输',
    backgroundHeading: '靶点背景与补充信息',
    backgroundNavLabel: '靶点背景',
  };
}

export function splitProductAliases(aliases?: string | null): string[] {
  return [...new Set((aliases ?? '').split(/[,，;；]+/).map((alias) => alias.trim()).filter(Boolean))];
}

export function groupProductAttributes(attributes: readonly ProductAttributeItem[] = []) {
  const groups = new Map<string, Map<string, ProductTechnicalValue[]>>();

  for (const attribute of attributes) {
    const value = attribute.value.trim();
    if (!value) continue;

    const separator = attribute.label.indexOf('::');
    if (separator === -1) continue;
    const name = attribute.label.slice(0, separator).trim();
    if (!name) continue;
    const label = attribute.label.slice(separator + 2).trim();
    const unit = attribute.unit?.trim() || undefined;

    const fields = groups.get(name) ?? new Map<string, ProductTechnicalValue[]>();
    const values = fields.get(label) ?? [];
    if (!values.some((entry) => entry.value === value && entry.unit === unit)) {
      values.push({ id: attribute.id, value, unit });
    }
    fields.set(label, values);
    groups.set(name, fields);
  }

  return Array.from(groups, ([name, fields]) => ({
    name,
    fields: Array.from(fields, ([label, values]) => ({ label, values })),
  }));
}

const attributeColumnLabels = new Map([
  ['application', '应用'],
  ['species', '物种'],
  ['dilution', '稀释比例'],
  ['notes', '备注'],
]);

function isObjectRow(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatAttributeCell(value: unknown): string {
  if (value == null || value === '') return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function parseProductAttributeTable(value: string) {
  if (!value.trimStart().startsWith('[')) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every(isObjectRow)) return null;

  const keys = [...new Set(parsed.flatMap((row) => Object.keys(row)))];
  if (keys.length === 0) {
    return { columns: [{ key: '', label: '值' }], rows: parsed.map(() => ['—']) };
  }

  return {
    columns: keys.map((key) => ({ key, label: attributeColumnLabels.get(key) ?? key })),
    rows: parsed.map((row) => keys.map((key) => formatAttributeCell(Object.hasOwn(row, key) ? row[key] : undefined))),
  };
}

export function getSafeProductDocumentUrl(value: string): string | null {
  const url = value.trim();
  if (!/^https?:\/\/[^/\\?#]/i.test(url) || /[\s\\]/.test(url)) return null;

  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password ? null : parsed.href;
  } catch {
    return null;
  }
}

const documentLabels = new Map([
  ['datasheet', '产品数据表'],
  ['manual', '使用说明书'],
]);

export type ProductDocumentLink = { id: string; label: string; href: string };

export function getProductDocumentLinks(documents: readonly ProductDocumentItem[] = []): ProductDocumentLink[] {
  const links: ProductDocumentLink[] = [];
  for (const document of documents) {
    const label = documentLabels.get(document.type.trim().toLowerCase());
    if (!label) continue;

    const href = getSafeProductDocumentUrl(document.url);
    if (href) links.push({ id: document.id, label: document.title.trim() || label, href });
  }
  return links;
}

export type ProductAttributeField = { label: string; values: ProductTechnicalValue[] };
export type ProductAttributeGroup = { name: string; fields: ProductAttributeField[] };

export type CategorizedProductAttributes = {
  usage?: ProductAttributeGroup;
  specs?: ProductAttributeGroup;
  storage?: ProductAttributeGroup;
  background?: ProductAttributeGroup;
  extraSpecGroups: ProductAttributeGroup[];
};

type DetailSection = 'usage' | 'specs' | 'storage' | 'background';
const sectionByGroup = new Map<string, DetailSection>([
  ['反应性数据', 'usage'],
  ['product usage information', 'usage'],
  ['species cross-reactivity key', 'usage'],
  ['关键信息', 'specs'],
  ['product specifications', 'specs'],
  ['产品参数', 'specs'],
  ['性能和储存信息', 'storage'],
  ['storage', 'storage'],
  ['补充信息', 'background'],
  ['background', 'background'],
]);

const flatBlockedTokens = new Set([
  'official_url', '官方产品页', 'officialpage', '官方页面', 'officialname', '官网英文名称',
  'promo_category', '促销主分类', 'promo_subcategory', '促销专区分类',
  'erpcode', '厂商物料号', 'hscode', 'hs 编码', 'sourcecategory', '产品类别',
  '验证标签', '可选变体', '引用文献数', 'name', '中文名称',
  'other_names', 'other names', 'alternative_names', 'alternative names', 'synonyms',
  'gene_id', 'gene id', 'primary_accession', 'primary accession', 'other_accession', 'other accession',
  'precautions', 'limitation', 'explanation',
  'clonality', '克隆性', 'host', '宿主', 'isotype', '亚型', 'reactivity', 'host_isotype', 'target_isotype',
  'dilution', 'immunogen', 'predicted', 'alias_symbol', 'peptide_id',
]);

const flatLabelMap = new Map<string, string>([
  ['purity', '纯度'],
  ['endotoxin level', '内毒素水平'],
  ['formulation', '缓冲液/剂型'],
  ['buffer', '缓冲液'],
  ['physical state', '物理状态'],
  ['reconstitution', '复溶说明'],
  ['reconstitution & storage', '复溶与储存'],
  ['storage & stability', '储存与稳定性'],
  ['storage conditions', '储存条件'],
  ['storage', '储存条件'],
  ['expression system', '表达系统'],
  ['biological activity', '生物活性'],
  ['species', '种属来源'],
  ['sequence', '氨基酸序列'],
  ['target background', '背景说明'],
  ['background descriptions', '背景说明'],
  ['function', '功能说明'],
  ['important note', '重要提示'],
  ['shipping', '运输条件'],
  ['theoretical molecular weight', '理论分子量'],
  ['calculated mw', '计算分子量'],
  ['subcellular location', '亚细胞定位'],
  ['cellular location', '亚细胞定位'],
  ['purification', '纯化方法'],
  ['source', '来源'],
  ['appearance', '外观'],
  ['concentration (mg/ml)', '浓度 (mg/mL)'],
  ['application notes', '应用说明'],
  ['detection method', '检测方法'],
  ['detection range', '检测范围'],
  ['sample types', '样本类型'],
  ['cas number', 'CAS 号'],
  ['packing specification', '包装规格'],
  ['measuring unit', '计量单位'],
  ['intended use', '预期用途'],
  ['main components', '主要成分'],
  ['usage method', '使用方法'],
  ['detection principle', '检测原理'],
  ['sample requirements', '样本要求'],
  ['description', '产品说明'],
]);

const flatStorageLabels = new Set(['储存条件', '储存与稳定性', '复溶与储存']);
const flatBackgroundLabels = new Set(['背景说明', '功能说明']);

function attributeFormatScore(text: string): number {
  return (/\s/.test(text) ? 2 : 0) + (/μ[LMg]|℃|°C/.test(text) ? 1 : 0);
}

function normalizeLabel(label: string) {
  return label.trim().toLowerCase();
}

function mergeAttributeField(fields: ProductAttributeField[], field: ProductAttributeField) {
  const existing = fields.find((entry) => normalizeLabel(entry.label) === normalizeLabel(field.label));
  if (!existing) {
    fields.push({ ...field, values: [...field.values] });
    return;
  }

  for (const entry of field.values) {
    const entryCompact = compactAttributeComparable(entry.value, entry.unit);
    const matchIndex = existing.values.findIndex(
      ({ value, unit }) => compactAttributeComparable(value, unit) === entryCompact,
    );
    if (matchIndex === -1) {
      existing.values.push(entry);
    } else {
      const existingFormatted = formatProductAttributeValue(
        existing.values[matchIndex].value,
        existing.values[matchIndex].unit,
      );
      const incomingFormatted = formatProductAttributeValue(entry.value, entry.unit);
      if (attributeFormatScore(incomingFormatted) > attributeFormatScore(existingFormatted)) {
        existing.values[matchIndex] = entry;
      }
    }
  }
}

function collectFlatAttributes(
  attributes: readonly ProductAttributeItem[] | undefined,
  description: string | undefined,
  copy: ProductDetailCopy,
  categorized: CategorizedProductAttributes,
) {
  if (!attributes?.length) return;
  const trimmedDescription = description?.trim();

  for (const attribute of attributes) {
    if (attribute.label.includes('::')) continue;
    const rawLabel = attribute.label.trim();
    const rawKey = attribute.key.trim();
    const rawValue = attribute.value.trim();
    if (!rawLabel || !rawValue) continue;
    if (/^https?:\/\//i.test(rawValue) || /^(?:na|n\/a|null)$/i.test(rawValue)) continue;

    const normLabel = normalizeLabel(rawLabel);
    const normKey = normalizeLabel(rawKey);
    if (flatBlockedTokens.has(normLabel) || (normKey && flatBlockedTokens.has(normKey))) continue;

    const label = flatLabelMap.get(normLabel) ?? rawLabel;
    if (normLabel === 'description' && trimmedDescription && rawValue === trimmedDescription) continue;

    const entry: ProductTechnicalValue = {
      id: attribute.id,
      value: rawValue,
      unit: attribute.unit?.trim() || undefined,
    };

    if (flatStorageLabels.has(label)) {
      const dest = categorized.storage ?? { name: copy.storageHeading, fields: [] };
      mergeAttributeField(dest.fields, { label, values: [entry] });
      categorized.storage = dest;
      continue;
    }

    if (flatBackgroundLabels.has(label)) {
      const dest = categorized.background ?? { name: copy.backgroundHeading, fields: [] };
      mergeAttributeField(dest.fields, { label, values: [entry] });
      categorized.background = dest;
      continue;
    }

    const dest = categorized.specs ?? { name: copy.specsHeading, fields: [] };
    mergeAttributeField(dest.fields, { label, values: [entry] });
    categorized.specs = dest;
  }
}

export function categorizeProductAttributes(
  attributes?: readonly ProductAttributeItem[],
  description?: string,
  product?: ProductProfileSubject,
): CategorizedProductAttributes {
  const categorized: CategorizedProductAttributes = { extraSpecGroups: [] };
  const copy = getProductDetailCopy(product);
  const resolvedSectionNames: Record<DetailSection, string> = {
    usage: copy.usageHeading,
    specs: copy.specsHeading,
    storage: copy.storageHeading,
    background: copy.backgroundHeading,
  };

  for (const group of groupProductAttributes(attributes)) {
    const groupName = normalizeLabel(group.name);
    const section = sectionByGroup.get(groupName);
    if (!section) {
      categorized.extraSpecGroups.push(group);
      continue;
    }

    const destination = categorized[section] ?? { name: resolvedSectionNames[section], fields: [] };
    if (section === 'storage' && groupName === '性能和储存信息') destination.name = '性能与储存运输';

    for (const field of group.fields) {
      const fieldName = normalizeLabel(field.label);
      let { label, values } = field;
      if (section === 'specs' && fieldName === 'description') {
        values = values.filter(({ value }) => value !== description?.trim());
      }
      if (section === 'storage' && fieldName === 'storage') label = '储存条件';
      if (section === 'background' && (fieldName === 'background' || fieldName === groupName)) label = '';
      if (values.length) mergeAttributeField(destination.fields, { label, values });
    }

    if (destination.fields.length) categorized[section] = destination;
  }

  if (product && copy.profile !== 'antibody') {
    collectFlatAttributes(attributes, description, copy, categorized);
  }

  if (
    categorized.background &&
    categorized.background.fields.length === 1 &&
    categorized.background.fields[0].label === '背景说明'
  ) {
    categorized.background.fields[0] = { ...categorized.background.fields[0], label: '' };
  }

  return categorized;
}

const fullSpanLabels = new Set([
  '免疫原', '存储溶液', '储存溶液', '储存信息', '操作说明', '纯化说明', '储存条件', '储存缓冲液',
  '使用方法', '检测原理', '样本要求', '复溶说明', '复溶与储存', '储存与稳定性', '氨基酸序列',
  '缓冲液/剂型', '背景说明', '功能说明', '重要提示', '生物活性', '预期用途', '主要成分', '产品说明',
  'specificity / sensitivity', 'source / purification', 'storage', 'storage & formulation',
  'description', 'western blot buffer', 'applications key', 'cross-reactivity key', 'species reactivity',
]);

function isTableField(field: ProductAttributeField) {
  return field.values.some(({ value }) => parseProductAttributeTable(value) !== null);
}

export function isFullSpanAttributeField(field: ProductAttributeField): boolean {
  const text = field.values.map(({ value, unit }) => formatProductAttributeValue(value, unit)).join(' ');
  return fullSpanLabels.has(normalizeLabel(field.label)) || /[\r\n]/.test(text) || text.length > 64 || isTableField(field);
}

export function partitionAttributeFields(fields: readonly ProductAttributeField[]) {
  const tableFields: ProductAttributeField[] = [];
  const textFields: ProductAttributeField[] = [];
  for (const field of fields) {
    const tables: ProductTechnicalValue[] = [];
    const text: ProductTechnicalValue[] = [];
    for (const entry of field.values) {
      (parseProductAttributeTable(entry.value) ? tables : text).push(entry);
    }
    if (tables.length) tableFields.push({ ...field, values: tables });
    if (text.length) textFields.push({ ...field, values: text });
  }
  return { tableFields, textFields };
}

function clipSummary(text: string) {
  return text.length <= 64 ? text : text.slice(0, 63).trimEnd() + '…';
}

const storageTemperature = /[+\-−–]?\d+(?:\.\d+)?(?:\s*(?:[~～至–—-]|\bto\b)\s*[+\-−]?\d+(?:\.\d+)?)?\s*(?:°\s*C\b|℃)/i;

function readStorageTemperature(text = '') {
  const temperature = text.match(storageTemperature)?.[0];
  return temperature?.replace(/^[−–]/, '-').replace(/°\s*C|℃/i, '°C').replace(/\s+(?=°C)/, '')
    ?? (/(?:室温|\broom temperature\b)/i.test(text) ? '室温' : undefined);
}

export function summarizeStorageTemp(value?: string | null): string | undefined {
  const text = value?.trim().replace(/\s+/g, ' ');
  if (!text) return undefined;

  const storageClause = text.match(/(?:\bstore(?:d)?\b|\bstorage\s*:|储存|贮存|保存)(?:\d\.(?=\d)|[^。.!?;；])*/i)?.[0];
  const summary = readStorageTemperature(storageClause) ?? readStorageTemperature(text);
  if (!summary) return clipSummary(text);

  return /(?:\bdo not aliquot\b|请勿分装|不得分装|不能分装|不可分装)/i.test(text)
    ? summary + '（请勿分装）'
    : summary;
}

export type ProductQuickSpec = { label: string; value: string };

function readAttributeValue(attributes: readonly ProductAttributeItem[], ...labels: string[]) {
  const preferred = attributes.find(({ key, label, value }) => {
    const separator = label.indexOf('::');
    const fieldLabel = separator === -1 ? label : label.slice(separator + 2);
    return (
      (labels.includes(normalizeLabel(fieldLabel)) || (key && labels.includes(normalizeLabel(key)))) &&
      value.trim()
    );
  });
  return preferred && formatProductAttributeValue(preferred.value, preferred.unit);
}

function summarizeEntries(entries?: readonly string[]) {
  const values = [...new Set(entries?.flatMap((entry) => entry.split(/[,，;；、]+/)).map((entry) => entry.trim()).filter(Boolean))];
  return values.length ? clipSummary(values.join('、')) : undefined;
}

function readValidatedValues(attributes: readonly ProductAttributeItem[]) {
  const species: string[] = [];
  const applications: string[] = [];
  for (const { name, fields } of groupProductAttributes(attributes)) {
    if (sectionByGroup.get(normalizeLabel(name)) !== 'usage') continue;
    for (const field of fields) {
      for (const { value } of field.values) {
        const table = parseProductAttributeTable(value);
        if (!table) continue;
        const speciesColumn = table.columns.findIndex(({ key }) => key.toLowerCase() === 'species');
        const applicationColumn = table.columns.findIndex(({ key }) => key.toLowerCase() === 'application');
        for (const row of table.rows) {
          if (speciesColumn !== -1 && row[speciesColumn] !== '—') species.push(row[speciesColumn]);
          if (applicationColumn !== -1 && row[applicationColumn] !== '—') applications.push(row[applicationColumn]);
        }
      }
    }
  }
  return { species, applications };
}

export function buildProductQuickSpecs(product: Product, selectedVariant: Product): ProductQuickSpec[] {
  const attributes = product.attributes ?? [];
  const profile = getProductDetailProfile(product);
  const specification = selectedVariant.spec || product.spec;
  const type = selectedVariant.type || product.type;
  const leadTime = selectedVariant.leadTime || product.leadTime;
  const molecularWeight = product.molecularWeight != null
    ? product.molecularWeight + ' kDa'
    : readAttributeValue(attributes, '分子量', 'molecular weight');

  let fields: Array<[string, string | undefined]>;
  if (profile === 'antibody') {
    const validated = readValidatedValues(attributes);
    const target = selectedVariant.target || product.target || readAttributeValue(attributes, '靶点', 'target');
    const host = selectedVariant.host || product.host || readAttributeValue(attributes, '宿主', 'host', 'host species');
    const clone = product.cloneNumber || readAttributeValue(attributes, '克隆号', 'clone', 'clone number');
    const species = summarizeEntries(product.reactivity) || summarizeEntries(validated.species)
      || summarizeEntries([product.speciesReactivity || readAttributeValue(attributes, '验证物种', 'species reactivity') || '']);
    const applications = summarizeEntries(product.applications) || summarizeEntries(validated.applications)
      || summarizeEntries([readAttributeValue(attributes, '验证应用', 'applications') || '']);
    const storage = summarizeStorageTemp(product.storageTemp || readAttributeValue(
      attributes, '储存温度', '储存条件', '储存信息', 'storage', 'storage temperature', 'storage & formulation',
    ));
    const hostAndType = [...new Set([host?.trim(), type?.trim()].filter(Boolean))].join(' / ');
    const supplemental: Array<[string, string | undefined]> = [
      ['规格', specification],
      ['类型', type],
      ['分子量', molecularWeight],
      ['纯度', product.purity || readAttributeValue(attributes, '纯度', 'purity')],
      ['浓度', product.concentration || readAttributeValue(attributes, '浓度', 'concentration')],
      ['货期', leadTime],
    ];

    fields = [
      ['靶点', target],
      ['宿主 / 类型', hostAndType],
      clone ? ['克隆号', clone] : ['分子量', molecularWeight],
      ['验证物种', species],
      ['验证应用', applications],
      ['储存温度', storage],
      ...supplemental.filter(([label]) =>
        (label !== '类型' || !hostAndType) && (label !== '分子量' || Boolean(clone))),
    ];
  } else if (profile === 'physical') {
    const specKey = specification ? compactAttributeComparable(specification) : '';
    const range = readAttributeValue(attributes, '量程范围', 'range');
    const volume = readAttributeValue(attributes, '容积/规格', 'volume');
    const equipmentType = readAttributeValue(attributes, '设备类型', 'equipmenttype');
    fields = [
      ['规格', specification],
      ['类型', type],
      ['量程范围', range && compactAttributeComparable(range) !== specKey ? range : undefined],
      ['材质', readAttributeValue(attributes, '材质', 'material')],
      ['容积/规格', volume && compactAttributeComparable(volume) !== specKey ? volume : undefined],
      ['洁净/无菌级别', readAttributeValue(attributes, '洁净/无菌级别', 'sterility')],
      ['设备类型', equipmentType && normalizeLabel(equipmentType) !== normalizeLabel(type ?? '') ? equipmentType : undefined],
      ['温区/通量', readAttributeValue(attributes, '温区/通量', 'temprange')],
      ['货期', leadTime],
    ];
  } else {
    fields = [
      ['规格', specification],
      ['类型', type],
      ['CAS 号', product.casNumber || readAttributeValue(attributes, 'cas 号', 'cas number', 'cas_number')],
      ['分子量', molecularWeight],
      ['纯度', product.purity || readAttributeValue(attributes, '纯度', 'purity')],
      ['浓度', product.concentration || readAttributeValue(attributes, '浓度', 'concentration')],
      ['货期', leadTime],
    ];
  }

  return fields.flatMap(([label, value]) => {
    const trimmed = value?.trim();
    return trimmed ? [{ label, value: trimmed }] : [];
  }).slice(0, 6);
}

function legacyField(label: string, value?: string | number, unit?: string): ProductAttributeField[] {
  const text = value?.toString().trim();
  return text ? [{ label, values: [{ id: label, value: text, unit }] }] : [];
}

export function buildProductLegacyUsageGroups(product: Product): ProductAttributeGroup[] {
  const copy = getProductDetailCopy(product);
  const apps = product.applications?.filter(Boolean).join('、');
  if (copy.profile === 'physical') {
    return [
      { name: copy.legacyUsageGroupName, fields: legacyField(copy.legacyUsageFieldLabel, product.productUsage) },
      { name: '适用应用', fields: legacyField('', apps) },
    ].filter(({ fields }) => fields.length > 0);
  }
  const speciesLabel = copy.profile === 'antibody' ? '已验证物种' : '适用物种';
  return [
    {
      name: copy.legacyUsageGroupName,
      fields: [
        ...(copy.profile === 'antibody' ? legacyField('特异性', product.specificity) : []),
        ...legacyField(copy.legacyUsageFieldLabel, product.productUsage),
        ...legacyField(speciesLabel, product.speciesReactivity),
        ...(copy.profile === 'antibody' ? legacyField('预测反应物种', product.speciesPredicted) : []),
      ],
    },
    { name: copy.profile === 'antibody' ? '应用' : '适用实验', fields: legacyField('', apps) },
    ...(copy.profile === 'antibody'
      ? [{ name: '反应性', fields: legacyField('', product.reactivity?.filter(Boolean).join('、')) }]
      : []),
  ].filter(({ fields }) => fields.length > 0);
}

const storageLabels = [
  ['批号', '批号 / lot', '批次', 'lot', 'lot number', 'lot no.'],
  ['有效期', '到期日期', 'expiration', 'expiry date', 'expiration date'],
  ['等电点', '等电点 (pi)', 'pi', 'isoelectric point'],
];

export function buildProductStorageGroup(
  product: Product,
  storage: ProductAttributeGroup | undefined,
  quickSpecs: readonly ProductQuickSpec[],
): ProductAttributeGroup | undefined {
  const attributes = groupProductAttributes(product.attributes);
  if (storage) attributes.push(storage);
  const existingLabels = new Set(attributes.flatMap(({ fields }) => fields.map(({ label }) => normalizeLabel(label))));
  const metadata = [
    legacyField('批号', product.lotNumber),
    legacyField('有效期', product.expiryDate),
    legacyField('等电点', product.isoelectricPoint),
  ].flatMap((fields, index) => storageLabels[index].some((label) => existingLabels.has(label)) ? [] : fields);

  if (storage) return { ...storage, fields: [...storage.fields, ...metadata] };

  const fields = [
    ...legacyField('储存温度', product.storageTemp),
    ...legacyField('储存缓冲液', product.storageBuffer),
    ...metadata,
    ...legacyField('克隆号', product.cloneNumber),
    ...legacyField('纯度', product.purity),
    ...legacyField('分子量', product.molecularWeight, 'kDa'),
    ...legacyField('浓度', product.concentration),
  ].filter(({ label, values: [{ value, unit }] }) =>
    !existingLabels.has(normalizeLabel(label))
    && !quickSpecs.some((spec) => spec.label === label && spec.value === (unit ? value + ' ' + unit : value)));

  return fields.length ? { name: '储存与质量信息', fields } : undefined;
}
