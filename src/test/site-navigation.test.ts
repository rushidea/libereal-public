import { describe, expect, it } from 'vitest';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { CALCULATOR_NAV_GROUPS } from '@/data/calculator-navigation';
import { DISCOVERY_JOURNALS } from '@/data/discoveries';
import { PROTOCOL_DISCIPLINE_GROUPS } from '@/data/protocol-taxonomy';
import { CALCULATOR_GROUPS, calculators } from '@/components/calculators/CalculatorSelector';
import { mobileSiteNavigation, siteNavigation } from '@/data/site-navigation';
import { getUniquePublicTools, groupPublicTools } from '@/lib/public-tools';
import { getToolFaviconSrc } from '@/lib/tool-favicon';

describe('site navigation', () => {
  it('contains the five public top-level sections in the required order', () => {
    expect(siteNavigation.map((item) => [item.id, item.label])).toEqual([
      ['products', '产品中心'],
      ['research-tools', '研究工具'],
      ['resources', '资源中心'],
      ['academic-support', '学术支持'],
      ['about', '关于我们'],
    ]);
  });

  it('includes the product center in the mobile site menu', () => {
    expect(mobileSiteNavigation.map((item) => item.id)).toEqual([
      'products',
      'research-tools',
      'resources',
      'academic-support',
      'about',
    ]);
  });

  it('only exposes configured public entry points', () => {
    const links = siteNavigation.flatMap((item) => item.groups.flatMap((group) => group.links));
    expect(links.find((link) => link.label === '计算工具')?.href).toBe('/research-tools/calculators');
    expect(links.find((link) => link.label === '荧光光谱')?.href).toBe('/research-tools/spectra');
    expect(links.find((link) => link.label === '标准实验方法')?.href).toBe('/protocols');
    expect(links.find((link) => link.label === '研究热点')?.href).toBe('/research/trends');
    expect(links.find((link) => link.label === '法律条款')?.href).toBe('/legal');
    expect(siteNavigation.every((item) => item.href.startsWith('/'))).toBe(true);
  });

  it('keeps the product center tabs and footer shortcuts aligned', () => {
    const products = siteNavigation.find((item) => item.id === 'products');

    expect(products?.groups.map((group) => group.label)).toEqual(['品牌中心', '产品目录', '促销产品']);
    expect(products?.footerLinks.map((link) => link.label)).toEqual(['品牌中心', '产品目录', '促销产品', '快速订购']);
    expect(products?.groups.find((group) => group.id === 'product-brands')?.links.some((link) => link.label === 'Cell Signaling Technology')).toBe(true);
    expect(products?.groups.find((group) => group.id === 'product-promotions')?.links).toEqual([]);
  });

  it('provides a populated second level for tool, resource, and academic entries', () => {
    const researchTools = siteNavigation.find((item) => item.id === 'research-tools');
    const resources = siteNavigation.find((item) => item.id === 'resources');
    const academicSupport = siteNavigation.find((item) => item.id === 'academic-support');

    expect(
      researchTools?.groups[0]?.links
        .filter((link) => link.id !== 'public-tools' && link.id !== 'calculators')
        .every((link) => !link.children?.length),
    ).toBe(true);
    expect(researchTools?.groups[0]?.links.find((link) => link.id === 'calculators')?.children?.every((link) => link.children?.length)).toBe(true);
    expect(researchTools?.groups[0]?.links.find((link) => link.id === 'public-tools')?.children?.every((link) => link.children?.length)).toBe(true);
    expect(resources?.groups[0]?.links.find((link) => link.id === 'scenes')?.children?.length).toBeGreaterThan(8);
    expect(resources?.groups[0]?.links.find((link) => link.id === 'protocol-library')?.children).toEqual(
      PROTOCOL_DISCIPLINE_GROUPS.map((group) => ({
        id: `protocol-group-${group.id}`,
        label: group.label,
        href: `/protocols?group=${encodeURIComponent(group.id)}`,
        children: group.categories.map((category) => ({
          id: `protocol-category-${group.id}-${category}`,
          label: category,
          href: `/protocols?group=${encodeURIComponent(group.id)}&category=${encodeURIComponent(category)}`,
        })),
      })),
    );
    const buffersLink = resources?.groups[0]?.links.find((link) => link.id === 'buffers');
    expect(buffersLink?.href).toBe('/protocols?tab=buffers');
    expect(buffersLink?.children).toEqual(
      BUFFER_CATEGORY_ORDER.map((category) => ({
        id: `buffer-category-${category}`,
        label: category,
        href: `/protocols?tab=buffers&category=${encodeURIComponent(category)}`,
      })),
    );
    expect(resources?.groups[0]?.links.filter((link) => link.label === '实验方案库')).toHaveLength(0);
    expect(
      academicSupport?.groups[0]?.links
        .filter((link) => link.id !== 'wechat-articles')
        .every((link) => link.children?.length),
    ).toBe(true);
    expect(researchTools?.groups[0]?.links.find((link) => link.id === 'calculators')?.href)
      .toBe('/research-tools/calculators');
    expect(academicSupport?.groups[0]?.links.find((link) => link.id === 'journals')?.children).toEqual(
      DISCOVERY_JOURNALS.map((journal) => ({
        id: `journal-${journal.id}`,
        label: journal.name,
        href: `/academic-support/journals?journal=${journal.id}`,
      })),
    );
    expect(academicSupport?.groups[0]?.links.find((link) => link.id === 'wechat-articles')?.href)
      .toBe('/academic-support/articles');

    const academicHrefs: string[] = [];
    const collectHrefs = (links: typeof siteNavigation[number]['groups'][number]['links']) => {
      for (const link of links) {
        if (link.href) academicHrefs.push(link.href);
        collectHrefs(link.children ?? []);
      }
    };
    collectHrefs(academicSupport?.groups[0]?.links ?? []);
    expect(academicHrefs.some((href) => href.startsWith('/discoveries'))).toBe(false);
    expect(academicHrefs.filter((href) => href === '/help')).toHaveLength(1);
  });

  it('keeps calculator navigation groups synced with CalculatorSelector', () => {
    const calcNav = siteNavigation
      .find((item) => item.id === 'research-tools')
      ?.groups[0]?.links.find((link) => link.id === 'calculators');
    const navGroups = calcNav?.children ?? [];
    const navItems = navGroups.flatMap((group) => group.children ?? []);

    expect(CALCULATOR_NAV_GROUPS.map((g) => [g.id, g.label])).toEqual(
      CALCULATOR_GROUPS.map((g) => [g.id, g.label]),
    );
    expect(navGroups.map((group) => group.label)).toEqual(CALCULATOR_GROUPS.map((g) => g.label));
    expect(navItems).toHaveLength(calculators.length);
    expect(navItems.map((item) => [item.id, item.label, item.href])).toEqual(
      calculators.map((calc) => [
        `calc-tool-${calc.type}`,
        calc.name,
        `/research-tools/calculators?calculator=${calc.type}`,
      ]),
    );
    expect(navItems.every((item) => Boolean(item.icon))).toBe(true);
  });

  it('keeps public tools at three levels synced with homepage resource groups and local favicons', () => {
    const publicTools = siteNavigation
      .find((item) => item.id === 'research-tools')
      ?.groups[0]?.links.find((link) => link.id === 'public-tools');
    const expectedGroups = groupPublicTools(getUniquePublicTools());
    const navGroups = publicTools?.children ?? [];
    const tools = navGroups.flatMap((category) => category.children ?? []);

    expect(navGroups.map((group) => group.label)).toEqual(expectedGroups.map((group) => group.title));
    expect(navGroups).toHaveLength(7);
    expect(tools.length).toBeGreaterThanOrEqual(99);
    expect(new Set(tools.map((tool) => tool.id)).size).toBe(tools.length);

    expectedGroups.forEach((expectedGroup, idx) => {
      const navTools = navGroups[idx]?.children ?? [];
      expect(navTools.map((tool) => [tool.label, tool.href])).toEqual(
        expectedGroup.items.map((tool) => [tool.label, tool.href]),
      );
    });

    expect(tools.every((tool) => Boolean(tool.href))).toBe(true);
    expect(tools.every((tool) => Boolean(tool.icon))).toBe(true);
    expect(tools.every((tool) => Boolean(getToolFaviconSrc(tool.href ?? '', tool.iconUrl)))).toBe(true);
  });

  it('does not repeat a parent link as one of its direct child links', () => {
    const duplicates: string[] = [];
    const inspect = (links: typeof siteNavigation[number]['groups'][number]['links'], parentPath: string[] = []) => {
      for (const link of links) {
        const currentPath = [...parentPath, link.label];
        for (const child of link.children ?? []) {
          if (link.href && child.href === link.href) {
            duplicates.push(currentPath.join(' > '));
          }
        }
        inspect(link.children ?? [], currentPath);
      }
    };

    for (const item of siteNavigation) {
      for (const group of item.groups) inspect(group.links, [item.label, group.label]);
    }

    expect(duplicates).toEqual([]);
  });
});
