import { Suspense } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OrdersPage from '@/app/account/orders/page';
import MyInquiriesPage from '@/app/account/inquiries/page';
import InquiriesPanel from '@/components/account/InquiriesPanel';
import OrderDetailPage from '@/app/account/orders/[id]/page';

const viewer = vi.hoisted(() => ({
  id: 'synthetic-member-one',
  router: { push: vi.fn(), replace: vi.fn() },
  startAlipay: vi.fn(),
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({
    status: 'authenticated',
    data: { user: { id: viewer.id, email: 'member@example.test', role: 'customer' } },
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => viewer.router,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/OrderAfterSales', () => ({ default: () => null }));
vi.mock('@/context/CustomerNotificationsContext', () => ({ useMarkNotificationModuleRead: () => {} }));
vi.mock('@/components/account/OrderPrepaySettlement', () => ({
  default: ({ onSettled }: { onSettled: (patch: { status: string }) => void }) => (
    <button type="button" onClick={() => onSettled({ status: 'completed' })}>模拟订单状态刷新</button>
  ),
}));

vi.mock('@/lib/alipay-checkout-client', () => ({ startAlipayCheckout: viewer.startAlipay }));
vi.mock('@/components/account/InquiryFeedbackSection', () => ({ default: () => null }));
vi.mock('@/components/checkout/CheckoutPaymentFields', () => ({
  useCheckoutPointsBalance: () => null,
  CheckoutPaymentFields: ({ onPaymentMethodChange }: { onPaymentMethodChange: (method: string) => void }) => (
    <button type="button" onClick={() => onPaymentMethodChange('alipay')}>选择支付宝</button>
  ),
}));
vi.mock('@/components/legal/LegalConsentModal', () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: (ids: string[]) => void }) => open
    ? <button type="button" onClick={() => onConfirm(['synthetic-terms'])}>同意并提交</button>
    : null,
}));

const order = {
  id: 'synthetic-cancellable-order',
  inquiryId: 'synthetic-inquiry',
  status: 'pending',
  email: 'member@example.test',
  paidAt: null,
  ownerScope: 'personal',
  subtotal: 19,
  adjustmentTotal: 0,
  total: 19,
  items: [{ productId: 'synthetic-product', name: '合成商品', quantity: 1, price: 19 }],
  adjustments: [],
  shipments: [],
  createdAt: '2026-12-01T03:00:00.000Z',
};

const orderParams = Promise.resolve({ id: order.id });

function renderOrders(page: 'list' | 'detail') {
  return page === 'list' ? <OrdersPage /> : <Suspense fallback={null}><OrderDetailPage params={orderParams} /></Suspense>;
}

function mockOrders(onPatch: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, request?: RequestInit) => {
    if (request?.method === 'PATCH') return onPatch();
    if (url === '/api/orders') return Response.json([order]);
    return Response.json(order);
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    patches: () => fetchMock.mock.calls.filter(([, request]) => request?.method === 'PATCH'),
  };
}

async function openOrderConfirmation() {
  const [trigger] = await screen.findAllByRole('button', { name: '取消订单' });
  fireEvent.click(trigger);
  return { trigger, dialog: await screen.findByRole('dialog', { name: '取消订单' }) };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  viewer.id = 'synthetic-member-one';
  viewer.router.push.mockClear();
  viewer.startAlipay.mockReset();
  window.sessionStorage.clear();
});

describe.each(['list', 'detail'] as const)('member order %s', (page) => {
  it('sends the original PATCH once after confirmation and updates order status', async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    const api = mockOrders(() => pending);
    const nativeConfirm = vi.spyOn(window, 'confirm');
    const content = renderOrders(page);
    await act(async () => { render(content); });
    const { trigger, dialog } = await openOrderConfirmation();
    expect(dialog).toHaveTextContent(order.id);
    fireEvent.click(trigger);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(api.patches()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(api.patches()).toHaveLength(0);

    const reopened = await openOrderConfirmation();
    const confirm = within(reopened.dialog).getByRole('button', { name: '确认取消订单' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.patches()).toHaveLength(1);
    const [[route, request]] = api.patches();
    expect(route).toBe('/api/orders/synthetic-cancellable-order');
    expect(JSON.parse(String(request?.body))).toEqual({ status: 'cancelled', reason: '用户取消订单' });
    await act(async () => finish(Response.json({ ok: true })));
    expect((await screen.findAllByText('已取消', { selector: 'span' })).length).toBeGreaterThan(0);
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it('retains the Alipay cancellation error inline without changing status', async () => {
    const api = mockOrders(() => Response.json({ error: 'ALIPAY_RECEIPT_PENDING_REVIEW' }, { status: 409 }));
    const nativeAlert = vi.spyOn(window, 'alert');
    const content = renderOrders(page);
    await act(async () => { render(content); });
    const { dialog } = await openOrderConfirmation();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认取消订单' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('已记录取消申请。支付宝到账正由财务核对。');
    expect(screen.queryByText('已取消', { selector: 'span' })).not.toBeInTheDocument();
    expect(api.patches()).toHaveLength(1);
    expect(nativeAlert).not.toHaveBeenCalled();
  });

  it('reloads the same record ID without showing the previous account’s actions while it waits', async () => {
    const url = page === 'list' ? '/api/orders' : '/api/orders/synthetic-cancellable-order';
    let finishNewRead!: (response: Response) => void;
    const newRead = new Promise<Response>((resolve) => { finishNewRead = resolve; });
    const previousResult = page === 'list' ? [order] : order;
    const newOrder = { ...order, total: 29 };
    const newResult = page === 'list' ? [newOrder] : newOrder;
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(Response.json(previousResult))
      .mockReturnValueOnce(newRead);
    vi.stubGlobal('fetch', fetchMock);
    const content = renderOrders(page);
    let mounted!: ReturnType<typeof render>;
    await act(async () => { mounted = render(content); });
    const { dialog } = await openOrderConfirmation();
    const staleButton = within(dialog).getByRole('button', { name: '确认取消订单' });

    viewer.id = 'synthetic-member-two';
    await act(async () => { mounted.rerender(renderOrders(page)); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.map(([address, request]) => [address, request?.method])).toEqual([
      [url, undefined], [url, undefined],
    ]);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消订单' })).not.toBeInTheDocument();
    expect(screen.queryByText(order.id)).not.toBeInTheDocument();
    fireEvent.click(staleButton);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => finishNewRead(Response.json(newResult)));
    expect((await screen.findAllByRole('button', { name: '取消订单' })).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('¥29.00')).length).toBeGreaterThan(0);
  });
});

it('rejects a confirmation after the same order changes status', async () => {
  const fetchMock = vi.fn(async () => Response.json({
    ...order,
    ownerPrepaySettlement: { eligible: true, couponCode: null, personalPoints: 0, groupPoints: 0, groupId: null },
  }));
  vi.stubGlobal('fetch', fetchMock);
  const content = renderOrders('detail');
  await act(async () => { render(content); });
  const statusRefresh = await screen.findByRole('button', { name: '模拟订单状态刷新' });
  const { dialog } = await openOrderConfirmation();
  const staleButton = within(dialog).getByRole('button', { name: '确认取消订单' });
  fireEvent.click(statusRefresh);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(staleButton);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(screen.getByText('已完成')).toBeInTheDocument();
});

it.each([['page', MyInquiriesPage], ['panel', InquiriesPanel]] as const)('shows the original Alipay creation error on the inquiry %s and still opens the new order', async (_name, Page) => {
  const item = { id: 'synthetic-quoted-line', name: '合成报价商品', price: 19, quantity: 1 };
  const inquiry = {
    id: 'synthetic-inquiry', name: '测试会员', institution: '合成询价机构',
    status: 'quote_sent', createdAt: order.createdAt, subtotal: 19, items: [item],
    activeQuote: {
      id: 'synthetic-quote', status: 'sent', version: 3, subtotal: 19, items: [item],
      validUntil: '2099-12-01T03:00:00.000Z',
    },
  };
  const api = vi.fn(async (url: string, request?: RequestInit) => {
    if (url === '/api/my-orders') return Response.json({ inquiries: [inquiry] });
    if (url === '/api/orders/synthetic-inquiry/confirm-items' && request?.method === 'POST') {
      return Response.json({ orderId: 'synthetic-converted-order' });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', api);
  const nativeAlert = vi.spyOn(window, 'alert');
  viewer.startAlipay.mockRejectedValueOnce(new Error('合成支付宝支付创建失败'));

  render(<Page />);
  fireEvent.click(await screen.findByText('合成询价机构', { exact: false }));
  fireEvent.click(screen.getByRole('button', { name: '全选' }));
  fireEvent.click(screen.getByRole('button', { name: /确认提交订单/ }));
  fireEvent.click(screen.getByRole('button', { name: '选择支付宝' }));
  fireEvent.click(screen.getByRole('button', { name: '确认提交' }));
  fireEvent.click(screen.getByRole('button', { name: '同意并提交' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('合成支付宝支付创建失败');
  expect(viewer.startAlipay).toHaveBeenCalledExactlyOnceWith('synthetic-converted-order');
  expect(viewer.router.push).toHaveBeenCalledExactlyOnceWith('/account/orders/synthetic-converted-order');
  expect(nativeAlert).not.toHaveBeenCalled();
  const post = api.mock.calls.filter(([, request]) => request?.method === 'POST');
  expect(post).toHaveLength(1);
  expect(JSON.parse(String(post[0]?.[1]?.body))).toMatchObject({
    itemIndices: [0], quantities: { 0: 1 }, quoteId: 'synthetic-quote', quoteVersion: 3,
    paymentMethod: 'alipay', acceptedLegalIds: ['synthetic-terms'],
  });
});
