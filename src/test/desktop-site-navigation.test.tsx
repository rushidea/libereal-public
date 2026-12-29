import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DesktopSiteNavigation from '@/components/DesktopSiteNavigation';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { DISCOVERY_JOURNALS } from '@/data/discoveries';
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

it('renders resources as a viewport-centered split dropdown and keeps ELISA scene link icon-free', () => {
  const onActiveNavChange = vi.fn();
  render(<DesktopSiteNavigation activeNavId="resources" onActiveNavChange={onActiveNavChange} onQuickOrder={vi.fn()} />);

  const resourcesMenu = screen.getByText('实验资源').closest('[data-header-popup]');
  expect(resourcesMenu).not.toBeNull();
  const dropdownWrapper = resourcesMenu?.closest('[data-nav-dropdown]');
  expect(dropdownWrapper).toHaveAttribute('data-nav-viewport-dropdown', 'true');
  const scoped = within(resourcesMenu as HTMLElement);

  const scenesLink = scoped.getByRole('link', { name: '应用与场景' });
  const protocolsLink = scoped.getByRole('link', { name: '标准实验方法' });
  const buffersLink = scoped.getByRole('link', { name: '缓冲液配制' });

  expect(scenesLink).toHaveAttribute('href', '/scenes');
  expect(scenesLink).toHaveAttribute('aria-current', 'true');
  expect(protocolsLink).toHaveAttribute('href', '/protocols');
  expect(protocolsLink).not.toHaveAttribute('aria-current');
  expect(buffersLink).toHaveAttribute('href', '/protocols?tab=buffers');
  expect(buffersLink).not.toHaveAttribute('aria-current');

  const elisaSceneLink = scoped.getByRole('link', { name: 'ELISA' });
  expect(elisaSceneLink).toHaveAttribute('href', '/scenes/elisa');
  expect(elisaSceneLink.querySelector('svg')).toBeNull();
  expect(elisaSceneLink.querySelector('[style*="background-image"]')).toBeNull();

  fireEvent.mouseEnter(protocolsLink);
  expect(protocolsLink).toHaveAttribute('aria-current', 'true');
  expect(scenesLink).not.toHaveAttribute('aria-current');
  for (const group of PROTOCOL_DISCIPLINE_GROUPS) {
    expect(scoped.getByRole('link', { name: group.label })).toHaveAttribute(
      'href',
      `/protocols?group=${encodeURIComponent(group.id)}`,
    );
  }

  const firstGroup = PROTOCOL_DISCIPLINE_GROUPS[0];
  const firstGroupLink = scoped.getByRole('link', { name: firstGroup.label });
  expect(firstGroupLink).toHaveAttribute('aria-current', 'true');
  for (const category of firstGroup.categories) {
    expect(scoped.getByRole('link', { name: category })).toHaveAttribute(
      'href',
      `/protocols?group=${encodeURIComponent(firstGroup.id)}&category=${encodeURIComponent(category)}`,
    );
  }

  const proteinGroup = PROTOCOL_DISCIPLINE_GROUPS.find((group) => group.id === 'protein-immune')!;
  const proteinGroupLink = scoped.getByRole('link', { name: proteinGroup.label });
  fireEvent.mouseEnter(proteinGroupLink);
  expect(proteinGroupLink).toHaveAttribute('aria-current', 'true');
  expect(firstGroupLink).not.toHaveAttribute('aria-current');
  for (const category of proteinGroup.categories) {
    expect(scoped.getByRole('link', { name: category })).toHaveAttribute(
      'href',
      `/protocols?group=${encodeURIComponent(proteinGroup.id)}&category=${encodeURIComponent(category)}`,
    );
  }

  fireEvent.click(scoped.getByRole('link', { name: proteinGroup.categories[0] }));
  expect(onActiveNavChange).toHaveBeenCalledWith(null);

  fireEvent.focus(buffersLink);
  expect(buffersLink).toHaveAttribute('aria-current', 'true');
  expect(protocolsLink).not.toHaveAttribute('aria-current');
  for (const category of BUFFER_CATEGORY_ORDER) {
    expect(scoped.getByRole('link', { name: category })).toHaveAttribute(
      'href',
      `/protocols?tab=buffers&category=${encodeURIComponent(category)}`,
    );
  }

  const firstBufferLink = scoped.getByRole('link', { name: BUFFER_CATEGORY_ORDER[0] });
  fireEvent.click(firstBufferLink);
  expect(onActiveNavChange).toHaveBeenCalledWith(null);
});

it('renders academic-support as a viewport-centered dropdown with 120ms hover-intent tabs', () => {
  vi.useFakeTimers();
  render(<DesktopSiteNavigation activeNavId="academic-support" onActiveNavChange={vi.fn()} onQuickOrder={vi.fn()} />);

  const tablist = screen.getByRole('tablist', { name: '学术支持' });
  const academicMenu = tablist.closest('[data-header-popup]');
  expect(academicMenu).not.toBeNull();
  expect(academicMenu?.closest('[data-nav-dropdown]')).toHaveAttribute('data-nav-viewport-dropdown', 'true');
  const scoped = within(academicMenu as HTMLElement);

  const trendsTab = scoped.getByRole('tab', { name: '研究热点' });
  const journalsTab = scoped.getByRole('tab', { name: '期刊论文' });
  const articlesTab = scoped.getByRole('tab', { name: '服务号文章' });

  expect(trendsTab).toHaveAttribute('aria-selected', 'true');

  fireEvent.mouseEnter(journalsTab);
  act(() => vi.advanceTimersByTime(119));
  expect(trendsTab).toHaveAttribute('aria-selected', 'true');
  act(() => vi.advanceTimersByTime(1));
  expect(journalsTab).toHaveAttribute('aria-selected', 'true');

  for (const journal of DISCOVERY_JOURNALS) {
    expect(scoped.getByRole('link', { name: journal.name })).toHaveAttribute(
      'href',
      `/academic-support/journals?journal=${journal.id}`,
    );
  }

  fireEvent.focus(articlesTab);
  expect(articlesTab).toHaveAttribute('aria-selected', 'true');
  expect(scoped.getByRole('link', { name: '前往服务号文章 →' })).toHaveAttribute(
    'href',
    '/academic-support/articles',
  );
});

it('renders about as a compact non-viewport dropdown with flat links', () => {
  render(<DesktopSiteNavigation activeNavId="about" onActiveNavChange={vi.fn()} onQuickOrder={vi.fn()} />);

  const aboutMenu = screen.getByText('公司信息').closest('[data-header-popup]');
  expect(aboutMenu).not.toBeNull();
  expect(aboutMenu?.closest('[data-nav-dropdown]')).not.toHaveAttribute('data-nav-viewport-dropdown');

  const scoped = within(aboutMenu as HTMLElement);
  expect(scoped.getByRole('link', { name: '公司介绍' })).toHaveAttribute('href', '/about');
  expect(scoped.getByRole('link', { name: '法律条款' })).toHaveAttribute('href', '/legal');
});
