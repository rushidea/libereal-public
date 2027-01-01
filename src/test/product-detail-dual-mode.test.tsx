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

  it('labels chemical structure images as molecular structure reference without packaging disclaimer', () => {
    const structureUrl = 'https://www.sigmaaldrich.cn/deepweb/assets/sigmaaldrich/product/structures/123/demo.png';
    const chemical: Product = {
      id: 'chem-struct',
      brand: 'Sigma-Aldrich',
      catalogNumber: 'A8056-10G',
      name: '3-Amino-1,2,4-triazole',
      category: '化学试剂',
      subcategory: '常规化学试剂',
      imageUrl: structureUrl,
      inStock: true,
      price: 180,
      spec: '10 g',
      displayPrice: { salePrice: 180, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    render(
      <ProductDetailClient
        product={chemical}
        variants={[pricedVariant(chemical)]}
        related={[]}
        referenceImages={[{ url: structureUrl }]}
      />,
    );

    const overview = screen.getByLabelText('核心概览');
    expect(within(overview).getByText('化学结构式参考图，仅供分子结构参考')).toBeVisible();
    expect(screen.queryByText(/外包装/)).toBeNull();
  });

  it('keeps gallery heading as 产品参考图 (not 实验验证图) for kit categories without application tags', () => {
    const boxUrl = 'https://images.example.invalid/kit-box.jpg';
    const kit: Product = {
      id: 'reag-kit-no-app',
      brand: 'SyntheticCorp',
      catalogNumber: 'KIT-100',
      name: 'Synthetic Cell Kit',
      category: '生化和细胞检测试剂盒',
      subcategory: '细胞健康检测试剂盒',
      imageUrl: boxUrl,
      inStock: true,
      price: 520,
      spec: '100T',
      displayPrice: { salePrice: 520, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    render(
      <ProductDetailClient
        product={kit}
        variants={[pricedVariant(kit)]}
        related={[]}
        referenceImages={[
          { url: boxUrl, caption: 'Box front' },
          { url: 'https://images.example.invalid/kit-side.jpg', caption: 'Box side' },
        ]}
      />,
    );

    expect(screen.queryByRole('region', { name: '实验验证图' })).toBeNull();
    const gallery = screen.getByRole('region', { name: '产品参考图' });
    expect(within(gallery).getByText('产品参考图，外包装可能随着厂家更新而有所不同。')).toBeVisible();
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
          { url: officialUrl, application: 'ELISA', caption: 'Kit box' },
          { url: 'https://images.example.invalid/kit-curve.jpg', application: 'ELISA', caption: 'Standard curve' },
        ]}
      />,
    );

    const overview = screen.getByLabelText('核心概览');
    expect(within(overview).getAllByRole('img')[0]).toHaveAttribute('src', officialUrl);
    const thumbStrip = within(overview).getByTestId('plan-a-thumbnails');
    const thumbButtons = within(thumbStrip).getAllByRole('button');
    expect(thumbButtons).toHaveLength(2);
    fireEvent.click(thumbButtons[1]);
    expect(within(overview).getAllByRole('img')[0]).toHaveAttribute('src', 'https://images.example.invalid/kit-curve.jpg');
    const gallery = screen.getByRole('region', { name: '实验验证图' });
    expect(within(gallery).getByText('SyntheticCorp实验验证参考图，仅供实验效果参考。')).toBeVisible();
  });

  it('shows extracted single spec pill, stepper, dual action buttons, helper text, and inline docs in Plan A', () => {
    const singleSku: Product = {
      id: 'sigma-single-1',
      brand: 'Sigma-Aldrich',
      catalogNumber: 'A8056-10G',
      name: '3-Amino-1,2,4-triazole',
      category: '化学试剂',
      subcategory: '常规化学试剂',
      imageUrl: '',
      sdsUrl: 'https://docs.example.invalid/A8056-SDS.pdf',
      inStock: true,
      price: 180,
      spec: '',
      displayPrice: { salePrice: 180, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    render(<ProductDetailClient product={singleSku} variants={[]} related={[]} />);

    const sidebar = screen.getByLabelText('规格与购买');
    const singleSpec = within(sidebar).getByTestId('product-single-spec');
    expect(within(singleSpec).getByText('包装规格')).toBeVisible();
    expect(within(singleSpec).getByText('10 g')).toBeVisible();
    expect(within(sidebar).getByTestId('pdp-inline-stock')).toHaveTextContent('现货');
    expect(within(sidebar).getByRole('button', { name: '减少数量' })).toBeDisabled();
    expect(within(sidebar).getByRole('button', { name: '增加数量' })).toBeEnabled();
    expect(within(sidebar).getByRole('button', { name: /加入购物车/ })).toBeVisible();
    expect(within(sidebar).getByRole('button', { name: '加入询价单' })).toBeVisible();
    expect(within(sidebar).getByText('批量采购请带数量加入询价清单')).toBeVisible();
    expect(within(sidebar).getByRole('link', { name: 'SDS 安全数据表' })).toHaveAttribute('href', 'https://docs.example.invalid/A8056-SDS.pdf');
  });

  it('renders application filter pills in Plan A when multiple applications exist and switches hero image', () => {
    const multiAppReagent: Product = {
      id: 'multi-app-1',
      brand: 'SyntheticCorp',
      catalogNumber: 'MA-100',
      name: 'Multi App Reagent',
      category: '生化试剂',
      subcategory: '蛋白检测试剂',
      imageUrl: 'https://images.example.invalid/main-wb.jpg',
      inStock: true,
      price: 560,
      spec: '50 mL',
      displayPrice: { salePrice: 560, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };

    render(
      <ProductDetailClient
        product={multiAppReagent}
        variants={[]}
        related={[]}
        referenceImages={[
          { url: 'https://images.example.invalid/main-wb.jpg', application: 'WB', caption: 'WB panel' },
          { url: 'https://images.example.invalid/main-ihc.jpg', application: 'IHC', caption: 'IHC panel' },
        ]}
      />,
    );

    const overview = screen.getByLabelText('核心概览');
    const appGroup = within(overview).getByLabelText('主图应用筛选');
    fireEvent.click(within(appGroup).getByRole('button', { name: 'IHC' }));
    expect(within(overview).getAllByRole('img')[0]).toHaveAttribute('src', 'https://images.example.invalid/main-ihc.jpg');
    expect(within(within(overview).getByTestId('plan-a-thumbnails')).getAllByRole('button')).toHaveLength(1);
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
