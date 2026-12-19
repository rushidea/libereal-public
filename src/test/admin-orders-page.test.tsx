import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const navigation = vi.hoisted(() => ({ search: '', redirect: vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`); }) }));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(navigation.search),
  redirect: navigation.redirect,
}));

import ArchivedOrdersRedirectPage from '@/app/admin/orders/archived/page';
import AdminOrdersPage from '@/app/admin/orders/page';

const listOrder = {
  id: 'o1',
  email: 'zhang@test.com',
  name: '张三',
  institution: '清华大学',
  phone: '13800001111',
  subtotal: 10,
  total: 10,
  status: 'pending',
  createdAt: '2026-03-03T00:00:00.000Z',
  payment: null,
  receivable: null,
};

function listResponse(url: string) {
  const params = new URL(url, 'http://localhost').searchParams;
  return {
    orders: [listOrder],
    page: Number(params.get('page') || '1'),
    pageSize: 20,
    total: 40,
    statusCounts: {
      unpaid: 0,
      pending: 2,
      confirmed: 0,
      partially_shipped: 0,
      shipped: 1,
      completed: 0,
      cancelled: 0,
      closed: 0,
    },
    receivableSummary: params.get('receivable') === 'open' ? { count: 2, amount: 80.5 } : null,
  };
}

describe('admin active orders page', () => {
  afterEach(() => {
    cleanup();
    navigation.search = '';
    vi.unstubAllGlobals();
  });

  it('shows mixed selection, clears it across pages, and dispatches one request using only the current page', async () => {
    let finishPage!: (response: Response) => void;
    const pageTwo = new Promise<Response>((resolve) => { finishPage = resolve; });
    let finishArchive!: (response: Response) => void;
    const archive = new Promise<Response>((resolve) => { finishArchive = resolve; });
    const pageTwoData = { ...listResponse('/?page=2'), orders: [{ ...listOrder, id: 'page-two' }] };
    let pageTwoReads = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/admin/orders/archive' && init?.method === 'PATCH') return archive;
      if (url.includes('page=2') && ++pageTwoReads === 1) return pageTwo;
      if (url.includes('page=2')) return Promise.resolve(Response.json(pageTwoData));
      return Promise.resolve(Response.json({ ...listResponse(url), orders: [listOrder, { ...listOrder, id: 'page-one-second' }] }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminOrdersPage />);
    const region = await screen.findByRole('region', { name: /订单表格/ });
    const selectAll = within(region).getByRole('checkbox', { name: '全选本页订单' });
    fireEvent.click(within(region).getByRole('checkbox', { name: '选择订单 o1' }));
    expect(selectAll).toBePartiallyChecked();
    expect(screen.getByRole('region', { name: '批量操作' })).toHaveTextContent('已选 1 条');

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.queryByRole('region', { name: '批量操作' })).toBeNull();
    expect(selectAll).toBeDisabled();
    await act(async () => finishPage(Response.json(pageTwoData)));
    await waitFor(() => expect(selectAll).toBeEnabled());
    expect(selectAll).not.toBeChecked();

    fireEvent.click(selectAll);
    const toolbar = screen.getByRole('region', { name: '批量操作' });
    const archiveButton = within(toolbar).getByRole('button', { name: '批量归档' });
    fireEvent.click(archiveButton);
    const confirmDialog = await screen.findByRole('dialog', { name: '确认归档订单' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认归档' }));
    fireEvent.click(archiveButton);
    expect(archiveButton).toBeDisabled();
    const calls = fetchMock.mock.calls.filter(([url]) => url === '/api/admin/orders/archive');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({ orderIds: ['page-two'], action: 'archive' });
    await act(async () => finishArchive(Response.json({ success: true })));
    expect(screen.queryByRole('region', { name: '批量操作' })).toBeNull();
  });

  it('loads a page from the server, then sends search, status, paging, and detail requests', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/admin/orders/o1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            order: {
              ...listOrder,
              items: [{ id: 'item-1', name: '产品A', price: 10, quantity: 1 }],
              events: [],
              shipments: [],
            },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => listResponse(url) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminOrdersPage />);

    expect((await screen.findAllByText('张三')).length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('/api/admin/orders?page=1&pageSize=20'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /已发货/ }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('status=shipped'))).toBe(true);
    });

    fireEvent.change(screen.getByPlaceholderText(/搜索订单/), { target: { value: '清华' } });
    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('q=%E6%B8%85%E5%8D%8E'))).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('page=2'))).toBe(true);
    });

    fireEvent.click(screen.getAllByText('o1')[0]);
    expect((await screen.findAllByText('产品A')).length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('/api/admin/orders/o1'))).toBe(true);
  });

  it('requests the open receivable view from the address bar', async () => {
    navigation.search = 'view=receivable';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: 200,
      json: async () => listResponse(String(input)),
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminOrdersPage />);

    expect(await screen.findByText('待收款视图')).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('receivable=open'))).toBe(true);
    });
    expect(screen.getByText(/80\.50/)).toBeInTheDocument();
  });

  it('filters the first request by the order ID in an inventory ledger link', async () => {
    navigation.search = 'search=o1';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => Response.json(listResponse(String(input))));
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminOrdersPage />);

    expect(await screen.findByPlaceholderText(/搜索订单/)).toHaveValue('o1');
    expect((await screen.findAllByText('o1')).length).toBeGreaterThan(0);
    const listCalls = fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/admin/orders?'));
    expect(listCalls).toHaveLength(1);
    expect(new URL(listCalls[0], window.location.origin).searchParams.get('q')).toBe('o1');
  });

  it.each(['confirmed', 'partially_shipped', 'shipped'])('restricts manual actions when the order is %s', async status => {
    const order = { ...listOrder, status, items: [{ id: 'li', name: '产品A', price: 10, quantity: 2 }],
      shipments: [], events: [] };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return Response.json(url.includes('/api/admin/orders/o1') ? { order } : { ...listResponse(url), orders: [order] });
    }));
    render(<AdminOrdersPage />);
    fireEvent.click((await screen.findAllByText('o1'))[0]);
    await screen.findAllByText('产品A');
    for (const heading of await screen.findAllByText('状态更新')) {
      const actions = within(heading.parentElement!);
      for (const label of ['已发货', '部分发货']) {
        const button = actions.queryByRole('button', { name: label });
        if (button) expect(button).toBeDisabled();
      }
      if (status === 'shipped') expect(actions.getByRole('button', { name: '已完成' })).toBeEnabled();
      else expect(actions.queryByRole('button', { name: '已完成' })).toBeNull();
    }
  });

  it('requires the archive restore dialog to be accepted before sending the request and redirects legacy archived path', async () => {
    expect(() => ArchivedOrdersRedirectPage()).toThrow('REDIRECT:/admin/orders?tab=archived');

    navigation.search = 'tab=archived';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/admin/orders/archived') {
        return Response.json({ orders: [{ ...listOrder, archivedAt: '2026-03-04T00:00:00.000Z' }] });
      }
      return Response.json(listResponse(url));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<AdminOrdersPage />);
    const restoreButtons = await screen.findAllByTitle('还原订单');
    fireEvent.click(restoreButtons[0]);
    const dialog = within(await screen.findByRole('dialog', { name: '还原订单' }));
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/admin/orders/archive')).toBe(false);
    fireEvent.click(dialog.getByRole('button', { name: '确认还原' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/orders/archive', expect.objectContaining({ method: 'PATCH' })));
  });

  it('keeps the orders and inquiries workbenches free of native browser dialogs', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/app/admin/orders/page.tsx'), 'utf8');
    const typesSource = readFileSync(resolve(process.cwd(), 'src/components/admin/orders/order-types.ts'), 'utf8');
    for (const folder of ['src/app/admin/orders', 'src/app/admin/inquiries', 'src/app/admin/inventory', 'src/components/admin/orders', 'src/components/admin/inventory']) {
      for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
        if (/\.[jt]sx?$/.test(file)) expect(readFileSync(resolve(folder, file), 'utf8'), file).not.toMatch(/\b(?:confirm|alert|prompt)\s*\(/);
      }
    }
    expect(readFileSync(resolve(process.cwd(), 'src/components/admin/AdminInquiryTimelineWorkspace.tsx'), 'utf8')).not.toMatch(/\b(?:confirm|alert|prompt)\s*\(/);
    expect(source).toContain('AdminConfirmDialog');
    expect(typesSource).toContain('adminErrorMessage');
  });

  it('uses semantic dark-mode-safe tokens on credit review alerts in the order detail drawer', async () => {
    const creditOrder = {
      ...listOrder,
      id: 'ORD-20261209-001',
      status: 'pending',
      total: 1881.5,
      items: [{ id: 'li-1', name: '抗兔二抗', price: 1881.5, quantity: 1 }],
      events: [],
      shipments: [],
      creditReview: {
        userId: 'cust_credit_1',
        tier: '璞玉',
        orderTotal: 1881.5,
        paymentMethod: 'rjmart',
        flaggedAtSubmission: true,
        needsReview: true,
        suspended: false,
        exceedsLimit: true,
        shortfall: 10111.5,
        summary: {
          tierDefaultLimit: 5000,
          baseLimit: 5000,
          overrideLimit: null,
          permanentLimit: 5000,
          temporaryLimit: 0,
          temporaryUntil: null,
          activeTemporaryLimit: 0,
          effectiveLimit: 5000,
          usedAmount: 13230,
          availableAmount: -8230,
          status: 'active',
          paymentTermDays: 30,
          hasAccount: true,
        },
      },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/admin/orders/ORD-20261209-001')) {
        return Response.json({ order: creditOrder });
      }
      return Response.json({ ...listResponse(url), orders: [creditOrder] });
    }));

    render(<AdminOrdersPage />);
    fireEvent.click((await screen.findAllByText('ORD-20261209-001'))[0]);

    const creditSection = await screen.findByRole('region', { name: '订单授信人工审批' });
    expect(creditSection.className).toContain('bg-[var(--brand-color-warning-bg)]');
    expect(creditSection.className).toContain('border-[var(--brand-color-warning-border)]');
    expect(creditSection.className).not.toContain('bg-amber-50');

    const heading = within(creditSection).getByRole('heading', { name: '超授信待人工审批' });
    expect(heading.className).toContain('text-[var(--brand-color-text)]');
    expect(creditSection.innerHTML).not.toContain('bg-white/80');
    expect(creditSection.innerHTML).not.toContain('bg-amber-50');
  });

  it('auto-opens the logistics tab when orderId and section=logistics query parameters are provided', async () => {
    navigation.search = 'orderId=o1&section=logistics';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/admin/orders/o1') {
        return Response.json({
          order: {
            ...listOrder,
            status: 'confirmed',
            items: [{ id: 'item-1', name: '产品A', price: 10, quantity: 1 }],
            events: [],
            shipments: [{ id: 'ship-1', method: 'logistics', carrier: '顺丰', trackingNumber: 'SF-DEEP-1', items: [] }],
          },
        });
      }
      if (url === '/api/admin/orders/o1/fulfillment') {
        return Response.json({
          workspace: {
            order: { id: 'o1', status: 'confirmed', orderItems: [{ id: 'item-1', name: '产品A' }] },
            parcels: [],
            unmatched: [],
            purchases: [],
            freeResends: [],
            receipts: [],
            exchangeApprovals: [],
            inventoryChoices: [],
            legacyInventory: [],
            legacyShipments: [],
            legacyBackfill: { history: [], lines: [] },
            feedSource: null,
          },
          capabilities: { warehouse: false, shortfall: false },
        });
      }
      return Response.json(listResponse(url));
    }));

    render(<AdminOrdersPage />);
    const logisticsTab = await screen.findByRole('tab', { name: /发货与物流/ });
    expect(logisticsTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/顺丰 · SF-DEEP-1/)).toBeInTheDocument();
  });

  it('searches orders directly by tracking number from the carrier notices tab', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/admin/fulfillment/notices') {
        return Response.json({
          notices: [{
            id: 'notice-1',
            carrier: '顺丰',
            trackingNumber: 'SF99887766',
            source: 'carrier/sf',
            reference: 'REF-SF-9988',
            occurredAt: '2026-12-17T08:00:00.000Z',
            description: '已揽收发出',
          }],
          next: null,
        });
      }
      return Response.json(listResponse(url));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminOrdersPage />);
    fireEvent.click(await screen.findByRole('tab', { name: /待核物流/ }));
    expect((await screen.findAllByText('SF99887766')).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: '按运单查订单' })[0]);
    expect(await screen.findByPlaceholderText(/搜索订单/)).toHaveValue('SF99887766');
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('q=SF99887766'))).toBe(true);
    });
  });
});
