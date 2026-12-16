import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Breadcrumb from '@/components/Breadcrumb';
import { productCategories } from '@/data/categories';
import {
  buildProductCatalogBreadcrumbItems,
  buildProductChoiceBreadcrumbItems,
  buildProductDetailBreadcrumbItems,
  buildProductsHomeBreadcrumbItems,
} from '@/lib/product-breadcrumbs';

describe('Breadcrumb', () => {
  afterEach(() => {
    cleanup();
  });

  it('在 items 为空时不渲染面包屑容器', () => {
    const { container } = render(<Breadcrumb items={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('渲染标准面包屑导航、链接与当前页状态，并对长标题做中间截断', () => {
    const longTitle = 'Anti-Phospho-AKT (Ser473) Rabbit Monoclonal Antibody Very Long Name';
    render(
      <Breadcrumb
        className="mb-6"
        items={[
          { label: '首页', href: '/' },
          { label: '促销活动', href: '/products' },
          { label: longTitle },
        ]}
      />,
    );

    const nav = screen.getByRole('navigation', { name: '面包屑导航' });
    expect(nav).toHaveClass('mb-6');
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: '促销活动' })).toHaveAttribute('href', '/products');

    const current = screen.getByText(/Anti-Phospho-AKT/);
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).toHaveAttribute('title', longTitle);
    expect(current.textContent).not.toBe(longTitle);
  });

  it('支持面包屑下拉菜单展开、选中项高亮及 Escape 关闭', () => {
    render(
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          {
            label: '产品中心',
            href: '/products',
            dropdownItems: [
              { label: '全部产品目录', href: '/products/catalog' },
              { label: '一抗', href: '/products/catalog?cat=%E4%B8%80%E6%8A%97', active: true },
            ],
          },
          { label: '一抗' },
        ]}
      />,
    );

    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '展开产品中心下级菜单' }));

    const menu = screen.getByRole('menu', { name: '产品中心快速跳转' });
    expect(menu).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '全部产品目录' })).toHaveAttribute('href', '/products/catalog');
    expect(screen.getByRole('menuitem', { name: '一抗' })).toHaveAttribute('href', '/products/catalog?cat=%E4%B8%80%E6%8A%97');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    // 点击菜单项后关闭菜单
    fireEvent.click(screen.getByRole('button', { name: '展开产品中心下级菜单' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '全部产品目录' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('product-breadcrumbs (Plan B + dropdowns)', () => {
  it('产品首页在「产品中心」节点挂载全部产品目录及一级分类下拉', () => {
    const items = buildProductsHomeBreadcrumbItems();
    expect(items.map((item) => item.label)).toEqual(['首页', '产品中心']);
    const dropdown = items[1].dropdownItems ?? [];
    expect(dropdown[0]).toEqual({ label: '全部产品目录', href: '/products/catalog', active: true });
    expect(dropdown.some((d) => d.label === productCategories[0].name)).toBe(true);
  });

  it('目录页未选分类时显示「产品目录」，选中分类时采用方案 B 省略「产品目录」并挂载多级下拉', () => {
    const baseItems = buildProductCatalogBreadcrumbItems({});
    expect(baseItems.map((item) => item.label)).toEqual(['首页', '产品中心', '产品目录']);

    const catWithL3 = productCategories.find((c) => c.sub.some((s) => (s.child?.length ?? 0) > 0));
    const subWithL3 = catWithL3?.sub.find((s) => (s.child?.length ?? 0) > 0);
    expect(catWithL3).toBeDefined();
    expect(subWithL3).toBeDefined();

    const l3Value = subWithL3!.child![0];
    const filteredItems = buildProductCatalogBreadcrumbItems({
      cat: catWithL3!.name,
      sub: subWithL3!.name,
      type: l3Value,
    });

    expect(filteredItems.map((item) => item.label)).toEqual([
      '首页',
      '产品中心',
      catWithL3!.name,
      subWithL3!.name,
      l3Value,
    ]);
    expect(filteredItems[1].dropdownItems?.find((d) => d.label === catWithL3!.name)?.active).toBe(true);
    expect(filteredItems[2].dropdownItems?.find((d) => d.label === subWithL3!.name)?.active).toBe(true);
    expect(filteredItems[3].dropdownItems?.find((d) => d.label === l3Value)?.active).toBe(true);
    expect(filteredItems[4].dropdownItems?.find((d) => d.label === l3Value)?.active).toBe(true);
  });

  it('详情页与多品牌消歧页生成完整面包屑与下拉菜单', () => {
    const cat = productCategories[0];
    const sub = cat.sub[0];
    const detailItems = buildProductDetailBreadcrumbItems({
      name: 'Sample Antibody',
      category: cat.name,
      subcategory: sub.name,
    });
    expect(detailItems.map((item) => item.label)).toEqual(['首页', '产品中心', cat.name, sub.name, 'Sample Antibody']);
    expect(detailItems[2].dropdownItems?.some((d) => d.label === sub.name && d.active)).toBe(true);

    const choiceItems = buildProductChoiceBreadcrumbItems('AB-001');
    expect(choiceItems.map((item) => item.label)).toEqual(['首页', '产品中心', '货号 AB-001']);
    expect((choiceItems[1].dropdownItems?.length ?? 0) > 0).toBe(true);
  });

  it('全部展开所有下拉菜单项而不加 max-h-72 或 overflow-y-auto 滚动条，并按数量自适应多列布局', () => {
    const makeItems = (count: number) => Array.from({ length: count }, (_, idx) => ({
      label: `分类选项 ${idx + 1}`,
      href: `/products/catalog?cat=${idx + 1}`,
      active: idx === 0,
    }));

    render(
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '产品中心', href: '/products', dropdownItems: makeItems(13) },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '产品中心' }));
    let menu = screen.getByRole('menu', { name: '产品中心快速跳转' });
    let panel = menu.firstElementChild as HTMLElement;
    expect(panel.className).not.toContain('max-h-72');
    expect(panel.className).not.toContain('overflow-y-auto');
    expect(panel.className).toContain('bg-[var(--brand-color-bg-modal)]');
    expect(panel.className).toContain('grid-cols-1');
    expect(screen.getAllByRole('menuitem')).toHaveLength(13);

    cleanup();
    render(
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '材料合成', href: '/products/catalog', dropdownItems: makeItems(20) },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '材料合成' }));
    menu = screen.getByRole('menu', { name: '材料合成快速跳转' });
    panel = menu.firstElementChild as HTMLElement;
    expect(panel.className).not.toContain('overflow-y-auto');
    expect(panel.className).toContain('sm:grid-cols-2');
    expect(screen.getAllByRole('menuitem')).toHaveLength(20);

    cleanup();
    render(
      <Breadcrumb
        items={[
          { label: '首页', href: '/' },
          { label: '过滤与分离耗材', href: '/products/catalog', dropdownItems: makeItems(30) },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '过滤与分离耗材' }));
    menu = screen.getByRole('menu', { name: '过滤与分离耗材快速跳转' });
    panel = menu.firstElementChild as HTMLElement;
    expect(panel.className).not.toContain('overflow-y-auto');
    expect(panel.className).toContain('md:grid-cols-3');
    expect(screen.getAllByRole('menuitem')).toHaveLength(30);
  });
});
