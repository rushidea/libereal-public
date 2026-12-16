import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnifiedPromotionHubClient } from '@/components/promotions/UnifiedPromotionHubClient';
import {
  PromotionMatcherDrawer,
  computeBenefitQuota,
  decrementDrawerQuantity,
  incrementDrawerQuantity,
  resolveBenefitQuantityRule,
  resolveDrawerQuantityRule,
} from '@/components/promotions/PromotionMatcherDrawer';
import { describeBenefit } from '@/components/promotions/promotion-hub-client';
import type { HubBoundProduct, HubCampaignCard, HubConfig, HubPage } from '@/lib/unified-promotion-hub-types';
import type { ProductCartItem } from '@/context/CartContext';

const mock = vi.hoisted(() => ({
  items: [] as ProductCartItem[],
  addItem: vi.fn(),
  removeItem: vi.fn(),
  updateQuantity: vi.fn(),
  preview: vi.fn(),
  viewerKey: null as string | null,
  ready: true,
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
  useCart: () => ({
    items: mock.items,
    addItem: mock.addItem,
    removeItem: mock.removeItem,
    updateQuantity: mock.updateQuantity,
    promotionIdentityReady: mock.ready,
    promotionViewerKey: mock.viewerKey,
  }),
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
  mock.removeItem.mockReset();
  mock.updateQuantity.mockReset();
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

    expect(screen.queryByText(/化学试剂（/)).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '化学试剂' }));
    await waitFor(() => expect(window.location.search).toContain('subcategory='));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SYN-BOX' } });
    fireEvent.click(await screen.findByRole('button', { name: '该货号享 15 项可选' }));
    expect(screen.queryByText(/\d+\s*款商品/)).not.toBeInTheDocument();
    expect(await screen.findByText('合成活动 14')).toBeInTheDocument();
    expect(screen.getAllByText('该货号作权益')).toHaveLength(14);
    expect(screen.getByText('该货号作主品')).toBeInTheDocument();
    const calls = fetchMock.mock.calls.map(([url]) => new URL(url, window.location.origin).searchParams);
    expect(calls.some((query) => query.get('q') === 'SYN-BOX' && query.get('view') === 'products'
      && query.get('brand') === 'BrandA' && !query.has('domain') && !query.has('subcategory'))).toBe(true);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('computes deterministic bundle-step vs unit-step drawer quantities without mixing units and sets', () => {
    expect(resolveDrawerQuantityRule(true, 2)).toEqual({
      defaultQty: 2,
      step: 2,
      hint: '数量为件数 · 点 +/- 按整套（2 件/套）增减，可手输',
    });
    expect(resolveDrawerQuantityRule(false, 2)).toEqual({
      defaultQty: 1,
      step: 1,
      hint: '数量为件数',
    });
    expect(incrementDrawerQuantity(2, 2)).toBe(4);
    expect(incrementDrawerQuantity(1, 2)).toBe(2);
    expect(incrementDrawerQuantity(3, 2)).toBe(4);
    expect(decrementDrawerQuantity(6, 2)).toBe(4);
    expect(decrementDrawerQuantity(5, 2)).toBe(4);
    expect(decrementDrawerQuantity(3, 2)).toBe(2);
    expect(decrementDrawerQuantity(2, 2)).toBe(2);
    expect(incrementDrawerQuantity(3, 3)).toBe(6);
    expect(decrementDrawerQuantity(6, 3)).toBe(3);
    expect(incrementDrawerQuantity(1, 1)).toBe(2);
    expect(decrementDrawerQuantity(2, 1)).toBe(1);
    expect(decrementDrawerQuantity(1, 1)).toBe(1);
  });

  it('uses a streamlined single list with bundle stepper for same-SKU offers, preserves out-of-stock badge, and shows added items in footer', async () => {
    const sold = { ...product, productId: 'sold', catalogNumber: 'SYN-SOLD', canAdd: false, inStock: false };
    mock.items = [{ product: { id: product.productId, variantId: product.variantId!, name: product.name,
      catalogNumber: product.catalogNumber, brand: product.brand, inStock: true }, quantity: 2 }];
    fetchMock.mockImplementation(async (_input: string, request: RequestInit) =>
      Response.json(request.method === 'POST' ? { bindings: [{ productId: product.productId, variantId: product.variantId, groupKey: 'same' }] }
        : { campaign, main: page([product, sold]), benefit: page([product, sold]) }));
    const close = vi.fn();
    render(<PromotionMatcherDrawer hub={hub.key} campaignId={campaign.id} sku={product.catalogNumber} onClose={close} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: '关闭活动抽屉' })).toHaveFocus();
    expect(await within(dialog).findByText('选择同款商品')).toBeInTheDocument();
    expect(within(dialog).getByText('数量为件数 · 点 +/- 按整套（3 件/套）增减，可手输')).toBeInTheDocument();
    // Redundant top summary copy and legacy benefit evaluation section are removed
    expect(within(dialog).queryByText(/以购物车核算为准/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/同一规格主品/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText('选择赠品 / 换购')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /核算权益/ })).not.toBeInTheDocument();
    // Sold-out row keeps both visual badge and disabled button
    expect(within(dialog).getByRole('button', { name: '暂时缺货：SYN-SOLD' })).toBeDisabled();
    expect(within(dialog).getAllByText('暂时缺货').length).toBeGreaterThanOrEqual(2);
    // Bundle stepper defaults to 3 (1 bundle), + steps to 6, - steps back to 3, manual input allows 4
    const qtyInput = within(dialog).getByLabelText('SYN-BOX 数量（件）') as HTMLInputElement;
    expect(qtyInput.value).toBe('3');
    expect(within(dialog).getByRole('button', { name: '减少一套（3 件）：SYN-BOX' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: '增加一套（3 件）：SYN-BOX' }));
    expect(qtyInput.value).toBe('6');
    fireEvent.click(within(dialog).getByRole('button', { name: '减少一套（3 件）：SYN-BOX' }));
    expect(qtyInput.value).toBe('3');
    fireEvent.change(qtyInput, { target: { value: '4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '加入购物车：SYN-BOX' }));
    expect(mock.addItem).toHaveBeenCalledTimes(4);
    expect(mock.addItem).toHaveBeenCalledWith(expect.objectContaining({ id: product.productId, variantId: product.variantId }));
    // Added summary sits in bottom footer
    const footer = dialog.querySelector('footer')!;
    expect(within(footer).getByText('已加主品：')).toBeInTheDocument();
    expect(within(footer).getByText('SYN-BOX × 2')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭活动抽屉' }));
    expect(close).toHaveBeenCalledOnce();
  });

  it('enforces exact benefit quota from main purchases, highlights selected benefits, and supports canceling selections', async () => {
    const mainItem: HubBoundProduct = { ...product, productId: 'main-1', variantId: 'mv-1', catalogNumber: 'SYN-MAIN', groupKey: 'main' };
    const ben1: HubBoundProduct = { ...product, productId: 'ben-1', variantId: 'bv-1', catalogNumber: 'SYN-BEN-1', groupKey: 'benefit' };
    const ben2: HubBoundProduct = { ...product, productId: 'ben-2', variantId: 'bv-2', catalogNumber: 'SYN-BEN-2', groupKey: 'benefit' };
    const ben3: HubBoundProduct = { ...product, productId: 'ben-3', variantId: 'bv-3', catalogNumber: 'SYN-BEN-3', groupKey: 'benefit' };
    const crossCampaign: HubCampaignCard = {
      ...campaign,
      id: 'cross-addon-2-for-2',
      title: '任购主品2支 +2元换购耗材 2箱',
      type: 'addon',
      definition: {
        schemaVersion: 1, template: 'addon', repeat: true, maxApplications: null, partialBenefit: true,
        groups: [
          { key: 'main', role: 'qualifier', quantity: 2, unit: '支' },
          { key: 'benefit', role: 'benefit', quantity: 2, unit: '箱' },
        ],
        benefit: { kind: 'fixed-price', unitPriceCents: 200 },
      },
    };

    // Pure quota calculation checks
    expect(computeBenefitQuota(crossCampaign.definition, new Map([['main', 1]]), 'benefit')).toMatchObject({
      applications: 0, maxAllowed: 0, used: 0, remaining: 0, overflow: 0,
    });
    expect(computeBenefitQuota(crossCampaign.definition, new Map([['main', 2], ['benefit', 2]]), 'benefit')).toMatchObject({
      applications: 1, maxAllowed: 2, used: 2, remaining: 0, overflow: 0,
    });
    expect(computeBenefitQuota(crossCampaign.definition, new Map([['main', 4], ['benefit', 1]]), 'benefit')).toMatchObject({
      applications: 2, maxAllowed: 4, used: 1, remaining: 3, overflow: 0,
    });
    expect(computeBenefitQuota({ ...crossCampaign.definition, repeat: false }, new Map([['main', 6]]), 'benefit')).toMatchObject({
      applications: 1, maxAllowed: 2, remaining: 2,
    });

    fetchMock.mockImplementation(async (_input: string, request: RequestInit) =>
      Response.json(request.method === 'POST'
        ? { bindings: [
          { productId: mainItem.productId, variantId: mainItem.variantId, groupKey: 'main' },
          { productId: ben1.productId, variantId: ben1.variantId, groupKey: 'benefit' },
          { productId: ben2.productId, variantId: ben2.variantId, groupKey: 'benefit' },
          { productId: ben3.productId, variantId: ben3.variantId, groupKey: 'benefit' },
        ] }
        : { campaign: crossCampaign, main: page([mainItem]), benefit: page([ben1, ben2, ben3]) }));

    // 1. Only 1 main item (below threshold 2) -> all benefits disabled with "请先配齐主品"
    mock.items = [{ product: { id: mainItem.productId, variantId: mainItem.variantId!, name: mainItem.name,
      catalogNumber: mainItem.catalogNumber, brand: mainItem.brand, inStock: true }, quantity: 1 }];
    const { rerender } = render(<PromotionMatcherDrawer hub={hub.key} campaignId={crossCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('button', { name: '请先配齐主品：SYN-BEN-1' })).toBeDisabled();

    // 2. 2 main items -> earns 2 boxes total; stepper on SYN-BEN-1 caps at 2 (cannot increment to 3)
    mock.items = [{ product: { id: mainItem.productId, variantId: mainItem.variantId!, name: mainItem.name,
      catalogNumber: mainItem.catalogNumber, brand: mainItem.brand, inStock: true }, quantity: 2 }];
    rerender(<PromotionMatcherDrawer hub={hub.key} campaignId={crossCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    const ben1Qty = within(dialog).getByLabelText('SYN-BEN-1 数量（件）') as HTMLInputElement;
    expect(ben1Qty.value).toBe('1');
    const ben1Plus = within(dialog).getByRole('button', { name: '增加数量：SYN-BEN-1' });
    fireEvent.click(ben1Plus);
    expect(ben1Qty.value).toBe('2');
    expect(ben1Plus).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: '换购：SYN-BEN-1' }));
    expect(mock.addItem).toHaveBeenCalledTimes(2);

    // 3. When 2 benefit items (SYN-BEN-1 × 1, SYN-BEN-2 × 1) fill the 2-box quota:
    //    - Selected rows highlight with "✓ 已换购" (aria-pressed="true"), "+" disabled, "-" & toggle cancel cleanly
    //    - Unselected SYN-BEN-3 is disabled with "已达换购上限" so customer cannot over-select!
    mock.items = [
      { product: { id: mainItem.productId, variantId: mainItem.variantId!, name: mainItem.name,
        catalogNumber: mainItem.catalogNumber, brand: mainItem.brand, inStock: true }, quantity: 2 },
      { product: { id: ben1.productId, variantId: ben1.variantId!, name: ben1.name,
        catalogNumber: ben1.catalogNumber, brand: ben1.brand, inStock: true }, quantity: 1 },
      { product: { id: ben2.productId, variantId: ben2.variantId!, name: ben2.name,
        catalogNumber: ben2.catalogNumber, brand: ben2.brand, inStock: true }, quantity: 1 },
    ];
    rerender(<PromotionMatcherDrawer hub={hub.key} campaignId={crossCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    expect(within(dialog).getByRole('button', { name: '已达换购上限：SYN-BEN-3' })).toBeDisabled();
    const cancelBen2 = within(dialog).getByRole('button', { name: '取消换购：SYN-BEN-2' });
    expect(cancelBen2).toHaveAttribute('aria-pressed', 'true');
    expect(cancelBen2).toHaveTextContent('✓ 已换购');
    expect(within(dialog).getByRole('button', { name: '增加已选数量：SYN-BEN-2' })).toBeDisabled();
    fireEvent.click(cancelBen2);
    expect(mock.removeItem).toHaveBeenCalledWith(JSON.stringify([ben2.productId, ben2.variantId]));
    fireEvent.click(within(dialog).getByRole('button', { name: '减少已选数量：SYN-BEN-1' }));
    expect(mock.removeItem).toHaveBeenCalledWith(JSON.stringify([ben1.productId, ben1.variantId]));

    // Footer shows both main and benefit items with quick remove buttons
    const footer = dialog.querySelector('footer')!;
    expect(within(footer).getByText('已加主品：')).toBeInTheDocument();
    expect(within(footer).getByText('已加换购：')).toBeInTheDocument();

    // 4. If cart already has 3 benefits against quota 2, alert clearly warns the user to cancel excess
    mock.items = [
      ...mock.items,
      { product: { id: ben3.productId, variantId: ben3.variantId!, name: ben3.name,
        catalogNumber: ben3.catalogNumber, brand: ben3.brand, inStock: true }, quantity: 1 },
    ];
    rerender(<PromotionMatcherDrawer hub={hub.key} campaignId={crossCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('超出本活动可换购上限（2 箱）');
  });

  it.each([
    { code: 'UNIFIED_INSUFFICIENT_STOCK', message: '当前库存不足，请减少数量或在购物车中调整。' },
    { code: 'UNIFIED_PRODUCT_OUT_OF_STOCK', message: '购物车中部分商品已缺货，请调整购物车后再试。' },
  ])('surfaces stock errors from promotion preview when code is $code', async ({ code, message }) => {
    mock.items = [{ product: { id: product.productId, variantId: product.variantId!, name: product.name,
      catalogNumber: product.catalogNumber, brand: product.brand, inStock: true }, quantity: 2 }];
    mock.preview.mockReturnValue({ loading: false, errorCode: code, issues: [{ message: '库存错误' }] });
    fetchMock.mockImplementation(async (_input: string, request: RequestInit) =>
      Response.json(request.method === 'POST' ? { bindings: [product] }
        : { campaign, main: page([product]), benefit: page([product]) }));
    render(<PromotionMatcherDrawer hub={hub.key} campaignId={campaign.id} sku={product.catalogNumber} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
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

  it('locks multi-unit group-price addons to whole-group redemption without splitting', async () => {
    const mainItem: HubBoundProduct = { ...product, productId: 'main-box', variantId: 'mv-box', catalogNumber: 'SYN-MAIN-BOX', groupKey: 'main' };
    const ben1: HubBoundProduct = { ...product, productId: 'ben-pack-1', variantId: null, catalogNumber: 'SYN-PACK-1', salesUnit: '包', groupKey: 'benefit' };
    const ben2: HubBoundProduct = { ...product, productId: 'ben-pack-2', variantId: null, catalogNumber: 'SYN-PACK-2', salesUnit: '包', groupKey: 'benefit' };
    const groupCampaign: HubCampaignCard = {
      ...campaign,
      id: 'whole-group-10',
      title: '购1箱+10元购试剂 10包',
      type: 'addon',
      definition: {
        schemaVersion: 1,
        template: 'addon',
        repeat: true,
        maxApplications: 10,
        partialBenefit: false,
        groups: [
          { key: 'main', role: 'qualifier', quantity: 1, unit: '件' },
          { key: 'benefit', role: 'benefit', quantity: 10, unit: '包' },
        ],
        benefit: { kind: 'group-price', groupPriceCents: 1000 },
      },
    };

    expect(resolveBenefitQuantityRule(groupCampaign.definition, 'benefit')).toEqual({
      wholeGroupLocked: true,
      defaultQty: 10,
      step: 10,
      unit: '包',
    });
    expect(describeBenefit(groupCampaign.definition)).toBe('整组换购 ¥10（10包）');

    fetchMock.mockImplementation(async (_input: string, request: RequestInit) =>
      Response.json(request.method === 'POST'
        ? {
          bindings: [
            { productId: mainItem.productId, variantId: mainItem.variantId, groupKey: 'main' },
            { productId: ben1.productId, variantId: null, groupKey: 'benefit' },
            { productId: ben2.productId, variantId: null, groupKey: 'benefit' },
          ],
        }
        : { campaign: groupCampaign, main: page([mainItem]), benefit: page([ben1, ben2]) }));

    // 1. 1 main item -> earns 10 packs (1 whole group); input defaults to 10 and is readOnly
    mock.items = [{
      product: { id: mainItem.productId, variantId: mainItem.variantId!, name: mainItem.name, catalogNumber: mainItem.catalogNumber, brand: mainItem.brand, inStock: true },
      quantity: 1,
    }];
    const { rerender } = render(<PromotionMatcherDrawer hub={hub.key} campaignId={groupCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText(/整组换购（每组 10 包，不可拆分）/)).toBeInTheDocument();
    const ben1Input = within(dialog).getByLabelText('SYN-PACK-1 数量（件）') as HTMLInputElement;
    expect(ben1Input.value).toBe('10');
    expect(ben1Input).toHaveAttribute('readonly');
    expect(within(dialog).getByRole('button', { name: '减少一组（10 件）：SYN-PACK-1' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '增加一组（10 件）：SYN-PACK-1' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: '换购：SYN-PACK-1' }));
    expect(mock.addItem).toHaveBeenCalledTimes(10);

    // 2. When 10 packs are in cart against 1 main item (quota 10): + disabled, - removes all 10, ben2 shows 已达换购上限
    mock.items = [
      {
        product: { id: mainItem.productId, variantId: mainItem.variantId!, name: mainItem.name, catalogNumber: mainItem.catalogNumber, brand: mainItem.brand, inStock: true },
        quantity: 1,
      },
      {
        product: { id: ben1.productId, variantId: undefined, name: ben1.name, catalogNumber: ben1.catalogNumber, brand: ben1.brand, inStock: true },
        quantity: 10,
      },
    ];
    rerender(<PromotionMatcherDrawer hub={hub.key} campaignId={groupCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    expect(within(dialog).getByRole('button', { name: '已达换购上限：SYN-PACK-2' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '增加已选数量：SYN-PACK-1' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: '减少已选数量：SYN-PACK-1' }));
    expect(mock.removeItem).toHaveBeenCalledWith(JSON.stringify([ben1.productId, undefined]));

    // 3. When 2 main items earn 20 packs (2 groups) and 10 packs are in cart, + steps to 20
    mock.items[0].quantity = 2;
    rerender(<PromotionMatcherDrawer hub={hub.key} campaignId={groupCampaign.id} sku={mainItem.catalogNumber} onClose={vi.fn()} />);
    const selectedPlus = within(dialog).getByRole('button', { name: '增加已选数量：SYN-PACK-1' });
    expect(selectedPlus).toBeEnabled();
    fireEvent.click(selectedPlus);
    expect(mock.updateQuantity).toHaveBeenCalledWith(JSON.stringify([ben1.productId, undefined]), 20);
  });
});
