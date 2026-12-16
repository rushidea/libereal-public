import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProtocolsPanel } from '@/components/community/Panels';
import SpectrumViewer from '@/components/spectra/SpectrumViewer';

const viewer = vi.hoisted(() => ({ id: 'synthetic-viewer' }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: viewer.id } }, status: 'authenticated' }),
}));
vi.mock('@/components/spectra/SpectrumChart', () => ({ default: () => <div /> }));
vi.mock('@/components/spectra/DyeSelector', () => ({ default: () => <div /> }));

const recipe = {
  id: 'synthetic-draft',
  name: '合成演示草稿',
  description: '',
  status: 'draft',
  updatedAt: '2024-01-12T03:00:00.000Z',
  content: { category: '示例', difficulty: '示例' },
};

afterEach(() => {
  viewer.id = 'synthetic-viewer';
  vi.unstubAllGlobals();
});

describe('public native dialogs', () => {
  it('closes a stale community deletion on identity change and submits only once after a fresh confirmation', async () => {
    const writes: Array<[string, string, unknown]> = [];
    let finishSecondRead!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn(async (target: string, init?: RequestInit) => {
      if (init?.method) {
        writes.push([target, init.method, init.body ? JSON.parse(String(init.body)) : null]);
      }
      if (viewer.id === 'second-synthetic-viewer' && !init?.method) {
        return new Promise<Response>(resolve => { finishSecondRead = resolve; });
      }
      return Response.json({ recipes: [recipe] });
    }));
    const { rerender } = render(<ProtocolsPanel />);
    await screen.findByText(recipe.name);
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    await screen.findByRole('dialog', { name: '删除实验方案？' });
    viewer.id = 'second-synthetic-viewer';
    rerender(<ProtocolsPanel />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(recipe.name)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '提交审核' })).not.toBeInTheDocument();
    expect(writes).toEqual([]);
    await act(async () => finishSecondRead(Response.json({
      recipes: [{ ...recipe, id: 'second-synthetic-draft', name: '另一合成草稿' }],
    })));
    await screen.findByText('另一合成草稿');

    fireEvent.click(screen.getByRole('button', { name: '提交审核' }));
    const dialog = await screen.findByRole('dialog', { name: '提交审核？' });
    const submit = within(dialog).getByRole('button', { name: '提交审核' });
    await act(async () => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    await waitFor(() => expect(writes).toEqual([['/api/user/recipes/submit', 'POST', { id: 'second-synthetic-draft' }]]));
  });

  it('reports an unsuccessful community deletion inside the page', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_target: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return Response.json({}, { status: 503 });
      return Response.json({ recipes: [recipe] });
    }));
    render(<ProtocolsPanel />);
    await screen.findByText(recipe.name);
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    const dialog = await screen.findByRole('dialog', { name: '删除实验方案？' });
    fireEvent.click(within(dialog).getByRole('button', { name: '删除' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('删除失败，请稍后重试。');
    expect(screen.getByText(recipe.name)).toBeInTheDocument();
  });

  it('leaves an accessible export notice when the chart has not rendered', () => {
    render(<SpectrumViewer />);
    fireEvent.click(screen.getByRole('button', { name: /^导出$/ }));
    fireEvent.click(screen.getByRole('button', { name: '导出 PNG' }));
    expect(screen.getByRole('status')).toHaveTextContent('图表未渲染，请先选择染料');
    expect(screen.queryByRole('button', { name: '导出 PNG' })).not.toBeInTheDocument();
  });
});
