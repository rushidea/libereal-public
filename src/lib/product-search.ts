import { productPool, storefrontStock, variantPool, type Pool } from '@/lib/inventory/fulfillment-decision';
import type { Prisma } from '@prisma/client';
import { getDbBrandQueryValues } from '@/data/brands';
import { getCategoryQueryValues, getSubcategoryQueryValues } from '@/data/category-aliases';
import { buildSubBrandWhere } from '@/lib/brand-sub-brands';
import { prisma } from '@/lib/prisma';
import { PRODUCT_ADMIN_LIST_SELECT, PRODUCT_LIST_SELECT } from '@/lib/prisma-selects';
import { STOREFRONT_HIDDEN_HAZARDOUS } from '@/lib/product-visibility';
import { createHash } from 'crypto';
import { getEphemeralStore, isRedisEphemeralStoreConfigured } from '@/lib/ephemeral-store';
import { getSelectedFacetValues, normalizeSearchList, type ProductSearchParams, type ProductSearchResponse, type ProductSearchSort } from '@/lib/product-search-contract';
import {
  expandApplicationQueryTokens,
  expandHostQueryTokens,
  expandSpeciesQueryTokens,
  isPercentagePurityFilter,
  matchesPurityFilter,
  normalizeAttributeFacetValue,
  normalizeHostToken,
  normalizeStorageTempBucket,
  safeParseStringArray,
  splitApplicationValues,
  splitSpeciesValues,
  STORAGE_TEMP_QUERY_VALUES,
  type FacetFilterKey,
  type StorageTempBucket,
} from '@/lib/product-facet-profiles';
import { mergeProductPackageOptions, sortProductVariants } from '@/lib/product-variants';
import { getSearchIndexVersion } from '@/lib/product-search-index-version';
export type { ProductSearchParams, ProductSearchPagination, ProductSearchSort } from '@/lib/product-search-contract';
export { productSearchParamsFromUrl } from '@/lib/product-search-contract';

export type ProductSearchVariant = Partial<Pool> & {
  productId?: string;
  promotionalPrice?: number | null;
  originalPrice?: number | null;
  id?: string;
  catalogNumber: string;
  spec: string | null;
  price: number;
  pricingMode?: string;
  salesUnit?: string | null;
  inStock?: boolean;
  stockQuantity?: number;
  leadTime?: string | null;
};

export type ProductSearchItem = Partial<Pool> & Omit<Prisma.ProductGetPayload<{ select: typeof PRODUCT_LIST_SELECT }>, 'applications' | 'reactivity'> & {
  applications: string[];
  reactivity: string[];
  variants?: ProductSearchVariant[];
};

export type AdminProductSearchItem = Omit<Prisma.ProductGetPayload<{ select: typeof PRODUCT_ADMIN_LIST_SELECT }>, 'applications' | 'reactivity'> & {
  applications: string[];
  reactivity: string[];
};

export type ProductSearchResult<T> = ProductSearchResponse<T>;

type SearchScope = 'storefront' | 'admin';

type SearchOptions = {
  scope?: SearchScope;
  deduplicateVariants?: boolean;
  maxLimit?: number;
  extraWhere?: Prisma.ProductWhereInput;
};

const VARIANT_BRANDS = new Set(['CST']);
const SEARCH_CACHE_TTL_MS = 30_000;

export const OTHER_COMPOUND_TYPE = '其它化合物';
export const NAMED_COMPOUND_TYPES = ['抑制剂', '拮抗剂', '激动剂'];

type VocabularyField = 'host' | 'applications' | 'reactivity' | 'speciesReactivity' | 'storageTemp' | 'purity';
type AttributeVocabulary = { normalizedValues: string[]; values: string[] };
type FacetVocabulary = {
  fields: Partial<Record<VocabularyField, Prisma.ProductWhereInput>>;
  attributes: Map<string, AttributeVocabulary>;
};

const MAX_EXACT_VOCAB_PARAMS = 150;
const NULLABLE_VOCABULARY_FIELDS = new Set<VocabularyField>([
  'host',
  'speciesReactivity',
  'storageTemp',
  'purity',
]);

/** Mirror SQLite LIKE case-folding (ASCII letters only) for broad-token matching. */
function sqliteAsciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (char) => char.toLowerCase());
}

/**
 * Compile an exact vocabulary filter using the fewest SQL bind parameters,
 * picking among direct `in`, complement `notIn`, or broad `contains` + delta.
 */
function buildCompactVocabularyWhere(
  field: VocabularyField,
  allValues: string[],
  matched: string[],
  broadTokens: readonly string[] = [],
): Prisma.ProductWhereInput {
  if (matched.length === 0) return { id: { in: [] } };
  if (matched.length === allValues.length) {
    return NULLABLE_VOCABULARY_FIELDS.has(field) ? { [field]: { not: null } } : {};
  }

  const matchedSet = new Set(matched);
  const unmatched = allValues.filter((value) => !matchedSet.has(value));
  const complementWhere: Prisma.ProductWhereInput = NULLABLE_VOCABULARY_FIELDS.has(field)
    ? { AND: [{ [field]: { not: null } }, { [field]: { notIn: unmatched } }] }
    : { [field]: { notIn: unmatched } };
  const candidates: Array<{ cost: number; where: Prisma.ProductWhereInput }> = [
    { cost: matched.length, where: { [field]: { in: matched } } },
    { cost: unmatched.length, where: complementWhere },
  ];

  const foldedMatched = matched.map(sqliteAsciiLower);
  const activeBroadTokens = [...new Set(broadTokens.filter((token) => Boolean(token) && !token.includes('%') && !token.includes('_')))]
    .map((token) => ({ raw: token, folded: sqliteAsciiLower(token) }))
    .filter(({ folded }) => foldedMatched.some((value) => value.includes(folded)));

  let broadFallback: Prisma.ProductWhereInput | undefined;
  if (activeBroadTokens.length > 0) {
    const matchesBroad = (value: string) => {
      const folded = sqliteAsciiLower(value);
      return activeBroadTokens.some(({ folded: token }) => folded.includes(token));
    };
    const falsePositives = unmatched.filter(matchesBroad);
    const falseNegatives = matched.filter((value) => !matchesBroad(value));
    const broadOr: Prisma.ProductWhereInput = activeBroadTokens.length === 1
      ? { [field]: { contains: activeBroadTokens[0].raw } }
      : { OR: activeBroadTokens.map(({ raw }) => ({ [field]: { contains: raw } })) };
    broadFallback = broadOr;

    const filteredBroad: Prisma.ProductWhereInput = falsePositives.length > 0
      ? { AND: [broadOr, { [field]: { notIn: falsePositives } }] }
      : broadOr;
    const exactBroad: Prisma.ProductWhereInput = falseNegatives.length > 0
      ? { OR: [filteredBroad, { [field]: { in: falseNegatives } }] }
      : filteredBroad;

    candidates.push({
      cost: activeBroadTokens.length + falsePositives.length + falseNegatives.length,
      where: exactBroad,
    });
  }

  candidates.sort((left, right) => left.cost - right.cost);
  const best = candidates[0];
  if (best.cost > MAX_EXACT_VOCAB_PARAMS && broadFallback && activeBroadTokens.length <= MAX_EXACT_VOCAB_PARAMS) {
    return broadFallback;
  }
  return best.where;
}

function fallbackApplicationsWhere(values: string[]): Prisma.ProductWhereInput {
  const aliases = expandApplicationQueryTokens(values);
  return {
    OR: aliases.flatMap((alias): Prisma.ProductWhereInput[] => [
      { applications: { startsWith: '[', endsWith: ']', contains: JSON.stringify(alias) } },
      { applications: { startsWith: '[', endsWith: ']', contains: `"${alias}:` } },
    ]),
  };
}

// Prisma's standalone where builder can express literals and common forms. The
// search and filter endpoints also prepare the exact token membership of stored
// values, including arbitrary whitespace and valid JSON escapes.
function fallbackSpeciesWhere(values: string[]): Prisma.ProductWhereInput {
  const aliases = expandSpeciesQueryTokens(values);
  const separators = [',', ', ', '，', ';', '; ', '；', '/', '／', '、'];
  return {
    OR: [
      { speciesReactivity: { in: normalizeSearchList(aliases.flatMap((alias) => [alias, alias.toLowerCase(), alias.toUpperCase()])) } },
      ...aliases.flatMap((alias): Prisma.ProductWhereInput[] => [
        { reactivity: { startsWith: '[', endsWith: ']', contains: JSON.stringify(alias) } },
        ...separators.flatMap((separator): Prisma.ProductWhereInput[] => [
          { speciesReactivity: { startsWith: `${alias}${separator}` } },
          { speciesReactivity: { endsWith: `${separator}${alias}` } },
          { speciesReactivity: { contains: `${separator}${alias}${separator}` } },
        ]),
      ]),
    ],
  };
}

function productTypeWhere(value: string): Prisma.ProductWhereInput {
  if (value === OTHER_COMPOUND_TYPE) {
    return { AND: [
      { NOT: { OR: NAMED_COMPOUND_TYPES.map((name) => ({ name: { contains: name } })) } },
      { OR: [{ type: null }, { type: { notIn: NAMED_COMPOUND_TYPES } }] },
    ] };
  }
  return { OR: [{ type: value }, { name: { contains: value } }] };
}

function createProductSearchWhere(
  params: ProductSearchParams,
  scope: SearchScope,
  excludeKey?: FacetFilterKey,
  vocabulary?: FacetVocabulary,
): Prisma.ProductWhereInput {
  const keyword = params.keyword?.trim();
  const brands = normalizeSearchList(getSelectedFacetValues(params, 'brand').flatMap(getDbBrandQueryValues));
  const applications = getSelectedFacetValues(params, 'application');
  const catalogNumbers = normalizeSearchList(params.catalogNumbers);
  const hosts = getSelectedFacetValues(params, 'host');
  const species = getSelectedFacetValues(params, 'species');
  const types = getSelectedFacetValues(params, 'type');
  const storage = getSelectedFacetValues(params, 'storageTemp') as StorageTempBucket[];
  const purities = getSelectedFacetValues(params, 'purity');
  const and: Prisma.ProductWhereInput[] = [];
  const where: Prisma.ProductWhereInput = { deletedAt: null };

  if (keyword) {
    and.push({
      OR: [
        { name: { contains: keyword } },
        { catalogNumber: { contains: keyword } },
        { brand: { contains: keyword } },
        { category: { contains: keyword } },
        { target: { contains: keyword } },
        { aliases: { contains: keyword } },
        { applications: { contains: keyword } },
        { casNumber: { contains: keyword } },
      ],
    });
  }
  if (excludeKey !== 'brand' && brands.length) where.brand = brands.length === 1 ? brands[0] : { in: brands };
  if (excludeKey !== 'category') {
    if (params.category?.trim()) {
      const values = getCategoryQueryValues(params.category);
      where.category = values.length === 1 ? values[0] : { in: values };
    }
    if (params.subcategory?.trim()) {
      const subcategory = params.subcategory.trim();
      const values = Object.hasOwn(Object.prototype, subcategory) ? [subcategory] : getSubcategoryQueryValues(subcategory);
      where.subcategory = values.length === 1 ? values[0] : { in: values };
    }
  }
  const subBrand = params.subBrand?.trim();
  if (excludeKey !== 'brand' && excludeKey !== 'subBrand' && subBrand) {
    and.push(Object.hasOwn(Object.prototype, subBrand) ? { subBrand } : buildSubBrandWhere(subBrand) as Prisma.ProductWhereInput);
  }
  if (params.target?.trim()) where.target = { contains: params.target.trim() };
  if (catalogNumbers.length === 1) where.catalogNumber = { contains: catalogNumbers[0] };
  else if (catalogNumbers.length > 1) where.catalogNumber = { in: catalogNumbers };
  if (excludeKey !== 'host' && hosts.length) {
    and.push(vocabulary?.fields.host ?? { host: { in: expandHostQueryTokens(hosts) } });
  }
  if (excludeKey !== 'application' && applications.length) {
    and.push(vocabulary?.fields.applications ?? fallbackApplicationsWhere(applications));
  }
  if (excludeKey !== 'species' && species.length) {
    const reactivity = vocabulary?.fields.reactivity;
    const legacySpecies = vocabulary?.fields.speciesReactivity;
    and.push(reactivity && legacySpecies ? { OR: [reactivity, legacySpecies] } : fallbackSpeciesWhere(species));
  }
  if (excludeKey !== 'type' && types.length) and.push({ OR: types.map(productTypeWhere) });
  if (excludeKey !== 'storageTemp' && storage.length) {
    and.push(vocabulary?.fields.storageTemp ?? {
      storageTemp: { in: normalizeSearchList(storage.flatMap((value) => STORAGE_TEMP_QUERY_VALUES[value])) },
    });
  }
  if (excludeKey !== 'purity' && purities.length) {
    and.push(vocabulary?.fields.purity ?? { purity: { in: purities } });
  }
  if (excludeKey !== 'inStock' && params.inStockOnly) {
    where.inStock = true;
    where.stockQuantity = { not: 0 };
  }
  if (excludeKey !== 'promotion' && params.promotion) where.promotion = true;
  for (const [key, values] of Object.entries(params.attributes ?? {})) {
    if (excludeKey === `attr.${key}` || values.length === 0) continue;
    const terms = vocabulary?.attributes.get(key);
    const attributeValues = normalizeSearchList(values);
    if (attributeValues.length === 0) continue;
    and.push({ attributes: { some: {
      key,
      OR: [
        { normalizedValue: { in: terms?.normalizedValues ?? attributeValues.map(normalizeAttributeFacetValue) } },
        { value: { in: terms?.values ?? attributeValues } },
      ],
    } } });
  }
  if (scope === 'storefront') Object.assign(where, STOREFRONT_HIDDEN_HAZARDOUS);
  if (and.length) where.AND = and;
  return where;
}

export function buildProductSearchWhere(
  params: ProductSearchParams,
  scope: SearchScope = 'storefront',
  vocabulary?: FacetVocabulary,
): Prisma.ProductWhereInput {
  return createProductSearchWhere(params, scope, undefined, vocabulary);
}

export function buildProductSearchWhereExcluding(
  params: ProductSearchParams,
  excludeKey: FacetFilterKey,
  scope: SearchScope = 'storefront',
  vocabulary?: FacetVocabulary,
): Prisma.ProductWhereInput {
  return createProductSearchWhere(params, scope, excludeKey, vocabulary);
}

/** Resolve exact stored spellings once for all queries sharing these fixed constraints. */
export async function prepareProductFacetVocabulary(
  params: ProductSearchParams,
  scope: SearchScope = 'storefront',
  retainCategory = true,
  retainBrand = false,
): Promise<FacetVocabulary> {
  const rawHosts = getSelectedFacetValues(params, 'host');
  const rawApplications = getSelectedFacetValues(params, 'application');
  const rawSpecies = getSelectedFacetValues(params, 'species');
  const hosts = new Set(rawHosts.map((value) => value.toLowerCase()));
  const applications = new Set(rawApplications.map((value) => value.toLowerCase()));
  const species = new Set(rawSpecies.map((value) => value.toLowerCase()));
  const storage = new Set(getSelectedFacetValues(params, 'storageTemp'));
  const purities = getSelectedFacetValues(params, 'purity');
  const matchers: Array<[VocabularyField, (value: string) => boolean, string[]]> = [];
  if (hosts.size) matchers.push(['host', (value) => hosts.has((normalizeHostToken(value) ?? '').toLowerCase()), []]);
  if (applications.size) {
    const expandedApps = expandApplicationQueryTokens(rawApplications);
    const broadAppTokens = new Set<string>();
    for (const alias of expandedApps) {
      broadAppTokens.add(JSON.stringify(alias));
      broadAppTokens.add(`"${alias}:`);
      broadAppTokens.add(`"${alias} `);
      broadAppTokens.add(`"${alias}(`);
    }
    if (applications.has('elisa')) broadAppTokens.add('elisa');
    matchers.push([
      'applications',
      (value) => splitApplicationValues(safeParseStringArray(value)).some((token) => applications.has(token.toLowerCase())),
      [...broadAppTokens],
    ]);
  }
  const matchesSpecies = (values: string[]) => values.some((value) => species.has(value.toLowerCase()));
  if (species.size) {
    const expandedSpecies = expandSpeciesQueryTokens(rawSpecies);
    matchers.push(
      ['reactivity', (value) => matchesSpecies(splitSpeciesValues(safeParseStringArray(value))), expandedSpecies.map((token) => JSON.stringify(token))],
      ['speciesReactivity', (value) => matchesSpecies(splitSpeciesValues(value)), expandedSpecies],
    );
  }
  if (storage.size) matchers.push(['storageTemp', (value) => storage.has(normalizeStorageTempBucket(value) ?? ''), []]);
  if (purities.length) {
    const broadPurityTokens = purities.some(isPercentagePurityFilter)
      ? ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
      : purities;
    matchers.push(['purity', (value) => purities.some((filter) => matchesPurityFilter(value, filter)), broadPurityTokens]);
  }
  const attributes = new Map(Object.entries(params.attributes ?? {}).flatMap(([key, values]) => {
    const selected = normalizeSearchList(values.map(normalizeAttributeFacetValue));
    return selected.length ? [[key, new Set(selected)] as const] : [];
  }));
  const where = buildProductSearchWhere({
    keyword: params.keyword,
    target: params.target,
    catalogNumbers: params.catalogNumbers,
    brands: retainBrand ? getSelectedFacetValues(params, 'brand') : undefined,
    subBrand: retainBrand ? params.subBrand : undefined,
    category: retainCategory ? params.category : undefined,
    subcategory: retainCategory ? params.subcategory : undefined,
  }, scope);

  const [fieldEntries, attributeRows] = await Promise.all([
    Promise.all(matchers.map(async ([field, matches, broadTokens]) => {
      const rows = await prisma.product.groupBy({ by: [field], where });
      const allValues = [...new Set(rows.map((row) => row[field]))].filter((value): value is string => typeof value === 'string');
      const matched = allValues.filter(matches);
      return [
        field,
        buildCompactVocabularyWhere(field, allValues, matched, broadTokens),
      ] as const;
    })),
    attributes.size ? prisma.productAttribute.groupBy({
      by: ['key', 'value', 'normalizedValue'],
      where: { key: { in: [...attributes.keys()] }, product: where },
    }) : [],
  ]);
  const fields = Object.fromEntries(fieldEntries);
  const attributeTerms = new Map([...attributes.keys()].map((key) => [key, {
    normalizedValues: new Set<string>(), values: new Set<string>(),
  }]));
  for (const row of attributeRows) {
    const selected = attributes.get(row.key);
    const terms = attributeTerms.get(row.key);
    if (!selected || !terms) continue;
    if (row.normalizedValue && selected.has(normalizeAttributeFacetValue(row.normalizedValue))) {
      terms.normalizedValues.add(row.normalizedValue);
    }
    if (selected.has(normalizeAttributeFacetValue(row.value))) terms.values.add(row.value);
  }
  return {
    fields,
    attributes: new Map([...attributeTerms].map(([key, terms]) => [key, {
      normalizedValues: [...terms.normalizedValues], values: [...terms.values],
    }])),
  };
}

function searchOrder(sort: ProductSearchSort | undefined): Prisma.ProductOrderByWithRelationInput {
  if (sort === 'price-low') return { price: 'asc' };
  if (sort === 'price-high') return { price: 'desc' };
  if (sort === 'name') return { name: 'asc' };
  return { createdAt: 'desc' };
}

async function attachVariants(rows: Array<Prisma.ProductGetPayload<{ select: typeof PRODUCT_LIST_SELECT }>>) {
  const grouped = new Map<string, typeof rows[number]>();
  const deduplicated: typeof rows = [];
  for (const row of rows) {
    if (!VARIANT_BRANDS.has(row.brand)) {
      deduplicated.push(row);
      continue;
    }
    const baseSku = row.catalogNumber.replace(/[TSL]$/, '');
    const key = `${row.brand}:${baseSku}`;
    if (!grouped.has(key)) {
      grouped.set(key, row);
      deduplicated.push(row);
    }
  }

  const bases = [...new Set([...grouped.keys()].map((key) => key.slice(key.indexOf(':') + 1)))];
  const [cstVariants, packageVariants] = await Promise.all([
    bases.length
      ? prisma.product.findMany({
          where: {
            brand: { in: [...VARIANT_BRANDS] },
            catalogNumber: { in: bases.flatMap((base) => [`${base}T`, `${base}S`, `${base}L`]) },
            ...STOREFRONT_HIDDEN_HAZARDOUS,
          },
          select: {
            id: true,
            name: true,
            brand: true,
            category: true,
            subcategory: true,
            pricingMode: true,
            catalogNumber: true,
            spec: true,
            price: true,
            originalPrice: true,
            promotionalPrice: true,
            inStock: true,
            stockQuantity: true,
            leadTime: true,
            inventoryAccounts: productPool,
          },
          orderBy: { catalogNumber: 'asc' },
        })
      : Promise.resolve([]),
    deduplicated.length
      ? prisma.productVariant.findMany({
          where: { productId: { in: deduplicated.map((row) => row.id) }, isActive: true },
          select: {
            id: true,
            productId: true,
            catalogNumber: true,
            spec: true,
            price: true,
            originalPrice: true,
            promotionalPrice: true,
            salesUnit: true,
            inventoryAccounts: variantPool,
          },
          orderBy: [{ price: 'asc' }, { catalogNumber: 'asc' }],
        })
      : Promise.resolve([]),
  ]);

  const packageByProductId = new Map<string, ProductSearchVariant[]>();
  for (const variant of packageVariants) {
    const list = packageByProductId.get(variant.productId) ?? [];
    const account = variant.inventoryAccounts?.[0];
    list.push({
      id: variant.id,
      catalogNumber: variant.catalogNumber,
      spec: variant.spec,
      price: variant.price,
      salesUnit: variant.salesUnit,
      promotionalPrice: variant.promotionalPrice,
      originalPrice: variant.originalPrice,
      ...(account ? storefrontStock(account) : {}),
    });
    packageByProductId.set(variant.productId, list);
  }

  return deduplicated.map((row) => {
    const packageList = packageByProductId.get(row.id) ?? [];
    if (packageList.length > 0) {
      const byId = new Map(packageList.map((variant) => [variant.id, variant]));
      const merged = sortProductVariants(mergeProductPackageOptions(row, packageList).map((option) => {
        const source = option.id ? byId.get(option.id) : row;
        return {
          ...option,
          ...(source?.originalPrice != null ? { originalPrice: source.originalPrice } : {}),
          ...(source?.promotionalPrice != null ? { promotionalPrice: source.promotionalPrice } : {}),
        };
      }), row.brand);
      return {
        ...row,
        applications: safeParseStringArray(row.applications),
        reactivity: safeParseStringArray(row.reactivity),
        ...(merged.length > 0 ? { variants: merged } : {}),
      };
    }

    const baseSku = row.catalogNumber.replace(/[TSL]$/, '');
    const matching = VARIANT_BRANDS.has(row.brand)
      ? cstVariants.filter((variant) => variant.brand === row.brand && variant.catalogNumber.replace(/[TSL]$/, '') === baseSku)
      : [];
    return {
      ...row,
      applications: safeParseStringArray(row.applications),
      reactivity: safeParseStringArray(row.reactivity),
      ...(matching.length > 1
        ? {
          variants: matching.map(({ id, inventoryAccounts, ...fields }) => ({
            productId: id,
            ...fields,
            ...(inventoryAccounts?.[0] ? storefrontStock(inventoryAccounts[0]) : {}),
          })),
        }
        : {}),
    };
  });
}

export class ProductSearchService {
  static async search(params: ProductSearchParams, options: SearchOptions & { scope: 'admin' }): Promise<ProductSearchResult<AdminProductSearchItem>>;
  static async search(params: ProductSearchParams, options?: SearchOptions & { scope?: 'storefront' }): Promise<ProductSearchResult<ProductSearchItem>>;
  static async search(params: ProductSearchParams, options: SearchOptions = {}): Promise<ProductSearchResult<ProductSearchItem | AdminProductSearchItem>> {
    const scope = options.scope || 'storefront';
    const maxLimit = options.maxLimit || (scope === 'admin' ? 1000 : 100);
    const page = Math.max(Math.floor(params.page && Number.isFinite(params.page) ? params.page : 1), 1);
    const limit = Math.min(Math.max(Math.floor(params.limit && Number.isFinite(params.limit) ? params.limit : 12), 1), maxLimit);
    let cacheKey: string | undefined;
    if (scope === 'storefront' && isRedisEphemeralStoreConfigured()) {
      try {
        const version = await getSearchIndexVersion();
        const hash = createHash('sha256').update(JSON.stringify({
          ...params, page, limit, extraWhere: options.extraWhere, deduplicateVariants: options.deduplicateVariants !== false,
        })).digest('hex');
        cacheKey = `product-search:${version}:${hash}`;
        const cached = await getEphemeralStore().get(cacheKey);
        if (cached) return JSON.parse(cached) as ProductSearchResult<ProductSearchItem>;
      } catch (error) {
        console.error('[product search cache read]', error);
      }
    }
    const vocabulary = await prepareProductFacetVocabulary(params, scope, true, true);
    const baseWhere = buildProductSearchWhere(params, scope, vocabulary);
    const where: Prisma.ProductWhereInput = options.extraWhere ? { AND: [baseWhere, options.extraWhere] } : baseWhere;
    if (scope === 'admin') {
      const [rows, total] = await Promise.all([
        prisma.product.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: searchOrder(params.sort), select: PRODUCT_ADMIN_LIST_SELECT }),
        prisma.product.count({ where }),
      ]);
      return {
        products: rows.map((row) => ({ ...row, applications: safeParseStringArray(row.applications), reactivity: safeParseStringArray(row.reactivity) })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    }

    const [rawRows, total] = await Promise.all([
      prisma.product.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: searchOrder(params.sort), select: { ...PRODUCT_LIST_SELECT, inventoryAccounts: productPool } }),
      prisma.product.count({ where }),
    ]);
    const rows = rawRows.map(({ inventoryAccounts, ...row }) => ({
      ...row, ...(inventoryAccounts?.[0] ? storefrontStock(inventoryAccounts[0]) : {}),
    }));
    const products = options.deduplicateVariants === false
      ? rows.map((row) => ({ ...row, applications: safeParseStringArray(row.applications), reactivity: safeParseStringArray(row.reactivity) }))
      : await attachVariants(rows);

    const result = { products, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    if (cacheKey) {
      try {
        await getEphemeralStore().set(cacheKey, JSON.stringify(result), SEARCH_CACHE_TTL_MS);
      } catch (error) {
        console.error('[product search cache write]', error);
      }
    }
    return result;
  }
}
