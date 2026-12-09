import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnifiedPromotionHubClient } from '@/components/promotions/UnifiedPromotionHubClient';
import { PromotionMatcherDrawer } from '@/components/promotions/PromotionMatcherDrawer';
import type { HubBoundProduct, HubCampaignCard, HubConfig, HubPage } from '@/lib/unified-promotion-hub-types';
import type { ProductCartItem } from '@/context/CartContext';

const mock = vi.hoisted(() => ({
  items: [] as ProductCartItem[], addItem: vi.fn(), preview: vi.fn(), viewerKey: null as string | null, ready: true,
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
  useCart: () => ({ items: mock.items, addItem: mock.addItem, promotionIdentityReady: mock.ready, promotionViewerKey: mock.viewerKey }),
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
  mock.viewerKey = null;
  mock.ready = true;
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

describe('unified promotion hub v3', () => {
  it('renders clean buyer-facing sections, keyword chips, direct 1-yuan cart add without drawer, and drawer fallback for paired offers', async () => {
    window.history.replaceState(null, '', '/promotions/synthetic?domain=reagents&brand=BrandA');
    const pairedCampaign: HubCampaignCard = {
      ...campaign, id: 'paired-offer', title: '跨品配对满赠活动', type: 'addon',
      mainPreview: [{ catalogNumber: 'SYN-MAIN', name: 'SYN-MAIN 移液管', imageUrl: '/uploads/main.jpg' }],
      benefitPreview: [{ catalogNumber: 'SYN-BEN', name: '胎牛血清', imageUrl: '/uploads/ben.jpg' }],
      imageUrl: '/uploads/main.jpg',
      definition: { schemaVersion: 1, template: 'addon', repeat: true, maxApplications: null, partialBenefit: true,
        groups: [{ key: 'main', role: 'qualifier', quantity: 2, unit: '箱' }, { key: 'benefit', role: 'benefit', quantity: 1, unit: '瓶' }],
        benefit: { kind: 'fixed-price', unitPriceCents: 34000 } },
    };
    const redundantTitleCard: HubCampaignCard = {
      ...pairedCampaign,
      id: 'paired-offer-clear-title',
      title: '购2瓶 SYN-A 特级胎牛血清 +10元购 SYN-B',
      mainPreview: [{ catalogNumber: 'SYN-A', name: 'SYN-A 特级胎牛血清', imageUrl: '/uploads/main.jpg' }],
    };
    const oneYuanCard: HubCampaignCard = {
      ...campaign, imageUrl: '/uploads/syn.jpg',
      directAdd: { product, quantity: 3 },
    };
    const offers = Array.from({ length: 15 }, (_, index) => ({
      ...oneYuanCard, id: `synthetic-${index}`, title: `合成活动 ${index}`,
      participation: { roles: [index === 0 ? 'main' : 'benefit'] as Array<'main' | 'benefit'>,
        identities: [{ variantId: 'synthetic-variant', catalogNumber: 'SYN-BOX',
          roles: [index === 0 ? 'main' : 'benefit'] as Array<'main' | 'benefit'> }],
        totalIdentities: 1 },
    }));
    fetchMock.mockImplementation(async (input: string) => {
      const query = new URL(input, window.location.origin).searchParams;
      const match = query.get('view') === 'products';
      const expanded = query.has('productId');
      const isSpot = query.get('spotlight') === '1';
      return Response.json({
        summary, facets: [{ domain: 'reagents', count: 2, subcategories: [{ name: '化学试剂', count: 2 }] }],
        recommended: !match && !expanded && !isSpot ? [pairedCampaign, redundantTitleCard] : [],
        promotions: expanded ? page(offers) : page(match ? [] : isSpot ? [oneYuanCard] : [oneYuanCard, pairedCampaign]),
        products: page(match ? [{ ...product, promoCount: 15, campaigns: offers.slice(0, 1) }] : []),
      });
    });
    render(<UnifiedPromotionHubClient hub={hub} />);
    expect(await screen.findByRole('table', { name: '当前分类促销活动' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '热门产品 + 1元多得一件' })).toBeInTheDocument();
    expect(screen.queryByText(/买常规包装同款/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '热门活动推荐' })).toBeInTheDocument();
    expect(screen.getAllByText('售完即止').length).toBeGreaterThan(0);
    expect(screen.getAllByText('+1元两件').length).toBeGreaterThan(0);
    expect(screen.getAllByText('换购').length).toBeGreaterThan(0);
    expect(screen.getByText('购2瓶 SYN-A 特级胎牛血清 +10元购 SYN-B')).toBeInTheDocument();
    expect(screen.getByText('移液管')).toBeInTheDocument();
    expect(screen.queryByText('SYN-MAIN 移液管')).not.toBeInTheDocument();
    expect(screen.queryByText('特级胎牛血清')).not.toBeInTheDocument();
    expect(screen.getAllByText('满 2 箱 可优惠换购')).toHaveLength(3);
    expect(screen.queryByText(/每组主品满/)).not.toBeInTheDocument();
    expect(screen.queryByText(/长期有效/)).not.toBeInTheDocument();
    expect(screen.queryByText(/项生效活动/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '本分类全量活动一览表' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '优惠方式' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '试剂与分子生物学' })).toHaveAttribute('aria-selected', 'true');

    // Direct 1-yuan add: clicking 去选购 must add directly to cart WITHOUT opening a drawer
    fireEvent.click(screen.getAllByRole('button', { name: '去选购：同款合成活动' })[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mock.addItem).toHaveBeenCalledTimes(3);
    expect(mock.addItem).toHaveBeenCalledWith(expect.objectContaining({ id: product.productId, catalogNumber: 'SYN-BOX' }));
    expect(screen.getByText(/已直接加购 SYN-BOX × 3/)).toBeInTheDocument();

    // Paired non-same-sku offer still opens the slide-over drawer
    fireEvent.click(screen.getAllByRole('button', { name: '去选购：跨品配对满赠活动' })[0]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '关闭活动抽屉' }));

    // Keyword chip filters within current view
    fireEvent.click(screen.getByRole('button', { name: '血清' }));
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([url]) => new URL(url, window.location.origin).searchParams);
      expect(calls.some((q) => q.get('q') === '血清' && q.get('view') === 'promos')).toBe(true);
    });

    fireEvent.click(await screen.findByRole('button', { name: '化学试剂（2）' }));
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
    expect(within(dialog).getByText('已加主品：')).toBeInTheDocument();
    expect(within(dialog).getByText('SYN-BOX × 2')).toBeInTheDocument();
    expect(within(dialog).getAllByText('已加 2 件').length).toBeGreaterThan(0);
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

  it.each([
    { code: 'UNIFIED_INSUFFICIENT_STOCK', message: '库存不足以加入当前数量，请调整购物车后重新核算。' },
    { code: 'UNIFIED_PRODUCT_OUT_OF_STOCK', message: '部分商品已缺货，请调整购物车后重新核算。' },
  ])('cannot confirm an add that the server rejects with $code', async ({ code, message }) => {
    mock.items = [{ product: { id: product.productId, variantId: product.variantId!, name: product.name,
      catalogNumber: product.catalogNumber, brand: product.brand, inStock: true }, quantity: 2 }];
    mock.preview.mockImplementation((items: ProductCartItem[]) => items.some(({ quantity }) => quantity === 3) ? {
      loading: false, errorCode: code, issues: [{ message: '库存错误' }],
    } : { loading: false, issues: [] });
    fetchMock.mockImplementation(async (_input: string, request: RequestInit) =>
      Response.json(request.method === 'POST' ? { bindings: [product] }
        : { campaign, main: page([product]), benefit: page([product]) }));
    render(<PromotionMatcherDrawer hub={hub.key} campaignId={campaign.id} sku={product.catalogNumber} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: '核算权益：SYN-BOX' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(message);
    const confirm = within(dialog).getByRole('button', { name: '加入购物车' });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(mock.addItem).not.toHaveBeenCalled();
  });

  it('discards member prices immediately during sign-out and refetches the same drawer for guests', async () => {
    mock.viewerKey = 'synthetic-member';
    const normal = { ...product, displayPrice: { salePrice: 287.54, hasPrice: true, isPromo: false, showGuestDiscount: false } };
    fetchMock.mockImplementation(async () => Response.json({
      campaign, main: page([mock.viewerKey ? normal : product]), benefit: page([]),
    }));
    const drawer = <PromotionMatcherDrawer hub={hub.key} campaignId={campaign.id} sku={product.catalogNumber} onClose={vi.fn()} />;
    const { rerender } = render(drawer);
    expect(await screen.findByText(/287\.54/)).toBeInTheDocument();
    mock.ready = false;
    rerender(<PromotionMatcherDrawer {...drawer.props} />);
    expect(screen.queryByText(/287\.54/)).not.toBeInTheDocument();
    expect(screen.getByText('正在核对登录身份…')).toBeInTheDocument();
    mock.viewerKey = null;
    mock.ready = true;
    rerender(<PromotionMatcherDrawer {...drawer.props} />);
    expect(await screen.findByText(product.name)).toBeInTheDocument();
    expect(screen.queryByText(/287\.54/)).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.length).toBe(2);
    expect(fetchMock.mock.calls[0][0]).toBe(fetchMock.mock.calls[1][0]);
    expect(fetchMock.mock.calls[1][0]).not.toContain('synthetic-member');
  });
});
