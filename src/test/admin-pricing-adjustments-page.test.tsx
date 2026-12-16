import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ComponentProps } from 'react';
import { ToastProvider } from '@/context/ToastContext';
import type { CatalogPriceItem } from '@/lib/pricing-adjustment-rules';

const testState = vi.hoisted(() => ({ mfaSerial: 0 }));

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  function subscribe(listener: () => void) {
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  }
  return {
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(
      subscribe,
      () => window.location.search,
      () => '',
    )),
  };
});

vi.mock('next/link', () => ({
  default: ({ children, ...props }: ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

// Keep the real useAdminMfaAction flow. This lower-level visual mock only makes
// the verification result deterministic and lets each request prove which grant
// was used when a grant expires between chunks.
vi.mock('@/components/security/SecurityStepUpDialog', () => ({
  default: ({ open, title, onCancel, onVerified }: {
    open: boolean; title: string; onCancel: () => void; onVerified: (token: string) => void;
  }) => open ? (
    <div role="dialog" aria-label={title}>
      <button type="button" onClick={() => void onVerified(`test-grant-${++testState.mfaSerial}`)}>测试验证并继续</button>
      <button type="button" onClick={onCancel}>取消验证</button>
    </div>
  ) : null,
}));

import PricingAdjustmentsPage from '@/app/admin/pricing-adjustments/page';

const accessPath = '/api/admin/access';
const metaPath = '/api/admin/pricing-adjustments/meta';
const previewPath = '/api/admin/pricing-adjustments/preview';
const matchPath = '/api/admin/pricing-adjustments/match';
const batchesPath = '/api/admin/pricing-adjustments/batches';
const applyPath = '/api/admin/pricing-adjustments/apply';

type FetchHandler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

const defaultMeta = {
  brands: ['品牌 A', '品牌 B'],
  categories: ['抗体', '试剂'],
  specs: ['100 μL', '500 μL'],
  activePromotionCount: 2,
  canReadCostPrice: true,
  canEditCostPrice: true,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installPricingFetch(
  handler: FetchHandler,
  options: { permissions?: string[]; meta?: Record<string, unknown>; metaHandler?: FetchHandler } = {},
) {
  const fetchMock = vi.fn(async (resource: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(resource), window.location.origin);
    if (url.pathname === accessPath) {
      return jsonResponse({ permissions: options.permissions ?? ['pricing.read', 'pricing.write'] });
    }
    if (url.pathname === metaPath) {
      if (options.metaHandler) {
        const custom = await options.metaHandler(url, init);
        if (custom) return custom;
      }
      return jsonResponse({ ...defaultMeta, ...options.meta });
    }
    const response = await handler(url, init);
    if (!response) throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
    return response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function showPage(url = '/admin/pricing-adjustments') {
  window.history.replaceState(null, '', url);
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, 'replaceState').mockImplementation((data, unused, target) => {
    replaceState(data, unused, target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  render(<ToastProvider><PricingAdjustmentsPage /></ToastProvider>);
}

function callsFor(fetchMock: ReturnType<typeof installPricingFetch>, path: string, method = 'GET') {
  return fetchMock.mock.calls.flatMap(([resource, init]) => {
    const url = new URL(String(resource), window.location.origin);
    return url.pathname === path && (init?.method ?? 'GET') === method ? [{ url, init }] : [];
  });
}

function bodyOf<T = Record<string, unknown>>(init?: RequestInit) {
  return JSON.parse(String(init?.body)) as T;
}

function makeChanged(id: string, catalogNumber = id.toUpperCase(), overrides: Record<string, unknown> = {}) {
  return {
    id,
    catalogNumber,
    productName: `商品 ${catalogNumber}`,
    brand: '品牌 A',
    spec: '100 μL',
    status: 'changed',
    manuallyResolved: false,
    changedFields: ['price'],
    beforePrices: { originalPrice: 120, price: 100, costPrice: 40, minimumSalePrice: 80 },
    afterPrices: { originalPrice: 120, price: 105, costPrice: 40, minimumSalePrice: 80 },
    warnings: [],
    ...overrides,
  };
}

function makePreview(overrides: Record<string, unknown> = {}) {
  return {
    planId: 'plan-1',
    mode: 'import',
    expiresAt: '2099-01-01T00:00:00.000Z',
    page: 1,
    pageSize: 20,
    total: 3,
    matchedCount: 2,
    changedCount: 1,
    hasCostPriceChanges: false,
    pageHasCostPriceChanges: false,
    unmatchedCount: 0,
    reviewCount: 0,
    riskSummary: {},
    selectedSheet: 'Sheet 1',
    sheets: ['Sheet 1'],
    detectedHeaderRow: 1,
    wide: true,
    items: [makeChanged('item-1', 'CAT-1')],
    ...overrides,
  };
}

function makeBatch() {
  return {
    id: 'batch-1',
    mode: 'import',
    status: 'applied',
    reason: '年度目录调价',
    scopeSummary: { selectedSheet: 'Sheet 1', catalogCount: 2, priceField: 'price', direction: 'increase', mode: 'file' },
    totalItems: 2,
    appliedItems: 2,
    rolledBackItems: 0,
    createdById: 'admin-1',
    createdByEmail: 'admin@example.test',
    createdAt: '2026-12-12T01:00:00.000Z',
    riskSummary: { BELOW_MINIMUM_SALE_PRICE: 1 },
  };
}

function makeBatchDetail() {
  return {
    page: 1,
    pageSize: 20,
    total: 21,
    batch: makeBatch(),
    items: [{
      id: 'item-1',
      catalogNumber: 'CAT-1',
      productName: '商品 CAT-1',
      brand: '品牌 A',
      spec: '100 μL',
      status: 'applied',
      manuallyResolved: false,
      changedFields: ['price', 'costPrice'],
      beforePrices: { price: 100, costPrice: 40 },
      afterPrices: { price: 105, costPrice: 42 },
      warnings: ['BELOW_MINIMUM_SALE_PRICE'],
    }],
  };
}

async function uploadFile(name = 'pricing.csv', contents = '货号,市场价\nCAT-1,105') {
  const file = new File([contents], name, { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('上传调价文件'), { target: { files: [file] } });
  return file;
}

function previewPostCalls(fetchMock: ReturnType<typeof installPricingFetch>) {
  return callsFor(fetchMock, previewPath, 'POST');
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  testState.mfaSerial = 0;
  window.history.replaceState(null, '', '/');
});

describe('admin pricing adjustment workbench', () => {
  it('keeps the pricing surface free of native browser dialogs and promo controls', () => {
    const files = [
      ...readdirSync(resolve(process.cwd(), 'src/app/admin/pricing-adjustments'), { recursive: true, encoding: 'utf8' })
        .map((file) => resolve(process.cwd(), 'src/app/admin/pricing-adjustments', file)),
      ...readdirSync(resolve(process.cwd(), 'src/components/admin/pricing'), { recursive: true, encoding: 'utf8' })
        .map((file) => resolve(process.cwd(), 'src/components/admin/pricing', file)),
    ].filter((file) => /\.[jt]sx?$/.test(file));
    const source = files.map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(source).not.toMatch(/\b(?:window\.)?(?:confirm|alert|prompt)\s*\(/);
    expect(source).not.toMatch(/promotionalPrice|促销价|促销列/);
    expect(source).toContain('AdminConfirmDialog');
  });

  it('exposes keyboard-accessible workbench tabs and the related admin links', async () => {
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === batchesPath) {
        return jsonResponse({ page: 1, pageSize: 20, total: 0, batches: [] });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();

    const tablist = await screen.findByRole('tablist', { name: '集中调价工作区' });
    const newTab = within(tablist).getByRole('tab', { name: '新建调价任务' });
    const brandTab = within(tablist).getByRole('tab', { name: '品牌默认折扣' });
    const batchesTab = within(tablist).getByRole('tab', { name: '调价历史与回滚' });
    expect(newTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: '管理促销规则' })).toHaveAttribute('href', '/admin/promotions');
    expect(screen.getByRole('link', { name: '商品库建档与导入' })).toHaveAttribute('href', '/admin/products');

    newTab.focus();
    fireEvent.keyDown(newTab, { key: 'ArrowRight' });
    expect(brandTab).toHaveFocus();
    expect(brandTab).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(brandTab, { key: 'ArrowRight' });
    expect(batchesTab).toHaveFocus();
    expect(batchesTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('调价批次历史')).toBeVisible();
    expect(callsFor(fetchMock, batchesPath)).toHaveLength(1);
    expect(Object.fromEntries(callsFor(fetchMock, batchesPath)[0].url.searchParams)).toEqual({
      page: '1', pageSize: '20', mode: '', status: '', search: '',
    });
    expect(window.location.search).toContain('tab=batches');
  });

  it('sends the selected sheet in multipart preview requests and shows physical header format notices', async () => {
    let previewCount = 0;
    const first = makePreview({ sheets: ['Sheet A', 'constructor'], selectedSheet: 'constructor', detectedHeaderRow: 3, wide: true });
    const second = makePreview({ sheets: ['Sheet A', 'constructor'], selectedSheet: 'Sheet A', detectedHeaderRow: 4, wide: false });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview: previewCount++ ? second : first });
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    const file = await uploadFile('book.xlsx');
    expect(await screen.findByText('已自动识别第 3 行作为表头')).toBeVisible();
    expect(screen.getByText('宽表')).toBeVisible();
    expect(screen.queryByText('促销价')).not.toBeInTheDocument();

    const sheetSelect = screen.getByLabelText('工作表');
    expect(sheetSelect).toHaveValue('constructor');
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '核对工作表' } });
    expect(screen.getByRole('button', { name: '确认执行调价' })).toBeEnabled();
    fireEvent.change(sheetSelect, { target: { value: 'Sheet A' } });
    await waitFor(() => expect(previewPostCalls(fetchMock)).toHaveLength(2));
    expect(await screen.findByText('已自动识别第 4 行作为表头')).toBeVisible();
    expect(screen.getByText('长表 / 单价格列')).toBeVisible();

    const firstForm = previewPostCalls(fetchMock)[0].init?.body as FormData;
    const secondForm = previewPostCalls(fetchMock)[1].init?.body as FormData;
    expect(firstForm).toBeInstanceOf(FormData);
    expect(firstForm.get('file')).toBeInstanceOf(File);
    expect((firstForm.get('file') as File).name).toBe(file.name);
    expect(firstForm.get('sheetName')).toBeNull();
    expect(secondForm.get('sheetName')).toBe('Sheet A');
    expect(secondForm.get('manuallyResolved')).toBeNull();
  });

  it('renders exact invalid row, column, and message details from the preview envelope', async () => {
    const invalid = {
      code: 'INVALID_PRICE', error: '表格价格格式无效',
      rowErrors: [
        { row: 3, column: '货号', physicalColumn: 'B', code: 'DUPLICATE_HEADER', message: '货号列重复' },
        { row: 7, column: '市场价', code: 'INVALID_PRICE', message: '市场价必须是非负数字' },
        { row: 8, column: '目录价', code: 'FORMULA_CELL', message: '目录价不能使用公式' },
        { row: 12, column: '货号', code: 'NUMERIC_CATALOG_NUMBER', message: '货号必须按文本格式保存，不能为数字' },
      ],
      sheets: ['有误', '可用'], selectedSheet: '有误', detectedHeaderRow: 3,
    };
    const fetchMock = installPricingFetch(async (url, init) => {
      if (url.pathname === previewPath) {
        const sheet = (init?.body as FormData).get('sheetName');
        return sheet === '可用'
          ? jsonResponse({ preview: makePreview({ sheets: invalid.sheets, selectedSheet: sheet }) })
          : jsonResponse(invalid, 400);
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    const table = await screen.findByRole('table', { name: '表格错误明细' });
    expect(within(table).getByText('B · 货号')).toBeVisible();
    expect(within(table).getByText('第 7 行')).toBeVisible();
    expect(within(table).getByText('市场价')).toBeVisible();
    expect(within(table).getByText('市场价必须是非负数字')).toBeVisible();
    expect(within(table).getByRole('row', { name: /第 8 行 目录价 目录价不能使用公式/ })).toBeVisible();
    expect(within(table).getByRole('row', { name: /第 12 行 货号 货号必须按文本格式保存/ })).toBeVisible();
    expect(screen.queryByRole('heading', { name: '调价预览' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('工作表'), { target: { value: '可用' } });
    expect(await screen.findByRole('heading', { name: '调价预览' })).toBeVisible();
    expect(previewPostCalls(fetchMock)).toHaveLength(2);
  });

  it('keeps unmatched export and catalog creation links scoped to the intended admin route', async () => {
    const preview = makePreview({
      unmatchedCount: 1,
      total: 2,
      items: [makeChanged('item-1', 'CAT-1'), { id: 'missing-1', catalogNumber: 'MISSING-1', status: 'unmatched' }],
    });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    expect(await screen.findByText('请先导出未匹配货号 CSV，直接到商品库批量导入建档；缺少商品名或品牌的行请先补齐，完成后重新预览。')).toBeVisible();
    expect(screen.getByRole('link', { name: /前往商品库批量建档/ })).toHaveAttribute('href', '/admin/products');
    expect(screen.getByRole('link', { name: '导出未匹配货号 CSV' })).toHaveAttribute(
      'href', '/api/admin/pricing-adjustments/plans/plan-1/export?filter=unmatched',
    );
    expect(screen.queryByRole('button', { name: /新增商品|创建商品|批量建档/ })).not.toBeInTheDocument();
    expect(previewPostCalls(fetchMock)).toHaveLength(1);
  });

  it('uses the authenticated template route and displays a sign-in error if authorization expires', async () => {
    const path = '/api/admin/pricing-adjustments/template';
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === path) return jsonResponse({ error: 'Unauthorized' }, 401);
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    fireEvent.click(screen.getByRole('button', { name: '下载 Excel 模板' }));
    expect(await screen.findByText('请重新登录后再试。')).toBeVisible();
    expect(callsFor(fetchMock, path)).toHaveLength(1);
  });

  it('resolves an ambiguous match through /match and retains the manuallyResolved snapshot across filters and pages', async () => {
    const reviewItem = {
      id: 'review-1',
      catalogNumber: 'AMB-1',
      status: 'review',
      importedName: '表格商品名',
      fields: { catalogNumber: 'AMB-1', brand: '', spec: '', name: '表格商品名', price: 88 },
    };
    const initial = makePreview({ changedCount: 0, matchedCount: 0, reviewCount: 1, total: 1, items: [reviewItem] });
    const resolved = makePreview({
      total: 40,
      changedCount: 1,
      matchedCount: 1,
      reviewCount: 0,
      items: [makeChanged('resolved-1', 'AMB-1', { manuallyResolved: true, brand: '品牌 A' })],
    });
    let previewCount = 0;
    const fetchMock = installPricingFetch(async (url, init) => {
      if (url.pathname === previewPath) return jsonResponse({ preview: previewCount++ ? resolved : initial });
      if (url.pathname === matchPath) {
        const request = bodyOf<{ catalogItems: CatalogPriceItem[] }>(init);
        const item = request.catalogItems?.[0];
        if (item?.brand === '品牌 A') return jsonResponse({ matches: [{ catalogNumber: 'AMB-1', matched: true, name: '商品 A', candidateBrands: ['品牌 A', '品牌 B'] }] });
        return jsonResponse({ matches: [{ catalogNumber: 'AMB-1', matched: false, ambiguous: true, candidateBrands: ['品牌 A', '品牌 B'] }] });
      }
      if (url.pathname === '/api/admin/pricing-adjustments/plans/plan-1') {
        const page = Number(url.searchParams.get('page') || '1');
        const current = previewCount > 1 ? resolved : { ...initial, items: [] };
        return jsonResponse({ preview: { ...current, page } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    fireEvent.click(await screen.findByRole('button', { name: '核对匹配' }));
    const brandSelect = await screen.findByLabelText('匹配品牌');
    fireEvent.change(brandSelect, { target: { value: '品牌 A' } });
    fireEvent.click(screen.getByRole('button', { name: '核对所选商品' }));
    expect(await screen.findByText((text) => text.includes('选定商品') && text.includes('商品 A'))).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '确认匹配' }));
    expect(await screen.findByText('已确认匹配 · 品牌 A')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /未匹配/ }));
    expect(await screen.findByText('当前筛选没有记录')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '按人工匹配重新预览' }));
    await waitFor(() => expect(previewPostCalls(fetchMock)).toHaveLength(2));
    const decision = JSON.parse(String((previewPostCalls(fetchMock)[1].init?.body as FormData).get('manuallyResolved')));
    expect(decision).toEqual([expect.objectContaining({
      source: expect.objectContaining({ catalogNumber: 'AMB-1', name: '表格商品名' }),
      brand: '品牌 A',
      manuallyResolved: true,
    })]);
    expect(await screen.findByText('人工确认')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /将调价/ }));
    await waitFor(() => expect(callsFor(fetchMock, '/api/admin/pricing-adjustments/plans/plan-1')).toHaveLength(2));
    expect(screen.getByText('人工确认')).toBeVisible();
    expect(screen.getByRole('button', { name: '下一页' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => expect(callsFor(fetchMock, '/api/admin/pricing-adjustments/plans/plan-1')).toHaveLength(3));
    expect(callsFor(fetchMock, '/api/admin/pricing-adjustments/plans/plan-1')[2].url.searchParams.get('page')).toBe('2');
    expect(screen.getByText('人工确认')).toBeVisible();
  });

  it('searches rule metadata dynamically and submits only the scoped supported fields', async () => {
    const preview = makePreview({ mode: 'rule', selectedSheet: undefined, sheets: undefined });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      throw new Error(`Unexpected ${url}`);
    }, {
      metaHandler: async (url) => url.searchParams.get('search') === '搜索品牌'
        ? jsonResponse({ ...defaultMeta, brands: ['搜索品牌结果'], canEditCostPrice: true })
        : jsonResponse({ ...defaultMeta }),
    });
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '规则批量调价' }));
    expect(await screen.findByRole('heading', { name: '规则调价' })).toBeVisible();
    const search = screen.getByRole('searchbox', { name: '搜索品牌' });
    fireEvent.change(search, { target: { value: '搜索品牌' } });
    expect(await screen.findByRole('option', { name: '搜索品牌结果' })).toBeVisible();
    expect(callsFor(fetchMock, metaPath).at(-1)?.url.searchParams.get('search')).toBe('搜索品牌');
    fireEvent.change(screen.getByLabelText('品牌范围'), { target: { value: '搜索品牌结果' } });
    fireEvent.change(search, { target: { value: '另一品牌' } });
    await waitFor(() => expect(callsFor(fetchMock, metaPath).at(-1)?.url.searchParams.get('search')).toBe('另一品牌'));
    expect(screen.getByLabelText('品牌范围')).toHaveValue('搜索品牌结果');
    const categorySelect = screen.getByRole('listbox', { name: /分类范围/ }) as HTMLSelectElement;
    categorySelect.options[0].selected = true;
    fireEvent.change(categorySelect);
    const specSelect = screen.getByRole('listbox', { name: /规格范围/ }) as HTMLSelectElement;
    specSelect.options[0].selected = true;
    fireEvent.change(specSelect);
    fireEvent.change(screen.getByLabelText('调整比例（%）'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: '生成调价预览' }));
    await waitFor(() => expect(callsFor(fetchMock, previewPath, 'POST')).toHaveLength(1));
    expect(bodyOf(callsFor(fetchMock, previewPath, 'POST')[0].init)).toEqual({
      scope: 'category',
      priceField: 'price',
      mode: 'percent',
      direction: 'increase',
      amount: 5,
      includeVariants: true,
      brand: '搜索品牌结果',
      categories: ['抗体'],
      specs: ['100 μL'],
      catalogNumbers: [],
    });
    expect(screen.getByRole('combobox', { name: '价格字段' })).toHaveValue('price');
    expect(screen.queryByRole('option', { name: '促销价' })).not.toBeInTheDocument();
  });

  it('requires the explicit two-step full-site confirmation before requesting a rule preview', async () => {
    const preview = makePreview({ mode: 'rule' });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '规则批量调价' }));
    fireEvent.change(await screen.findByLabelText('调整比例（%）'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '生成调价预览' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请选择至少一个调价范围');
    expect(previewPostCalls(fetchMock)).toHaveLength(0);
    fireEvent.click(screen.getByLabelText('我确认执行全站调价'));
    fireEvent.click(screen.getByRole('button', { name: '生成调价预览' }));
    const dialog = await screen.findByRole('dialog', { name: '确认执行全站调价' });
    expect(previewPostCalls(fetchMock)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认并生成预览' }));
    await waitFor(() => expect(previewPostCalls(fetchMock)).toHaveLength(1));
    const body = bodyOf(previewPostCalls(fetchMock)[0].init);
    expect(body).toMatchObject({ scope: 'category', confirmSiteWide: true, amount: 3 });
    expect(body).not.toHaveProperty('brand');
    expect(body).not.toHaveProperty('categories');
    expect(body).not.toHaveProperty('specs');
    expect(body).not.toHaveProperty('catalogNumbers');
  });

  it('hides cost price when metadata denies it and still exposes only the four supported price fields', async () => {
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview: makePreview({ mode: 'rule' }) });
      throw new Error(`Unexpected ${url}`);
    }, { meta: { canReadCostPrice: false, canEditCostPrice: false } });
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '规则批量调价' }));
    const field = await screen.findByRole('combobox', { name: '价格字段' });
    expect(within(field).getAllByRole('option')).toHaveLength(3);
    expect(screen.queryByRole('option', { name: '进货价' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: '货号范围（可选）' }), { target: { value: 'CAT-1' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '同时调整主商品下符合筛选条件的规格' }));
    fireEvent.change(screen.getByLabelText('调整比例（%）'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: '生成调价预览' }));
    const table = await screen.findByRole('table', { name: '预览价格变更' });
    expect(within(table).queryByRole('columnheader', { name: '进货价' })).not.toBeInTheDocument();
    const priceColumns = within(table).getAllByRole('columnheader').map(column => column.textContent);
    expect(priceColumns).toEqual(['执行', '货号 / 商品', '目录价', '市场价', '最低成交价', '状态与风险']);
    expect(bodyOf(previewPostCalls(fetchMock)[0].init)).not.toHaveProperty('promotionalPrice');
    expect(bodyOf(previewPostCalls(fetchMock)[0].init)).toMatchObject({ catalogNumbers: ['CAT-1'], includeVariants: false });
  });

  it('hides cost price and blocks a cost plan when metadata fails to load', async () => {
    const preview = makePreview({
      hasCostPriceChanges: true,
      changedCount: 1,
      items: [makeChanged('cost-item', 'COST-1', { changedFields: ['costPrice'], afterPrices: { costPrice: 45 } })],
    });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      throw new Error(`Unexpected ${url}`);
    }, { metaHandler: async () => jsonResponse({ error: 'metadata unavailable' }, 503) });
    showPage();
    await uploadFile();
    const table = await screen.findByRole('table', { name: '预览价格变更' });
    expect(within(table).queryByRole('columnheader', { name: '进货价' })).not.toBeInTheDocument();
    expect((await screen.findAllByRole('alert')).some(alert => alert.textContent?.includes('进货价权限状态加载失败'))).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '权限失败测试' } });
    expect(screen.getByRole('button', { name: '确认执行调价' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '确认执行调价' }));
    expect(callsFor(fetchMock, applyPath, 'POST')).toHaveLength(0);
  });

  it.each([
    ['loading', '正在确认进货价权限'],
    ['malformed', '进货价权限状态加载失败'],
    ['readOnly', '当前账号无权编辑进货价'],
  ])('blocks off-page cost changes when metadata is %s', async (status, message) => {
    const preview = makePreview({ hasCostPriceChanges: true, changedCount: 2, pageSize: 1 });
    const fetchMock = installPricingFetch(async url => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      throw new Error(`Unexpected ${url}`);
    }, { metaHandler: () => {
      if (status === 'loading') return new Promise<Response>(() => {});
      return jsonResponse({ ...defaultMeta, canEditCostPrice: status === 'readOnly' ? false : undefined });
    } });
    showPage();
    await uploadFile();
    await screen.findByRole('table', { name: '预览价格变更' });
    expect(screen.getByText(new RegExp(message))).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '权限测试' } });
    expect(screen.getByRole('button', { name: '确认执行调价' })).toBeDisabled();
    expect(callsFor(fetchMock, applyPath, 'POST')).toHaveLength(0);
  });

  it('shows and applies a cost plan after metadata confirms read and edit permission', async () => {
    const preview = makePreview({
      hasCostPriceChanges: true,
      changedCount: 1,
      items: [makeChanged('cost-item', 'COST-1', { changedFields: ['costPrice'], afterPrices: { costPrice: 45 } })],
    });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      if (url.pathname === applyPath) return jsonResponse({ result: { batchId: 'batch-cost', status: 'applied', appliedItems: 1, totalItems: 1, nextChunkIndex: null } });
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    const table = await screen.findByRole('table', { name: '预览价格变更' });
    expect(within(table).getByRole('columnheader', { name: '进货价' })).toBeVisible();
    expect(screen.queryByText(/进货价权限状态加载失败|无权编辑进货价|无权查看进货价/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '允许进货价调价' } });
    const execute = screen.getByRole('button', { name: '确认执行调价' });
    expect(execute).toBeEnabled();
    fireEvent.click(execute);
    await waitFor(() => expect(callsFor(fetchMock, applyPath, 'POST')).toHaveLength(1));
    expect(await screen.findByText('调价完成 · 已执行 1 / 1 条')).toBeVisible();
  });

  it('requests server paging and warning, changed, unmatched filters while enforcing risk and write gates', async () => {
    const changed = makeChanged('item-1', 'CAT-1', {
      warnings: ['BELOW_MINIMUM_SALE_PRICE', 'LARGE_PRICE_SWING', 'ACTIVE_PROMOTION_CONFLICT'],
      afterPrices: { originalPrice: 120, price: 60, costPrice: 40, minimumSalePrice: 80 },
    });
    const base = makePreview({
      total: 40,
      changedCount: 2,
      unmatchedCount: 3,
      reviewCount: 1,
      riskSummary: { BELOW_MINIMUM_SALE_PRICE: 1, LARGE_PRICE_SWING: 1, ACTIVE_PROMOTION_CONFLICT: 1 },
      items: [changed, { id: 'missing', catalogNumber: 'MISSING-1', status: 'unmatched' }],
    });
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview: base });
      if (url.pathname === '/api/admin/pricing-adjustments/plans/plan-1') {
        return jsonResponse({ preview: { ...base, page: Number(url.searchParams.get('page') || 1) } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    expect(await screen.findByText('市场价低于最低成交价')).toBeVisible();
    expect(screen.getByText('价格变动超过 30%')).toBeVisible();
    expect(screen.getByText('与进行中的促销冲突')).toBeVisible();
    expect(screen.getByRole('link', { name: '导出风险 CSV' })).toHaveAttribute('href', '/api/admin/pricing-adjustments/plans/plan-1/export?filter=warnings');
    for (const [label, filter] of [['风险提示', 'warnings'], ['未匹配', 'unmatched'], ['将调价', 'changed']]) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(label) }));
      await waitFor(() => expect(callsFor(fetchMock, '/api/admin/pricing-adjustments/plans/plan-1').at(-1)?.url.searchParams.get('filter')).toBe(filter));
    }
    const reason = screen.getByRole('textbox', { name: '调价原因（必填）' });
    fireEvent.change(reason, { target: { value: '确认风险后执行' } });
    const execute = screen.getByRole('button', { name: '确认执行调价' });
    expect(execute).toBeDisabled();
    fireEvent.click(screen.getByLabelText('我已核对风险，确认继续调价'));
    expect(execute).toBeEnabled();
  });

  it('keeps applicable changes read-only for accounts without pricing.write', async () => {
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview: makePreview() });
      throw new Error(`Unexpected ${url}`);
    }, { permissions: ['pricing.read'] });
    showPage();
    await uploadFile();
    expect(await screen.findByText('当前账号没有调价执行权限。')).toBeVisible();
    expect(screen.getByRole('button', { name: '确认执行调价' })).toBeDisabled();
    expect(screen.queryByRole('checkbox', { name: /执行 CAT-1/ })).not.toBeInTheDocument();
    expect(previewPostCalls(fetchMock)).toHaveLength(1);
  });

  it('blocks a writable plan with no price changes after entering an apply reason', async () => {
    installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview: makePreview({ changedCount: 0, items: [] }) });
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    fireEvent.change(await screen.findByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '本期调整' } });
    expect(screen.getByRole('button', { name: '确认执行调价' })).toBeDisabled();
  });

  it('applies six-plus sequential chunks with one initial MFA step-up and no per-chunk prompts', async () => {
    const total = 601;
    const preview = makePreview({
      total: total + 1,
      matchedCount: total + 1,
      changedCount: total + 1,
      items: [makeChanged('item-1', 'CAT-1'), makeChanged('item-2', 'CAT-2'), makeChanged('item-3', 'CAT-3')],
    });
    const applyCalls: Array<{ body: Record<string, unknown>; init?: RequestInit }> = [];
    const fetchMock = installPricingFetch(async (url, init) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      if (url.pathname === batchesPath) return jsonResponse({ page: 1, pageSize: 20, total: 1, batches: [makeBatch()] });
      if (url.pathname === `${batchesPath}/batch-1`) return jsonResponse(makeBatchDetail());
      if (url.pathname === applyPath) {
        applyCalls.push({ body: bodyOf(init), init });
        if (applyCalls.length === 1) return jsonResponse({ error: 'Admin MFA required' }, 403);
        if (applyCalls.length === 2) return jsonResponse({ result: { batchId: 'batch-1', status: 'applying', appliedItems: 100, totalItems: total, nextChunkIndex: 1 } });
        const chunkIndex = Number(applyCalls.at(-1)?.body.chunkIndex);
        return chunkIndex < 6
          ? jsonResponse({ result: { batchId: 'batch-1', status: 'applying', appliedItems: (chunkIndex + 1) * 100, totalItems: total, nextChunkIndex: chunkIndex + 1 } })
          : jsonResponse({ result: { batchId: 'batch-1', status: 'applied', appliedItems: total, totalItems: total, nextChunkIndex: null } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    await screen.findByRole('heading', { name: '调价预览' });
    fireEvent.click(screen.getByRole('checkbox', { name: /执行 CAT-2/ }));
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '分块调价' } });
    fireEvent.click(screen.getByRole('button', { name: '确认执行调价' }));
    const firstMfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    fireEvent.click(within(firstMfa).getByRole('button', { name: '测试验证并继续' }));
    expect(await screen.findByText(/调价完成 · 已执行 601 \/ 601 条/)).toBeVisible();
    expect(screen.getByRole('progressbar', { name: '调价执行进度' })).toHaveValue(601);
    expect(testState.mfaSerial).toBe(1);
    expect(screen.queryByRole('dialog', { name: '管理员身份确认' })).not.toBeInTheDocument();
    expect(applyCalls).toHaveLength(8);
    expect(applyCalls.map(call => call.body.chunkIndex)).toEqual([0, 0, 1, 2, 3, 4, 5, 6]);
    expect(applyCalls[0].body).toMatchObject({ planId: 'plan-1', chunkSize: 100, reason: '分块调价', confirmRisks: false, excludedItemIds: ['item-2'], chunkIndex: 0 });
    expect(applyCalls[1].body).toMatchObject({ planId: 'plan-1', chunkSize: 100, reason: '分块调价', excludedItemIds: ['item-2'], chunkIndex: 0 });
    expect(applyCalls[1].body).not.toHaveProperty('batchId');
    expect(applyCalls[1].init?.headers).toEqual(expect.objectContaining({ 'x-step-up-token': 'test-grant-1' }));
    expect(applyCalls.slice(2).every(({ init }) => !(init?.headers as Record<string, string> | undefined)?.['x-step-up-token'])).toBe(true);
    expect(applyCalls.slice(2).every(({ body }) => body.batchId === 'batch-1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '查看本批次' }));
    expect(screen.getByRole('tab', { name: '调价历史与回滚' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('dialog', { name: '调价批次 · batch-1' })).toBeVisible();
    expect(callsFor(fetchMock, `${batchesPath}/batch-1`)).toHaveLength(1);
  });

  it('renews MFA once for the same later chunk after a direct request gets a step-up response', async () => {
    const preview = makePreview({ total: 101, matchedCount: 101, changedCount: 101 });
    const applyCalls: Array<{ body: Record<string, unknown>; init?: RequestInit }> = [];
    const fetchMock = installPricingFetch(async (url, init) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      if (url.pathname === applyPath) {
        applyCalls.push({ body: bodyOf(init), init });
        if (applyCalls.length === 1) return jsonResponse({ error: 'Admin MFA required' }, 403);
        if (applyCalls.length === 2) return jsonResponse({ result: { batchId: 'batch-1', status: 'applying', appliedItems: 100, totalItems: 101, nextChunkIndex: 1 } });
        if (applyCalls.length === 3) return jsonResponse({ error: '安全验证已失效，请重新验证' }, 403);
        return jsonResponse({ result: { batchId: 'batch-1', status: 'applied', appliedItems: 101, totalItems: 101, nextChunkIndex: null } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    await screen.findByRole('heading', { name: '调价预览' });
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '续期测试' } });
    fireEvent.click(screen.getByRole('button', { name: '确认执行调价' }));
    const firstMfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    fireEvent.click(within(firstMfa).getByRole('button', { name: '测试验证并继续' }));
    const renewalMfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    expect(screen.getByText('已执行 100 / 101 条')).toBeVisible();
    fireEvent.click(within(renewalMfa).getByRole('button', { name: '测试验证并继续' }));
    expect(await screen.findByText(/调价完成 · 已执行 101 \/ 101 条/)).toBeVisible();
    expect(testState.mfaSerial).toBe(2);
    expect(applyCalls).toHaveLength(4);
    expect(applyCalls.map(call => call.body.chunkIndex)).toEqual([0, 0, 1, 1]);
    expect(applyCalls[1].init?.headers).toEqual(expect.objectContaining({ 'x-step-up-token': 'test-grant-1' }));
    expect(applyCalls[3].init?.headers).toEqual(expect.objectContaining({ 'x-step-up-token': 'test-grant-2' }));
    expect((applyCalls[2].init?.headers as Record<string, string> | undefined)?.['x-step-up-token']).toBeUndefined();
    expect(applyCalls.slice(2).every(({ body }) => body.batchId === 'batch-1')).toBe(true);
    expect(callsFor(fetchMock, applyPath, 'POST')).toHaveLength(4);
  });

  it('preserves a partially executed rule plan and resumes the same chunk after a connection failure', async () => {
    const preview = makePreview({ planId: 'partially-applied-plan', mode: 'rule', changedCount: 101, matchedCount: 101, total: 101 });
    let applyAttempts = 0;
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      if (url.pathname === applyPath) {
        applyAttempts += 1;
        if (applyAttempts === 2) throw new TypeError('Network failed before receipt');
        return jsonResponse({ result: {
          batchId: 'batch-1', status: applyAttempts === 1 ? 'applying' : 'applied',
          appliedItems: applyAttempts === 1 ? 100 : 101, totalItems: 101, nextChunkIndex: applyAttempts === 1 ? 1 : null,
        } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    fireEvent.click(screen.getByRole('button', { name: '规则批量调价' }));
    fireEvent.change(screen.getByRole('textbox', { name: '货号范围（可选）' }), { target: { value: '001 A, 003' } });
    fireEvent.change(screen.getByLabelText('调整比例（%）'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: '生成调价预览' }));
    fireEvent.change(await screen.findByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '冻结的原因' } });
    fireEvent.click(screen.getByRole('button', { name: '确认执行调价' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('连接中断');
    expect(screen.getByText('已执行 100 / 101 条')).toBeVisible();
    expect(screen.getByRole('button', { name: '生成调价预览' })).toBeDisabled();
    expect(screen.getByLabelText('调整比例（%）')).toBeDisabled();
    expect(bodyOf(previewPostCalls(fetchMock)[0].init)).toMatchObject({ catalogNumbers: ['001 A', '003'] });

    fireEvent.click(screen.getByRole('button', { name: '结束本次预览' }));
    const closeDialog = await screen.findByRole('dialog', { name: '结束本次调价预览？' });
    expect(within(closeDialog).getByText(/已收到 100 条的执行回执/)).toBeVisible();
    fireEvent.click(within(closeDialog).getByRole('button', { name: '保留预览' }));
    fireEvent.click(screen.getByRole('button', { name: '继续执行调价' }));
    expect(await screen.findByText(/调价完成 · 已执行 101 \/ 101 条/)).toBeVisible();
    const requests = callsFor(fetchMock, applyPath, 'POST').map(({ init }) => bodyOf(init));
    expect(requests.map(body => body.chunkIndex)).toEqual([0, 1, 1]);
    expect(requests[1]).toEqual(requests[2]);
    expect(requests[2]).toMatchObject({ planId: preview.planId, batchId: 'batch-1', reason: '冻结的原因' });
    expect(screen.getByRole('button', { name: '生成调价预览' })).toBeEnabled();
  });

  it('shows the authenticator setup gate returned by apply without invoking native dialogs', async () => {
    const preview = makePreview();
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === previewPath) return jsonResponse({ preview });
      if (url.pathname === applyPath) return jsonResponse({ error: 'Admin authenticator policy required' }, 403);
      throw new Error(`Unexpected ${url}`);
    });
    showPage();
    await uploadFile();
    await screen.findByRole('heading', { name: '调价预览' });
    fireEvent.change(screen.getByRole('textbox', { name: '调价原因（必填）' }), { target: { value: '需绑定验证器' } });
    fireEvent.click(screen.getByRole('button', { name: '确认执行调价' }));
    expect(await screen.findByRole('link', { name: '前往安全设置' })).toHaveAttribute('href', '/account/security');
    expect(screen.getByRole('alert')).toHaveTextContent('绑定验证器应用');
    expect(callsFor(fetchMock, applyPath, 'POST')).toHaveLength(1);
  });

  it('filters and pages batch history, opens server-backed detail, and renders risk and supported field labels', async () => {
    const batch = makeBatch();
    const detail = makeBatchDetail();
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === batchesPath) return jsonResponse({ page: Number(url.searchParams.get('page') || 1), pageSize: Number(url.searchParams.get('pageSize') || 20), total: 41, batches: [batch] });
      if (url.pathname === `${batchesPath}/batch-1`) return jsonResponse({ ...detail, page: Number(url.searchParams.get('page') || 1) });
      throw new Error(`Unexpected ${url}`);
    });
    showPage('/admin/pricing-adjustments?tab=batches');
    expect(await screen.findByText('batch-1')).toBeVisible();
    expect(screen.getByText('市场价低于最低成交价 · 1')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: '方式' }), { target: { value: 'rule' } });
    await waitFor(() => expect(callsFor(fetchMock, batchesPath).at(-1)?.url.searchParams.get('mode')).toBe('rule'));
    fireEvent.change(screen.getByRole('combobox', { name: '状态' }), { target: { value: 'applied' } });
    await waitFor(() => expect(callsFor(fetchMock, batchesPath).at(-1)?.url.searchParams.get('status')).toBe('applied'));
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索调价批次' }), { target: { value: 'batch-1' } });
    await waitFor(() => expect(callsFor(fetchMock, batchesPath).at(-1)?.url.searchParams.get('search')).toBe('batch-1'));
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => expect(callsFor(fetchMock, batchesPath).at(-1)?.url.searchParams.get('page')).toBe('2'));

    fireEvent.click(screen.getByRole('button', { name: '查看批次 batch-1' }));
    const drawer = await screen.findByRole('dialog', { name: /调价批次 · batch-1/ });
    expect(within(drawer).getByText('年度目录调价')).toBeVisible();
    expect(within(drawer).getByText('进货价')).toBeVisible();
    expect(within(drawer).getByText('市场价低于最低成交价')).toBeVisible();
    fireEvent.click(within(drawer).getByRole('button', { name: '下一页' }));
    await waitFor(() => expect(callsFor(fetchMock, `${batchesPath}/batch-1`).at(-1)?.url.searchParams.get('page')).toBe('2'));
  });

  it('renders the manual-match badge only for batch items marked manuallyResolved', async () => {
    const batch = makeBatch();
    const base = makeBatchDetail();
    const detail = {
      ...base,
      items: [
        { ...base.items[0], manuallyResolved: true },
        { ...base.items[0], id: 'item-2', catalogNumber: 'CAT-2', manuallyResolved: false },
      ],
    };
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === batchesPath) return jsonResponse({ page: 1, pageSize: 20, total: 1, batches: [batch] });
      if (url.pathname === `${batchesPath}/batch-1`) return jsonResponse(detail);
      throw new Error(`Unexpected ${url}`);
    });
    showPage('/admin/pricing-adjustments?tab=batches&batchId=batch-1');
    const drawer = await screen.findByRole('dialog', { name: /调价批次 · batch-1/ });
    expect(within(drawer).getAllByText('人工匹配')).toHaveLength(1);
    expect(callsFor(fetchMock, `${batchesPath}/batch-1`)).toHaveLength(1);
  });

  it('cancels drift review without a second write, then uses skip_drifted with a fresh MFA grant and refreshes detail', async () => {
    let batch = makeBatch();
    const detail = makeBatchDetail();
    let rollbackCount = 0;
    const fetchMock = installPricingFetch(async (url) => {
      if (url.pathname === batchesPath) return jsonResponse({ page: 1, pageSize: 20, total: 1, batches: [batch] });
      if (url.pathname === `${batchesPath}/batch-1`) return jsonResponse({ ...detail, batch });
      if (url.pathname === `${batchesPath}/batch-1/rollback`) {
        rollbackCount += 1;
        if (rollbackCount === 1 || rollbackCount === 3) {
          return jsonResponse({ code: 'PRICE_DRIFT_DETECTED', drifted: [{ sku: 'CAT-1', field: 'price', expectedAfter: 105, currentLive: 109 }] }, 409);
        }
        if (rollbackCount === 2 || rollbackCount === 4) return jsonResponse({ error: 'Admin MFA required' }, 403);
        batch = { ...batch, status: 'partially_rolled_back', rolledBackItems: 1 };
        return jsonResponse({ result: { batchId: 'batch-1', status: 'partially_rolled_back', rolledBackItems: 1, updatedCount: 1, drifted: [{ sku: 'CAT-1', field: 'price', expectedAfter: 105, currentLive: 109 }] } });
      }
      throw new Error(`Unexpected ${url}`);
    });
    showPage('/admin/pricing-adjustments?tab=batches&batchId=batch-1');
    const drawer = await screen.findByRole('dialog', { name: /调价批次 · batch-1/ });
    fireEvent.click(within(drawer).getByRole('button', { name: /回滚本批次/ }));
    let confirm = await screen.findByRole('dialog', { name: /回滚这个调价批次|回滚本批次调价/ });
    fireEvent.change(within(confirm).getByRole('textbox', { name: /回滚原因/ }), { target: { value: '核对漂移' } });
    fireEvent.click(within(confirm).getByRole('button', { name: '确认回滚' }));
    let drift = await screen.findByRole('dialog', { name: /检测到价格漂移|价格已发生二次变动/ });
    expect(within(drift).getByText(/CAT-1/)).toBeVisible();
    expect(within(drift).getByText(/预期/)).toBeVisible();
    fireEvent.click(within(drift).getByRole('button', { name: /取消回滚/ }));
    expect(rollbackCount).toBe(1);

    fireEvent.click(within(drawer).getByRole('button', { name: /回滚本批次/ }));
    confirm = await screen.findByRole('dialog', { name: /回滚这个调价批次|回滚本批次调价/ });
    fireEvent.change(within(confirm).getByRole('textbox', { name: /回滚原因/ }), { target: { value: '核对漂移' } });
    fireEvent.click(within(confirm).getByRole('button', { name: '确认回滚' }));
    const secondMfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    fireEvent.click(within(secondMfa).getByRole('button', { name: '测试验证并继续' }));
    drift = await screen.findByRole('dialog', { name: /检测到价格漂移|价格已发生二次变动/ });
    fireEvent.click(within(drift).getByRole('button', { name: /跳过漂移/ }));
    const thirdMfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    expect(screen.queryByRole('dialog', { name: '价格已发生二次变动（漂移）' })).not.toBeInTheDocument();
    fireEvent.click(within(thirdMfa).getByRole('button', { name: '测试验证并继续' }));
    expect(await screen.findByText(/批次已回滚 1 条/)).toBeVisible();
    expect(await within(drawer).findByText('部分回滚')).toBeVisible();
    expect(await within(screen.getByRole('region', { name: '调价批次历史' })).findByText('部分回滚')).toBeVisible();
    expect(rollbackCount).toBe(5);
    const rollbackCalls = callsFor(fetchMock, `${batchesPath}/batch-1/rollback`, 'POST');
    expect(rollbackCalls.map(({ init }) => bodyOf(init))).toEqual([
      { reason: '核对漂移', onDrift: 'reject' },
      { reason: '核对漂移', onDrift: 'reject' },
      { reason: '核对漂移', onDrift: 'reject' },
      { reason: '核对漂移', onDrift: 'skip_drifted' },
      { reason: '核对漂移', onDrift: 'skip_drifted' },
    ]);
    expect(rollbackCalls[2].init?.headers).toEqual(expect.objectContaining({ 'x-step-up-token': 'test-grant-1' }));
    expect(rollbackCalls[4].init?.headers).toEqual(expect.objectContaining({ 'x-step-up-token': 'test-grant-2' }));
    expect(callsFor(fetchMock, `${batchesPath}/batch-1`)).toHaveLength(2);
    expect(callsFor(fetchMock, applyPath, 'POST')).toHaveLength(0);
  });
});
