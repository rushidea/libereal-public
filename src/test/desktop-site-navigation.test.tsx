import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DesktopSiteNavigation from '@/components/DesktopSiteNavigation';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps 品牌中心 leftmost before 产品目录 while defaulting to 产品目录 on open', () => {
  vi.useFakeTimers();
  render(<DesktopSiteNavigation activeNavId="products" onActiveNavChange={vi.fn()} onQuickOrder={vi.fn()} />);

  const groupNav = screen.getByRole('group', { name: '产品中心分组' });
  const groupLinks = Array.from(groupNav.querySelectorAll('a'));
  expect(groupLinks.map((link) => link.textContent?.trim())).toEqual(['品牌中心', '产品目录', '促销产品']);

  const brands = screen.getByRole('link', { name: '品牌中心' });
  const catalog = screen.getByRole('link', { name: '产品目录' });
  const promotions = screen.getByRole('link', { name: '促销产品' });

  expect(catalog).toHaveAttribute('href', '/products');
  expect(brands).toHaveAttribute('href', '/brands');
  expect(promotions).toHaveAttribute('href', '/promotions');
  expect(catalog).toHaveAttribute('aria-current', 'true');
  expect(brands).not.toHaveAttribute('aria-current');

  fireEvent.mouseEnter(brands);
  act(() => vi.advanceTimersByTime(119));
  expect(catalog).toHaveAttribute('aria-current', 'true');
  fireEvent.mouseLeave(brands);
  act(() => vi.advanceTimersByTime(1));
  expect(catalog).toHaveAttribute('aria-current', 'true');

  fireEvent.mouseEnter(promotions);
  act(() => vi.advanceTimersByTime(120));
  expect(promotions).toHaveAttribute('aria-current', 'true');

  fireEvent.mouseEnter(catalog);
  fireEvent.focus(brands);
  expect(brands).toHaveAttribute('aria-current', 'true');
  act(() => vi.advanceTimersByTime(120));
  expect(brands).toHaveAttribute('aria-current', 'true');
});
