import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductDetailClient from '@/app/products/[id]/ProductDetailClient';
import type { Product } from '@/types/Product';

const addItem = vi.fn();
const addQuickOrderItem = vi.fn();
const removeItem = vi.fn();
const isInCart = vi.fn(() => false);
const cart = vi.hoisted(() => ({ items: [] as unknown[] }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const sampleRule = vi.hoisted(() => ({ id: 'sample-addon-rule', type: 'addon' as const, name: 'Synthetic add-on offer', enabled: true, description: 'Synthetic fixture.', eligibleBrand: 'Sample', eligibleTerms: ['SAMPLE-MAIN'], minQuantity: 6, addonPrice: 50, addonBrand: 'Sample', addonTerms: ['SAMPLE-ADDON'] }));
const priceTraceState = vi.hoisted(() => ({
  enabled: false,
  blueDeltaB: 0,
  isDark: false,
  deriveCode: (() => null) as (itemKey: string) => string | null,
  reportTamper: vi.fn(),
}));
vi.mock('@/lib/cart-promotions/rules', () => ({ PROMOTION_RULES: [sampleRule], CART_ADDON_RULES: [sampleRule], CART_GIFT_RULES: [], CART_BUNDLE_RULES: [] }));
vi.mock('@/components/price-trace/PriceTraceProvider', () => ({
  usePriceTrace: () => priceTraceState,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

vi.mock('@/context/CartContext', async () => {
  const actual = await vi.importActual<typeof import('@/context/CartContext')>('@/context/CartContext');
  return {
    ...actual,
    useCart: () => ({
      addItem,
      removeItem,
      isInCart,
      addQuickOrderItem,
      items: cart.items,
      totalItems: 0,
      updateQuantity: vi.fn(),
      clearCart: vi.fn(),
      clearQuickOrderItems: vi.fn(),
      forceSync: vi.fn(),
      getCartHistory: vi.fn(() => []),
    }),
  };
});

vi.mock('@/components/AdaptiveHeader', () => ({
  default: () => <div data-testid="adaptive-header" />,
}));

vi.mock('@/components/SiteFooter', () => ({
  default: () => <div data-testid="site-footer" />,
}));

vi.mock('@/components/mobile/MobileBottomNav', () => ({
  default: () => <div data-testid="mobile-bottom-nav" />,
}));

describe('ProductDetailClient add to cart', () => {
  afterEach(() => {
    cleanup();
    addItem.mockReset();
    addQuickOrderItem.mockReset();
    removeItem.mockReset();
    isInCart.mockReset();
    isInCart.mockReturnValue(false);
    cart.items = [];
    router.push.mockReset();
    router.replace.mockReset();
    priceTraceState.enabled = false;
    priceTraceState.blueDeltaB = 0;
    priceTraceState.isDark = false;
    priceTraceState.deriveCode = () => null;
    priceTraceState.reportTamper.mockReset();
    vi.restoreAllMocks();
  });

  it('adds the currently selected variant without opening a selection dialog', () => {
    const product: Product = {
      id: 'p-base',
      brand: 'Sample',
      catalogNumber: 'SAMPLE-PRODUCT-1',
      name: 'Sample reagent',
      price: 55,
      displayPrice: { salePrice: 55, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '500mL',
      inStock: true,
    };
    const packageVariant: Product = {
      id: 'p-case',
      variantId: 'v-case',
      brand: 'Sample',
      catalogNumber: 'SAMPLE-PRODUCT-1',
      name: 'Sample reagent',
      price: 480,
      displayPrice: { salePrice: 480, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '500mL × 10瓶',
      inStock: true,
    };

    render(
      <ProductDetailClient
        product={product}
        variants={[packageVariant]}
        related={[]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /加入购物车/ }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(addItem).toHaveBeenCalledTimes(1);
    expect(addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        catalogNumber: 'SAMPLE-PRODUCT-1',
        spec: '500mL',
        price: 55,
      }),
    );
  });

  it('在产品页展示合成促销活动资格与缺口', () => {
    cart.items = [{
      product: {
        id: 'gel-cart',
        brand: 'Sample',
        catalogNumber: 'SAMPLE-MAIN-1',
        name: 'Sample main item',
        price: 128,
        inStock: true,
      },
      quantity: 5,
    }];

    render(
      <ProductDetailClient
        product={{
          id: 'gel-detail',
          brand: 'Sample',
          catalogNumber: 'SAMPLE-MAIN-1',
          name: 'Sample main item',
          price: 128,
          displayPrice: { salePrice: 128, showGuestDiscount: false, isPromo: false, hasPrice: true },
          inStock: true,
        }}
        variants={[]}
        related={[]}
      />,
    );

    expect(screen.getByRole('region', { name: '促销活动' })).toHaveTextContent('还差 1 件');
    expect(screen.getByRole('progressbar', { name: /Synthetic add-on offer.*活动进度/ })).toHaveAttribute('aria-valuenow', '5');
  });

  it('规格切换同步更新货号、价格和加购对象，不跳转到可能不存在的变体路由', () => {
    const product: Product = {
      id: 'p-parent',
      brand: 'Sample',
      catalogNumber: 'SAMPLE-PRODUCT-2',
      name: 'Sample buffer',
      price: 55,
      displayPrice: { salePrice: 55, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '100 mL',
      inStock: true,
    };
    const variant: Product = {
      id: 'p-variant',
      variantId: 'v-variant',
      brand: 'Sample',
      catalogNumber: 'SAMPLE-PRODUCT-2B',
      name: 'Sample buffer',
      price: 90,
      displayPrice: { salePrice: 90, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '500 mL',
      inStock: true,
    };

    render(<ProductDetailClient product={product} variants={[variant]} related={[]} />);
    fireEvent.click(screen.getByRole('radio', { name: /500 mL/ }));
    expect(screen.getByText('SAMPLE-PRODUCT-2B')).toBeInTheDocument();
    expect(screen.getAllByText('¥90.00')).toHaveLength(2);
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /加入购物车/ }));
    expect(addItem).toHaveBeenCalledWith(expect.objectContaining({
      id: 'p-parent',
      variantId: 'v-variant',
      catalogNumber: 'SAMPLE-PRODUCT-2B',
      spec: '500 mL',
      price: 90,
    }));
  });

  const routeProduct: Product = {
    id: 'route-base', brand: 'Sample', catalogNumber: 'SAMPLE-S', name: 'Sample reagent',
    spec: '100 mL', price: 55, inStock: true,
    displayPrice: { salePrice: 55, showGuestDiscount: false, isPromo: false, hasPrice: true },
  };

  it('does not borrow the parent price for an undisclosed guest packaging option', () => {
    const hiddenOption: Product = {
      id: 'hidden-package', variantId: 'hidden-package', brand: 'Sample',
      catalogNumber: 'SAMPLE-HIDDEN', name: 'Sample reagent', spec: '500 mL', inStock: true,
    };
    render(<ProductDetailClient product={{ ...routeProduct, price: undefined }} variants={[hiddenOption]} related={[]} />);
    fireEvent.click(screen.getByRole('radio', { name: /500 mL/ }));
    expect(screen.getByText('待报价')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /500 mL/ })).toHaveTextContent('登录查看');
    expect(screen.getAllByText('¥55.00')).toHaveLength(1); // only the unselected base option
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('navigates a standalone SKU using encoded product and brand without changing the old route body', () => {
    const standalone: Product = {
      id: 'route-other', brand: 'Sample Brand', catalogNumber: 'SAMPLE/T',
      name: 'Sample trial', spec: '20 mL', inStock: true,
    };
    render(<ProductDetailClient product={routeProduct} variants={[standalone]} related={[]} />);
    fireEvent.click(screen.getByRole('radio', { name: /20 mL/ }));
    expect(router.replace).toHaveBeenCalledWith('/products/SAMPLE%2FT?brand=Sample%20Brand');
    expect(screen.getByText('SAMPLE-S')).toBeInTheDocument();
    expect(screen.queryByText('SAMPLE/T')).not.toBeInTheDocument();
  });

  it('uses only the directly loaded SKU display price and preserves an explicit unknown price', () => {
    const direct: Product = {
      ...routeProduct, id: 'route-trial', catalogNumber: 'SAMPLE-T', spec: '20 mL',
      displayPrice: { salePrice: 18, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };
    const { unmount } = render(<ProductDetailClient product={direct} variants={[]} related={[]} />);
    expect(screen.getByText('SAMPLE-T')).toBeInTheDocument();
    expect(screen.getByText('¥18.00')).toBeInTheDocument();
    unmount();
    render(<ProductDetailClient product={{ ...direct, displayPrice: { salePrice: 18, showGuestDiscount: false, isPromo: false, hasPrice: false } }} variants={[]} related={[]} />);
    expect(screen.getByText('待报价')).toBeInTheDocument();
    expect(screen.queryByText('¥18.00')).not.toBeInTheDocument();
  });

  it('supports keyboard packaging selection without navigating and reports its selected state', () => {
    const memberOption: Product = {
      ...routeProduct, id: 'member-option', variantId: 'member-option',
      catalogNumber: 'SAMPLE-PACK', spec: '500 mL', price: 90,
      displayPrice: { salePrice: 90, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };
    render(<ProductDetailClient product={routeProduct} variants={[memberOption]} related={[]} />);
    const base = screen.getByRole('radio', { name: /100 mL/ });
    fireEvent.keyDown(base, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: /500 mL/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByText('¥90.00')).toHaveLength(2);
    expect(router.replace).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: /500 mL/ }));
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(base).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(base, { key: 'ArrowLeft' });
    expect(screen.getByRole('radio', { name: /500 mL/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: /500 mL/ }));
  });

  it('makes the selected specification a keyboard-operable radio group', () => {
    const product: Product = {
      id: 'keyboard-parent', brand: 'Sample', catalogNumber: 'KEYBOARD-1',
      name: 'Sample buffer', price: 55, spec: '100 mL', inStock: true,
      displayPrice: { salePrice: 55, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };
    const variants: Product[] = [
      { ...product, id: 'keyboard-2', variantId: 'keyboard-2', catalogNumber: 'KEYBOARD-2', price: 90, spec: '500 mL', displayPrice: { salePrice: 90, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      { ...product, id: 'keyboard-3', variantId: 'keyboard-3', catalogNumber: 'KEYBOARD-3', price: 110, spec: '1 L', displayPrice: { salePrice: 110, showGuestDiscount: false, isPromo: false, hasPrice: true } },
    ];
    render(<ProductDetailClient product={product} variants={variants} related={[]} />);

    const group = screen.getByRole('radiogroup', { name: '选择规格' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);

    const expectSelection = (selected: number) => {
      radios.forEach((radio, index) => {
        expect(radio).toHaveAttribute('aria-checked', String(index === selected));
        expect(radio).toHaveAttribute('tabindex', index === selected ? '0' : '-1');
        expect(radio).toHaveClass('focus-visible:ring-2');
      });
    };
    expectSelection(0);
    radios[0].focus();

    let current = 0;
    for (const [key, next] of [
      ['ArrowUp', 2], ['ArrowDown', 0], ['End', 2], ['ArrowRight', 0],
      ['ArrowLeft', 2], ['Home', 0], ['ArrowRight', 1], ['ArrowLeft', 0], ['End', 2],
    ] as const) {
      expect(fireEvent.keyDown(radios[current], { key, cancelable: true })).toBe(false);
      expectSelection(next);
      expect(radios[next]).toHaveFocus();
      current = next;
    }

    expect(fireEvent.keyDown(radios[current], { key: 'Tab', cancelable: true })).toBe(true);
    expectSelection(2);
    fireEvent.click(screen.getByRole('button', { name: /加入购物车/ }));
    expect(addItem).toHaveBeenCalledWith(expect.objectContaining({ variantId: 'keyboard-3', spec: '1 L' }));
  });

  it('keeps the radio group reachable when the initial product is absent from the options', () => {
    const product: Product = {
      id: 'no-catalog', brand: 'Sample', catalogNumber: '', name: 'Sample buffer', inStock: true,
    };
    const variants: Product[] = [
      { ...product, id: 'option-1', catalogNumber: 'OPTION-1', spec: '100 mL' },
      { ...product, id: 'option-2', catalogNumber: 'OPTION-2', spec: '500 mL' },
    ];
    render(<ProductDetailClient product={product} variants={variants} related={[]} />);
    const radios = within(screen.getByRole('radiogroup', { name: '选择规格' })).getAllByRole('radio');
    expect(radios[0]).toHaveAttribute('tabindex', '0');
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
    expect(radios[1]).toHaveAttribute('tabindex', '-1');

    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(radios[1]).toHaveFocus();
    expect(router.replace).toHaveBeenCalledWith('/products/OPTION-2?brand=Sample');
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');
  });

  it('缺货规格显示货期并禁用采购动作', () => {
    render(
      <ProductDetailClient
        product={{
          id: 'p-oos',
          brand: 'Sample',
          catalogNumber: 'OOS-001',
          name: '缺货测试试剂',
          price: 100,
          displayPrice: { salePrice: 100, showGuestDiscount: false, isPromo: false, hasPrice: true },
          inStock: false,
          stockQuantity: 0,
          leadTime: '2-3 周',
        }}
        variants={[]}
        related={[]}
      />,
    );

    const overview = screen.getByRole('region', { name: '核心概览' });
    const aside = screen.getByRole('complementary', { name: '规格与购买' });
    expect(within(overview).getByText('暂时缺货')).toBeInTheDocument();
    expect(within(overview).getByText('预计 2-3 周')).toBeInTheDocument();
    expect(within(aside).getByText('暂时缺货')).toBeInTheDocument();
    expect(within(aside).getByText('预计 2-3 周')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '缺货' })).toBeDisabled();
  });

  it('uses the sole package id without showing duplicate options', () => {
    const product: Product = {
      id: 'parent', brand: 'Sample', catalogNumber: 'PARENT', name: 'Sample', price: 40, spec: '50 mL', inStock: true,
      displayPrice: { salePrice: 40, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };
    render(<ProductDetailClient product={product} related={[]}
      variants={[{ ...product, id: 'package-id', variantId: 'package-id', catalogNumber: 'PACKAGE' }]} />);
    expect(screen.queryByText('选择规格')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '加入购物车' }));
    expect(addItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'parent', variantId: 'package-id', catalogNumber: 'PACKAGE' }));
  });

  it('keeps a size sibling’s own product ID', () => {
    const product: Product = {
      id: 'size-small', brand: 'SynBio', catalogNumber: 'SYN-100T', name: '合成商品', spec: '10 mL', inStock: true,
      displayPrice: { salePrice: 100, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };
    render(<ProductDetailClient product={product} related={[]}
      variants={[{ ...product, id: 'size-large', catalogNumber: 'SYN-100L', spec: '100 mL' }]} />);
    fireEvent.click(screen.getByRole('radio', { name: /100 mL/ }));
    expect(router.replace).toHaveBeenCalledWith('/products/SYN-100L?brand=SynBio');
  });

  it('sends an inquiry-mode product directly to inquiry, even with a configured price and no stock', () => {
    const product: Product = {
      id: 'quote-id', catalogNumber: 'INQUIRY-1', brand: 'Sample', name: 'Sample inquiry item', spec: '50 mL',
      pricingMode: 'inquiry', inStock: false, displayPrice: { salePrice: 987.65, showGuestDiscount: false, isPromo: false, hasPrice: true },
    };
    render(<ProductDetailClient product={product} variants={[]} related={[]} />);
    expect(screen.getByText('需询价')).toBeInTheDocument();
    expect(screen.queryByText(/987\.65/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '加入购物车' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '提交询价' }));
    expect(addItem).not.toHaveBeenCalled();
    expect(addQuickOrderItem).toHaveBeenCalledWith({ name: product.name, brand: product.brand, catalogNumber: product.catalogNumber, quantity: 1, unit: '50 mL' });
    expect(router.push).toHaveBeenCalledWith('/inquiry');
  });

  it('桌面端状态胶囊置于右侧示意上方、参考文档置底并在价格栏显示当前活动', () => {
    render(
      <ProductDetailClient
        product={{
          id: 'p-promo-layout',
          brand: 'Sample',
          catalogNumber: 'PROMO-001',
          name: '合成特价试剂',
          category: '生化试剂',
          imageUrl: 'https://images.example.invalid/promo-reagent.png',
          price: 100,
          displayPrice: {
            salePrice: 50,
            strikethroughPrice: 100,
            showGuestDiscount: false,
            isPromo: true,
            hasPrice: true,
          },
          inStock: true,
          stockQuantity: 20,
          cofaUrl: 'https://example.com/coa.pdf',
        }}
        variants={[]}
        related={[]}
      />,
    );

    const overview = screen.getByRole('region', { name: '核心概览' });
    const mobileOverviewBar = overview.querySelector('.md\\:hidden .libereal-badge')?.parentElement;
    expect(mobileOverviewBar).not.toBeNull();
    expect(mobileOverviewBar!).toHaveClass('md:hidden');

    const aside = screen.getByRole('complementary', { name: '规格与购买' });
    expect(aside.className).toContain('md:top-[calc(var(--site-header-visible-height,0px)+0.5rem)]');
    const sidebarScroll = aside.querySelector('[data-product-sidebar-scroll]');
    expect(sidebarScroll).not.toBeNull();
    expect(sidebarScroll!).toHaveClass('md:overflow-y-auto', 'md:overscroll-contain');
    const desktopStatusBar = aside.querySelector('[data-product-status-bar]');
    const desktopFigure = overview.querySelector('figure');
    expect(desktopStatusBar).toBeInTheDocument();
    expect(desktopStatusBar).toHaveClass('hidden', 'md:flex');
    expect(within(desktopStatusBar as HTMLElement).getByText('现货')).toBeInTheDocument();
    expect(within(desktopStatusBar as HTMLElement).getByText('促销中')).toBeInTheDocument();
    expect(desktopFigure).not.toBeNull();

    const promoNotice = within(aside).getByRole('region', { name: '当前活动' });
    expect(within(promoNotice).getByText('限时活动价')).toBeInTheDocument();
    expect(within(promoNotice).getByRole('link', { name: /查看活动专区/ })).toHaveAttribute('href', '/promotions');

    expect(within(aside).queryByRole('heading', { name: '参考文档' })).toBeNull();
    const docsSection = document.getElementById('sec-docs');
    expect(docsSection).not.toBeNull();
    expect(within(docsSection!).getByRole('heading', { name: '参考文档' })).toBeInTheDocument();
    expect(within(docsSection!).getByRole('link', { name: 'CoA 分析证书' })).toHaveAttribute(
      'href',
      'https://example.com/coa.pdf',
    );
  });

  it('sorts multi-spec variants cleanly, avoids Abcam 大包装 mislabel, and switches selected variant & cart payload', () => {
    const product: Product = {
      id: 'ab-16667',
      brand: 'Abcam',
      catalogNumber: 'ab16667',
      name: 'Anti-Ki67 antibody [SP6]',
      spec: '20µL',
      price: 914.4,
      displayPrice: { salePrice: 914.4, strikethroughPrice: 1306.28, showGuestDiscount: false, isPromo: false, hasPrice: true },
      inStock: true,
    };
    const variants: Product[] = [
      {
        ...product,
        variantId: 'v-100',
        catalogNumber: 'ab16667-100uL',
        spec: '100µL',
        price: 2679.12,
        displayPrice: { salePrice: 2679.12, strikethroughPrice: 3827.31, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
      {
        ...product,
        variantId: 'v-20',
        catalogNumber: 'ab16667-20uL',
        spec: '20µL',
        price: 914.4,
        displayPrice: { salePrice: 914.4, strikethroughPrice: 1306.28, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
      {
        ...product,
        variantId: 'v-1ml',
        catalogNumber: 'ab16667-1mL',
        spec: '1mL',
        price: 5865.27,
        displayPrice: { salePrice: 5865.27, strikethroughPrice: 8378.95, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
    ];

    render(<ProductDetailClient product={product} variants={variants} related={[]} includesBasePackage={false} />);

    const radios = screen.getAllByRole('radio');
    expect(radios.map((el) => el.textContent)).toEqual([
      expect.stringContaining('20µL'),
      expect.stringContaining('100µL'),
      expect.stringContaining('1mL'),
    ]);
    expect(screen.queryByText('大包装')).toBeNull();

    fireEvent.click(radios[1]);
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByText('¥2,679.12').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('¥3,827.31')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /加入购物车/ }));
    expect(addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ab-16667',
        variantId: 'v-100',
        catalogNumber: 'ab16667-100uL',
        spec: '100µL',
        price: 2679.12,
      }),
    );
  });

  it('displays official catalog prices on multi-spec buttons for unauthenticated guests', () => {
    const product: Product = {
      id: 'ab-guest',
      brand: 'Abcam',
      catalogNumber: 'ab16667',
      name: 'Anti-Ki67 antibody [SP6]',
      spec: '20µL',
      displayPrice: { salePrice: 1306.28, showGuestDiscount: false, isPromo: false, hasPrice: true },
      inStock: true,
    };
    const variants: Product[] = [
      {
        ...product,
        variantId: 'v-20',
        catalogNumber: 'ab16667-20uL',
        spec: '20µL',
        displayPrice: { salePrice: 1306.28, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
      {
        ...product,
        variantId: 'v-100',
        catalogNumber: 'ab16667-100uL',
        spec: '100µL',
        displayPrice: { salePrice: 3827.31, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
    ];

    render(<ProductDetailClient product={product} variants={variants} related={[]} includesBasePackage={false} />);

    expect(screen.queryByText('登录查看')).toBeNull();
    const radios = screen.getAllByRole('radio');
    expect(radios[0].textContent).toContain('1,306.28');
    expect(radios[1].textContent).toContain('3,827.31');
    fireEvent.click(radios[1]);
    expect(screen.getAllByText('¥3,827.31').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps 3-spec cards on a stable container grid with reserved Edge scrollbar gutter', () => {
    const product: Product = {
      id: 'cst-3spec',
      brand: 'CST',
      catalogNumber: '9999T',
      name: 'Sample CST Antibody',
      spec: '20µL',
      price: 2030,
      displayPrice: { salePrice: 2030, showGuestDiscount: false, isPromo: false, hasPrice: true },
      inStock: true,
    };
    const variants: Product[] = [
      { ...product, id: 'cst-s', catalogNumber: '9999S', spec: '100µL', price: 4250, displayPrice: { salePrice: 4250, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      { ...product, id: 'cst-l', catalogNumber: '9999L', spec: '300µL', price: 10280, displayPrice: { salePrice: 10280, showGuestDiscount: false, isPromo: false, hasPrice: true } },
    ];

    render(<ProductDetailClient product={product} variants={variants} related={[]} />);

    const aside = screen.getByRole('complementary', { name: '规格与购买' });
    const sidebarScroll = aside.querySelector('[data-product-sidebar-scroll]');
    expect(sidebarScroll).not.toBeNull();
    expect(sidebarScroll!).toHaveClass('md:[scrollbar-gutter:stable]');

    const panel = aside.querySelector('[data-product-variant-panel]');
    expect(panel).not.toBeNull();
    expect(panel!).toHaveClass('@container');

    const group = within(panel as HTMLElement).getByRole('radiogroup', { name: '选择规格' });
    expect(group).toHaveClass('grid', 'grid-cols-2', '@[276px]:grid-cols-3');
    expect(group).not.toHaveClass('flex-wrap');

    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    for (const radio of radios) {
      expect(radio).toHaveClass('w-full', 'min-h-11');
    }
    expect(within(radios[2]).getByText('¥10,280.00')).toHaveClass('whitespace-nowrap');
  });

  it('keeps spec button content unchanged and covers the panel when PriceTraceProvider activates asynchronously', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      scale: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillText: vi.fn(),
      restore: vi.fn(),
      fillStyle: '',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,stub');

    const product: Product = {
      id: 'cst-trace',
      brand: 'CST',
      catalogNumber: '9999T',
      name: 'Sample CST Antibody',
      spec: '20µL',
      price: 2030,
      displayPrice: { salePrice: 2030, showGuestDiscount: false, isPromo: false, hasPrice: true },
      inStock: true,
    };
    const variants: Product[] = [
      { ...product, id: 'cst-s', catalogNumber: '9999S', spec: '100µL', price: 4250, displayPrice: { salePrice: 4250, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      { ...product, id: 'cst-l', catalogNumber: '9999L', spec: '300µL', price: 10280, displayPrice: { salePrice: 10280, showGuestDiscount: false, isPromo: false, hasPrice: true } },
    ];

    const { rerender } = render(<ProductDetailClient product={product} variants={variants} related={[]} />);

    const aside = screen.getByRole('complementary', { name: '规格与购买' });
    const panel = aside.querySelector('[data-product-variant-panel]') as HTMLElement;
    const beforeTexts = within(panel).getAllByRole('radio').map((radio) => radio.textContent);
    for (const radio of within(panel).getAllByRole('radio')) {
      expect(radio.querySelector('[data-price-trace-code]')).toBeNull();
    }

    priceTraceState.enabled = true;
    priceTraceState.blueDeltaB = 8;
    priceTraceState.deriveCode = () => 'E8CEB1SK';

    rerender(<ProductDetailClient product={product} variants={variants} related={[]} />);

    const afterRadios = within(panel).getAllByRole('radio');
    expect(afterRadios.map((radio) => radio.textContent)).toEqual(beforeTexts);
    for (const radio of afterRadios) {
      expect(radio.querySelector('[data-price-trace-code]')).toBeNull();
    }

    const headerTrace = panel.querySelector('[data-price-trace-code="E8CEB1SK"]');
    expect(headerTrace).not.toBeNull();
    const panelWatermark = panel.querySelector('[data-price-trace-surface="E8CEB1SK"]');
    expect(panelWatermark).not.toBeNull();
    expect(aside.querySelectorAll('[data-price-trace-code="E8CEB1SK"]').length).toBeGreaterThanOrEqual(2);
  });

  it('uses symmetric 2-column grid for 4-spec or long-copy variants', () => {
    const baseProduct: Product = {
      id: 'four-spec',
      brand: 'Sample',
      catalogNumber: 'SPEC-1',
      name: 'Sample Buffer',
      spec: '10 mL',
      price: 100,
      displayPrice: { salePrice: 100, showGuestDiscount: false, isPromo: false, hasPrice: true },
      inStock: true,
    };
    const fourVariants: Product[] = [
      { ...baseProduct, variantId: 'v-2', catalogNumber: 'SPEC-2', spec: '50 mL', price: 200, displayPrice: { salePrice: 200, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      { ...baseProduct, variantId: 'v-3', catalogNumber: 'SPEC-3', spec: '100 mL', price: 300, displayPrice: { salePrice: 300, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      { ...baseProduct, variantId: 'v-4', catalogNumber: 'SPEC-4', spec: '500 mL', price: 900, displayPrice: { salePrice: 900, showGuestDiscount: false, isPromo: false, hasPrice: true } },
    ];

    const { rerender } = render(<ProductDetailClient product={baseProduct} variants={fourVariants} related={[]} />);
    const fourGroup = screen.getByRole('radiogroup', { name: '选择规格' });
    expect(fourGroup).toHaveClass('grid-cols-2');
    expect(fourGroup).not.toHaveClass('@[276px]:grid-cols-3');

    const longCopyVariants: Product[] = [
      { ...baseProduct, variantId: 'v-long-1', catalogNumber: 'SPEC-L1', spec: '100 mL', price: 180, displayPrice: { salePrice: 180, showGuestDiscount: false, isPromo: false, hasPrice: true } },
      { ...baseProduct, variantId: 'v-long-2', catalogNumber: 'SPEC-L2', spec: '500mL/瓶（整箱12瓶装）', price: 1800, displayPrice: { salePrice: 1800, showGuestDiscount: false, isPromo: false, hasPrice: true } },
    ];

    rerender(<ProductDetailClient product={baseProduct} variants={longCopyVariants} related={[]} />);
    const longGroup = screen.getByRole('radiogroup', { name: '选择规格' });
    expect(longGroup).toHaveClass('grid-cols-2');
    expect(longGroup).not.toHaveClass('@[276px]:grid-cols-3');
  });

  it('passes selected quantity to addItem and addQuickOrderItem from the stepper', () => {
    const product: Product = {
      id: 'p-qty-1',
      brand: 'Sigma-Aldrich',
      catalogNumber: 'A8056-10G',
      name: 'Sample Chemical',
      category: '化学试剂',
      price: 180,
      displayPrice: { salePrice: 180, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '',
      inStock: true,
    };

    render(<ProductDetailClient product={product} variants={[]} related={[]} />);

    const incBtn = screen.getByRole('button', { name: '增加数量' });
    fireEvent.click(incBtn);
    fireEvent.click(incBtn);
    expect(screen.getByTestId('pdp-quantity-value')).toHaveTextContent('3');

    fireEvent.click(screen.getByRole('button', { name: /加入购物车/ }));
    expect(addItem).toHaveBeenCalledWith(
      expect.objectContaining({ catalogNumber: 'A8056-10G', price: 180 }),
      3,
    );

    fireEvent.click(incBtn);
    fireEvent.click(incBtn);
    expect(screen.getByTestId('pdp-quantity-value')).toHaveTextContent('5');
    fireEvent.click(screen.getByRole('button', { name: '加入询价单' }));
    expect(addQuickOrderItem).toHaveBeenCalledWith({
      name: 'Sample Chemical',
      brand: 'Sigma-Aldrich',
      catalogNumber: 'A8056-10G',
      quantity: 5,
      unit: '10 g',
    });
    expect(router.push).toHaveBeenCalledWith('/inquiry');
  });
});
