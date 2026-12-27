import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, getCartItemKey, useCart, type ProductCartItem } from '@/context/CartContext';
import CartPage from '@/app/cart/page';
import CartPromotionPanel from '@/components/promotions/CartPromotionPanel';
import { resetLocalCartRuleCache } from '@/components/promotions/useLocalCartPromotion';
import { toCartLines } from '@/lib/cart-promotions/detect';
import { getPromotionQualificationViews } from '@/lib/cart-promotions/qualification';
import { promotionLines } from './cart-promotion-fixtures';

const sampleRule = vi.hoisted(() => ({
  id: 'sample-addon-rule',
  type: 'addon' as const,
  name: 'Synthetic add-on offer',
  enabled: true,
  description: 'Synthetic fixture.',
  eligibleBrand: 'Sample',
  eligibleTerms: ['SAMPLE-MAIN'],
  minQuantity: 6,
  addonPrice: 50,
  addonBrand: 'Sample',
  addonTerms: ['SAMPLE-ADDON'],
}));
const selectionRule = vi.hoisted(() => ({
  id: 'selection-rule',
  type: 'addon' as const,
  name: 'Selection',
  enabled: true,
  description: 'Synthetic selection.',
  eligibleBrand: 'Sample',
  eligibleTerms: ['MAIN'],
  minQuantity: 1,
  addonPrice: 9,
  addonBrand: 'Sample',
  addonTerms: ['OPT'],
  addonOptions: [{ catalogNumber: 'OPT-V', price: 30, quantity: 2 }],
}));
vi.mock('@/lib/cart-promotions/rules', () => ({
  PROMOTION_RULES: [sampleRule, selectionRule],
  CART_ADDON_RULES: [sampleRule, selectionRule],
  CART_GIFT_RULES: [],
  CART_BUNDLE_RULES: [],
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const sessionState = vi.hoisted(() => ({ value: { data: null as null | { user?: { id?: string } }, status: 'unauthenticated' } }));
vi.mock('next-auth/react', () => ({ useSession: () => sessionState.value }));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/WhyChooseUs', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

function cartRows(quantity = 5): ProductCartItem[] {
  return promotionLines(quantity).map((line) => ({
    product: { ...line.product, name: line.product.name!, price: line.product.price ?? 0, spec: undefined, inStock: true },
    quantity: line.quantity,
    ...(line.promoMark ? { addon: { ruleId: line.promoMark.ruleId, addonPrice: 50 } } : {}),
  }));
}

function Driver() {
  const cart = useCart();
  return (
    <div>
      <button onClick={() => cart.updateQuantity(getCartItemKey(cart.items[0]), 6)}>补足主品</button>
      <button onClick={() => cart.updateQuantity(getCartItemKey(cart.items[0]), 5)}>减少主品</button>
      <button onClick={() => cart.removeItem(getCartItemKey(cart.items[1]))}>移除加购</button>
      <output data-testid="cart-data">{JSON.stringify(cart.items)}</output>
    </div>
  );
}

describe('购物车合成加购交互（Plan C）', () => {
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
    const addon = cartRows()[1].product;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('addon-products')) {
        return new Response(JSON.stringify({
          products: [{ ...addon, price: undefined, displayPrice: { salePrice: 300, hasPrice: true, isPromo: false, showGuestDiscount: false } }],
        }), { status: 200 });
      }
      if (url === '/api/promotions/cart-rules') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { items: Array<{ productId?: string; catalogNumber?: string; brand?: string }> };
        return new Response(JSON.stringify({
          fetchedAt: new Date().toISOString(),
          skus: body.items.map((item, inputIndex) => ({
            inputIndex,
            skuKey: JSON.stringify([item.productId ?? null, null]),
            productId: item.productId ?? null,
            variantId: null,
            catalogNumber: item.catalogNumber ?? null,
            brand: item.brand ?? null,
            pricingStatus: 'priced',
            publicUnitPriceCents: item.catalogNumber?.includes('ADDON') ? 30000 : 10000,
            catalogReferenceCents: null,
            inStock: true,
            stockQuantity: 100,
          })),
          campaigns: [],
        }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));
  });

  afterEach(() => {
    cleanup();
    resetLocalCartRuleCache();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('hides an open saved-cart dialog as soon as the identity changes', async () => {
    const item = {
      product: { id: 'SYNTH-HISTORY', catalogNumber: 'SYNTH-HISTORY-SKU', brand: 'SYNTH', name: 'Synthetic history item', price: 9.37, inStock: true },
      quantity: 1,
    };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([item]));
    localStorage.setItem('libereal_user_cart_history_v2:SYNTH-A', JSON.stringify([{ name: 'SYNTH-A saved cart', items: [item], savedAt: '2031-04-09' }]));
    sessionState.value = { data: { user: { id: 'SYNTH-A' } }, status: 'authenticated' };
    const view = render(<CartProvider><CartPage /></CartProvider>);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: '购物车历史' }));
    expect(screen.getByText('SYNTH-A saved cart')).toBeInTheDocument();
    sessionState.value = { data: { user: { id: 'SYNTH-B' } }, status: 'authenticated' };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.queryByText('SYNTH-A saved cart')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '购物车历史' }));
    expect(screen.getByText('暂无保存的历史记录')).toBeInTheDocument();
    await act(async () => {});
  });

  it('服务端资格显示缺口，规则名称已有价格时不重复显示', () => {
    const view = {
      ruleId: sampleRule.id,
      name: '合成活动 ¥4586',
      lifecycle: 'active',
      status: 'not-qualified',
      canChooseAddon: false,
      issues: [],
      benefit: { amount: 4586 },
      qualification: { currentQuantity: 3, thresholdQuantity: 5, remainingQuantity: 2 },
    };
    const preview = { loading: false, evals: [], issues: [], qualifications: [view] };
    const rendered = render(<CartPromotionPanel items={[cartRows()[1]]} preview={preview as never} />);
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent('「合成活动 ¥4586」还差 2 件活动主品，补足后即可享受加购优惠；当前按原价结算。');
    expect(warning.textContent?.match(/¥4586/g)).toHaveLength(1);
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{
      ...preview,
      qualifications: [{ ...view, name: '合成活动', benefit: { amount: 50 }, qualification: { currentQuantity: 3, thresholdQuantity: 5 } }],
    } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」还差 2 件活动主品，补足后即可按 ¥50 享受加购优惠');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{
      ...preview,
      qualifications: [{ ...view, name: '合成活动', qualification: { thresholdQuantity: 5 } }],
    } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 5 件活动主品');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{
      ...preview,
      qualifications: [{ ...view, name: '合成活动', benefit: { amount: 50 }, qualification: { remainingQuantity: 0 } }],
    } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」暂未达到活动门槛，补足活动主品后即可按 ¥50 享受加购优惠；当前按原价结算。');
  });

  it('活动结束优先于不可用，未开启单独提示，失效选择只展示去重的问题', () => {
    const view = {
      ruleId: sampleRule.id,
      name: '合成活动',
      lifecycle: 'expired',
      status: 'unavailable',
      canChooseAddon: false,
      issues: [],
      benefit: { amount: 50 },
      qualification: null,
    };
    const preview = { loading: false, evals: [], issues: [], qualifications: [view] };
    const rendered = render(<CartPromotionPanel items={[cartRows()[1]]} preview={preview as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」活动已结束，请移除该加购商品后再下单。');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview, qualifications: [{ ...view, lifecycle: 'disabled' }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」活动暂未开启，请移除该加购商品后再下单。');
    const issue = { ruleId: sampleRule.id, message: '商品未参加活动，请移除后重新选择' };
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{
      ...preview,
      issues: [issue],
      qualifications: [{ ...view, lifecycle: 'active', status: 'invalid-selection', issues: [{ ...issue, message: `「合成活动」${issue.message}` }] }],
    } as never} />);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」商品未参加活动，请移除后重新选择');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{
      ...preview,
      qualifications: [{ ...view, lifecycle: 'active', status: 'invalid-selection' }],
    } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」所选加购商品暂不符合活动要求，请移除后重新选择。');
  });

  it.each([
    ['expired', { ...sampleRule, name: '合成活动', validUntil: '2020-01-01T00:00:00Z' }, '活动已结束'],
    ['disabled', { ...sampleRule, name: '合成活动', enabled: false }, '活动暂未开启'],
  ])('实际资格投影的 %s 只替换通用失效问题，保留其他问题', (_kind, rule, lifecycleText) => {
    const rows = cartRows();
    const [qualification] = getPromotionQualificationViews(toCartLines(rows), [rule], new Date('2026-01-01T00:00:00Z'));
    const generic = { ruleId: sampleRule.id, message: '促销活动失效，请移除加购商品后重新选择' };
    const other = { ruleId: sampleRule.id, message: '库存待确认' };
    expect(qualification.issues).toEqual([generic]);
    const projected = { ...qualification, name: rule.name, options: [] };
    const preview = { loading: false, evals: [], issues: [generic, { ...generic, message: `「${rule.name}」${generic.message}` }, other], qualifications: [projected] };
    const rendered = render(<CartPromotionPanel items={rows} preview={preview as never} />);
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      `「合成活动」${lifecycleText}，请移除该加购商品后再下单。`,
      '「合成活动」库存待确认',
    ]);
    rendered.rerender(<CartPromotionPanel items={rows} preview={{ ...preview, qualifications: [{ ...projected, issues: [] }] } as never} />);
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      `「合成活动」${lifecycleText}，请移除该加购商品后再下单。`,
      '「合成活动」库存待确认',
    ]);
    rendered.rerender(<CartPromotionPanel items={rows} preview={{
      ...preview,
      issues: [],
      qualifications: [{ ...projected, lifecycle: 'active', status: 'invalid-selection', issues: [generic] }],
    } as never} />);
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([`「合成活动」${generic.message}`]);
  });

  it('旧版资格在有足够信息时显示缺口，赠品和超额提示使用相应文案', () => {
    const item = cartRows()[1];
    const entry = { rule: sampleRule, active: true, triggered: false, details: { mainCount: 4 }, adjustments: [] };
    const preview = { loading: false, evals: [entry], issues: [] };
    const rendered = render(<CartPromotionPanel items={[item]} preview={preview as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 2 件活动主品，补足后即可按 ¥50 享受加购优惠');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, details: {} }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 6 件活动主品');
    const giftRule = { ...sampleRule, type: 'gift', name: '合成赠品', specGifts: [{ spec: 'S', minQuantity: 2, giftQuantity: 1 }] };
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, rule: giftRule, details: { mainCount: 4 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 2 件活动主品');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, rule: giftRule, details: { shortfall: 1, mainCount: 0 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 1 件活动主品，补足后即可免费领取赠品。');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, rule: giftRule, details: { shortfall: 0, mainCount: 0 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('暂未达到活动门槛，补足活动主品后即可免费领取赠品。');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, triggered: true, details: { usedQuota: 2, quota: 1 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「Synthetic add-on offer」已超出可享优惠额度，超出部分将按原价计算。');
  });

  it('共享额度两条规则默认折叠，展开只请求一次并支持失败重试', async () => {
    const main = { product: { id: 'shared-main', catalogNumber: 'MAIN', brand: 'Sample', name: 'Main', price: 100, inStock: true }, quantity: 1 };
    const qualification = (ruleId: string) => ({
      ruleId,
      name: ruleId,
      sharedQuotaGroup: 'shared',
      canChooseAddon: true,
      status: 'qualified',
      lifecycle: 'active',
      issues: [],
      qualification: { currentQuantity: 1, selectedQuantity: 0, remainingQuota: 1 },
      benefit: { amount: 9 },
      options: [],
    });
    const preview = {
      loading: false,
      viewKey: 'shared-unique',
      evals: [],
      issues: [],
      adjustments: [],
      discountTotal: 0,
      lineDiscounts: {},
      linePromotionLabels: {},
      retry: () => {},
      qualifications: [qualification('one'), qualification('two')],
    };
    const requests = vi.fn().mockRejectedValueOnce(new Error('inventory unavailable')).mockResolvedValueOnce(new Response(JSON.stringify({
      rules: [{ ruleId: 'one', addonPrice: 9, products: [] }, { ruleId: 'two', addonPrice: 8, products: [] }],
    })));
    vi.stubGlobal('fetch', requests);
    render(<CartProvider><CartPromotionPanel items={[main]} preview={preview as never} /></CartProvider>);
    expect(requests).toHaveBeenCalledTimes(0);
    fireEvent.click(screen.getByRole('button', { name: '选择换购商品' }));
    await screen.findByText('inventory unavailable');
    expect(requests).toHaveBeenCalledTimes(1);
    expect(new URL(String(requests.mock.calls[0][0]), 'http://localhost').searchParams.getAll('ruleId')).toEqual(['one', 'two']);
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    expect(await screen.findAllByText('当前暂无可用库存')).toHaveLength(2);
    expect(requests).toHaveBeenCalledTimes(2);
  });

  it('资格视图切换后忽略旧的选品响应', async () => {
    const main = { product: { id: 'm', catalogNumber: 'MAIN', brand: 'Sample', name: 'Main', price: 100, inStock: true }, quantity: 1 };
    let firstResolve!: (value: Response) => void;
    let secondResolve!: (value: Response) => void;
    const first = new Promise<Response>((resolve) => { firstResolve = resolve; });
    const second = new Promise<Response>((resolve) => { secondResolve = resolve; });
    let addonCalls = 0;
    const requests = vi.fn((input: string | URL | Request) => (String(input).includes('addon-products')
      ? (++addonCalls === 1 ? first : second)
      : Promise.resolve(new Response('{}', { status: 200 }))));
    vi.stubGlobal('fetch', requests);
    const makePreview = (viewKey: string) => ({
      loading: false,
      viewKey,
      evals: [],
      issues: [],
      adjustments: [],
      discountTotal: 0,
      lineDiscounts: {},
      linePromotionLabels: {},
      retry: () => {},
      statuses: [],
      serverLineTotals: [100],
      qualifications: [{
        ruleId: 'selection-rule',
        name: 'Selection',
        canChooseAddon: true,
        status: 'qualified',
        qualification: { currentQuantity: 1, selectedQuantity: 0, remainingQuota: 1 },
        benefit: { amount: 9 },
        options: [],
      }],
    });
    const view = render(<CartProvider><CartPromotionPanel items={[main]} preview={makePreview('first') as never} /></CartProvider>);
    expect(addonCalls).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '选择换购商品' }));
    await waitFor(() => expect(addonCalls).toBe(1));
    view.rerender(<CartProvider><CartPromotionPanel items={[main]} preview={makePreview('second') as never} /></CartProvider>);
    fireEvent.click(screen.getByRole('button', { name: '选择换购商品' }));
    await waitFor(() => expect(addonCalls).toBe(2));
    const product = (name: string) => ({ id: name, catalogNumber: 'OPT-V', brand: 'Sample', name, inStock: true, addonOption: { catalogNumber: 'OPT-V', price: 30, quantity: 2 } });
    await act(async () => secondResolve(new Response(JSON.stringify({ products: [product('Current')] }), { status: 200 })));
    expect(await screen.findByText(/Current/)).toBeInTheDocument();
    await act(async () => firstResolve(new Response(JSON.stringify({ products: [product('Stale')] }), { status: 200 })));
    expect(screen.queryByText(/Stale/)).not.toBeInTheDocument();
  });

  it('恢复历史中的普通与加购同商品后分别修改和移除', async () => {
    const rows = cartRows(6);
    rows.push({ product: rows[1].product, quantity: 3 });
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    render(<CartProvider><Driver /></CartProvider>);
    fireEvent.click(screen.getByText('移除加购'));
    const restored = JSON.parse(screen.getByTestId('cart-data').textContent!);
    expect(restored).toHaveLength(2);
    expect(restored[1].quantity).toBe(3);
    expect(restored[1].addon).toBeUndefined();
  });

  it('加载失败显示重试入口，重试成功后可展开换购商品', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('network'));
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(cartRows(6).slice(0, 1)));
    render(<CartProvider><CartPage /></CartProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '重新加载' }));
    fireEvent.click(await screen.findByRole('button', { name: '选择换购商品' }));
    expect(await screen.findByText('加购价 ¥50')).toBeInTheDocument();
  });

  it('主商品达标后可展开换购并加入购物车，降低主品后提示差额仍可去结算', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(cartRows(6).slice(0, 1)));
    render(<CartProvider><CartPage /><Driver /></CartProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '选择换购商品' }));
    expect(await screen.findByText('加购价 ¥50')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '加入购物车' }));
    expect(await screen.findByText('加购价 ¥50.00')).toBeInTheDocument();
    fireEvent.click(screen.getByText('减少主品'));
    const warning = (await screen.findAllByRole('alert')).find((alert) => alert.textContent?.includes('还差 1 件活动主品'));
    expect(warning).toHaveTextContent('按 ¥50 享受加购优惠');
    const orderPanel = screen.getByRole('heading', { name: '订单操作' }).parentElement!;
    await waitFor(() => expect(within(orderPanel).getByRole('button', { name: '去结算' })).toBeEnabled());
  });
});
