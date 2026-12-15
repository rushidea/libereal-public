import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BrandLoading from '@/app/brands/[brand]/loading';
import ResearchLoading from '@/app/research/trends/trac-engineering-components/loading';
import {
  CardGridSkeleton,
  DetailSkeleton,
  ListSkeleton,
  ProductCardSkeleton,
  ProductGridSkeleton,
  Skeleton,
  TableSkeleton,
} from '@/components/Skeleton';
import { uiSurfaces } from '@/lib/ui-surfaces';

vi.mock('@/lib/prisma', () => {
  throw new Error('Loading fallbacks must render without the database');
});
vi.mock('@/lib/product-promotion-center', () => {
  throw new Error('Loading fallbacks must render without promotion data');
});
vi.mock('@/lib/product-spec-count', () => {
  throw new Error('Loading fallbacks must render without featured products');
});
vi.mock('@/lib/product-search', () => {
  throw new Error('Loading fallbacks must render without the product search service');
});
vi.mock('@/data/knowledge/trac-engineering', () => {
  throw new Error('Loading fallbacks must render without knowledge data');
});

describe('Public route loading skeletons', () => {
  beforeEach(() => {
    vi.stubEnv('KNOWLEDGE_STAGING_ENABLED', 'true');
    vi.stubEnv('KNOWLEDGE_DEPLOYMENT_ENV', 'staging');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['false', 'staging'],
    ['true', 'production'],
    [undefined, undefined],
  ] as const)('returns not-found before rendering a disabled research preview (%s / %s)', (enabled, deployment) => {
    vi.stubEnv('KNOWLEDGE_STAGING_ENABLED', enabled);
    vi.stubEnv('KNOWLEDGE_DEPLOYMENT_ENV', deployment);

    expect(ResearchLoading).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it.each([
    { name: 'the brand catalog', Loading: BrandLoading, label: '正在加载品牌产品', width: 'max-w-7xl' },
    { name: 'the research preview', Loading: ResearchLoading, label: '正在加载研究专题', width: 'max-w-5xl' },
  ])('renders only offline loading UI for $name', ({ Loading, label, width }) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected fetch'));
    try {
      const { container } = render(<Loading />);
      const status = screen.getByRole('status');
      const main = screen.getByRole('main');

      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(status).toHaveTextContent(label);
      expect(status.closest('[aria-busy]')).toBeNull();
      expect(main).toHaveAttribute('aria-busy', 'true');
      expect(main).toHaveClass(width);
      expect(main.firstElementChild).toHaveAttribute('aria-hidden', 'true');
      expect(main.querySelectorAll(`.${uiSurfaces.skeleton}`).length).toBeGreaterThan(0);
      expect(container.textContent).toBe(label);
      expect(container.querySelector('button, input, a, [tabindex], [role="progressbar"], .animate-spin')).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('uses the opt-in skeleton class and the shared reduced-motion rule', () => {
    const { container } = render(<Skeleton className="h-4 w-full" />);
    expect(container.firstElementChild).toHaveClass(uiSurfaces.skeleton, 'h-4', 'w-full');
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(uiSurfaces.skeleton).toBe('libereal-skeleton');

    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion: reduce\)\s*\{\s*\.libereal-skeleton\s*\{\s*animation:\s*none;/);
  });

  it.each([
    { name: 'list', variant: <ListSkeleton rows={2} />, children: 2 },
    { name: 'detail', variant: <DetailSkeleton />, children: 2 },
    { name: 'table', variant: <TableSkeleton rows={2} />, children: 3 },
    { name: 'card grid', variant: <CardGridSkeleton count={2} />, children: 2 },
  ])('renders decorative $name geometry', ({ variant, children }) => {
    const { container } = render(variant);
    const layout = container.firstElementChild;
    expect(layout).toHaveAttribute('aria-hidden', 'true');
    expect(layout?.children).toHaveLength(children);
    expect(layout?.querySelectorAll(`.${uiSurfaces.skeleton}[aria-hidden="true"]`).length).toBeGreaterThan(0);
    expect(layout?.textContent).toBe('');
  });

  it('reuses product placeholders within a responsive card grid', () => {
    const { container } = render(
      <CardGridSkeleton count={2} variant="product" columns="md:grid-cols-2" />,
    );
    const grid = container.firstElementChild;
    expect(grid).toHaveClass('grid-cols-1', 'md:grid-cols-2');
    expect(grid?.children).toHaveLength(2);
    expect(grid?.firstElementChild?.firstElementChild).toHaveClass('h-40');
  });

  it('preserves the existing product card shape, grid counts and breakpoints', () => {
    const { container, rerender } = render(<ProductCardSkeleton />);
    expect(container.querySelectorAll(`.${uiSurfaces.skeleton}`)).toHaveLength(7);

    rerender(<ProductGridSkeleton />);
    expect(container.firstElementChild?.children).toHaveLength(12);
    expect(container.firstElementChild).toHaveClass(
      'grid-cols-1',
      'min-[680px]:grid-cols-2',
      'min-[960px]:grid-cols-3',
      'min-[1220px]:grid-cols-4',
      'min-[1500px]:grid-cols-5',
    );

    rerender(<ProductGridSkeleton count={3} />);
    expect(container.firstElementChild?.children).toHaveLength(3);
  });
});
