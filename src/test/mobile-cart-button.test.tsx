import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MobileCartButton from '@/components/mobile/MobileCartButton';
import { getCartItemKey, type ProductCartItem } from '@/context/CartContext';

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
    cart.updateQuantity.mockReset();
    cart.removeItem.mockReset();
    cart.items = [];
    cart.totalItems = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('edits the add-on row without targeting a regular row for the same product', async () => {
    cart.items = [regular, addon];
    cart.totalItems = 3;
    cart.promotionQuoteGeneration += 1;
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) === '/api/promotions/cart' && options?.method === 'POST') {
        return new Response(JSON.stringify({
          enabled: true,
          unified: true,
          lineTotals: [null, 2400],
          lineBands: [null, [{ quantity: 2, unitPriceCents: 1200 }]],
          ordinaryLineTotals: [null, 2400],
          total: 2400,
          statuses: [],
          qualifications: [
            {
              ruleId: 'demo-addon',
              name: 'demo-addon',
              canChooseAddon: true,
              status: 'qualified',
              lifecycle: 'active',
              issues: [],
              qualification: { currentQuantity: 1, selectedQuantity: 2, remainingQuota: 1 },
              benefit: { amount: 12 },
              options: [],
            },
          ],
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
      if (String(url) === '/api/promotions/cart' && options?.method === 'POST') {
        return new Response(JSON.stringify({
          enabled: true,
          unified: true,
          lineTotals: [null],
          lineBands: [null],
          ordinaryLineTotals: [null],
          total: 0,
          statuses: [],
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
