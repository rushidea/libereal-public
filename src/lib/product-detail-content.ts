import type { Product, ProductAttributeItem, ProductDocumentItem } from '@/types/Product';

type ProductTechnicalValue = Pick<ProductAttributeItem, 'id' | 'value' | 'unit'>;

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

const sectionNames: Record<DetailSection, string> = {
  usage: '应用与推荐稀释比例',
  specs: '产品规格与特性',
  storage: '储存与运输',
  background: '靶点背景与补充信息',
};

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
    if (!existing.values.some(({ value, unit }) => value === entry.value && unit === entry.unit)) {
      existing.values.push(entry);
    }
  }
}

export function categorizeProductAttributes(
  attributes?: readonly ProductAttributeItem[],
  description?: string,
): CategorizedProductAttributes {
  const categorized: CategorizedProductAttributes = { extraSpecGroups: [] };

  for (const group of groupProductAttributes(attributes)) {
    const groupName = normalizeLabel(group.name);
    const section = sectionByGroup.get(groupName);
    if (!section) {
      categorized.extraSpecGroups.push(group);
      continue;
    }

    const destination = categorized[section] ?? { name: sectionNames[section], fields: [] };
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

  return categorized;
}

const fullSpanLabels = new Set([
  '免疫原', '存储溶液', '储存溶液', '储存信息', '操作说明', '纯化说明', '储存条件', '储存缓冲液',
  'specificity / sensitivity', 'source / purification', 'storage', 'storage & formulation',
  'description', 'western blot buffer', 'applications key', 'cross-reactivity key', 'species reactivity',
]);

function isTableField(field: ProductAttributeField) {
  return field.values.some(({ value }) => parseProductAttributeTable(value) !== null);
}

export function isFullSpanAttributeField(field: ProductAttributeField): boolean {
  const text = field.values.map(({ value, unit }) => unit ? value + ' ' + unit : value).join(' ');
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
  const preferred = attributes.find(({ label, value }) => {
    const separator = label.indexOf('::');
    const fieldLabel = separator === -1 ? label : label.slice(separator + 2);
    return labels.includes(normalizeLabel(fieldLabel)) && value.trim();
  });
  return preferred && [preferred.value.trim(), preferred.unit?.trim()].filter(Boolean).join(' ');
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

function isAntibody(product: Product) {
  const category = product.category?.trim();
  if (category) return /^(?:一抗|二抗|抗体|antibod(?:y|ies)|(?:primary|secondary) antibodies)$/i.test(category);
  return /抗体|单抗|多抗|\bantibod(?:y|ies)\b/i.test(product.type || product.subcategory || '') ||
    Boolean(product.host && (product.target || product.applications?.length || product.reactivity?.length));
}

export function buildProductQuickSpecs(product: Product, selectedVariant: Product): ProductQuickSpec[] {
  const attributes = product.attributes ?? [];
  const specification = selectedVariant.spec || product.spec;
  const type = selectedVariant.type || product.type;
  const molecularWeight = product.molecularWeight != null
    ? product.molecularWeight + ' kDa'
    : readAttributeValue(attributes, '分子量', 'molecular weight');
  const supplemental: Array<[string, string | undefined]> = [
    ['规格', specification],
    ['类型', type],
    ['分子量', molecularWeight],
    ['纯度', product.purity || readAttributeValue(attributes, '纯度', 'purity')],
    ['浓度', product.concentration || readAttributeValue(attributes, '浓度', 'concentration')],
    ['货期', selectedVariant.leadTime || product.leadTime],
  ];

  let fields = supplemental;
  if (isAntibody(product)) {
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
  return [
    {
      name: '抗体资料',
      fields: [
        ...legacyField('特异性', product.specificity),
        ...legacyField('推荐用途', product.productUsage),
        ...legacyField('已验证物种', product.speciesReactivity),
        ...legacyField('预测反应物种', product.speciesPredicted),
      ],
    },
    { name: '应用', fields: legacyField('', product.applications?.filter(Boolean).join('、')) },
    { name: '反应性', fields: legacyField('', product.reactivity?.filter(Boolean).join('、')) },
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
