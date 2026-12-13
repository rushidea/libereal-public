import type { Prisma } from '@prisma/client';

type ItemRecord = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positiveInteger(value: unknown, fallback = 1): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function nonNegativeInteger(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function positiveIntegerOrNull(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Removes server-only pricing provenance before exposing persisted pricing to a caller. */
export function customerVisiblePricingSnapshot(value: string | null | undefined): string | null {
  if (value == null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const snapshot = { ...(parsed as Record<string, unknown>) };
    delete snapshot.couponPromotionPricingEvidence;
    delete snapshot.couponPromotionIdentity;
    delete snapshot.couponPolicyAudit;
    delete snapshot.couponPolicyAudits;
    delete snapshot.referencePriceApplied;
    delete snapshot.referencePricePromotionId;
    delete snapshot.referencePriceEligible;
    delete snapshot.unifiedPricingEvidenceHash;
    delete snapshot.appliedSource;
    const safeStepLabels: Record<string, { source: string; reason: string }> = {
      base: { source: 'base_price', reason: '商品基础价格' },
      variant: { source: 'variant_price', reason: '规格价格' },
      tier_discount: { source: 'tier_discount', reason: '等级优惠' },
      brand_discount: { source: 'brand_discount', reason: '品牌优惠' },
      promotion: { source: 'promotion', reason: '活动优惠' },
      manual_adjustment: { source: 'manual_adjustment', reason: '价格调整' },
      minimum_price: { source: 'minimum_price', reason: '最低价保护' },
    };
    if (Array.isArray(snapshot.steps)) {
      snapshot.steps = snapshot.steps.map((step) => {
        if (!step || typeof step !== 'object' || Array.isArray(step)) return step;
        const customerStep = { ...(step as Record<string, unknown>) };
        const safe = typeof customerStep.stage === 'string' ? safeStepLabels[customerStep.stage] : undefined;
        if (safe) {
          customerStep.source = safe.source;
          customerStep.reason = safe.reason;
        } else {
          delete customerStep.source;
          delete customerStep.reason;
        }
        return customerStep;
      });
    }
    return JSON.stringify(snapshot);
  } catch {
    // A malformed snapshot cannot be proven free of private server-side pricing evidence.
    return null;
  }
}

export function inquiryItemStoredBrand(metadata: string | null | undefined): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>;
    return text(parsed.brand);
  } catch {
    return null;
  }
}

function itemName(item: ItemRecord): string {
  const product = item.product && typeof item.product === 'object'
    ? item.product as ItemRecord
    : null;
  return text(item.name) ?? text(product?.name) ?? 'Unknown';
}

export function toInquiryItemCreates(items: ItemRecord[]): Prisma.InquiryItemCreateWithoutInquiryInput[] {
  return items.map((item, position) => {
    const unitPrice = number(item.price) ?? number(item.unitPrice);
    const quantity = positiveInteger(item.quantity);
    const knownKeys = new Set([
      'id', 'inquiryItemId',
      'productId', 'catalogNumber', 'name', 'product', 'price', 'unitPrice', 'clientPrice',
      'quantity', 'lineTotal', 'leadTime', 'actualLeadTime', 'available', 'ordered',
      'pricingSource', 'pricingSnapshot',
    ]);
    const metadata = Object.fromEntries(Object.entries(item).filter(([key]) => !knownKeys.has(key)));

    return {
      position,
      productId: text(item.productId),
      catalogNumber: text(item.catalogNumber),
      name: itemName(item),
      unitPrice,
      clientPrice: number(item.clientPrice),
      quantity,
      lineTotal: number(item.lineTotal) ?? (unitPrice == null ? null : unitPrice * quantity),
      leadTime: text(item.actualLeadTime) ?? text(item.leadTime),
      available: typeof item.available === 'boolean' ? item.available : null,
      ordered: item.ordered === true,
      pricingSource: text(item.pricingSource),
      metadata: Object.keys(metadata).length ? JSON.stringify(metadata) : null,
    };
  });
}

function orderItemMetadata(item: ItemRecord): string | null {
  const explicit = text(item.metadata);
  let record: Record<string, unknown> | null = null;
  if (explicit) {
    try {
      const parsed = JSON.parse(explicit) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return explicit;
      record = parsed as Record<string, unknown>;
    } catch {
      return explicit;
    }
  }
  const variantId = text(item.variantId);
  const storedVariantId = record?.variantId;
  const hasVariantId = typeof storedVariantId === 'string' && storedVariantId.trim().length > 0;
  if (variantId && !hasVariantId) record = { ...(record ?? {}), variantId };
  if (!record || Object.keys(record).length === 0) return null;
  return JSON.stringify(record);
}

export function toOrderItemCreates(items: ItemRecord[]): Prisma.OrderItemCreateWithoutOrderInput[] {
  return items.map((item, position) => ({
    position,
    productId: text(item.productId),
    catalogNumber: text(item.catalogNumber),
    name: itemName(item),
    brand: text(item.brand),
    unitPrice: number(item.price) ?? number(item.unitPrice) ?? 0,
    clientPrice: number(item.clientPrice),
    quantity: positiveInteger(item.quantity),
    quotedQuantity: positiveIntegerOrNull(item.quotedQuantity),
    shippedQty: nonNegativeInteger(item.shippedQty),
    leadTime: text(item.actualLeadTime) ?? text(item.leadTime),
    status: text(item.status) ?? 'pending',
    metadata: orderItemMetadata(item),
    pricingSnapshot: text(item.pricingSnapshot),
  }));
}

type InquiryItemView = {
  id?: string;
  productId: string | null;
  catalogNumber: string | null;
  name: string;
  unitPrice: number | null;
  clientPrice: number | null;
  quantity: number;
  lineTotal: number | null;
  leadTime: string | null;
  available: boolean | null;
  ordered: boolean;
  pricingSource: string | null;
  metadata: string | null;
};

function customerLeadTimeFromMetadata(metadata: string | null): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>;
    return text(parsed.customerLeadTime);
  } catch {
    return null;
  }
}

type OrderItemView = {
  id: string;
  productId: string | null;
  catalogNumber: string | null;
  name: string;
  brand: string | null;
  unitPrice: number;
  clientPrice: number | null;
  quantity: number;
  quotedQuantity?: number | null;
  shippedQty: number;
  leadTime: string | null;
  status: string;
  pricingSnapshot: string | null;
  metadata?: string | null;
};

export function inquiryItemView(item: InquiryItemView, options?: { productBrand?: string | null }) {
  let variantId: string | null = null;
  let spec: string | null = null;
  let unit: string | null = null;
  if (item.metadata) {
    try {
      const metadata = JSON.parse(item.metadata) as Record<string, unknown>;
      variantId = text(metadata.variantId);
      spec = text(metadata.spec);
      unit = text(metadata.unit);
    } catch { /* malformed metadata is ignored */ }
  }
  return {
    ...(item.id ? { id: item.id } : {}),
    productId: item.productId,
    catalogNumber: item.catalogNumber,
    name: item.name,
    brand: inquiryItemStoredBrand(item.metadata) ?? text(options?.productBrand),
    price: item.unitPrice,
    clientPrice: item.clientPrice,
    quantity: item.quantity,
    lineTotal: item.lineTotal,
    leadTime: item.leadTime,
    customerLeadTime: customerLeadTimeFromMetadata(item.metadata),
    variantId,
    spec,
    unit,
    available: item.available,
    ordered: item.ordered,
    pricingSource: item.pricingSource,
  };
}

function parseObject(value: string | null | undefined): Record<string, unknown> {
  try { const parsed = JSON.parse(value || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}

export function orderItemView(item: OrderItemView) {
  let variantId: string | null = null;
  let spec: string | null = null;
  let unit: string | null = null;
  if (item.metadata) {
    try {
      const metadata = JSON.parse(item.metadata) as Record<string, unknown>;
      variantId = text(metadata.variantId);
      spec = text(metadata.spec);
      unit = text(metadata.unit);
    } catch { /* malformed metadata is ignored */ }
  }
  return {
    id: item.id,
    productId: item.productId,
    catalogNumber: item.catalogNumber,
    name: item.name,
    brand: item.brand,
    price: item.unitPrice,
    clientPrice: item.clientPrice,
    quantity: item.quantity,
    quotedQuantity: item.quotedQuantity ?? null,
    shippedQty: item.shippedQty,
    leadTime: item.leadTime,
    status: item.status,
    customerSupplyConditions: text(parseObject(item.pricingSnapshot).customerSupplyConditions),
    pricingSnapshot: customerVisiblePricingSnapshot(item.pricingSnapshot),
    metadata: item.metadata ?? null,
    variantId,
    spec,
    unit,
  };
}
