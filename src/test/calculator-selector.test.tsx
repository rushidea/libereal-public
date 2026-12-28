import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CalculatorSelector from '@/components/calculators/CalculatorSelector';
import CalculatorsPanel from '@/components/calculators/CalculatorsPanel';
import SiteOverviewGroupCard from '@/components/SiteOverviewGroupCard';
import {
  CALCULATOR_PREFERENCES_STORAGE_KEY,
  DEFAULT_CALCULATOR_ORDER,
} from '@/lib/calculator-preferences';

const sessionState = vi.hoisted(() => ({
  status: 'unauthenticated' as 'authenticated' | 'unauthenticated',
  data: null as { user: { id: string; name?: string } } | null,
}));

vi.mock('next-auth/react', () => ({
  useSession: () => sessionState,
}));

describe('CalculatorSelector mobile collapsible UX', () => {
  it('starts collapsed on mobile, filters via search, and collapses after selecting a tool', () => {
    const onSelect = vi.fn();
    render(<CalculatorSelector activeType="dilution" onSelect={onSelect} />);

    const toggle = screen.getByRole('button', { name: /切换工具 \(20\)/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const panel = document.getElementById('calculator-selector-panel');
    expect(panel).toBeTruthy();
    expect(panel).toHaveClass('hidden', 'sm:block');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveClass('block', 'sm:block');

    const searchInput = screen.getByRole('searchbox', { name: '搜索计算器' });
    fireEvent.change(searchInput, { target: { value: '离心' } });

    expect(screen.getByRole('button', { name: /离心换算/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /实验计时器/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /离心换算/ }));
    expect(onSelect).toHaveBeenCalledWith('centrifuge');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveClass('hidden', 'sm:block');
  });

  it('shows login link when unauthenticated and supports sorting actions when authenticated', () => {
    const onOrderChange = vi.fn();
    const onResetOrder = vi.fn();
    const { rerender } = render(
      <CalculatorSelector
        activeType="dilution"
        onSelect={vi.fn()}
        isAuthenticated={false}
      />,
    );

    expect(screen.getByRole('link', { name: /登录自定义排序/ })).toHaveAttribute(
      'href',
      '/login?callbackUrl=%2Fresearch-tools%2Fcalculators',
    );
    expect(screen.queryByRole('button', { name: /调整排序/ })).not.toBeInTheDocument();

    rerender(
      <CalculatorSelector
        activeType="dilution"
        onSelect={vi.fn()}
        isAuthenticated
        orderedTypes={DEFAULT_CALCULATOR_ORDER}
        onOrderChange={onOrderChange}
        onResetOrder={onResetOrder}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /调整排序/ }));
    fireEvent.click(screen.getByRole('button', { name: '将离心换算置顶' }));
    expect(onOrderChange).toHaveBeenCalledWith(
      expect.arrayContaining(['centrifuge', 'dilution']),
    );
    expect(onOrderChange.mock.calls[0][0][0]).toBe('centrifuge');

    rerender(
      <CalculatorSelector
        activeType="dilution"
        onSelect={vi.fn()}
        isAuthenticated
        orderedTypes={onOrderChange.mock.calls[0][0]}
        onOrderChange={onOrderChange}
        onResetOrder={onResetOrder}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /恢复默认/ }));
    expect(onResetOrder).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole('button', { name: /完成排序/ })[0]);
    expect(screen.getByRole('button', { name: /调整排序/ })).toBeInTheDocument();
  });
});

describe('CalculatorsPanel resume position', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      writable: true,
      configurable: true,
    });
    sessionState.status = 'unauthenticated';
    sessionState.data = null;
    vi.restoreAllMocks();
    Object.defineProperty(window, 'scrollTo', {
      value: vi.fn(),
      writable: true,
      configurable: true,
    });
  });

  it('auto-restores lastUsed from synced preferences when no initialType is given', async () => {
    sessionState.status = 'authenticated';
    sessionState.data = { user: { id: 'user-1', name: 'Test User' } };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          hasSaved: true,
          preferences: {
            order: ['centrifuge', ...DEFAULT_CALCULATOR_ORDER.filter((t) => t !== 'centrifuge')],
            lastUsed: 'centrifuge',
            lastGroup: 'solution',
            lastScrollY: 320,
            updatedAt: '2026-12-28T00:00:00.000Z',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    render(<CalculatorsPanel />);

    await waitFor(() => {
      expect(screen.getByText('已回到上次使用：离心换算')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/user/calculator-preferences', { method: 'GET' });
  });

  it('offers one-tap jump back when opened on a different initialType', async () => {
    window.localStorage.setItem(
      CALCULATOR_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        order: DEFAULT_CALCULATOR_ORDER,
        lastUsed: 'lab-timer',
        lastGroup: 'bench',
        lastScrollY: 420,
        updatedAt: '2026-12-28T00:00:00.000Z',
      }),
    );

    render(<CalculatorsPanel initialType="dilution" />);

    await waitFor(() => {
      expect(screen.getByText('上次使用：实验计时器')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '回到上次位置' }));
    await waitFor(() => {
      expect(screen.getByText('已回到上次使用：实验计时器')).toBeInTheDocument();
    });
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 420, behavior: 'smooth' });
  });
});

describe('SiteOverviewGroupCard mobile collapsible UX', () => {
  it('starts collapsed on mobile while staying visible on md+ and toggles on click', () => {
    render(
      <SiteOverviewGroupCard
        collapsibleOnMobile
        group={{
          id: 'solution-centrifuge',
          label: '溶液、浓度与离心计算',
          items: [
            { id: 'calc-dilution', label: '溶液稀释计算器', href: '/research-tools/calculators?calculator=dilution' },
            { id: 'calc-centrifuge', label: '离心转速换算', href: '/research-tools/calculators?calculator=centrifuge' },
          ],
        }}
      />,
    );

    const toggle = screen.getByRole('button', { name: /溶液、浓度与离心计算/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const panel = document.getElementById('overview-group-solution-centrifuge');
    expect(panel).toBeTruthy();
    expect(panel).toHaveClass('hidden', 'md:flex');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveClass('flex', 'md:flex');
  });
});
