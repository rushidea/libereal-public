export const PRICE_ADJUSTMENT_FIELDS = ['originalPrice', 'price', 'costPrice', 'minimumSalePrice'] as const;

export type BrandDefaultDiscountRequest = {
  target: 'brand_default_discount';
  brand: string;
  brandDefaultDiscountRate: number;
  supplierQuoteRequiredAbove?: number | null;
  scope: 'category';
  priceField: 'originalPrice';
  mode: 'set';
  direction: 'increase';
  amount: number;
  includeVariants: false;
  reason: string;
  approvalHash?: string;
  stepUpToken?: string;
};

export function parseBrandDefaultDiscountRequest(body: unknown):
  | { ok: true; value: BrandDefaultDiscountRequest }
  | { ok: false; error: string } {
  if (!record(body)) {
    return invalid('调价请求格式无效');
  }
  if (body.target !== 'brand_default_discount') {
    return invalid('调整项目无效');
  }
  const brand = text(body.brand);
  const rate = body.brandDefaultDiscountRate;
  const quoteLimit = body.supplierQuoteRequiredAbove;
  const reason = text(body.reason);
  if (!brand) return invalid('请选择需要设置全店默认折扣的品牌');
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0 || rate > 1) {
    return invalid('品牌默认折扣必须大于 0 且不超过 100%');
  }
  if (
    quoteLimit !== undefined
    && quoteLimit !== null
    && (typeof quoteLimit !== 'number'
      || !Number.isFinite(quoteLimit)
      || quoteLimit <= 0
      || quoteLimit > 1_000_000_000
      || Math.abs(Math.round(quoteLimit * 100) - quoteLimit * 100) > 0.000001)
  ) {
    return invalid('人工供应商询价门槛必须是有效的正金额，或明确不设置门槛');
  }
  if (reason.length < 2 || reason.length > 200) {
    return invalid('请填写 2 到 200 字的调整原因');
  }
  return {
    ok: true,
    value: {
      target: 'brand_default_discount',
      brandDefaultDiscountRate: rate,
      brand,
      ...(quoteLimit !== undefined ? { supplierQuoteRequiredAbove: quoteLimit as number | null } : {}),
      scope: 'category',
      priceField: 'originalPrice',
      mode: 'set',
      direction: 'increase',
      amount: rate,
      includeVariants: false,
      reason,
      ...(typeof body.approvalHash === 'string' ? { approvalHash: body.approvalHash } : {}),
      ...(typeof body.stepUpToken === 'string' && body.stepUpToken.trim()
        ? { stepUpToken: text(body.stepUpToken) }
        : {}),
    },
  };
}
export type PriceAdjustmentField = (typeof PRICE_ADJUSTMENT_FIELDS)[number];

export const PRICE_ADJUSTMENT_MODES = ['percent', 'amount', 'set', 'file'] as const;
export type PriceAdjustmentMode = (typeof PRICE_ADJUSTMENT_MODES)[number];

export const FILE_PRICE_FIELDS = PRICE_ADJUSTMENT_FIELDS;
export type FilePriceField = PriceAdjustmentField;

export type CatalogPriceItem = {
  catalogNumber: string;
  spec?: string;
  name?: string;
  brand?: string;
  /** Set only after an operator explicitly resolves an import review row. */
  manuallyResolved?: boolean;
  originalPrice?: number | null;
  price?: number | null;
  costPrice?: number | null;
  minimumSalePrice?: number | null;
};

export type CatalogMatchResult = {
  catalogNumber: string;
  spec: string;
  matched: boolean;
  /** Set only when a reviewer explicitly resolves a non-automatic match. */
  manuallyResolved?: boolean;
  name: string | null;
  productName?: string | null;
  nameConflict?: boolean;
  ambiguous?: boolean;
  candidateBrands?: string[];
};

export type CatalogNameReviewItem = {
  catalogNumber: string;
  spec: string;
  importedName: string;
  productName: string;
};

export const PRICE_ADJUSTMENT_DIRECTIONS = ['increase', 'decrease'] as const;
export type PriceAdjustmentDirection = (typeof PRICE_ADJUSTMENT_DIRECTIONS)[number];

export const PRICE_ADJUSTMENT_SCOPES = ['category', 'catalog'] as const;
export type PriceAdjustmentScope = (typeof PRICE_ADJUSTMENT_SCOPES)[number];

export const MAX_PRICE_ADJUSTMENT_CATALOGS = 50000;
export const PRICE_ADJUSTMENT_SAMPLE_LIMIT = 20;

export type PriceAdjustmentRequest = {
  brand: string;
  scope: PriceAdjustmentScope;
  brands: string[];
  categories: string[];
  subcategories: string[];
  specs: string[];
  confirmSiteWide: boolean;
  catalogNumbers?: string[];
  catalogItems?: CatalogPriceItem[];
  priceField: PriceAdjustmentField;
  mode: PriceAdjustmentMode;
  direction: PriceAdjustmentDirection;
  amount: number;
  includeVariants: boolean;
  reason: string;
};

export function computeAdjustedPrice(
  current: number | null,
  input: Pick<PriceAdjustmentRequest, 'mode' | 'direction' | 'amount'>,
): number | null {
  if (input.mode === 'set') return roundMoney(input.amount);
  if (current === null) return null;
  const delta = input.mode === 'percent' ? (current * input.amount) / 100 : input.amount;
  const next = input.direction === 'increase' ? current + delta : current - delta;
  return roundMoney(Math.max(0, next));
}

export function shouldSkipInquiryAdjustment(pricingMode: string | null | undefined, mode: PriceAdjustmentMode) {
  return pricingMode === 'inquiry' && mode !== 'file' && mode !== 'set';
}

export function normalizeCatalogNumber(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function record(input: unknown): input is Record<string, unknown> {
  return !!input && typeof input === 'object' && !Array.isArray(input);
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseMoney(value: unknown): number | null {
  if (typeof value === 'string' && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) value = Number(value);
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_000_000_000
    ? roundMoney(value) : null;
}

const promotionError = '促销价格请前往 /admin/promotions 管理';
function hasPromo(input: Record<string, unknown>) {
  return 'promotion' in input || 'promotionalPrice' in input ||
    [input.field, input.priceField, input.targetField].some(value => /^(promotion|promotionalprice|促销价)$/i.test(text(value)));
}

function invalid(error: string) {
  return { ok: false as const, error };
}

function parseItems(rows: unknown, prices: boolean) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_PRICE_ADJUSTMENT_CATALOGS) return invalid('请导入 1 至 50,000 行货号');
  const items: CatalogPriceItem[] = [];
  for (const [index, row] of rows.entries()) {
    if (!record(row) || !text(row.catalogNumber)) return invalid(`第 ${index + 1} 行货号必须为文本`);
    if (hasPromo(row)) return invalid(promotionError);
    const item: CatalogPriceItem = { catalogNumber: text(row.catalogNumber) };
    for (const prop of ['brand', 'spec', 'name'] as const) {
      if (row[prop] != null && typeof row[prop] !== 'string') return invalid('商品信息格式无效');
      if (text(row[prop])) item[prop] = text(row[prop]);
    }
    if (row.manuallyResolved === true) item.manuallyResolved = true;
    if (prices) {
      const target = text(row.targetField ?? row.field ?? row.priceField);
      if (target && !FILE_PRICE_FIELDS.includes(target as FilePriceField)) return invalid('价格字段无效');
      if (target && 'value' in row && 'targetValue' in row) return invalid('同一行重复指定目标值');
      for (const field of FILE_PRICE_FIELDS) {
        if (target === field && row[field] != null) return invalid('同一行重复指定价格字段');
        const column = target === field ? ('targetValue' in row ? 'targetValue' : 'value') : field;
        const raw = row[column];
        if (raw == null || (typeof raw === 'string' && !raw.trim())) {
          if (target !== field) continue;
          const message = `第 ${index + 1} 行目标值不能为空`;
          return { ...invalid(message), rowErrors: [{ row: index + 1, column, code: 'MISSING_TARGET_VALUE', message }] };
        }
        const value = parseMoney(raw);
        if (value === null) {
          const message = `第 ${index + 1} 行 ${field} 价格无效`;
          return { ...invalid(message), rowErrors: [{ row: index + 1, column, code: 'INVALID_PRICE', message }] };
        }
        item[field] = value;
      }
    }
    items.push(item);
  }
  return { ok: true as const, items };
}

export function parseCatalogMatchRequest(body: unknown) {
  if (!record(body)) return invalid('请求格式无效');
  if (hasPromo(body)) return invalid(promotionError);
  const parsed = parseItems(body.catalogItems, false);
  if (!parsed.ok) return parsed;
  return { ...parsed, brand: text(body.brand) };
}

function strings(raw: unknown): string[] | null {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length > MAX_PRICE_ADJUSTMENT_CATALOGS) return null;
  const values = new Map<string, string>();
  for (const entry of list) {
    if (typeof entry !== 'string') return null;
    const key = normalizeCatalogNumber(entry);
    if (key && !values.has(key)) values.set(key, entry.trim());
  }
  return [...values.values()];
}

type PriceAdjustmentFailure = {
  ok: false;
  error: string;
  rowErrors?: Array<{ row: number; column: string; code: string; message: string }>;
};

export function parsePriceAdjustmentRequest(
  body: { target: unknown } & Record<string, unknown>,
): ReturnType<typeof parseBrandDefaultDiscountRequest>;
export function parsePriceAdjustmentRequest(
  body: Record<string, unknown> & { target?: undefined },
): { ok: true; value: PriceAdjustmentRequest } | PriceAdjustmentFailure;
export function parsePriceAdjustmentRequest(
  body: unknown,
): { ok: true; value: PriceAdjustmentRequest | BrandDefaultDiscountRequest } | PriceAdjustmentFailure;
export function parsePriceAdjustmentRequest(body: unknown) {
  if (!record(body)) return invalid('请求格式无效');
  const input = { ...body, ...(record(body.scope) ? body.scope : {}), ...(record(body.rule) ? body.rule : {}) };
  if (hasPromo(body) || hasPromo(input)) return invalid(promotionError);
  if ('target' in body || 'target' in input) return parseBrandDefaultDiscountRequest(body);
  if (input.targetField !== undefined && (input.field !== undefined || input.priceField !== undefined)) return invalid('请只指定一个价格字段');
  const mode = (input.mode === 'import' ? 'file' : input.mode === 'rule' ? input.operation : input.mode) as PriceAdjustmentMode;
  const file = mode === 'file';
  const priceField = (input.priceField ?? input.field ?? input.targetField ?? 'price') as PriceAdjustmentField;
  const direction = (input.direction ?? 'increase') as PriceAdjustmentDirection;
  if (!PRICE_ADJUSTMENT_FIELDS.includes(priceField)) return invalid('价格字段无效');
  if (!PRICE_ADJUSTMENT_MODES.includes(mode)) return invalid('调价方式无效');
  if (!PRICE_ADJUSTMENT_DIRECTIONS.includes(direction)) return invalid('调整方向无效');
  const amount = file ? 0 : parseMoney(input.amount ?? input.value);
  if (amount === null || (mode === 'percent' && amount > 10000)) return invalid('调价数值无效');
  const reason = text(input.reason);
  if (reason.length > 200) return invalid('调价原因最多 200 字');
  if (input.includeVariants !== undefined && typeof input.includeVariants !== 'boolean') return invalid('规格选项无效');
  const brands = strings(input.brands ?? input.brand);
  const categories = strings(input.categories ?? input.category);
  const subcategories = strings(input.subcategories ?? input.subcategory);
  const specs = strings(input.specs ?? input.spec);
  if (!brands || !categories || !subcategories || !specs) return invalid('筛选条件无效');
  let catalogItems: CatalogPriceItem[] | undefined;
  if (file || (Array.isArray(input.catalogItems) && input.catalogItems.length)) {
    const parsed = parseItems(input.catalogItems, file);
    if (!parsed.ok) return parsed;
    catalogItems = parsed.items;
  }
  const catalogNumbers = strings(file ? catalogItems?.map(item => item.catalogNumber) : input.catalogNumbers ?? input.skus ?? input.skuList);
  if (!catalogNumbers || (body.scope === 'catalog' && !catalogNumbers.length)) return invalid('请指定货号');
  if (typeof body.scope === 'string' && !['catalog', 'category', 'all', 'rule'].includes(body.scope)) return invalid('调价范围无效');
  const confirmSiteWide = input.confirmSiteWide === true;
  if (!catalogNumbers.length && !brands.length && !categories.length && !subcategories.length && !specs.length && !confirmSiteWide) {
    return invalid('请选择调价范围，或明确确认全站调价');
  }
  const value: PriceAdjustmentRequest = {
    brand: text(input.brand), brands, categories, subcategories, specs, confirmSiteWide,
    scope: catalogNumbers.length ? 'catalog' : 'category', catalogNumbers, catalogItems,
    priceField, mode, direction, amount, reason, includeVariants: input.includeVariants !== false,
  };
  return { ok: true as const, value };
}

export function rulePredicate(request: PriceAdjustmentRequest) {
  const match = (values: string[]) => {
    const keys = new Set(values.map(normalizeCatalogNumber));
    return (value: string | null) => !keys.size || keys.has(normalizeCatalogNumber(value ?? ''));
  };
  const brand = match(request.brands);
  const category = match(request.categories);
  const subcategory = match(request.subcategories);
  const spec = match(request.specs);
  const sku = match(request.catalogNumbers ?? []);
  return (row: { brand: string; category: string | null; subcategory: string | null; spec: string | null; catalogNumber: string }) =>
    brand(row.brand) && category(row.category) && subcategory(row.subcategory) && spec(row.spec) && sku(row.catalogNumber);
}
