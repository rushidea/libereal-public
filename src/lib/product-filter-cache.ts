import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { unstable_cache, revalidateTag } from 'next/cache';
import { getBrandInfo, resolveDbBrandName } from '@/data/brands';
import { productCategories } from '@/data/categories';
import {
  aggregateAliasedSubcategoryCounts,
  canonicalizeCategoryName,
  getCategoryQueryValues,
} from '@/data/category-aliases';
import {
  brandDisablesSubBrands,
  buildSubBrandWhere,
  FISHER_BIOREAGENTS_SUB_BRAND,
  isAllowedSubBrand,
  mergeBrandSubBrands,
  normalizeSubBrandName,
} from '@/lib/brand-sub-brands';
import { getEphemeralStore, isRedisEphemeralStoreConfigured } from '@/lib/ephemeral-store';
import { prisma } from '@/lib/prisma';
import {
  APPLICATION_PARENT_CHILDREN,
  AVAILABILITY_FACET_OPTIONS,
  FACET_PROFILES,
  formatPurityLabel,
  formatSpeciesLabel,
  getFacetGroupDefinitions,
  isPercentagePurityFilter,
  matchesPurityPercentage,
  normalizeApplicationToken,
  normalizeAttributeFacetValue,
  normalizeHostToken,
  normalizePurityToken,
  normalizeStorageTempBucket,
  parsePurityPercentage,
  PURITY_THRESHOLD_OPTIONS,
  resolveFacetProfile,
  safeParseStringArray,
  splitApplicationValues,
  splitSpeciesValues,
  type FacetFilterKey,
  type FacetGroup,
  type FacetOption,
  type ResolvedFacetContext,
} from '@/lib/product-facet-profiles';
import {
  buildProductSearchWhere,
  buildProductSearchWhereExcluding,
  NAMED_COMPOUND_TYPES,
  OTHER_COMPOUND_TYPE,
  prepareProductFacetVocabulary,
  resolveStorefrontSearchPlan,
} from '@/lib/product-search';
import { buildProductSearchQuery, getSelectedFacetValues, type ProductSearchParams } from '@/lib/product-search-contract';
import { getStorefrontProductWhere } from '@/lib/product-visibility';

export function isValidHostSpecies(host: string): boolean {
  return normalizeHostToken(host) !== null;
}

export function isValidApplication(application: string): boolean {
  return normalizeApplicationToken(application) !== null;
}

export function isValidReactivity(reactivity: string): boolean {
  const value = reactivity.trim();
  return value.length >= 2 && !/折/.test(value) && (/^[A-Za-z]/.test(value) || /[\u4e00-\u9fff]/.test(value));
}

type LegacyFilterData = {
  brands: string[];
  categories: string[];
  hosts: string[];
  applications: string[];
  reactivities: string[];
  speciesReactivities: string[];
  types: string[];
  brandCounts: Record<string, number>;
  brandSubBrands: Record<string, { name: string; count: number }[]>;
  subCounts: Record<string, number>;
};

export interface FilterData extends LegacyFilterData {
  resolvedContext: ResolvedFacetContext;
  facets: FacetGroup[];
}

function applicationValues(raw: string): string[] {
  return splitApplicationValues(safeParseStringArray(raw));
}

const APPLICATION_CHILD_TO_PARENTS = new Map<string, string[]>();
for (const [parent, children] of Object.entries(APPLICATION_PARENT_CHILDREN)) {
  for (const child of children) {
    const key = child.toLowerCase();
    const parents = APPLICATION_CHILD_TO_PARENTS.get(key) ?? [];
    parents.push(parent);
    APPLICATION_CHILD_TO_PARENTS.set(key, parents);
  }
}

function applicationFacetValues(raw: string): string[] {
  const parsed = applicationValues(raw);
  const deduped = new Map<string, string>();
  const add = (token: string) => {
    const key = token.toLowerCase();
    if (!deduped.has(key)) deduped.set(key, token);
  };
  for (const token of parsed) {
    add(token);
    const parents = APPLICATION_CHILD_TO_PARENTS.get(token.toLowerCase());
    if (parents) {
      for (const parent of parents) add(parent);
    }
  }
  return [...deduped.values()];
}

async function buildLegacyFilterData(category?: string, subcategory?: string, canViewLoginOnly = false): Promise<LegacyFilterData> {
  const storefrontWhere = getStorefrontProductWhere(canViewLoginOnly);
  const where = buildProductSearchWhere({ category, subcategory }, 'storefront', undefined, undefined, canViewLoginOnly);
  const [brands, categories, hosts, productLists, subRows, species, types] = await Promise.all([
    prisma.product.groupBy({ by: ['brand', 'subBrand'], _count: { _all: true }, where: { ...where, brand: { not: '' } } }),
    prisma.product.groupBy({ by: ['category'], where: { ...storefrontWhere, category: { not: null } } }),
    prisma.product.groupBy({ by: ['host'], where }),
    prisma.product.groupBy({ by: ['applications', 'reactivity'], where }),
    category ? prisma.product.groupBy({
      by: ['subcategory'],
      _count: { _all: true },
      where: {
        ...storefrontWhere,
        category: (() => {
          const values = getCategoryQueryValues(category);
          return values.length === 1 ? values[0] : { in: values };
        })(),
        subcategory: { not: null },
      },
    }) : [],
    prisma.product.groupBy({ by: ['speciesReactivity'], where }),
    prisma.product.groupBy({ by: ['type'], where }),
  ]);

  const brandCounts = new Map<string, number>();
  const brandSubBrands = new Map<string, { name: string; count: number }[]>();
  for (const { brand, subBrand, _count } of brands) {
    brandCounts.set(brand, (brandCounts.get(brand) ?? 0) + _count._all);
    if (subBrand) {
      const existing = brandSubBrands.get(brand) ?? [];
      existing.push({ name: subBrand, count: _count._all });
      brandSubBrands.set(brand, existing);
    }
  }
  const subCounts = category
    ? aggregateAliasedSubcategoryCounts(Object.fromEntries(subRows.flatMap(({ subcategory, _count }) =>
      subcategory ? [[subcategory, _count._all]] : [],
    )))
    : {};

  const asSortedValues = (values: Array<string | null>) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
  return {
    brands: asSortedValues([...brandCounts.keys()]),
    categories: asSortedValues(categories.map((row) => (row.category ? canonicalizeCategoryName(row.category) : null))),
    hosts: asSortedValues(hosts.map((row) => (row.host ? normalizeHostToken(row.host) : null))),
    applications: asSortedValues(productLists.flatMap((row) => applicationFacetValues(row.applications))),
    reactivities: asSortedValues(productLists.flatMap((row) =>
      safeParseStringArray(row.reactivity).flatMap((value) => value.split(',').map((token) => token.trim())),
    )).filter(isValidReactivity),
    speciesReactivities: asSortedValues(species.map((row) => row.speciesReactivity)),
    types: asSortedValues(types.map((row) => row.type)),
    brandCounts: Object.fromEntries(brandCounts),
    brandSubBrands: Object.fromEntries([...brandSubBrands].map(([brand, entries]) => {
      if (brandDisablesSubBrands(brand)) return [brand, []];
      const filtered = entries.filter(({ name }) => isAllowedSubBrand(brand, name));
      return [
        brand,
        getBrandInfo(brand)?.subBrands?.length
          ? mergeBrandSubBrands(brand, filtered)
          : filtered.sort((a, b) => b.count - a.count),
      ];
    })),
    subCounts,
  };
}

type ScalarFacetKey = Exclude<FacetFilterKey, `attr.${string}`>;
const scalarFields: Record<ScalarFacetKey, Prisma.ProductScalarFieldEnum[]> = {
  category: ['category'],
  type: ['type', 'name'],
  host: ['host'],
  application: ['applications'],
  species: ['reactivity', 'speciesReactivity'],
  storageTemp: ['storageTemp'],
  purity: ['purity'],
  brand: ['brand'],
  subBrand: ['subBrand'],
  inStock: ['inStock', 'stockQuantity'],
  promotion: ['promotion'],
};

async function groupScalarFacets(keys: ScalarFacetKey[], where: Prisma.ProductWhereInput) {
  if (!keys.length) return [];
  return prisma.product.groupBy({
    by: [...new Set(keys.flatMap((key) => scalarFields[key]))],
    where,
    _count: { _all: true },
  });
}

type ScalarRows = Awaited<ReturnType<typeof groupScalarFacets>>;
type Counts = Map<string, Omit<FacetOption, 'selected'>>;

const labelOrder = new Intl.Collator('zh-CN');
function sortOptions(options: FacetOption[]): FacetOption[] {
  return options.sort((a, b) => b.count - a.count || labelOrder.compare(a.label, b.label) || a.value.localeCompare(b.value));
}

function countOption(counts: Counts, value: string, count: number, label = value, key = value) {
  const existing = counts.get(key);
  if (existing) existing.count += count;
  else counts.set(key, { value, label, count });
}

function facetLabel(key: FacetFilterKey, value: string): string {
  if (key === 'species') return formatSpeciesLabel(value);
  if (key === 'purity') return formatPurityLabel(value);
  if (key === 'inStock' || key === 'promotion') return AVAILABILITY_FACET_OPTIONS[key];
  return value;
}

function optionKey(key: FacetFilterKey, value: string): string {
  return key === 'species' || key === 'application' || key === 'host' || key === 'purity' ? value.toLowerCase() : value;
}

function finishOptions(counts: Counts, key: FacetFilterKey, selected: string[]): FacetOption[] {
  const active = new Set(selected.map((value) => optionKey(key, value)));
  for (const value of selected) {
    const normalized = optionKey(key, value);
    if (!counts.has(normalized)) countOption(counts, value, 0, facetLabel(key, value), normalized);
  }
  return sortOptions([...counts].map(([value, option]) => ({ ...option, selected: active.has(value) }))
    .filter((option) => option.count > 0 || option.selected));
}

function sqliteFold(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

// Prisma's SQLite contains filter uses LIKE with surrounding wildcards. Match
// the same pattern on projected rows without a separate count query per option.
function sqliteContainsMatcher(value: string): (folded: string) => boolean {
  const needle = sqliteFold(value);
  if (!/[%_]/.test(needle)) return (folded) => folded.includes(needle);
  const pattern = [...`%${needle}%`];
  return (folded) => {
    const characters = [...folded];
    let character = 0;
    let token = 0;
    let wildcard = -1;
    let lastMatch = 0;
    while (character < characters.length) {
      if (pattern[token] === '%') {
        wildcard = token++;
        lastMatch = character;
      } else if (pattern[token] === '_' || pattern[token] === characters[character]) {
        token++;
        character++;
      } else if (wildcard >= 0) {
        token = wildcard + 1;
        character = ++lastMatch;
      } else {
        return false;
      }
    }
    while (pattern[token] === '%') token++;
    return token === pattern.length;
  };
}

function getTaxonomyTypes(context: ResolvedFacetContext): string[] {
  const subcategories = productCategories.find((category) => category.name === context.category)?.sub ?? [];
  if (context.subcategory) return subcategories.find(({ name }) => name === context.subcategory)?.child ?? [];
  return context.category === 'ELISA试剂盒' ? subcategories.flatMap(({ child }) => child ?? []) : [];
}

function countTextOptions(rows: ScalarRows, selected: string[], context: ResolvedFacetContext): Counts {
  const candidates = new Set([
    ...selected,
    ...getTaxonomyTypes(context),
    ...rows.flatMap(({ type }) => type?.trim() ? [type.trim()] : []),
  ]);
  const counts: Counts = new Map();
  const matchers = [...candidates].map((value) => ({ value, matches: sqliteContainsMatcher(value) }));
  for (const row of rows) {
    const raw = sqliteFold(row.name);
    for (const { value, matches: contains } of matchers) {
      const matches = value === OTHER_COMPOUND_TYPE
        ? !NAMED_COMPOUND_TYPES.some((type) => row.type === type || raw.includes(type))
        : row.type === value || contains(raw);
      if (matches) countOption(counts, value, row._count._all);
    }
  }
  return counts;
}

function countPurityOptions(rows: ScalarRows, selected: string[]): FacetOption[] {
  const customSelected = selected.filter(
    (value) => isPercentagePurityFilter(value) && !PURITY_THRESHOLD_OPTIONS.some((preset) => preset === value),
  );
  const percentageCandidates = [...new Set<string>([...PURITY_THRESHOLD_OPTIONS, ...customSelected])];
  const presetCounts = new Map<string, number>();
  const textCounts: Counts = new Map();

  for (const row of rows) {
    if (!row.purity) continue;
    const percent = parsePurityPercentage(row.purity);
    if (percent !== null) {
      for (const candidate of percentageCandidates) {
        if (matchesPurityPercentage(percent, candidate)) {
          presetCounts.set(candidate, (presetCounts.get(candidate) ?? 0) + row._count._all);
        }
      }
      continue;
    }
    const text = normalizePurityToken(row.purity);
    if (text) countOption(textCounts, text, row._count._all, facetLabel('purity', text), optionKey('purity', text));
  }

  const active = new Set(selected.map((value) => optionKey('purity', value)));
  const thresholdOptions: FacetOption[] = PURITY_THRESHOLD_OPTIONS.flatMap((value) => {
    const count = presetCounts.get(value) ?? 0;
    const isSelected = active.has(optionKey('purity', value));
    return count > 0 || isSelected
      ? [{ value, label: facetLabel('purity', value), count, selected: isSelected }]
      : [];
  });
  const customPercentOptions: FacetOption[] = customSelected.map((value) => ({
    value,
    label: facetLabel('purity', value),
    count: presetCounts.get(value) ?? 0,
    selected: true,
  }));
  const textOptions = finishOptions(textCounts, 'purity', selected.filter((value) => !isPercentagePurityFilter(value)));
  return [...thresholdOptions, ...customPercentOptions, ...textOptions];
}

function countScalarOptions(key: ScalarFacetKey, rows: ScalarRows, selected: string[], context: ResolvedFacetContext): FacetOption[] {
  if (key === 'type') return finishOptions(countTextOptions(rows, selected, context), key, selected);
  if (key === 'purity') return countPurityOptions(rows, selected);

  const counts: Counts = new Map();
  for (const row of rows) {
    if (key === 'species' || key === 'application') {
      const values = key === 'species'
        ? splitSpeciesValues([...safeParseStringArray(row.reactivity), row.speciesReactivity ?? ''])
        : applicationFacetValues(row.applications);
      const tokens = new Map(values.map((value) => [optionKey(key, value), value]));
      for (const [normalized, value] of tokens) countOption(counts, value, row._count._all, facetLabel(key, value), normalized);
      continue;
    }
    let value: string | null;
    switch (key) {
      case 'category': value = row.category ? canonicalizeCategoryName(row.category) : null; break;
      case 'host': value = row.host ? normalizeHostToken(row.host) : null; break;
      case 'storageTemp': value = row.storageTemp ? normalizeStorageTempBucket(row.storageTemp) : null; break;
      case 'inStock': value = row.inStock && row.stockQuantity !== 0 ? key : null; break;
      case 'promotion': value = row.promotion ? key : null; break;
      case 'brand': value = resolveDbBrandName(row.brand); break;
      case 'subBrand': value = row.subBrand ? normalizeSubBrandName(row.subBrand) : null; break;
      default: value = row[key]; break;
    }
    if (value) countOption(counts, value, row._count._all, facetLabel(key, value), optionKey(key, value));
  }
  return finishOptions(counts, key, selected);
}

const isValidAttributeOptionLabel = (label: string) =>
  label.length <= 48
  && !/^(?:n\.?t\.?|n\/a|na|none|null|unknown|not\s+tested|untested|未知|未注明|不适用|无)$/iu.test(label);

async function getAttributeOptions(keys: string[], where: Prisma.ProductWhereInput, params: ProductSearchParams) {
  const options = new Map<string, FacetOption[]>();
  if (!keys.length) return options;
  const rows = await prisma.productAttribute.groupBy({
    by: ['productId', 'key', 'value', 'normalizedValue'],
    where: { key: { in: keys }, product: where },
  });
  type AttributeCount = { label: string; fromNormalized: boolean; products: Set<string> };
  const countsByKey = new Map(keys.map((key) => [key, new Map<string, AttributeCount>()]));
  for (const key of keys) {
    const counts = countsByKey.get(key)!;
    for (const value of getSelectedFacetValues(params, `attr.${key}`)) {
      counts.set(value, { label: value, fromNormalized: false, products: new Set() });
    }
  }
  for (const row of rows) {
    const normalizedLabel = row.normalizedValue?.trim();
    const rawLabel = row.value.trim();
    const displayLabel = normalizedLabel || rawLabel;
    if (!displayLabel || !isValidAttributeOptionLabel(displayLabel)) continue;
    const value = normalizeAttributeFacetValue(displayLabel);
    if (!value) continue;
    const fromNormalized = Boolean(normalizedLabel);
    const counts = countsByKey.get(row.key)!;
    const existing = counts.get(value);
    if (!existing) {
      counts.set(value, { label: displayLabel, fromNormalized, products: new Set() });
    } else if (fromNormalized === existing.fromNormalized
      ? existing.label === value || labelOrder.compare(displayLabel, existing.label) < 0
      : fromNormalized) {
      existing.label = displayLabel;
      existing.fromNormalized = fromNormalized;
    }
  }
  for (const row of rows) {
    const counts = countsByKey.get(row.key)!;
    // Match the same two indexed alternatives as the search predicate.
    counts.get(normalizeAttributeFacetValue(row.normalizedValue ?? ''))?.products.add(row.productId);
    counts.get(normalizeAttributeFacetValue(row.value))?.products.add(row.productId);
  }
  for (const [key, entries] of countsByKey) {
    const counts: Counts = new Map();
    for (const [value, { label, products }] of entries) countOption(counts, value, products.size, label);
    options.set(key, finishOptions(counts, `attr.${key}`, getSelectedFacetValues(params, `attr.${key}`)));
  }
  return options;
}

async function getSubBrandOptions(
  rows: ScalarRows,
  brand: string,
  selected: string[],
  where: Prisma.ProductWhereInput,
  context: ResolvedFacetContext,
): Promise<FacetOption[]> {
  if (brandDisablesSubBrands(brand)) return [];
  const options = countScalarOptions('subBrand', rows, selected, context)
    .filter(({ value }) => isAllowedSubBrand(brand, value));
  const special = options.find(({ value }) => value === FISHER_BIOREAGENTS_SUB_BRAND);
  if (!special && !getBrandInfo(brand)?.subBrands?.some(({ name }) => name === FISHER_BIOREAGENTS_SUB_BRAND)) return options;
  const count = await prisma.product.count({
    where: { AND: [where, buildSubBrandWhere(FISHER_BIOREAGENTS_SUB_BRAND) as Prisma.ProductWhereInput] },
  });
  if (special) special.count = count;
  else if (count) options.push({ value: FISHER_BIOREAGENTS_SUB_BRAND, label: FISHER_BIOREAGENTS_SUB_BRAND, count, selected: false });
  return sortOptions(options);
}

async function buildFacetData(
  params: ProductSearchParams,
  canViewLoginOnly = false,
): Promise<Pick<FilterData, 'resolvedContext' | 'facets'>> {
  const explicit = params.category || params.subcategory ? resolveFacetProfile(params) : undefined;
  const categoryGroup = !explicit || FACET_PROFILES[explicit.profileKey].dimensions.some(({ kind }) => kind === 'category');
  const searchPlan = params.keyword?.trim()
    ? await resolveStorefrontSearchPlan(params, 'storefront', undefined, canViewLoginOnly)
    : undefined;
  const keywordOverride = searchPlan
    ? {
      tokens: searchPlan.tokens,
      tokenCombine: searchPlan.tokenCombine,
      includeLongText: searchPlan.includeLongText,
      strictCdBoundary: searchPlan.strictCdBoundary,
      ...(searchPlan.forcedProductIds?.length ? { forcedProductIds: searchPlan.forcedProductIds } : {}),
    }
    : undefined;
  const vocabulary = await prepareProductFacetVocabulary(params, 'storefront', !categoryGroup, false, keywordOverride, canViewLoginOnly);
  const fullWhere = buildProductSearchWhere(params, 'storefront', vocabulary, keywordOverride, canViewLoginOnly);
  const excluding = (key: FacetFilterKey) => buildProductSearchWhereExcluding(params, key, 'storefront', vocabulary, keywordOverride, canViewLoginOnly);

  const categoryRows = explicit ? undefined : await groupScalarFacets(['category'], excluding('category'));
  const resolvedContext = explicit ?? resolveFacetProfile({
    categoryDistribution: categoryRows?.map(({ category, _count }) => ({ category, count: _count._all })),
  });
  const definitions = getFacetGroupDefinitions(FACET_PROFILES[resolvedContext.profileKey]);
  const templateKeys = new Set(definitions.map(({ key }) => key));
  const carriedDefinitions = new Map<FacetGroup['key'], Omit<FacetGroup, 'options'>>();
  if (!explicit) {
    for (const profile of Object.values(FACET_PROFILES)) {
      for (const definition of getFacetGroupDefinitions(profile)) {
        const { key } = definition;
        if (key === 'availability' || templateKeys.has(key) || carriedDefinitions.has(key) || !getSelectedFacetValues(params, key).length) continue;
        const label = key === 'type' ? '细分类型' : key === 'species' ? '适用种属' : definition.label;
        carriedDefinitions.set(key, { ...definition, label });
      }
    }
  }
  const allDefinitions = [...definitions, ...carriedDefinitions.values()];
  const selectedBrands = [...new Set(getSelectedFacetValues(params, 'brand').map(resolveDbBrandName))];
  const showSubBrandFacet = selectedBrands.length === 1 && !brandDisablesSubBrands(selectedBrands[0]);
  const activeSubBrand = params.subBrand ? [normalizeSubBrandName(params.subBrand)] : [];
  const selected = (key: ScalarFacetKey) => key === 'brand' ? selectedBrands
    : key === 'subBrand' ? activeSubBrand : getSelectedFacetValues(params, key);

  const scalarKeys = allDefinitions.flatMap(({ key, kind }): ScalarFacetKey[] => {
    if (kind === 'attribute') return [];
    if (kind === 'availability') return ['inStock', 'promotion'];
    if (key === 'brand' && showSubBrandFacet) return ['brand', 'subBrand'];
    if (key === 'category' && categoryRows) return [];
    return [key as ScalarFacetKey];
  });
  const excludedScalars = new Set(scalarKeys.filter((key) => selected(key).length || (key === 'brand' && activeSubBrand.length)));
  const baseScalars = scalarKeys.filter((key) => !excludedScalars.has(key));
  const attributeKeys = allDefinitions.flatMap(({ key, kind }) => kind === 'attribute' ? [key.slice('attr.'.length)] : []);
  const baseAttributes = attributeKeys.filter((key) => !getSelectedFacetValues(params, `attr.${key}`).length);
  const excludedAttributes = attributeKeys.filter((key) => !baseAttributes.includes(key));
  const subBrandWhere = activeSubBrand.length ? excluding('subBrand') : fullWhere;
  const [baseRows, scalarOverrides, baseAttributeOptions, attributeOverrides] = await Promise.all([
    groupScalarFacets(baseScalars, fullWhere),
    Promise.all([...excludedScalars].map(async (key) => [key, await groupScalarFacets([key], excluding(key))] as const)),
    getAttributeOptions(baseAttributes, fullWhere, params),
    Promise.all(excludedAttributes.map((key) => getAttributeOptions([key], excluding(`attr.${key}`), params))),
  ]);
  const scalarRows = new Map(scalarOverrides);
  if (categoryRows) scalarRows.set('category', categoryRows);
  const attributeOptions = new Map([...baseAttributeOptions, ...attributeOverrides.flatMap((options) => [...options])]);

  const subBrandOptions = showSubBrandFacet
    ? await getSubBrandOptions(scalarRows.get('subBrand') ?? baseRows, selectedBrands[0], activeSubBrand, subBrandWhere, resolvedContext)
    : [];

  const scalarOptions = (key: ScalarFacetKey) =>
    countScalarOptions(key, scalarRows.get(key) ?? baseRows, selected(key), resolvedContext);
  const facets: FacetGroup[] = [];
  for (const definition of allDefinitions) {
    const { key, kind } = definition;
    let options: FacetOption[];
    if (key === 'availability') {
      options = sortOptions([...scalarOptions('inStock'), ...scalarOptions('promotion')]);
    } else if (kind === 'attribute') {
      options = attributeOptions.get(key.slice('attr.'.length)) ?? [];
    } else {
      options = scalarOptions(key as ScalarFacetKey);
      if (key === 'brand' && subBrandOptions.length) {
        options = options.map((option) => option.selected ? { ...option, subOptions: subBrandOptions } : option);
      }
    }
    if (carriedDefinitions.has(key)) options = options.filter(({ selected }) => selected);
    if (kind === 'category' || kind === 'brand' || options.length >= 2 || options.some(({ selected }) => selected)) {
      facets.push({ ...definition, options });
    }
  }
  return { resolvedContext, facets };
}

const CACHE_VERSION = 'product-filters-v15-login-only';
const FILTER_TTL_MS = 30_000;

async function cachedLegacyFilters(category?: string, subcategory?: string, canViewLoginOnly = false) {
  const visibilityScope = canViewLoginOnly ? 'member' : 'guest';
  try {
    return await unstable_cache(
      () => buildLegacyFilterData(category, subcategory, canViewLoginOnly),
      [CACHE_VERSION, visibilityScope, 'legacy', category ?? '', subcategory ?? ''],
      { revalidate: 3600, tags: ['product-filters'] },
    )();
  } catch (error) {
    console.error('[product filters legacy cache]', error);
    return buildLegacyFilterData(category, subcategory, canViewLoginOnly);
  }
}

export async function buildDynamicFilterData(
  params: ProductSearchParams,
  options: { canViewLoginOnly?: boolean } = {},
): Promise<FilterData> {
  const canViewLoginOnly = Boolean(options.canViewLoginOnly);
  const [legacy, facets] = await Promise.all([
    cachedLegacyFilters(params.category, params.subcategory, canViewLoginOnly),
    buildFacetData(params, canViewLoginOnly),
  ]);
  return { ...legacy, ...facets };
}

export async function fetchProductFiltersCached(
  category?: string,
  sub?: string,
  options: { canViewLoginOnly?: boolean } = {},
): Promise<FilterData> {
  const canViewLoginOnly = Boolean(options.canViewLoginOnly);
  const visibilityScope = canViewLoginOnly ? 'member' : 'guest';
  const build = () => buildFacetData({ category, subcategory: sub }, canViewLoginOnly);
  const cached = async () => {
    try {
      return await unstable_cache(build, [CACHE_VERSION, visibilityScope, category ?? '', sub ?? ''], {
        revalidate: FILTER_TTL_MS / 1000,
        tags: ['product-filters'],
      })();
    } catch (error) {
      console.error('[product filters cache]', error);
      return build();
    }
  };
  const [legacy, facets] = await Promise.all([cachedLegacyFilters(category, sub, canViewLoginOnly), cached()]);
  return { ...legacy, ...facets };
}

export async function fetchDynamicProductFilters(
  params: ProductSearchParams,
  options: { canViewLoginOnly?: boolean } = {},
): Promise<FilterData> {
  const canViewLoginOnly = Boolean(options.canViewLoginOnly);
  const visibilityScope = canViewLoginOnly ? 'member' : 'guest';
  const query = buildProductSearchQuery({ ...params, sort: undefined, page: undefined, limit: undefined });
  if ([...query.keys()].every((key) => key === 'category' || key === 'sub')) {
    return fetchProductFiltersCached(params.category, params.subcategory, { canViewLoginOnly });
  }
  if (!isRedisEphemeralStoreConfigured()) return buildDynamicFilterData(params, { canViewLoginOnly });

  query.sort();
  const cacheKey = `${CACHE_VERSION}:${visibilityScope}:dynamic:${createHash('sha256').update(query.toString()).digest('hex')}`;
  try {
    const cached = await getEphemeralStore().get(cacheKey);
    if (cached) {
      const value = JSON.parse(cached) as FilterData | null;
      if (value?.resolvedContext && Array.isArray(value.facets) && Array.isArray(value.brands)) return value;
    }
  } catch (error) {
    console.error('[product filters dynamic cache read]', error);
  }
  const result = await buildDynamicFilterData(params, { canViewLoginOnly });
  try {
    await getEphemeralStore().set(cacheKey, JSON.stringify(result), FILTER_TTL_MS);
  } catch (error) {
    console.error('[product filters dynamic cache write]', error);
  }
  return result;
}

export function invalidateProductFilters(): void {
  revalidateTag('product-filters', { expire: 0 });
}
