import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, getCartItemKey, useCart, type ProductCartItem } from '@/context/CartContext';
import CartPage from '@/app/cart/page';
import { resetLocalCartRuleCache } from '@/components/promotions/useLocalCartPromotion';
import type { CartRulePack } from '@/app/api/promotions/cart-rules/route';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const sessionState = vi.hoisted(() => ({ value: { data: null as null | { user?: { id?: string } }, status: 'unauthenticated' } }));
vi.mock('next-auth/react', () => ({ useSession: () => sessionState.value }));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/WhyChooseUs', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

const mainItem: ProductCartItem = {
  product: {
    id: 'plan-c-main',
    catalogNumber: 'PC-MAIN',
    brand: 'PlanC',
    name: 'Plan C Main Reagent',
    inStock: true,
    displayPrice: { salePrice: 100, hasPrice: true, isPromo: false, showGuestDiscount: false },
  },
  quantity: 1,
};

const addonProduct = {
  id: 'plan-c-addon',
  catalogNumber: 'PC-ADDON',
  brand: 'PlanC',
  name: 'Plan C Extra Item',
  inStock: true,
  displayPrice: { salePrice: 50, hasPrice: true, isPromo: false, showGuestDiscount: false },
};

const staleItem: ProductCartItem = {
  product: {
    id: 'plan-c-stale',
    catalogNumber: 'PC-STALE',
    brand: 'PlanC',
    name: 'Plan C Discontinued Item',
    inStock: false,
  },
  quantity: 1,
};

function AddExtraButton() {
  const cart = useCart();
  return (
    <button type="button" onClick={() => cart.addItem(addonProduct)}>
      新增SKU
    </button>
  );
}

describe('CartPlanC zero-latency local evaluation UI', () => {
  beforeEach(() => {
    sessionState.value = { data: null, status: 'unauthenticated' };
    resetLocalCartRuleCache();
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
      clear: () => stored.clear(),
    });
  });

  afterEach(() => {
    cleanup();
    resetLocalCartRuleCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fetches /api/promotions/cart-rules once, never calls /api/promotions/cart, and handles +5/-2/remove with 0 extra requests', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([mainItem, staleItem]));
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target === '/api/promotions/cart-rules') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ productId?: string }> };
        const skus = body.items.map((item, inputIndex) => {
          if (item.productId === 'plan-c-main') {
            return {
              inputIndex,
              skuKey: JSON.stringify(['plan-c-main', null]),
              productId: 'plan-c-main',
              variantId: null,
              catalogNumber: 'PC-MAIN',
              brand: 'PlanC',
              pricingStatus: 'priced' as const,
              publicUnitPriceCents: 10000,
              catalogReferenceCents: 12000,
              inStock: true,
              stockQuantity: 100,
            };
          }
          if (item.productId === 'plan-c-addon') {
            return {
              inputIndex,
              skuKey: JSON.stringify(['plan-c-addon', null]),
              productId: 'plan-c-addon',
              variantId: null,
              catalogNumber: 'PC-ADDON',
              brand: 'PlanC',
              pricingStatus: 'priced' as const,
              publicUnitPriceCents: 5000,
              catalogReferenceCents: null,
              inStock: true,
              stockQuantity: 50,
            };
          }
          return {
            inputIndex,
            skuKey: JSON.stringify([item.productId ?? null, null]),
            productId: item.productId ?? null,
            variantId: null,
            catalogNumber: 'PC-STALE',
            brand: 'PlanC',
            pricingStatus: 'unavailable' as const,
            publicUnitPriceCents: null,
            catalogReferenceCents: null,
            inStock: false,
            stockQuantity: 0,
            reason: '该商品暂不可购买或已下架',
          };
        });
        const pack: CartRulePack = {
          fetchedAt: new Date().toISOString(),
          skus,
          campaigns: [{
            id: 'same-sku-b2g1',
            name: '同款买2送1',
            version: 1,
            priority: 1,
            exclusive: true,
            startsAt: '2026-01-01T00:00:00Z',
            endsAt: '2028-01-01T00:00:00Z',
            definition: {
              schemaVersion: 1,
              template: 'same-sku-gift',
              groups: [{ key: 'item', role: 'qualifier-and-benefit', unit: '件', quantity: 3 }],
              benefit: { kind: 'gift' },
              freeQuantity: 1,
              repeat: true,
              maxApplications: null,
              partialBenefit: false,
            },
            bindings: [{ productId: 'plan-c-main', variantId: null, groupKey: 'item' }],
          }],
        };
        return new Response(JSON.stringify(pack), { status: 200 });
      }
      throw new Error(`Unexpected fetch to ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<CartProvider><CartPage /><AddExtraButton /></CartProvider>);

    // Initial render fetches cart-rules once and surfaces reference estimate copy + unavailable item.
    const orderPanel = screen.getByRole('region', { name: '订单操作' });
    await waitFor(() => expect(within(orderPanel).getByText('¥100.00')).toBeInTheDocument());
    expect(screen.getByText('参考预估金额')).toBeInTheDocument();
    expect(screen.getByText('会员折扣、品牌折与最终成交价以结算页核对为准')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '去结算' })).toBeEnabled();
    expect(screen.getByText(/暂不可购商品/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/promotions/cart-rules');
    expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/promotions/cart')).toBe(false);

    // Click + 5 times: buttons stay enabled, 0 extra requests, same-sku-gift triggers at qty 3 and qty 6!
    // Re-query each click because crossing the promo threshold moves the row into its promotion group card.
    for (let i = 0; i < 5; i += 1) {
      const incBtn = screen.getByRole('button', { name: '增加数量' });
      const decBtn = screen.getByRole('button', { name: '减少数量' });
      expect(incBtn).toBeEnabled();
      expect(decBtn).toBeEnabled();
      fireEvent.click(incBtn);
    }
    // qty 6 with buy-2-get-1 = pay for 4 = ¥400.00 (saving ¥200.00)
    await waitFor(() => expect(within(orderPanel).getByText('¥400.00')).toBeInTheDocument());
    expect(within(orderPanel).getByText(/活动优惠/)).toHaveTextContent('¥200.00');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Click - 2 times (qty 6 -> 4): pay for 3 = ¥300.00, still 0 extra requests!
    fireEvent.click(screen.getByRole('button', { name: '减少数量' }));
    fireEvent.click(screen.getByRole('button', { name: '减少数量' }));
    await waitFor(() => expect(within(orderPanel).getByText('¥300.00')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Remove unavailable item: still 0 extra requests!
    fireEvent.click(screen.getByRole('button', { name: '移除 Plan C Discontinued Item' }));
    await waitFor(() => expect(screen.queryByText(/暂不可购商品/)).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Adding a brand-new SKU triggers exactly 1 incremental rule-pack fetch.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '新增SKU' }));
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(orderPanel).getByText('¥350.00')).toBeInTheDocument());
    expect(getCartItemKey(mainItem)).toContain('planc:pc-main');
  });
});
