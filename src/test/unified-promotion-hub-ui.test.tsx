import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnifiedPromotionHubClient } from '@/components/promotions/UnifiedPromotionHubClient';
import { PromotionMatcherDrawer } from '@/components/promotions/PromotionMatcherDrawer';
import type { HubBoundProduct, HubCampaignCard, HubConfig, HubPage } from '@/lib/unified-promotion-hub-types';
import type { ProductCartItem } from '@/context/CartContext';

const mock = vi.hoisted(() => ({
  items: [] as ProductCartItem[], addItem: vi.fn(), preview: vi.fn(),
}));
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => {
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  };
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)) };
});
vi.mock('@/context/CartContext', () => ({
  useCart: () => ({ items: mock.items, addItem: mock.addItem, promotionIdentityReady: true }),
  getProductCartKey: ({ id, variantId }: { id: string; variantId?: string }) => JSON.stringify([id, variantId]),
}));
vi.mock('@/components/promotions/usePromotionPreview', () => ({ usePromotionPreview: mock.preview }));

const hub: HubConfig = { key: 'synthetic', title: '合成活动专区', href: '/promotions/synthetic', brands: [{ name: 'BrandA' }] };
const product: HubBoundProduct = { productId: 'synthetic-item', variantId: 'synthetic-variant', name: '合成规格',
  catalogNumber: 'SYN-BOX', brand: 'BrandA', category: '化学试剂', subcategory: null, spec: '10支', salesUnit: '盒',
  imageUrl: null, pricingMode: 'fixed', inStock: true, requiresInquiry: false, canAdd: true, displayPrice: null, groupKey: 'same' };
const campaign: HubCampaignCard = {
  id: 'synthetic-offer', title: '同款合成活动', type: 'same-sku-1yuan',
  startsAt: '2026-12-07T00:00:00.000Z', endsAt: '2099-12-31T23:59:59.000Z', mainCount: 1, benefitCount: 1, inStock: true,
  mainPreview: [product], benefitPreview: [product],
  definition: { schemaVersion: 1, template: 'same-sku-gift', freeQuantity: 1,
    repeat: true, maxApplications: null, partialBenefit: true,
    groups: [{ key: 'same', role: 'qualifier-and-benefit', quantity: 3, unit: '盒' }],
    benefit: { kind: 'fixed-price', unitPriceCents: 100 } },
};
const page = <T,>(items: T[]): HubPage<T> => ({ items, total: items.length, page: 1, pageSize: 16 });
const summary = { promotions: 1, products: 1, sameSkuOneYuan: 1, longTerm: 1 };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mock.addItem.mockReset();
  mock.items = [];
  mock.preview.mockReset().mockReturnValue({ loading: false, issues: [] });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  for (const key of ['pushState', 'replaceState'] as const) {
    const original = window.history[key].bind(window.history);
    vi.spyOn(window.history, key).mockImplementation((data, unused, url) => {
      original(data, unused, url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  }
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('unified promotion hub v2', () => {
  it('starts with static recommendations and an accessible table, then groups a search across domains and expands products', async () => {
    window.history.replaceState(null, '', '/promotions/synthetic?domain=reagents&brand=BrandA');
    const offers = Array.from({ length: 15 }, (_, index) => ({
      ...campaign, id: `synthetic-${index}`, title: `合成活动 ${index}`,
      participation: { roles: [index === 0 ? 'main' : 'benefit'], identities: [{ variantId: 'synthetic-variant', catalogNumber: 'SYN-BOX' }] },
    }));
    fetchMock.mockImplementation(async (input: string) => {
      const query = new URL(input, window.location.origin).searchParams;
      const match = query.get('view') === 'products';
      const expanded = query.has('productId');
      return Response.json({
        summary, facets: [{ domain: 'reagents', count: 1, subcategories: [{ name: '化学试剂', count: 1 }] }],
        recommended: !match && !expanded ? [campaign] : [],
        promotions: expanded ? page(offers) : page(match ? [] : [campaign]),
        products: page(match ? [{ ...product, promoCount: 15, campaigns: offers.slice(0, 1) }] : []),
      });
    });
    render(<UnifiedPromotionHubClient hub={hub} />);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '同款 1 元加购与跨品热门组合' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '试剂与分子生物学 1' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: /只看 1 元加购/ }));
    expect(screen.getByRole('combobox', { name: '优惠方式' })).toHaveValue('same-sku-1yuan');
    expect(new URLSearchParams(window.location.search).get('type')).toBe('same-sku-1yuan');
    await waitFor(() => {
      const filteredCalls = fetchMock.mock.calls.map(([url]) => new URL(url, window.location.origin).searchParams)
        .filter((query) => query.get('type') === 'same-sku-1yuan');
      expect(filteredCalls.some((query) => query.has('facets'))).toBe(true);
      expect(filteredCalls.some((query) => query.has('spotlight'))).toBe(true);
    });
    fireEvent.change(screen.getByRole('combobox', { name: '优惠方式' }), { target: { value: '' } });
    expect(screen.getByRole('button', { name: /只看 1 元加购/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(await screen.findByRole('button', { name: '化学试剂（1）' }));
    await waitFor(() => expect(window.location.search).toContain('subcategory='));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SYN-BOX' } });
    fireEvent.click(await screen.findByRole('button', { name: '该货号享 15 项可选' }));
    expect(await screen.findByText('合成活动 14')).toBeInTheDocument();
    expect(screen.getAllByText('该货号作权益')).toHaveLength(14);
    expect(screen.getByText('该货号作主品')).toBeInTheDocument();
    const calls = fetchMock.mock.calls.map(([url]) => new URL(url, window.location.origin).searchParams);
    expect(calls.some((query) => query.get('q') === 'SYN-BOX' && query.get('view') === 'products'
      && query.get('brand') === 'BrandA' && !query.has('domain') && !query.has('subcategory'))).toBe(true);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('gates exact same-variant rewards by cart quantity, disables sold-out items and uses the actual preview before adding', async () => {
    const sold = { ...product, productId: 'sold', catalogNumber: 'SYN-SOLD', canAdd: false, inStock: false };
    const chooser = { ...product, productId: 'regular-choice', variantId: null, catalogNumber: 'SYN-OTHER' };
    mock.items = [{ product: { id: product.productId, variantId: product.variantId!, name: product.name,
      catalogNumber: product.catalogNumber, brand: product.brand, inStock: true }, quantity: 2 }];
    mock.preview.mockImplementation((items: ProductCartItem[]) => items.some(({ quantity }) => quantity === 3) ? {
      loading: false, issues: [], linePromotions: [[{ id: campaign.id, role: 'benefit' }]],
      serverLineTotals: [65], serverLineBands: [[{ quantity: 2, unitPrice: 30 }, { quantity: 1, unitPrice: 5 }]],
    } : { loading: false, issues: [] });
    fetchMock.mockImplementation(async (_input: string, request: RequestInit) =>
      Response.json(request.method === 'POST' ? { bindings: [{ productId: product.productId, variantId: product.variantId, groupKey: 'same' }] }
        : { campaign, main: page([product]), benefit: page([product, sold, chooser]) }));
    const close = vi.fn();
    render(<PromotionMatcherDrawer hub={hub.key} campaignId={campaign.id} sku={product.catalogNumber} onClose={close} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: '关闭活动抽屉' })).toHaveFocus();
    expect(await within(dialog).findByText('同一规格主品 2 / 2 盒')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '暂时缺货：SYN-SOLD' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '请先配齐主品：SYN-OTHER' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: '核算权益：SYN-BOX' }));
    expect(within(dialog).getByText(/加入后该商品小计.*5\.00/)).toBeInTheDocument();
    expect(mock.addItem).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认加入购物车' }));
    expect(mock.addItem).toHaveBeenCalledWith(expect.objectContaining({ id: product.productId, variantId: product.variantId }));
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭活动抽屉' }));
    expect(close).toHaveBeenCalledOnce();
  });
});
