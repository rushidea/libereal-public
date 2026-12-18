import { canonicalizeCategoryName } from '@/data/category-aliases';
import {
  normalizeAttributeFacetValue,
  normalizeHostToken,
  normalizePurityFilterToken,
  normalizeStorageTempBucket,
  splitApplicationValues,
  splitSpeciesValues,
  type FacetFilterKey,
} from '@/lib/product-facet-profiles';

export type ProductSearchSort = 'relevance' | 'price-low' | 'price-high' | 'name' | 'newest';

export interface ProductSearchParams {
  keyword?: string;
  brands?: string[];
  category?: string;
  subcategory?: string;
  subBrand?: string;
  target?: string;
  applications?: string[];
  catalogNumbers?: string[];
  hosts?: string[];
  reactivities?: string[];
  speciesReactivities?: string[];
  productType?: string;
  productTypes?: string[];
  storageTemps?: string[];
  purities?: string[];
  inStockOnly?: boolean;
  attributes?: Record<string, string[]>;
  promotion?: boolean;
  sort?: ProductSearchSort;
  page?: number;
  limit?: number;
}

export interface ProductSearchPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ProductSearchCorrection {
  from: string;
  to: string;
}

export interface ProductSearchMeta {
  originalQuery: string;
  effectiveQuery?: string;
  correctedFrom?: string;
  corrections?: ProductSearchCorrection[];
  matchMode: 'exact' | 'corrected' | 'relaxed';
  matchedTerms?: string[];
  droppedTerms?: string[];
  suggestions?: string[];
}

export interface ProductSearchResponse<T> {
  products: T[];
  pagination: ProductSearchPagination;
  searchMeta?: ProductSearchMeta;
}

export function normalizeSearchList(values: readonly string[] | undefined): string[] {
  return [...new Set(values?.map((value) => value.trim()).filter(Boolean))];
}

function setList(query: URLSearchParams, key: string, values: readonly string[] | undefined) {
  const serialized = serializeProductSearchList(normalizeSearchList(values));
  if (serialized) query.set(key, serialized);
}

export function serializeProductSearchList(values: readonly string[]): string {
  return values.map((value) => /[,"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value).join(',');
}

function parseProductSearchList(value: string): string[] {
  if (!value.includes('"')) return value.split(',');
  const quotedField = /"((?:[^"]|"")*)"(?=,|$)/y;
  const fields: string[] = [];
  let offset = 0;
  while (offset < value.length) {
    quotedField.lastIndex = offset;
    const match = quotedField.exec(value);
    if (match) {
      fields.push(match[1].replaceAll('""', '"'));
      offset = quotedField.lastIndex + 1;
    } else {
      const comma = value.indexOf(',', offset);
      if (comma === -1) {
        fields.push(value.slice(offset));
        break;
      }
      fields.push(value.slice(offset, comma));
      offset = comma + 1;
    }
  }
  return fields;
}

export function getSelectedFacetValues(params: ProductSearchParams, key: FacetFilterKey): string[] {
  if (key.startsWith('attr.')) {
    const attribute = key.slice('attr.'.length);
    const values = params.attributes && Object.hasOwn(params.attributes, attribute) ? params.attributes[attribute] : [];
    return normalizeSearchList(values.map(normalizeAttributeFacetValue));
  }
  switch (key) {
    case 'category': return normalizeSearchList([canonicalizeCategoryName(params.category ?? '')]);
    case 'type': return normalizeSearchList([...(params.productTypes ?? []), params.productType ?? '']);
    case 'host': return normalizeSearchList(params.hosts?.map((value) => normalizeHostToken(value) ?? ''));
    case 'application': return normalizeSearchList(splitApplicationValues(params.applications));
    case 'species': return splitSpeciesValues([...(params.speciesReactivities ?? []), ...(params.reactivities ?? [])]);
    case 'storageTemp': return normalizeSearchList(params.storageTemps?.map((value) => normalizeStorageTempBucket(value) ?? ''));
    case 'purity': return normalizeSearchList(params.purities?.map((value) => normalizePurityFilterToken(value) ?? ''));
    case 'brand': return normalizeSearchList(params.brands);
    case 'subBrand': return normalizeSearchList([params.subBrand ?? '']);
    case 'inStock': return params.inStockOnly ? ['inStock'] : [];
    case 'promotion': return params.promotion ? ['promotion'] : [];
    default: return [];
  }
}

export function buildProductSearchQuery(params: ProductSearchParams): URLSearchParams {
  const query = new URLSearchParams();
  if (params.keyword?.trim()) query.set('search', params.keyword.trim());
  setList(query, 'brand', params.brands);
  if (params.category?.trim()) query.set('category', params.category.trim());
  if (params.subcategory?.trim()) query.set('sub', params.subcategory.trim());
  if (params.subBrand?.trim()) query.set('subBrand', params.subBrand.trim());
  if (params.target?.trim()) query.set('target', params.target.trim());
  setList(query, 'application', getSelectedFacetValues(params, 'application'));
  setList(query, 'catalogNumber', params.catalogNumbers);
  setList(query, 'host', getSelectedFacetValues(params, 'host'));
  setList(query, 'species', getSelectedFacetValues(params, 'species'));
  setList(query, 'type', getSelectedFacetValues(params, 'type'));
  setList(query, 'storageTemp', getSelectedFacetValues(params, 'storageTemp'));
  setList(query, 'purity', getSelectedFacetValues(params, 'purity'));
  if (params.inStockOnly) query.set('inStock', 'true');
  for (const [key, values] of Object.entries(params.attributes ?? {})) {
    if (key.trim()) setList(query, `attr.${key}`, values);
  }
  if (params.promotion) query.set('promotion', 'true');
  if (params.sort && params.sort !== 'relevance') query.set('sort', params.sort);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  return query;
}

function readList(searchParams: URLSearchParams, ...keys: string[]): string[] {
  return normalizeSearchList(keys.flatMap((key) => searchParams.getAll(key).flatMap(parseProductSearchList)));
}

function readValue(searchParams: URLSearchParams, ...keys: string[]): string | undefined {
  return keys.map((key) => searchParams.get(key)?.trim()).find((value) => Boolean(value));
}

export function productSearchParamsFromUrl(searchParams: URLSearchParams): ProductSearchParams {
  const sort = searchParams.get('sort');
  const attributeParams = [...new Set(searchParams.keys())].flatMap((key) => {
    if (!key.startsWith('attr.') || !key.slice('attr.'.length).trim()) return [];
    const values = readList(searchParams, key);
    return values.length ? [[key.slice('attr.'.length), values] as const] : [];
  });
  const productTypes = readList(searchParams, 'type', 'productType');
  const rawCategory = readValue(searchParams, 'category', 'cat');
  const category = rawCategory ? canonicalizeCategoryName(rawCategory) : undefined;
  return {
    keyword: readValue(searchParams, 'search', 'q', 'keyword'),
    brands: readList(searchParams, 'brand'),
    category,
    subcategory: readValue(searchParams, 'sub'),
    subBrand: readValue(searchParams, 'subBrand'),
    target: readValue(searchParams, 'target'),
    applications: splitApplicationValues(readList(searchParams, 'application')),
    catalogNumbers: readList(searchParams, 'catalogNumber'),
    hosts: normalizeSearchList(readList(searchParams, 'host').map((value) => normalizeHostToken(value) ?? '')),
    speciesReactivities: splitSpeciesValues(readList(searchParams, 'species', 'reactivity')),
    productTypes,
    productType: productTypes.length === 1 ? productTypes[0] : undefined,
    storageTemps: getSelectedFacetValues({ storageTemps: readList(searchParams, 'storageTemp') }, 'storageTemp'),
    purities: getSelectedFacetValues({ purities: readList(searchParams, 'purity') }, 'purity'),
    inStockOnly: searchParams.get('inStock') === 'true',
    attributes: Object.fromEntries(attributeParams),
    promotion: searchParams.get('promotion') === 'true',
    sort: sort === 'price-low' || sort === 'price-high' || sort === 'name' || sort === 'newest' ? sort : 'relevance',
    page: Number(searchParams.get('page') || 1),
    limit: Number(searchParams.get('limit') || 12),
  };
}
