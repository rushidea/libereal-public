import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HarnessWorkspace from '@/components/harness-workspace/HarnessWorkspace';
import WebsiteHarnessWorkspace from '@/components/harness-workspace/WebsiteHarnessWorkspace';
import { AgentComposer } from '@/components/boardui/application/agent-chat/agent-composer';
import { businessHref, emptyWorkspace, type ConversationState, type SendOutcome } from '@/components/harness-workspace/contracts';
import { loadWebsiteWorkspace, parseAnalytics, parseOrders } from '@/components/harness-workspace/website-data';
import { previewData } from '../../tools/harness-workspace-preview/fixtures';

const actor = vi.hoisted(() => ({ id: 'synthetic-admin', sessionId: 'synthetic-session' }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { ...actor, role: 'admin', name: '合成测试管理员' } } }),
}));
const analyticsPayload = {
  generatedAt: '2026-11-29T02:30:00Z',
  kpi: { pendingOrders: 0, pendingInquiries: 2, newCustomersMonth: 0 },
  todo: { overdueOrders: 0, overdueInquiries: 1 },
  insights: {},
};
const ordersPayload = {
  page: 1, pageSize: 12, total: 1,
  orders: [{ id: 'SYNTHETIC-ORDER', status: 'pending', paymentMethod: 'bank', paidAt: null, total: 320, name: '合成客户', createdAt: '2026-11-29T01:00:00Z' }],
};
const conversation: ConversationState = { available: true, threadId: 'thread-a', busy: false, messages: [] };
function responder(permissions: string[], overrides: Record<string, unknown> = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const payload = {
      '/api/admin/access?view=current': { permissions },
      '/api/admin/analytics': analyticsPayload,
      '/api/admin/orders?page=1&pageSize=12': ordersPayload,
      '/api/admin/finance?attention=1': { orders: [] },
      '/api/admin/promotions': { promotions: [] },
      ...overrides,
    }[url];
    if (payload instanceof Response) return payload;
    if (payload === undefined) throw new Error('Unexpected request: ' + url);
    return Response.json(payload);
  });
}
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  // JSDOM has no layout engine; these shims enable the real Aria controls.
  // They do not simulate or assert rendered geometry.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('business source boundaries', () => {
  it('distinguishes missing or hidden amounts from a confirmed zero', () => {
    const parsed = parseAnalytics(analyticsPayload);
    expect(parsed.pendingOrders).toBe(0);
    expect(parsed.receivableAmount).toBeNull();
    expect(parsed.revenue30d).toBeNull();
    render(<HarnessWorkspace scopeKey="test" data={emptyWorkspace('unavailable')} />);
    expect(within(screen.getByRole('region', { name: '应收账面合计' })).getByText('—')).toBeInTheDocument();
    expect(screen.queryByText(/DEMO-ORDER/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '与主管对话' }));
    expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled();
  });
  it('requires an explicit payment observation before deriving an unpaid order', () => {
    const paid = { ...ordersPayload.orders[0], paymentMethod: 'alipay', paidAt: '2026-11-29T01:30:00Z' };
    expect(parseOrders({ ...ordersPayload, orders: [paid] }).rows[0].status).toBe('pending');
    expect(parseOrders({ ...ordersPayload, orders: [{ ...paid, paidAt: null }] }).rows[0].status).toBe('unpaid');
    expect(() => parseOrders({ ...ordersPayload, orders: [{ ...paid, paidAt: undefined }] })).toThrow();
    expect(() => parseOrders({ ...ordersPayload, orders: [{ ...paid, paidAt: 'not-a-date' }] })).toThrow();
  });
  it('only reads existing endpoints allowed by the verified website permissions', async () => {
    const fetcher = responder(['admin.access', 'orders.read']);
    const result = await loadWebsiteWorkspace(fetcher, new AbortController().signal);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/api/admin/access?view=current', '/api/admin/analytics', '/api/admin/orders?page=1&pageSize=12',
    ]);
    expect(result.orders.state).toBe('ready');
    expect(result.finance.state).toBe('unavailable');
    expect(result.agents.state).toBe('unavailable');
    expect(result.decisions.state).toBe('unavailable');
    // No inquiry GET (which settles expirations), AI task POST, model API or arbitrary proxy.
  });
  it('fails closed for revoked authentication while keeping ordinary section failures separate', async () => {
    const partial = responder(['admin.access', 'finance.read'], {
      '/api/admin/finance?attention=1': Response.json({}, { status: 500 }),
    });
    const result = await loadWebsiteWorkspace(partial, new AbortController().signal);
    expect(result.analytics.state).toBe('ready');
    expect(result.finance.state).toBe('error');
    const denied = responder(['admin.access', 'orders.read'], {
      '/api/admin/orders?page=1&pageSize=12': Response.json({}, { status: 403 }),
    });
    await expect(loadWebsiteWorkspace(denied, new AbortController().signal)).rejects.toThrow();
  });
  it('rejects external and normalized paths outside exact existing business routes', () => {
    for (const url of [
      'javascript:alert(1)', '//example.invalid', 'https://example.invalid/admin/orders',
      '/admin/orders/../../account/security', '/admin/orders/../../..//example.invalid',
      '/admin/orders/%2e%2e/finance', '/admin/orders/../finance', '/admin/tasks/unknown',
    ]) expect(businessHref(url)).toBeNull();
    expect(businessHref('/admin/orders?orderId=SYNTHETIC-ORDER')).toBe('/admin/orders?orderId=SYNTHETIC-ORDER');
    expect(businessHref('/admin/finance?orderId=%2F%2Fexample.invalid')).toBe('/admin/finance?orderId=%2F%2Fexample.invalid');
  });
});

describe('conversation and workspace continuity', () => {
  it('does not send during Chinese IME composition or on Shift+Enter', () => {
    const send = vi.fn();
    render(<AgentComposer value="询价" onValueChange={() => undefined} onSubmit={send} busy={false} canSend status="测试" />);
    const input = screen.getByRole('textbox', { name: '和主管交流' });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
    expect(send).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(send).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('keeps a message with an unknown result under its original identity without resending', async () => {
    const send = vi.fn(async () => ({ state: 'unknown' as const, message: '原消息待核对' }));
    const reconcile = vi.fn(async () => ({ state: 'accepted' as const }));
    render(<HarnessWorkspace scopeKey="actor-a" data={emptyWorkspace('unavailable')} conversation={conversation} conversationActions={{ send, reconcile }} />);
    fireEvent.click(screen.getByRole('button', { name: '与主管对话' }));
    fireEvent.change(screen.getByRole('textbox', { name: '和主管交流' }), { target: { value: '核对一项业务' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    await screen.findByText('原消息待核对');
    expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled();
    expect(send).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '核对原消息' }));
    await waitFor(() => expect(reconcile).toHaveBeenCalledTimes(1));
    expect(reconcile.mock.calls[0]).toEqual(send.mock.calls[0]);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('isolates a pending send and its late result when the thread changes', async () => {
    let resolve!: (result: SendOutcome) => void;
    const send = vi.fn(() => new Promise<SendOutcome>((done) => { resolve = done; }));
    const { rerender } = render(<HarnessWorkspace scopeKey="actor-a" data={previewData} conversation={conversation} conversationActions={{ send }} />);
    fireEvent.click(screen.getByRole('button', { name: '与主管对话' }));
    fireEvent.change(screen.getByRole('textbox', { name: '和主管交流' }), { target: { value: '第一条会话的草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    fireEvent.click(screen.getByRole('button', { name: '主页仪表盘' }));
    fireEvent.click(screen.getByRole('button', { name: '询问主管：DEMO-ORDER-001' }));
    expect(screen.getByRole('textbox', { name: '和主管交流' })).toHaveValue('第一条会话的草稿');
    rerender(<HarnessWorkspace scopeKey="actor-a" data={previewData} conversation={{ ...conversation, threadId: 'thread-b' }} conversationActions={{ send }} />);
    fireEvent.click(screen.getByRole('button', { name: '与主管对话' }));
    expect(screen.getByRole('textbox', { name: '和主管交流' })).toHaveValue('');
    fireEvent.change(screen.getByRole('textbox', { name: '和主管交流' }), { target: { value: '新会话的草稿' } });
    await act(async () => { resolve({ state: 'accepted' }); });
    expect(screen.getByRole('textbox', { name: '和主管交流' })).toHaveValue('新会话的草稿');
    expect(screen.queryByText('消息已受理，回复会显示在当前会话中。')).not.toBeInTheDocument();
  });
  it('clears derived business context when a refresh confirms permission revocation', async () => {
    let denied = false;
    const fetcher = responder(['admin.access', 'orders.read']);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (denied && String(input) === '/api/admin/access?view=current') return Response.json({}, { status: 403 });
      return fetcher(input);
    }));
    render(<WebsiteHarnessWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: '询问主管：SYNTHETIC-ORDER' }));
    expect((screen.getByRole('textbox', { name: '和主管交流' }) as HTMLTextAreaElement).value).toContain('SYNTHETIC-ORDER');
    denied = true;
    fireEvent.click(screen.getByRole('button', { name: '刷新业务数据' }));
    await screen.findByText(/无法确认业务数据或当前访问权限.*当前不显示上次读取的业务金额/);
    fireEvent.click(screen.getByRole('button', { name: '与主管对话' }));
    expect(screen.getByRole('textbox', { name: '和主管交流' })).toHaveValue('');
    expect(screen.queryByText('讨论：SYNTHETIC-ORDER')).not.toBeInTheDocument();
  });
  it('retains all four business modules and states the actual financial metric', () => {
    render(<HarnessWorkspace scopeKey="demo" data={previewData} />);
    fireEvent.click(screen.getByRole('button', { name: '财务仪表盘' }));
    expect(screen.getByRole('heading', { level: 1, name: '财务与对账' })).toBeInTheDocument();
    expect(screen.getByText('包含原应收待核对金额')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '营销仪表盘' }));
    expect(screen.getByText(/不据此计算同一批客户的转化率/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI 与智能体' }));
    expect(screen.getByRole('heading', { name: '业务 Agent 团队' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '主页仪表盘' }));
    expect(screen.getByRole('heading', { level: 1, name: '业务总览' })).toBeInTheDocument();
  });
  it('keeps the same conversation and send lock while navigating all business views', async () => {
    let resolve!: (result: SendOutcome) => void;
    const send = vi.fn(() => new Promise<SendOutcome>((done) => { resolve = done; }));
    render(<HarnessWorkspace scopeKey="actor-a" data={previewData} conversation={conversation} conversationActions={{ send }} />);
    fireEvent.click(screen.getByRole('button', { name: '与主管对话' }));
    const composer = screen.getByRole('textbox', { name: '和主管交流' });
    fireEvent.change(composer, { target: { value: '保持这次对话' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    for (const name of ['财务仪表盘', '营销仪表盘', '主页仪表盘', 'AI 与智能体']) fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('textbox', { name: '和主管交流' })).toBe(composer);
    expect(composer).toHaveValue('保持这次对话');
    expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '财务仪表盘' }));
    await act(async () => { resolve({ state: 'accepted' }); });
    fireEvent.click(screen.getByRole('button', { name: 'AI 与智能体' }));
    expect(composer).toHaveValue('');
    expect(screen.getByText('消息已受理，回复会显示在当前会话中。')).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('keeps search focus and mounts real Select and Drawer overlays in the theme scope', async () => {
    const { container } = render(<HarnessWorkspace scopeKey="controls" data={previewData} />);
    const input = screen.getByRole('searchbox', { name: '搜索当前载入的订单' });
    input.focus();
    fireEvent.change(input, { target: { value: '实验室 C' } });
    expect(screen.getByRole('searchbox', { name: '搜索当前载入的订单' })).toBe(input);
    expect(input).toHaveFocus();
    expect(screen.getByText(/筛选后 1 笔/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /按订单状态筛选/ }));
    const listbox = await screen.findByRole('listbox');
    expect(listbox.closest('[data-boardui-portals]')).toBeInTheDocument();
    expect(container.querySelector('.boardui-scope')).toContainElement(listbox);
    fireEvent.click(within(listbox).getByRole('option', { name: '已完成' }));
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '打开工作区导航' }));
    const drawer = await screen.findByRole('dialog', { name: '工作区导航' });
    expect(drawer.closest('[data-boardui-portals]')).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: '关闭工作区导航' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '工作区导航' })).not.toBeInTheDocument());
  });
});
