'use client';

import { useState, useEffect, useMemo, useCallback, useRef, startTransition } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { useModalFocus } from '@/hooks/useModalFocus';
import { acquireKnocketSuppression } from '@/lib/suppress-knocket';

import { X, Package, SlidersHorizontal, GitCompare } from 'lucide-react';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useCart } from '@/context/CartContext';
import { useCompare } from '@/context/CompareContext';
import SiteFooter from '@/components/SiteFooter';

import QuickOrderModal from '@/components/QuickOrderModal';

import ProductCard from '@/components/ProductCard';
import ProductListGroup from '@/components/ProductListGroup';
import { ProductGridSkeleton } from '@/components/Skeleton';
import { groupProductsForListView } from '@/lib/product-list-groups';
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
type ChipKey = FacetFilterKey | 'sub' | 'target' | 'catalogNumber';
const DEFAULT_PAGE_SIZE = 12;
const VIEW_MODE_KEY = 'products-view-mode';
const FILTER_KEYS = ['type', 'host', 'application', 'species', 'storageTemp', 'purity', 'brand', 'subBrand', 'inStock', 'promotion'] as const;
const FACET_LABELS: Record<string, string> = {
  category: '产品分类',
  sub: '子分类',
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
  const currentCat = productCategories.find((category) => category.name === cat);
  const l1Index = currentCat ? productCategories.indexOf(currentCat) : null;
  const l2Index = l1Index === null || l1Index < 0
    ? -1
    : productCategories[l1Index].sub.findIndex(({ name }) => name === sub);

  const { addItem, removeItem, isInCart: contextIsInCart } = useCart();
  const { compareList } = useCompare();
  const [sortBy, setSortBy] = useState<SortOption>('relevance');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [jumpValue, setJumpValue] = useState('');
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoverL2Open, setHoverL2Open] = useState(Boolean(cat));
  const filterDialogRef = useRef<HTMLDivElement>(null);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  useModalFocus(sidebarOpen, filterDialogRef, closeSidebar);

  useEffect(() => {
    if (!sidebarOpen) return;
    const releaseKnocket = acquireKnocketSuppression();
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
      releaseKnocket();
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

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!document.getElementById('products-nav')?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  const navigateCategory = (category: string | null, subcategory?: string, push = true) => {
    setMenuOpen(false);
    setHoverL2Open(Boolean(category));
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
  const chipValues: Array<[ChipKey, string[]]> = [
    ['category', cat ? [cat] : []],
    ['sub', sub ? [sub] : []],
    ...FILTER_KEYS.map((key): [ChipKey, string[]] => [key, selectedValues(filters, key)]),
    ...Object.keys(filters.attributes ?? {}).map((key): [ChipKey, string[]] => [`attr.${key}`, selectedValues(filters, `attr.${key}`)]),
    ['target', filters.target ? [filters.target] : []],
    ['catalogNumber', filters.catalogNumbers ?? []],
  ];
  const activeChips = chipValues.flatMap(([key, values]) => values.map((value) => ({ key, value, label: labelFor(key, value) })));
  const hasActiveFilters = activeChips.length > 0;
  const hasNarrowingFilters = activeChips.some(({ key }) => key !== 'category' && key !== 'sub');

  const removeChip = (key: ChipKey, value: string) => {
    if (key === 'category') navigateCategory(null, undefined, false);
    else if (key === 'sub') navigateCategory(cat, undefined, false);
    else if (key === 'subBrand' || key === 'target') editCatalogUrl((params) => params.delete(key));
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

  const catalogTitle = query ? `搜索 "${query}"` : filters.promotion ? '促销产品' : '产品目录';
  const listGroups = useMemo(() => groupProductsForListView(pageProducts, sub || cat || '产品列表'), [pageProducts, sub, cat]);
  const addToCart = (product: Product) => { addItem(product); };
  const isInCart = (id: string) => contextIsInCart(id);

  const selectedFilterPill = `${uiSurfaces.activePill} hover:bg-[var(--brand-color-primary-active)]!`;

  const renderSubPills = (className: string) => {
    if (!currentCat?.sub.length || query) return null;
    return (
      <div className={`${className} min-w-0 max-w-full`}>
        <button
          type="button"
          onClick={() => navigateCategory(currentCat.name, undefined, false)}
          className={`min-h-[44px] ${!sub ? selectedFilterPill : uiSurfaces.ghostPill}`}
        >
          全部
        </button>
        {currentCat.sub.map((item) => {
          const isEmpty = filterOptions?.subCounts[item.name] === 0;
          return (
            <button
              type="button"
              key={item.name}
              onClick={() => navigateCategory(currentCat.name, item.name, false)}
              className={`min-h-[44px] ${sub === item.name ? selectedFilterPill : isEmpty ? uiSurfaces.disabledPill : uiSurfaces.ghostPill}`}
              title={isEmpty ? '暂无产品' : undefined}
            >
              {item.name}
            </button>
          );
        })}
      </div>
    );
  };

  const sidebarProps = { facets, resolvedContext, onToggle: toggleFacet, onApplyPurityRange: applyPurityRange, onCategoryChange: navigateCategory, onSubBrandChange: selectSubBrand };

  return (
    <>
      <AdaptiveHeader
        showNav={false}
        onSearch={(q) => editCatalogUrl((params) => setParam(params, 'q', q))}
        showQuickOrder
        onQuickOrderToggle={() => setShowQuickOrder(true)}
        showProductNav
        productCategories={productCategories}
        onL1Click={(index) => navigateCategory(productCategories[index].name)}
        onL2Click={(category, index) => navigateCategory(category.name, category.sub[index].name)}
        onL3Click={(value) => {
          setMenuOpen(false);
          editCatalogUrl((params) => setParam(params, 'type', value));
        }}
        l1Index={l1Index}
        l2Index={l2Index === -1 ? null : l2Index}
        l3Type={selectedValues(filters, 'type').length === 1 ? selectedValues(filters, 'type')[0] : ''}
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
        hoverL2Open={hoverL2Open}
        onHoverL2OpenChange={setHoverL2Open}
      />

      <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto w-full max-w-[92rem] flex-1 px-4 pb-12">

        <section className={`mb-6 rounded-[1.25rem] p-4 sm:p-5 ${uiSurfaces.toolbar}`}>
          <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-2">
            <h1 className={`min-w-0 max-w-full break-words text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}>
              {catalogTitle}
            </h1>
            {query && (
              <button
                type="button"
                onClick={() => editCatalogUrl((params) => { params.delete('q'); params.delete('keyword'); })}
                className={`min-h-[44px] gap-1 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
              >
                <X size={14} aria-hidden="true" /> 清除搜索
              </button>
            )}
          </div>

          {activeChips.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              {activeChips.map((chip) => (
                <button
                  key={`${chip.key}-${chip.value}`}
                  type="button"
                  aria-label={`移除筛选：${chip.label}`}
                  onClick={() => removeChip(chip.key, chip.value)}
                  className={`min-h-[44px] max-w-full gap-1 px-3 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  <span className="min-w-0 break-words">{chip.label}</span>
                  <X size={12} aria-hidden="true" className="shrink-0" />
                </button>
              ))}
              {hasNarrowingFilters && (
                <button type="button" onClick={clearAllFilters} className={`min-h-[44px] text-[length:var(--type-card-meta)] underline underline-offset-2 lg:min-h-0 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>
                  清除全部
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={sidebarOpen}
              aria-controls={sidebarOpen ? 'catalog-filter-dialog' : undefined}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setSidebarOpen(true);
              }}
              className={`flex min-h-[44px] items-center gap-1.5 text-[length:var(--type-button)] lg:hidden ${uiSurfaces.ghostPill} ${uiSurfaces.focusRing}`}
            >
              <SlidersHorizontal size={14} />
              筛选
              {hasActiveFilters && <span className="w-1.5 h-1.5 rounded-full bg-brand-500" />}
            </button>

            <div className="hidden min-w-0 flex-1 flex-wrap items-center gap-2 lg:flex">
              {renderSubPills('contents')}
            </div>

            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
              <SegmentedControl
                label="产品浏览方式"
                options={[{ value: 'list', label: '列表视图' }, { value: 'grid', label: '卡片视图' }]}
                value={viewMode}
                onChange={(mode) => { if (mode === 'list' || mode === 'grid') changeViewMode(mode); }}
              />
            {compareList.length >= 2 ? (
              <button
                onClick={() => router.push('/compare')}
                className="flex min-h-[44px] items-center gap-1 rounded-full bg-brand-600 px-3 py-1.5 text-[length:var(--type-meta)] font-medium text-white tabular-nums shadow-sm transition hover:bg-brand-700 dark:bg-brand-700 dark:hover:bg-brand-600"
              >
                <GitCompare size={12} />
                对比 ({compareList.length})
              </button>
            ) : null}
            <div className={`hidden items-center gap-1.5 text-[length:var(--type-meta)] sm:flex ${uiSurfaces.textSecondary}`}>
              <span>排序</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className={`px-2 py-1 text-[length:var(--type-meta)] ${uiSurfaces.input}`}
              >
                <option value="relevance">相关</option>
                <option value="price-low">价格 ↑</option>
                <option value="price-high">价格 ↓</option>
                <option value="name">A-Z</option>
              </select>
            </div>
          </div>
        </div>
        </section>

        {renderSubPills('lg:hidden flex flex-wrap gap-1.5 mb-3')}

        <div className="flex gap-7">
          <aside className="hidden lg:block w-52 flex-shrink-0">
            <div className={`sticky top-32 rounded-[1.15rem] p-3.5 ${uiSurfaces.panelStrong}`}>
              <ProductFacetSidebar {...sidebarProps} onClear={hasNarrowingFilters ? clearAllFilters : undefined} />
            </div>
          </aside>

          <div className="flex-1 min-w-0">
            {loading ? (
              <ProductGridSkeleton count={pageSize} />
            ) : pageProducts.length === 0 ? (
              <EmptyState
                title="当前筛选条件下暂无匹配产品"
                body="尝试调整筛选条件或浏览其他分类"
                icon={<Package size={20} />}
                primaryAction={{ label: '查看全部产品', onClick: () => router.push('/products/catalog') }}
                className={`px-4 ${uiSurfaces.panel}`}
              />
            ) : viewMode === 'list' ? (
              <div className="space-y-5">
                {listGroups.map((group) => (
                  <ProductListGroup
                    key={group.title}
                    title={group.title}
                    eyebrow={group.eyebrow}
                    products={group.products}
                    imageSubcategoryOverride={sub || undefined}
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
                    <button type="button" aria-label="上一页" onClick={() => setPage(p => p - 1)}
                      className={`h-10 w-10 rounded-full text-[length:var(--type-body)] font-medium text-gray-600 transition ${uiSurfaces.textInteractiveHover} ${uiSurfaces.panel}`}>‹</button>
                  )}
                  {page > 2 && (
                    <button type="button" onClick={() => setPage(1)}
                      className={`h-10 w-10 rounded-full text-[length:var(--type-body)] font-medium text-gray-600 transition ${uiSurfaces.textInteractiveHover} ${uiSurfaces.panel}`}>1</button>
                  )}
                  {pagesToShow.map((p, idx) =>
                    p === -1 ? (
                      <span key={`ellipsis-${idx}`} className="flex h-10 w-10 items-center justify-center text-[var(--brand-color-text-secondary)]">…</span>
                    ) : (
                      <button key={p} type="button" aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}
                        className={`h-11 w-11 rounded-full text-[length:var(--type-body)] font-medium tabular-nums motion-safe:transition-colors ${uiSurfaces.focusRing} ${p === page ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]' : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover}`}`}>
                        {p}
                      </button>
                    )
                  )}
                  {page < totalPages && (
                    <button type="button" aria-label="下一页" onClick={() => setPage(p => p + 1)}
                      className={`h-10 w-10 rounded-full text-[length:var(--type-body)] font-medium text-gray-600 transition ${uiSurfaces.textInteractiveHover} ${uiSurfaces.panel}`}>›</button>
                  )}
                  <div className={`ml-3 flex items-center gap-1.5 rounded-full px-3 py-1.5 ${uiSurfaces.toolbar}`}>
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
                      className={`h-11 w-14 rounded-md border-none bg-transparent text-center text-[length:var(--type-body)] tabular-nums ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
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
              {hasActiveFilters && (
                <div className={`flex flex-wrap items-center gap-2 border-b px-4 py-2 ${uiSurfaces.border}`}>
                  {activeChips.map((chip) => (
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
