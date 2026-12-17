import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CharCounter, DigitGroup, EdgeFade, FlipMenu, HangingList, HoldToConfirm, InputAffix, KeyValueList,
  LoadingButton, Modal, NumberTicker, ScrollRail, SecretField, SegmentedBar, SegmentedControl,
  Sparkline, StatusDot, StepIndicator, TagOverflow, useExitPresence,
} from '@/components/ui';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockMotion(matches: boolean) {
  const media = new EventTarget();
  Object.assign(media, { matches });
  vi.stubGlobal('matchMedia', vi.fn(() => media));
  return (next: boolean) => {
    Object.assign(media, { matches: next });
    media.dispatchEvent(new Event('change'));
  };
}

function rect(x: number, y: number, width: number, height: number) {
  return new DOMRect(x, y, width, height);
}

describe('Wave A semantic displays', () => {
  it('uses semantic, colon-free key/value and hanging lists', () => {
    const { container } = render(
      <>
        <KeyValueList items={[{ label: '批次', value: '样例-1' }, { label: '包装', value: '样例-2' }]} />
        <HangingList ordered items={['第一条', '第二条']} />
      </>,
    );
    expect(container.querySelector('dl.dv-kv-list dt')).toHaveTextContent('批次');
    expect(container.querySelector('dl dd')).toHaveTextContent('样例-1');
    expect(container.querySelector('dl')).not.toHaveTextContent(/[:：]/);
    const list = screen.getByRole('list');
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('1.')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows text beside semantic status colors and marks all progress steps', () => {
    const { container } = render(<><StatusDot label="已完成" tone="success" /><StepIndicator label="任务进度" steps={['准备', '执行', '完成']} currentStep={1} /></>);
    expect(screen.getByText('已完成').parentElement?.firstChild).toHaveClass('dv-status-dot');
    const steps = within(screen.getByRole('list', { name: '任务进度' })).getAllByRole('listitem');
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect([...container.querySelectorAll('.dv-step-node')].map((node) => node.getAttribute('data-state'))).toEqual(['done', 'current', 'upcoming']);
  });

  it('counts characters beyond the limit and guards invalid limits', () => {
    const { rerender } = render(<CharCounter value="ab😀" max={2} id="limit" />);
    const count = document.getElementById('limit')!;
    expect(count).toHaveTextContent('3 / 2');
    expect(count).toHaveTextContent('超出 1 个字符');
    expect(count).toHaveClass('tabular-nums');
    expect(count).toHaveAttribute('data-over', 'true');
    rerender(<CharCounter value="" max={Number.NaN} id="limit" />);
    expect(count).toHaveTextContent('0 / 0');
    expect(count).toHaveAttribute('data-over', 'false');
  });

  it('gives an SVG trend a text equivalent and rejects invalid numeric series or proportions', () => {
    const { rerender, container } = render(
      <>
        <Sparkline label="样例趋势" values={[-Number.MAX_VALUE, 0, Number.MAX_VALUE]} />
        <SegmentedBar
          label="样例比重"
          segments={[
            { label: '甲', value: Number.MAX_VALUE, tone: 'primary' },
            { label: '乙', value: Number.MAX_VALUE, tone: 'neutral' },
            { label: '无效负数', value: -1 },
            { label: '无效零', value: 0 },
            { label: '无效无穷', value: Infinity },
          ]}
        />
      </>,
    );
    expect(screen.getByRole('img', { name: '样例趋势，上升' }).querySelector('polyline')?.getAttribute('points')).not.toMatch(/NaN|Infinity/);
    const bar = screen.getByRole('group', { name: '样例比重' });
    expect(within(bar).getAllByRole('listitem')).toHaveLength(2);
    expect([...bar.querySelectorAll<HTMLElement>('.dv-segmented-bar > span')].map((part) => part.style.flexGrow)).toEqual(['1', '1']);
    rerender(<><Sparkline label="样例趋势" values={[2, NaN]} /><SegmentedBar label="样例比重" segments={[]} /></>);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(container).toHaveTextContent('暂无数据');
  });

  it('exposes a labelled scroll region, snap items and opt-in edge axes', () => {
    const { container } = render(
      <>
        <ScrollRail label="横向列表" edgeFade>{['第一项', '第二项']}</ScrollRail>
        <EdgeFade axis="y">竖向列表</EdgeFade>
      </>,
    );
    const rail = screen.getByRole('region', { name: '横向列表' });
    expect(rail).toHaveAttribute('tabindex', '0');
    expect(rail).toHaveClass('dv-scroll-snap-x');
    expect(rail.parentElement).toHaveClass('dv-edge-fade-x');
    expect(rail.querySelectorAll('.dv-scroll-snap-item')).toHaveLength(2);
    expect(container.querySelector('.dv-edge-fade-y')).toHaveTextContent('竖向列表');
  });
});

describe('Wave A shared controls', () => {
  it('groups digits and copies raw text only on request, with clipboard failure feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<DigitGroup value=" 1234 5678 " groupSize={2} copyable />);
    expect(screen.getByText('12 34 56 78')).toHaveClass('tabular-nums');
    expect(writeText).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '复制' })));
    expect(writeText).toHaveBeenCalledWith(' 1234 5678 ');
    expect(screen.getByRole('status')).toHaveTextContent('已复制');
    writeText.mockRejectedValueOnce(new Error('clipboard'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '复制' })));
    expect(screen.getByRole('status')).toHaveTextContent('复制失败');
  });

  it('keeps raw secrets out of rendered content until reveal and remasks new or disabled values', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const secret = 'abcd-sample-1234';
    const replacement = 'wxyz-sample-5678';
    const { container, rerender } = render(<SecretField label="样例密钥" value={secret} />);
    expect(container.innerHTML).not.toContain(secret);
    expect(screen.getByText('abcd••••1234')).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '复制' })));
    expect(writeText).toHaveBeenCalledWith(secret);
    expect(container.innerHTML).not.toContain(secret);
    fireEvent.click(screen.getByRole('button', { name: '显示样例密钥' }));
    expect(screen.getByText(secret)).toBeInTheDocument();
    rerender(<SecretField label="样例密钥" value={replacement} />);
    expect(container.innerHTML).not.toContain(replacement);
    fireEvent.click(screen.getByRole('button', { name: '显示样例密钥' }));
    rerender(<SecretField label="样例密钥" value={replacement} disabled />);
    expect(container.innerHTML).not.toContain(replacement);
    expect(screen.getByRole('button', { name: '复制' })).toBeDisabled();
    rerender(<SecretField label="样例密钥" value={replacement} />);
    expect(container.innerHTML).not.toContain(replacement);
    expect(screen.getByRole('button', { name: '显示样例密钥' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '显示样例密钥' }));
    expect(screen.getByText(replacement)).toBeInTheDocument();
  });

  it('reveals overflow through hover or focus and supports Escape without closing an ancestor', () => {
    render(<TagOverflow tags={['甲', '乙', '丙']} limit={1} />);
    const more = screen.getByRole('button', { name: '另外 2 个标签' });
    const popup = document.getElementById(more.getAttribute('aria-controls')!)!;
    expect(popup).toHaveAttribute('hidden');
    fireEvent.pointerOver(more, { pointerType: 'mouse' });
    expect(more).toHaveAttribute('aria-expanded', 'true');
    fireEvent.pointerOut(more, { pointerType: 'mouse', relatedTarget: popup });
    expect(popup).not.toHaveAttribute('hidden');
    fireEvent.pointerOut(popup, { pointerType: 'mouse', relatedTarget: document.body });
    expect(popup).toHaveAttribute('hidden');
    act(() => more.focus());
    expect(more).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(more, { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  it('fixes loading label and spinner in the same grid and suppresses disabled actions', () => {
    const click = vi.fn();
    const { rerender } = render(<LoadingButton loading onClick={click}>保存选项</LoadingButton>);
    const busy = screen.getByRole('button');
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(busy).toHaveClass('dv-loading-btn');
    expect(busy.querySelector('.dv-loading-label')).toHaveTextContent('保存选项');
    expect(busy.querySelector('.dv-loading-label')).toHaveClass('inline-flex', 'items-center', 'justify-center', 'gap-2');
    expect(busy.querySelector('.dv-loading-spinner')).toBeInTheDocument();
    expect(busy.querySelector('.dv-loading-spinner')).toHaveClass('inline-flex', 'items-center', 'justify-center', 'gap-2');
    fireEvent.click(busy);
    expect(click).not.toHaveBeenCalled();
    rerender(<LoadingButton onClick={click}>保存选项</LoadingButton>);
    fireEvent.click(screen.getByRole('button', { name: '保存选项' }));
    expect(click).toHaveBeenCalledOnce();
  });

  it('provides an accessible affixed input and lets arrows skip disabled options', () => {
    function Group() {
      const [value, setValue] = useState('first');
      return <SegmentedControl label="模式" value={value} onChange={setValue} options={[
        { value: 'first', label: '第一项' }, { value: 'disabled', label: '停用', disabled: true }, { value: 'last', label: '末项' },
      ]} />;
    }
    render(<><InputAffix label="长度" prefix="约" suffix="厘米" defaultValue="4" /><Group /></>);
    const input = screen.getByLabelText('长度');
    expect(input).toHaveClass('min-h-[44px]');
    expect(input).toHaveValue('4');
    expect(input.parentElement?.querySelectorAll('.dv-input-affix-slot')).toHaveLength(2);
    const group = screen.getByRole('radiogroup', { name: '模式' });
    const first = within(group).getByRole('radio', { name: '第一项' });
    const last = within(group).getByRole('radio', { name: '末项' });
    expect(within(group).getByRole('radio', { name: '停用' })).toBeDisabled();
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(last).toHaveFocus();
    expect(last).toBeChecked();
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    expect(first).toBeChecked();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(last).toHaveFocus();
  });
});

describe('Wave A motion and menu interaction', () => {
  it('cancels interrupted holds, ignores ordinary clicks and repeat keys, and confirms once per gesture', () => {
    vi.useFakeTimers();
    mockMotion(true);
    const confirm = vi.fn();
    const { rerender, unmount } = render(<HoldToConfirm durationMs={200} onConfirm={confirm}>长按确认</HoldToConfirm>);
    const control = screen.getByRole('button', { name: '长按确认' });
    const advance = (time: number) => act(() => vi.advanceTimersByTime(time));

    fireEvent.click(control);
    fireEvent.keyDown(control, { key: 'Enter', repeat: true });
    advance(220);
    expect(confirm).not.toHaveBeenCalled();

    control.focus();
    fireEvent.keyDown(control, { key: 'Enter' });
    fireEvent.blur(control);
    advance(220);
    expect(confirm).not.toHaveBeenCalled();

    const start = () => fireEvent.pointerDown(control, { pointerId: 7, isPrimary: true, button: 0, clientX: 5, clientY: 5 });
    start();
    expect(control).toHaveAttribute('data-holding', 'true');
    fireEvent.lostPointerCapture(control, { pointerId: 7 });
    advance(220);
    expect(confirm).not.toHaveBeenCalled();

    vi.spyOn(control, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 44, 44));
    start();
    fireEvent.pointerMove(control, { pointerId: 7, clientX: 70, clientY: 12 });
    advance(220);
    expect(confirm).not.toHaveBeenCalled();

    start();
    rerender(<HoldToConfirm durationMs={200} disabled onConfirm={confirm}>长按确认</HoldToConfirm>);
    advance(220);
    expect(confirm).not.toHaveBeenCalled();
    rerender(<HoldToConfirm durationMs={200} onConfirm={confirm}>长按确认</HoldToConfirm>);
    expect(control).not.toHaveAttribute('data-holding');

    start();
    advance(200);
    fireEvent.pointerUp(control, { pointerId: 7 });
    fireEvent.click(control);
    expect(confirm).toHaveBeenCalledOnce();
    start();
    unmount();
    advance(220);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('immediately removes on reduced motion, cancels stale exits, and clears listeners', () => {
    vi.useFakeTimers();
    const setReduced = mockMotion(false);
    const { result, rerender, unmount } = renderHook(({ open }) => useExitPresence(open), { initialProps: { open: true } });
    rerender({ open: false });
    expect(result.current.exiting).toBe(true);
    expect(result.current.className).toBe('dv-exit-item');
    rerender({ open: true });
    act(() => vi.advanceTimersByTime(200));
    expect(result.current.present).toBe(true);
    expect(result.current.exiting).toBe(false);
    rerender({ open: false });
    act(() => vi.advanceTimersByTime(180));
    expect(result.current.present).toBe(false);
    rerender({ open: true });
    act(() => setReduced(true));
    rerender({ open: false });
    expect(result.current.present).toBe(false);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('moves ticker frames to the target, replaces interrupted work, and skips RAF under reduced motion', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const setReduced = mockMotion(false);
    const { container, rerender, unmount } = render(<NumberTicker value={0} durationMs={100} />);
    const visible = () => container.querySelector('[aria-hidden="true"]');
    rerender(<NumberTicker value={100} durationMs={100} />);
    act(() => vi.advanceTimersToNextFrame());
    expect(Number(visible()?.textContent)).toBeGreaterThan(0);
    expect(Number(visible()?.textContent)).toBeLessThan(100);
    rerender(<NumberTicker value={200} durationMs={100} />);
    act(() => vi.advanceTimersToNextFrame());
    expect(Number(visible()?.textContent)).toBeLessThan(200);
    act(() => {
      for (let i = 0; i < 8; i++) vi.advanceTimersToNextFrame();
    });
    expect(visible()).toHaveTextContent('200');
    act(() => setReduced(true));
    rerender(<NumberTicker value={12.5} fractionDigits={1} />);
    expect(visible()).toHaveTextContent('12.5');
    rerender(<NumberTicker value={Infinity} />);
    expect(visible()).toHaveTextContent('—');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fits the viewport in two axes and handles menu keyboard and outside input inside a Modal', () => {
    const close = vi.fn();
    const select = vi.fn();
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 800);
    let triggerNearEdge = true;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'menu') return rect(0, 0, 160, 130);
      return triggerNearEdge ? rect(345, 735, 44, 44) : rect(16, 16, 44, 44);
    });
    render(<Modal open title="弹层示例" onClose={close}>
      <FlipMenu label="选项" items={[
        { id: 'a', label: 'Alpha', onSelect: select }, { id: 'b', label: 'Beta', onSelect: select, disabled: true },
        { id: 'g', label: 'Gamma', onSelect: select },
      ]} />
      <button>其他选项</button>
    </Modal>);
    const entry = screen.getByRole('button', { name: '选项' });
    fireEvent.keyDown(entry, { key: 'ArrowUp' });
    const menu = screen.getByRole('menu', { name: '选项' });
    expect(menu).toHaveAttribute('data-flip-x', 'left');
    expect(menu).toHaveAttribute('data-flip-y', 'top');
    expect(parseFloat(menu.style.left)).toBeLessThan(0);
    expect(parseFloat(menu.style.top)).toBeLessThan(0);
    const alpha = within(menu).getByRole('menuitem', { name: 'Alpha' });
    const gamma = within(menu).getByRole('menuitem', { name: 'Gamma' });
    expect(gamma).toHaveFocus();
    fireEvent.keyDown(gamma, { key: 'ArrowDown' });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(alpha, { key: 'g' });
    expect(gamma).toHaveFocus();
    triggerNearEdge = false;
    fireEvent.scroll(window);
    expect(menu).toHaveAttribute('data-flip-x', 'right');
    expect(menu).toHaveAttribute('data-flip-y', 'bottom');
    fireEvent.keyDown(gamma, { key: 'Escape' });
    expect(entry).toHaveFocus();
    expect(menu).not.toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(entry);
    fireEvent.pointerDown(screen.getByRole('button', { name: '其他选项' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.click(entry);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Alpha' }));
    expect(select).toHaveBeenCalledOnce();
    expect(entry).toHaveFocus();
  });
});
