import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductDetailClient from '@/app/products/[id]/ProductDetailClient';
import type { Product } from '@/types/Product';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('@/context/CartContext', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/context/CartContext')>(),
  useCart: () => ({ addItem: vi.fn(), removeItem: vi.fn(), addQuickOrderItem: vi.fn(), isInCart: () => false, items: [] }),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

afterEach(cleanup);

const pricedVariant = (base: Product): Product => ({
  ...base,
  variantId: `${base.id}-v2`,
  spec: '100 µL',
  price: 2480,
  displayPrice: { salePrice: 2480, showGuestDiscount: false, isPromo: false, hasPrice: true },
});

describe('ProductDetailClient dual-mode layout and mobile CTA placement', () => {
  it('uses data-first mode (Option B) for antibodies with validation images and keeps no hero bottle image', () => {
    const antibody: Product = {
      id: 'ab-1',
      brand: 'SyntheticCorp',
      catalogNumber: 'SC-9042',
      name: 'Phospho-Demo Kinase (Thr180) Rabbit mAb',
      category: '一抗',
      subcategory: '单克隆抗体',
      imageUrl: 'https://images.example.invalid/ab-tube.png',
      sdsUrl: 'https://docs.example.invalid/SC-9042-SDS.pdf',
      inStock: true,
      price: 1200,
      spec: '20 µL',
      displayPrice: { salePrice: 1200, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    const { container } = render(
      <ProductDetailClient
        product={antibody}
        variants={[pricedVariant(antibody)]}
        related={[]}
        referenceImages={[
          { url: 'https://images.example.invalid/wb.png', application: 'WB', caption: 'WB validation' },
          { url: 'https://images.example.invalid/ihc.png', application: 'IHC', caption: 'IHC validation' },
        ]}
      />,
    );

    const grid = container.querySelector('[data-pdp-layout-mode]');
    expect(grid).toHaveAttribute('data-pdp-layout-mode', 'data-first');
    expect(screen.queryByText(/品类示意/)).toBeNull();
    expect(within(screen.getByLabelText('核心概览')).getByRole('link', { name: 'SDS 安全数据表' })).toBeVisible();
    expect(screen.getByRole('region', { name: '实验验证图' })).toHaveAttribute('id', 'sec-verify');
    expect(document.body.dataset.stickyCheckoutBar).toBeUndefined();

    const sidebar = screen.getByLabelText('规格与购买');
    expect(sidebar.className).not.toContain('fixed');
    const variantGroup = within(sidebar).getByRole('radiogroup', { name: '选择规格' });
    const addBtn = within(sidebar).getByRole('button', { name: /加入购物车/ });
    expect(variantGroup.compareDocumentPosition(addBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    { id: 'cons-1', category: '材料合成', subcategory: '实验室耗材', name: 'Synthetic Tube' },
    { id: 'reag-1', category: '生化试剂', subcategory: '缓冲液', name: 'Synthetic Buffer' },
    { id: 'inst-1', category: '仪器设备', subcategory: '移液器', name: 'Synthetic Pipette' },
  ])('uses visual-hero mode (Option A) for $category / $subcategory and keeps CTA below variants', ({ id, category, subcategory, name }) => {
    const item: Product = {
      id,
      brand: 'SyntheticCorp',
      catalogNumber: `CAT-${id}`,
      name,
      category,
      subcategory,
      imageUrl: `https://images.example.invalid/${id}.png`,
      inStock: true,
      price: 380,
      spec: '1 盒',
      displayPrice: { salePrice: 380, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    const { container } = render(
      <ProductDetailClient
        product={item}
        variants={[pricedVariant(item)]}
        related={[]}
      />,
    );

    const grid = container.querySelector('[data-pdp-layout-mode]');
    expect(grid).toHaveAttribute('data-pdp-layout-mode', 'visual-hero');
    expect(screen.getAllByText(/品类示意/).length).toBeGreaterThan(0);

    const sidebar = screen.getByLabelText('规格与购买');
    expect(sidebar.className).not.toContain('fixed');
    const variantGroup = within(sidebar).getByRole('radiogroup', { name: '选择规格' });
    const addBtn = within(sidebar).getByRole('button', { name: /加入购物车/ });
    expect(variantGroup.compareDocumentPosition(addBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
