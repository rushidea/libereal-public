import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

describe('ProductDetailClient dual-mode layout and mobile CTA placement (Scheme 2)', () => {
  it('uses data-first mode (Option B) for antibodies with official/validation images, puts thumb top-left, and opens lightbox', () => {
    const antibody: Product = {
      id: 'ab-1',
      brand: 'SyntheticCorp',
      catalogNumber: 'SC-9042',
      name: 'Phospho-Demo Kinase (Thr180) Rabbit mAb',
      category: '一抗',
      subcategory: '单克隆抗体',
      imageUrl: 'https://images.example.invalid/ab-official.png',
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

    const overview = screen.getByLabelText('核心概览');
    expect(within(overview).getByRole('link', { name: 'SDS 安全数据表' })).toBeVisible();
    const thumbBtn = within(overview).getByRole('button', { name: /放大查看.*实验验证参考图/ });
    expect(within(thumbBtn).getByRole('img')).toHaveAttribute('src', 'https://images.example.invalid/ab-official.png');
    expect(within(thumbBtn).getByText('SyntheticCorp实验验证参考图')).toBeVisible();
    expect(screen.queryByText(/官方图/)).toBeNull();
    expect(within(overview).getByRole('link', { name: '查看全部实验验证图' })).toHaveAttribute('href', '#sec-verify');
    expect(screen.getByRole('region', { name: '实验验证图' })).toHaveAttribute('id', 'sec-verify');
    expect(document.body.dataset.stickyCheckoutBar).toBeUndefined();

    fireEvent.click(thumbBtn);
    const dialog = screen.getByRole('dialog', { name: /实验验证参考图预览/ });
    expect(dialog).toBeVisible();
    expect(within(dialog).getByText('SyntheticCorp实验验证参考图')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '关闭大图' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const sidebar = screen.getByLabelText('规格与购买');
    expect(sidebar.className).not.toContain('fixed');
    const variantGroup = within(sidebar).getByRole('radiogroup', { name: '选择规格' });
    const addBtn = within(sidebar).getByRole('button', { name: /加入购物车/ });
    expect(variantGroup.compareDocumentPosition(addBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps Plan B antibodies without official images pure data-first with no top-left image', () => {
    const antibody: Product = {
      id: 'ab-no-img',
      brand: 'SyntheticCorp',
      catalogNumber: 'SC-9999',
      name: 'Demo Antibody Without Image',
      category: '一抗',
      subcategory: '单克隆抗体',
      imageUrl: '',
      inStock: true,
      price: 1200,
      spec: '20 µL',
      displayPrice: { salePrice: 1200, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    const { container } = render(
      <ProductDetailClient product={antibody} variants={[pricedVariant(antibody)]} related={[]} />,
    );

    const grid = container.querySelector('[data-pdp-layout-mode]');
    expect(grid).toHaveAttribute('data-pdp-layout-mode', 'data-first');
    expect(within(screen.getByLabelText('核心概览')).queryByRole('img')).toBeNull();
    expect(screen.queryByText(/品类示意/)).toBeNull();
  });

  it('shows official image top-left in Plan A and deduplicates a single matching reference image', () => {
    const officialUrl = 'https://images.example.invalid/sigma-dnase.jpg';
    const reagent: Product = {
      id: 'reag-dnase',
      brand: 'Sigma-Aldrich',
      catalogNumber: '10104159001',
      name: 'DNase I',
      category: '分子生物学',
      subcategory: '分子生物学试剂',
      imageUrl: officialUrl,
      inStock: true,
      price: 1420,
      spec: '100 mg',
      displayPrice: { salePrice: 1420, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    const { container } = render(
      <ProductDetailClient
        product={reagent}
        variants={[pricedVariant(reagent)]}
        related={[]}
        referenceImages={[{ url: officialUrl }]}
      />,
    );

    const grid = container.querySelector('[data-pdp-layout-mode]');
    expect(grid).toHaveAttribute('data-pdp-layout-mode', 'visual-hero');
    expect(screen.queryByText(/品类示意/)).toBeNull();

    const overview = screen.getByLabelText('核心概览');
    expect(within(overview).getByRole('img')).toHaveAttribute('src', officialUrl);
    expect(within(overview).getByText('产品参考图，外包装可能随着厂家更新而有所不同')).toBeVisible();
    expect(screen.queryByText(/官方图/)).toBeNull();
    expect(screen.queryByRole('region', { name: '产品参考图' })).toBeNull();
  });

  it('labels a Plan A reagent with an experimental application image as brand experimental validation reference', () => {
    const officialUrl = 'https://images.example.invalid/wb-reagent.jpg';
    const reagent: Product = {
      id: 'reag-wb',
      brand: 'SyntheticCorp',
      catalogNumber: 'WB-100',
      name: 'Synthetic WB Reagent',
      category: '生化试剂',
      subcategory: '蛋白检测试剂',
      imageUrl: officialUrl,
      inStock: true,
      price: 680,
      spec: '10 mL',
      displayPrice: { salePrice: 680, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    render(
      <ProductDetailClient
        product={reagent}
        variants={[pricedVariant(reagent)]}
        related={[]}
        referenceImages={[{ url: officialUrl, application: 'WB', caption: 'WB result' }]}
      />,
    );

    const overview = screen.getByLabelText('核心概览');
    expect(within(overview).getByText(/SyntheticCorp实验验证参考图 · WB/)).toBeVisible();
    expect(screen.queryByText(/官方图/)).toBeNull();
  });

  it('keeps reference gallery below when a Plan A product has multiple official images', () => {
    const officialUrl = 'https://images.example.invalid/kit-main.jpg';
    const reagent: Product = {
      id: 'reag-kit',
      brand: 'SyntheticCorp',
      catalogNumber: 'KIT-200',
      name: 'Synthetic Assay Kit',
      category: '生化试剂',
      subcategory: '酶活试剂',
      imageUrl: officialUrl,
      inStock: true,
      price: 980,
      spec: '96T',
      displayPrice: { salePrice: 980, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    render(
      <ProductDetailClient
        product={reagent}
        variants={[pricedVariant(reagent)]}
        related={[]}
        referenceImages={[
          { url: officialUrl, caption: 'Kit box' },
          { url: 'https://images.example.invalid/kit-curve.jpg', caption: 'Standard curve' },
        ]}
      />,
    );

    const overview = screen.getByLabelText('核心概览');
    expect(within(overview).getByRole('img')).toHaveAttribute('src', officialUrl);
    expect(screen.getByRole('region', { name: '实验验证图' })).toHaveAttribute('id', 'sec-verify');
  });

  it.each([
    { id: 'cons-1', category: '材料合成', subcategory: '实验室耗材', name: 'Synthetic Tube' },
    { id: 'reag-1', category: '化学试剂', subcategory: '常规化学试剂', name: 'Synthetic Reagent' },
    { id: 'inst-1', category: '仪器设备', subcategory: '移液器', name: 'Synthetic Pipette' },
  ])('keeps visual-hero mode (Option A) with category placeholder for $category / $subcategory without official image', ({ id, category, subcategory, name }) => {
    const item: Product = {
      id,
      brand: 'SyntheticCorp',
      catalogNumber: `CAT-${id}`,
      name,
      category,
      subcategory,
      imageUrl: '',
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
