import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { PRODUCT_ADMIN_LIST_SELECT } from '@/lib/prisma-selects';
import { redactProductCostPrice } from '@/lib/product-cost-price';

export const catalogImagesQuery = {
  orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  select: { id: true, url: true, application: true, applicationRaw: true, caption: true, kind: true, source: true, sortOrder: true },
} satisfies Prisma.Product$imagesArgs;

export const inventorySelect = {
  id: true,
  variantId: true,
  actualQuantity: true,
  availableQuantity: true,
  reservedQuantity: true,
  shippedQuantity: true,
  inboundQuantity: true,
} satisfies Prisma.InventoryAccountSelect;

type InventoryRow = Prisma.InventoryAccountGetPayload<{ select: typeof inventorySelect }>;

export function summarizeInventory(accounts: InventoryRow[], stockQuantity: number) {
  const total = (field: 'actualQuantity' | 'availableQuantity') => {
    if (accounts.length === 0) return stockQuantity;
    return accounts.some((account) => account[field] < 0) ? -1 : accounts.reduce((sum, account) => sum + account[field], 0);
  };
  return {
    source: accounts.length ? 'accounts' : 'legacy',
    accountCount: accounts.length,
    actualQuantity: total('actualQuantity'),
    availableQuantity: total('availableQuantity'),
    reservedQuantity: accounts.reduce((sum, account) => sum + account.reservedQuantity, 0),
    shippedQuantity: accounts.reduce((sum, account) => sum + account.shippedQuantity, 0),
    inboundQuantity: accounts.reduce((sum, account) => sum + account.inboundQuantity, 0),
  };
}

export const promotionSelect = {
  variantId: true,
  promotion: { select: { id: true, name: true, type: true, status: true, startsAt: true, endsAt: true } },
} satisfies Prisma.PromotionProductSelect;

type PromotionLink = Prisma.PromotionProductGetPayload<{ select: typeof promotionSelect }>;

export function summarizePromotions(links: PromotionLink[], now: Date) {
  const byId = new Map<string, PromotionLink[]>();
  for (const link of links) {
    const members = byId.get(link.promotion.id);
    if (members) members.push(link);
    else byId.set(link.promotion.id, [link]);
  }
  return [...byId.values()].map((members) => {
    const promotion = members[0].promotion;
    let state = promotion.status;
    if (promotion.status === 'active') {
      if (promotion.endsAt <= now) state = 'ended';
      else if (promotion.startsAt > now) state = 'scheduled';
    }
    return {
      ...promotion, state,
      includesProduct: members.some((member) => member.variantId === null),
      variantIds: [...new Set(members.flatMap((member) => member.variantId ?? []))],
    };
  }).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime() || a.id.localeCompare(b.id));
}

export function parseCatalogStringList(value: string): string[] {
  try {
    const items: unknown = JSON.parse(value);
    return Array.isArray(items) ? items.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function formatCatalogFields<T extends {
  applications: string; reactivity: string; pmids?: string; filterTags?: string;
}>(product: T) {
  const { applications, reactivity, pmids, filterTags, ...rest } = product;
  return {
    ...rest,
    applications: parseCatalogStringList(applications),
    reactivity: parseCatalogStringList(reactivity),
    ...(pmids !== undefined ? { pmids: parseCatalogStringList(pmids) } : {}),
    ...(filterTags !== undefined ? { filterTags: parseCatalogStringList(filterTags) } : {}),
  };
}

const missingOriginal: Prisma.ProductWhereInput = { OR: [{ originalPrice: null }, { originalPrice: { lte: 0 } }] };
const missingPrice: Prisma.ProductWhereInput = { price: { lte: 0 } };
const missingCategory: Prisma.ProductWhereInput = { OR: [{ category: null }, { category: '' }] };

function makeListWhere(params: URLSearchParams): Prisma.ProductWhereInput {
  const listing = params.get('listing');
  const where: Prisma.ProductWhereInput = { deletedAt: listing === 'trash' ? { not: null } : null };
  if (listing === 'listed' || listing === 'unlisted') where.isListed = listing === 'listed';

  for (const field of ['brand', 'category', 'subcategory'] as const) {
    const value = params.get(field)?.trim();
    if (value) where[field] = value;
  }
  const hazardous = params.get('hazardous');
  if (hazardous === 'true' || hazardous === 'false') where.hazardous = hazardous === 'true';
  const loginOnly = params.get('loginOnly');
  if (loginOnly === 'true' || loginOnly === 'false') where.loginOnly = loginOnly === 'true';
  const pricingMode = params.get('pricingMode');
  if (pricingMode === 'fixed' || pricingMode === 'inquiry') where.pricingMode = pricingMode;
  const hasVariants = params.get('hasVariants');
  if (hasVariants === 'true') where.variants = { some: {} };
  if (hasVariants === 'false') where.variants = { none: {} };

  const filters: Prisma.ProductWhereInput[] = [];
  const keyword = params.get('search')?.trim().slice(0, 200);
  if (keyword) {
    const contains = { contains: keyword };
    filters.push({ OR: [
      { name: contains }, { catalogNumber: contains }, { brand: contains }, { category: contains },
      { target: contains }, { casNumber: contains }, { variants: { some: { catalogNumber: contains } } },
    ] });
  }

  const missing = params.get('missing');
  if (missing === 'originalPrice') filters.push(missingOriginal);
  if (missing === 'price') filters.push(missingPrice);
  if (missing === 'category') filters.push(missingCategory);
  if (missing === 'any') filters.push({ OR: [missingOriginal, missingPrice, missingCategory] });
  if (filters.length) where.AND = filters;
  return where;
}

function makeListOrder(sort: string | null): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case 'newest': return [{ createdAt: 'desc' }, { id: 'asc' }];
    case 'price-asc': return [{ price: 'asc' }, { id: 'asc' }];
    case 'price-desc': return [{ price: 'desc' }, { id: 'asc' }];
    case 'catalog': return [{ catalogNumber: 'asc' }, { id: 'asc' }];
    default: return [{ updatedAt: 'desc' }, { id: 'asc' }];
  }
}

function positiveInteger(value: string | null, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export async function listCatalogProducts(params: URLSearchParams, includeCostPrice: boolean) {
  const page = positiveInteger(params.get('page'), 1);
  const pageSize = Math.min(positiveInteger(params.get('pageSize'), 30), 100);
  const where = makeListWhere(params);
  const now = new Date();
  const activeCatalog = { deletedAt: null };
  const result = await prisma.$transaction(async (tx) => {
    const total = await tx.product.count({ where });
    const start = (page - 1) * pageSize;
    const rows = start < total ? await tx.product.findMany({
      where, skip: start, take: pageSize, orderBy: makeListOrder(params.get('sort')),
      select: {
        ...PRODUCT_ADMIN_LIST_SELECT,
        costPrice: includeCostPrice,
        costTaxBasis: includeCostPrice,
        costVatRate: includeCostPrice,
        variants: { select: { price: true } },
        promotionLinks: { where: { promotion: { status: 'active' } }, select: promotionSelect },
        inventoryAccounts: { select: inventorySelect },
      },
    }) : [];
    const totalProducts = await tx.product.count({ where: activeCatalog });
    const listed = await tx.product.count({ where: { ...activeCatalog, isListed: true } });
    const hazardous = await tx.product.count({ where: { ...activeCatalog, hazardous: true } });
    const loginOnly = await tx.product.count({ where: { ...activeCatalog, loginOnly: true } });
    const missingOriginalPrice = await tx.product.count({ where: { ...activeCatalog, ...missingOriginal } });
    const trash = await tx.product.count({ where: { deletedAt: { not: null } } });
    const topBrands = await tx.product.findMany({
      where: activeCatalog, select: { brand: true }, distinct: ['brand'], orderBy: { brand: 'asc' }, take: 10,
    });
    return { rows, total, totalProducts, listed, hazardous, loginOnly, missingOriginalPrice, trash, topBrands };
  });
  return {
    products: result.rows.map(({ variants, promotionLinks, inventoryAccounts, ...product }) => {
      const range = variants.reduce<{ min: number; max: number } | null>((previous, { price }) => previous
        ? { min: Math.min(previous.min, price), max: Math.max(previous.max, price) }
        : { min: price, max: price }, null);
      return {
        ...formatCatalogFields(includeCostPrice ? product : redactProductCostPrice(product)),
        variantCount: variants.length,
        variantPriceRange: range,
        activePromotions: summarizePromotions(promotionLinks, now).filter(({ state }) => state === 'active' || state === 'scheduled'),
        inventory: summarizeInventory(inventoryAccounts, product.stockQuantity),
      };
    }),
    pagination: { page, pageSize, total: result.total, totalPages: Math.ceil(result.total / pageSize) },
    stats: {
      totalProducts: result.totalProducts,
      listed: result.listed,
      unlisted: result.totalProducts - result.listed,
      hazardous: result.hazardous,
      loginOnly: result.loginOnly,
      missingOriginalPrice: result.missingOriginalPrice,
      trash: result.trash,
      topBrands: result.topBrands.map(({ brand }) => brand),
    },
  };
}
