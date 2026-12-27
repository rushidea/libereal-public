import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DesktopSiteNavigation from '@/components/DesktopSiteNavigation';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { PROTOCOL_DISCIPLINE_GROUPS } from '@/data/protocol-taxonomy';
import { getUniquePublicTools, groupPublicTools } from '@/lib/public-tools';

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

it('renders synced 5-group calculators by default and switches to 7-group public tools', () => {
  render(<DesktopSiteNavigation activeNavId="research-tools" onActiveNavChange={vi.fn()} onQuickOrder={vi.fn()} />);

  for (const label of ['溶液与离心', '分子与核酸', '蛋白与免疫', '细胞与体内', '速查与计时']) {
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
  }
  expect(screen.getByRole('link', { name: '溶液稀释' })).toHaveAttribute('href', '/research-tools/calculators?calculator=dilution');
  expect(screen.getByRole('link', { name: '梯度稀释' })).toHaveAttribute('href', '/research-tools/calculators?calculator=serial-dilution');

  fireEvent.mouseEnter(screen.getByRole('link', { name: '公共工具与分析软件' }));

  const expectedGroups = groupPublicTools(getUniquePublicTools());
  for (const group of expectedGroups) {
    expect(screen.getByRole('button', { name: group.title })).toBeInTheDocument();
  }

  fireEvent.mouseEnter(screen.getByRole('button', { name: '实验计算与科研效率' }));

  const elab = screen.getByRole('link', { name: 'eLabFTW' });
  const zotero = screen.getByRole('link', { name: 'Zotero' });
  const mole = screen.getByRole('link', { name: 'Mole' });
  const elisaCalc = screen.getByRole('link', { name: 'ELISA 曲线拟合计算器' });

  for (const ext of [elab, zotero, mole]) {
    expect(ext).toHaveAttribute('target', '_blank');
    expect(ext).toHaveAttribute('rel', 'noopener noreferrer');
  }
  expect(elisaCalc).toHaveAttribute('href', '/scenes/elisa#elisa-calculator');
  expect(elisaCalc).not.toHaveAttribute('target');
});

it('renders protocol and buffer second-level menus and keeps ELISA scene link icon-free', () => {
  render(<DesktopSiteNavigation activeNavId="resources" onActiveNavChange={vi.fn()} onQuickOrder={vi.fn()} />);

  const resourcesMenu = screen.getByText('实验资源').closest('[data-header-popup]');
  expect(resourcesMenu).not.toBeNull();
  const scoped = within(resourcesMenu as HTMLElement);

  const protocolsLink = scoped.getByRole('link', { name: '标准实验方法' });
  expect(protocolsLink).toHaveAttribute('href', '/protocols');
  const protocolsScoped = within(protocolsLink.closest('[data-nav-item]') as HTMLElement);
  for (const group of PROTOCOL_DISCIPLINE_GROUPS) {
    expect(protocolsScoped.getByRole('link', { name: group.label })).toHaveAttribute(
      'href',
      `/protocols?group=${encodeURIComponent(group.id)}`,
    );
  }

  const buffersLink = scoped.getByRole('link', { name: '缓冲液配制' });
  expect(buffersLink).toHaveAttribute('href', '/protocols?tab=buffers');
  const buffersScoped = within(buffersLink.closest('[data-nav-item]') as HTMLElement);
  for (const category of BUFFER_CATEGORY_ORDER) {
    expect(buffersScoped.getByRole('link', { name: category })).toHaveAttribute(
      'href',
      `/protocols?tab=buffers&category=${encodeURIComponent(category)}`,
    );
  }

  const elisaSceneLink = scoped.getByRole('link', { name: 'ELISA' });
  expect(elisaSceneLink).toHaveAttribute('href', '/scenes/elisa');
  expect(elisaSceneLink.querySelector('svg')).toBeNull();
  expect(elisaSceneLink.querySelector('[style*="background-image"]')).toBeNull();
});
