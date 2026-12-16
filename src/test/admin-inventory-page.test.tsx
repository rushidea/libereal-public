import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import InventoryPage from '@/app/admin/inventory/page';
import { ToastProvider } from '@/context/ToastContext';

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  function subscribe(listener: () => void) {
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  }
  return {
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
  };
});

vi.mock('next/link', () => ({
  default: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

const inventoryPath = '/api/admin/inventory';
const catalogPath = '/api/admin/inventory/catalog';
const supplierPath = inventoryPath + '/supplier';
const syncPath = supplierPath + '/sync';
const product = { id: 'product-1', catalogNumber: 'CAT-01', name: '合成试剂', brand: '示例品牌', category: '试剂' };
const variant = { id: 'variant-1', catalogNumber: 'CAT-01/50', spec: '50 mL', salesUnit: '盒', isActive: true };
const account = {
  id: 'account-1', productId: product.id, variantId: variant.id, product, variant, stockMode: 'hybrid',
  actualQuantity: 8, reservedQuantity: 3, availableQuantity: 5, inboundQuantity: 2, shippedQuantity: 0, batchCount: 1,
  alerts: { expired: true, expiring_soon: false, low_stock: true, quarantined: true },
};
const batch = {
  id: 'batch-1', batchNumber: 'LOT-1', receiptType: 'purchase', supplierRef: 'PO-15',
  expiryDate: '2099-01-01T00:00:00.000Z', expiryStatus: 'valid', status: 'active',
  quantity: 8, reservedQuantity: 3, availableQuantity: 5,
};
const detail = { ...account, batches: [batch], transactionTotal: 0, transactions: [] };
const transaction = {
  id: 'transaction-1', type: 'ship', batchNumber: 'LOT-1', orderId: 'order-12', actorId: 'operator-3',
  quantity: -2, actualBefore: 8, actualAfter: 6, reservedBefore: 3, reservedAfter: 1,
  availableBefore: 5, availableAfter: 5, inboundBefore: 2, inboundAfter: 2,
  shippedBefore: 0, shippedAfter: 2, reason: '订单发货扣减库存', createdAt: '2026-12-01T10:00:00.000Z',
};
const alertCounts = { all: 48, expiring_soon: 4, expired: 3, low_stock: 10, reserved: 7, inbound: 2 };
const supplierRow = {
  id: 'supplier-account', productId: product.id, variantId: variant.id, product, variant, stockMode: 'hybrid',
  supplierStatus: 'limited', supplierQuantity: 9, supplierLeadTime: '3 天', supplierStatusLocked: false,
  supplierSyncedAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
};

function ownList(params: URLSearchParams, overrides = {}) {
  return Response.json({
    accounts: [account], alertCounts, total: alertCounts.all,
    page: Number(params.get('page')) || 1, pageSize: Number(params.get('pageSize')) || 25,
    ...overrides,
  });
}

function parseBody(init?: RequestInit) {
  return JSON.parse(String(init?.body));
}

function mockInventory(override?: (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined, permissions = ['inventory.read', 'inventory.write', 'products.read']) {
  const fetchMock = vi.fn(async (resource: string, init?: RequestInit) => {
    const url = new URL(resource, window.location.origin);
    const custom = override?.(url, init);
    if (custom) return custom;
    const { pathname, searchParams } = url;
    if (pathname === '/api/admin/access') return Response.json({ permissions });
    if (pathname === '/api/admin/products/meta') return Response.json({ brands: [product.brand], categories: [{ name: product.category }] });
    if (pathname === catalogPath) return Response.json({ products: [{ ...product, spec: null, salesUnit: null, variants: [variant] }], pagination: { total: 1 } });
    if (pathname === '/api/auth/security/step-up') {
      if (init?.method !== 'POST') return Response.json({ methods: ['totp'], preferredMethod: 'totp' });
      return parseBody(init).challengeId ? Response.json({ grantToken: 'test-grant' }) : Response.json({ challengeId: 'test-challenge' });
    }
    if (pathname === inventoryPath && !init?.method) {
      return searchParams.has('accountId') ? Response.json({ account: detail }) : ownList(searchParams);
    }
    if (pathname === supplierPath && !init?.method) {
      return Response.json({ accounts: [supplierRow], page: Number(searchParams.get('page')), pageSize: Number(searchParams.get('pageSize')), total: 1 });
    }
    throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function showPage(url = '/admin/inventory') {
  window.history.replaceState(null, '', url);
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, 'replaceState').mockImplementation((data, unused, target) => {
    replaceState(data, unused, target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  vi.spyOn(window, 'prompt').mockReturnValue(null);
  render(<ToastProvider><InventoryPage /></ToastProvider>);
}

type InventoryFetch = ReturnType<typeof mockInventory>;
function callsFor(fetchMock: InventoryFetch, path: string, method = 'GET') {
  return fetchMock.mock.calls.flatMap(([resource, init]) => {
    const url = new URL(resource, window.location.origin);
    return url.pathname === path && (init?.method ?? 'GET') === method ? [{ url, init }] : [];
  });
}

async function verifyMfa() {
  fireEvent.click(await screen.findByRole('button', { name: '开始验证' }));
  fireEvent.change(await screen.findByRole('textbox', { name: '验证器应用中的验证码' }), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: '验证并继续' }));
}

async function openAccount() {
  const button = await screen.findByRole('button', { name: product.name });
  fireEvent.click(button.closest('tr')!);
  return screen.findByRole('dialog');
}

async function openWizard() {
  fireEvent.click(screen.getByRole('tab', { name: '厂家同步库存' }));
  fireEvent.click(await screen.findByRole('button', { name: '厂家批量同步' }));
  return screen.findByRole('dialog', { name: '同步厂家库存' });
}

const feedRecords = [{ brand: product.brand, catalogNumber: variant.catalogNumber, supplierStatus: 'limited', supplierQuantity: 12 }];
const preview = {
  dryRun: true, matchedCount: 3, updatedCount: 0, lockedSkippedCount: 1, unmatchedCount: 1,
  rows: [
    { ...feedRecords[0], productId: product.id, variantId: variant.id, status: 'preview', operation: 'update',
      before: { supplierStatus: 'in_stock', supplierQuantity: 9, supplierLeadTime: null },
      changes: { supplierStatus: 'limited', supplierQuantity: 12 } },
    { brand: product.brand, catalogNumber: 'NEW-01', productId: 'product-2', status: 'preview', operation: 'create', before: null,
      changes: { supplierStatus: 'limited', supplierQuantity: 3 } },
    { brand: product.brand, catalogNumber: 'LOCKED-01', productId: 'product-3', status: 'locked' },
    { brand: product.brand, catalogNumber: 'MISSING-01', status: 'unmatched' },
  ],
};

describe('admin inventory workbench', () => {
  afterEach(() => {
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(window.prompt).not.toHaveBeenCalled();
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('keeps inventory and receipt surfaces free of native browser dialogs', () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(window, 'prompt').mockReturnValue(null);
    for (const relativePath of [
      'src/app/admin/inventory/page.tsx',
      'src/components/admin/inventory/OwnReceiptModal.tsx',
    ]) {
      const source = readFileSync(resolve(process.cwd(), relativePath), 'utf8');
      expect(source).not.toMatch(/\b(?:window\.)?(?:confirm|alert|prompt)\s*\(/);
    }
  });

  it('hydrates the SKU search before the first request and links back to the filtered catalog', async () => {
    const fetchMock = mockInventory();
    showPage('/admin/inventory?search=CAT-01%2F50');
    expect(screen.getByRole('searchbox', { name: '搜索自有现货' })).toHaveValue('CAT-01/50');
    const row = (await screen.findByRole('button', { name: product.name })).closest('tr')!;
    expect(row).toHaveTextContent('CAT-01/50 · 50 mL · 盒');
    expect(row).toHaveTextContent('已过期');
    expect(row).toHaveTextContent('低库存');
    expect(row).toHaveTextContent('有隔离批次');
    expect(within(row).getByRole('link', { name: '查看商品' })).toHaveAttribute('href', '/admin/products?search=CAT-01%2F50');
    const [request] = callsFor(fetchMock, inventoryPath);
    expect(callsFor(fetchMock, inventoryPath)).toHaveLength(1);
    expect(Object.fromEntries(request.url.searchParams)).toEqual({ search: 'CAT-01/50', alert: 'all', page: '1', pageSize: '25' });
  });

  it('switches alert cards, resets pagination, and keeps the URL in sync with batch-number searches', async () => {
    const fetchMock = mockInventory((url) => {
      if (url.pathname === inventoryPath && url.searchParams.get('search') === 'LOT-2') {
        return ownList(url.searchParams, { accounts: [], total: 0 });
      }
    });
    showPage();
    const stats = within(screen.getByRole('group', { name: '自有现货统计' }));
    expect(stats.getByRole('button', { name: /全部现货账户/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(await screen.findByRole('button', { name: '下一页' }));
    await waitFor(() => expect(callsFor(fetchMock, inventoryPath).at(-1)?.url.searchParams.get('page')).toBe('2'));
    const expiredCard = stats.getByRole('button', { name: /已过期/ });
    expect(expiredCard).toHaveTextContent('3');
    fireEvent.click(expiredCard);
    await waitFor(() => expect(Object.fromEntries(callsFor(fetchMock, inventoryPath).at(-1)!.url.searchParams))
      .toMatchObject({ alert: 'expired', page: '1' }));
    expect(stats.getByRole('button', { name: /已过期/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(stats.getByRole('button', { name: /已过期/ }));
    await waitFor(() => expect(callsFor(fetchMock, inventoryPath).at(-1)?.url.searchParams.get('alert')).toBe('all'));

    const search = screen.getByRole('searchbox', { name: '搜索自有现货' });
    fireEvent.change(search, { target: { value: 'LOT-2' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(await screen.findByText('没有找到匹配的库存账户')).toBeVisible();
    expect(new URLSearchParams(window.location.search).get('search')).toBe('LOT-2');
    expect(callsFor(fetchMock, inventoryPath).at(-1)?.url.searchParams.get('search')).toBe('LOT-2');
  });

  it('shows loading and then a genuine empty state without opening a drawer', async () => {
    let respond!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { respond = resolve; });
    mockInventory((url) => url.pathname === inventoryPath ? pending : undefined);
    showPage();
    expect(screen.getByRole('status')).toHaveTextContent('正在加载库存');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    respond(ownList(new URLSearchParams(), { accounts: [], total: 0 }));
    expect(await screen.findByText('暂无库存账户')).toBeVisible();
    expect(screen.queryByText('正在加载库存')).not.toBeInTheDocument();
  });

  it('keeps a newer search result when an earlier request resolves late', async () => {
    let respond!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { respond = resolve; });
    const fetchMock = mockInventory((url) => {
      if (url.pathname === inventoryPath && url.searchParams.get('search') === 'older') return pending;
    });
    showPage('/admin/inventory?search=older');
    const search = screen.getByRole('searchbox', { name: '搜索自有现货' });
    fireEvent.change(search, { target: { value: 'CAT-01' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: product.name })).toBeVisible();
    await act(async () => respond(ownList(new URLSearchParams(), { accounts: [], total: 0 })));
    expect(screen.getByRole('button', { name: product.name })).toBeVisible();
    expect(callsFor(fetchMock, inventoryPath)[0].init?.signal?.aborted).toBe(true);
  });

  it('shows distinct list and account load errors and retries without browser dialogs', async () => {
    let listAttempts = 0;
    let detailAttempts = 0;
    mockInventory((url) => {
      if (url.pathname !== inventoryPath) return;
      if (url.searchParams.has('accountId')) {
        if (detailAttempts++ === 0) return Response.json({ error: '库存账户不存在' }, { status: 404 });
      } else if (listAttempts++ === 0) return Response.json({ error: 'Forbidden' }, { status: 403 });
    });
    showPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('没有权限');
    expect(screen.queryByText('暂无库存账户')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    const dialog = await openAccount();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('库存账户不存在');
    fireEvent.click(within(dialog).getByRole('button', { name: /加载|重试/ }));
    expect(await within(dialog).findByText('LOT-1')).toBeVisible();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('table', { name: '自有现货账户' })).toBeVisible();
  });

  it('keeps inventory read-only without inventory.write on either tab', async () => {
    mockInventory(undefined, ['inventory.read', 'products.read']);
    showPage();
    const dialog = await openAccount();
    expect(await within(dialog).findByText('LOT-1')).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: /隔离/ })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭抽屉' }));
    expect(screen.queryByRole('button', { name: '+ 现货入库' })).not.toBeInTheDocument();
    const ownTab = screen.getByRole('tab', { name: '自有现货与批次' });
    fireEvent.keyDown(ownTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: '厂家同步库存' })).toHaveFocus();
    await screen.findByRole('link', { name: product.name });
    expect(screen.queryByRole('button', { name: '厂家批量同步' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^编辑/ })).not.toBeInTheDocument();
  });

  it('receives an expired lot into isolation for a catalog variant without an account, using real MFA replay', async () => {
    vi.setSystemTime(new Date('2026-12-12T03:00:00.000Z'));
    const catalogProduct = { ...product, id: 'new-product', name: '未开户合成商品', catalogNumber: 'NEW-01', variantCount: 1 };
    const catalogVariant = { ...variant, id: 'new-variant', catalogNumber: 'NEW-01-50' };
    const receivedAccount = {
      ...detail, productId: catalogProduct.id, variantId: catalogVariant.id, product: catalogProduct, variant: catalogVariant,
      id: 'new-account', batches: [{ ...batch, id: 'new-batch', batchNumber: 'NEW-LOT', status: 'quarantined', expiryStatus: 'expired' }],
    };
    let received = false;
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname === catalogPath) return Response.json({ products: [{ ...catalogProduct, variants: [catalogVariant] }], pagination: { total: 1 } });
      if (url.pathname === inventoryPath && init?.method === 'POST') {
        if (!parseBody(init).stepUpToken) return Response.json({ error: 'Admin MFA required' }, { status: 403 });
        received = true;
        return Response.json({ account: receivedAccount, batch: receivedAccount.batches[0] }, { status: 201 });
      }
      if (url.pathname === inventoryPath && received) {
        if (url.searchParams.get('accountId') === 'new-account') return Response.json({ account: receivedAccount });
        return ownList(url.searchParams, { accounts: [account, receivedAccount] });
      }
    }, ['inventory.read', 'inventory.write']);
    showPage();
    fireEvent.click(await screen.findByRole('button', { name: '+ 现货入库' }));
    const receipt = within(await screen.findByRole('dialog', { name: /入库/ }));
    const search = receipt.getByLabelText(/搜索商品/);
    fireEvent.change(search, { target: { value: catalogVariant.catalogNumber } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.click(await receipt.findByRole('button', { name: /未开户合成商品/ }));
    const spec = await receipt.findByRole('combobox', { name: '规格' });
    expect(within(spec).getByRole('option', { name: /NEW-01-50/ })).toBeInTheDocument();
    fireEvent.change(spec, { target: { value: catalogVariant.id } });
    fireEvent.change(receipt.getByRole('textbox', { name: '批次号' }), { target: { value: 'NEW-LOT' } });
    fireEvent.change(receipt.getByRole('spinbutton', { name: '入库数量' }), { target: { value: '4' } });
    fireEvent.change(receipt.getByRole('combobox', { name: '入库类型' }), { target: { value: 'return' } });
    fireEvent.change(receipt.getByRole('textbox', { name: /供应商/ }), { target: { value: 'REF-4' } });
    fireEvent.change(receipt.getByLabelText('有效期'), { target: { value: '2026-12-12' } });
    fireEvent.change(receipt.getByRole('textbox', { name: '入库原因' }), { target: { value: '退货验收' } });
    fireEvent.click(receipt.getByRole('button', { name: '确认入库' }));
    expect(receipt.getByRole('alert')).toHaveTextContent('隔离入库');
    expect(callsFor(fetchMock, inventoryPath, 'POST')).toHaveLength(0);
    fireEvent.click(receipt.getByRole('checkbox', { name: /隔离入库/ }));
    fireEvent.click(receipt.getByRole('button', { name: '确认入库' }));
    await verifyMfa();

    expect(await screen.findByText('NEW-LOT')).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveTextContent(catalogProduct.name);
    expect(callsFor(fetchMock, catalogPath)[0].url.searchParams.get('search')).toBe(catalogVariant.catalogNumber);
    expect(callsFor(fetchMock, inventoryPath).some(({ url }) => url.searchParams.get('accountId') === 'new-account')).toBe(true);
    const payload = {
      productId: catalogProduct.id, variantId: catalogVariant.id, batchNumber: 'NEW-LOT', quantity: 4, receiptType: 'return',
      supplierRef: 'REF-4', expiryDate: '2026-12-12', allowQuarantinedExpired: true, reason: '退货验收',
    };
    expect(callsFor(fetchMock, inventoryPath, 'POST').map(({ init }) => parseBody(init))).toEqual([payload, { ...payload, stepUpToken: 'test-grant' }]);
  });

  it('quarantines a batch with confirmation and reads filtered, paginated ledger snapshots', async () => {
    let quarantined = false;
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname === inventoryPath + '/batch' && init?.method === 'PATCH') {
        quarantined = true;
        return Response.json({ account: detail, batch: { ...batch, status: 'quarantined' } });
      }
      if (url.pathname === inventoryPath && url.searchParams.has('accountId') && quarantined) {
        return Response.json({ account: { ...detail, batches: [{ ...batch, status: 'quarantined', availableQuantity: 0 }] } });
      }
      if (url.pathname === inventoryPath + '/transactions') {
        const receipt = { ...transaction, id: 'receipt-1', type: 'receipt', quantity: 4, orderId: null, reason: '批次入库 · return' };
        const transactions = url.searchParams.get('type') === 'ship' ? [transaction] : [transaction, receipt];
        return Response.json({ page: Number(url.searchParams.get('page')), pageSize: Number(url.searchParams.get('pageSize')), total: 30,
          transactions });
      }
    });
    showPage();
    const dialog = within(await openAccount());
    expect(dialog.getByRole('tab', { name: /批次明细/ })).toHaveAttribute('aria-selected', 'true');
    expect(await dialog.findByText('LOT-1')).toBeVisible();
    expect(dialog.getByText(/PO-15/)).toBeVisible();

    fireEvent.click(dialog.getByRole('button', { name: /^隔离$/ }));
    const confirmation = within(await screen.findByRole('dialog', { name: /确认隔离/ }));
    fireEvent.change(confirmation.getByRole('textbox', { name: /操作原因/ }), { target: { value: '待质检' } });
    fireEvent.click(confirmation.getByRole('button', { name: '确认隔离' }));
    expect(await dialog.findByRole('button', { name: '解除隔离' })).toBeVisible();
    expect(parseBody(callsFor(fetchMock, inventoryPath + '/batch', 'PATCH')[0]?.init)).toMatchObject({
      action: 'quarantine', batchId: batch.id, quarantined: true, reason: '待质检',
    });

    fireEvent.click(dialog.getByRole('tab', { name: /台账流水/ }));
    expect(await dialog.findByText('退货入库')).toBeVisible();
    const shipRow = within(dialog.getByRole('link', { name: 'order-12' }).closest('tr')!);
    expect(shipRow.getByText(/operator-3/)).toBeVisible();
    expect(shipRow.getByText('LOT-1')).toBeVisible();
    expect(shipRow.getByText('-2')).toBeVisible();
    expect(shipRow.getByText('实际 8 → 6')).toBeVisible();
    expect(shipRow.getByRole('link', { name: 'order-12' })).toHaveAttribute('href', '/admin/orders?search=order-12');
    fireEvent.change(dialog.getByRole('combobox', { name: '流水类型' }), { target: { value: 'ship' } });
    const order = dialog.getByRole('textbox', { name: /订单/ });
    fireEvent.change(order, { target: { value: 'order-12' } });
    fireEvent.keyDown(order, { key: 'Enter' });
    await waitFor(() => expect(Object.fromEntries(callsFor(fetchMock, inventoryPath + '/transactions').at(-1)!.url.searchParams)).toMatchObject({
      accountId: account.id, type: 'ship', orderId: 'order-12', page: '1',
    }));
    fireEvent.click(await dialog.findByRole('button', { name: '下一页' }));
    await waitFor(() => expect(callsFor(fetchMock, inventoryPath + '/transactions').at(-1)?.url.searchParams.get('page')).toBe('2'));
  });

  it('uses the adjustment tab to patch actual and inbound stock on a batchless account', async () => {
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname !== inventoryPath) return;
      if (init?.method === 'PATCH') return Response.json({ account: detail });
      if (url.searchParams.has('accountId')) return Response.json({ account: { ...detail, batches: [], batchCount: 0 } });
    });
    showPage();
    const dialog = within(await openAccount());
    expect(await dialog.findByText(/暂无批次/)).toBeVisible();
    fireEvent.click(dialog.getByRole('tab', { name: '出入库·报损·盘点·隔离' }));
    fireEvent.change(dialog.getByRole('spinbutton', { name: '实际库存' }), { target: { value: '10' } });
    fireEvent.change(dialog.getByRole('spinbutton', { name: '采购在途' }), { target: { value: '6' } });
    fireEvent.change(dialog.getByRole('textbox', { name: '调整原因' }), { target: { value: '月末盘点' } });
    fireEvent.click(dialog.getByRole('button', { name: '保存调整' }));
    await waitFor(() => expect(callsFor(fetchMock, inventoryPath, 'PATCH')).toHaveLength(1));
    expect(parseBody(callsFor(fetchMock, inventoryPath, 'PATCH')[0].init)).toMatchObject({
      productId: product.id, variantId: variant.id, actualQuantity: 10, inboundQuantity: 6, reason: '月末盘点',
    });
  });

  it('requires an explicit stocktake target and confirms zero for the selected batch', async () => {
    const second = { ...batch, id: 'batch-2', batchNumber: 'LOT-2', reservedQuantity: 0, availableQuantity: 8 };
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname === inventoryPath + '/batch' && init?.method === 'PATCH') return Response.json({ batch: { ...second, quantity: 0 } });
      if (url.pathname === inventoryPath && url.searchParams.has('accountId')) return Response.json({ account: { ...detail, batches: [batch, second] } });
    });
    showPage();
    const dialog = within(await openAccount());
    await dialog.findByRole('heading', { name: 'LOT-2' });
    fireEvent.click(dialog.getByRole('tab', { name: '出入库·报损·盘点·隔离' }));
    fireEvent.change(dialog.getByRole('combobox', { name: '操作批次' }), { target: { value: second.id } });
    fireEvent.click(dialog.getByRole('button', { name: '盘点' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('请填写盘点目标数量');
    expect(callsFor(fetchMock, inventoryPath + '/batch', 'PATCH')).toHaveLength(0);

    fireEvent.change(dialog.getByRole('spinbutton', { name: '操作数量' }), { target: { value: '0' } });
    fireEvent.click(dialog.getByRole('button', { name: '盘点' }));
    const confirmation = within(await screen.findByRole('dialog', { name: '确认盘点' }));
    expect(confirmation.getByText(/目标数量：0/)).toHaveTextContent('LOT-2');
    fireEvent.change(confirmation.getByRole('textbox', { name: /操作原因/ }), { target: { value: '盘点确认为空' } });
    fireEvent.click(confirmation.getByRole('button', { name: '确认盘点' }));
    await waitFor(() => expect(callsFor(fetchMock, inventoryPath + '/batch', 'PATCH')).toHaveLength(1));
    expect(parseBody(callsFor(fetchMock, inventoryPath + '/batch', 'PATCH')[0].init)).toMatchObject({
      batchId: second.id, action: 'stocktake', quantity: 0, reason: '盘点确认为空',
    });
  });

  it('applies supplier filters and saves an edit with the API’s supplier fields', async () => {
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname === supplierPath && init?.method === 'PATCH') return Response.json({ account: supplierRow });
    });
    showPage();
    fireEvent.click(screen.getByRole('tab', { name: '厂家同步库存' }));
    await screen.findByRole('button', { name: '编辑 CAT-01/50' });
    const toolbar = within(screen.getByRole('group', { name: '筛选工具栏' }));
    const search = toolbar.getByRole('searchbox', { name: '搜索厂家库存' });
    fireEvent.change(search, { target: { value: 'CAT-01' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(await toolbar.findByRole('combobox', { name: '品牌' }), { target: { value: product.brand } });
    fireEvent.change(toolbar.getByRole('combobox', { name: '分类' }), { target: { value: product.category } });
    fireEvent.change(toolbar.getByRole('combobox', { name: '厂家货态' }), { target: { value: 'limited' } });
    fireEvent.change(toolbar.getByRole('combobox', { name: '库存模式' }), { target: { value: 'hybrid' } });
    fireEvent.change(toolbar.getByRole('combobox', { name: '锁定状态' }), { target: { value: 'false' } });

    await waitFor(() => expect(Object.fromEntries(callsFor(fetchMock, supplierPath).at(-1)!.url.searchParams)).toMatchObject({
      search: 'CAT-01', brand: product.brand, category: product.category, supplierStatus: 'limited', stockMode: 'hybrid', locked: 'false', page: '1',
    }));
    fireEvent.click(await screen.findByRole('button', { name: '编辑 CAT-01/50' }));
    const edit = within(screen.getByRole('dialog'));
    fireEvent.change(edit.getByRole('combobox', { name: '库存模式' }), { target: { value: 'supplier_sync' } });
    fireEvent.change(edit.getByRole('combobox', { name: '厂家货态' }), { target: { value: 'inquiry' } });
    fireEvent.change(edit.getByRole('spinbutton', { name: '厂家数量' }), { target: { value: '' } });
    fireEvent.change(edit.getByRole('textbox', { name: '厂家货期' }), { target: { value: '5 天' } });
    fireEvent.click(edit.getByRole('checkbox', { name: '锁定厂家货态' }));
    fireEvent.change(edit.getByRole('textbox', { name: '操作原因' }), { target: { value: '人工核对' } });
    const initialListCalls = callsFor(fetchMock, supplierPath).length;
    fireEvent.click(edit.getByRole('button', { name: '保存厂家库存' }));

    await waitFor(() => expect(callsFor(fetchMock, supplierPath).length).toBeGreaterThan(initialListCalls));
    expect(parseBody(callsFor(fetchMock, supplierPath, 'PATCH')[0]?.init)).toEqual({
      productId: product.id, variantId: variant.id, reason: '人工核对', expectedUpdatedAt: supplierRow.updatedAt,
      stockMode: 'supplier_sync', supplierStatus: 'inquiry', supplierQuantity: null, supplierLeadTime: '5 天', supplierStatusLocked: true,
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([supplierRow, { ...supplierRow, id: null, updatedAt: null }])('sends version $updatedAt with dirty supplier fields and refreshes after a conflict', async (row) => {
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname === supplierPath && !init?.method) {
        return Response.json({ accounts: [row], page: 1, pageSize: 25, total: 1 });
      }
      if (url.pathname === supplierPath && init?.method === 'PATCH') {
        return Response.json({ code: 'INVENTORY_CONFLICT', error: 'INVENTORY_CONFLICT' }, { status: 409 });
      }
    });
    showPage();
    fireEvent.click(screen.getByRole('tab', { name: '厂家同步库存' }));
    fireEvent.click(await screen.findByRole('button', { name: '编辑 CAT-01/50' }));
    const edit = within(screen.getByRole('dialog'));
    fireEvent.change(edit.getByRole('textbox', { name: '厂家货期' }), { target: { value: '6 天' } });
    fireEvent.change(edit.getByRole('textbox', { name: '操作原因' }), { target: { value: '并发测试' } });
    const initialListCalls = callsFor(fetchMock, supplierPath).length;
    fireEvent.click(edit.getByRole('button', { name: '保存厂家库存' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(parseBody(callsFor(fetchMock, supplierPath, 'PATCH')[0]?.init)).toEqual({
      productId: product.id, variantId: variant.id, reason: '并发测试', expectedUpdatedAt: row.updatedAt,
      supplierLeadTime: '6 天',
    });
    expect(await screen.findByText('库存已更新，请刷新并核对最新数据后重试。')).toBeVisible();
    await waitFor(() => expect(callsFor(fetchMock, supplierPath).length).toBeGreaterThan(initialListCalls));
  });

  it.each([
    ['stock.csv', 'text/csv'],
    ['stock.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['stock.json', 'application/json'],
  ])('previews %s as multipart, then applies the same file and refreshes', async (filename, mimeType) => {
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname !== syncPath) return;
      const form = init?.body as FormData;
      return Response.json(form.get('dryRun') === 'true' ? preview : { ...preview, dryRun: false, updatedCount: 2 });
    });
    showPage();
    const wizard = within(await openWizard());
    const file = new File(['synthetic stock fixture'], filename, { type: mimeType, lastModified: 456 });
    fireEvent.change(wizard.getByRole('textbox', { name: '同步来源' }), { target: { value: 'manufacturer-test' } });
    fireEvent.change(wizard.getByLabelText(/同步文件/), { target: { files: [file] } });
    expect(wizard.queryByRole('button', { name: '确认并执行同步' })).not.toBeInTheDocument();
    fireEvent.click(wizard.getByRole('button', { name: '生成预览' }));
    expect(await wizard.findByText('匹配目标')).toBeVisible();
    expect(wizard.getByText('锁定跳过')).toBeVisible();
    expect(wizard.getAllByText('未匹配').length).toBeGreaterThan(0);
    expect(wizard.getByText('预计新建')).toBeVisible();
    expect(wizard.getByText('预计更新')).toBeVisible();
    expect(wizard.getByText('MISSING-01')).toBeVisible();
    expect(callsFor(fetchMock, syncPath, 'POST')).toHaveLength(1);

    const initialListCalls = callsFor(fetchMock, supplierPath).length;
    fireEvent.click(wizard.getByRole('button', { name: '确认并执行同步' }));
    await waitFor(() => expect(callsFor(fetchMock, supplierPath).length).toBeGreaterThan(initialListCalls));
    const forms = callsFor(fetchMock, syncPath, 'POST').map(({ init }) => init?.body as FormData);
    expect(forms.map((form) => form.get('dryRun'))).toEqual(['true', 'false']);
    for (const form of forms) {
      expect(form.get('source')).toBe('manufacturer-test');
      expect(form.get('file')).toMatchObject({ name: filename, size: file.size, type: mimeType });
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('rejects stale pasted JSON previews and replays the confirmed records with an MFA grant', async () => {
    const fetchMock = mockInventory((url, init) => {
      if (url.pathname !== syncPath) return;
      const body = parseBody(init);
      if (body.dryRun) return Response.json(preview);
      const header = new Headers(init?.headers).get('x-step-up-token');
      return body.stepUpToken || header
        ? Response.json({ ...preview, dryRun: false, updatedCount: 2 })
        : Response.json({ error: 'Admin MFA required' }, { status: 403 });
    });
    showPage();
    const wizard = within(await openWizard());
    fireEvent.change(wizard.getByRole('textbox', { name: '同步来源' }), { target: { value: 'paste-feed' } });
    fireEvent.click(wizard.getByRole('radio', { name: '粘贴 JSON' }));
    const json = () => wizard.getByRole('textbox', { name: 'JSON 数据' });
    fireEvent.change(json(), { target: { value: JSON.stringify(feedRecords) } });
    fireEvent.click(wizard.getByRole('button', { name: '生成预览' }));
    fireEvent.click(await wizard.findByRole('button', { name: '返回修改' }));
    const replacement = [{ ...feedRecords[0], supplierQuantity: 14 }];
    fireEvent.change(json(), { target: { value: JSON.stringify(replacement) } });
    expect(wizard.queryByRole('button', { name: '确认并执行同步' })).not.toBeInTheDocument();
    fireEvent.click(wizard.getByRole('button', { name: '生成预览' }));
    fireEvent.click(await wizard.findByRole('button', { name: '确认并执行同步' }));
    await verifyMfa();

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const requests = callsFor(fetchMock, syncPath, 'POST');
    expect(requests.map(({ init }) => parseBody(init))).toMatchObject([
      { source: 'paste-feed', dryRun: true, records: feedRecords },
      { source: 'paste-feed', dryRun: true, records: replacement },
      { source: 'paste-feed', dryRun: false, records: replacement },
      { source: 'paste-feed', dryRun: false, records: replacement },
    ]);
    expect(parseBody(requests[3].init).stepUpToken ?? new Headers(requests[3].init?.headers).get('x-step-up-token')).toBe('test-grant');
    expect(await screen.findByText(/厂家库存同步完成/)).toBeVisible();
  });
});
