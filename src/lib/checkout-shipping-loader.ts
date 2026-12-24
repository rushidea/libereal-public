import type { Prisma, PrismaClient } from '@prisma/client';
import type { ShippingItemInput } from '@/lib/checkout-shipping';

type ShippingDb = Pick<PrismaClient | Prisma.TransactionClient, 'product' | 'productVariant'>;

export type ShippingMetaLine = {
  productId?: string | null;
  variantId?: string | null;
  metadata?: string | null;
  quantity: number;
  name?: string | null;
  spec?: string | null;
  salesUnit?: string | null;
  category?: string | null;
  subcategory?: string | null;
  storageTemp?: string | null;
  shippingWeightKg?: number | null;
  packageType?: string | null;
};

function parseVariantId(metadata?: string | null): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as { variantId?: unknown };
    return typeof parsed.variantId === 'string' && parsed.variantId ? parsed.variantId : null;
  } catch {
    return null;
  }
}

/**
 * Batch-enriches checkout/quote/order lines with authoritative shipping metadata
 * (variant shippingWeightKg > product shippingWeightKg, storageTemp, category, packageType).
 * Uses at most two `findMany` queries regardless of line count.
 */
export async function loadShippingItemsMetadata(
  db: ShippingDb,
  lines: ShippingMetaLine[],
): Promise<ShippingItemInput[]> {
  if (lines.length === 0) return [];

  const resolvedVariantIds = lines.map((line) => line.variantId ?? parseVariantId(line.metadata));
  const missingProductIds = new Set<string>();
  const missingVariantIds = new Set<string>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const variantId = resolvedVariantIds[i];
    const needsProductMeta =
      line.storageTemp === undefined
      || line.shippingWeightKg === undefined
      || line.category === undefined
      || line.subcategory === undefined;
    if (line.productId && needsProductMeta) {
      missingProductIds.add(line.productId);
    }
    const needsVariantMeta =
      line.shippingWeightKg === undefined
      || line.packageType === undefined
      || line.spec === undefined
      || line.salesUnit === undefined;
    if (variantId && needsVariantMeta) {
      missingVariantIds.add(variantId);
    }
  }

  const [products, variants] = await Promise.all([
    missingProductIds.size > 0 && db.product?.findMany
      ? db.product.findMany({
          where: { id: { in: [...missingProductIds] } },
          select: {
            id: true,
            name: true,
            spec: true,
            salesUnit: true,
            category: true,
            subcategory: true,
            storageTemp: true,
            shippingWeightKg: true,
          },
        }).catch(() => [])
      : Promise.resolve([]),
    missingVariantIds.size > 0 && db.productVariant?.findMany
      ? db.productVariant.findMany({
          where: { id: { in: [...missingVariantIds] } },
          select: {
            id: true,
            spec: true,
            salesUnit: true,
            packageType: true,
            shippingWeightKg: true,
          },
        }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const variantMap = new Map(variants.map((v) => [v.id, v]));

  return lines.map((line, i) => {
    const product = line.productId ? productMap.get(line.productId) : undefined;
    const variantId = resolvedVariantIds[i];
    const variant = variantId ? variantMap.get(variantId) : undefined;

    return {
      quantity: line.quantity,
      shippingWeightKg:
        line.shippingWeightKg !== undefined
          ? line.shippingWeightKg
          : (variant?.shippingWeightKg ?? product?.shippingWeightKg ?? null),
      spec: line.spec ?? variant?.spec ?? product?.spec ?? null,
      name: line.name ?? product?.name ?? null,
      category: line.category ?? product?.category ?? null,
      subcategory: line.subcategory ?? product?.subcategory ?? null,
      salesUnit: line.salesUnit ?? variant?.salesUnit ?? product?.salesUnit ?? null,
      packageType: line.packageType ?? variant?.packageType ?? null,
      storageTemp: line.storageTemp ?? product?.storageTemp ?? null,
    };
  });
}
