import { parseProductImportSheet } from '@/components/admin/products/product-import-sheet';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminProductsPage from '@/app/admin/products/page';
import { ToastProvider } from '@/context/ToastContext';

vi.mock('next/link', () => ({
  default: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const inventory = {
  actualQuantity: 7, availableQuantity: 5, reservedQuantity: 2, inboundQuantity: 10, shippedQuantity: 0,
  accountCount: 1, source: 'accounts',
};
const listProduct = {
  id: 'product_1', catalogNumber: 'CAT-1', name: '合成商品', brand: '测试品牌', category: '一抗',
  isListed: true, hazardous: false, pricingMode: 'fixed', deletedAt: null, price: 150, originalPrice: 180,
  minimumSalePrice: 80, costPrice: 321.75, inventory, variantCount: 1, variantPriceRange: { min: 120, max: 120 },
  activePromotions: [{ id: 'promo-1', name: '测试活动', state: 'active', includesProduct: true, variantIds: [] }],
};
const detailProduct = {
  ...listProduct, pmids: ['12345678'], cofaUrl: 'https://example.test/coa.pdf', lotNumber: 'LOT-9',
  stockQuantity: 5, applications: ['WB'], reactivity: ['Human'], inventoryAccounts: [],
  variants: [{
    id: 'variant_1', catalogNumber: 'CAT-1-50', spec: '50 µL', price: 120, costPrice: 77.25,
    minimumSalePrice: 90, baseQuantity: 1, isActive: true,
  }],
  priceBreaks: [{ id: 'term-1', label: '供货协议 内部结算', baseQuantity: 1, costAmount: 77.25 }],
};

function mockCatalog(
  permissions: string[] = ['products.read', 'products.write', 'pricing.write'],
  override?: (url: string, init?: RequestInit) => Response | undefined,
) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const response = override?.(url, init);
    if (response) return response;
    if (url.startsWith('/api/admin/access')) return Response.json({ permissions });
    if (url === '/api/admin/products/meta') return Response.json({
      brands: ['动态品牌', '测试品牌'], categories: [{ name: '一抗', sub: [{ name: 'WB抗体', child: ['合成分类'] }] }],
    });
    if (url === '/api/admin/products/product_1') return Response.json({ product: detailProduct });
    return Response.json({
      products: [listProduct], pagination: { page: 1, pageSize: 30, total: 1, totalPages: 1 },
      stats: { totalProducts: 1, listed: 1, unlisted: 0, hazardous: 0, missingOriginalPrice: 0, trash: 0 },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function showPage() {
  return render(<ToastProvider><AdminProductsPage /></ToastProvider>);
}

async function editProduct() {
  fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
  return screen.findByRole('tab', { name: '基础与上架' });
}

describe('admin products page', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('uses the inventory link’s catalog number in its initial product query', async () => {
    const fetchMock = mockCatalog();
    window.history.replaceState(null, '', '/admin/products?search=CAT-1-50');
    showPage();

    expect(screen.getByRole('searchbox', { name: '搜索商品' })).toHaveValue('CAT-1-50');
    await screen.findByText('合成商品');
    const requests = fetchMock.mock.calls.filter(([url]) => url.startsWith('/api/admin/products?'));
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0][0], window.location.origin).searchParams.get('search')).toBe('CAT-1-50');
  });

  it('blocks saving when the product detail request fails', async () => {
    const fetchMock = mockCatalog(undefined, (url) => url === '/api/admin/products/product_1'
      ? Response.json({ error: '商品详情加载失败，请重试。' }, { status: 500 }) : undefined);
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('商品详情加载失败');
    expect(screen.queryByRole('button', { name: '保存商品' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('shows inventory read-only and saves only dirty product fields', async () => {
    const fetchMock = mockCatalog(undefined, (_url, init) => init?.method === 'PUT' ? Response.json({ product: detailProduct }) : undefined);
    showPage();
    await editProduct();
    expect(screen.getByRole('button', { name: '保存商品' })).toBeDisabled();
    fireEvent.click(screen.getByRole('tab', { name: '专业属性与文档' }));
    expect(screen.getByText('库存摘要')).toBeVisible();
    expect(screen.getByRole('link', { name: '前往库存与批次' })).toHaveAttribute('href', '/admin/inventory?search=CAT-1');
    expect(screen.queryByLabelText('库存数量')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('批号')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('有效期')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'PMID' })).toHaveValue('12345678');
    fireEvent.change(screen.getByRole('textbox', { name: 'CoA 链接' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, args]) => args?.method === 'PUT')).toBe(true));
    const call = fetchMock.mock.calls.find(([, args]) => args?.method === 'PUT');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ id: 'product_1', cofaUrl: null });
  });

  it('hides purchase cost and internal supply terms for product-only roles', async () => {
    mockCatalog(['products.read', 'products.write']);
    showPage();
    await editProduct();
    expect(screen.queryByRole('columnheader', { name: '进货价' })).not.toBeInTheDocument();
    expect(screen.queryByText(/321\.75/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '价格与活动' }));
    expect(screen.getByRole('spinbutton', { name: '最低成交价' })).toHaveValue(80);
    expect(screen.getByRole('spinbutton', { name: '最低成交价' })).toBeDisabled();
    expect(screen.queryByRole('spinbutton', { name: '进货价' })).not.toBeInTheDocument();
    expect(screen.queryByText('供货协议 内部结算')).not.toBeInTheDocument();
    expect(screen.queryByText('固定促销价')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /包装规格/ }));
    expect(screen.getByRole('spinbutton', { name: '最低成交价' })).toHaveValue(90);
    expect(screen.queryByRole('spinbutton', { name: '进货价' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('进价税基')).toBeNull();
    expect(screen.queryByLabelText('进价税率')).toBeNull();
    expect(screen.queryByText(/77\.25/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '规格库存' })).toHaveAttribute('href', '/admin/inventory?search=CAT-1-50');
  });

  it.each(['pricing.read', 'finance.read'])('shows read-only costs and supply terms to %s', async (permission) => {
    mockCatalog(['products.read', permission]);
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '查看' }));
    fireEvent.click(await screen.findByRole('tab', { name: '价格与活动' }));
    expect(screen.getByRole('spinbutton', { name: '进货价' })).toHaveValue(321.75);
    expect(screen.getByRole('spinbutton', { name: '进货价' })).toBeDisabled();
    expect(screen.getByText(/供货协议 内部结算/)).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: /包装规格/ }));
    expect(screen.getByRole('spinbutton', { name: '进货价' })).toHaveValue(77.25);
  });

  it('deactivates a package without echoing either its prices or sibling membership', async () => {
    const fetchMock = mockCatalog(['products.read', 'products.write'], (_url, init) => init?.method === 'PUT'
      ? Response.json({ product: detailProduct }) : undefined);
    showPage();
    await editProduct();
    fireEvent.click(screen.getByRole('tab', { name: /包装规格/ }));
    expect(screen.queryByRole('button', { name: '新增规格' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除规格' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: '启用规格' }));
    fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, args]) => args?.method === 'PUT')).toBe(true));
    const call = fetchMock.mock.calls.find(([, args]) => args?.method === 'PUT');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      id: 'product_1', variants: [{ id: 'variant_1', isActive: false }], removedVariantIds: [],
    });
  });

  it('creates a product with the dynamic taxonomy and clears nullable prices when editing', async () => {
    const fetchMock = mockCatalog(undefined, (_url, init) => init?.method === 'POST' || init?.method === 'PUT'
      ? Response.json({ product: detailProduct }) : undefined);
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '新增商品' }));
    const drawer = within(screen.getByRole('dialog'));
    expect(document.querySelector('datalist option[value="动态品牌"]')).toBeInTheDocument();
    fireEvent.change(drawer.getByLabelText('货号'), { target: { value: 'NEW-ADMIN' } });
    fireEvent.change(drawer.getByLabelText('产品名称'), { target: { value: '新商品' } });
    fireEvent.change(drawer.getByLabelText('品牌'), { target: { value: '自主输入品牌' } });
    fireEvent.change(drawer.getByLabelText('一级分类'), { target: { value: '一抗' } });
    fireEvent.change(drawer.getByLabelText('二级分类'), { target: { value: 'WB抗体' } });
    fireEvent.change(drawer.getByLabelText('三级分类'), { target: { value: '合成分类' } });
    fireEvent.click(drawer.getByRole('tab', { name: '价格与活动' }));
    fireEvent.change(drawer.getByLabelText('日常售价'), { target: { value: '15' } });
    fireEvent.click(drawer.getByRole('button', { name: '保存商品' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const create = fetchMock.mock.calls.find(([, args]) => args?.method === 'POST');
    expect(JSON.parse(String(create?.[1]?.body))).toMatchObject({
      catalogNumber: 'NEW-ADMIN', brand: '自主输入品牌', type: '合成分类', price: 15, isListed: false,
    });

    await editProduct();
    fireEvent.click(screen.getByRole('tab', { name: '价格与活动' }));
    expect(screen.getByRole('link', { name: '前往促销活动' })).toHaveAttribute('href', '/admin/promotions');
    fireEvent.change(screen.getByRole('spinbutton', { name: '最低成交价' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const update = fetchMock.mock.calls.find(([, args]) => args?.method === 'PUT');
    expect(JSON.parse(String(update?.[1]?.body))).toEqual({ id: 'product_1', minimumSalePrice: null });
  });

  it('saves product and variant cost tax fields separately', async () => {
    const fetchMock = mockCatalog(['products.read', 'products.write', 'pricing.read', 'pricing.write']);
    showPage();
    await editProduct();
    fireEvent.click(screen.getByRole('tab', { name: '价格与活动' }));
    fireEvent.change(screen.getByRole('combobox', { name: '进价税基' }), { target: { value: 'excluded' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: '进价税率' }), { target: { value: '0.13' } });
    fireEvent.click(screen.getByRole('tab', { name: /包装规格/ }));
    fireEvent.change(screen.getByRole('combobox', { name: '进价税基' }), { target: { value: 'included' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: '进价税率' }), { target: { value: '0.06' } });
    fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const update = fetchMock.mock.calls.find(([, args]) => args?.method === 'PUT');
    expect(JSON.parse(String(update?.[1]?.body))).toMatchObject({
      costTaxBasis: 'excluded', costVatRate: 0.13, variants: [{ id: 'variant_1', costTaxBasis: 'included', costVatRate: 0.06 }],
    });
  });

  it('imports optional tax columns and rejects rates above one', () => {
    const { drafts, issues } = parseProductImportSheet([
      ['货号', '商品名称', '品牌', '进价税基', 'costVatRate'],
      ['A', '示例', '合成', '未税进价', 0.13], ['B', '示例', '合成', 'included', 13],
    ]);
    expect(drafts).toMatchObject([{ costTaxBasis: 'excluded', costVatRate: 0.13 }]);
    expect(issues).toHaveLength(1);
  });

  it('performs a confirmed batch unlisting and an individually confirmed soft deletion', async () => {
    const fetchMock = mockCatalog(undefined, (_url, init) => {
      if (init?.method === 'PATCH') return Response.json({ updatedCount: 1, skippedCount: 0 });
      if (init?.method === 'DELETE') return Response.json({ success: true });
    });
    showPage();
    fireEvent.click(await screen.findByRole('checkbox', { name: '选择 CAT-1' }));
    fireEvent.click(await screen.findByRole('button', { name: '批量下架' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '下架' }));
    const patch = fetchMock.mock.calls.find(([, args]) => args?.method === 'PATCH');
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ action: 'unlist', ids: ['product_1'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(await screen.findByRole('button', { name: '移入回收站' }));
    expect(fetchMock.mock.calls.some(([, args]) => args?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '移入回收站' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/product_1', expect.objectContaining({ method: 'DELETE' })));
  });

  it('uses server filters and debounces search without fetching on each keystroke', async () => {
    const fetchMock = mockCatalog();
    showPage();
    await screen.findByText('CAT-1');
    const search = screen.getByRole('searchbox', { name: '搜索商品' });
    fireEvent.change(search, { target: { value: 'CAT' } });
    fireEvent.change(search, { target: { value: 'CAT-50' } });
    expect(fetchMock.mock.calls.some(([url]) => url.includes('search=CAT'))).toBe(false);
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes('search=CAT-50'))).toBe(true));
    fireEvent.click(within(screen.getByRole('group', { name: '商品统计' })).getByRole('button', { name: /回收站/ }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes('listing=trash'))).toBe(true));
  });

  it('replays the dirty save with an MFA grant through the shared dialog', async () => {
    const fetchMock = mockCatalog(undefined, (url, init) => {
      if (String(url).startsWith('/api/auth/security/step-up')) {
        if (init?.method !== 'POST') return Response.json({ methods: ['totp'], preferredMethod: 'totp' });
        const value = JSON.parse(String(init.body));
        return value.challengeId ? Response.json({ grantToken: 'synthetic-grant' }) : Response.json({ challengeId: 'synthetic-challenge' });
      }
      if (init?.method === 'PUT') {
        const value = JSON.parse(String(init.body));
        return value.stepUpToken ? Response.json({ product: detailProduct }) : Response.json({ error: 'Admin MFA required' }, { status: 403 });
      }
    });
    showPage();
    await editProduct();
    fireEvent.change(screen.getByRole('textbox', { name: '产品名称' }), { target: { value: '新名称' } });
    fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
    fireEvent.click(await screen.findByRole('button', { name: '开始验证' }));
    fireEvent.change(await screen.findByRole('textbox', { name: '验证器应用中的验证码' }), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '验证并继续' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, args]) => args?.method === 'PUT').map(([, args]) => JSON.parse(String(args?.body)))).toEqual([
      { id: 'product_1', name: '新名称' },
      { id: 'product_1', name: '新名称', stepUpToken: 'synthetic-grant' },
    ]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('parses a CSV, previews classification, and imports drafts by default', async () => {
    const fetchMock = mockCatalog(undefined, (url, init) => {
      if (url !== '/api/admin/products/import') return undefined;
      if (JSON.parse(String(init?.body)).action === 'preview-classify') return Response.json({
        suggestions: [{ catalogNumber: 'CSV-1', brand: '示例', category: '一抗', subcategory: 'WB抗体', source: 'automatic' }],
      });
      return Response.json({ result: { createdCount: 1, skippedCount: 0, failedCount: 0, classifiedCount: 1, fallbackCount: 0, unclassifiedCount: 0, isListed: false, skipped: [], failed: [] } });
    });
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '批量建品导入' }));
    const file = Object.assign(new File(['dummy'], 'test.csv', { type: 'text/csv' }), {
      text: async () => '商品货号,商品名称,品牌,目录价,日常售价,进货价,最低成交价\nCSV-1,表格商品,示例,20,17,5,12',
    });
    fireEvent.change(screen.getByLabelText('上传建品表格'), { target: { files: [file] } });
    await screen.findByText(/1 个商品待导入/);
    expect(screen.getByRole('combobox', { name: '导入后状态' })).toHaveValue('false');
    fireEvent.click(screen.getByRole('button', { name: '预览智能分类' }));
    expect(await screen.findByText('智能分类', { exact: true })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '导入为下架稿' }));
    expect(await screen.findByText('新建 1 个 · 跳过 0 个 · 失败 0 个')).toBeVisible();
    const [, run] = fetchMock.mock.calls.filter(([url]) => url === '/api/admin/products/import');
    expect(JSON.parse(String(run[1]?.body))).toMatchObject({
      action: 'import', isListed: false, drafts: [{ catalogNumber: 'CSV-1', originalPrice: 20, price: 17, costPrice: 5, minimumSalePrice: 12 }],
    });
  });

  it('parses an XLSX workbook and retains variant identity and all price columns', async () => {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('商品建档');
    sheet.addRow(['货号', '商品名称', '品牌', '规格货号', '规格名称', '规格目录价', '规格日常售价', '规格进货价', '规格最低成交价']);
    sheet.addRow(['0007', '合成表格商品', '示例', '0007-BOX', '盒装', 20, 17, 5, 12]);
    const bytes = await workbook.xlsx.writeBuffer();
    const fetchMock = mockCatalog(undefined, (url) => url === '/api/admin/products/import'
      ? Response.json({ suggestions: [{ catalogNumber: '0007', brand: '示例', category: null, source: 'unclassified' }] }) : undefined);
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '批量建品导入' }));
    const file = Object.assign(new File([], 'fixture.xlsx'), { arrayBuffer: async () => new Uint8Array(bytes).buffer });
    fireEvent.change(screen.getByLabelText('上传建品表格'), { target: { files: [file] } });
    await screen.findByText(/1 个商品待导入/);
    fireEvent.click(screen.getByRole('button', { name: '预览智能分类' }));
    expect(await screen.findByText('待分类')).toBeInTheDocument();
    const preview = fetchMock.mock.calls.find(([url]) => url === '/api/admin/products/import');
    expect(JSON.parse(String(preview?.[1]?.body))).toMatchObject({ drafts: [{
      catalogNumber: '0007', variants: [{ catalogNumber: '0007-BOX', originalPrice: 20, price: 17, costPrice: 5, minimumSalePrice: 12 }],
    }] });
  });
});
