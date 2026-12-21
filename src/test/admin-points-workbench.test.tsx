import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminPointsLayout from '@/app/admin/points/layout';
import AdjustPage from '@/app/admin/points/page';
import GroupsPage from '@/app/admin/points/groups/page';
import InjectPage from '@/app/admin/points/inject/page';
import LogsPage from '@/app/admin/points/logs/page';
import OrdersPage from '@/app/admin/points/orders/page';
import ProductsPage from '@/app/admin/points/products/page';
import { PointsUserFilterDrawer } from '@/components/admin/points/PointsUserFilterDrawer';
import type { Redemption } from '@/components/admin/points/types';

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;
const fetchMock = vi.fn<typeof fetch>();
const permissions = ['points.read', 'points.write', 'customers.read'];
const date = '2026-01-01T08:00:00.000Z';
const shopper = { id: 'u1', email: 'shopper@example.test', name: '示例用户', points: 42 };
const redemption: Redemption = {
  id: 'r1', userId: shopper.id, productId: 'p1', productName: '示例礼遇', variantName: '标准',
  userName: shopper.name, userEmail: shopper.email, pointsCost: 20, status: 'pending', pointsReturned: false,
  shippingInfo: '{malformed', trackingNumber: null, adminNote: null, createdAt: date, updatedAt: date,
};
const product = {
  id: 'p1', name: '示例礼遇', category: 'tool', stock: 2, pointsCost: 20, isActive: 1,
  metadata: JSON.stringify({ requiresShipping: true, future: { nested: 'keep' }, variants: [{ name: '标准', cost: 24 }] }),
};
const group = { id: 'g1', name: '示例课题组', status: 'active', points: 10, locked: true, members: [], memberCount: 0, createdAt: date };
const pendingGroup = { ...group, id: 'g2', name: '待审示例', status: 'pending', locked: false };

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockApi(handle: Handler, access: object = { permissions }) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname === '/api/admin/access') return json(access);
    return handle(url, init);
  });
}

function called(path: string, method?: string) {
  return fetchMock.mock.calls.filter(([input, init]) => (
    new URL(String(input), 'http://localhost').pathname === path && (!method || init?.method === method)
  ));
}

function bodyOf(call: Parameters<typeof fetch> | undefined) {
  return JSON.parse(String(call?.[1]?.body));
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('unexpected native confirmation'); });
  vi.spyOn(window, 'alert').mockImplementation(() => { throw new Error('unexpected native alert'); });
  vi.spyOn(window, 'prompt').mockImplementation(() => { throw new Error('unexpected native prompt'); });
});

afterEach(() => {
  cleanup();
  expect(window.confirm).not.toHaveBeenCalled();
  expect(window.alert).not.toHaveBeenCalled();
  expect(window.prompt).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('points workbench routing and permissions', () => {
  it('uses route links and the matching title and selected link for all six entry points', async () => {
    mockApi(() => json({}));
    const routes = [
      [AdjustPage, '/admin/points', '积分调整'],
      [InjectPage, '/admin/points/inject', '蓝色积分注入'],
      [GroupsPage, '/admin/points/groups', '课题组管理'],
      [LogsPage, '/admin/points/logs', '积分日志'],
      [OrdersPage, '/admin/points/orders', '兑换订单'],
      [ProductsPage, '/admin/points/products', '积分商品'],
    ] as const;
    const tree = render(<AdminPointsLayout><AdjustPage /></AdminPointsLayout>);
    await screen.findByRole('button', { name: '提交调整' });
    for (const [Page, href, title] of routes) {
      tree.rerender(<AdminPointsLayout><Page /></AdminPointsLayout>);
      const nav = within(screen.getByRole('navigation', { name: '积分管理' }));
      expect(nav.getAllByRole('link')).toHaveLength(routes.length);
      expect(nav.getByRole('link', { name: title })).toHaveAttribute('href', href);
      expect(nav.getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    }
    expect(called('/api/admin/access')).toHaveLength(1);
  });

  it('shows read-only status and hides write forms and controls when only points.read is granted', async () => {
    mockApi((url) => ({
      '/api/admin/points/products': json({ products: [product] }),
      '/api/admin/points/redemptions': json({ redemptions: [redemption] }),
      '/api/admin/research-groups': json({ groups: [pendingGroup] }),
    })[url.pathname] ?? json({}), { permissions: ['points.read'] });
    const tree = render(<AdjustPage />);
    expect(await screen.findByText(/只读权限/)).toBeVisible();
    expect(screen.queryByRole('button', { name: '提交调整' })).not.toBeInTheDocument();
    tree.rerender(<InjectPage />);
    await screen.findByText(/才能注入积分/);
    expect(screen.queryByRole('button', { name: '确认注入' })).not.toBeInTheDocument();
    tree.rerender(<ProductsPage />);
    await screen.findByText(product.name);
    for (const name of ['新增礼遇', '编辑', '删除', '下架']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    tree.rerender(<GroupsPage />);
    await screen.findByText(pendingGroup.name);
    expect(screen.queryByRole('button', { name: '创建并锁定' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '拒绝' })).not.toBeInTheDocument();
    tree.rerender(<OrdersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '查看详情' }));
    const details = screen.getByRole('dialog', { name: '兑换订单详情' });
    expect(within(details).queryByRole('button', { name: '保存订单' })).not.toBeInTheDocument();
    expect(within(details).getByLabelText('管理员备注')).toHaveAttribute('readonly');
  });

  it('falls back to manual input after a user-search 403 and confirms batch changes', async () => {
    mockApi((url) => url.pathname.endsWith('/search')
      ? json({ error: 'Forbidden' }, 403)
      : json({ succeededCount: 1, failedCount: 0, succeeded: [], failed: [] }), {});
    render(<AdjustPage />);
    fireEvent.change(await screen.findByRole('textbox', { name: '目标用户' }), { target: { value: '示例' } });
    expect(await screen.findByText(/缺少客户读取权限/)).toBeVisible();
    expect(screen.getByLabelText(/目标用户（用户 ID 或邮箱）/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '批量调整' }));
    expect(screen.queryByRole('button', { name: '筛选用户' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('用户邮箱名单'), { target: { value: shopper.email } });
    fireEvent.change(screen.getByLabelText('积分数量'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/调整原因/), { target: { value: '测试批量调整' } });
    fireEvent.click(screen.getByRole('button', { name: '提交调整' }));
    const dialog = screen.getByRole('dialog', { name: '确认批量调整积分' });
    expect(within(dialog).getByText(/1 位用户/)).toBeVisible();
    expect(called('/api/admin/points/adjust-batch', 'POST')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认批量调整' }));
    await screen.findByText(/批量调整完成/);
    expect(bodyOf(called('/api/admin/points/adjust-batch', 'POST')[0])).toEqual({
      walletType: 'rebate_points', emails: [shopper.email], mode: 'add', amount: 10, reason: '测试批量调整',
    });
  });
});

describe('redemption processing drawer', () => {
  it('handles malformed shipping info, preserves the draft on an API error and saves adminNote', async () => {
    let attempts = 0;
    mockApi((_url, init) => init?.method === 'PATCH'
      ? ++attempts === 1 ? json({ error: '此订单已更新' }, 409) : json({ success: true })
      : json({ redemptions: [redemption], total: 1, counts: { all: 1, pending: 1 } }));
    render(<OrdersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '处理' }));
    const drawer = screen.getByRole('dialog', { name: '处理兑换订单' });
    expect(within(drawer).queryByText('收货信息')).not.toBeInTheDocument();
    const note = within(drawer).getByLabelText('管理员备注');
    fireEvent.change(note, { target: { value: '核对完毕' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '保存订单' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('此订单已更新');
    expect(note).toHaveValue('核对完毕');
    fireEvent.click(within(drawer).getByRole('button', { name: '保存订单' }));
    await screen.findByText('兑换订单已保存。');
    expect(bodyOf(called('/api/admin/points/redemptions/r1', 'PATCH')[1])).toMatchObject({ adminNote: '核对完毕' });
  });

  it('requires a confirmation before sending cancellation and warns about points and stock', async () => {
    mockApi((_url, init) => init?.method === 'PATCH' ? json({ success: true }) : json({ redemptions: [redemption] }));
    render(<OrdersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '处理' }));
    const drawer = screen.getByRole('dialog', { name: '处理兑换订单' });
    fireEvent.change(within(drawer).getByLabelText('兑换状态'), { target: { value: 'cancelled' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '保存订单' }));
    const dialog = screen.getByRole('dialog', { name: '取消兑换订单' });
    expect(within(dialog).getByText(/退还用户积分，并恢复该礼遇的有限库存/)).toBeVisible();
    expect(called('/api/admin/points/redemptions/r1', 'PATCH')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认取消兑换' }));
    await screen.findByText('兑换订单已保存。');
    expect(bodyOf(called('/api/admin/points/redemptions/r1', 'PATCH')[0])).toMatchObject({ status: 'cancelled' });
  });

  it('locks refunded status and allows a note-only edit', async () => {
    mockApi((_url, init) => init?.method === 'PATCH'
      ? json({ success: true })
      : json({ redemptions: [{ ...redemption, status: 'cancelled', pointsReturned: true }] }));
    render(<OrdersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '处理' }));
    const drawer = screen.getByRole('dialog', { name: '处理兑换订单' });
    expect(within(drawer).getByLabelText('兑换状态')).toBeDisabled();
    expect(within(drawer).getByText(/积分已退回.*状态已锁定/)).toBeVisible();
    fireEvent.change(within(drawer).getByLabelText('管理员备注'), { target: { value: '已联系用户' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '保存订单' }));
    await screen.findByText('兑换订单已保存。');
    expect(bodyOf(called('/api/admin/points/redemptions/r1', 'PATCH')[0])).toEqual({ adminNote: '已联系用户', trackingNumber: '' });
  });

  it('asks before discarding dirty changes', async () => {
    mockApi(() => json({ redemptions: [redemption] }));
    render(<OrdersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '处理' }));
    const drawer = screen.getByRole('dialog', { name: '处理兑换订单' });
    fireEvent.change(within(drawer).getByLabelText('管理员备注'), { target: { value: '未保存的记录' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '关闭抽屉' }));
    expect(screen.getByText(/未保存的修改/)).toBeVisible();
    expect(called('/api/admin/points/redemptions/r1', 'PATCH')).toHaveLength(0);
  });
});

describe('ledger and user filtering', () => {
  it.each([true, false])('shows undo results in the logs panel after confirming (success=%s)', async (ok) => {
    mockApi((url, init) => ({
      '/api/admin/points/undo': ok ? json({ oldPoints: 25, newPoints: 20 }) : json({ error: '余额不足，无法撤销' }, 409),
      '/api/admin/points/logs': json({ logs: [{ id: 'l1', type: 'admin_adjust', createdAt: date, userEmail: shopper.email, delta: 5 }], total: 1 }),
    })[url.pathname] ?? json({}, init?.method ? 400 : 200));
    render(<LogsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '撤销' }));
    const dialog = screen.getByRole('dialog', { name: '撤销积分调整' });
    expect(called('/api/admin/points/undo', 'POST')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认撤销' }));
    const feedback = await screen.findByText(ok ? /撤销成功/ : '余额不足，无法撤销');
    expect(feedback).toBeVisible();
    expect(feedback).toHaveAttribute('role', ok ? 'status' : 'alert');
  });

  it('loads dynamic tiers, keeps cross-page email selections and searches and clears from offset zero', async () => {
    const personTwo = { id: 'u2', email: 'second@example.test', points: 23 };
    mockApi((url) => json({
      users: [url.searchParams.get('offset') === '0' ? shopper : personTwo],
      total: 51, facets: { tiers: ['standard', 'trial-tier'], institutions: ['示例机构'] },
    }));
    const onAdd = vi.fn();
    render(<PointsUserFilterDrawer onClose={vi.fn()} onAddToBatch={onAdd} canReadCustomers denyCustomerRead={vi.fn()} />);
    expect(await screen.findByLabelText('trial-tier')).toBeVisible();
    fireEvent.click(await screen.findByRole('checkbox', { name: `选择 ${shopper.email}` }));
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: `选择 ${personTwo.email}` }));
    expect(screen.getByText('已选 2 位用户')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '加入批量名单' }));
    expect(onAdd).toHaveBeenCalledWith([shopper.email, personTwo.email]);
    fireEvent.click(screen.getByLabelText('trial-tier'));
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    await screen.findByRole('checkbox', { name: `选择 ${shopper.email}` });
    const filterCalls = () => called('/api/admin/users/filter').map(([input]) => new URL(String(input), 'http://localhost').searchParams);
    expect(filterCalls().at(-1)?.get('offset')).toBe('0');
    expect(filterCalls().at(-1)?.get('tiers')).toBe('trial-tier');
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await screen.findByRole('checkbox', { name: `选择 ${personTwo.email}` });
    fireEvent.click(screen.getByRole('button', { name: '清除' }));
    await screen.findByRole('checkbox', { name: `选择 ${shopper.email}` });
    expect(filterCalls().at(-1)?.get('offset')).toBe('0');
    expect(filterCalls().at(-1)?.has('tiers')).toBe(false);
    expect(screen.getByText('已选 2 位用户')).toBeVisible();
  });
});

describe('points injection, groups and products', () => {
  it('refreshes group balance immediately after a successful injection', async () => {
    let balance = 10;
    mockApi((url, init) => {
      if (url.pathname === '/api/admin/research-groups') return json({ groups: [{ ...group, cashWalletCents: balance * 100 }, pendingGroup] });
      if (init?.method === 'POST') balance += 7;
      return json({ ok: true });
    });
    render(<InjectPage />);
    fireEvent.click(await screen.findByRole('button', { name: '课题组账户' }));
    await screen.findByRole('option', { name: '示例课题组 · 10.00 蓝分' });
    expect(screen.queryByRole('option', { name: /待审示例/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('目标课题组'), { target: { value: group.id } });
    fireEvent.change(screen.getByLabelText('蓝色积分（蓝分）'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: '确认注入' }));
    expect(await screen.findByRole('option', { name: '示例课题组 · 17.00 蓝分' })).toBeVisible();
    expect(called('/api/admin/research-groups')).toHaveLength(2);
    expect(bodyOf(called('/api/admin/points/inject')[0])).toEqual({
      direction: 'inject', targetType: 'group', groupId: group.id, walletType: 'cash_wallet', amountCents: 700,
    });
  });

  it('requires a reason and explicit confirmation before reversing fractional blue points', async () => {
    mockApi(() => json({ ok: true, newBalance: 889 }), { permissions: ['points.write'] });
    render(<InjectPage />);
    fireEvent.change(await screen.findByLabelText('操作方向'), { target: { value: 'reverse' } });
    fireEvent.change(screen.getByLabelText(/目标用户（用户 ID 或邮箱）/), { target: { value: shopper.email } });
    fireEvent.change(screen.getByLabelText('蓝色积分（蓝分）'), { target: { value: '1.11' } });
    const reverse = screen.getByRole('button', { name: '冲红' });
    fireEvent.click(reverse);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(screen.getByLabelText(/冲红原因/), { target: { value: '重复入账' } });
    fireEvent.click(reverse);
    const dialog = screen.getByRole('dialog', { name: '蓝色积分冲红' });
    expect(dialog).toHaveTextContent('1.11 蓝分');
    expect(called('/api/admin/points/inject')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认冲红' }));
    expect(await screen.findByRole('status')).toHaveTextContent('8.89 蓝分');
    expect(bodyOf(called('/api/admin/points/inject')[0])).toEqual({
      targetType: 'personal', email: shopper.email, direction: 'reverse', walletType: 'cash_wallet', amountCents: 111, reason: '重复入账',
    });
  });

  it('filters the ledger by wallet and formats signed blue deltas', async () => {
    mockApi(url => json({ logs: url.searchParams.get('walletType') === 'cash_wallet'
      ? [{ id: 'blue', type: 'admin_inject_reverse', createdAt: date, delta: -111, walletType: 'cash_wallet' }] : [], total: 1 }));
    render(<LogsPage />);
    fireEvent.change(await screen.findByRole('combobox', { name: '积分账户' }), { target: { value: 'cash_wallet' } });
    expect(await screen.findByText('-1.11 蓝分')).toBeVisible();
    expect(document.body).not.toHaveTextContent('¥');
  });

  it('renders actual log actors and reasons and confirms group rejection', async () => {
    let pending = true;
    mockApi((url, init) => {
      if (init?.method === 'PATCH') {
        pending = false;
        return json({ ok: true });
      }
      if (url.pathname.endsWith('/logs')) return json({ logs: [
        { id: 'l1', type: 'admin_inject', delta: 2, actorName: '示例操作员', reason: '合成核对', relatedId: 'ref-12', createdAt: date },
        { id: 'l2', type: 'order_redeem', delta: -1, adminEmail: 'admin@example.test', createdAt: date },
        { id: 'l3', type: 'order_redeem', delta: -1, createdAt: date },
      ] });
      return json({ groups: pending ? [group, pendingGroup] : [group] });
    });
    render(<GroupsPage />);
    const table = await screen.findByRole('region', { name: '课题组列表' });
    await within(table).findByText(group.name);
    fireEvent.click(within(table).getByRole('button', { name: '查看详情' }));
    const details = screen.getByRole('dialog', { name: group.name });
    for (const item of ['示例操作员', '合成核对', 'ref-12', 'admin@example.test', '管理员']) {
      expect(await within(details).findByText(item)).toBeVisible();
    }
    expect(within(details).queryByText(/个人采购/)).not.toBeInTheDocument();
    fireEvent.click(within(details).getByRole('button', { name: '关闭抽屉' }));
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    const confirmation = screen.getByRole('dialog', { name: '拒绝课题组申请' });
    expect(called('/api/admin/research-groups/g2', 'PATCH')).toHaveLength(0);
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认' }));
    await screen.findByText(/已拒绝「待审示例」/);
    expect(bodyOf(called('/api/admin/research-groups/g2', 'PATCH')[0])).toEqual({ action: 'reject' });
  });

  it('keeps the member selection after a network error or a cancelled MFA challenge', async () => {
    let attempts = 0;
    mockApi((url, init) => {
      if (url.pathname.endsWith('/search')) return json({ users: [shopper] });
      if (url.pathname.includes('/auth/security/step-up')) return json({ methods: [] });
      if (init?.method === 'PATCH') {
        if (++attempts === 1) throw new Error('offline');
        if (attempts === 2) return json({ error: 'Recent MFA verification required' }, 403);
        return json({ ok: true });
      }
      if (url.pathname.endsWith('/logs')) return json({ logs: [] });
      return json({ groups: [group] });
    });
    render(<GroupsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '查看详情' }));
    const drawer = screen.getByRole('dialog', { name: group.name });
    const field = within(drawer).getByLabelText('添加成员');
    fireEvent.change(field, { target: { value: '示例' } });
    fireEvent.click(await within(drawer).findByRole('button', { name: /shopper@example.test/ }));
    const add = within(drawer).getByRole('button', { name: '添加所选成员' });
    fireEvent.click(add);
    expect(await within(drawer).findByText(/更新课题组失败/)).toBeVisible();
    expect(field).toHaveValue(shopper.email);
    fireEvent.click(add);
    const mfa = await screen.findByRole('dialog', { name: '管理员身份确认' });
    fireEvent.click(within(mfa).getByRole('button', { name: '关闭验证窗口' }));
    await waitFor(() => expect(add).toBeEnabled());
    expect(field).toHaveValue(shopper.email);
    fireEvent.click(add);
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('preserves unknown metadata keys when editing product variants', async () => {
    mockApi((_url, init) => init?.method === 'PATCH' ? json({ success: true }) : json({ products: [product] }));
    render(<ProductsPage />);
    expect(await screen.findByText('24 绿分')).toBeVisible();
    expect(screen.getByText('标准 24')).toBeVisible();
    expect(screen.getByText(/主价 20 未对齐最低规格价/)).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    const drawer = screen.getByRole('dialog', { name: '编辑礼遇' });
    expect(within(drawer).getByText(/100 绿分 = 1 元/)).toBeVisible();
    fireEvent.change(within(drawer).getByLabelText('规格 1 积分'), { target: { value: '28' } });
    fireEvent.click(within(drawer).getByRole('button', { name: '保存礼遇' }));
    await screen.findByText('礼遇已保存。');
    expect(bodyOf(called('/api/admin/points/products/p1', 'PATCH')[0]).metadata).toEqual({
      requiresShipping: true, future: { nested: 'keep' }, variants: [{ name: '标准', cost: 28 }],
    });
  });
});
