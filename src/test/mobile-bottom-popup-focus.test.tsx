import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BottomPopup from '@/components/mobile/BottomPopup';

function Sheets() {
  const [open, setOpen] = useState(false);
  const [nested, setNested] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>打开外层</button>
      <BottomPopup label="外层" isOpen={open} onClose={() => setOpen(false)}>
        <button onClick={() => setNested(true)}>打开内层</button>
        <BottomPopup label="内层" isOpen={nested} onClose={() => setNested(false)}>
          <button>最后一项</button>
        </BottomPopup>
      </BottomPopup>
    </>
  );
}

describe('bottom popup keyboard focus', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps the top-left popup mounted for its close-button transition', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    function Menu() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>打开站点导航</button>
          <BottomPopup label="站点导航" placement="top-left" isOpen={open} onClose={() => setOpen(false)}>
            <button>栏目</button>
          </BottomPopup>
        </>
      );
    }

    render(<Menu />);
    const trigger = screen.getByRole('button', { name: '打开站点导航' });
    act(() => trigger.focus());
    fireEvent.click(trigger);
    const close = screen.getByRole('button', { name: '关闭站点导航' });
    expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(screen.getByRole('dialog', { name: '站点导航' })).toHaveClass('opacity-0');
    expect(close).toHaveFocus();

    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole('dialog', { name: '站点导航' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('traps focus in the top sheet and restores both trigger buttons in order', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Sheets />);
    const trigger = screen.getByRole('button', { name: '打开外层' });
    act(() => trigger.focus());
    fireEvent.click(trigger);

    const outer = screen.getByRole('dialog', { name: '外层' });
    const outerClose = within(outer).getByRole('button', { name: '关闭外层' });
    const nestedTrigger = within(outer).getByRole('button', { name: '打开内层' });
    expect(outerClose).toHaveFocus();
    fireEvent.keyDown(outerClose, { key: 'Tab', shiftKey: true });
    expect(nestedTrigger).toHaveFocus();

    fireEvent.click(nestedTrigger);
    const inner = screen.getByRole('dialog', { name: '内层' });
    const innerClose = within(inner).getByRole('button', { name: '关闭内层' });
    const last = within(inner).getByRole('button', { name: '最后一项' });
    expect(innerClose).toHaveFocus();
    fireEvent.keyDown(innerClose, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(innerClose).toHaveFocus();
    fireEvent.keyDown(innerClose, { key: 'Escape' });
    expect(nestedTrigger).toHaveFocus();
    expect(document.body).toHaveAttribute('data-mobile-bottom-popup-open');
    fireEvent.keyDown(nestedTrigger, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(document.body).not.toHaveAttribute('data-mobile-bottom-popup-open');
  });
});
