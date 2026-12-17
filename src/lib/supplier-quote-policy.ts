export type BrandPricingPolicy = {
  id?: string;
  name?: string;
  isActive?: boolean | null;
  defaultDiscountRate: number | null;
  supplierQuoteRequiredAbove: number | null;
};

function hasPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** A supplier enquiry gate uses one sale package's catalogue price, not order total. */
export function requiresWrittenSupplierQuote(
  cataloguePrice: number | null | undefined,
  requiredAbove: number | null | undefined,
): boolean {
  if (requiredAbove == null) return false;
  if (!Number.isFinite(requiredAbove) || requiredAbove <= 0) throw new Error('INVALID_SUPPLIER_QUOTE_POLICY');
  // Missing catalogue input cannot establish that the package is below the gate.
  if (cataloguePrice == null || !Number.isFinite(cataloguePrice) || cataloguePrice <= 0) return true;
  return cataloguePrice > requiredAbove;
}

/**
 * Determine whether a brand-policy SKU must fail closed to inquiry / supplier quote.
 * Brands with a confirmed defaultDiscountRate remain directly purchasable unless
 * inactive, exceeding supplierQuoteRequiredAbove, or lacking both catalogue and
 * promotional prices.
 */
export function requiresBrandQuoteForProduct(
  policy: BrandPricingPolicy | null | undefined,
  cataloguePrice: number | null | undefined,
  promotionalPrice?: number | null | undefined,
): boolean {
  if (!policy) return false;
  if (policy.isActive === false) return true;
  if (requiresWrittenSupplierQuote(cataloguePrice, policy.supplierQuoteRequiredAbove)) return true;
  if (policy.defaultDiscountRate != null) {
    return !hasPositiveNumber(cataloguePrice) && !hasPositiveNumber(promotionalPrice);
  }
  return false;
}

export function computeBrandDefaultPrice(
  cataloguePrice: number | null | undefined,
  defaultDiscountRate: number | null | undefined,
): number | null {
  if (!hasPositiveNumber(cataloguePrice)) return null;
  if (typeof defaultDiscountRate !== 'number' || !Number.isFinite(defaultDiscountRate) || defaultDiscountRate <= 0 || defaultDiscountRate > 1) {
    return null;
  }
  return Math.round((cataloguePrice * defaultDiscountRate + Number.EPSILON) * 100) / 100;
}

export const SUPPLIER_WRITTEN_QUOTE_REQUIRED = 'SUPPLIER_WRITTEN_QUOTE_REQUIRED';
