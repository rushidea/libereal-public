import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/context/ToastContext';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  AdminStickyBatchBar,
  useAdminMfaAction,
  type AdminMfaAction,
  type AdminMfaActionResponse,
} from '@/components/admin/workbench';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AdminPageHeader', () => {
  it('renders navigation, the title and both action slots', () => {
    const create = vi.fn();
    render(
      <AdminPageHeader
        title="商品管理"
        description="查看和编辑目录商品"
        breadcrumbs={[{ label: '管理台', href: '/admin' }, { label: '商品管理' }]}
        primaryAction={{ label: '新建商品', onClick: create }}
        secondaryActions={<button type="button">导出</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: '商品管理' })).not.toHaveClass('font-bold');
    expect(screen.getByRole('link', { name: '管理台' })).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('button', { name: '导出' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '新建商品' }));
    expect(create).toHaveBeenCalledOnce();
  });
});

describe('AdminStatCards', () => {
  it('selects a card and clears its filter when pressed again', () => {
    function Cards() {
      const [active, setActive] = useState<string | null>(null);
      return (
        <AdminStatCards
          cards={[
            { id: 'all', label: '全部', value: 51, active: active === 'all' },
            { id: 'low', label: '库存不足', value: 4, active: active === 'low', tone: 'warning' },
          ]}
          onSelect={setActive}
        />
      );
    }
    render(<Cards />);
    const low = screen.getByRole('button', { name: /库存不足/ });
    fireEvent.click(low);
    expect(low).toHaveAttribute('aria-pressed', 'true');
    expect(within(low).getByText('4')).toHaveClass('tabular-nums');
    fireEvent.click(low);
    expect(low).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: /全部/ }));
    expect(screen.getByRole('button', { name: /全部/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('defaults to single-row strip layout and supports cards variant', () => {
    const { rerender } = render(
      <AdminStatCards
        cards={[
          { id: 'total', label: '全部', value: 12 },
          { id: 'zero', label: '逾期', value: 0, tone: 'error' },
        ]}
        onSelect={vi.fn()}
      />,
    );
    const group = screen.getByRole('group', { name: '统计筛选' });
    expect(group).toHaveClass('overflow-x-auto');
    expect(group).not.toHaveClass('grid');

    rerender(
      <AdminStatCards
        variant="cards"
        cards={[{ id: 'total', label: '全部', value: 12 }]}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('group', { name: '统计筛选' })).toHaveClass('grid');
  });
});

describe('AdminFilterBar', () => {
  it('debounces for 300 ms and flushes immediately on Enter or clear', () => {
    vi.useFakeTimers();
    const search = vi.fn();
    render(<AdminFilterBar value="" onSearch={search} />);
    const input = screen.getByRole('searchbox', { name: '关键词搜索' });
    fireEvent.change(input, { target: { value: 'AB' } });
    act(() => vi.advanceTimersByTime(200));
    fireEvent.change(input, { target: { value: 'ABC' } });
    act(() => vi.advanceTimersByTime(299));
    expect(search).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(search).toHaveBeenCalledExactlyOnceWith('ABC');

    fireEvent.change(input, { target: { value: 'XYZ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(search).toHaveBeenLastCalledWith('XYZ');
    act(() => vi.advanceTimersByTime(300));
    expect(search).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '清除关键词' }));
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(search).toHaveBeenLastCalledWith('');
  });

  it('synchronizes parent updates and cancels a draft when an external reset keeps the same value', () => {
    vi.useFakeTimers();
    const search = vi.fn();
    const { rerender } = render(<AdminFilterBar value="已提交" onSearch={search} resetKey={0} />);
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: '待搜索' } });
    rerender(<AdminFilterBar value="" onSearch={search} resetKey={0} />);
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: '另一关键词' } });
    rerender(<AdminFilterBar value="" onSearch={search} resetKey={1} />);
    expect(input).toHaveValue('');
    act(() => vi.advanceTimersByTime(300));
    expect(search).not.toHaveBeenCalled();
  });

  it('exposes dropdowns, pills, sorting, custom content and reset', () => {
    const filter = vi.fn();
    const sort = vi.fn();
    const reset = vi.fn();
    const options = [{ value: 'all', label: '全部' }, { value: 'active', label: '启用' }];
    render(
      <AdminFilterBar
        value=""
        onSearch={vi.fn()}
        groups={[
          { id: 'status', label: '状态', value: 'all', options, onChange: filter },
          { id: 'pill', label: '审批', value: 'all', variant: 'pills', options, onChange: filter },
        ]}
        sort={{ label: '排序', value: 'latest', options: [{ value: 'latest', label: '最新' }, { value: 'oldest', label: '最早' }], onChange: sort }}
        onReset={reset}
      >
        <button type="button">高级筛选</button>
      </AdminFilterBar>,
    );
    fireEvent.change(screen.getByRole('combobox', { name: '状态' }), { target: { value: 'active' } });
    fireEvent.click(within(screen.getByRole('group', { name: '审批' })).getByRole('button', { name: '启用' }));
    expect(filter.mock.calls).toEqual([['active'], ['active']]);
    fireEvent.change(screen.getByRole('combobox', { name: '排序' }), { target: { value: 'oldest' } });
    expect(sort).toHaveBeenCalledExactlyOnceWith('oldest');
    expect(screen.getByRole('button', { name: '高级筛选' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it('collapses advanced filters into popover with active count, chips, and Escape close', () => {
    const onAdvChange = vi.fn();
    const onChipRemove = vi.fn();
    const options = [{ value: 'all', label: '全部' }, { value: 'pending', label: '待审核' }];
    render(
      <AdminFilterBar
        value=""
        onSearch={vi.fn()}
        hasActiveFilters
        advancedGroups={[
          { id: 'approval', label: '审批状态', value: 'pending', options, onChange: onAdvChange },
        ]}
        activeFilterChips={[
          { id: 'approval', label: '审批状态：待审核', onRemove: onChipRemove },
        ]}
        onReset={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: /更多筛选/ });
    expect(trigger).toHaveTextContent('1');
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '更多筛选' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: '审批状态' }), { target: { value: 'all' } });
    expect(onAdvChange).toHaveBeenCalledWith('all');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '更多筛选' })).not.toBeInTheDocument();

    const chipsRegion = screen.getByRole('region', { name: '已生效筛选' });
    expect(chipsRegion).toHaveTextContent('审批状态：待审核');
    fireEvent.click(within(chipsRegion).getByRole('button', { name: '移除筛选：审批状态：待审核' }));
    expect(onChipRemove).toHaveBeenCalledOnce();
  });
});

describe('AdminPagination', () => {
  it('navigates, clamps direct input to the last page and resets when page size changes', () => {
    const pageSizeChanged = vi.fn();
    function Pages() {
      const [page, setPage] = useState(1);
      return <AdminPagination page={page} pageSize={20} total={125} onPageChange={setPage} onPageSizeChange={pageSizeChanged} />;
    }
    render(<Pages />);
    const previous = screen.getByRole('button', { name: '上一页' });
    const next = screen.getByRole('button', { name: '下一页' });
    const jump = screen.getByRole('textbox', { name: '页码' });
    expect(previous).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('共 125 条，第 1-20 条');
    fireEvent.click(next);
    expect(screen.getByRole('status')).toHaveTextContent('第 21-40 条');
    fireEvent.change(jump, { target: { value: '5' } });
    fireEvent.keyDown(jump, { key: 'Enter' });
    expect(jump).toHaveValue('5');
    expect(screen.getByRole('status')).toHaveTextContent('第 81-100 条');
    fireEvent.change(jump, { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: '跳转' }));
    expect(jump).toHaveValue('7');
    expect(next).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('第 121-125 条');
    fireEvent.click(previous);
    expect(jump).toHaveValue('6');
    fireEvent.change(screen.getByRole('combobox', { name: '每页条数' }), { target: { value: '50' } });
    expect(pageSizeChanged).toHaveBeenCalledExactlyOnceWith(50, 1);
  });
});

describe('AdminDrawer', () => {
  const tabs = [
    { id: 'detail', label: '详情', content: <input aria-label="商品名称" /> },
    { id: 'history', label: '记录', badge: 3, content: '调整记录内容' },
  ];

  it('restores trigger focus on Escape and switches tabs with pointer and keyboard', () => {
    function Drawer() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>打开详情</button>
          <AdminDrawer open={open} title="库存详情" onClose={() => setOpen(false)} tabs={tabs} />
        </>
      );
    }
    render(<Drawer />);
    const trigger = screen.getByRole('button', { name: '打开详情' });
    trigger.focus();
    fireEvent.click(trigger);
    const drawer = screen.getByRole('dialog', { name: '库存详情' });
    expect(drawer).toHaveAttribute('aria-modal', 'true');
    expect(drawer).toHaveFocus();

    fireEvent.keyDown(drawer, { key: 'Tab' });
    expect(screen.getByRole('button', { name: '关闭抽屉' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: '关闭抽屉' }), { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('textbox', { name: '商品名称' })).toHaveFocus();

    const historyTab = screen.getByRole('tab', { name: /记录/ });
    fireEvent.click(historyTab);
    expect(historyTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('调整记录内容');
    historyTab.focus();
    fireEvent.keyDown(historyTab, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: '详情' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: '商品名称' })).toBeVisible();

    fireEvent.keyDown(screen.getByRole('tab', { name: '详情' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '库存详情' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('requires a decision on a dirty close, and lets the user return to editing', () => {
    const close = vi.fn();
    render(<AdminDrawer open title="编辑库存" dirty onClose={close} />);
    const drawer = screen.getByRole('dialog', { name: '编辑库存' });
    const closeButton = within(drawer).getByRole('button', { name: '关闭抽屉' });
    closeButton.focus();
    fireEvent.click(closeButton);
    let confirmation = screen.getByRole('dialog', { name: '放弃未保存的修改？' });
    expect(drawer).toHaveAttribute('inert');
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: '继续编辑' }));
    expect(confirmation).not.toBeInTheDocument();
    expect(closeButton).toHaveFocus();

    fireEvent.click(drawer.previousElementSibling!);
    confirmation = screen.getByRole('dialog', { name: '放弃未保存的修改？' });
    fireEvent.click(within(confirmation).getByRole('button', { name: '放弃修改' }));
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('AdminStickyBatchBar', () => {
  it('appears only with a selection and exposes selection and permission-aware actions', () => {
    const selectAll = vi.fn();
    const clear = vi.fn();
    const exportRows = vi.fn();
    const remove = vi.fn();
    const props = {
      onSelectAll: selectAll,
      onClearSelection: clear,
      actions: [
        { id: 'export', label: '导出', onClick: exportRows },
        { id: 'delete', label: '停用', onClick: remove, variant: 'danger' as const, disabled: true, permissionHint: '需要停用权限' },
      ],
    };
    const { rerender } = render(<AdminStickyBatchBar selectedCount={0} {...props} />);
    expect(screen.queryByRole('region', { name: '批量操作' })).not.toBeInTheDocument();
    rerender(<AdminStickyBatchBar selectedCount={3} {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('已选 3 条');
    fireEvent.click(screen.getByRole('button', { name: '全选' }));
    fireEvent.click(screen.getByRole('button', { name: '取消选择' }));
    fireEvent.click(screen.getByRole('button', { name: '导出' }));
    const denied = screen.getByRole('button', { name: '停用', description: '需要停用权限' });
    expect(denied).toBeDisabled();
    fireEvent.click(denied);
    expect(selectAll).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
    expect(exportRows).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps overflow visible so upward batch popovers are not clipped', () => {
    render(
      <AdminStickyBatchBar selectedCount={2} onClearSelection={vi.fn()} actions={[]}>
        <div role="menu" aria-label="更多批量操作">菜单</div>
      </AdminStickyBatchBar>,
    );
    const bar = screen.getByRole('region', { name: '批量操作' });
    expect(bar.className).toContain('overflow-visible');
    expect(bar.className).not.toContain('overflow-y-auto');
    expect(bar.className).not.toContain('overflow-hidden');
  });
});

describe('AdminConfirmDialog', () => {
  it('requires a nonblank reason, confirms by explicit action and cancels by button or Escape', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <AdminConfirmDialog
        open
        title="停用用户"
        description="停用后将无法登录。"
        tone="danger"
        confirmLabel="确认停用"
        reason={{ label: '停用原因' }}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const reason = screen.getByRole('textbox', { name: /停用原因/ });
    const confirm = screen.getByRole('button', { name: '确认停用' });
    const cancel = screen.getByRole('button', { name: '取消' });
    expect(cancel).toHaveFocus();
    fireEvent.change(reason, { target: { value: '  ' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(reason, { target: { value: '  合同到期  ' } });
    fireEvent.keyDown(reason, { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('合同到期');
    fireEvent.click(cancel);
    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('blocks Escape and both actions while loading', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<AdminConfirmDialog open title="保存修改" loading onCancel={onCancel} onConfirm={onConfirm} />);
    const dialog = screen.getByRole('dialog', { name: '保存修改' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '处理中…' })).toBeDisabled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

function MfaHarness({
  run,
  finish,
}: {
  run: AdminMfaAction<AdminMfaActionResponse>;
  finish: (result: unknown) => void;
}) {
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  return (
    <>
      <button type="button" onClick={() => void runWithMfa(run).then(finish, finish)}>执行管理操作</button>
      <p>{mfaPending ? '操作处理中' : '等待操作'}</p>
      {mfaDialog}
    </>
  );
}

function mockStepUp() {
  const fetchStepUp = vi.fn<typeof fetch>(async (url, options) => {
    expect(String(url).startsWith('/api/auth/security/step-up')).toBe(true);
    if (options?.method !== 'POST') return Response.json({ methods: ['totp'], preferredMethod: 'totp' });
    const body = JSON.parse(String(options.body));
    if (!body.challengeId) {
      expect(body).toEqual({ action: 'admin_sensitive', method: 'totp' });
      return Response.json({ challengeId: 'synthetic-challenge' });
    }
    expect(body).toEqual({ action: 'admin_sensitive', method: 'totp', challengeId: 'synthetic-challenge', code: '123456' });
    return Response.json({ grantToken: 'synthetic-grant' });
  });
  vi.stubGlobal('fetch', fetchStepUp);
  return fetchStepUp;
}

async function verifyMfa() {
  fireEvent.click(await screen.findByRole('button', { name: '开始验证' }));
  fireEvent.change(await screen.findByRole('textbox', { name: '验证器应用中的验证码' }), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: '验证并继续' }));
}

describe('useAdminMfaAction', () => {
  it.each([
    ['Admin MFA required', { status: 200 }],
    ['Recent MFA verification required', { status: 200 }],
    ['安全验证已失效，请重新验证', { status: 403, error: 'Admin MFA required' }],
  ])('opens the shared MFA dialog for %s and replays just once', async (error, reply) => {
    const fetchStepUp = mockStepUp();
    const run = vi.fn<AdminMfaAction<AdminMfaActionResponse>>()
      .mockResolvedValueOnce({ status: 403, error })
      .mockResolvedValueOnce(reply);
    const finish = vi.fn();
    render(<MfaHarness run={run} finish={finish} />);
    fireEvent.click(screen.getByRole('button', { name: '执行管理操作' }));
    expect(await screen.findByRole('dialog', { name: '管理员身份确认' })).toBeVisible();
    expect(screen.getByText('操作处理中')).toBeInTheDocument();
    await verifyMfa();
    await waitFor(() => expect(finish).toHaveBeenCalledExactlyOnceWith({ kind: 'response', response: reply }));
    expect(fetchStepUp).toHaveBeenCalledTimes(3);
    expect(run.mock.calls).toEqual([[], ['synthetic-grant']]);
    expect(screen.queryByRole('dialog', { name: '管理员身份确认' })).not.toBeInTheDocument();
    expect(screen.getByText('等待操作')).toBeInTheDocument();
  });

  it('returns binding instructions and uses the existing toast without opening MFA', async () => {
    const fetchStepUp = mockStepUp();
    const reply = { status: 403, error: 'Admin authenticator policy required' };
    const run = vi.fn<AdminMfaAction<AdminMfaActionResponse>>().mockResolvedValue(reply);
    const finish = vi.fn();
    render(<ToastProvider><MfaHarness run={run} finish={finish} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: '执行管理操作' }));
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('请前往「账户安全」绑定验证器应用并开启双因素认证');
    expect(finish).toHaveBeenCalledExactlyOnceWith({
      kind: 'authenticator-required',
      response: reply,
      message: expect.stringContaining('双因素认证'),
      href: '/account/security',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchStepUp).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledOnce();
  });

  it('keeps a second action from replacing the pending action and settles cancellation', async () => {
    mockStepUp();
    const finish = vi.fn();
    const run = vi.fn<AdminMfaAction<AdminMfaActionResponse>>().mockResolvedValue({ status: 403, error: 'Admin MFA required' });
    render(<MfaHarness run={run} finish={finish} />);
    const action = screen.getByRole('button', { name: '执行管理操作' });
    fireEvent.click(action);
    const dialog = await screen.findByRole('dialog', { name: '管理员身份确认' });
    await screen.findByRole('button', { name: '开始验证' });
    fireEvent.click(action);
    await waitFor(() => expect(finish).toHaveBeenCalledWith({ kind: 'busy' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭验证窗口' }));
    await waitFor(() => expect(finish).toHaveBeenLastCalledWith({ kind: 'cancelled' }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.getByText('等待操作')).toBeInTheDocument();
  });
});
