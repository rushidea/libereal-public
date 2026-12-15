import { act, render, renderHook, screen } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/context/ToastContext';
import { AccountRecordLoading, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';

describe('member records and confirmations', () => {
  it.each(['list', 'detail', 'table'] as const)('announces %s loading and hides simulated rows', (shape) => {
    const { container } = render(<AccountRecordLoading shape={shape} inline message="正在读取会员记录" />);
    expect(screen.getByRole('status')).toHaveTextContent('正在读取会员记录');
    expect(container.querySelector('section')).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelector('.libereal-skeleton')).toHaveAttribute('aria-hidden', 'true');
  });

  it('never executes an old callback after cancellation or a viewer round trip', () => {
    const perform = vi.fn();
    const { result, rerender, unmount } = renderHook(({ scope }) => useAccountConfirmation(scope), {
      initialProps: { scope: 'viewer-a' },
    });
    act(() => result.current.requestConfirmation({ title: '清除记录', perform }));
    const first = result.current.confirmationProps!;
    act(() => first.onCancel());
    act(() => first.onConfirm());

    act(() => result.current.requestConfirmation({ title: '清除记录', perform }));
    const stale = result.current.confirmationProps!;
    rerender({ scope: 'viewer-b' });
    rerender({ scope: 'viewer-a' });
    expect(result.current.confirmationProps).toBeNull();
    act(() => stale.onConfirm());
    unmount();
    stale.onConfirm();
    expect(perform).not.toHaveBeenCalled();
  });

  it('consumes a confirmation once and holds the lock through the async action', async () => {
    let complete!: () => void;
    const perform = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
    const { result } = renderHook(() => useAccountConfirmation('viewer'));
    act(() => result.current.requestConfirmation({ title: '删除记录', perform }));
    const prompt = result.current.confirmationProps!;
    act(() => {
      prompt.onConfirm();
      prompt.onConfirm();
      result.current.requestConfirmation({ title: '删除记录', perform });
    });
    expect(perform).toHaveBeenCalledTimes(1);
    expect(result.current.confirmationProps).toBeNull();
    await act(async () => complete());
    act(() => result.current.requestConfirmation({ title: '删除记录', perform }));
    expect(result.current.confirmationProps).not.toBeNull();
  });

  it('does not deliver a detached panel notice to the shared toast region', () => {
    let showDetached!: (text: string) => void;
    function Reporter() {
      const { showNotice } = useAccountNotice();
      useLayoutEffect(() => { showDetached = showNotice; }, [showNotice]);
      return null;
    }
    const { rerender } = render(<ToastProvider><Reporter /></ToastProvider>);
    rerender(<ToastProvider>{null}</ToastProvider>);
    act(() => showDetached('上一个合成账号的提示'));
    expect(screen.queryByText('上一个合成账号的提示')).not.toBeInTheDocument();
  });

  it('keeps a live message in the page without a toast provider', () => {
    const { result } = renderHook(useAccountNotice);
    act(() => result.current.showNotice('稍后再试'));
    render(<>{result.current.notice}</>);
    expect(screen.getByRole('alert')).toHaveTextContent('稍后再试');
  });
});
