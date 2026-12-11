import type { ProductAttributeItem, ProductDocumentItem } from '@/types/Product';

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
    const prefix = separator === -1 ? '' : attribute.label.slice(0, separator).trim();
    const name = prefix || '更多技术参数';
    const label = (separator === -1 ? attribute.label : attribute.label.slice(separator + 2)).trim();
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
