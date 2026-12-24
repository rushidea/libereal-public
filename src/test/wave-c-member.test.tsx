import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Suspense, createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AccountPage from '@/app/account/page';
import AddressListPage from '@/app/account/addresses/page';
import AddressDetailPage from '@/app/account/addresses/[id]/page';
import PointsTopupSection, { type PointsBalanceView } from '@/components/points/PointsTopupSection';
import OrganizationsPanel from '@/components/account/OrganizationsPanel';
import { ToastProvider } from '@/context/ToastContext';
import type { Product } from '@/types/Product';

const mocks = vi.hoisted(() => ({
  viewer: 'synthetic-member-a',
  tab: 'wishlist',
  replace: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
  remove: vi.fn<(id: string) => Promise<void>>(),
  restore: vi.fn<(item: Product) => Promise<void>>(),
  confirmed: null as (() => void) | null,
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { id: mocks.viewer } } }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams({ tab: mocks.tab }),
}));
const router = { replace: mocks.replace };
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/AccountSidebar', () => ({ default: () => null }));
vi.mock('@/components/account/OrdersPanel', () => ({ default: () => null }));
vi.mock('@/components/account/InquiriesPanel', () => ({ default: () => null }));
vi.mock('@/components/security/SecurityStepUpDialog', () => ({ default: () => null }));
vi.mock('@/components/QuickOrderModal', () => ({ default: () => null }));
vi.mock('@/components/spectra/SpectrumViewer', () => ({ default: () => null }));
vi.mock('@/components/community/Panels', () => ({ ProtocolsPanel: () => null, RecipesPanel: () => null }));
vi.mock('@/context/CustomerNotificationsContext', () => ({
  useMarkNotificationModuleRead: () => undefined,
  useCustomerNotifications: () => ({
    unreadByModule: { notifications: 0, orders: 0, inquiries: 0 },
    markIdsRead: async () => undefined,
    markAllRead: async () => undefined,
  }),
}));
vi.mock('@/context/WishlistContext', () => ({ useWishlist: () => useContext(WishlistFixture)! }));
vi.mock('@/components/ui/ConfirmDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/ConfirmDialog')>();
  return {
    ...actual,
    ConfirmDialog: (props: Parameters<typeof actual.ConfirmDialog>[0]) => {
      if (props.open) mocks.confirmed = props.onConfirm;
      return <actual.ConfirmDialog {...props} />;
    },
  };
});

const one: Product = { id: 'synthetic-one', name: 'Synthetic item one', brand: 'Fixture', catalogNumber: 'TEST-1', inStock: true };
const two: Product = { id: 'synthetic-two', name: 'Synthetic item two', brand: 'Fixture', catalogNumber: 'TEST-2', inStock: true };
const address = {
  id: 'synthetic-address', name: '合成收货人', phone: '0000000', address: '合成地址',
  institution: null, label: null, isDefault: 0,
  createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-02T12:00:00Z',
};

function useSyntheticWishlist() {
  const [wishlist, setWishlist] = useState([one, two]);
  return {
    wishlist,
    isLoading: false,
    isSyncing: false,
    removeFromWishlist: useCallback(async (id: string) => {
      setWishlist(items => items.filter(item => item.id !== id));
      await mocks.remove(id);
    }, []),
    addToWishlist: useCallback(async (item: Product) => {
      setWishlist(items => items.some(current => current.id === item.id) ? items : [...items, item]);
      await mocks.restore(item);
    }, []),
    replaceWithLateViewerRows: () => setWishlist([one, two]),
  };
}

const WishlistFixture = createContext<ReturnType<typeof useSyntheticWishlist> | null>(null);

function Providers({ children }: { children: ReactNode }) {
  const model = useSyntheticWishlist();
  return (
    <ToastProvider>
      <WishlistFixture.Provider value={model}>
        {children}
        <button type="button" onClick={() => void model.addToWishlist(one)}>在其他入口重新收藏测试商品</button>
        <button type="button" onClick={() => void model.removeFromWishlist(one.id)}>在其他入口移除测试商品</button>
        <button type="button" onClick={model.replaceWithLateViewerRows}>模拟共享收藏收到上一用户数据</button>
      </WishlistFixture.Provider>
    </ToastProvider>
  );
}

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function addressDeleteCalls() {
  return mocks.fetch.mock.calls.filter(([input, init]) =>
    String(input).startsWith('/api/addresses/') && init?.method === 'DELETE');
}

function groupBalance(id: string, memberName = '合成成员'): PointsBalanceView {
  return {
    personalPoints: 50,
    group: {
      id, name: '合成课题组', points: 10, role: 'owner', status: 'approved', locked: false, usable: true,
      members: [{ id: 'synthetic-group-member', role: 'member', user: { id: 'synthetic-user', email: null, name: memberName } }],
    },
  };
}

beforeEach(() => {
  mocks.viewer = 'synthetic-member-a';
  mocks.tab = 'wishlist';
  mocks.confirmed = null;
  mocks.replace.mockReset();
  mocks.remove.mockReset().mockResolvedValue(undefined);
  mocks.restore.mockReset().mockResolvedValue(undefined);
  mocks.fetch.mockReset().mockImplementation(async (input, init) => {
    const path = String(input);
    if (path === '/api/wishlist') return Response.json([one, two]);
    if (path === '/api/addresses' && (!init?.method || init.method === 'GET')) return Response.json([address]);
    if (path === '/api/addresses/synthetic-address' && init?.method === 'DELETE') return Response.json({ success: true });
    if (path === '/api/addresses/synthetic-address') return Response.json(address);
    return Response.json({});
  });
  vi.stubGlobal('fetch', mocks.fetch);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('会员地址确认', () => {
  it('offers keyboard cancellation and only deletes the quick address after confirmation', async () => {
    mocks.tab = 'addresses';
    render(<AccountPage />, { wrapper: Providers });
    const trigger = await screen.findByRole('button', { name: '删除' });
    trigger.focus();
    fireEvent.click(trigger);
    let dialog = screen.getByRole('dialog', { name: '删除收货地址？' });
    expect(dialog).toHaveTextContent('合成收货人');
    expect(await within(dialog).findByRole('button', { name: '取消' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(addressDeleteCalls()).toHaveLength(0);
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    dialog = screen.getByRole('dialog', { name: '删除收货地址？' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: '删除地址' })); });
    expect(addressDeleteCalls()).toHaveLength(1);
    expect(screen.getByText('暂无收货地址')).toBeVisible();
  });

  it('keeps a quick save error inline and keeps the original PATCH fields when editing', async () => {
    mocks.tab = 'addresses';
    const baseline = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (input, init) =>
      init?.method === 'PATCH' ? Response.json({ error: 'synthetic' }, { status: 409 }) : baseline(input, init));
    render(<AccountPage />, { wrapper: Providers });
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByRole('textbox', { name: '收货人' }), { target: { value: '更新后的合成收货人' } });
    fireEvent.click(screen.getByRole('button', { name: '保存地址' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('保存地址失败');
    expect(mocks.fetch).toHaveBeenCalledWith('/api/addresses/synthetic-address', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ id: address.id, name: '更新后的合成收货人', phone: address.phone, address: address.address, institution: '' }),
    }));
  });

  it('invalidates old list deletion callbacks when the signed-in member changes', async () => {
    const view = render(<AddressListPage />, { wrapper: Providers });
    fireEvent.click(await screen.findByRole('button', { name: '删除 合成收货人 的地址' }));
    const oldConfirm = mocks.confirmed;
    expect(oldConfirm).toBeTypeOf('function');
    mocks.viewer = 'synthetic-member-b';
    view.rerender(<AddressListPage />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => { oldConfirm?.(); });
    expect(addressDeleteCalls()).toHaveLength(0);
  });

  it('redirects after successful detail deletion and ignores a duplicate callback', async () => {
    const params = Promise.resolve({ id: address.id });
    await act(async () => { render(<Suspense><AddressDetailPage params={params} /></Suspense>, { wrapper: Providers }); });
    fireEvent.click(await screen.findByRole('button', { name: '删除' }));
    const confirm = screen.getByRole('button', { name: '删除地址' });
    const callback = mocks.confirmed;
    await act(async () => { fireEvent.click(confirm); callback?.(); });
    expect(addressDeleteCalls()).toHaveLength(1);
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/account/addresses');
  });
});

describe('收藏撤销', () => {
  function removeOne() {
    fireEvent.click(screen.getByRole('button', { name: '移除收藏 Synthetic item one' }));
  }

  async function renderWishlist() {
    const view = render(<AccountPage />, { wrapper: Providers });
    await act(async () => {});
    return view;
  }

  it('offers a five-second undo after removal settles and restores the captured item', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const removal = deferred();
    mocks.remove.mockReturnValue(removal.promise);
    await renderWishlist();
    removeOne();
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(one.id);
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
    await act(async () => { removal.resolve(); });
    act(() => { vi.advanceTimersByTime(4999); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })); });
    expect(mocks.restore).toHaveBeenCalledExactlyOnceWith(one);
    expect(screen.getByText(one.name)).toBeVisible();
  });

  it('expires the shared undo after five seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    await renderWishlist();
    await act(async () => { removeOne(); });
    expect(screen.getByRole('button', { name: '撤销' })).toBeVisible();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('does not allow an older undo after confirming clear', async () => {
    await renderWishlist();
    await act(async () => { removeOne(); });
    fireEvent.click(screen.getByRole('button', { name: '清空收藏' }));
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: '清空收藏？' })).getByRole('button', { name: '清空收藏' }));
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })); });
    expect(mocks.remove.mock.calls).toEqual([[one.id], [two.id]]);
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('does not issue an undo when a preceding removal finishes after clear', async () => {
    const removal = deferred();
    mocks.remove.mockReturnValue(removal.promise);
    await renderWishlist();
    removeOne();
    fireEvent.click(screen.getByRole('button', { name: '清空收藏' }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: '清空收藏？' })).getByRole('button', { name: '清空收藏' }));
      removal.resolve();
    });
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull();
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('does not restore an old removal after an outside re-add and another removal', async () => {
    await renderWishlist();
    await act(async () => { removeOne(); });
    fireEvent.click(screen.getByRole('button', { name: '在其他入口重新收藏测试商品' }));
    fireEvent.click(screen.getByRole('button', { name: '在其他入口移除测试商品' }));
    mocks.restore.mockClear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })); });
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it('ignores a previous viewer’s late response and clears only the verified current viewer’s rows', async () => {
    const oldRead = deferred();
    const fresh = { ...two, id: 'synthetic-new-viewer', name: 'Synthetic verified item' };
    const baseline = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (input, init) => {
      if (String(input) !== '/api/wishlist') return baseline(input, init);
      if (mocks.viewer === 'synthetic-member-a') {
        await oldRead.promise;
        return Response.json([one]);
      }
      return Response.json([fresh]);
    });
    const view = await renderWishlist();
    expect(screen.queryByText(one.name)).toBeNull();
    mocks.viewer = 'synthetic-member-b';
    view.rerender(<AccountPage />);
    await screen.findByText(fresh.name);
    await act(async () => {
      oldRead.resolve();
      fireEvent.click(screen.getByRole('button', { name: '模拟共享收藏收到上一用户数据' }));
    });
    expect(screen.queryByText(one.name)).toBeNull();
    expect(screen.getByText(fresh.name)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '清空收藏' }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: '清空收藏？' })).getByRole('button', { name: '清空收藏' }));
    });
    expect(mocks.remove.mock.calls).toEqual([[fresh.id]]);
  });

  it('does not restore the old member’s item after the viewer switches', async () => {
    const view = await renderWishlist();
    await act(async () => { removeOne(); });
    mocks.viewer = 'synthetic-member-b';
    view.rerender(<AccountPage />);
    expect(screen.queryByRole('button', { name: '移除收藏 Synthetic item two' })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })); });
    expect(mocks.restore).not.toHaveBeenCalled();
  });
});

describe('组织操作目标边界', () => {
  it('ignores a delayed invitation result after the member switches', async () => {
    const invite = deferred();
    mocks.fetch.mockImplementationOnce(async () => {
      await invite.promise;
      return Response.json({ member: { user: { name: '只属于原会话的合成成员' } } });
    });
    const onBalanceChange = vi.fn();
    const balance = groupBalance('synthetic-group');
    const view = render(<PointsTopupSection balance={balance} onBalanceChange={onBalanceChange} />, { wrapper: Providers });
    fireEvent.change(screen.getByRole('textbox', { name: '成员邮箱' }), { target: { value: 'fixture@example.invalid' } });
    fireEvent.click(screen.getByRole('button', { name: '添加成员' }));
    expect(mocks.fetch).toHaveBeenCalledWith('/api/research-groups', expect.objectContaining({ method: 'PATCH' }));
    mocks.viewer = 'synthetic-member-b';
    view.rerender(<PointsTopupSection balance={groupBalance('synthetic-group-b')} onBalanceChange={onBalanceChange} />);
    await act(async () => { invite.resolve(); });
    expect(screen.queryByText(/只属于原会话/)).toBeNull();
    expect(onBalanceChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '添加成员' })).toBeEnabled();
  });

  it('hides online Alipay cash top-up by default and shows offline corporate transfer guidance', () => {
    const onBalanceChange = vi.fn();
    render(<PointsTopupSection balance={groupBalance('synthetic-group')} onBalanceChange={onBalanceChange} />);
    expect(screen.getByText('预付充值说明')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: '购买蓝色积分' })).toBeNull();
    expect(screen.queryByRole('button', { name: /支付宝支付/ })).toBeNull();
  });

  it('never reads the payment redirect from a response after the viewer changes', async () => {
    const topup = deferred();
    const redirect = vi.fn(() => '/synthetic-payment-page');
    mocks.fetch.mockImplementationOnce(async () => {
      await topup.promise;
      return {
        ok: true,
        json: async () => ({ get redirectUrl() { return redirect(); } }),
      } as Response;
    });
    const onBalanceChange = vi.fn();
    const balance = groupBalance('synthetic-group');
    const view = render(<PointsTopupSection balance={balance} onBalanceChange={onBalanceChange} topupEnabled />);
    fireEvent.change(screen.getByRole('spinbutton', { name: '购买蓝色积分' }), { target: { value: '12.34' } });
    fireEvent.click(screen.getByRole('button', { name: '支付宝支付 ¥12.34' }));
    expect(mocks.fetch).toHaveBeenCalledWith('/api/points/topup', expect.objectContaining({ method: 'POST' }));
    mocks.viewer = 'synthetic-member-b';
    view.rerender(<PointsTopupSection balance={null} onBalanceChange={onBalanceChange} topupEnabled />);
    await act(async () => { topup.resolve(); });
    expect(redirect).not.toHaveBeenCalled();
    expect(onBalanceChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '支付宝支付 ¥12.34' })).toBeEnabled();
  });

  it('invalidates a member removal when a new group replaces the displayed group', async () => {
    const onBalanceChange = vi.fn();
    const view = render(<PointsTopupSection balance={groupBalance('synthetic-group-a')} onBalanceChange={onBalanceChange} />);
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    const stale = mocks.confirmed;
    expect(screen.getByRole('dialog')).toHaveTextContent('合成成员');
    view.rerender(<PointsTopupSection balance={groupBalance('synthetic-group-b')} onBalanceChange={onBalanceChange} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => { stale?.(); });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(onBalanceChange).not.toHaveBeenCalled();
  });

  it('invalidates the same group member ID when its underlying member version changes', async () => {
    const onBalanceChange = vi.fn();
    const view = render(<PointsTopupSection balance={groupBalance('synthetic-group')} onBalanceChange={onBalanceChange} />);
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    const stale = mocks.confirmed;
    view.rerender(<PointsTopupSection balance={groupBalance('synthetic-group', '更新后的合成成员')} onBalanceChange={onBalanceChange} />);
    await act(async () => { stale?.(); });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(onBalanceChange).not.toHaveBeenCalled();
  });

  it('sends one scoped group removal and refreshes the balance after success', async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ member: { name: '合成成员' } }));
    const onBalanceChange = vi.fn();
    render(<PointsTopupSection balance={groupBalance('synthetic-group')} onBalanceChange={onBalanceChange} />);
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    const callback = mocks.confirmed;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '移除成员' })); callback?.(); });
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith('/api/research-groups', expect.objectContaining({
      method: 'DELETE', body: JSON.stringify({ memberId: 'synthetic-group-member' }),
    }));
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('已移除 合成成员');
  });

  it('cannot submit a previous organization’s exit request after another selection', async () => {
    const organization = { id: 'org-a', name: '合成组织甲', status: 'active', ownerUserId: 'external-owner', membershipId: 'membership-a', roles: [{ key: 'researcher', name: '研究员' }] };
    mocks.fetch.mockImplementation(async url => Response.json(String(url) === '/api/organizations'
      ? { organizations: [organization, { ...organization, id: 'org-b', name: '合成组织乙', membershipId: 'membership-b' }] }
      : { members: [], approvals: [] }));
    render(<OrganizationsPanel />);
    await waitFor(() => expect(screen.getByRole('button', { name: '退出组织' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '退出组织' }));
    const stale = mocks.confirmed;
    expect(stale).toBeTypeOf('function');
    fireEvent.click(screen.getByRole('button', { name: /合成组织乙/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => { stale?.(); });
    expect(mocks.fetch.mock.calls.some(([url]) => String(url).endsWith('/leave'))).toBe(false);
  });
});
