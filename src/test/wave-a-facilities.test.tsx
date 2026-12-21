import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog, EmptyState, formatDate, Modal, RelativeTime } from '@/components/ui';
import { ToastProvider, useOptionalToast, useToast } from '@/context/ToastContext';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const suppression = 'data-suppress-support-widget-count';

describe('Wave A shared dialogs', () => {
  it('loops both Tab directions, dismisses only the top layer and restores trigger focus', () => {
    function Stack() {
      const [parent, setParent] = useState(false);
      const [child, setChild] = useState(false);
      return (
        <>
          <button onClick={() => setParent(true)}>外层入口</button>
          <Modal open={parent} title="外层" onClose={() => setParent(false)}>
            <button onClick={() => setChild(true)}>内层入口</button>
            <button>外层末尾</button>
            <Modal open={child} ariaLabel="内层" variant="drawer" onClose={() => setChild(false)}>
              <button>内层第一项</button>
              <button>内层最后项</button>
            </Modal>
          </Modal>
        </>
      );
    }
    render(<Stack />);
    const outer = screen.getByRole('button', { name: '外层入口' });
    outer.focus();
    fireEvent.click(outer);
    const inner = screen.getByRole('button', { name: '内层入口' });
    expect(inner).toHaveFocus();
    fireEvent.click(inner);

    const top = screen.getByRole('dialog', { name: '内层' });
    const first = within(top).getByRole('button', { name: '内层第一项' });
    const last = within(top).getByRole('button', { name: '内层最后项' });
    expect(first).toHaveFocus();
    expect(top).toHaveAttribute('aria-modal', 'true');
    expect(document.body).toHaveAttribute(suppression, '2');
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.click(screen.getByRole('dialog', { name: '外层' }).parentElement!);
    expect(top).toBeInTheDocument();
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(top).not.toBeInTheDocument();
    expect(inner).toHaveFocus();
    expect(document.body).toHaveAttribute(suppression, '1');

    const backdrop = screen.getByRole('dialog', { name: '外层' }).parentElement!;
    fireEvent.pointerDown(inner, { button: 0, pointerId: 1 });
    fireEvent.click(backdrop);
    expect(backdrop).toBeInTheDocument();
    fireEvent.pointerDown(backdrop, { button: 0, pointerId: 1 });
    fireEvent.click(backdrop);
    expect(backdrop).not.toBeInTheDocument();
    expect(outer).toHaveFocus();
    expect(document.body).not.toHaveAttribute(suppression);
  });

  it('registers simultaneous nesting parent-first and releases both on unmount', () => {
    const child = vi.fn();
    const parent = vi.fn();
    const { unmount } = render(
      <Modal open title="外层" onClose={parent}>
        <Modal open title="内层" onClose={child} closeOnBackdrop={false}>
          <button>内层按钮</button>
        </Modal>
      </Modal>,
    );
    const button = screen.getByRole('button', { name: '内层按钮' });
    expect(button).toHaveFocus();
    fireEvent.click(screen.getByRole('dialog', { name: '内层' }).parentElement!);
    expect(child).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(child).toHaveBeenCalledOnce();
    expect(parent).not.toHaveBeenCalled();
    unmount();
    expect(document.body).not.toHaveAttribute('data-suppress-support-widget');
  });

  it.each([false, true])('restores or preserves focus on a same-commit nested close (explicit target: %s)', async (explicitTarget) => {
    function Stack() {
      const [outer, setOuter] = useState(false);
      const [confirm, setConfirm] = useState(false);
      const [complete, setComplete] = useState(false);
      const target = useRef<HTMLButtonElement>(null);
      useLayoutEffect(() => {
        if (explicitTarget && complete) target.current?.focus();
      }, [complete]);
      return (
        <>
          <button onClick={() => setOuter(true)}>外层入口</button>
          <button ref={target}>操作结果</button>
          <Modal open={outer} title="外层" onClose={() => setOuter(false)}>
            <button onClick={() => setConfirm(true)}>打开确认</button>
            <ConfirmDialog open={confirm} title="内层确认" onCancel={() => setConfirm(false)} onConfirm={() => {
              setOuter(false);
              setConfirm(false);
              setComplete(true);
            }} />
          </Modal>
        </>
      );
    }

    render(<StrictMode><Stack /></StrictMode>);
    const opener = screen.getByRole('button', { name: '外层入口' });
    opener.focus();
    fireEvent.click(opener);
    const innerOpener = screen.getByRole('button', { name: '打开确认' });
    expect(innerOpener).toHaveFocus();
    fireEvent.click(innerOpener);
    const dialog = screen.getByRole('dialog', { name: '内层确认' });
    expect(within(dialog).getByRole('button', { name: '取消' })).toHaveFocus();
    expect(document.body).toHaveAttribute(suppression, '2');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: '确认' })); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body).not.toHaveAttribute(suppression);
    expect(explicitTarget ? screen.getByRole('button', { name: '操作结果' }) : opener).toHaveFocus();
  });

  it.each([false, true])('returns focus to the actual surviving opener after a nested close (explicit target: %s)', async (explicitTarget) => {
    function Stack() {
      const [middle, setMiddle] = useState(false);
      const [top, setTop] = useState(false);
      const [complete, setComplete] = useState(false);
      const result = useRef<HTMLButtonElement>(null);
      useLayoutEffect(() => {
        if (explicitTarget && complete) result.current?.focus();
      }, [complete]);
      return (
        <Modal open title="保留弹窗" onClose={() => {}}>
          <button>其他操作</button>
          <button onClick={() => setMiddle(true)}>打开第二层</button>
          <button ref={result}>操作结果</button>
          <Modal open={middle} title="第二层" onClose={() => setMiddle(false)}>
            <button onClick={() => setTop(true)}>打开第三层</button>
            <ConfirmDialog open={top} title="第三层" onCancel={() => setTop(false)} onConfirm={() => {
              setMiddle(false);
              setTop(false);
              setComplete(true);
            }} />
          </Modal>
        </Modal>
      );
    }
    render(<StrictMode><Stack /></StrictMode>);
    const opener = screen.getByRole('button', { name: '打开第二层' });
    expect(screen.getByRole('button', { name: '其他操作' })).toHaveFocus();
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: '打开第三层' }));
    expect(document.body).toHaveAttribute(suppression, '3');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '确认' })); });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.body).toHaveAttribute(suppression, '1');
    expect(explicitTarget ? screen.getByRole('button', { name: '操作结果' }) : opener).toHaveFocus();
  });

  it('starts confirmations on Cancel, invokes only once per open, and reopens cleanly', () => {
    const cancel = vi.fn();
    const confirm = vi.fn();
    const { rerender } = render(<ConfirmDialog open title="删除草稿" variant="destructive" onCancel={cancel} onConfirm={confirm} />);
    expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();
    const accept = screen.getByRole('button', { name: '确认' });
    expect(accept).toHaveClass('libereal-button-danger');
    expect(accept.parentElement).toHaveClass('border-t');
    act(() => {
      accept.click();
      accept.click();
    });
    expect(confirm).toHaveBeenCalledOnce();
    expect(accept).toBeDisabled();
    rerender(<ConfirmDialog open={false} title="删除草稿" onCancel={cancel} onConfirm={confirm} />);
    rerender(<ConfirmDialog open title="保存草稿" onCancel={cancel} onConfirm={confirm} />);
    expect(screen.getByRole('button', { name: '确认' })).toHaveClass('libereal-button-primary');
    expect(screen.getByRole('button', { name: '确认' })).toBeEnabled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('uses the hold gesture in hold mode and no ordinary click can confirm', () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(<ConfirmDialog open title="确认选项" confirmMode="hold" holdDurationMs={150} onCancel={() => {}} onConfirm={onConfirm} />);
    const accept = screen.getByRole('button', { name: '确认' });
    fireEvent.click(accept);
    expect(onConfirm).not.toHaveBeenCalled();
    accept.focus();
    fireEvent.keyDown(accept, { key: ' ' });
    act(() => vi.advanceTimersByTime(150));
    fireEvent.keyUp(accept, { key: ' ' });
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe('Wave A toast and display facilities', () => {
  function ToastTriggers({ onUndo, onOther }: { onUndo: () => void; onOther: () => void }) {
    const { show, showUndo } = useToast();
    return (
      <>
        <button onClick={() => show('普通提示')}>普通</button>
        <button onClick={() => showUndo({ message: '已更新草稿', onUndo })}>新增撤销</button>
        <button onClick={() => showUndo({ message: '已移除草稿', actionLabel: '恢复草稿', durationMs: 300, onUndo: onOther })}>短撤销</button>
      </>
    );
  }

  it('preserves legacy defaults and uses independent undo expirations with one callback', () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    const onOther = vi.fn();
    render(<ToastProvider><ToastTriggers onUndo={onUndo} onOther={onOther} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: '普通' }));
    fireEvent.click(screen.getByRole('button', { name: '短撤销' }));
    fireEvent.click(screen.getByRole('button', { name: '新增撤销' }));
    expect(screen.getByRole('status')).toHaveClass('bg-[color-mix(in_srgb,var(--brand-color-info-bg)_86%,transparent)]');
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('已更新草稿');
    const short = screen.getByRole('button', { name: '恢复草稿' });
    act(() => vi.advanceTimersByTime(300));
    fireEvent.click(short);
    expect(onOther).not.toHaveBeenCalled();
    const undo = screen.getByRole('button', { name: '撤销' });
    act(() => { undo.click(); undo.click(); });
    expect(onUndo).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(3699));
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('cancels timers on dismiss, honors the default undo deadline and unmounts safely', () => {
    vi.useFakeTimers();
    const undo = vi.fn();
    const { unmount } = render(<ToastProvider><ToastTriggers onUndo={undo} onOther={undo} /></ToastProvider>);
    const create = screen.getByRole('button', { name: '新增撤销' });
    fireEvent.click(create);
    const first = screen.getByRole('button', { name: '撤销' });
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.click(first);
    fireEvent.click(create);
    act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByRole('button', { name: '撤销' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
    fireEvent.click(create);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(undo).not.toHaveBeenCalled();
  });

  it('rejects Undo at its deadline while the expiry timer is still pending', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const undo = vi.fn();
    render(<ToastProvider><ToastTriggers onUndo={undo} onOther={undo} /></ToastProvider>);
    const open = screen.getByRole('button', { name: '短撤销' });
    fireEvent.click(open);
    clock.mockReturnValue(399);
    fireEvent.click(screen.getByRole('button', { name: '恢复草稿' }));
    expect(undo).toHaveBeenCalledOnce();

    clock.mockReturnValue(500);
    fireEvent.click(open);
    const expired = screen.getByRole('button', { name: '恢复草稿' });
    clock.mockReturnValue(800);
    expect(vi.getTimerCount()).toBe(1);
    fireEvent.click(expired);
    expect(expired).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
    expect(undo).toHaveBeenCalledOnce();
  });

  it('preserves the expiration of one toast through a StrictMode effect reconnect', () => {
    vi.useFakeTimers();
    function OnMount() {
      const { show } = useToast();
      const shown = useRef(false);
      useEffect(() => {
        if (shown.current) return;
        shown.current = true;
        show('挂载提示');
      }, [show]);
      return null;
    }
    render(<StrictMode><ToastProvider><OnMount /></ToastProvider></StrictMode>);
    expect(screen.getByRole('status')).toHaveTextContent('挂载提示');
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps both toast entry points safe without a provider', () => {
    const undo = vi.fn();
    render(<ToastTriggers onUndo={undo} onOther={undo} />);
    fireEvent.click(screen.getByRole('button', { name: '普通' }));
    fireEvent.click(screen.getByRole('button', { name: '新增撤销' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(undo).not.toHaveBeenCalled();
  });

  it('offers the optional toast context only when a provider is present', () => {
    const bare = renderHook(useOptionalToast);
    expect(bare.result.current).toBeNull();
    bare.unmount();

    const provided = renderHook(useOptionalToast, { wrapper: ToastProvider });
    expect(provided.result.current).not.toBeNull();
    act(() => provided.result.current?.show('可选提示'));
    expect(screen.getByRole('status')).toHaveTextContent('可选提示');
  });

  it('renders only provided empty state content and actions', () => {
    const open = vi.fn();
    const { rerender } = render(<EmptyState title="没有草稿" icon={<svg />} body="可以新建草稿" primaryAction={{ label: '新建', onClick: open }} secondaryAction={{ label: '查看帮助', href: '/help' }} />);
    expect(screen.getByRole('heading', { name: '没有草稿' })).toHaveClass('font-medium');
    expect(screen.getByText('可以新建草稿')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看帮助' })).toHaveAttribute('href', '/help');
    fireEvent.click(screen.getByRole('button', { name: '新建' }));
    expect(open).toHaveBeenCalledOnce();
    rerender(<EmptyState title="没有草稿" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('exposes a localized exact timestamp with semantic time and handles invalid inputs', () => {
    render(<RelativeTime value="2026-01-01T01:00:00" now={Date.UTC(2026, 0, 1, 1, 2)} locale="en-GB" timeZone="Asia/Shanghai" />);
    const precise = formatDate('2026-01-01T01:00:00Z', { locale: 'en-GB', timeZone: 'Asia/Shanghai' });
    const time = screen.getByTitle(precise);
    expect(time).toHaveAttribute('datetime', '2026-01-01T01:00:00.000Z');
    expect(time).toHaveTextContent('2 分钟前');
    expect(time).toHaveAccessibleDescription(precise);
    expect(time).toHaveAttribute('tabindex', '0');
    const invalid = render(<RelativeTime value={Number.NaN} />);
    expect(invalid.container.querySelector('time')).toBeNull();
    expect(within(invalid.container).getByText('—')).toBeInTheDocument();
  });

  it('accepts explicit offsets and common ISO-shaped input consistently and rejects ambiguous strings', () => {
    const sameInstant = [
      '2026-01-02 03:04:05', '2026-01-02T03:04:05', '2026-01-02T03:04:05Z',
      '2026-01-02 11:04:05+08:00', '2026-01-01T22:04:05-0500',
      new Date('2026-01-02T03:04:05Z'), Date.UTC(2026, 0, 2, 3, 4, 5),
    ];
    const options = { locale: 'en-GB', timeZone: 'UTC' };
    const exact = formatDate(sameInstant[2], options);
    expect(new Set(sameInstant.map((value) => formatDate(value, options)))).toEqual(new Set([exact]));
    for (const date of ['02/01/2026 03:04:05', '2026/01/02', '2026-02-30', '2026-01-02T25:00:00Z', '2026-01-02T03:04:05+24:00']) {
      expect(formatDate(date, options)).toBe('—');
    }
    render(<RelativeTime value="2026-01-02 03:04:05" timeZone="Asia/Shanghai" now={Date.UTC(2026, 0, 2, 3, 5, 5)} />);
    const time = screen.getByText('1 分钟前');
    expect(time).toHaveAttribute('datetime', '2026-01-02T03:04:05.000Z');
  });

  it('hydrates from a stable server label, refreshes at timestamp minute boundaries and clears its timer', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T02:00:20Z'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const time = <RelativeTime value="2026-01-01 02:00:15" />;
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = renderToString(time);
    expect(container).not.toHaveTextContent('刚刚');
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => { root = hydrateRoot(container, time); });
      expect(error).not.toHaveBeenCalled();
      expect(container).toHaveTextContent('刚刚');
      act(() => vi.advanceTimersByTime(55_000));
      expect(container).toHaveTextContent('1 分钟前');
    } finally {
      act(() => root?.unmount());
      container.remove();
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});
