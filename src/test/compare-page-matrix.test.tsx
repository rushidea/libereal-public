import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ComparePage from '@/app/compare/page';
import type { Product } from '@/types/Product';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  addItem: vi.fn(),
  addQuickOrderItem: vi.fn(),
  removeItem: vi.fn(),
  removeFromCompare: vi.fn(),
  clearCompare: vi.fn(),
  compareList: [] as Product[],
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));

vi.mock('@/context/CompareContext', () => ({
  useCompare: () => ({
    compareList: mocks.compareList,
    removeFromCompare: mocks.removeFromCompare,
    clearCompare: mocks.clearCompare,
  }),
}));

vi.mock('@/context/CartContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/CartContext')>()),
  useCart: () => ({
    addItem: mocks.addItem,
    addQuickOrderItem: mocks.addQuickOrderItem,
    removeItem: mocks.removeItem,
    isInCart: () => false,
  }),
}));

vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ComparePage matrix', () => {
  it('renders sticky first column, filters to differing rows, and handles cart/inquiry CTAs', () => {
    mocks.compareList = [
      {
        id: 'p1',
        brand: 'SyntheticBio',
        catalogNumber: 'SC-9042',
        name: 'Phospho-Demo Kinase mAb',
        category: '一抗',
        subcategory: '单克隆抗体',
        host: 'Rabbit',
        target: 'Demo Kinase',
        spec: '100 µL',
        applications: ['WB'],
        reactivity: ['Human'],
        storageTemp: '-20°C',
        inStock: true,
        displayPrice: { salePrice: 2480, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
      {
        id: 'p2',
        brand: 'SyntheticBio',
        catalogNumber: 'SC-9105',
        name: 'Total Demo Kinase mAb',
        category: '一抗',
        subcategory: '单克隆抗体',
        host: 'Mouse',
        target: 'Demo Kinase',
        spec: '100 µL',
        applications: ['WB', 'IHC'],
        reactivity: ['Human'],
        storageTemp: '-20°C',
        inStock: true,
        pricingMode: 'inquiry',
        displayPrice: { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false },
      },
    ];

    render(<ComparePage />);

    const table = screen.getByRole('table');
    const stickyHeader = within(table).getByRole('columnheader', { name: '规格' });
    expect(stickyHeader.className).toContain('sticky');
    expect(stickyHeader.className).toContain('left-0');

    expect(within(table).getByRole('rowheader', { name: '靶点' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: '宿主' })).toBeInTheDocument();

    const diffToggle = screen.getByRole('button', { name: '仅看差异' });
    fireEvent.click(diffToggle);
    expect(diffToggle).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).queryByRole('rowheader', { name: '靶点' })).toBeNull();
    expect(within(table).getByRole('rowheader', { name: '宿主' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '加入购物车' }));
    expect(mocks.addItem).toHaveBeenCalledTimes(1);
    expect(mocks.addItem).toHaveBeenCalledWith(expect.objectContaining({ catalogNumber: 'SC-9042' }));

    fireEvent.click(screen.getByRole('button', { name: '询价' }));
    expect(mocks.addQuickOrderItem).toHaveBeenCalledTimes(1);
    expect(mocks.addQuickOrderItem).toHaveBeenCalledWith(expect.objectContaining({ catalogNumber: 'SC-9105' }));
    expect(mocks.push).toHaveBeenCalledWith('/inquiry');
  });
});
