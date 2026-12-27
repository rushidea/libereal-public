import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MobileCartButton from '@/components/mobile/MobileCartButton';
import { resetLocalCartRuleCache } from '@/components/promotions/useLocalCartPromotion';
import { getCartItemKey, type ProductCartItem } from '@/context/CartContext';

const demoAddonRule = vi.hoisted(() => ({
  id: 'demo-addon',
  type: 'addon' as const,
  name: 'demo-addon',
  enabled: true,
  description: 'Synthetic mobile drawer test rule.',
  eligibleBrand: 'Example',
  eligibleTerms: ['DEMO-1'],
  minQuantity: 1,
  addonPrice: 12,
  addonBrand: 'Example',
  addonTerms: ['DEMO-1'],
}));
vi.mock('@/lib/cart-promotions/rules', () => ({
  PROMOTION_RULES: [demoAddonRule],
  CART_ADDON_RULES: [demoAddonRule],
  CART_GIFT_RULES: [],
  CART_BUNDLE_RULES: [],
}));

const cart = vi.hoisted(() => ({
  updateQuantity: vi.fn(),
  removeItem: vi.fn(),
  items: [] as ProductCartItem[],
  totalItems: 0,
  promotionViewerKey: 'user-1',
  promotionIdentityReady: true,
  promotionIdentityError: false,
  promotionQuoteGeneration: 1,
}));

vi.mock('@/context/CartContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/CartContext')>()),
  useCart: () => cart,
}));

const regular: ProductCartItem = {
  product: { id: 'product-1', name: 'Test product', brand: 'Example', catalogNumber: 'DEMO-1', inStock: true },
  quantity: 1,
};
const addon: ProductCartItem = {
  ...regular,
  quantity: 2,
  addon: { ruleId: 'demo-addon', addonPrice: 12 },
};

describe('MobileCartButton', () => {
  afterEach(() => {
    cleanup();
    resetLocalCartRuleCache();
    cart.updateQuantity.mockReset();
    cart.removeItem.mockReset();
    cart.items = [];
    cart.totalItems = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('edits the add-on row without targeting a regular row for the same product', async () => {
    const qualifiedRegular: ProductCartItem = { ...regular, quantity: 3 };
    cart.items = [qualifiedRegular, addon];
    cart.totalItems = 5;
    cart.promotionQuoteGeneration += 1;
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart-rules' && options?.method === 'POST') {
        return new Response(JSON.stringify({
          fetchedAt: new Date().toISOString(),
          skus: [
            {
              inputIndex: 0,
              skuKey: JSON.stringify(['product-1', null]),
              productId: 'product-1',
              variantId: null,
              catalogNumber: 'DEMO-1',
              brand: 'Example',
              pricingStatus: 'priced',
              publicUnitPriceCents: 1200,
              catalogReferenceCents: null,
              inStock: true,
              stockQuantity: 10,
            },
          ],
          campaigns: [],
        }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));

    render(<MobileCartButton />);
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));

    const popup = within(screen.getByRole('dialog', { name: '购物车' }));
    await popup.findByText('¥24.00');
    const addOnKey = getCartItemKey(addon);
    expect(addOnKey).not.toBe(getCartItemKey(regular));

    fireEvent.click(popup.getAllByRole('button', { name: '减少数量' })[1]);
    fireEvent.click(popup.getAllByRole('button', { name: '增加数量' })[1]);
    fireEvent.click(popup.getAllByRole('button', { name: '移除商品' })[1]);
    expect(cart.updateQuantity.mock.calls).toEqual([[addOnKey, 1], [addOnKey, 3, true]]);
    expect(cart.removeItem.mock.calls).toEqual([[addOnKey]]);
  });

  it('prefers server quote null over stale client displayPrice in the mobile drawer', async () => {
    cart.items = [{
      product: {
        id: 'product-stale-price',
        name: 'Protected item',
        brand: 'Example',
        catalogNumber: 'PROT-1',
        inStock: true,
        displayPrice: { salePrice: 999, showGuestDiscount: false, isPromo: false, hasPrice: true },
      },
      quantity: 1,
    }];
    cart.totalItems = 1;
    cart.promotionQuoteGeneration += 1;
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart-rules' && options?.method === 'POST') {
        return new Response(JSON.stringify({
          fetchedAt: new Date().toISOString(),
          skus: [
            {
              inputIndex: 0,
              skuKey: JSON.stringify(['product-stale-price', null]),
              productId: 'product-stale-price',
              variantId: null,
              catalogNumber: 'PROT-1',
              brand: 'Example',
              pricingStatus: 'inquiry',
              publicUnitPriceCents: null,
              catalogReferenceCents: null,
              inStock: true,
              stockQuantity: null,
            },
          ],
          campaigns: [],
        }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));

    render(<MobileCartButton />);
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));

    const popup = within(screen.getByRole('dialog', { name: '购物车' }));
    await popup.findByText('待报价');
    expect(popup.queryByText(/999/)).not.toBeInTheDocument();
  });
});
