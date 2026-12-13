import { decideFulfillment, type Pool } from './inventory/fulfillment-decision';
import type { Product, ProductVariant } from '@/types/Product';

export type ProductFulfillmentPresentation = {
  label: string;
  detail: string;
  tone: 'success' | 'warning' | 'error';
};

/** Keep inventory and lead-time language consistent across purchase surfaces. */
export function getProductFulfillmentPresentation(
  product: Pick<Product, 'inStock' | 'stockQuantity'> & Partial<Pool> & { leadTime?: string | null; salesUnit?: string | null },
): ProductFulfillmentPresentation {
  const decision = product.stockMode ? decideFulfillment({
    stockMode: product.stockMode, availableQuantity: product.availableQuantity ?? product.stockQuantity ?? 0,
    supplierStatus: product.supplierStatus ?? 'in_stock', supplierQuantity: product.supplierQuantity ?? null,
  }) : null;
  const quantity = decision?.own ?? product.stockQuantity;
  const lead = product.supplierLeadTime || product.leadTime;
  if (decision ? !decision.inStock : !product.inStock || quantity === 0) {
    return {
      label: '暂时缺货',
      detail: lead ? `预计 ${lead}` : '可提交询价确认货期',
      tone: 'error',
    };
  }
  if ((decision && !decision.own) || (quantity != null && quantity < 0)) {
    return { label: '厂家有货', detail: lead ? `预计 ${lead}` : '', tone: 'success' };
  }
  if (quantity != null && quantity > 0 && quantity <= 5) {
    return {
      label: '库存紧张',
      detail: `仅余 ${quantity}${product.salesUnit || '件'}${product.leadTime ? ` · ${product.leadTime}` : ''}`,
      tone: 'warning',
    };
  }
  return {
    label: '现货',
    detail: product.leadTime || '',
    tone: 'success',
  };
}

// A package may have an independent pool. Otherwise it shares the parent account.
export function variantFulfillment(product: Product, variant?: ProductVariant | null) {
  if (!variant) return product;
  return {
    stockMode: variant.stockMode ?? product.stockMode,
    availableQuantity: variant.stockMode ? variant.availableQuantity : product.availableQuantity,
    supplierStatus: variant.stockMode ? variant.supplierStatus : product.supplierStatus,
    supplierQuantity: variant.stockMode ? variant.supplierQuantity : product.supplierQuantity,
    supplierLeadTime: variant.stockMode ? variant.supplierLeadTime : product.supplierLeadTime,
    inStock: variant.inStock ?? product.inStock,
    stockQuantity: variant.stockQuantity ?? product.stockQuantity,
    leadTime: variant.leadTime ?? product.leadTime,
    salesUnit: variant.salesUnit ?? product.salesUnit,
  };
}

export function cardFulfillment(product: Product) {
  const variants = product.variants ?? [];
  const selected = variants.find(v => v.id && v.spec?.trim() === product.spec?.trim()) ?? variants[0];
  return getProductFulfillmentPresentation(variantFulfillment(product, selected));
}
