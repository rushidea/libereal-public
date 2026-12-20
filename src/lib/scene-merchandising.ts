import type { Prisma } from '@prisma/client';
import type { Product, ProductVariant } from '@/types/Product';
import { getBrandDisplayName } from '@/data/brands';
import { getCategoryQueryValues, getSubcategoryQueryValues } from '@/data/category-aliases';
import {
  getSceneMerchandisingProfile,
  type SceneMerchandisingQuery,
} from '@/data/scene-merchandising-profiles';
import { prisma } from '@/lib/prisma';
import {
  resolveIsFormalMember,
  resolveProtectedBrandPolicySet,
  sanitizeProductsWithVariants,
  type ProtectedBrandPolicySet,
  type SanitizedProductVariant,
} from '@/lib/product-display';
import { isGenericFallbackProductImage } from '@/lib/product-reference-images';
import { ProductSearchService, type ProductSearchItem, type ProductSearchVariant } from '@/lib/product-search';
import { STOREFRONT_HIDDEN_HAZARDOUS } from '@/lib/product-visibility';
import { isValidProductImageUrl } from '@/lib/productImage';

export type SceneMerchandisingSlot = {
  id: string;
  label: string;
  catalogHref: string;
  products: Product[];
};

export type SceneStockedBrand = {
  name: string;
  href: string;
};

export type SceneMerchandisingPayload = {
  sceneSlug: string;
  featuredProducts: Product[];
  slots: SceneMerchandisingSlot[];
  stockedBrands: SceneStockedBrand[];
  prepMatches: Record<string, Product>;
};

export type SceneSwapSearchOptions = {
  query?: string;
  cat?: string;
  sub?: string;
  application?: string;
  limit?: number;
};

const SLOT_CANDIDATE_LIMIT = 24;
const SLOT_DISPLAY_LIMIT = 6;
const FEATURED_TARGET_COUNT = 6;
const PREP_CANDIDATE_LIMIT = 6;
const MAX_STOCKED_BRANDS = 10;
const PREP_QUERY_CONCURRENCY = 6;
const DEFAULT_SWAP_LIMIT = 12;
const MAX_SWAP_LIMIT = 20;

const BROAD_SUBCATEGORIES = new Set([
  '过滤与分离耗材',
  '移液与液体处理',
  '管类与样本储存',
  '样品瓶与容器',
  '微孔板与反应板',
  '细胞培养器皿',
  '玻璃器皿与量器',
  '显微镜与成像耗材',
  '架子、盒子与固定工具',
  '采样与检测耗材',
  '个人防护与废弃物',
  '温度、冷却与常用工具',
  '专用实验耗材',
  '常规化学试剂',
  '分子生物学试剂',
]);

function hasRealProductImage(imageUrl?: string | null): boolean {
  if (!imageUrl || !isValidProductImageUrl(imageUrl)) return false;
  return !isGenericFallbackProductImage(imageUrl);
}

function isPromotionalCandidate(item: ProductSearchItem): boolean {
  if (item.promotion) return true;
  return typeof item.promotionalPrice === 'number' && Number.isFinite(item.promotionalPrice) && item.promotionalPrice > 0;
}

function rankCandidates(items: ProductSearchItem[]): ProductSearchItem[] {
  return items
    .map((item, index) => ({
      item,
      index,
      hasImage: hasRealProductImage(item.imageUrl) ? 1 : 0,
      inStock: item.inStock ? 1 : 0,
      hasPromo: isPromotionalCandidate(item) ? 1 : 0,
    }))
    .sort((a, b) =>
      b.hasImage - a.hasImage
      || b.inStock - a.inStock
      || b.hasPromo - a.hasPromo
      || a.index - b.index,
    )
    .map((entry) => entry.item);
}

function queryKey(query: SceneMerchandisingQuery): string {
  return JSON.stringify({
    category: query.category?.trim() ?? '',
    sub: query.sub?.trim() ?? '',
    application: query.application?.trim() ?? '',
    search: query.search?.trim() ?? '',
  });
}

function toSearchParams(query: SceneMerchandisingQuery, limit: number, inStockOnly: boolean) {
  return {
    category: query.category?.trim() || undefined,
    subcategory: query.sub?.trim() || undefined,
    applications: query.application?.trim() ? [query.application.trim()] : undefined,
    keyword: query.search?.trim() || undefined,
    inStockOnly,
    limit,
    page: 1,
  };
}

async function queryCandidatesWithFallback(
  query: SceneMerchandisingQuery,
  limit: number,
  minDesired: number,
  allowRelaxSearch = false,
): Promise<ProductSearchItem[]> {
  const collected: ProductSearchItem[] = [];
  const seenIds = new Set<string>();

  const appendUnique = (rows: ProductSearchItem[]) => {
    for (const row of rows) {
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        collected.push(row);
      }
    }
  };

  const primary = await ProductSearchService.search(toSearchParams(query, limit, true));
  appendUnique(primary.products);

  if (collected.length < minDesired) {
    const anyStock = await ProductSearchService.search(toSearchParams(query, limit, false));
    appendUnique(anyStock.products);
  }

  if (allowRelaxSearch && collected.length === 0 && query.search?.trim()) {
    if (query.sub?.trim() && !BROAD_SUBCATEGORIES.has(query.sub.trim())) {
      const relaxed = await ProductSearchService.search(
        toSearchParams({ category: query.category, sub: query.sub, application: query.application }, limit, true),
      );
      appendUnique(relaxed.products);
      if (collected.length === 0) {
        const relaxedAnyStock = await ProductSearchService.search(
          toSearchParams({ category: query.category, sub: query.sub, application: query.application }, limit, false),
        );
        appendUnique(relaxedAnyStock.products);
      }
    }
    if (collected.length === 0 && query.category?.trim() && query.sub?.trim()) {
      const withoutSub = await ProductSearchService.search(
        toSearchParams({ category: query.category, search: query.search }, limit, true),
      );
      appendUnique(withoutSub.products);
      if (collected.length === 0) {
        const withoutSubAnyStock = await ProductSearchService.search(
          toSearchParams({ category: query.category, search: query.search }, limit, false),
        );
        appendUnique(withoutSubAnyStock.products);
      }
    }
  }

  return rankCandidates(collected);
}

type SanitizedSearchItem = ReturnType<typeof sanitizeProductsWithVariants<ProductSearchItem>>[number];

function mapSanitizedVariant(variant: SanitizedProductVariant<ProductSearchVariant>): ProductVariant {
  return {
    ...(variant.productId ? { productId: variant.productId } : {}),
    ...(variant.id ? { id: variant.id } : {}),
    catalogNumber: variant.catalogNumber,
    spec: variant.spec ?? '',
    ...(variant.pricingMode ? { pricingMode: variant.pricingMode } : {}),
    ...(variant.salesUnit ? { salesUnit: variant.salesUnit } : {}),
    ...(variant.leadTime ? { leadTime: variant.leadTime } : {}),
    ...(typeof variant.inStock === 'boolean' ? { inStock: variant.inStock } : {}),
    ...(typeof variant.price === 'number' ? { price: variant.price } : {}),
    ...(variant.displayPrice ? { displayPrice: variant.displayPrice } : {}),
    ...(variant.hasProductPromotionalPrice ? { hasProductPromotionalPrice: true } : {}),
    ...(typeof variant.catalogReferenceCents === 'number' ? { catalogReferenceCents: variant.catalogReferenceCents } : {}),
  };
}

function toPublicProduct(item: SanitizedSearchItem): Product {
  const pricingMode = item.pricingMode === 'inquiry' ? 'inquiry' : item.pricingMode === 'fixed' ? 'fixed' : undefined;
  return {
    id: item.id,
    name: item.name,
    catalogNumber: item.catalogNumber,
    brand: item.brand,
    ...(item.subBrand ? { subBrand: item.subBrand } : {}),
    ...(pricingMode ? { pricingMode } : {}),
    ...(item.category ? { category: item.category } : {}),
    ...(item.subcategory ? { subcategory: item.subcategory } : {}),
    ...(item.spec ? { spec: item.spec } : {}),
    ...(item.target ? { target: item.target } : {}),
    ...(item.host ? { host: item.host } : {}),
    ...(item.applications?.length ? { applications: item.applications } : {}),
    ...(item.reactivity?.length ? { reactivity: item.reactivity } : {}),
    inStock: Boolean(item.inStock),
    ...(item.promotion ? { promotion: true } : {}),
    ...(isValidProductImageUrl(item.imageUrl) ? { imageUrl: item.imageUrl.trim() } : {}),
    ...(typeof item.hazardous === 'boolean' ? { hazardous: item.hazardous } : {}),
    ...(item.leadTime ? { leadTime: item.leadTime } : {}),
    displayPrice: item.displayPrice,
    ...(item.hasProductPromotionalPrice ? { hasProductPromotionalPrice: true } : {}),
    ...(typeof item.catalogReferenceCents === 'number' ? { catalogReferenceCents: item.catalogReferenceCents } : {}),
    ...(item.variants?.length ? { variants: item.variants.map(mapSanitizedVariant) } : {}),
  };
}

function sanitizeToPublicProducts(
  items: ProductSearchItem[],
  isFormalMember: boolean,
  protectedBrands: ProtectedBrandPolicySet,
): Map<string, Product> {
  const uniqueItems: ProductSearchItem[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    if (!seenIds.has(item.id)) {
      seenIds.add(item.id);
      uniqueItems.push(item);
    }
  }
  const sanitized = sanitizeProductsWithVariants(uniqueItems, isFormalMember, protectedBrands);
  const byId = new Map<string, Product>();
  for (const item of sanitized) {
    byId.set(item.id, toPublicProduct(item));
  }
  return byId;
}

function createSeededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rotateWithinQualityTiers(
  items: ProductSearchItem[],
  rotationSeed: number,
): ProductSearchItem[] {
  if (items.length <= 1) return items;
  const rand = createSeededRandom(rotationSeed);
  const tierGroups = new Map<number, ProductSearchItem[]>();

  for (const item of items) {
    const tier =
      (hasRealProductImage(item.imageUrl) ? 4 : 0) +
      (item.inStock ? 2 : 0) +
      (isPromotionalCandidate(item) ? 1 : 0);
    const group = tierGroups.get(tier);
    if (group) {
      group.push(item);
    } else {
      tierGroups.set(tier, [item]);
    }
  }

  const orderedTiers = [...tierGroups.keys()].sort((a, b) => b - a);
  const rotated: ProductSearchItem[] = [];

  for (const tier of orderedTiers) {
    const group = [...(tierGroups.get(tier) ?? [])];
    for (let i = group.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = group[i];
      group[i] = group[j];
      group[j] = tmp;
    }
    rotated.push(...group);
  }

  return rotated;
}

function selectFeaturedProducts(slotProductLists: Product[][], slotOffset = 0): Product[] {
  const featured: Product[] = [];
  const seenIds = new Set<string>();
  const seenCatalogNumbers = new Set<string>();
  const slotCount = slotProductLists.length;
  if (slotCount === 0) return featured;
  const normalizedOffset = ((slotOffset % slotCount) + slotCount) % slotCount;
  const orderedLists = [
    ...slotProductLists.slice(normalizedOffset),
    ...slotProductLists.slice(0, normalizedOffset),
  ];
  const maxDepth = orderedLists.reduce((max, list) => Math.max(max, list.length), 0);

  for (let round = 0; round < maxDepth && featured.length < FEATURED_TARGET_COUNT; round += 1) {
    for (const list of orderedLists) {
      if (featured.length >= FEATURED_TARGET_COUNT) break;
      const candidate = list[round];
      if (!candidate) continue;
      const normalizedSku = candidate.catalogNumber.trim().toLowerCase();
      if (seenIds.has(candidate.id) || (normalizedSku && seenCatalogNumbers.has(normalizedSku))) {
        continue;
      }
      seenIds.add(candidate.id);
      if (normalizedSku) seenCatalogNumbers.add(normalizedSku);
      featured.push(candidate);
    }
  }

  return featured;
}

async function resolveSceneStockedBrands(
  queries: readonly SceneMerchandisingQuery[],
): Promise<SceneStockedBrand[]> {
  const categoryFilters: Prisma.ProductWhereInput[] = [];
  const seenKeys = new Set<string>();

  for (const query of queries) {
    const category = query.category?.trim();
    const sub = query.sub?.trim();
    if (!category && !sub) continue;
    const key = `${category ?? ''}::${sub ?? ''}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const clause: Prisma.ProductWhereInput = {};
    if (category) {
      const catValues = getCategoryQueryValues(category);
      clause.category = catValues.length === 1 ? catValues[0] : { in: catValues };
    }
    if (sub) {
      const subValues = getSubcategoryQueryValues(sub);
      clause.subcategory = subValues.length === 1 ? subValues[0] : { in: subValues };
    }
    categoryFilters.push(clause);
  }

  if (categoryFilters.length === 0) return [];

  const baseWhere: Prisma.ProductWhereInput = {
    ...STOREFRONT_HIDDEN_HAZARDOUS,
    brand: { not: '' },
    OR: categoryFilters,
  };

  const countByBrand = (where: Prisma.ProductWhereInput) =>
    prisma.product.groupBy({
      by: ['brand'],
      where,
      _count: { _all: true },
    });

  const inStockRows = await countByBrand({
    ...baseWhere,
    inStock: true,
    stockQuantity: { not: 0 },
  });
  const rows = inStockRows.length > 0 ? inStockRows : await countByBrand(baseWhere);

  const brandScores = new Map<string, { displayName: string; dbBrand: string; score: number }>();
  for (const row of rows) {
    const rawBrand = row.brand?.trim();
    if (!rawBrand) continue;
    const displayName = getBrandDisplayName(rawBrand);
    const key = displayName.toLowerCase();
    const existing = brandScores.get(key);
    const score = row._count._all;
    if (existing) {
      existing.score += score;
    } else {
      brandScores.set(key, { displayName, dbBrand: rawBrand, score });
    }
  }

  return [...brandScores.values()]
    .sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName))
    .slice(0, MAX_STOCKED_BRANDS)
    .map(({ displayName, dbBrand }) => ({
      name: displayName,
      href: `/products/catalog?brand=${encodeURIComponent(dbBrand)}`,
    }));
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(worker));
    results.push(...batchResults);
  }
  return results;
}

export type SceneMerchandisingOptions = {
  rotationSeed?: number;
};

export async function getSceneMerchandising(
  sceneSlug: string,
  options: SceneMerchandisingOptions = {},
): Promise<SceneMerchandisingPayload> {
  const profile = getSceneMerchandisingProfile(sceneSlug);
  if (!profile) {
    return {
      sceneSlug,
      featuredProducts: [],
      slots: [],
      stockedBrands: [],
      prepMatches: {},
    };
  }

  const [isFormalMember, protectedBrands, stockedBrands, slotCandidates] = await Promise.all([
    resolveIsFormalMember(),
    resolveProtectedBrandPolicySet(),
    resolveSceneStockedBrands(profile.slots.map((slot) => slot.query)),
    Promise.all(
      profile.slots.map((slot) =>
        queryCandidatesWithFallback(slot.query, SLOT_CANDIDATE_LIMIT, SLOT_DISPLAY_LIMIT, false),
      ),
    ),
  ]);

  const prepEntries = Object.entries(profile.prepItemQueries);
  const uniquePrepQueries = new Map<string, SceneMerchandisingQuery>();
  for (const [, query] of prepEntries) {
    const key = queryKey(query);
    if (!uniquePrepQueries.has(key)) {
      uniquePrepQueries.set(key, query);
    }
  }

  const prepQueryEntries = [...uniquePrepQueries.entries()];
  const prepResults = await runWithConcurrency(
    prepQueryEntries,
    PREP_QUERY_CONCURRENCY,
    async ([key, query]) => {
      const candidates = await queryCandidatesWithFallback(query, PREP_CANDIDATE_LIMIT, 1, true);
      return [key, candidates[0] ?? null] as const;
    },
  );
  const prepTopByQueryKey = new Map<string, ProductSearchItem | null>(prepResults);

  const effectiveSeed =
    typeof options.rotationSeed === 'number' && Number.isFinite(options.rotationSeed)
      ? Math.floor(options.rotationSeed)
      : ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);

  const allRawProducts: ProductSearchItem[] = [];
  const trimmedSlotCandidates = slotCandidates.map((list, idx) =>
    rotateWithinQualityTiers(list, effectiveSeed + (idx + 1) * 7919).slice(0, SLOT_DISPLAY_LIMIT),
  );
  for (const list of trimmedSlotCandidates) {
    allRawProducts.push(...list);
  }
  for (const candidate of prepTopByQueryKey.values()) {
    if (candidate) allRawProducts.push(candidate);
  }

  const publicProductById = sanitizeToPublicProducts(allRawProducts, isFormalMember, protectedBrands);

  const slots: SceneMerchandisingSlot[] = profile.slots.map((slotConfig, idx) => ({
    id: slotConfig.id,
    label: slotConfig.label,
    catalogHref: slotConfig.catalogHref,
    products: (trimmedSlotCandidates[idx] ?? [])
      .map((item) => publicProductById.get(item.id))
      .filter((product): product is Product => Boolean(product)),
  }));

  const featuredProducts = selectFeaturedProducts(
    slots.map((slot) => slot.products),
    effectiveSeed,
  );

  const prepMatches: Record<string, Product> = {};
  for (const [itemId, query] of prepEntries) {
    const candidate = prepTopByQueryKey.get(queryKey(query));
    if (!candidate) continue;
    const publicProduct = publicProductById.get(candidate.id);
    if (publicProduct) {
      prepMatches[itemId] = publicProduct;
    }
  }

  return {
    sceneSlug,
    featuredProducts,
    slots,
    stockedBrands,
    prepMatches,
  };
}

export async function searchSceneSwapProducts(
  options: SceneSwapSearchOptions,
): Promise<Product[]> {
  const rawLimit = options.limit ?? DEFAULT_SWAP_LIMIT;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(MAX_SWAP_LIMIT, Math.max(1, Math.floor(rawLimit)))
    : DEFAULT_SWAP_LIMIT;
  const fetchLimit = Math.min(limit * 2, 40);

  const query: SceneMerchandisingQuery = {
    category: options.cat?.trim() || undefined,
    sub: options.sub?.trim() || undefined,
    application: options.application?.trim() || undefined,
    search: options.query?.trim() || undefined,
  };

  const [candidates, isFormalMember, protectedBrands] = await Promise.all([
    queryCandidatesWithFallback(query, fetchLimit, Math.min(limit, 4), Boolean(query.sub)),
    resolveIsFormalMember(),
    resolveProtectedBrandPolicySet(),
  ]);

  const top = candidates.slice(0, limit);
  const publicProductById = sanitizeToPublicProducts(top, isFormalMember, protectedBrands);
  return top
    .map((item) => publicProductById.get(item.id))
    .filter((product): product is Product => Boolean(product));
}
