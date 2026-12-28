import { Suspense } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OrdersPage from '@/app/account/orders/page';
import OrderDetailPage from '@/app/account/orders/[id]/page';
import MyInquiriesPage from '@/app/account/inquiries/page';
import InquiryDetailPage from '@/app/account/inquiries/[id]/page';

const context = vi.hoisted(() => ({
  session: { user: { id: 'owner-one', email: 'member@example.test', role: 'customer' } },
  router: { push: vi.fn(), replace: vi.fn() },
  search: '',
}));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated', data: context.session }) }));
vi.mock('next/navigation', () => ({
  useRouter: () => context.router,
  useSearchParams: () => new URLSearchParams(context.search),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/AccountSidebar', () => ({ default: () => null }));
vi.mock('@/context/CustomerNotificationsContext', () => ({ useMarkNotificationModuleRead: () => {} }));
vi.mock('@/components/checkout/CheckoutPaymentFields', () => ({
  useCheckoutPointsBalance: () => null,
  CheckoutPaymentFields: ({
    onPaymentMethodChange,
    onInvoiceTitleChange,
    onInvoiceTaxIdChange,
  }: {
    onPaymentMethodChange: (option: string) => void;
    onInvoiceTitleChange?: (value: string) => void;
    onInvoiceTaxIdChange?: (value: string) => void;
  }) => (
    <button
      type="button"
      onClick={() => {
        onPaymentMethodChange('rjmart');
        onInvoiceTitleChange?.('测试机构');
        onInvoiceTaxIdChange?.('91110000000000001X');
      }}
    >
      选择付款方式
    </button>
  ),
}));
vi.mock('@/components/account/InquiryFeedbackSection', () => ({
  default: ({ onSubmitted }: { onSubmitted: () => void }) => <button type="button" onClick={onSubmitted}>刷新询价</button>,
}));


const order = {
  id: 'order-test',
  inquiryId: 'inquiry-test',
  status: 'completed',
  createdAt: '2026-12-04T00:00:00.000Z',
  subtotal: 25, adjustmentTotal: 0, total: 25,
  items: [], adjustments: [], shipments: [], email: 'member@example.test',
};

const inquiry = {
  id: 'inquiry-test', status: 'quote_sent', createdAt: '2026-12-04T00:00:00.000Z',
  subtotal: 25, items: [{ id: 'product-test', name: '合成询价商品', price: 25, quantity: 1 }],
  name: '合成会员', email: 'member@example.test', institution: '测试机构',
  activeQuote: {
    id: 'quote-test', version: 2, status: 'sent', subtotal: 25, validUntil: '2099-12-10T00:00:00.000Z',
    items: [{ id: 'quote-item-test', name: '合成询价商品', price: 25, quantity: 1 }],
  },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  context.search = '';
  context.session.user.id = 'owner-one';
});

describe('member record load states', () => {
  it('treats HTTP and malformed payment failures as retryable and recognizes a real empty order list', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json([], { status: 503 }))
      .mockResolvedValueOnce(Response.json([{ ...order, payment: { provider: 'alipay', status: 'unknown' } }]))
      .mockResolvedValueOnce(Response.json([])));
    render(<OrdersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('订单暂时加载失败');
    expect(screen.queryByText('暂无订单')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('订单暂时加载失败');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect((await screen.findAllByText('暂无订单')).length).toBeGreaterThan(0);
  });

  it('aborts a previous member request and never renders its order after account change', async () => {
    let finishOld!: (value: Response) => void;
    const oldResponse = new Promise<Response>((resolve) => { finishOld = resolve; });
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockReturnValueOnce(oldResponse)
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetchMock);
    const page = render(<OrdersPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    context.session.user.id = 'owner-two';
    page.rerender(<OrdersPage />);
    expect((await screen.findAllByText('暂无订单')).length).toBeGreaterThan(0);
    await act(async () => finishOld(Response.json([order])));
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(screen.queryByText(order.id)).toBeNull();
  });

  it('keeps a detail route in place on failures and shows a proper not-found state only for 404', async () => {
    const params = Promise.resolve({ id: order.id });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: 'Temporary' }, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ ...order, id: 'other-order' }))
      .mockResolvedValueOnce(Response.json({ error: 'Missing' }, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => { render(<Suspense fallback={null}><OrderDetailPage params={params} /></Suspense>); });

    expect(await screen.findByRole('alert')).toHaveTextContent('订单详情暂时加载失败');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('订单详情暂时加载失败');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('订单不存在')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回我的订单' })).toHaveAttribute('href', '/account/orders');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(3).fill('/api/orders/order-test'));
  });

  it('distinguishes malformed linked orders and retries the inquiry list successfully', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: 'Temporary' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ inquiries: [{ ...inquiry, orderCount: 1 }] }))
      .mockResolvedValueOnce(Response.json({ orders: [{}] }))
      .mockResolvedValueOnce(Response.json({ inquiries: [{ ...inquiry, orderCount: 1 }] }))
      .mockResolvedValueOnce(Response.json({ orders: [order] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<MyInquiriesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('询价暂时加载失败');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('部分关联订单暂时加载失败');
    expect(screen.queryByText('¥NaN')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('heading', { name: '我的询价' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers the current inquiry when the server does not return the requested quote version', async () => {
    context.search = 'quoteId=earlier&version=1';
    const params = Promise.resolve({ id: inquiry.id });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(inquiry)));
    await act(async () => { render(<Suspense fallback={null}><InquiryDetailPage params={params} /></Suspense>); });
    expect(await screen.findByText('该报价版本无法查看')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看当前询价详情' })).toHaveAttribute('href', '/account/inquiries/inquiry-test');
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  });

  it('closes an older quote confirmation before slow related reads and makes no acceptance request', async () => {
    let completeRelated!: (response: Response) => void;
    const pendingRelated = new Promise<Response>((resolve) => { completeRelated = resolve; });
    let readCount = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/my-orders') {
        readCount++;
        const current = readCount === 1 ? inquiry : {
          ...inquiry, orderCount: 1, activeQuote: { ...inquiry.activeQuote, id: 'new-quote', version: 3 },
        };
        return Promise.resolve(Response.json({ inquiries: [current] }));
      }
      if (url.endsWith('/confirm-items') && !init?.method) return pendingRelated;
      if (url === '/api/legal/documents?context=checkout') return Promise.resolve(Response.json({ documents: [] }));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<MyInquiriesPage />);
    fireEvent.click(await screen.findByText('测试机构', { exact: false }));
    fireEvent.click(screen.getByRole('button', { name: '全选' }));
    fireEvent.click(screen.getByRole('button', { name: /确认提交订单/ }));
    fireEvent.click(screen.getByRole('button', { name: '选择付款方式' }));
    fireEvent.click(screen.getByRole('button', { name: '确认提交' }));
    expect(await screen.findByRole('button', { name: '同意并提交订单' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '刷新询价' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('报价已更新，请重新确认');
    expect(screen.queryByRole('button', { name: '同意并提交订单' })).toBeNull();
    await act(async () => completeRelated(Response.json({ orders: [] })));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
});
