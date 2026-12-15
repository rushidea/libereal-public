import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HomeResourceServices from '@/components/home/HomeResourceServices';
import PublicToolsDirectory from '@/components/scenes/PublicToolsDirectory';
import { protocolSummaries } from '@/data/protocols-summary';
import { getUniquePublicTools } from '@/lib/public-tools';

vi.mock('@/components/home/Reveal', () => ({
  default: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

describe('HomeResourceServices unified classification', () => {
  afterEach(() => cleanup());

  it('renders synchronized category tabs, counts, and bounded pagination on both cards', () => {
    const totalTools = getUniquePublicTools().length;
    render(<HomeResourceServices />);

    expect(screen.getByText(`${protocolSummaries.length} 项`)).toBeInTheDocument();
    expect(screen.getByText(`${totalTools} 项`)).toBeInTheDocument();

    const protocolTabs = screen.getByRole('tablist', { name: '首页实验方法分类' });
    expect(within(protocolTabs).getByRole('tab', { name: '全部' })).toHaveAttribute('aria-selected', 'true');
    expect(within(protocolTabs).getByRole('tab', { name: '蛋白与免疫' })).toBeInTheDocument();

    const toolTabs = screen.getByRole('tablist', { name: '首页公共分析工具分类' });
    expect(within(toolTabs).getByRole('tab', { name: '全部' })).toHaveAttribute('aria-selected', 'true');
    expect(within(toolTabs).getByRole('tab', { name: '科研效率' })).toBeInTheDocument();

    // High page counts collapse into "1 / N" instead of overflowing dots
    const protocolRegion = screen.getByLabelText('实验方法列表');
    expect(within(protocolRegion).queryAllByRole('button', { name: /^跳到第 \d+ 组实验方法$/ })).toHaveLength(0);
    expect(within(protocolRegion).getByText(/^1 \/ \d+$/)).toBeInTheDocument();

    const toolRegion = screen.getByLabelText('公共工具列表');
    expect(within(toolRegion).queryAllByRole('button', { name: /^跳到第 \d+ 组公共工具$/ })).toHaveLength(0);
    expect(within(toolRegion).getByText(/^1 \/ \d+$/)).toBeInTheDocument();
  });

  it('filters protocols and tools when switching compact category tabs', () => {
    render(<HomeResourceServices />);

    const protocolTabs = screen.getByRole('tablist', { name: '首页实验方法分类' });
    fireEvent.click(within(protocolTabs).getByRole('tab', { name: '蛋白与免疫' }));

    const protocolRegion = screen.getByLabelText('实验方法列表');
    expect(within(protocolRegion).getByText(/Western Blot/)).toBeInTheDocument();
    expect(within(protocolRegion).queryAllByRole('button', { name: /^跳到第 \d+ 组实验方法$/ }).length).toBeLessThanOrEqual(6);

    const toolTabs = screen.getByRole('tablist', { name: '首页公共分析工具分类' });
    fireEvent.click(within(toolTabs).getByRole('tab', { name: '科研效率' }));

    const toolRegion = screen.getByLabelText('公共工具列表');
    expect(within(toolRegion).getByText('eLabFTW')).toBeInTheDocument();
    expect(within(toolRegion).getByText('Zotero')).toBeInTheDocument();
    expect(within(toolRegion).queryAllByRole('button', { name: /^跳到第 \d+ 组公共工具$/ }).length).toBeLessThanOrEqual(6);
  });
});

describe('PublicToolsDirectory (/scenes#public-tools)', () => {
  afterEach(() => cleanup());

  it('filters public analysis tools by category tab and keyword search', () => {
    const total = getUniquePublicTools().length;
    render(<PublicToolsDirectory />);

    const tablist = screen.getByRole('tablist', { name: '公共分析工具分类' });
    expect(within(tablist).getByRole('tab', { name: new RegExp(`全部.*${total}`) })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(within(tablist).getByRole('tab', { name: /结构与 AI/ }));
    expect(screen.getByText('Boltz')).toBeInTheDocument();
    expect(screen.getByText('Chai-1')).toBeInTheDocument();
    expect(screen.queryByText('eLabFTW')).not.toBeInTheDocument();

    const searchInput = screen.getByLabelText('筛选公共分析工具');
    fireEvent.change(searchInput, { target: { value: 'Boltz' } });
    expect(screen.getByText('Boltz')).toBeInTheDocument();
    expect(screen.queryByText('Chai-1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));
    expect(screen.getByText('eLabFTW')).toBeInTheDocument();
  });
});
