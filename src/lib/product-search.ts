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
import { mergeProductPackageOptions } from '@/lib/product-variants';
export type { ProductSearchParams, ProductSearchPagination, ProductSearchSort } from '@/lib/product-search-contract';
export { productSearchParamsFromUrl } from '@/lib/product-search-contract';

export type ProductSearchVariant = {
  id?: string;
  catalogNumber: string;
  spec: string | null;
  price: number;
};

export type ProductSearchItem = Omit<Prisma.ProductGetPayload<{ select: typeof PRODUCT_LIST_SELECT }>, 'applications' | 'reactivity'> & {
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
  fields: Partial<Record<VocabularyField, string[]>>;
  attributes: Map<string, AttributeVocabulary>;
};

const MAX_SQL_IN_VALUES = 500;

function vocabularyCondition(field: VocabularyField, values: string[]): Prisma.ProductWhereInput {
  if (values.length <= MAX_SQL_IN_VALUES) return { [field]: { in: values } };
  const or: Prisma.ProductWhereInput[] = [];
  for (let index = 0; index < values.length; index += MAX_SQL_IN_VALUES) {
    or.push({ [field]: { in: values.slice(index, index + MAX_SQL_IN_VALUES) } });
  }
  return { OR: or };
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
    const terms = vocabulary?.fields.host;
    and.push(terms ? vocabularyCondition('host', terms) : { host: { in: expandHostQueryTokens(hosts) } });
  }
  if (excludeKey !== 'application' && applications.length) {
    const terms = vocabulary?.fields.applications;
    and.push(terms ? vocabularyCondition('applications', terms) : fallbackApplicationsWhere(applications));
  }
  if (excludeKey !== 'species' && species.length) {
    const reactivity = vocabulary?.fields.reactivity;
    const legacySpecies = vocabulary?.fields.speciesReactivity;
    and.push(reactivity && legacySpecies ? { OR: [
      vocabularyCondition('reactivity', reactivity),
      vocabularyCondition('speciesReactivity', legacySpecies),
    ] } : fallbackSpeciesWhere(species));
  }
  if (excludeKey !== 'type' && types.length) and.push({ OR: types.map(productTypeWhere) });
  if (excludeKey !== 'storageTemp' && storage.length) {
    const terms = vocabulary?.fields.storageTemp;
    and.push(terms ? vocabularyCondition('storageTemp', terms) : {
      storageTemp: { in: normalizeSearchList(storage.flatMap((value) => STORAGE_TEMP_QUERY_VALUES[value])) },
    });
  }
  if (excludeKey !== 'purity' && purities.length) {
    const terms = vocabulary?.fields.purity;
    and.push(terms ? vocabularyCondition('purity', terms) : { purity: { in: purities } });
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
): Promise<FacetVocabulary> {
  const hosts = new Set(getSelectedFacetValues(params, 'host').map((value) => value.toLowerCase()));
  const applications = new Set(getSelectedFacetValues(params, 'application').map((value) => value.toLowerCase()));
  const species = new Set(getSelectedFacetValues(params, 'species').map((value) => value.toLowerCase()));
  const storage = new Set(getSelectedFacetValues(params, 'storageTemp'));
  const purities = getSelectedFacetValues(params, 'purity');
  const matchers: Array<[VocabularyField, (value: string) => boolean]> = [];
  if (hosts.size) matchers.push(['host', (value) => hosts.has((normalizeHostToken(value) ?? '').toLowerCase())]);
  if (applications.size) {
    matchers.push([
      'applications',
      (value) => splitApplicationValues(safeParseStringArray(value)).some((token) => applications.has(token.toLowerCase())),
    ]);
  }
  const matchesSpecies = (values: string[]) => values.some((value) => species.has(value.toLowerCase()));
  if (species.size) {
    matchers.push(
      ['reactivity', (value) => matchesSpecies(splitSpeciesValues(safeParseStringArray(value)))],
      ['speciesReactivity', (value) => matchesSpecies(splitSpeciesValues(value))],
    );
  }
  if (storage.size) matchers.push(['storageTemp', (value) => storage.has(normalizeStorageTempBucket(value) ?? '')]);
  if (purities.length) matchers.push(['purity', (value) => purities.some((filter) => matchesPurityFilter(value, filter))]);
  const attributes = new Map(Object.entries(params.attributes ?? {}).flatMap(([key, values]) => {
    const selected = normalizeSearchList(values.map(normalizeAttributeFacetValue));
    return selected.length ? [[key, new Set(selected)] as const] : [];
  }));
  const where = buildProductSearchWhere({
    keyword: params.keyword,
    target: params.target,
    catalogNumbers: params.catalogNumbers,
    category: retainCategory ? params.category : undefined,
    subcategory: retainCategory ? params.subcategory : undefined,
  }, scope);

  const [fieldEntries, attributeRows] = await Promise.all([
    Promise.all(matchers.map(async ([field, matches]) => {
      const rows = await prisma.product.groupBy({ by: [field], where });
      return [
        field,
        [...new Set(rows.map((row) => row[field]))].filter((value): value is string => typeof value === 'string' && matches(value)),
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
          select: { brand: true, catalogNumber: true, spec: true, price: true },
          orderBy: { catalogNumber: 'asc' },
        })
      : Promise.resolve([]),
    deduplicated.length
      ? prisma.productVariant.findMany({
          where: { productId: { in: deduplicated.map((row) => row.id) } },
          select: { id: true, productId: true, catalogNumber: true, spec: true, price: true },
          orderBy: [{ price: 'asc' }, { catalogNumber: 'asc' }],
        })
      : Promise.resolve([]),
  ]);

  const packageByProductId = new Map<string, ProductSearchVariant[]>();
  for (const variant of packageVariants) {
    const list = packageByProductId.get(variant.productId) ?? [];
    list.push({
      id: variant.id,
      catalogNumber: variant.catalogNumber,
      spec: variant.spec,
      price: variant.price,
    });
    packageByProductId.set(variant.productId, list);
  }

  return deduplicated.map((row) => {
    const packageList = packageByProductId.get(row.id) ?? [];
    if (packageList.length > 0) {
      const merged = mergeProductPackageOptions(row, packageList);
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
        ? { variants: matching.map(({ catalogNumber, spec, price }) => ({ catalogNumber, spec, price })) }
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
    const cacheKey = scope === 'storefront' && isRedisEphemeralStoreConfigured()
      ? `product-search:v2:${createHash('sha256').update(JSON.stringify({ ...params, page, limit })).digest('hex')}`
      : null;
    if (cacheKey) {
      try {
        const cached = await getEphemeralStore().get(cacheKey);
        if (cached) return JSON.parse(cached) as ProductSearchResult<ProductSearchItem>;
      } catch (error) {
        console.error('[product search cache read]', error);
      }
    }
    const vocabulary = await prepareProductFacetVocabulary(params, scope);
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

    const [rows, total] = await Promise.all([
      prisma.product.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: searchOrder(params.sort), select: PRODUCT_LIST_SELECT }),
      prisma.product.count({ where }),
    ]);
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
