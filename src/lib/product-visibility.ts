import type { Prisma } from '@prisma/client';

/**
 * 顾客端商品查询的可见性条件。
 * 危险化学品（hazardous = true）仅后台可见。
 * 仅展示已上架、未删除的商品；下架和软删除均保留历史业务记录。
 * 顾客端列表、搜索、详情、推荐和筛选计数应附带该条件。
 */
export const STOREFRONT_HIDDEN_HAZARDOUS: Prisma.ProductWhereInput = {
  hazardous: false,
  isListed: true,
  deletedAt: null,
};

export class CustomerUnavailableProductError extends Error {
  constructor(readonly catalogNumber: string, readonly productName: string, readonly isVariant = false) {
    super(`Product ${catalogNumber} is unavailable to customers`);
    this.name = 'CustomerUnavailableProductError';
  }

  get customerMessage() {
    return this.isVariant
      ? `商品「${this.productName}」的规格「${this.catalogNumber}」已停用或不可用`
      : `商品「${this.productName}」已下架或不可用`;
  }
}

export function isStorefrontProductVisible(product: { isListed: boolean; deletedAt: Date | null; hazardous: boolean }) {
  return product.isListed && !product.deletedAt && !product.hazardous;
}

type CatalogLine = {
  productId?: string | null;
  variantId?: string | null;
  catalogNumber?: string | null;
  spec?: string | null;
  brand?: string | null;
  name: string;
};

const norm = (value?: string | null) => (value ?? '').trim().toLocaleLowerCase();

/** Recheck persisted catalog identities using the same transaction that will write the record. */
export async function assertCatalogLinesAvailable(
  tx: Prisma.TransactionClient,
  lines: readonly CatalogLine[],
  { allowUnknownProducts = false, resolveLegacyVariants = false }: {
    allowUnknownProducts?: boolean;
    resolveLegacyVariants?: boolean;
  } = {},
) {
  const variantIds = [...new Set(lines.flatMap((line) => line.variantId ? [line.variantId] : []))];
  const variants = variantIds.length ? await tx.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: { id: true, productId: true, catalogNumber: true, isActive: true },
  }) : [];
  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  const productIds = [...new Set([
    ...lines.flatMap((line) => line.productId ? [line.productId] : []),
    ...variants.map((variant) => variant.productId),
  ])];
  // Old quote lines can contain a catalog number without a canonical Product ID.
  const catalogNumbers = allowUnknownProducts ? [...new Set(lines.flatMap((line) =>
    !line.variantId && line.catalogNumber ? [line.catalogNumber] : [],
  ))] : [];
  const products = productIds.length || catalogNumbers.length ? await tx.product.findMany({
    where: catalogNumbers.length ? { OR: [{ id: { in: productIds } }, { catalogNumber: { in: catalogNumbers } }] } : { id: { in: productIds } },
    select: { id: true, catalogNumber: true, spec: true, name: true, brand: true, isListed: true, deletedAt: true, hazardous: true },
  }) : [];
  const productById = new Map(products.map((product) => [product.id, product]));
  const legacyPairs = resolveLegacyVariants ? lines.flatMap((line) => {
    const parent = line.productId ? productById.get(line.productId) : undefined;
    return parent && !line.variantId && line.catalogNumber
      ? [{ productId: parent.id, catalogNumber: line.catalogNumber }] : [];
  }) : [];
  const legacyVariants = legacyPairs.length ? await tx.productVariant.findMany({
    where: {
      productId: { in: [...new Set(legacyPairs.map((pair) => pair.productId))] },
      catalogNumber: { in: [...new Set(legacyPairs.map((pair) => pair.catalogNumber))] },
    },
    select: { id: true, productId: true, catalogNumber: true, spec: true, isActive: true },
  }) : [];

  return lines.map((line) => {
    const variant = line.variantId ? variantById.get(line.variantId) : undefined;
    let product = productById.get(line.productId ?? variant?.productId ?? '');
    if (!product && allowUnknownProducts && line.catalogNumber && !line.variantId) {
      const matches = products.filter((row) => row.catalogNumber === line.catalogNumber && (!line.brand || row.brand === line.brand));
      if (matches.length === 1) product = matches[0];
    }
    if (line.variantId && (!variant?.isActive || (line.productId && variant.productId !== line.productId))) {
      throw new CustomerUnavailableProductError(variant?.catalogNumber ?? line.catalogNumber ?? line.variantId, product?.name ?? line.name, true);
    }
    if (product ? !isStorefrontProductVisible(product) : Boolean(line.variantId || (line.productId && !allowUnknownProducts))) {
      throw new CustomerUnavailableProductError(product?.catalogNumber ?? line.catalogNumber ?? line.productId ?? '', product?.name ?? line.name);
    }
    if (resolveLegacyVariants && !line.variantId && product && product.id === line.productId && line.catalogNumber) {
      const matches = legacyVariants.filter((row) => row.productId === product.id && row.catalogNumber === line.catalogNumber);
      const sameCatalog = product.catalogNumber === line.catalogNumber;
      if (sameCatalog && !matches.length) return null;
      const lineSpec = norm(line.spec);
      const parentSpec = norm(product.spec);
      const candidates = sameCatalog && lineSpec ? matches.filter((row) => norm(row.spec) === lineSpec) : matches;
      if (sameCatalog && lineSpec && !candidates.length && parentSpec === lineSpec) return null;
      if (candidates.length !== 1 || !candidates[0].isActive || (sameCatalog && !lineSpec && parentSpec)) {
        throw new CustomerUnavailableProductError(line.catalogNumber, product.name, true);
      }
      return candidates[0].id;
    }
    return variant?.id ?? null;
  });
}
