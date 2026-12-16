type CostPriceRecord = {
  costPrice?: unknown;
  costTaxBasis?: unknown;
  costVatRate?: unknown;
  variants?: Array<{ costPrice?: unknown; costTaxBasis?: unknown; costVatRate?: unknown }>;
  prices?: Array<{ kind?: string }>;
};

/** 去掉商品、包装和价格历史上的进货价及进价计税属性。调用方需已确认当前角色不能查看进货价。 */
export function redactProductCostPrice<T extends CostPriceRecord>(product: T): T {
  const next = { ...product };
  delete next.costPrice;
  delete next.costTaxBasis;
  delete next.costVatRate;
  if (product.variants) {
    next.variants = product.variants.map((variant) => {
      const copy = { ...variant };
      delete copy.costPrice;
      delete copy.costTaxBasis;
      delete copy.costVatRate;
      return copy;
    });
  }
  if (product.prices) {
    next.prices = product.prices.filter((price) => price.kind !== 'cost');
  }
  return next;
}
