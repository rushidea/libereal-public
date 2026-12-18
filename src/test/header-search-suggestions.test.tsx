import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HeaderSearchField from '@/components/HeaderSearchField';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

function Search() {
  const [query, setQuery] = useState('');
  return <HeaderSearchField value={query} onChange={setQuery} onSubmit={() => {}} />;
}

function pendingResponse() {
  let resolve!: (response: Response) => void;
  const response = new Promise<Response>((settle) => { resolve = settle; });
  return { response, resolve };
}

function products(name?: string) {
  return Response.json({
    products: name ? [{ id: name, name, catalogNumber: 'DEMO-1', brand: 'Example' }] : [],
  });
}

describe('header search suggestions', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('announces failure separately from an empty response and retries the same query', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(products());
    vi.stubGlobal('fetch', fetcher);
    render(<Search />);
    const input = screen.getByRole('combobox');

    fireEvent.change(input, { target: { value: '示例产品' } });
    expect(screen.getByRole('status')).toHaveTextContent('正在匹配产品');
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(screen.getByRole('status')).toHaveTextContent('暂时无法加载搜索建议');
    expect(input).toHaveValue('示例产品');

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(fetcher.mock.calls[0][0]).toEqual(fetcher.mock.calls[1][0]);
    expect(screen.getByRole('status')).toHaveTextContent('未找到匹配产品');
    expect(input).toHaveFocus();
  });

  it('ignores a response from the previous query and cancels when Escape closes the list', async () => {
    vi.useFakeTimers();
    const first = pendingResponse();
    const latest = pendingResponse();
    const fetcher = vi.fn().mockReturnValueOnce(first.response).mockReturnValueOnce(latest.response);
    vi.stubGlobal('fetch', fetcher);
    render(<Search />);
    const input = screen.getByRole('combobox');

    fireEvent.change(input, { target: { value: '旧查询' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.change(input, { target: { value: '新查询' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);

    await act(async () => { latest.resolve(products('新的结果')); });
    await act(async () => { first.resolve(products('过时的结果')); });
    expect(screen.queryByText('过时的结果')).not.toBeInTheDocument();
    const result = screen.getByRole('option', { name: /新的结果/ });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', result.id);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('新查询');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(fetcher.mock.calls[1][1].signal.aborted).toBe(true);
  });

  it('displays subBrand, corrected query hint, and view-all action calling onSubmit', async () => {
    vi.useFakeTimers();
    const onSubmit = vi.fn();
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
      products: [
        {
          id: 'fbs-1',
          name: '优级胎牛血清，巴西血源',
          catalogNumber: 'SYN-FBS-500',
          brand: 'Thermo Fisher',
          subBrand: 'Gibco',
        },
      ],
      searchMeta: {
        originalQuery: 'gbico血清',
        effectiveQuery: 'Gibco 血清',
        correctedFrom: 'gbico血清',
        corrections: [{ from: 'gbico', to: 'Gibco' }],
        matchMode: 'corrected',
      },
    }));
    vi.stubGlobal('fetch', fetcher);

    function ControlledSearch() {
      const [query, setQuery] = useState('');
      return <HeaderSearchField value={query} onChange={setQuery} onSubmit={onSubmit} />;
    }

    render(<ControlledSearch />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'gbico血清' } });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(screen.getByText(/已为您匹配/)).toHaveTextContent('已为您匹配「Gibco 血清」');
    expect(screen.getByText('SYN-FBS-500 · Thermo Fisher / Gibco')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看全部搜索结果' }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });
});
