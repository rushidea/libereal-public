import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductsCatalogClient from '@/app/products/catalog/ProductsCatalogClient';
import type { FilterData } from '@/lib/product-filter-cache';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  compareList: [] as Array<{ id: string }>,
  urlListeners: new Set<() => void>(),
  originalReplaceState: undefined as History['replaceState'] | undefined,
  originalPushState: undefined as History['pushState'] | undefined,
}));

const emitUrlChange = () => {
  for (const listener of mocks.urlListeners) listener();
};

const subscribeUrl = (listener: () => void) => {
  mocks.urlListeners.add(listener);
  return () => {
    mocks.urlListeners.delete(listener);
  };
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => {
    const search = useSyncExternalStore(
      subscribeUrl,
      () => window.location.search,
      () => '',
    );
    return new URLSearchParams(search);
  },
}));

vi.mock('@/context/CartContext', () => ({
  useCart: () => ({ addItem: vi.fn(), removeItem: vi.fn(), isInCart: () => false }),
}));

vi.mock('@/context/CompareContext', () => ({
  useCompare: () => ({ compareList: mocks.compareList }),
}));

vi.mock('@/components/AdaptiveHeader', () => ({
  default: () => <header data-testid="adaptive-header" />,
}));

vi.mock('@/components/SiteFooter', () => ({
  default: () => <footer data-testid="site-footer" />,
}));

vi.mock('@/components/mobile/MobileBottomNav', () => ({
  default: () => <nav data-testid="mobile-bottom-nav" />,
}));

vi.mock('@/components/QuickOrderModal', () => ({
  default: () => null,
}));

const filterPayload: FilterData = {
  brands: ['Abcam'],
  categories: ['一抗'],
  hosts: [],
  applications: [],
  reactivities: [],
  speciesReactivities: [],
  types: [],
  brandCounts: { Abcam: 12 },
  brandSubBrands: {},
  facets: [
    {
      key: 'brand',
      kind: 'brand',
      label: '品牌',
      mode: 'multi',
      defaultVisibleCount: 10,
      options: [
        { value: 'Abcam', label: 'Abcam', count: 12, selected: false },
      ],
    },
    {
      key: 'availability',
      kind: 'availability',
      label: '供应与活动',
      mode: 'boolean',
      defaultVisibleCount: 8,
      options: [
        { value: 'inStock', label: '仅看现货', count: 12, selected: false },
      ],
    },
  ],
  resolvedContext: {
    mode: 'explicit',
    profileKey: '一抗',
    profileLabel: '一抗',
    category: '一抗',
  },
  subCounts: {
    单抗和重组抗体: 8,
    WB抗体: 4,
  },
};

function setUrl(path: string) {
  (mocks.originalReplaceState ?? window.history.replaceState).call(window.history, null, '', path);
  emitUrlChange();
}

describe('ProductsCatalogClient 紧凑工具栏', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.compareList = [];
    mocks.originalReplaceState = window.history.replaceState;
    mocks.originalPushState = window.history.pushState;

    window.history.replaceState = (data, unused, url) => {
      mocks.originalReplaceState!.call(window.history, data, unused, url);
      emitUrlChange();
    };
    window.history.pushState = (data, unused, url) => {
      mocks.originalPushState!.call(window.history, data, unused, url);
      emitUrlChange();
    };

    const disk = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => disk.get(key) ?? null,
      setItem: (key: string, value: string) => disk.set(key, value),
      removeItem: (key: string) => disk.delete(key),
      clear: () => disk.clear(),
    });

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/products/filters')) {
          return new Response(JSON.stringify(filterPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            products: [],
            pagination: { page: 1, limit: 12, total: 0, totalPages: 0 },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );
  });

  afterEach(() => {
    cleanup();
    if (mocks.originalReplaceState) window.history.replaceState = mocks.originalReplaceState;
    if (mocks.originalPushState) window.history.pushState = mocks.originalPushState;
    vi.unstubAllGlobals();
  });

  it('浏览一级与二级分类时不显示重复标题、子分类按钮墙与分类芯片', async () => {
    setUrl('/products/catalog?cat=%E4%B8%80%E6%8A%97');
    render(<ProductsCatalogClient />);

    const heading = await screen.findByRole('heading', { level: 1, name: '一抗 - 产品目录' });
    expect(heading).toHaveClass('sr-only');
    await screen.findByText('当前筛选条件下暂无匹配产品');

    expect(screen.queryByRole('button', { name: '全部' })).toBeNull();
    expect(screen.queryByRole('button', { name: '单抗和重组抗体' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'WB抗体' })).toBeNull();
    expect(screen.queryByRole('button', { name: /移除筛选：产品分类：/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '清除全部' })).toBeNull();

    const filterBtn = screen.getByRole('button', { name: '筛选' });
    expect(filterBtn.parentElement).toHaveClass('lg:hidden');
    expect(filterBtn.querySelector('.rounded-full')).toBeNull();

    await act(async () => {
      setUrl('/products/catalog?cat=%E4%B8%80%E6%8A%97&sub=%E5%8D%95%E6%8A%97%E5%92%8C%E9%87%8D%E7%BB%84%E6%8A%97%E4%BD%93');
    });
    const subHeading = await screen.findByRole('heading', { level: 1, name: '单抗和重组抗体 - 产品目录' });
    expect(subHeading).toHaveClass('sr-only');
    expect(screen.queryByRole('button', { name: /移除筛选：子分类：/ })).toBeNull();
    await waitFor(() => expect(screen.getByText('当前筛选条件下暂无匹配产品')).toBeInTheDocument());
  });

  it('单选三级分类不重复出芯片，多选三级分类才保留标签行', async () => {
    setUrl('/products/catalog?cat=ELISA%E8%AF%95%E5%89%82%E7%9B%92&sub=%E5%A4%B9%E5%BF%83%E6%B3%95ELISA&type=%E7%BB%86%E8%83%9E%E5%9B%A0%E5%AD%90%E5%92%8C%E8%B6%8B%E5%8C%96%E5%9B%A0%E5%AD%90');
    render(<ProductsCatalogClient />);

    await screen.findByText('当前筛选条件下暂无匹配产品');
    expect(screen.queryByRole('button', { name: /移除筛选：/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '清除全部' })).toBeNull();

    await act(async () => {
      setUrl('/products/catalog?cat=ELISA%E8%AF%95%E5%89%82%E7%9B%92&sub=%E5%A4%B9%E5%BF%83%E6%B3%95ELISA&type=%E7%BB%86%E8%83%9E%E5%9B%A0%E5%AD%90%E5%92%8C%E8%B6%8B%E5%8C%96%E5%9B%A0%E5%AD%90,%E8%82%BF%E7%98%A4%E5%92%8C%E5%BF%83%E8%A1%80%E7%AE%A1%E6%A0%87%E5%BF%97%E7%89%A9');
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '移除筛选：细分类型：细胞因子和趋化因子' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '移除筛选：细分类型：肿瘤和心血管标志物' })).toBeInTheDocument();
    });
    await screen.findByText('当前筛选条件下暂无匹配产品');
  });

  it('勾选属性筛选条件时展示紧凑标签、亮起筛选提示点并支持移除', async () => {
    setUrl('/products/catalog?cat=%E4%B8%80%E6%8A%97&brand=Abcam&inStock=true');
    render(<ProductsCatalogClient />);

    const brandChip = await screen.findByRole('button', { name: '移除筛选：品牌：Abcam' });
    const stockChip = screen.getByRole('button', { name: '移除筛选：仅看现货' });
    expect(brandChip).toHaveClass('h-[26px]', 'lg:h-7');
    expect(stockChip).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清除全部' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '筛选' }).querySelector('.rounded-full')).not.toBeNull();

    fireEvent.click(brandChip);
    await waitFor(() => {
      expect(new URLSearchParams(window.location.search).get('brand')).toBeNull();
      expect(new URLSearchParams(window.location.search).get('inStock')).toBe('true');
    });
  });

  it('保留紧凑视图切换、排序、清除搜索与对比按钮', async () => {
    mocks.compareList = [{ id: 'p1' }, { id: 'p2' }];
    setUrl('/products/catalog?cat=%E4%B8%80%E6%8A%97&q=AKT');
    render(<ProductsCatalogClient />);

    await screen.findByText('当前筛选条件下暂无匹配产品');

    const radioGroup = screen.getByRole('radiogroup', { name: '产品浏览方式' });
    const listRadio = within(radioGroup).getByRole('radio', { name: '列表视图' });
    const gridRadio = within(radioGroup).getByRole('radio', { name: '卡片视图' });
    expect(listRadio.nextElementSibling).toHaveClass('h-[26px]', 'lg:h-7');
    expect(within(radioGroup).getByText('列表')).toHaveClass('sm:hidden');
    expect(within(radioGroup).getByText('卡片')).toHaveClass('sm:hidden');

    fireEvent.click(gridRadio);
    expect(localStorage.getItem('products-view-mode')).toBe('grid');

    const sortSelect = screen.getByRole('combobox', { name: '排序方式' });
    fireEvent.change(sortSelect, { target: { value: 'price-low' } });
    expect(sortSelect).toHaveValue('price-low');

    const compareBtn = screen.getByRole('button', { name: '对比 (2)' });
    fireEvent.click(compareBtn);
    expect(mocks.push).toHaveBeenCalledWith('/compare');

    const clearSearchBtn = screen.getByRole('button', { name: '清除搜索' });
    fireEvent.click(clearSearchBtn);
    await waitFor(() => {
      expect(new URLSearchParams(window.location.search).get('q')).toBeNull();
    });
  });

  it('移动端筛选抽屉仅展示收敛条件标签，不重复展示产品分类标签', async () => {
    setUrl('/products/catalog?cat=%E4%B8%80%E6%8A%97&brand=Abcam');
    render(<ProductsCatalogClient />);

    await screen.findByText('当前筛选条件下暂无匹配产品');
    fireEvent.click(screen.getByRole('button', { name: '筛选' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: '移除筛选：品牌：Abcam' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /移除筛选：产品分类：/ })).toBeNull();
  });
});
