import { productPool, storefrontStock, variantPool, type Pool } from '@/lib/inventory/fulfillment-decision';
import { Prisma, type ProductImage } from '@prisma/client';
import { getDbBrandQueryValues } from '@/data/brands';
import { getCategoryQueryValues, getSubcategoryQueryValues } from '@/data/category-aliases';
import { buildSubBrandWhere } from '@/lib/brand-sub-brands';
import { prisma } from '@/lib/prisma';
import { PRODUCT_ADMIN_LIST_SELECT, PRODUCT_LIST_SELECT } from '@/lib/prisma-selects';
import { deriveApplicationImageContext, MAX_PRODUCT_IMAGES, resolveProductImageForContext } from '@/lib/product-application-images';
import { getStorefrontProductWhere } from '@/lib/product-visibility';
import { createHash } from 'crypto';
import { getEphemeralStore, isRedisEphemeralStoreConfigured } from '@/lib/ephemeral-store';
import { getSelectedFacetValues, normalizeSearchList, type ProductSearchMeta, type ProductSearchParams, type ProductSearchResponse, type ProductSearchSort } from '@/lib/product-search-contract';
import { correctSearchTokens, getSearchDictionaryTerms } from '@/lib/product-search-fuzzy';
import { parseNaturalLanguageQuery, type ParsedSearchQuery, type ParsedSearchToken } from '@/lib/product-search-query';
import { ensureSearchIndexSynced, querySearchIndexFts, type FtsQueryFilters } from '@/lib/product-search-index';
import {
  buildFtsMatchQuery,
  MEDIA_CORE_FORM_RE,
  MEDIA_LIQUID_WATER_RE,
  stripLeadingCatalogPrefix,
} from '@/lib/search-normalizer';
import { isBoundedMediaAbbreviation } from '@/lib/search-vocabulary';
import {
  expandApplicationQueryTokens,
  expandCanonicalApplicationFilterValues,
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
import type { Product } from '@/types/Product';
export type { ProductSearchParams, ProductSearchPagination, ProductSearchSort, ProductSearchMeta } from '@/lib/product-search-contract';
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

export type ProductSearchItem = Partial<Pool> & Omit<Prisma.ProductGetPayload<{ select: typeof PRODUCT_LIST_SELECT }>, 'applications' | 'reactivity'> & Pick<Product, 'displayImageUrl' | 'displayImageApplication'> & {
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
  canViewLoginOnly?: boolean;
};

const VARIANT_BRANDS = new Set(['CST']);
const SEARCH_CACHE_TTL_MS = 30_000;
const RELEVANCE_SCORE_LIMIT = 1500;
/** Keep Prisma `id IN (...)` comfortably below SQLite/Prisma's 999-parameter P2029 ceiling. */
const MAX_PRISMA_FORCED_IDS = 500;
const CD_DIGIT_END_RE = /^CD\d+$/i;

export type KeywordSearchOverride = {
  tokens: readonly ParsedSearchToken[];
  tokenCombine?: 'and' | 'or';
  includeLongText?: boolean;
  strictCdBoundary?: boolean;
  forcedProductIds?: readonly string[];
};

export type StorefrontSearchPlan = {
  parsed: ParsedSearchQuery;
  tokens: ParsedSearchToken[];
  tokenCombine: 'and' | 'or';
  includeLongText: boolean;
  strictCdBoundary: boolean;
  forcedProductIds?: string[];
  /** Present when resolved via sidecar FTS5 (used for direct broad-query pagination). */
  ftsMatchQuery?: string;
  total?: number;
  searchMeta?: ProductSearchMeta;
};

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

type TokenWhereOptions = {
  includeLongText?: boolean;
  strictCdBoundary?: boolean;
};

function buildTokenWhere(token: ParsedSearchToken, options: TokenWhereOptions = {}): Prisma.ProductWhereInput {
  const includeLongText = options.includeLongText ?? true;
  const variants = token.variants.length > 0 ? token.variants : [token.normalized];
  const fieldMatches: Prisma.ProductWhereInput[] = variants.flatMap((variant): Prisma.ProductWhereInput[] => {
    const coreFields: Prisma.ProductWhereInput[] = [
      { name: { contains: variant } },
      { catalogNumber: { contains: variant } },
      { brand: { contains: variant } },
      { subBrand: { contains: variant } },
      { category: { contains: variant } },
      { subcategory: { contains: variant } },
      { type: { contains: variant } },
      { target: { contains: variant } },
      { aliases: { contains: variant } },
      { applications: { contains: variant } },
      { casNumber: { contains: variant } },
      { cloneNumber: { contains: variant } },
      { spec: { contains: variant } },
      { host: { contains: variant } },
      { speciesReactivity: { contains: variant } },
      { reactivity: { contains: variant } },
    ];
    if (includeLongText) {
      coreFields.push(
        { productUsage: { contains: variant } },
        { description: { contains: variant } },
      );
    }
    return coreFields;
  });

  if (token.isCodeLike || token.isLatinWord) {
    fieldMatches.push({
      variants: {
        some: {
          isActive: true,
          OR: variants.flatMap((variant): Prisma.ProductVariantWhereInput[] => [
            { catalogNumber: { contains: variant } },
            { spec: { contains: variant } },
          ]),
        },
      },
    });
  }

  return { OR: fieldMatches };
}

function createProductSearchWhere(
  params: ProductSearchParams,
  scope: SearchScope,
  excludeKey?: FacetFilterKey,
  vocabulary?: FacetVocabulary,
  keywordOverride?: KeywordSearchOverride,
  canViewLoginOnly = false,
): Prisma.ProductWhereInput {
  const keyword = params.keyword?.trim();
  const tokens = keywordOverride
    ? [...keywordOverride.tokens]
    : keyword
      ? parseNaturalLanguageQuery(keyword).tokens
      : [];
  const tokenCombine = keywordOverride?.tokenCombine ?? 'and';
  const tokenWhereOptions: TokenWhereOptions = {
    includeLongText: keywordOverride?.includeLongText ?? true,
    strictCdBoundary: keywordOverride?.strictCdBoundary ?? false,
  };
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

  if (keywordOverride?.forcedProductIds?.length) {
    and.push({ id: { in: [...keywordOverride.forcedProductIds] } });
  } else if (tokens.length > 0) {
    if (tokenCombine === 'or' && tokens.length > 1) {
      and.push({ OR: tokens.map((token) => buildTokenWhere(token, tokenWhereOptions)) });
    } else {
      for (const token of tokens) {
        and.push(buildTokenWhere(token, tokenWhereOptions));
      }
    }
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
  if (scope === 'storefront') Object.assign(where, getStorefrontProductWhere(canViewLoginOnly));
  if (and.length) where.AND = and;
  return where;
}

export function buildProductSearchWhere(
  params: ProductSearchParams,
  scope: SearchScope = 'storefront',
  vocabulary?: FacetVocabulary,
  keywordOverride?: KeywordSearchOverride,
  canViewLoginOnly = false,
): Prisma.ProductWhereInput {
  return createProductSearchWhere(params, scope, undefined, vocabulary, keywordOverride, canViewLoginOnly);
}

export function buildProductSearchWhereExcluding(
  params: ProductSearchParams,
  excludeKey: FacetFilterKey,
  scope: SearchScope = 'storefront',
  vocabulary?: FacetVocabulary,
  keywordOverride?: KeywordSearchOverride,
  canViewLoginOnly = false,
): Prisma.ProductWhereInput {
  return createProductSearchWhere(params, scope, excludeKey, vocabulary, keywordOverride, canViewLoginOnly);
}

/** Resolve exact stored spellings once for all queries sharing these fixed constraints. */
export async function prepareProductFacetVocabulary(
  params: ProductSearchParams,
  scope: SearchScope = 'storefront',
  retainCategory = true,
  retainBrand = false,
  keywordOverride?: KeywordSearchOverride,
  canViewLoginOnly = false,
): Promise<FacetVocabulary> {
  const rawHosts = getSelectedFacetValues(params, 'host');
  const rawApplications = getSelectedFacetValues(params, 'application');
  const rawSpecies = getSelectedFacetValues(params, 'species');
  const hosts = new Set(rawHosts.map((value) => value.toLowerCase()));
  const applications = new Set(expandCanonicalApplicationFilterValues(rawApplications).map((value) => value.toLowerCase()));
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
  }, scope, undefined, keywordOverride, canViewLoginOnly);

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

async function attachVariants(
  rows: Array<Prisma.ProductGetPayload<{ select: typeof PRODUCT_LIST_SELECT }>>,
  canViewLoginOnly = false,
) {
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
            ...getStorefrontProductWhere(canViewLoginOnly),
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

function hasVocabularyFacets(params: ProductSearchParams): boolean {
  return Boolean(
    params.hosts?.length ||
    params.applications?.length ||
    params.speciesReactivities?.length ||
    params.reactivities?.length ||
    params.storageTemps?.length ||
    params.purities?.length ||
    Object.keys(params.attributes ?? {}).length,
  );
}

function combineExtraWhere(base: Prisma.ProductWhereInput, extraWhere?: Prisma.ProductWhereInput): Prisma.ProductWhereInput {
  return extraWhere ? { AND: [base, extraWhere] } : base;
}

function buildFtsScalarFilters(
  params: ProductSearchParams,
  scope: SearchScope,
  canViewLoginOnly: boolean,
): Omit<FtsQueryFilters, 'matchQuery'> {
  const brands = normalizeSearchList(getSelectedFacetValues(params, 'brand').flatMap(getDbBrandQueryValues));
  const categoryValues = params.category?.trim() ? getCategoryQueryValues(params.category) : undefined;
  const subcategory = params.subcategory?.trim();
  const subcategoryValues = subcategory
    ? (Object.hasOwn(Object.prototype, subcategory) ? [subcategory] : getSubcategoryQueryValues(subcategory))
    : undefined;
  const catalogNumbers = normalizeSearchList(params.catalogNumbers);

  return {
    scope,
    canViewLoginOnly,
    ...(brands.length ? { brands } : {}),
    ...(categoryValues?.length ? { categoryValues } : {}),
    ...(subcategoryValues?.length ? { subcategoryValues } : {}),
    ...(params.inStockOnly ? { inStockOnly: true } : {}),
    ...(params.promotion ? { promotion: true } : {}),
    ...(catalogNumbers.length ? { catalogNumbers } : {}),
    ...(params.target?.trim() ? { target: params.target.trim() } : {}),
  };
}

function hasComplexPrismaFilters(params: ProductSearchParams, extraWhere?: Prisma.ProductWhereInput): boolean {
  return Boolean(params.subBrand?.trim() || hasVocabularyFacets(params) || extraWhere);
}

/**
 * Resolve storefront keyword query in multi-stage FTS5-first cascade:
 * 1a) FTS5 core columns (sku, title, brand, taxonomy, spec) with standardized tokens & concepts
 * 1b) FTS5 full columns including long text (description, productUsage)
 * 2)  Dictionary spell correction + FTS5
 * 3)  Graceful multi-token relaxation (dropping unmatched modifiers or relaxing to OR)
 * Falls back cleanly to Prisma LIKE only when the sidecar FTS5 index is unavailable
 * or a broad query (>2500 hits) carries Prisma-only complex filters.
 */
export async function resolveStorefrontSearchPlan(
  params: ProductSearchParams,
  scope: SearchScope = 'storefront',
  extraWhere?: Prisma.ProductWhereInput,
  canViewLoginOnly = false,
): Promise<StorefrontSearchPlan> {
  const rawKeyword = params.keyword?.trim() ?? '';
  const parsed = parseNaturalLanguageQuery(rawKeyword);
  if (parsed.tokens.length === 0 || scope === 'admin') {
    return {
      parsed,
      tokens: parsed.tokens,
      tokenCombine: 'and',
      includeLongText: true,
      strictCdBoundary: false,
    };
  }

  const complexFilters = hasComplexPrismaFilters(params, extraWhere);
  const ftsReady = ensureSearchIndexSynced();
  const ftsBaseFilters = ftsReady ? buildFtsScalarFilters(params, scope, canViewLoginOnly) : undefined;

  let cachedProbeVocabulary: FacetVocabulary | undefined | null = null;
  const getProbeVocabulary = async () => {
    if (cachedProbeVocabulary !== null) return cachedProbeVocabulary;
    cachedProbeVocabulary = hasVocabularyFacets(params)
      ? await prepareProductFacetVocabulary({ ...params, keyword: undefined }, scope, true, true, undefined, canViewLoginOnly)
      : undefined;
    return cachedProbeVocabulary;
  };

  const countViaPrisma = async (
    tokens: readonly ParsedSearchToken[],
    tokenCombine: 'and' | 'or' = 'and',
    overrideExtra: Pick<KeywordSearchOverride, 'includeLongText' | 'strictCdBoundary' | 'forcedProductIds'> = {},
  ) => {
    const vocabulary = await getProbeVocabulary();
    const base = buildProductSearchWhere(params, scope, vocabulary, {
      tokens,
      tokenCombine,
      ...overrideExtra,
    }, canViewLoginOnly);
    return prisma.product.count({ where: combineExtraWhere(base, extraWhere) });
  };

  type StageProbe = {
    total: number;
    forcedProductIds?: string[];
    ftsMatchQuery?: string;
    includeLongText: boolean;
  };

  const probeTokens = async (
    tokens: readonly ParsedSearchToken[],
    combine: 'and' | 'or',
    includeLongText: boolean,
    rawForNegation?: string,
  ): Promise<StageProbe> => {
    if (ftsReady && ftsBaseFilters) {
      const matchQuery = buildFtsMatchQuery(tokens, {
        mode: 'storefront',
        includeLongText,
        combine,
        rawQuery: rawForNegation,
      });
      if (matchQuery) {
        const fts = querySearchIndexFts({
          ...ftsBaseFilters,
          matchQuery,
          maxIds: MAX_PRISMA_FORCED_IDS,
        });
        if (fts) {
          if (fts.total === 0) return { total: 0, includeLongText };
          if (fts.matchedIds) {
            if (!complexFilters) {
              return {
                total: fts.total,
                forcedProductIds: fts.matchedIds,
                ftsMatchQuery: matchQuery,
                includeLongText,
              };
            }
            const verifiedCount = await countViaPrisma(tokens, combine, {
              includeLongText,
              forcedProductIds: fts.matchedIds,
            });
            return {
              total: verifiedCount,
              ...(verifiedCount > 0 ? { forcedProductIds: fts.matchedIds } : {}),
              includeLongText,
            };
          }
          // Broad FTS match (> maxIds)
          if (!complexFilters) {
            return {
              total: fts.total,
              ftsMatchQuery: matchQuery,
              includeLongText,
            };
          }
          // Broad match + complex Prisma-only filters: let Prisma handle accurately
        }
      }
    }

    const total = await countViaPrisma(tokens, combine, { includeLongText });
    return { total, includeLongText };
  };

  // Stage 1a: core identity columns (sku, title, brand, taxonomy, spec)
  const coreHit = await probeTokens(parsed.tokens, 'and', false, rawKeyword);
  if (coreHit.total > 0) {
    return {
      parsed,
      tokens: parsed.tokens,
      tokenCombine: 'and',
      includeLongText: false,
      strictCdBoundary: true,
      ...(coreHit.forcedProductIds ? { forcedProductIds: coreHit.forcedProductIds } : {}),
      ...(coreHit.ftsMatchQuery ? { ftsMatchQuery: coreHit.ftsMatchQuery } : {}),
      total: coreHit.total,
      searchMeta: {
        originalQuery: rawKeyword,
        matchMode: 'exact',
      },
    };
  }

  // Stage 1b: full columns including description / productUsage
  const fullHit = await probeTokens(parsed.tokens, 'and', true, rawKeyword);
  if (fullHit.total > 0) {
    return {
      parsed,
      tokens: parsed.tokens,
      tokenCombine: 'and',
      includeLongText: true,
      strictCdBoundary: false,
      ...(fullHit.forcedProductIds ? { forcedProductIds: fullHit.forcedProductIds } : {}),
      ...(fullHit.ftsMatchQuery ? { ftsMatchQuery: fullHit.ftsMatchQuery } : {}),
      total: fullHit.total,
      searchMeta: {
        originalQuery: rawKeyword,
        matchMode: 'exact',
      },
    };
  }

  // Stage 2: dictionary spell correction (e.g. "gbico血清" -> "Gibco 血清")
  const dictionary = await getSearchDictionaryTerms();
  const { correctedTokens, corrections, changed } = correctSearchTokens(parsed.tokens, dictionary);
  if (changed) {
    const correctedHit = await probeTokens(correctedTokens, 'and', true);
    if (correctedHit.total > 0) {
      const effectiveQuery = correctedTokens.map((token) => token.raw).join(' ');
      return {
        parsed,
        tokens: correctedTokens,
        tokenCombine: 'and',
        includeLongText: true,
        strictCdBoundary: false,
        ...(correctedHit.forcedProductIds ? { forcedProductIds: correctedHit.forcedProductIds } : {}),
        ...(correctedHit.ftsMatchQuery ? { ftsMatchQuery: correctedHit.ftsMatchQuery } : {}),
        total: correctedHit.total,
        searchMeta: {
          originalQuery: rawKeyword,
          effectiveQuery,
          correctedFrom: rawKeyword,
          corrections,
          matchMode: 'corrected',
        },
      };
    }
  }

  // Stage 3: graceful relaxation when multi-token natural language is overly constrained
  const candidateTokens = changed ? correctedTokens : parsed.tokens;
  let suggestions: string[] = [];
  if (candidateTokens.length >= 2) {
    const tokenHits = await Promise.all(
      candidateTokens.map((token) => probeTokens([token], 'and', true)),
    );
    const matchedTokens: ParsedSearchToken[] = [];
    const droppedTokens: ParsedSearchToken[] = [];
    candidateTokens.forEach((token, idx) => {
      if (tokenHits[idx].total > 0) matchedTokens.push(token);
      else droppedTokens.push(token);
    });

    suggestions = matchedTokens.slice(0, 5).map((token) => token.raw);

    if (matchedTokens.length >= 2 && droppedTokens.length >= 1) {
      const subsetHit = await probeTokens(matchedTokens, 'and', true);
      if (subsetHit.total > 0) {
        const effectiveQuery = matchedTokens.map((token) => token.raw).join(' ');
        return {
          parsed,
          tokens: matchedTokens,
          tokenCombine: 'and',
          includeLongText: true,
          strictCdBoundary: false,
          ...(subsetHit.forcedProductIds ? { forcedProductIds: subsetHit.forcedProductIds } : {}),
          ...(subsetHit.ftsMatchQuery ? { ftsMatchQuery: subsetHit.ftsMatchQuery } : {}),
          total: subsetHit.total,
          searchMeta: {
            originalQuery: rawKeyword,
            effectiveQuery,
            ...(changed ? { corrections } : {}),
            matchMode: 'relaxed',
            matchedTerms: matchedTokens.map((token) => token.raw),
            droppedTerms: droppedTokens.map((token) => token.raw),
            suggestions,
          },
        };
      }
    }

    if (matchedTokens.length >= 1) {
      const combine: 'and' | 'or' = matchedTokens.length > 1 ? 'or' : 'and';
      const relaxedHit = matchedTokens.length === 1
        ? tokenHits[candidateTokens.indexOf(matchedTokens[0])]
        : await probeTokens(matchedTokens, 'or', true);
      if (relaxedHit.total > 0) {
        const effectiveQuery = matchedTokens.map((token) => token.raw).join(' ');
        return {
          parsed,
          tokens: matchedTokens,
          tokenCombine: combine,
          includeLongText: true,
          strictCdBoundary: false,
          ...(relaxedHit.forcedProductIds ? { forcedProductIds: relaxedHit.forcedProductIds } : {}),
          ...(relaxedHit.ftsMatchQuery ? { ftsMatchQuery: relaxedHit.ftsMatchQuery } : {}),
          total: relaxedHit.total,
          searchMeta: {
            originalQuery: rawKeyword,
            effectiveQuery,
            ...(changed ? { corrections } : {}),
            matchMode: 'relaxed',
            matchedTerms: matchedTokens.map((token) => token.raw),
            ...(droppedTokens.length > 0 ? { droppedTerms: droppedTokens.map((token) => token.raw) } : {}),
            suggestions,
          },
        };
      }
    }
  }

  if (changed && suggestions.length === 0) {
    suggestions = [correctedTokens.map((token) => token.raw).join(' ')];
  }

  return {
    parsed,
    tokens: candidateTokens,
    tokenCombine: 'and',
    includeLongText: true,
    strictCdBoundary: false,
    total: 0,
    searchMeta: {
      originalQuery: rawKeyword,
      ...(changed ? { corrections } : {}),
      matchMode: 'exact',
      ...(suggestions.length > 0 ? { suggestions } : {}),
    },
  };
}

const PRODUCT_RELEVANCE_SELECT = {
  id: true,
  catalogNumber: true,
  casNumber: true,
  name: true,
  brand: true,
  subBrand: true,
  category: true,
  subcategory: true,
  type: true,
  target: true,
  aliases: true,
  spec: true,
  host: true,
  applications: true,
  reactivity: true,
  speciesReactivity: true,
  productUsage: true,
  description: true,
  inStock: true,
  stockQuantity: true,
  createdAt: true,
  variants: {
    where: { isActive: true },
    select: { catalogNumber: true, spec: true },
  },
} satisfies Prisma.ProductSelect;

type RelevanceRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_RELEVANCE_SELECT }>;

function includesCI(haystack: string | null | undefined, needleLower: string): boolean {
  return Boolean(haystack && haystack.toLowerCase().includes(needleLower));
}

function equalsCI(haystack: string | null | undefined, needleLower: string): boolean {
  return Boolean(haystack && haystack.trim().toLowerCase() === needleLower);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWordBoundary(haystack: string | null | undefined, term: string, isCdDigitEnd = false): boolean {
  if (!haystack || !term) return false;
  if (!/^[\x00-\x7Fαβγδκ]+$/.test(term)) {
    return haystack.toLowerCase().includes(term.toLowerCase());
  }
  const escaped = escapeRegExp(term);
  const rightLookahead = isCdDigitEnd ? '(?![0-9])' : '(?![a-zA-Z0-9])';
  return new RegExp(`(?<![a-zA-Z0-9])${escaped}${rightLookahead}`, 'i').test(haystack);
}

function scoreProductRelevance(
  row: RelevanceRow,
  parsed: ParsedSearchQuery,
  tokens: readonly ParsedSearchToken[],
): number {
  let score = 0;
  const queryLower = parsed.normalized.toLowerCase();

  if (queryLower) {
    const compactQuery = queryLower.replace(/[-.\s]/g, '');
    const exactSku = equalsCI(row.catalogNumber, queryLower) ||
      row.variants.some((variant) => equalsCI(variant.catalogNumber, queryLower)) ||
      (compactQuery.length >= 5 && (
        row.catalogNumber.replace(/[-.\s]/g, '').toLowerCase() === compactQuery ||
        row.variants.some((variant) => variant.catalogNumber.replace(/[-.\s]/g, '').toLowerCase() === compactQuery)
      ));
    if (exactSku) score += 1000;
    else if (
      equalsCI(row.casNumber, queryLower) ||
      (
        row.catalogNumber.toLowerCase().startsWith(queryLower) &&
        (
          tokens.some((token) => token.kind === 'catalog' || token.kind === 'cas') ||
          (queryLower.length >= 4 && !isBoundedMediaAbbreviation(queryLower))
        )
      )
    ) {
      score += 600;
    }

    const cleanNameForScore = stripLeadingCatalogPrefix(row.name, row.catalogNumber);
    if (includesCI(cleanNameForScore, queryLower)) {
      const hasBoundary = matchesWordBoundary(cleanNameForScore, parsed.normalized, CD_DIGIT_END_RE.test(parsed.normalized));
      score += hasBoundary ? 320 : 60;
    }
  }

  let matchedTokenCount = 0;
  for (const token of tokens) {
    const variantsLower = (token.variants.length > 0 ? token.variants : [token.normalized])
      .map((variant) => variant.toLowerCase());
    let bestTokenScore = 0;

    if (token.casCanonical && equalsCI(row.casNumber, token.casCanonical.toLowerCase())) {
      bestTokenScore = Math.max(bestTokenScore, 1000);
    }

    for (let i = 0; i < variantsLower.length; i++) {
      const variant = variantsLower[i];
      // Original token keeps full weight; equivalent/expanded variant keeps 92% weight
      const weight = i === 0 ? 1 : 0.92;
      const isAsciiBio = /^[\x00-\x7Fαβγδκ]+$/.test(variant);
      const isCdDigit = CD_DIGIT_END_RE.test(variant);
      let fieldScore = 0;

      if (
        equalsCI(row.catalogNumber, variant) ||
        equalsCI(row.casNumber, variant) ||
        row.variants.some((v) => equalsCI(v.catalogNumber, variant))
      ) {
        fieldScore = Math.max(fieldScore, 1000);
      } else if (
        token.kind === 'catalog' &&
        /^\d{3,6}$/.test(variant) &&
        row.catalogNumber.toLowerCase().replace(/[tsl]$/, '') === variant
      ) {
        fieldScore = Math.max(fieldScore, 950);
      } else if (
        includesCI(row.catalogNumber, variant) ||
        includesCI(row.casNumber, variant) ||
        row.variants.some((v) => includesCI(v.catalogNumber, variant))
      ) {
        const skuMatchScore =
          token.kind === 'catalog' || token.kind === 'cas' || matchesWordBoundary(row.catalogNumber, variant, isCdDigit)
            ? 240
            : 40;
        fieldScore = Math.max(fieldScore, skuMatchScore);
      }

      if (equalsCI(row.brand, variant) || equalsCI(row.subBrand, variant)) {
        fieldScore = Math.max(fieldScore, 220);
      } else if (includesCI(row.brand, variant) || includesCI(row.subBrand, variant)) {
        fieldScore = Math.max(fieldScore, 160);
      }

      if (equalsCI(row.target, variant)) {
        fieldScore = Math.max(fieldScore, 350);
      } else if (includesCI(row.target, variant)) {
        fieldScore = Math.max(fieldScore, matchesWordBoundary(row.target, variant, isCdDigit) ? 240 : 50);
      }

      if (includesCI(row.name, variant)) {
        fieldScore = Math.max(
          fieldScore,
          !isAsciiBio || matchesWordBoundary(row.name, variant, isCdDigit) ? 240 : 50,
        );
      }

      if (includesCI(row.type, variant)) {
        fieldScore = Math.max(fieldScore, 160);
      }
      if (
        includesCI(row.category, variant) ||
        includesCI(row.subcategory, variant) ||
        includesCI(row.aliases, variant)
      ) {
        fieldScore = Math.max(fieldScore, 110);
      }
      if (
        includesCI(row.spec, variant) ||
        includesCI(row.host, variant) ||
        includesCI(row.applications, variant) ||
        includesCI(row.reactivity, variant) ||
        includesCI(row.speciesReactivity, variant) ||
        row.variants.some((v) => includesCI(v.spec, variant))
      ) {
        fieldScore = Math.max(fieldScore, 80);
      }
      if (includesCI(row.productUsage, variant)) {
        fieldScore = Math.max(fieldScore, 55);
      }
      if (includesCI(row.description, variant)) {
        fieldScore = Math.max(fieldScore, 35);
      }

      bestTokenScore = Math.max(bestTokenScore, Math.round(fieldScore * weight));
    }

    if (bestTokenScore > 0) {
      matchedTokenCount += 1;
      score += bestTokenScore;
    }
  }

  if (tokens.length > 0) {
    score += Math.round(120 * (matchedTokenCount / tokens.length));
  }

  const hasMediaAbbrQuery = tokens.some(
    (token) => token.kind === 'word' && (token.variants.length > 0 ? token.variants : [token.normalized]).some(isBoundedMediaAbbreviation),
  );
  if (hasMediaAbbrQuery) {
    if (MEDIA_CORE_FORM_RE.test(row.name) || row.category === '微生物学') {
      score += 350;
    } else if (MEDIA_LIQUID_WATER_RE.test(row.name)) {
      score += 310;
    } else {
      score -= 100;
    }
  }

  const available = row.inStock && row.stockQuantity !== 0;
  if (available) {
    score += parsed.preferInStock ? 60 : 25;
  }

  return score;
}

const STOREFRONT_LIST_SELECT = {
  ...PRODUCT_LIST_SELECT,
  inventoryAccounts: productPool,
} as const;

type StorefrontListRow = Prisma.ProductGetPayload<{ select: typeof STOREFRONT_LIST_SELECT }>;

export class ProductSearchService {
  static async search(params: ProductSearchParams, options: SearchOptions & { scope: 'admin' }): Promise<ProductSearchResult<AdminProductSearchItem>>;
  static async search(params: ProductSearchParams, options?: SearchOptions & { scope?: 'storefront' }): Promise<ProductSearchResult<ProductSearchItem>>;
  static async search(params: ProductSearchParams, options: SearchOptions = {}): Promise<ProductSearchResult<ProductSearchItem | AdminProductSearchItem>> {
    const scope = options.scope || 'storefront';
    const canViewLoginOnly = scope === 'storefront' && Boolean(options.canViewLoginOnly);
    const maxLimit = options.maxLimit || (scope === 'admin' ? 1000 : 100);
    const page = Math.max(Math.floor(params.page && Number.isFinite(params.page) ? params.page : 1), 1);
    const limit = Math.min(Math.max(Math.floor(params.limit && Number.isFinite(params.limit) ? params.limit : 12), 1), maxLimit);
    let cacheKey: string | undefined;
    if (scope === 'storefront' && isRedisEphemeralStoreConfigured()) {
      try {
        const version = await getSearchIndexVersion();
        const hash = createHash('sha256').update(JSON.stringify({
          ...params, page, limit, extraWhere: options.extraWhere,
          deduplicateVariants: options.deduplicateVariants !== false,
          canViewLoginOnly,
        })).digest('hex');
        cacheKey = `product-search:${version}:${canViewLoginOnly ? 'member' : 'guest'}:${hash}`;
        const cached = await getEphemeralStore().get(cacheKey);
        if (cached) return JSON.parse(cached) as ProductSearchResult<ProductSearchItem>;
      } catch (error) {
        console.error('[product search cache read]', error);
      }
    }

    if (scope === 'admin') {
      const adminKeyword = params.keyword?.trim();
      const complexAdmin = hasComplexPrismaFilters(params, options.extraWhere);
      if (adminKeyword && ensureSearchIndexSynced()) {
        const parsedAdmin = parseNaturalLanguageQuery(adminKeyword);
        const adminMatch = buildFtsMatchQuery(parsedAdmin.tokens, {
          mode: 'admin',
          includeLongText: true,
        });
        if (adminMatch) {
          const adminFts = querySearchIndexFts({
            ...buildFtsScalarFilters(params, 'admin', true),
            matchQuery: adminMatch,
            ...(complexAdmin ? { maxIds: MAX_PRISMA_FORCED_IDS } : { page, limit, sort: params.sort }),
          });
          if (adminFts && adminFts.total > 0) {
            if (!complexAdmin && adminFts.pageIds) {
              const unordered = adminFts.pageIds.length
                ? await prisma.product.findMany({
                  where: { id: { in: adminFts.pageIds } },
                  select: PRODUCT_ADMIN_LIST_SELECT,
                })
                : [];
              const byId = new Map(unordered.map((row) => [row.id, row]));
              const ordered = adminFts.pageIds
                .map((id) => byId.get(id))
                .filter((row): row is Prisma.ProductGetPayload<{ select: typeof PRODUCT_ADMIN_LIST_SELECT }> => Boolean(row));
              return {
                products: ordered.map((row) => ({ ...row, applications: safeParseStringArray(row.applications), reactivity: safeParseStringArray(row.reactivity) })),
                pagination: { page, limit, total: adminFts.total, totalPages: Math.ceil(adminFts.total / limit) },
              };
            }
            if (complexAdmin && adminFts.matchedIds?.length) {
              const override: KeywordSearchOverride = {
                tokens: parsedAdmin.tokens,
                forcedProductIds: adminFts.matchedIds,
              };
              const vocabulary = await prepareProductFacetVocabulary(params, scope, true, true, override);
              const baseWhere = buildProductSearchWhere(params, scope, vocabulary, override);
              const where = combineExtraWhere(baseWhere, options.extraWhere);
              const [rows, total] = await Promise.all([
                prisma.product.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: searchOrder(params.sort), select: PRODUCT_ADMIN_LIST_SELECT }),
                prisma.product.count({ where }),
              ]);
              return {
                products: rows.map((row) => ({ ...row, applications: safeParseStringArray(row.applications), reactivity: safeParseStringArray(row.reactivity) })),
                pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
              };
            }
          }
        }
      }

      const vocabulary = await prepareProductFacetVocabulary(params, scope, true, true);
      const baseWhere = buildProductSearchWhere(params, scope, vocabulary);
      const where = combineExtraWhere(baseWhere, options.extraWhere);
      const [rows, total] = await Promise.all([
        prisma.product.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: searchOrder(params.sort), select: PRODUCT_ADMIN_LIST_SELECT }),
        prisma.product.count({ where }),
      ]);
      return {
        products: rows.map((row) => ({ ...row, applications: safeParseStringArray(row.applications), reactivity: safeParseStringArray(row.reactivity) })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    }

    const plan = await resolveStorefrontSearchPlan(params, scope, options.extraWhere, canViewLoginOnly);
    const complexStorefront = hasComplexPrismaFilters(params, options.extraWhere);
    const keywordOverride: KeywordSearchOverride | undefined = params.keyword?.trim()
      ? {
        tokens: plan.tokens,
        tokenCombine: plan.tokenCombine,
        includeLongText: plan.includeLongText,
        strictCdBoundary: plan.strictCdBoundary,
        ...(plan.forcedProductIds?.length ? { forcedProductIds: plan.forcedProductIds } : {}),
      }
      : undefined;

    let total = plan.total;
    let rawRows: StorefrontListRow[];

    // Fast path for broad FTS5 queries (> 2,500 hits) without Prisma-only complex filters:
    // paginate directly in SQLite FTS5 + catalog.Product join without scanning via Prisma LIKE.
    if (
      plan.ftsMatchQuery &&
      !plan.forcedProductIds?.length &&
      !complexStorefront &&
      (total === undefined || total > 0)
    ) {
      const ftsPage = querySearchIndexFts({
        ...buildFtsScalarFilters(params, scope, canViewLoginOnly),
        matchQuery: plan.ftsMatchQuery,
        maxIds: 0,
        page,
        limit,
        sort: params.sort,
      });
      if (ftsPage) {
        total = ftsPage.total;
        const pageIds = ftsPage.pageIds ?? [];
        if (pageIds.length === 0) {
          rawRows = [];
        } else {
          const unordered = await prisma.product.findMany({
            where: { id: { in: pageIds } },
            select: STOREFRONT_LIST_SELECT,
          });
          const byId = new Map(unordered.map((row) => [row.id, row]));
          rawRows = pageIds.map((id) => byId.get(id)).filter((row): row is StorefrontListRow => Boolean(row));
        }
      } else {
        const vocabulary = await prepareProductFacetVocabulary(params, scope, true, true, keywordOverride, canViewLoginOnly);
        const baseWhere = buildProductSearchWhere(params, scope, vocabulary, keywordOverride, canViewLoginOnly);
        const where = combineExtraWhere(baseWhere, options.extraWhere);
        total = await prisma.product.count({ where });
        rawRows = total === 0
          ? []
          : await prisma.product.findMany({
            where,
            skip: (page - 1) * limit,
            take: limit,
            orderBy: searchOrder(params.sort),
            select: STOREFRONT_LIST_SELECT,
          });
      }
    } else {
      const vocabulary = await prepareProductFacetVocabulary(params, scope, true, true, keywordOverride, canViewLoginOnly);
      const baseWhere = buildProductSearchWhere(params, scope, vocabulary, keywordOverride, canViewLoginOnly);
      const where = combineExtraWhere(baseWhere, options.extraWhere);
      total = total ?? await prisma.product.count({ where });

      const shouldRankByRelevance = Boolean(
        keywordOverride &&
        plan.tokens.length > 0 &&
        (!params.sort || params.sort === 'relevance') &&
        total > 0 &&
        total <= RELEVANCE_SCORE_LIMIT,
      );

      if (total === 0) {
        rawRows = [];
      } else if (shouldRankByRelevance) {
        const candidates = await prisma.product.findMany({
          where,
          select: PRODUCT_RELEVANCE_SELECT,
        });
        const ranked = candidates
          .map((row) => ({
            row,
            score: scoreProductRelevance(row, plan.parsed, plan.tokens),
          }))
          .sort((a, b) =>
            b.score - a.score ||
            Number(b.row.inStock && b.row.stockQuantity !== 0) - Number(a.row.inStock && a.row.stockQuantity !== 0) ||
            b.row.createdAt.getTime() - a.row.createdAt.getTime() ||
            a.row.id.localeCompare(b.row.id),
          );
        const pageIds = ranked.slice((page - 1) * limit, page * limit).map((entry) => entry.row.id);
        if (pageIds.length === 0) {
          rawRows = [];
        } else {
          const unordered = await prisma.product.findMany({
            where: { id: { in: pageIds } },
            select: STOREFRONT_LIST_SELECT,
          });
          const byId = new Map(unordered.map((row) => [row.id, row]));
          rawRows = pageIds.map((id) => byId.get(id)).filter((row): row is StorefrontListRow => Boolean(row));
        }
      } else {
        rawRows = await prisma.product.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: searchOrder(params.sort),
          select: STOREFRONT_LIST_SELECT,
        });
      }
    }

    const rows = rawRows.map(({ inventoryAccounts, ...row }) => ({
      ...row, ...(inventoryAccounts?.[0] ? storefrontStock(inventoryAccounts[0]) : {}),
    }));
    const products = options.deduplicateVariants === false
      ? rows.map((row) => ({ ...row, applications: safeParseStringArray(row.applications), reactivity: safeParseStringArray(row.reactivity) }))
      : await attachVariants(rows, canViewLoginOnly);

    const pageProductIds = products.map(({ id }) => id);
    // Apply the same per-product limit as the detail gallery in one page query.
    const pageImages = pageProductIds.length ? await prisma.$queryRaw<
      Pick<ProductImage, 'productId' | 'url' | 'application' | 'kind' | 'sortOrder'>[]
    >(Prisma.sql`
      SELECT image.productId, image.url, image.application, image.kind, image.sortOrder
      FROM Product AS product
      JOIN ProductImage AS image ON image.id IN (
        SELECT id FROM ProductImage
        WHERE productId = product.id
        ORDER BY sortOrder, id
        LIMIT ${MAX_PRODUCT_IMAGES}
      )
      WHERE product.id IN (${Prisma.join(pageProductIds)})
      ORDER BY image.productId, image.sortOrder, image.id
    `) : [];
    const imagesByProductId = new Map<string, typeof pageImages>();
    for (const image of pageImages) {
      const images = imagesByProductId.get(image.productId);
      if (images) images.push(image);
      else imagesByProductId.set(image.productId, [image]);
    }
    const imageContext = {
      applications: getSelectedFacetValues(params, 'application'),
      subcategory: params.subcategory,
      keyword: params.keyword,
    };
    const hasApplicationContext = deriveApplicationImageContext(imageContext).length > 0;
    const result: ProductSearchResult<ProductSearchItem> = {
      products: products.map((product) => {
        const { displayImageUrl, displayImageApplication } = resolveProductImageForContext({
          imageUrl: product.imageUrl,
          images: imagesByProductId.get(product.id),
        }, imageContext);
        return {
          ...product,
          ...(displayImageUrl !== undefined ? { displayImageUrl } : {}),
          ...(displayImageApplication !== null || hasApplicationContext ? { displayImageApplication } : {}),
        };
      }),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      ...(plan.searchMeta ? { searchMeta: plan.searchMeta } : {}),
    };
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
