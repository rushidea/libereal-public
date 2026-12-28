import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ResearchToolsNav, { type ResearchToolNavKey } from '@/components/research-tools/ResearchToolsNav';

const EXPECTED_ITEMS: readonly { key: ResearchToolNavKey; label: string; href: string }[] = [
  { key: 'calculators', label: '计算工具', href: '/research-tools/calculators' },
  { key: 'spectra', label: '荧光光谱', href: '/research-tools/spectra' },
  { key: 'cd-markers', label: 'CD 分子查询', href: '/research-tools/cd-markers' },
  { key: 'public-tools', label: '公共工具与分析软件', href: '/public-tools' },
];

describe('ResearchToolsNav', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders all four tool links as a lightweight underline tab strip', () => {
    render(<ResearchToolsNav active="calculators" />);

    const nav = screen.getByRole('navigation', { name: '研究工具导航' });
    expect(nav).toHaveClass('border-b', 'overflow-x-auto');

    for (const item of EXPECTED_ITEMS) {
      const link = screen.getByRole('link', { name: item.label });
      expect(link).toHaveAttribute('href', item.href);
      expect(link).toHaveClass('min-h-[44px]', 'border-b-2', 'whitespace-nowrap');
      expect(link.className).not.toContain('bg-[var(--brand-color-primary)]');

      if (item.key === 'calculators') {
        expect(link).toHaveAttribute('aria-current', 'page');
        expect(link).toHaveClass('border-[var(--brand-color-primary)]');
      } else {
        expect(link).not.toHaveAttribute('aria-current');
        expect(link).toHaveClass('border-transparent');
      }
    }
  });
});
