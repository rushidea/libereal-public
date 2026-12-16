import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ProductCategoriesPage from '@/app/products/categories/page';
import ProductSeoCategoryPage from '@/app/products/categories/[slug]/page';

vi.mock('@/components/AdaptiveHeaderWithProductSearch', () => ({
  default: () => <header data-testid="adaptive-header" />,
}));

vi.mock('@/components/SiteFooter', () => ({
  default: () => <footer data-testid="site-footer" />,
}));

vi.mock('@/components/mobile/MobileBottomNav', () => ({
  default: () => <nav data-testid="mobile-bottom-nav" />,
}));

vi.mock('@/components/JsonLd', () => ({
  default: () => null,
}));

describe('product categories landing pages (dark mode & breadcrumb parity)', () => {
  afterEach(() => {
    cleanup();
  });

  it('分类详情页使用 libereal-panel-strong/panel 语义表面和全站面包屑，不再使用刺眼白底', async () => {
    const element = await ProductSeoCategoryPage({ params: Promise.resolve({ slug: 'antibodies' }) });
    const { container } = render(element);

    const breadcrumb = screen.getByRole('navigation', { name: '面包屑导航' });
    expect(breadcrumb).toHaveTextContent('首页');
    expect(breadcrumb).toHaveTextContent('产品中心');
    expect(breadcrumb).toHaveTextContent('产品分类');

    const header = container.querySelector('main header');
    expect(header?.className).toContain('libereal-panel-strong');
    expect(header?.className).not.toContain('bg-white/75');

    const html = container.innerHTML;
    expect(html).not.toContain('bg-white/75');
    expect(html).not.toContain('bg-white/70');
    expect(html).not.toContain('bg-sky-50/70');
  });

  it('分类总览页使用语义面板和面包屑，且 globals.css 为 bg-white/75 与 bg-white/85 提供夜间兜底', () => {
    const { container } = render(<ProductCategoriesPage />);

    const breadcrumb = screen.getByRole('navigation', { name: '面包屑导航' });
    expect(breadcrumb).toHaveTextContent('产品分类');

    const html = container.innerHTML;
    expect(html).toContain('libereal-panel');
    expect(html).not.toContain('bg-white/75');

    const globalsCss = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
    expect(globalsCss).toContain('.dark .bg-white\\/75');
    expect(globalsCss).toContain('.dark .bg-white\\/85');
  });
});
