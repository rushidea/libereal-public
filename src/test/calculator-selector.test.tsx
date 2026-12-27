import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CalculatorSelector from '@/components/calculators/CalculatorSelector';
import SiteOverviewGroupCard from '@/components/SiteOverviewGroupCard';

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
