import type { FilePriceField } from './pricing-adjustment-rules';

export class AdjustmentError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_ADJUSTMENT',
    readonly details?: Record<string, unknown>) {
    super(message);
  }
}

export type Input = Record<string, unknown>;
export type Prices = Record<FilePriceField, number | null> & { price: number };
export type Change = {
  productId: string;
  variantId: string | null;
  catalogNumber: string;
  productName: string;
  brand: string;
  spec: string | null;
  category: string | null;
  subcategory: string | null;
  pricingMode: string;
  manuallyResolved: boolean;
  changedFields: FilePriceField[];
  beforePrices: Prices;
  afterPrices: Prices;
  warnings: string[];
};

export function integer(value: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === null) return fallback;
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new AdjustmentError('分页或分块参数无效');
  }
  return n;
}

export function pagination(input: Input) {
  const pageSize = integer(input.pageSize ?? input.chunkSize, 50, 1, 400);
  const page = integer(input.page, integer(input.chunkIndex, 0, 0, 1_000_000) + 1, 1, 1_000_001);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function costDenied(): never {
  throw new AdjustmentError('无权修改进货价', 403, 'COST_PRICE_FORBIDDEN');
}

export function countWarnings(rows: { warnings: string[] }[], summary: Record<string, number> = {}) {
  for (const row of rows) {
    for (const key of row.warnings) summary[key] = (summary[key] ?? 0) + 1;
  }
  return summary;
}
