import { Prisma } from '@prisma/client';

/**
 * 顾客端商品查询的可见性条件（默认未登录/访客安全基线）。
 * 危险化学品（hazardous = true）和仅正式会员可见商品（loginOnly = true）不对访客、未审核账号及搜索引擎开放。
 * 仅展示已上架、未删除的商品；下架和软删除均保留历史业务记录。
 * 顾客端列表、搜索、详情、推荐和筛选计数应附带该条件。
 */
export const STOREFRONT_HIDDEN_HAZARDOUS: Prisma.ProductWhereInput = {
  hazardous: false,
  isListed: true,
  deletedAt: null,
  loginOnly: false,
};

/** 正式会员可浏览/可搜索范围（含已上架的 loginOnly 与 hazardous 商品；排除下架及软删除）。 */
export const STOREFRONT_MEMBER_VISIBLE_WHERE: Prisma.ProductWhereInput = {
  isListed: true,
  deletedAt: null,
};

/** 正式会员可下单/可交易范围（含 loginOnly 商品；仍排除危化、下架及软删除）。 */
export const STOREFRONT_MEMBER_ORDERABLE_WHERE: Prisma.ProductWhereInput = {
  hazardous: false,
  isListed: true,
  deletedAt: null,
};

export function getStorefrontProductWhere(canViewLoginOnly = false): Prisma.ProductWhereInput {
  return canViewLoginOnly ? STOREFRONT_MEMBER_VISIBLE_WHERE : STOREFRONT_HIDDEN_HAZARDOUS;
}

export function getStorefrontOrderableProductWhere(canViewLoginOnly = false): Prisma.ProductWhereInput {
  return canViewLoginOnly ? STOREFRONT_MEMBER_ORDERABLE_WHERE : STOREFRONT_HIDDEN_HAZARDOUS;
}

export class CustomerUnavailableProductError extends Error {
  constructor(
    readonly catalogNumber: string,
    readonly productName: string,
    readonly isVariant = false,
    readonly isHazardous = false,
  ) {
    super(`Product ${catalogNumber} is unavailable to customers`);
    this.name = 'CustomerUnavailableProductError';
  }

  get customerMessage() {
    if (this.isHazardous) return '该产品无法订购，请联系客服';
    return this.isVariant
      ? `商品「${this.productName}」的规格「${this.catalogNumber}」已停用或不可用`
      : `商品「${this.productName}」已下架或不可用`;
  }
}

export function isStorefrontProductVisible(
  product: { isListed: boolean; deletedAt: Date | null; hazardous: boolean; loginOnly?: boolean | null },
  options: { canViewLoginOnly?: boolean } = {},
) {
  return (
    product.isListed
    && !product.deletedAt
    && (!product.hazardous || Boolean(options.canViewLoginOnly))
    && (!product.loginOnly || Boolean(options.canViewLoginOnly))
  );
}

export function isStorefrontProductOrderable(
  product: { isListed: boolean; deletedAt: Date | null; hazardous: boolean; loginOnly?: boolean | null },
  options: { canViewLoginOnly?: boolean } = {},
) {
  return (
    product.isListed
    && !product.deletedAt
    && !product.hazardous
    && (!product.loginOnly || Boolean(options.canViewLoginOnly))
  );
}

type CatalogLine = {
  productId?: string | null;
  variantId?: string | null;
  catalogNumber?: string | null;
  spec?: string | null;
  brand?: string | null;
  name: string;
};

type CatalogLineResolution = {
  spec: string | null;
  productId: string | null;
  variantId: string | null;
  inventoryExempt: boolean;
};

const norm = (value?: string | null) => (value ?? '').trim().toLowerCase();

/** Recheck persisted catalog identities using the same transaction that will write the record. */
export async function assertCatalogLinesAvailable(
  tx: Prisma.TransactionClient,
  lines: readonly CatalogLine[],
  { allowUnknownProducts = false, resolveLegacyVariants = false, canViewLoginOnly = false }: {
    allowUnknownProducts?: boolean;
    resolveLegacyVariants?: boolean;
    canViewLoginOnly?: boolean;
  } = {},
): Promise<CatalogLineResolution[]> {
  const variantIds = [...new Set(lines.flatMap((line) => line.variantId ? [line.variantId] : []))];
  const variants = variantIds.length ? await tx.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: { id: true, productId: true, catalogNumber: true, spec: true, isActive: true },
  }) : [];
  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  // Old quote lines can contain a catalog number without a canonical Product ID.
  // A package may have its own number, so resolve its parent before matching.
  const numbers = [...new Set(lines.flatMap(line =>
    !line.variantId && line.catalogNumber ? [norm(line.catalogNumber)] : [],
  ))];
  // SQLite's default equality is case-sensitive. Match normalized numbers
  // inside the database and fetch only the requested catalog candidates.
  const catalog = resolveLegacyVariants && numbers.length
    ? await tx.$queryRaw<Array<{ productId: string; variantId: string | null }>>`
        SELECT id AS productId, NULL AS variantId FROM Product
        WHERE lower(trim(catalogNumber)) IN (${Prisma.join(numbers)})
        UNION ALL
        SELECT productId, id AS variantId FROM ProductVariant
        WHERE lower(trim(catalogNumber)) IN (${Prisma.join(numbers)})`
    : [];
  const packageIds = catalog.flatMap(row => row.variantId ? [row.variantId] : []);
  const legacyVariants = packageIds.length ? await tx.productVariant.findMany({
    where: { id: { in: packageIds } },
    select: { id: true, productId: true, catalogNumber: true, spec: true, isActive: true },
  }) : [];
  const productIds = [...new Set([
    ...lines.flatMap(line => line.productId ? [line.productId] : []),
    ...variants.map(variant => variant.productId),
    ...catalog.map(row => row.productId),
  ])];
  const products = productIds.length ? await tx.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, catalogNumber: true, spec: true, name: true, brand: true, isListed: true, deletedAt: true, hazardous: true, loginOnly: true },
  }) : [];
  const productById = new Map(products.map(product => [product.id, product]));

  return lines.map(line => {
    const variant = line.variantId ? variantById.get(line.variantId) : undefined;
    let product = productById.get(line.productId || variant?.productId || '');
    const packages = legacyVariants.filter(row => norm(row.catalogNumber) === norm(line.catalogNumber));
    if (!product && allowUnknownProducts && line.catalogNumber && !line.variantId) {
      const parents = new Set(packages.map(row => row.productId));
      const matches = products.filter(row => (norm(row.catalogNumber) === norm(line.catalogNumber) || parents.has(row.id))
        && (!line.brand || norm(row.brand) === norm(line.brand)));
      if (matches.length > 1) throw new CustomerUnavailableProductError(line.catalogNumber, line.name, true);
      product = matches[0];
    }
    if (line.variantId && (!variant?.isActive || (line.productId && variant.productId !== line.productId))) {
      throw new CustomerUnavailableProductError(variant?.catalogNumber ?? line.catalogNumber ?? line.variantId, product?.name ?? line.name, true);
    }
    if (product ? !isStorefrontProductVisible(product, { canViewLoginOnly }) : Boolean(line.variantId || (line.productId && !allowUnknownProducts))) {
      throw new CustomerUnavailableProductError(product?.catalogNumber ?? line.catalogNumber ?? line.productId ?? '', product?.name ?? line.name);
    }
    if (product && !isStorefrontProductOrderable(product, { canViewLoginOnly })) {
      throw new CustomerUnavailableProductError(product.catalogNumber, product.name, false, product.hazardous);
    }
    if (!product) return { productId: line.productId || null, variantId: null, spec: line.spec ?? null, inventoryExempt: true };
    const resolved = { productId: product.id, variantId: variant?.id ?? null, spec: variant ? variant.spec : product.spec, inventoryExempt: false };
    if (resolveLegacyVariants && !line.variantId && line.catalogNumber) {
      const matches = packages.filter(row => row.productId === resolved.productId);
      const sameCatalog = norm(product.catalogNumber) === norm(line.catalogNumber);
      if (sameCatalog && !matches.length) return resolved;
      const lineSpec = norm(line.spec);
      const parentSpec = norm(product.spec);
      const candidates = lineSpec ? matches.filter(row => norm(row.spec) === lineSpec) : matches;
      if (sameCatalog && lineSpec && !candidates.length && parentSpec === lineSpec) return resolved;
      if (candidates.length !== 1 || !candidates[0].isActive || (sameCatalog && !lineSpec && parentSpec)) {
        throw new CustomerUnavailableProductError(line.catalogNumber, product.name, true);
      }
      resolved.variantId = candidates[0].id;
      resolved.spec = candidates[0].spec;
    }
    return resolved;
  });
}
