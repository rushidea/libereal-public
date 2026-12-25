'use client';

import { useState, useEffect, useMemo, useCallback, useRef, startTransition } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { useModalFocus } from '@/hooks/useModalFocus';
import { acquireSupportWidgetSuppression } from '@/lib/suppress-support-widget';

import { X, Package, SlidersHorizontal, GitCompare } from 'lucide-react';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import { useCart } from '@/context/CartContext';
import { useCompare } from '@/context/CompareContext';
import SiteFooter from '@/components/SiteFooter';

import QuickOrderModal from '@/components/QuickOrderModal';

import ProductCard from '@/components/ProductCard';
import ProductListGroup from '@/components/ProductListGroup';
import { deriveApplicationImageContext } from '@/lib/product-application-images';
import { ProductGridSkeleton } from '@/components/Skeleton';
import { groupProductsForListView } from '@/lib/product-list-groups';
import { buildProductCatalogBreadcrumbItems } from '@/lib/product-breadcrumbs';
import { productCategories } from '@/data/categories';
import { EmptyState, SegmentedControl } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { Product } from '@/types/Product';
import ProductFacetSidebar, { ProductFacetProfileHint } from '@/components/catalog/ProductFacetSidebar';
import { resolveDbBrandName } from '@/data/brands';
import { uniqueCanonicalSubcategory } from '@/data/category-aliases';
import { normalizeSubBrandName } from '@/lib/brand-sub-brands';
import type { FilterData } from '@/lib/product-filter-cache';
import {
  AVAILABILITY_FACET_OPTIONS,
  FACET_PROFILES,
  formatPurityLabel,
  formatSpeciesLabel,
  getAllowedFilterKeysForProfile,
  getFacetGroupDefinitions,
  isPercentagePurityFilter,
  PRODUCT_ATTRIBUTE_FACET_REGISTRY,
  resolveFacetProfile,
  type FacetFilterKey,
  type ProductAttributeFacetKey,
} from '@/lib/product-facet-profiles';
import {
  buildProductSearchQuery,
  getSelectedFacetValues,
  productSearchParamsFromUrl,
  serializeProductSearchList,
  type ProductSearchParams,
  type ProductSearchResponse,
} from '@/lib/product-search-contract';

const EMPTY_PRODUCTS: Product[] = [];


type SortOption = 'relevance' | 'price-low' | 'price-high' | 'name';
type ViewMode = 'list' | 'grid';
type ChipKey = Exclude<FacetFilterKey, 'category'> | 'target' | 'catalogNumber';
const DEFAULT_PAGE_SIZE = 12;
const VIEW_MODE_KEY = 'products-view-mode';
const FILTER_KEYS = ['type', 'host', 'application', 'species', 'storageTemp', 'purity', 'brand', 'subBrand', 'inStock', 'promotion'] as const;
const FACET_LABELS: Record<string, string> = {
  type: '细分类型',
  host: '宿主来源',
  application: '实验应用',
  species: '适用种属',
  storageTemp: '储存温度',
  purity: '纯度',
  brand: '品牌',
  subBrand: '子品牌',
  target: '靶点',
  catalogNumber: '货号',
};

function getAdaptivePageSize(width: number) {
  if (width < 640) return 8;
  if (width < 1024) return 12;
  if (width < 1440) return 16;
  return 20;
}

function setParam(params: URLSearchParams, key: string, value: string | undefined | null) {
  if (value) params.set(key, value);
  else params.delete(key);
}

function setListParam(params: URLSearchParams, key: string, values: readonly string[]) {
  setParam(params, key, serializeProductSearchList(values));
}

function editCatalogUrl(edit: (params: URLSearchParams) => void, push = false) {
  // Next synchronizes native history changes with useSearchParams. Reading the
  // live URL keeps consecutive toggles ordered even before React rerenders.
  const params = new URLSearchParams(window.location.search);
  const filters = productSearchParamsFromUrl(params);
  setParam(params, 'cat', filters.category);
  setParam(params, 'q', filters.keyword);
  setListParam(params, 'species', getSelectedFacetValues(filters, 'species'));
  setListParam(params, 'type', getSelectedFacetValues(filters, 'type'));
  for (const key of ['category', 'search', 'keyword', 'reactivity', 'productType', 'page']) params.delete(key);
  edit(params);
  const query = params.toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  if (url === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
  if (push) window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
}

function navigateCategoryUrl(category: string | null, subcategory: string | undefined, push: boolean) {
  const { profileKey } = resolveFacetProfile({ category: category ?? undefined, subcategory });
  const profile = FACET_PROFILES[profileKey];
  const allowed = getAllowedFilterKeysForProfile(profile);
  editCatalogUrl((params) => {
    const previousCategory = params.get('cat') ?? undefined;
    const previousSubcategory = params.get('sub') ?? undefined;
    const oldProfile = FACET_PROFILES[resolveFacetProfile({ category: previousCategory, subcategory: previousSubcategory }).profileKey];
    const oldTypeLabel = oldProfile.dimensions.find(({ kind }) => kind === 'type')?.label;
    const newTypeLabel = profile.dimensions.find(({ kind }) => kind === 'type')?.label;
    setParam(params, 'cat', category);
    setParam(params, 'sub', subcategory);
    for (const key of new Set(params.keys())) {
      if ((FILTER_KEYS.some((filter) => filter === key) || key.startsWith('attr.')) && !allowed.has(key as FacetFilterKey)) {
        params.delete(key);
      }
    }
    if (oldTypeLabel && oldTypeLabel !== newTypeLabel) params.delete('type');
    else if (subcategory && previousSubcategory && previousSubcategory !== subcategory) {
      const previousChildren = productCategories.find(({ name }) => name === previousCategory)
        ?.sub.find(({ name }) => name === previousSubcategory)?.child ?? [];
      const newChildren = productCategories.find(({ name }) => name === category)
        ?.sub.find(({ name }) => name === subcategory)?.child ?? [];
      const types = getSelectedFacetValues(productSearchParamsFromUrl(params), 'type');
      setListParam(params, 'type', types.filter((value) => !previousChildren.includes(value) || newChildren.includes(value)));
    }
  }, push);
}

function selectedValues(params: ProductSearchParams, key: FacetFilterKey) {
  const values = getSelectedFacetValues(params, key);
  if (key === 'brand') return [...new Set(values.map(resolveDbBrandName))];
  if (key === 'subBrand') return values.map(normalizeSubBrandName);
  return values;
}

function sameFacetValue(key: FacetFilterKey, left: string, right: string) {
  return key === 'species' || key === 'application' || key === 'host' || key === 'purity'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function ProductsContent() {
  const locationQuery = useSearchParams().toString();
  const router = useRouter();
  const filters = useMemo(() => productSearchParamsFromUrl(new URLSearchParams(locationQuery)), [locationQuery]);
  const { category: cat = '', subcategory: sub = '', keyword: query = '' } = filters;
  const activeApplications = deriveApplicationImageContext({
    applications: getSelectedFacetValues(filters, 'application'),
    subcategory: sub || undefined,
    keyword: query || undefined,
  });
  const currentCat = productCategories.find((category) => category.name === cat);
  const l2Index = currentCat ? currentCat.sub.findIndex(({ name }) => name === sub) : -1;

  const { addItem, removeItem, isInCart: contextIsInCart } = useCart();
  const { compareList } = useCompare();
  const [sortBy, setSortBy] = useState<SortOption>('relevance');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [jumpValue, setJumpValue] = useState('');
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const filterDialogRef = useRef<HTMLDivElement>(null);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  useModalFocus(sidebarOpen, filterDialogRef, closeSidebar);

  useEffect(() => {
    if (!sidebarOpen) return;
    const releaseSupportWidget = acquireSupportWidgetSuppression();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const desktop = window.matchMedia('(min-width: 1024px)');
    const handleViewport = () => {
      if (desktop.matches) closeSidebar();
    };
    desktop.addEventListener('change', handleViewport);
    return () => {
      desktop.removeEventListener('change', handleViewport);
      document.body.style.overflow = previousOverflow;
      releaseSupportWidget();
    };
  }, [closeSidebar, sidebarOpen]);

  const filterQuery = buildProductSearchQuery({ ...filters, sort: undefined, page: undefined, limit: undefined }).toString();
  const listingKey = `${filterQuery}|sort=${sortBy}|limit=${pageSize}`;
  const [pagination, setPagination] = useState({ listingKey, page: 1 });
  const page = pagination.listingKey === listingKey ? pagination.page : 1;
  if (pagination.listingKey !== listingKey) {
    setPagination({ listingKey, page: 1 });
  }
  const setPage = (next: number | ((current: number) => number)) =>
    setPagination((current) => ({ listingKey, page: typeof next === 'function' ? next(current.page) : next }));

  const productParams = new URLSearchParams(filterQuery);
  productParams.set('sort', sortBy);
  productParams.set('page', String(page));
  productParams.set('limit', String(pageSize));
  const productQuery = productParams.toString();
  const [productResult, setProductResult] = useState<{ query: string; data: ProductSearchResponse<Product> }>();
  const productData = productResult?.query === productQuery ? productResult.data : undefined;
  const pageProducts = productData?.products ?? EMPTY_PRODUCTS;
  const totalPages = productData?.pagination.totalPages ?? 0;
  const loading = !productData;
  const [facetResult, setFacetResult] = useState<{
    category: string;
    subcategory: string;
    keyword: string;
    data: FilterData;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/products?${productQuery}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: ProductSearchResponse<Product> = await response.json();
        if (!controller.signal.aborted) setProductResult({ query: productQuery, data });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error('Failed to fetch products:', error);
        setProductResult({ query: productQuery, data: { products: [], pagination: { page, limit: pageSize, total: 0, totalPages: 0 } } });
      }
    })();
    return () => controller.abort();
  }, [productQuery, page, pageSize]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/products/filters${filterQuery ? `?${filterQuery}` : ''}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: FilterData = await response.json();
        if (!controller.signal.aborted) setFacetResult({ category: cat, subcategory: sub, keyword: query, data });
      } catch (error) {
        if (!controller.signal.aborted) console.error('Failed to fetch filter options:', error);
      }
    })();
    return () => controller.abort();
  }, [filterQuery, cat, sub, query]);

  useEffect(() => {
    const stored = localStorage.getItem(VIEW_MODE_KEY);
    if (stored === 'grid' || stored === 'list') startTransition(() => setViewMode(stored));
  }, []);

  const changeViewMode = (next: ViewMode) => {
    setViewMode(next);
    localStorage.setItem(VIEW_MODE_KEY, next);
  };

  useEffect(() => {
    const updatePageSize = () => setPageSize(getAdaptivePageSize(window.innerWidth));
    updatePageSize();
    window.addEventListener('resize', updatePageSize);
    return () => window.removeEventListener('resize', updatePageSize);
  }, []);

  const navigateCategory = (category: string | null, subcategory?: string, push = true) => {
    navigateCategoryUrl(category, subcategory, push);
  };

  useEffect(() => {
    if (!cat || !sub || l2Index !== -1) return;
    const alias = uniqueCanonicalSubcategory(sub);
    navigateCategoryUrl(cat, currentCat?.sub.some(({ name }) => name === alias) ? alias ?? undefined : undefined, false);
  }, [cat, sub, l2Index, currentCat]);

  const toggleFacet = (key: FacetFilterKey, value: string, remove = false) => {
    editCatalogUrl((params) => {
      if (key === 'inStock' || key === 'promotion') {
        setParam(params, key, !remove && params.get(key) !== 'true' ? 'true' : null);
        return;
      }
      const current = selectedValues(productSearchParamsFromUrl(params), key);
      const selected = current.some((entry) => sameFacetValue(key, entry, value));
      const base = key === 'purity' && isPercentagePurityFilter(value) && !selected && !remove
        ? current.filter((entry) => !isPercentagePurityFilter(entry))
        : current;
      const next = selected || remove ? base.filter((entry) => !sameFacetValue(key, entry, value)) : [...base, value];
      setListParam(params, key, next);
      if (key === 'brand') params.delete('subBrand');
    });
  };

  const applyPurityRange = (value: string) => {
    editCatalogUrl((params) => {
      const current = selectedValues(productSearchParamsFromUrl(params), 'purity')
        .filter((entry) => !isPercentagePurityFilter(entry));
      setListParam(params, 'purity', [...current, value]);
    });
  };

  const selectSubBrand = (brand: string, subBrand: string | null) => {
    editCatalogUrl((params) => {
      params.set('brand', brand);
      setParam(params, 'subBrand', subBrand);
    });
  };

  const clearAllFilters = () => {
    editCatalogUrl((params) => {
      for (const key of ['target', 'catalogNumber', ...FILTER_KEYS]) params.delete(key);
      for (const key of new Set(params.keys())) {
        if (key.startsWith('attr.')) params.delete(key);
      }
    });
  };

  const filterOptions = facetResult?.category === cat && facetResult.subcategory === sub && facetResult.keyword === query
    ? facetResult.data : undefined;
  const resolvedContext = filterOptions?.resolvedContext ?? resolveFacetProfile({ category: cat, subcategory: sub });
  const profile = FACET_PROFILES[resolvedContext.profileKey];
  const filterLabels = new Map(getFacetGroupDefinitions(profile).map(({ key, label }) => [key, label]));
  const labelFor = (key: ChipKey, value: string) => {
    if (key === 'inStock' || key === 'promotion') return AVAILABILITY_FACET_OPTIONS[key];
    const attribute = key.startsWith('attr.') ? key.slice('attr.'.length) : undefined;
    const attributeLabel = attribute && Object.hasOwn(PRODUCT_ATTRIBUTE_FACET_REGISTRY, attribute)
      ? PRODUCT_ATTRIBUTE_FACET_REGISTRY[attribute as ProductAttributeFacetKey] : attribute;
    const facet = filterOptions?.facets.find((group) => group.key === key);
    const option = facet?.options.find((item) => sameFacetValue(key as FacetFilterKey, item.value, value));
    const label = facet?.label ?? filterLabels.get(key as FacetFilterKey) ?? attributeLabel ?? FACET_LABELS[key] ?? key;
    const valueLabel = option?.label ?? (key === 'species' ? formatSpeciesLabel(value) : key === 'purity' ? formatPurityLabel(value) : value);
    return `${label}：${valueLabel}`;
  };
  const selectedTypes = selectedValues(filters, 'type');
  const breadcrumbType = sub && selectedTypes.length === 1 ? selectedTypes[0] : undefined;
  const chipValues: Array<[ChipKey, string[]]> = [
    ...FILTER_KEYS.map((key): [ChipKey, string[]] => [
      key,
      key === 'type' && breadcrumbType ? [] : selectedValues(filters, key),
    ]),
    ...Object.keys(filters.attributes ?? {}).map((key): [ChipKey, string[]] => [`attr.${key}`, selectedValues(filters, `attr.${key}`)]),
    ['target', filters.target ? [filters.target] : []],
    ['catalogNumber', filters.catalogNumbers ?? []],
  ];
  const narrowingChips = chipValues.flatMap(([key, values]) => values.map((value) => ({ key, value, label: labelFor(key, value) })));
  const hasNarrowingFilters = narrowingChips.length > 0;

  const removeChip = (key: ChipKey, value: string) => {
    if (key === 'subBrand' || key === 'target') editCatalogUrl((params) => params.delete(key));
    else if (key === 'catalogNumber') editCatalogUrl((params) => {
      const current = productSearchParamsFromUrl(params).catalogNumbers ?? [];
      setListParam(params, key, current.filter((item) => item !== value));
    });
    else toggleFacet(key, value, true);
  };

  const facets = filterOptions?.facets.map((facet) => ({
    ...facet,
    options: facet.options.map((option) => {
      const key = facet.key === 'availability' ? option.value as 'inStock' | 'promotion' : facet.key;
      return {
        ...option,
        selected: selectedValues(filters, key).some((value) => sameFacetValue(key, option.value, value)),
        subOptions: option.subOptions?.map((item) => ({ ...item, selected: selectedValues(filters, 'subBrand').includes(item.value) })),
      };
    }),
  })) ?? [];

  const catalogTitle = query ? `搜索 "${query}"` : filters.promotion ? '促销产品' : sub ? `${sub} - 产品目录` : cat ? `${cat} - 产品目录` : '产品目录';
  const listGroups = useMemo(() => groupProductsForListView(pageProducts, sub || cat || '产品列表'), [pageProducts, sub, cat]);
  const addToCart = (product: Product) => { addItem(product); };
  const isInCart = (id: string) => contextIsInCart(id);

  const sidebarProps = { facets, resolvedContext, onToggle: toggleFacet, onApplyPurityRange: applyPurityRange, onCategoryChange: navigateCategory, onSubBrandChange: selectSubBrand };

  return (
    <>
      <AdaptiveHeader
        showNav
        searchQuery={query}
        onSearch={(q) => editCatalogUrl((params) => setParam(params, 'q', q))}
        showQuickOrder
        onQuickOrderToggle={() => setShowQuickOrder(true)}
      />

      <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto w-full max-w-[92rem] flex-1 px-4 pb-12">
        <h1 className="sr-only">{catalogTitle}</h1>

        <div className={`${hasNarrowingFilters ? 'mb-2' : 'mb-3'} flex flex-wrap items-center justify-between gap-x-3 gap-y-2`}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Breadcrumb
              className="mb-0"
              items={buildProductCatalogBreadcrumbItems({
                cat,
                sub,
                type: breadcrumbType,
                query,
                promotion: Boolean(filters.promotion),
              })}
            />
            {query && (
              <button
                type="button"
                onClick={() => editCatalogUrl((params) => { params.delete('q'); params.delete('keyword'); })}
                className={`relative inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-primary-border)] bg-[var(--surface-panel-strong)] px-2 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] after:absolute after:-inset-y-[8px] after:inset-x-0 after:content-[''] lg:after:hidden ${uiSurfaces.focusRing}`}
              >
                <X size={12} aria-hidden="true" /> 清除搜索
              </button>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-1.5 lg:ml-auto lg:w-auto lg:shrink-0 lg:justify-end lg:gap-2">
            <div className="lg:hidden">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={sidebarOpen}
                aria-controls={sidebarOpen ? 'catalog-filter-dialog' : undefined}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setSidebarOpen(true);
                }}
                className={`relative inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--brand-border-radius)] border border-[var(--surface-border)] bg-[var(--surface-muted)] px-2.5 text-[length:var(--type-meta)] font-medium text-[var(--text-muted)] shadow-[var(--shadow-toolbar)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-interactive-hover)] after:absolute after:-inset-y-[5px] after:inset-x-0 after:content-[''] ${uiSurfaces.focusRing}`}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                <span>筛选</span>
                {hasNarrowingFilters && <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary)]" />}
              </button>
            </div>

            {compareList.length >= 2 ? (
              <button
                type="button"
                onClick={() => router.push('/compare')}
                className={`relative inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--brand-color-primary)] px-2.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-primary-text)] tabular-nums shadow-sm transition-colors hover:bg-[var(--brand-color-primary-hover)] after:absolute after:-inset-y-[5px] after:inset-x-0 after:content-[''] lg:h-9 lg:px-3 lg:after:hidden ${uiSurfaces.focusRing}`}
              >
                <GitCompare size={12} aria-hidden="true" />
                对比 ({compareList.length})
              </button>
            ) : null}

            <div className="ml-auto flex shrink-0 items-center gap-1.5 lg:ml-0 lg:gap-2">
              <SegmentedControl
                size="compact"
                label="产品浏览方式"
                options={[
                  { value: 'list', label: '列表视图', shortLabel: '列表' },
                  { value: 'grid', label: '卡片视图', shortLabel: '卡片' },
                ]}
                value={viewMode}
                onChange={(mode) => { if (mode === 'list' || mode === 'grid') changeViewMode(mode); }}
              />
              <div className={`flex shrink-0 items-center gap-1.5 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                <span className="sr-only sm:not-sr-only">排序</span>
                <select
                  aria-label="排序方式"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className={`h-[34px] rounded-[var(--brand-border-radius)] border border-[var(--input-border)] bg-[var(--surface-input)] px-2 py-0 text-[length:var(--type-meta)] leading-none text-[var(--text-title)] shadow-[0_1px_2px_rgba(100,116,139,0.12)] transition-colors lg:h-9 lg:px-2.5 ${uiSurfaces.focusRing}`}
                >
                  <option value="relevance">相关</option>
                  <option value="price-low">价格 ↑</option>
                  <option value="price-high">价格 ↓</option>
                  <option value="name">A-Z</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {narrowingChips.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5 lg:mb-3.5">
            {narrowingChips.map((chip) => (
              <button
                key={`${chip.key}-${chip.value}`}
                type="button"
                aria-label={`移除筛选：${chip.label}`}
                onClick={() => removeChip(chip.key, chip.value)}
                className={`relative inline-flex h-[26px] max-w-full items-center gap-1 rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-primary-border)] bg-[var(--surface-panel-strong)] px-2 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] after:absolute after:-inset-y-[9px] after:inset-x-0 after:content-[''] lg:h-7 lg:px-2.5 lg:after:hidden ${uiSurfaces.focusRing}`}
              >
                <span className="min-w-0 break-words">{chip.label}</span>
                <X size={12} aria-hidden="true" className="shrink-0" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              className={`relative h-[26px] px-1.5 text-[length:var(--type-meta)] underline underline-offset-2 after:absolute after:-inset-y-[9px] after:inset-x-0 after:content-[''] lg:h-7 lg:after:hidden ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
            >
              清除全部
            </button>
          </div>
        )}

        <div className="flex gap-6">
          <aside className="hidden lg:block w-60 flex-shrink-0">
            <div className={`sticky top-32 rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
              <ProductFacetSidebar {...sidebarProps} onClear={hasNarrowingFilters ? clearAllFilters : undefined} />
            </div>
          </aside>

          <div className="flex-1 min-w-0">
            {!loading && query && pageProducts.length > 0 && productData?.searchMeta &&
              (productData.searchMeta.matchMode === 'corrected' || productData.searchMeta.matchMode === 'relaxed') &&
              productData.searchMeta.effectiveQuery && (
              <div
                role="status"
                className={`mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[var(--brand-border-radius)] px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.panel}`}
              >
                <span className={uiSurfaces.textSecondary}>
                  {productData.searchMeta.matchMode === 'corrected' ? (
                    <>
                      已为您按「<span className={`font-medium ${uiSurfaces.titleText}`}>{productData.searchMeta.effectiveQuery}</span>」显示结果
                      <span className="ml-1.5 text-[length:var(--type-meta)]">（原搜索：{productData.searchMeta.originalQuery}）</span>
                    </>
                  ) : (
                    <>
                      未找到完全匹配「{productData.searchMeta.originalQuery}」的产品，已为您展示与「<span className={`font-medium ${uiSurfaces.titleText}`}>{productData.searchMeta.effectiveQuery}</span>」相关的结果
                    </>
                  )}
                </span>
                {productData.searchMeta.matchMode === 'relaxed' && productData.searchMeta.suggestions && productData.searchMeta.suggestions.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {productData.searchMeta.suggestions.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => editCatalogUrl((params) => setParam(params, 'q', term))}
                        className={`relative inline-flex h-7 items-center rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-primary-border)] bg-[var(--surface-panel-strong)] px-2 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] after:absolute after:-inset-y-[8px] after:inset-x-0 after:content-[''] lg:after:hidden ${uiSurfaces.focusRing}`}
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {loading ? (
              <ProductGridSkeleton count={pageSize} />
            ) : pageProducts.length === 0 ? (
              (() => {
                const hasScopeFilters = Boolean(cat || sub || hasNarrowingFilters);
                const emptyTitle = query && !hasScopeFilters ? `未找到与「${query}」匹配的产品` : '当前筛选条件下暂无匹配产品';
                const suggestions = query ? (productData?.searchMeta?.suggestions ?? []) : [];
                const emptyBody = query ? (
                  <div className="flex flex-col items-center gap-2">
                    <span>可尝试更换品牌、产品简称或货号关键词</span>
                    {suggestions.length > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>试试搜索：</span>
                        {suggestions.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onClick={() => editCatalogUrl((params) => setParam(params, 'q', term))}
                            className={`inline-flex min-h-[44px] items-center rounded-[var(--brand-border-radius)] border border-[var(--brand-color-primary-border)] bg-[var(--surface-panel-strong)] px-3 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : '尝试调整筛选条件或浏览其他分类';

                const primaryAction = query && hasScopeFilters
                  ? {
                    label: '仅按关键词搜索',
                    onClick: () => editCatalogUrl((params) => {
                      for (const key of ['cat', 'sub', 'target', 'catalogNumber', ...FILTER_KEYS]) params.delete(key);
                      for (const key of new Set(params.keys())) {
                        if (key.startsWith('attr.')) params.delete(key);
                      }
                    }),
                  }
                  : query
                    ? { label: '快速订购 / 询价', onClick: () => setShowQuickOrder(true) }
                    : { label: '查看全部产品', onClick: () => router.push('/products/catalog') };

                const secondaryAction = query
                  ? { label: '查看全部产品', onClick: () => router.push('/products/catalog') }
                  : undefined;

                return (
                  <EmptyState
                    title={emptyTitle}
                    body={emptyBody}
                    icon={<Package size={20} />}
                    primaryAction={primaryAction}
                    secondaryAction={secondaryAction}
                    className={`px-4 ${uiSurfaces.panel}`}
                  />
                );
              })()
            ) : viewMode === 'list' ? (
              <div className="space-y-4">
                {listGroups.map((group) => (
                  <ProductListGroup
                    key={group.title}
                    title={group.title}
                    eyebrow={group.eyebrow}
                    products={group.products}
                    activeApplication={activeApplications}
                    imageSubcategoryOverride={sub || undefined}
                    showFulfillment
                    onAddToCart={addToCart}
                    onRemoveFromCart={removeItem}
                    isInCart={isInCart}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 min-[680px]:grid-cols-2 min-[960px]:grid-cols-3 min-[1220px]:grid-cols-4 min-[1500px]:grid-cols-5">
                {pageProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    activeApplication={activeApplications}
                    imageSubcategoryOverride={sub || undefined}
                    onAddToCart={addToCart}
                    onRemoveFromCart={removeItem}
                    isInCart={isInCart(product.id)}
                  />
                ))}
              </div>
            )}

            {totalPages > 1 && (() => {
              const maxVisible = 7;
              let start = Math.max(1, page - 3);
              const end = Math.min(totalPages, start + maxVisible - 1);
              if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);
              const pagesToShow: number[] = [];
              if (start > 1) { pagesToShow.push(1); if (start > 2) pagesToShow.push(-1); }
              for (let i = start; i <= end; i++) pagesToShow.push(i);
              if (end < totalPages) { if (end < totalPages - 1) pagesToShow.push(-1); pagesToShow.push(totalPages); }
              return (
                <div className="mt-9 flex flex-wrap items-center justify-center gap-2">
                  {page > 1 && (
                    <button
                      type="button"
                      aria-label="上一页"
                      onClick={() => setPage((p) => p - 1)}
                      className={`inline-flex min-h-11 items-center rounded-[var(--brand-border-radius)] px-3.5 text-[length:var(--type-meta)] font-medium transition ${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      上一页
                    </button>
                  )}
                  {page > 2 && !pagesToShow.includes(1) && (
                    <button
                      type="button"
                      onClick={() => setPage(1)}
                      className={`min-h-11 min-w-11 rounded-[var(--brand-border-radius)] text-[length:var(--type-body)] font-medium tabular-nums transition ${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      1
                    </button>
                  )}
                  {pagesToShow.map((p, idx) =>
                    p === -1 ? (
                      <span key={`ellipsis-${idx}`} className="flex h-11 w-9 items-center justify-center text-[var(--brand-color-text-secondary)]">…</span>
                    ) : (
                      <button
                        key={p}
                        type="button"
                        aria-current={p === page ? 'page' : undefined}
                        onClick={() => setPage(p)}
                        className={`min-h-11 min-w-11 rounded-[var(--brand-border-radius)] px-2 text-[length:var(--type-body)] font-medium tabular-nums motion-safe:transition-colors ${uiSurfaces.focusRing} ${p === page ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]' : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover}`}`}
                      >
                        {p}
                      </button>
                    )
                  )}
                  {page < totalPages && (
                    <button
                      type="button"
                      aria-label="下一页"
                      onClick={() => setPage((p) => p + 1)}
                      className={`inline-flex min-h-11 items-center rounded-[var(--brand-border-radius)] px-3.5 text-[length:var(--type-meta)] font-medium transition ${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >
                      下一页
                    </button>
                  )}
                  <div className={`ml-2 flex items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 py-1 ${uiSurfaces.toolbar}`}>
                    <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">跳转</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      value={jumpValue}
                      onChange={(e) => setJumpValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const n = parseInt(jumpValue);
                          if (!isNaN(n) && n >= 1 && n <= totalPages) { setPage(n); setJumpValue(''); }
                        }
                      }}
                      aria-label="跳转页码"
                      className={`h-9 w-14 rounded-md border-none bg-transparent text-center text-[length:var(--type-body)] tabular-nums ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                      placeholder={`1-${totalPages}`}
                    />
                  </div>
                </div>
              );
            })()}
        </div>
      </div>
      </main>

      {sidebarOpen && (
        <div className="fixed inset-0 z-site-overlay lg:hidden">
          <div className={`absolute inset-0 ${uiSurfaces.modalBackdrop}`} onClick={closeSidebar} aria-hidden="true" />
          <div
            ref={filterDialogRef}
            id="catalog-filter-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="catalog-filter-title"
            tabIndex={-1}
            className={`absolute inset-x-0 bottom-0 flex max-h-[min(76dvh,calc(100dvh-44px))] flex-col overflow-hidden rounded-t-[var(--brand-border-radius-lg)] ${uiSurfaces.modal}`}
          >
            <div className={`flex shrink-0 items-center justify-between border-b px-4 py-2 ${uiSurfaces.border}`}>
              <div className="min-w-0">
                <h2 id="catalog-filter-title" className={`text-[length:var(--type-section-mobile)] font-medium ${uiSurfaces.titleText}`}>筛选</h2>
                <ProductFacetProfileHint context={resolvedContext} />
              </div>
              <div className="flex items-center gap-2">
                {hasNarrowingFilters && (
                  <button type="button" onClick={clearAllFilters} className={`min-h-[44px] px-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>
                    清除全部
                  </button>
                )}
                <button
                  type="button"
                  data-modal-initial-focus
                  aria-label="关闭筛选"
                  onClick={closeSidebar}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.mobilePopupControl} ${uiSurfaces.focusRing}`}
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {hasNarrowingFilters && (
                <div className={`flex flex-wrap items-center gap-2 border-b px-4 py-2 ${uiSurfaces.border}`}>
                  {narrowingChips.map((chip) => (
                    <button
                      key={`${chip.key}-${chip.value}`}
                      type="button"
                      aria-label={`移除筛选：${chip.label}`}
                      onClick={() => removeChip(chip.key, chip.value)}
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-[length:var(--type-meta)] ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                    >
                      <span className="max-w-[12rem] truncate">{chip.label}</span>
                      <X size={12} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
              <div className="space-y-1 p-4">
                <ProductFacetSidebar {...sidebarProps} mobile showHeading={false} />
              </div>
            </div>
            <div className={`shrink-0 border-t px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] ${uiSurfaces.border}`}>
              <button type="button" onClick={closeSidebar}
                className={`min-h-[44px] w-full text-[length:var(--type-button)] ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>
                查看产品
              </button>
            </div>
          </div>
        </div>
      )}

      <MobileBottomNav />
      <SiteFooter />
      {showQuickOrder && <QuickOrderModal onClose={() => setShowQuickOrder(false)} />}
    </div>
    </>
  );
}

export default function ProductsCatalogClient() {
  return (
    <Suspense fallback={<div className={`flex min-h-screen items-center justify-center text-[var(--brand-color-text-secondary)] ${uiSurfaces.servicePage}`}>加载中...</div>}>
      <ProductsContent />
    </Suspense>
  );
}
