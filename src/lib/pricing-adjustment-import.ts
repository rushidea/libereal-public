import {
  MAX_PRICE_ADJUSTMENT_CATALOGS, parseMoney,
  normalizeCatalogNumber,
  type CatalogMatchResult,
  type CatalogPriceItem,
} from '@/lib/pricing-adjustment-rules';

export type ImportedAdjustmentStatus = 'ready' | 'warning' | 'invalid' | 'duplicate' | 'review';

export type ImportedAdjustmentRow = {
  rowNumber: number;
  brand: string;
  name: string;
  catalogNumber: string;
  spec: string;
  specIndex: number;
  originalPrice: number | null;
  price: number | null;
  /** Retained only for the pre-3B display component. */
  promotionalPrice: null;
  costPrice: number | null;
  minimumSalePrice: number | null;
  status: ImportedAdjustmentStatus;
  note: string;
  manuallyResolved?: boolean;
  siteName?: string;
  candidateBrands?: string[];
};

/** A validation issue tied to the physical spreadsheet row and column. */
export type PricingAdjustmentRowError = {
  row: number;
  column: string;
  code: string;
  message: string;
};

export type PricingAdjustmentSheetMetadata = {
  /** Sheet names in workbook order. */
  sheets: string[];
  /** The selected sheet name. */
  selectedSheet: string;
  /** One-based physical row containing the detected header. */
  detectedHeaderRow: number;
};

export type PricingAdjustmentImportOptions = {
  selectedBrand?: string;
  maxRows?: number;
  /** One-based physical header row. Defaults to automatic detection in the first 10 rows. */
  headerRow?: number;
  /** Enables formula, numeric-catalog and invalid-price rejection with rowErrors. */
  strict?: true;
  metadata?: PricingAdjustmentSheetMetadata;
};

export type PricingAdjustmentImportSuccess = {
  ok: true;
  rows: ImportedAdjustmentRow[];
  wide: boolean;
  metadata?: PricingAdjustmentSheetMetadata;
  rowErrors?: PricingAdjustmentRowError[];
};

export type PricingAdjustmentImportFailure = {
  ok: false;
  error: string;
  code?: string;
  rowErrors?: PricingAdjustmentRowError[];
  metadata?: PricingAdjustmentSheetMetadata;
};

export const PRICING_ADJUSTMENT_MAX_HEADER_SCAN_ROWS = 10;
export const PRICING_ADJUSTMENT_PROMOTION_GUIDANCE = '促销价/促销活动请前往 /admin/promotions 管理';

const PROMOTION_FIELD_CODE = 'PROMOTIONAL_PRICE_NOT_ALLOWED';
const PROMOTION_HEADER_ALIASES = [
  '促销价格', '促销价', 'promotionalprice', 'promoprice', 'promotion', '促销',
];

const SPEC_HEADER = /^规格([2-9]|[1-9]\d+)$/;

const PRICE_HEADER_ALIASES: Record<keyof Pick<ImportedAdjustmentRow, 'originalPrice' | 'price' | 'costPrice' | 'minimumSalePrice'>, string[]> = {
  originalPrice: ['目录价格', '目录价', '原价', '划线价', 'originalprice', 'listprice', 'original'],
  price: ['市场价格', '市场价', '当前价格', '原价格', '售价', '销售价', 'price', 'saleprice'],
  costPrice: ['进货价', '成本价', '经销商价', 'costprice', 'cost'],
  minimumSalePrice: ['最低成交价', '最低价', '最低销售价', '最低限价', 'minimumsaleprice', 'minimumprice'],
};

const NAME_STOPWORDS = new Set([
  'antibody', 'antibodies', 'anti', 'mab', 'pab', 'monoclonal', 'polyclonal',
  'rabbit', 'mouse', 'rat', 'goat', 'human', 'igg',
  'recombinant', 'protein', 'peptide', 'kit',
  'primary', 'secondary', 'clone',
  'the', 'and', 'for', 'with', 'from',
  '抗体', '单抗', '多抗', '重组', '试剂盒', '蛋白', '试剂',
  '一抗', '二抗',
]);

const NAME_OVERLAP_MIN = 0.5;
const NAME_SIMILAR_MIN_LENGTH = 6;
const NAME_ALIGN_MIN_LENGTH = 3;

export type ImportedNameIdentity = 'skip' | 'align' | 'keyword' | 'similar' | 'conflict';
export type NameAssessOptions = { brand?: string };

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_\-./（）()]/g, '');
}

function normalizeLabel(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, '');
}

function compactName(value: string): string {
  return normalizeLabel(value).replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
}

function brandTokens(brand?: string): Set<string> {
  if (!brand?.trim()) return new Set();
  return new Set(
    brand
      .toLocaleLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fff]+/)
      .map((token) => token.trim())
      .filter((token) => token.length >= 2),
  );
}

function isGenericToken(token: string, brand?: string): boolean {
  return NAME_STOPWORDS.has(token) || brandTokens(brand).has(token);
}

function genericFragments(brand?: string): string[] {
  return [...NAME_STOPWORDS, ...brandTokens(brand)]
    .filter((word) => word.length >= 2)
    .sort((left, right) => right.length - left.length);
}

function stripGenericSubstrings(value: string, brand?: string): string {
  let text = value;
  for (const word of genericFragments(brand)) {
    if (!text.includes(word)) continue;
    text = text.split(word).join('');
  }
  return text;
}

function nameKeywords(value: string, brand?: string): Set<string> {
  return new Set(
    value
      .toLocaleLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fff]+/)
      .map((token) => token.trim())
      .filter((token) => token.length >= 2 && !isGenericToken(token, brand)),
  );
}

function distinctiveCompact(value: string, brand?: string): string {
  const fromTokens = [...nameKeywords(value, brand)].join('');
  return stripGenericSubstrings(compactName(fromTokens || value), brand);
}

function nameBigrams(text: string): Set<string> {
  const grams = new Set<string>();
  if (text.length === 1) grams.add(text);
  for (let index = 0; index < text.length - 1; index += 1) grams.add(text.slice(index, index + 2));
  return grams;
}

function setJaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const item of left) {
    if (right.has(item)) intersection += 1;
  }
  return intersection / (left.size + right.size - intersection);
}

export function importedNameOverlap(imported: string, productName: string, brand?: string): number {
  return setJaccard(nameBigrams(distinctiveCompact(imported, brand)), nameBigrams(distinctiveCompact(productName, brand)));
}

function keywordsAlign(imported: string, productName: string, brand?: string): boolean {
  const left = nameKeywords(imported, brand);
  const right = nameKeywords(productName, brand);
  if (left.size === 0 || right.size === 0) return false;
  const smaller = left.size <= right.size ? left : right;
  const larger = left.size <= right.size ? right : left;
  for (const token of smaller) {
    if (!larger.has(token)) return false;
  }
  return true;
}

export function importNamesAlign(imported: string, productName: string, brand?: string): boolean {
  const left = compactName(imported);
  const right = compactName(productName);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  if (isGenericToken(shorter, brand)) return false;
  if (shorter.length < NAME_ALIGN_MIN_LENGTH) return false;
  return longer.includes(shorter);
}

export function assessImportedProductName(imported: string, productName: string, options?: NameAssessOptions): {
  identity: ImportedNameIdentity;
  overlap: number;
} {
  const brand = options?.brand;
  const overlap = importedNameOverlap(imported, productName, brand);
  if (!imported.trim() || !productName.trim()) return { identity: 'skip', overlap };
  if (importNamesAlign(imported, productName, brand)) return { identity: 'align', overlap: Math.max(overlap, 1) };
  const left = distinctiveCompact(imported, brand);
  const right = distinctiveCompact(productName, brand);
  if (left && right && left === right) return { identity: 'align', overlap: Math.max(overlap, 1) };
  if (keywordsAlign(imported, productName, brand)) return { identity: 'keyword', overlap };
  if (left.length >= NAME_SIMILAR_MIN_LENGTH && right.length >= NAME_SIMILAR_MIN_LENGTH && overlap >= NAME_OVERLAP_MIN) {
    return { identity: 'similar', overlap };
  }
  return { identity: 'conflict', overlap };
}

function headerIndex(names: string[], aliases: string[]): number {
  const normalizedAliases = aliases.map(normalizeHeader);
  return names.findIndex((name) => normalizedAliases.includes(normalizeHeader(name)));
}

function isFormulaValue(value: unknown): boolean {
  if (typeof value === 'string') return value.trimStart().startsWith('=');
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return 'formula' in candidate || 'sharedFormula' in candidate;
}

function isErrorValue(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return 'error' in (value as Record<string, unknown>);
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (isFormulaValue(value) || isErrorValue(value)) return '';
  if (typeof value === 'object') {
    const candidate = value as { result?: unknown; text?: unknown; richText?: Array<{ text?: string }> };
    if (typeof candidate.text === 'string') return candidate.text.trim();
    if (Array.isArray(candidate.richText)) return candidate.richText.map((part) => part.text ?? '').join('').trim();
    if ('result' in candidate) return cellText(candidate.result);
    return '';
  }
  return String(value).trim();
}

function hasCellContent(value: unknown): boolean {
  return isFormulaValue(value) || isErrorValue(value) || cellText(value) !== '' || value === 0;
}

function columnName(index: number): string {
  let value = index + 1;
  let output = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    output = String.fromCharCode(65 + remainder) + output;
    value = Math.floor((value - 1) / 26);
  }
  return output;
}

export function parseImportPrice(value: unknown): number | null {
  if (typeof value !== 'string') return parseMoney(value);
  const cleaned = value.trim().replace(/^[¥￥]\s*/, '');
  if (cleaned.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) return null;
  return parseMoney(cleaned.replaceAll(',', ''));
}

function headerName(value: unknown): string {
  return cellText(value);
}

function matchPriceField(header: string): keyof typeof PRICE_HEADER_ALIASES | null {
  const normalized = normalizeHeader(header);
  if (!normalized) return null;
  for (const [field, aliases] of Object.entries(PRICE_HEADER_ALIASES) as Array<[keyof typeof PRICE_HEADER_ALIASES, string[]]>) {
    if (aliases.some((alias) => normalizeHeader(alias) === normalized)) return field;
  }
  return null;
}

function isPromotionHeader(header: string): boolean {
  const normalized = normalizeHeader(header);
  return PROMOTION_HEADER_ALIASES.some((alias) => normalizeHeader(alias) === normalized);
}

const BRAND_HEADER_ALIASES = ['品牌', '厂家', '厂牌', 'brand', 'manufacturer'];
const NAME_HEADER_ALIASES = ['商品名', '名称', '产品名称', '产品名', '品名', 'name', 'productname', 'product'];
const CATALOG_HEADER_ALIASES = ['货号', '产品货号', 'catalognumber', 'catalogno', 'catno', 'sku', 'catalog'];
const PRIMARY_SPEC_HEADER_ALIASES = ['规格', '主规格', '包装规格', '规格1', 'spec', 'specification'];
const TARGET_FIELD_HEADER_ALIASES = ['字段', '目标字段', '价格字段', 'targetfield', 'field', 'pricefield'];
const TARGET_VALUE_HEADER_ALIASES = ['值', '目标值', '价格值', '目标价格', 'targetvalue', 'value', 'pricevalue'];

type SpecGroup = {
  specIndex: number;
  specColumn: number | null;
  fields: Partial<Record<keyof typeof PRICE_HEADER_ALIASES, number>>;
};

function specIndexFromHeader(header: string): number | null {
  const match = header.trim().match(SPEC_HEADER);
  return match ? Number(match[1]) : null;
}

function isPrimarySpecHeader(header: string): boolean {
  return PRIMARY_SPEC_HEADER_ALIASES.map(normalizeHeader).includes(normalizeHeader(header));
}

function buildSpecGroups(headers: unknown[]): SpecGroup[] | null {
  const names = headers.map((header) => headerName(header));
  const catalogIndex = headerIndex(names, CATALOG_HEADER_ALIASES);
  if (catalogIndex < 0) return null;

  const primarySpecColumn = names.findIndex(isPrimarySpecHeader);
  const specStarts: Array<{ index: number; column: number }> = [];
  names.forEach((name, column) => {
    const specIndex = specIndexFromHeader(name);
    if (specIndex != null) specStarts.push({ index: specIndex, column });
  });

  const groups: SpecGroup[] = [{ specIndex: 1, specColumn: primarySpecColumn >= 0 ? primarySpecColumn : null, fields: {} }];
  const firstSpecColumn = specStarts[0]?.column ?? names.length;
  for (let column = 0; column < firstSpecColumn; column += 1) {
    if (column === primarySpecColumn) continue;
    const field = matchPriceField(names[column] ?? '');
    if (field) {
      if (groups[0].fields[field] != null) return null;
      groups[0].fields[field] = column;
    }
  }

  for (let i = 0; i < specStarts.length; i += 1) {
    const start = specStarts[i];
    const end = specStarts[i + 1]?.column ?? names.length;
    const group: SpecGroup = { specIndex: start.index, specColumn: start.column, fields: {} };
    for (let column = start.column + 1; column < end; column += 1) {
      const field = matchPriceField(names[column] ?? '');
      if (field) {
        if (group.fields[field] != null) return null;
        group.fields[field] = column;
      }
    }
    groups.push(group);
  }

  return groups;
}

type PriceCellResult = { value: number | null; error?: PricingAdjustmentRowError };

function parsePriceCell(value: unknown, row: number, column: string): PriceCellResult {
  if (value == null || (typeof value === 'string' && !value.trim())) return { value: null };
  const price = parseImportPrice(value);
  if (price != null) return { value: price };
  const code = isFormulaValue(value) ? 'FORMULA_CELL' : isErrorValue(value) ? 'ERROR_CELL'
    : String(value).trim().startsWith('-') ? 'NEGATIVE_PRICE' : /^nan$/i.test(String(value).trim()) ? 'NAN_PRICE' : 'INVALID_PRICE';
  return { value: null, error: { row, column, code, message: column + '必须是非负数字，不能使用公式或错误值' } };
}

function pricesFromRow(
  row: unknown[],
  group: SpecGroup,
  headers: string[],
  rowNumber: number,
): { prices: { originalPrice: number | null; price: number | null; promotionalPrice: null; costPrice: number | null; minimumSalePrice: number | null }; errors: PricingAdjustmentRowError[] } {
  const errors: PricingAdjustmentRowError[] = [];
  const parse = (field: keyof typeof PRICE_HEADER_ALIASES): number | null => {
    const columnIndex = group.fields[field];
    if (columnIndex == null) return null;
    const result = parsePriceCell(row[columnIndex], rowNumber, headers[columnIndex] || columnName(columnIndex));
    if (result.error) errors.push(result.error);
    return result.value;
  };
  return {
    prices: {
      originalPrice: parse('originalPrice'),
      price: parse('price'),
      promotionalPrice: null,
      costPrice: parse('costPrice'),
      minimumSalePrice: parse('minimumSalePrice'),
    },
    errors,
  };
}

function hasAnyPrice(prices: Partial<CatalogPriceItem>): boolean {
  return [prices.price, prices.originalPrice, prices.costPrice, prices.minimumSalePrice].some(value => value != null);
}

function detectHeaderRow(rows: unknown[][]): number | null {
  const limit = Math.min(rows.length, PRICING_ADJUSTMENT_MAX_HEADER_SCAN_ROWS);
  for (let index = 0; index < limit; index += 1) {
    const row = rows[index];
    if (!Array.isArray(row)) continue;
    const names = row.map(headerName);
    const catalog = headerIndex(names, CATALOG_HEADER_ALIASES);
    const field = headerIndex(names, TARGET_FIELD_HEADER_ALIASES);
    const value = headerIndex(names, TARGET_VALUE_HEADER_ALIASES);
    const price = names.some((name) => matchPriceField(name) != null || isPromotionHeader(name));
    if (catalog >= 0 && (price || (field >= 0 && value >= 0))) return index;
  }
  return null;
}

function targetField(value: unknown): keyof Pick<ImportedAdjustmentRow, 'originalPrice' | 'price' | 'promotionalPrice' | 'costPrice' | 'minimumSalePrice'> | null {
  const normalized = normalizeHeader(cellText(value));
  if (!normalized) return null;
  if (isPromotionHeader(normalized)) return 'promotionalPrice';
  return matchPriceField(normalized);
}

export function importedRowHasFilePrices(row: Pick<ImportedAdjustmentRow, 'originalPrice' | 'price' | 'promotionalPrice' | 'costPrice' | 'minimumSalePrice'>): boolean {
  return hasAnyPrice(row);
}

export function toCatalogMatchItem(row: Pick<ImportedAdjustmentRow, 'catalogNumber' | 'spec' | 'brand' | 'manuallyResolved'>): {
  manuallyResolved?: boolean;
  catalogNumber: string;
  spec?: string;
  brand?: string;
} {
  return {
    catalogNumber: row.catalogNumber,
    ...(row.manuallyResolved ? { manuallyResolved: true } : {}),
    ...(row.spec.trim() ? { spec: row.spec } : {}),
    ...(row.brand.trim() ? { brand: row.brand } : {}),
  };
}

export function toCatalogPriceItem(row: ImportedAdjustmentRow): CatalogPriceItem {
  return {
    catalogNumber: row.catalogNumber,
    ...(row.spec.trim() ? { spec: row.spec } : {}),
    ...(row.name.trim() ? { name: row.name } : {}),
    ...(row.brand.trim() ? { brand: row.brand } : {}),
    ...(row.manuallyResolved ? { manuallyResolved: true } : {}),
    ...(row.originalPrice != null ? { originalPrice: row.originalPrice } : {}),
    ...(row.price != null ? { price: row.price } : {}),
    ...(row.costPrice != null ? { costPrice: row.costPrice } : {}),
    ...(row.minimumSalePrice != null ? { minimumSalePrice: row.minimumSalePrice } : {}),
  };
}

export function parsePricingAdjustmentImport(
  rows: unknown[][],
  options: PricingAdjustmentImportOptions = {},
): PricingAdjustmentImportSuccess | PricingAdjustmentImportFailure {
  const selectedBrand = (options.selectedBrand ?? '').trim();
  const maxRows = options.maxRows ?? MAX_PRICE_ADJUSTMENT_CATALOGS;
  const sourceRows = rows.filter((row): row is unknown[] => Array.isArray(row));
  if (sourceRows.length === 0) return { ok: false, error: '表格没有数据。', code: 'EMPTY_FILE', metadata: options.metadata };

  const detected = options.headerRow != null ? options.headerRow - 1 : detectHeaderRow(sourceRows);
  if (detected == null || detected < 0 || detected >= sourceRows.length) {
    return { ok: false, error: '未识别到表头，请在前 10 行内放置包含“货号”的表头。', code: 'HEADER_NOT_FOUND', metadata: options.metadata };
  }
  const headers = sourceRows[detected] ?? [];
  const names = headers.map(headerName);
  const groups = buildSpecGroups(headers);
  const metadata = options.metadata
    ? { ...options.metadata, detectedHeaderRow: options.metadata.detectedHeaderRow || detected + 1 }
    : undefined;
  const rowErrors: PricingAdjustmentRowError[] = [];
  const headerRowNumber = detected + 1;

  if (!groups) {
    return { ok: false, error: '请检查货号列和同一规格的重复价格列。', code: 'INVALID_HEADERS', metadata };
  }

  const brandIndex = headerIndex(names, BRAND_HEADER_ALIASES);
  const nameIndex = headerIndex(names, NAME_HEADER_ALIASES);
  const catalogIndex = headerIndex(names, CATALOG_HEADER_ALIASES);
  const targetFieldIndex = headerIndex(names, TARGET_FIELD_HEADER_ALIASES);
  const targetValueIndex = headerIndex(names, TARGET_VALUE_HEADER_ALIASES);
  const longFormat = targetFieldIndex >= 0 && targetValueIndex >= 0;
  if (longFormat && groups.some(group => Object.keys(group.fields).length)) {
    return { ok: false, error: '请分别导入长表和宽表，避免遗漏价格字段。', code: 'MIXED_FORMAT', metadata };
  }
  const wide = !longFormat && (groups.length > 1 || Object.values(groups[0]?.fields ?? {}).filter((value) => value != null).length >= 2);

  names.forEach((header, column) => {
    if (isPromotionHeader(header)) {
      rowErrors.push({ row: headerRowNumber, column: header || columnName(column), code: PROMOTION_FIELD_CODE, message: PRICING_ADJUSTMENT_PROMOTION_GUIDANCE });
    }
  });
  if (rowErrors.length) return { ok: false, error: rowErrors[0].message, code: rowErrors[0].code, rowErrors, metadata };
  const imported: ImportedAdjustmentRow[] = [];
  const bodyStart = detected + 1;
  let bodyHadContent = false;

  for (let sourceIndex = bodyStart; sourceIndex < sourceRows.length; sourceIndex += 1) {
    if (imported.length > maxRows || rowErrors.length >= 1000) break;
    const row = sourceRows[sourceIndex] ?? [];
    if (!row.some(hasCellContent)) continue;
    bodyHadContent = true;
    const excelRow = sourceIndex + 1;
    const brandRaw = brandIndex >= 0 ? row[brandIndex] : '';
    const nameRaw = nameIndex >= 0 ? row[nameIndex] : '';
    const catalogRaw = catalogIndex >= 0 ? row[catalogIndex] : '';
    const brandCell = cellText(brandRaw);
    const nameCell = cellText(nameRaw);
    const catalogNumber = cellText(catalogRaw);
    const brand = brandCell || selectedBrand;
    const name = nameCell;
    const catalogColumn = names[catalogIndex] || columnName(catalogIndex);
    if (typeof catalogRaw === 'number') {
      rowErrors.push({ row: excelRow, column: catalogColumn, code: 'NUMERIC_CATALOG_NUMBER', message: '货号必须按文本格式保存，不能为数字' });
    } else if (!catalogNumber || typeof catalogRaw === 'boolean') {
      rowErrors.push({ row: excelRow, column: catalogColumn, code: isFormulaValue(catalogRaw) ? 'FORMULA_CELL' : 'MISSING_CATALOG_NUMBER', message: '请填写文本货号，不能使用公式' });
      continue;
    }
    for (const column of [brandIndex, nameIndex, ...groups.map(group => group.specColumn ?? -1)]) {
      if (column >= 0 && (isFormulaValue(row[column]) || isErrorValue(row[column]))) {
        rowErrors.push({ row: excelRow, column: names[column], code: 'FORMULA_CELL', message: '商品标识不能包含公式或错误值' });
      }
    }

    if (longFormat) {
      const rawTarget = row[targetFieldIndex];
      const field = targetField(rawTarget);
      const targetColumnName = names[targetFieldIndex] || '目标字段';
      const valueColumnName = names[targetValueIndex] || '目标值';
      if (field === 'promotionalPrice' || isPromotionHeader(cellText(rawTarget))) {
        rowErrors.push({ row: excelRow, column: targetColumnName, code: PROMOTION_FIELD_CODE, message: `${targetColumnName}不支持促销字段。${PRICING_ADJUSTMENT_PROMOTION_GUIDANCE}` });
      }
      if (!field || field === 'promotionalPrice') {
        if (!field) rowErrors.push({ row: excelRow, column: targetColumnName, code: 'INVALID_TARGET_FIELD', message: `${targetColumnName}必须是原价、售价、成本价或最低限价` });
        continue;
      }
      const parsed = parsePriceCell(row[targetValueIndex], excelRow, valueColumnName);
      if (parsed.error) rowErrors.push(parsed.error);
      const prices: Pick<ImportedAdjustmentRow, 'originalPrice' | 'price' | 'promotionalPrice' | 'costPrice' | 'minimumSalePrice'> = {
        originalPrice: null,
        price: null,
        promotionalPrice: null,
        costPrice: null,
        minimumSalePrice: null,
      };
      prices[field] = parsed.value;
      const spec = groups[0]?.specColumn != null ? cellText(row[groups[0].specColumn]) : '';
      imported.push({
        rowNumber: excelRow,
        brand,
        name,
        catalogNumber,
        spec,
        specIndex: 1,
        ...prices,
        status: 'ready',
        note: '待核对货号',
      });
      continue;
    }

    for (const group of groups) {
      const spec = group.specColumn != null ? cellText(row[group.specColumn]) : '';
      const priceResult = pricesFromRow(row, group, names, excelRow);
      rowErrors.push(...priceResult.errors);
      const prices = priceResult.prices;
      const isPrimary = group.specIndex === 1;
      if (!isPrimary && !spec && !hasAnyPrice(prices)) continue;

      if (!isPrimary && !spec) {
        imported.push({ rowNumber: excelRow, brand, name, catalogNumber, spec: '', specIndex: group.specIndex, ...prices, status: 'invalid', note: `规格${group.specIndex}有价格但未填写规格` });
        continue;
      }

      imported.push({ rowNumber: excelRow, brand, name, catalogNumber, spec, specIndex: group.specIndex, ...prices, status: 'ready', note: '待核对货号' });
    }
  }

  if (rowErrors.length) return { ok: false, error: rowErrors[0].message, code: rowErrors[0].code, rowErrors, metadata };
  if (!bodyHadContent || imported.length === 0) {
    return { ok: false, error: '表格没有可导入的货号。', code: 'EMPTY_ROWS', rowErrors: rowErrors.length > 0 ? rowErrors : undefined, metadata };
  }
  if (imported.length > maxRows) {
    const error = `单次最多导入 ${maxRows.toLocaleString('zh-CN')} 行，请拆分文件。`;
    return { ok: false, error, code: 'ROW_LIMIT', rowErrors: rowErrors.length > 0 ? rowErrors : undefined, metadata };
  }
  return { ok: true, rows: imported, wide, metadata, rowErrors };
}

export const CATALOG_NAME_REVIEW_PREFIX = '货号重合但商品不一致';
export const CATALOG_MANUAL_MATCH_PREFIX = '已匹配（人工确认）';
export const CATALOG_REVIEW_SKIPPED_NOTE = '已跳过，不改价';

export function catalogMatchKey(catalogNumber: string, spec: string): string {
  return `${normalizeCatalogNumber(catalogNumber)}::${normalizeCatalogNumber(spec)}`;
}

export function catalogNameReviewNote(productName: string): string {
  return productName ? `${CATALOG_NAME_REVIEW_PREFIX}（站内：${productName}）` : CATALOG_NAME_REVIEW_PREFIX;
}

export function catalogAmbiguousReviewNote(brands: string): string {
  return brands ? `货号对应多个商品（${brands}）` : '货号对应多个商品';
}

function candidateBrandsFromMatch(match: CatalogMatchResult): string[] {
  if (Array.isArray(match.candidateBrands) && match.candidateBrands.length > 0) {
    return [...new Set(match.candidateBrands.map((brand) => brand.trim()).filter(Boolean))];
  }
  return (match.productName || match.name || '')
    .split('、')
    .map((brand) => brand.trim())
    .filter(Boolean);
}

function matchProductName(match: CatalogMatchResult | undefined): string {
  if (match?.productName) return match.productName;
  const name = match?.name || '';
  const spec = match?.spec?.trim();
  if (spec) {
    const suffix = ` / ${spec}`;
    if (name.endsWith(suffix)) return name.slice(0, name.length - suffix.length);
  }
  return name;
}

export function importedRowIsMissing(row: ImportedAdjustmentRow): boolean {
  return row.status === 'invalid' && row.note === '未找到商品' && Boolean(row.catalogNumber.trim());
}

export function applyCatalogMatchResults(
  rows: ImportedAdjustmentRow[],
  matches: CatalogMatchResult[],
): ImportedAdjustmentRow[] {
  const byKey = new Map<string, CatalogMatchResult>();
  for (const match of matches) {
    byKey.set(catalogMatchKey(match.catalogNumber, match.spec), match);
  }
  return rows.map((row, index) => {
    if (row.manuallyResolved) return row;
    if (row.status === 'duplicate' || row.status === 'review') return row;
    if (row.status === 'invalid' && !importedRowIsMissing(row)) return row;
    const token = catalogMatchKey(row.catalogNumber, row.spec);
    const positional = matches[index];
    const match = positional && catalogMatchKey(positional.catalogNumber, positional.spec) === token ? positional : byKey.get(token);
    const siteName = matchProductName(match);
    if (match?.ambiguous) {
      const brands = candidateBrandsFromMatch(match);
      return {
        ...row,
        ...(match.manuallyResolved ? { manuallyResolved: true } : {}),
        status: 'review',
        siteName: brands.join('、') || siteName,
        candidateBrands: brands,
        note: catalogAmbiguousReviewNote(brands.join('、') || siteName || match.name || ''),
      };
    }
    if (!match?.matched) {
      if (match?.nameConflict) {
        return {
          ...row,
          ...(match.manuallyResolved ? { manuallyResolved: true } : {}),
          status: 'review',
          siteName,
          candidateBrands: [],
          note: catalogNameReviewNote(siteName),
        };
      }
      return { ...row, ...(match?.manuallyResolved ? { manuallyResolved: true } : {}), status: 'invalid', note: '未找到商品' };
    }
    const identity = assessImportedProductName(row.name, siteName, { brand: row.brand }).identity;
    if (!match.manuallyResolved && identity === 'conflict') {
      return {
        ...row,
        ...(match.manuallyResolved ? { manuallyResolved: true } : {}),
        status: 'review',
        siteName: siteName || match.name || '',
        candidateBrands: [],
        note: catalogNameReviewNote(siteName || match.name || ''),
      };
    }
    const nameHint = identity === 'keyword' || identity === 'similar' ? '（商品名部分一致）' : '';
    return {
      ...row,
      ...(match.manuallyResolved ? { manuallyResolved: true } : {}),
      status: 'ready',
      siteName: siteName || undefined,
      note: match.name ? `已匹配：${match.name}${nameHint}` : `已匹配${nameHint}`,
    };
  });
}

export const DEFAULT_FILE_ADJUSTMENT_REASON = '按导入表格更新价格';

export function importedRowIsUsable(row: ImportedAdjustmentRow): boolean {
  return row.status === 'ready' || row.status === 'warning';
}

export function importedRowIsMatched(row: ImportedAdjustmentRow): boolean {
  return importedRowIsUsable(row) && row.note.startsWith('已匹配');
}

export function importedRowsNeedCatalogRematch(rows: ImportedAdjustmentRow[]): boolean {
  return rows.some((row) => importedRowIsMissing(row) || (importedRowIsUsable(row) && !importedRowIsMatched(row)));
}

export function importedRowNeedsReview(row: ImportedAdjustmentRow): boolean {
  return row.status === 'review';
}

export function reviewRowNeedsBrandChoice(row: ImportedAdjustmentRow): boolean {
  return importedRowNeedsReview(row) && (row.candidateBrands?.length ?? 0) > 1;
}

export function confirmImportedReviewRow(
  row: ImportedAdjustmentRow,
  options?: { brand?: string },
): ImportedAdjustmentRow {
  const brand = (options?.brand ?? row.brand).trim();
  const siteName = row.siteName?.trim() || '';
  return {
    ...row,
    brand: brand || row.brand,
    manuallyResolved: true,
    status: 'ready',
    note: siteName ? `${CATALOG_MANUAL_MATCH_PREFIX}：${siteName}` : CATALOG_MANUAL_MATCH_PREFIX,
  };
}

export function skipImportedReviewRow(row: ImportedAdjustmentRow): ImportedAdjustmentRow {
  return {
    ...row,
    status: 'invalid',
    note: CATALOG_REVIEW_SKIPPED_NOTE,
  };
}

export function applyImportedReviewDecision(
  rows: ImportedAdjustmentRow[],
  target: Pick<ImportedAdjustmentRow, 'catalogNumber' | 'spec' | 'rowNumber'>,
  decision: { action: 'confirm'; brand?: string } | { action: 'skip' },
): ImportedAdjustmentRow[] {
  return rows.map((row) => {
    if (!importedRowNeedsReview(row)) return row;
    if (row.rowNumber !== target.rowNumber) return row;
    if (normalizeCatalogNumber(row.catalogNumber) !== normalizeCatalogNumber(target.catalogNumber)) return row;
    if (normalizeCatalogNumber(row.spec) !== normalizeCatalogNumber(target.spec)) return row;
    if (decision.action === 'skip') return skipImportedReviewRow(row);
    return confirmImportedReviewRow(row, { brand: decision.brand });
  });
}

export function confirmNameConflictReviewRows(rows: ImportedAdjustmentRow[]): ImportedAdjustmentRow[] {
  return rows.map((row) => {
    if (!importedRowNeedsReview(row) || reviewRowNeedsBrandChoice(row)) return row;
    return confirmImportedReviewRow(row, { brand: row.candidateBrands?.[0] || row.brand });
  });
}

export type MissingCatalogDraft = {
  catalogNumber: string;
  name: string;
  spec: string;
  brand: string;
  originalPrice: number | null;
  price: number | null;
  costPrice: number | null;
  minimumSalePrice: number | null;
  variants: Array<{
    catalogNumber: string;
    spec: string;
    originalPrice: number | null;
    price: number | null;
    costPrice: number | null;
    minimumSalePrice: number | null;
  }>;
};

function variantCatalogNumber(parent: string, spec: string): string {
  const suffix = spec.replace(/\s+/g, '').replace(/[\\/]/g, '-');
  const catalog = `${parent}-${suffix}`;
  return catalog === parent ? `${parent}-pack` : catalog;
}

function pricesOf(row: ImportedAdjustmentRow) {
  return {
    originalPrice: row.originalPrice,
    price: row.price,
    costPrice: row.costPrice,
    minimumSalePrice: row.minimumSalePrice,
  };
}

export function groupMissingCatalogProducts(rows: ImportedAdjustmentRow[]): MissingCatalogDraft[] {
  const groups = new Map<string, ImportedAdjustmentRow[]>();
  for (const row of rows.filter(importedRowIsMissing)) {
    const key = normalizeCatalogNumber(row.catalogNumber);
    const current = groups.get(key) ?? [];
    current.push(row);
    groups.set(key, current);
  }
  const drafts: MissingCatalogDraft[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((left, right) => left.specIndex - right.specIndex || left.rowNumber - right.rowNumber);
    const primary = sorted.find((row) => !row.spec.trim()) ?? sorted[0];
    if (!primary) continue;
    const variants = sorted
      .filter((row) => row !== primary && row.spec.trim())
      .map((row) => ({
        catalogNumber: variantCatalogNumber(primary.catalogNumber, row.spec),
        spec: row.spec.trim(),
        ...pricesOf(row),
      }));
    drafts.push({
      catalogNumber: primary.catalogNumber.trim(),
      name: primary.name.trim() || primary.catalogNumber.trim(),
      spec: primary.spec.trim(),
      brand: primary.brand.trim(),
      ...pricesOf(primary),
      variants,
    });
  }
  return drafts;
}

export function reopenMissingCatalogRows(rows: ImportedAdjustmentRow[], catalogNumbers: string[]): ImportedAdjustmentRow[] {
  const keys = new Set(catalogNumbers.map(normalizeCatalogNumber));
  return rows.map((row) => {
    if (!importedRowIsMissing(row) || !keys.has(normalizeCatalogNumber(row.catalogNumber))) return row;
    return { ...row, status: 'ready', note: '待核对货号' };
  });
}

export function summarizeImportedAdjustmentRows(rows: ImportedAdjustmentRow[]) {
  const unmatched = rows.filter((row) => row.status === 'invalid' && row.note === '未找到商品').length;
  const review = rows.filter(importedRowNeedsReview).length;
  return {
    total: rows.length,
    matched: rows.filter(importedRowIsMatched).length,
    pending: rows.filter((row) => importedRowIsUsable(row) && !row.note.startsWith('已匹配')).length,
    unmatched,
    review,
    invalid: rows.filter((row) => row.status === 'invalid').length - unmatched,
    duplicate: rows.filter((row) => row.status === 'duplicate').length,
    usable: rows.filter(importedRowIsUsable).length,
    pricedUsable: rows.filter((row) => importedRowIsUsable(row) && importedRowHasFilePrices(row)).length,
  };
}

export function getPricingPreviewReadiness(input: {
  brand: string;
  scope: 'category' | 'catalog';
  category: string;
  mode: 'percent' | 'amount' | 'set' | 'file';
  amount: string;
  reason: string;
  rows: ImportedAdjustmentRow[];
}): { ok: boolean; missing: string[]; effectiveReason: string; canWriteFromFile: boolean } {
  const stats = summarizeImportedAdjustmentRows(input.rows);
  const fileMode = input.mode === 'file';
  const numericAmount = Number(input.amount);
  const validAmount = fileMode || (input.amount.trim() !== '' && Number.isFinite(numericAmount) && numericAmount >= 0);
  const canWriteFromFile = input.scope === 'catalog' && stats.pricedUsable > 0;
  const scopeReady = input.scope === 'category' || stats.usable > 0;
  const effectiveReason = input.reason.trim() || (fileMode && canWriteFromFile ? DEFAULT_FILE_ADJUSTMENT_REASON : '');
  const missing = [
    fileMode && input.scope !== 'catalog' ? '导入货号表格' : '',
    fileMode && input.scope === 'catalog' && stats.pricedUsable === 0 ? '导入已匹配且含价格的货号' : '',
    input.scope === 'catalog' && stats.usable === 0 ? '导入已匹配货号' : '',
    !fileMode && !validAmount ? '填写调价数值' : '',
    effectiveReason.length < 2 ? '填写调价原因' : '',
  ].filter(Boolean);
  return {
    ok: scopeReady && effectiveReason.length >= 2 && (fileMode ? canWriteFromFile : validAmount),
    missing,
    effectiveReason,
    canWriteFromFile,
  };
}
