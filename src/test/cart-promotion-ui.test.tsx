import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, getCartItemKey, useCart, type ProductCartItem } from '@/context/CartContext';
import CartPage from '@/app/cart/page';
import CartPopover from '@/components/CartPopover';
import CartPromotionPanel from '@/components/promotions/CartPromotionPanel';
import * as promotionPanelModule from '@/components/promotions/CartPromotionPanel';
import * as promotionPreviewModule from '@/components/promotions/usePromotionPreview';
import type { AddonQualification, CartPromotionPreview } from '@/components/promotions/usePromotionPreview';
import { toCartLines } from '@/lib/cart-promotions/detect';
import { getPromotionQualificationViews } from '@/lib/cart-promotions/qualification';
import { computePromoAdjustments, hasMisbrandedEligibleAddonMain } from '@/lib/cart-promotions/service';
import { promotionLines } from './cart-promotion-fixtures';
const sampleRule = vi.hoisted(() => ({ id: 'sample-addon-rule', type: 'addon' as const, name: 'Synthetic add-on offer', enabled: true, description: 'Synthetic fixture.', eligibleBrand: 'Sample', eligibleTerms: ['SAMPLE-MAIN'], minQuantity: 6, addonPrice: 50, addonBrand: 'Sample', addonTerms: ['SAMPLE-ADDON'] }));
const selectionRule = vi.hoisted(() => ({ id: 'selection-rule', type: 'addon' as const, name: 'Selection', enabled: true, description: 'Synthetic selection.', eligibleBrand: 'Sample', eligibleTerms: ['MAIN'], minQuantity: 1, addonPrice: 9, addonBrand: 'Sample', addonTerms: ['OPT'], addonOptions: [{ catalogNumber: 'OPT-V', price: 30, quantity: 2 }] }));
const selectionOnlyRule = vi.hoisted(() => ({ id: 'selection-only-rule', type: 'addon' as const, name: 'Synthetic selection only', enabled: true,
  description: 'Synthetic selection without options.', eligibleBrand: 'Sample', eligibleTerms: ['NO-SELECT-MAIN'], minQuantity: 6,
  addonPrice: 50, addonBrand: 'Sample', addonTerms: ['NO-SELECT-ADDON'], sharedQuotaMode: 'selection' as const }));
const expiringFixedRule = vi.hoisted(() => ({ id: 'expiring-fixed', type: 'fixed-price' as const, name: '限时合成活动', enabled: true, description: 'Synthetic expiry.', terms: ['EXPIRING-LEGACY'], priceByTerm: [{ term: 'EXPIRING-LEGACY', price: 60 }], validUntil: '2026-11-02T00:00:00.000Z' }));
vi.mock('@/lib/cart-promotions/rules', () => ({ PROMOTION_RULES: [sampleRule, selectionRule, selectionOnlyRule, expiringFixedRule], CART_ADDON_RULES: [sampleRule, selectionRule, selectionOnlyRule], CART_GIFT_RULES: [], CART_BUNDLE_RULES: [] }));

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
  return <div>
    <button onClick={() => cart.updateQuantity(getCartItemKey(cart.items[0]), 6)}>补足主品</button>
    <button onClick={() => cart.updateQuantity(getCartItemKey(cart.items[0]), 5)}>减少主品</button>
    <button onClick={() => cart.removeItem(getCartItemKey(cart.items[1]))}>移除加购</button>
    <button onClick={() => {
      const addon = cartRows()[1];
      cart.addAddonItem(addon.product, addon.addon!.ruleId, 50);
      cart.addAddonItem(addon.product, addon.addon!.ruleId, 50);
    }}>连续加购</button>
    <output data-testid="cart-data">{JSON.stringify(cart.items)}</output>
  </div>;
}

describe('购物车合成加购交互', () => {
  beforeEach(() => {
    sessionState.value = { data: null, status: 'unauthenticated' };
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
      clear: () => stored.clear(),
    });
    const addon = cartRows()[1].product;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      products: [{ ...addon, price: undefined, displayPrice: { salePrice: 300, hasPrice: true, isPromo: false, showGuestDiscount: false } }],
    }), { status: 200 })));
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('hides an open saved-cart dialog as soon as the identity changes', async () => {
    const item = { product: { id: 'SYNTH-HISTORY', catalogNumber: 'SYNTH-HISTORY-SKU', brand: 'SYNTH', name: 'Synthetic history item',
      price: 9.37, inStock: true }, quantity: 1 };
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

  it('主商品不足合成规则门槛时加购商品按原价结算', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(cartRows().slice(0, 1)));
    render(<CartProvider><CartPage /><Driver /></CartProvider>);
    await waitFor(() => expect(screen.getByText('立即下单')).toBeInTheDocument());
    expect(screen.queryByText('还需 1 件主品，可按 ¥50 加购')).not.toBeInTheDocument();
    expect(screen.queryByText('加购价 ¥50')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('补足主品'));
    fireEvent.click(await screen.findByRole('button', { name: '选择换购商品' }));
    expect(await screen.findByText('加购价 ¥50')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '加入购物车' }));
    expect(await screen.findByText('加购价 ¥50.00')).toBeInTheDocument();
    expect(screen.getByText('¥650.00')).toBeInTheDocument();
    const rows = JSON.parse(screen.getByTestId('cart-data').textContent!);
    expect(rows[1].product.displayPrice.salePrice).toBe(300);
    expect(rows[1].addon.addonPrice).toBe(50);
    fireEvent.click(screen.getByText('连续加购'));
    expect(JSON.parse(screen.getByTestId('cart-data').textContent!)[1].quantity).toBe(1);
    fireEvent.click(screen.getByText('减少主品'));
    const warning = (await screen.findAllByRole('alert')).find((alert) => alert.textContent?.includes('还差 1 件活动主品'));
    expect(warning?.closest('section')).toHaveAttribute('aria-label', '优惠加购');
    expect(warning).toHaveTextContent('按 ¥50 享受加购优惠');
    expect(warning).toHaveTextContent('当前按原价结算');
    expect(warning).not.toHaveTextContent('如暂不凑单，移除加购商品即可下单');
    expect(warning).not.toHaveTextContent('或移除加购商品后下单');
    expect(screen.queryByText(/活动条件不满足，请补足主品或移除加购商品/)).not.toBeInTheDocument();
    const orderPanel = screen.getByRole('heading', { name: '订单操作' }).parentElement!;
    expect(within(orderPanel).queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(within(orderPanel).getByRole('button', { name: '立即下单' })).toBeEnabled());
    fireEvent.click(screen.getByText('移除加购'));
    await waitFor(() => expect(screen.getByRole('button', { name: '立即下单' })).toBeEnabled());
  });

  it('服务端资格显示缺口，规则名称已有价格时不重复显示', () => {
    const view = { ruleId: sampleRule.id, name: '合成活动 ¥4586', lifecycle: 'active', status: 'not-qualified',
      canChooseAddon: false, issues: [], benefit: { amount: 4586 },
      qualification: { currentQuantity: 3, thresholdQuantity: 5, remainingQuantity: 2 } };
    const preview = { loading: false, evals: [], issues: [], qualifications: [view] };
    const rendered = render(<CartPromotionPanel items={[cartRows()[1]]} preview={preview as never} />);
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent('「合成活动 ¥4586」还差 2 件活动主品，补足后即可享受加购优惠；当前按原价结算。');
    expect(warning.textContent?.match(/¥4586/g)).toHaveLength(1);
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview, qualifications: [{ ...view,
      name: '合成活动', benefit: { amount: 50 }, qualification: { currentQuantity: 3, thresholdQuantity: 5 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」还差 2 件活动主品，补足后即可按 ¥50 享受加购优惠');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview, qualifications: [{ ...view,
      name: '合成活动', qualification: { thresholdQuantity: 5 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 5 件活动主品');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview, qualifications: [{ ...view,
      name: '合成活动', benefit: { amount: 50 }, qualification: { remainingQuantity: 0 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」暂未达到活动门槛，补足活动主品后即可按 ¥50 享受加购优惠；当前按原价结算。');
  });

  it('服务端普通加购不足门槛可原价下单，异常和选项包仍阻止下单', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(cartRows()));
    const qualification: AddonQualification = { ruleId: sampleRule.id, name: '合成活动', type: 'addon', lifecycle: 'active', status: 'not-qualified',
      canChooseAddon: false, issues: [], benefit: { kind: 'fixed_unit_price', amount: 50, currency: 'CNY' },
      qualification: { currentQuantity: 5, thresholdQuantity: 6, remainingQuantity: 1, progressPercent: 83, quota: 0, selectedQuantity: 1, remainingQuota: 0 },
      qualifyingLines: [], selectedAddons: [], selectionAvailability: 'unknown', options: [] };
    const makePreview = (view: AddonQualification, extra: Partial<CartPromotionPreview> = {}): CartPromotionPreview => ({
      loading: false, viewKey: 'synthetic-quote', evals: [], issues: [], adjustments: [], discountTotal: 0,
      lineDiscounts: {}, linePromotionLabels: {}, retry: vi.fn(), serverLineTotals: [500, 300],
      serverLineBands: [[{ quantity: 5, unitPrice: 100 }], [{ quantity: 1, unitPrice: 300 }]], serverTotal: 800,
      qualifications: [view], ...extra,
    });
    let preview = makePreview(qualification);
    vi.spyOn(promotionPreviewModule, 'usePromotionPreview').mockImplementation(() => preview);
    const rendered = render(<CartProvider><CartPage /><Driver /></CartProvider>);
    const order = (await screen.findByRole('heading', { name: '订单操作' })).parentElement!;
    const orderButton = () => within(order).getByRole('button', { name: '立即下单' });
    const panel = () => screen.getByRole('region', { name: '优惠加购' });
    await waitFor(() => expect(orderButton()).toBeEnabled());
    const warning = within(panel()).getByRole('alert');
    expect(warning).toHaveTextContent('「合成活动」还差 1 件活动主品，补足后即可按 ¥50 享受加购优惠；当前按原价结算。');
    expect(warning).not.toHaveTextContent('移除加购商品即可下单');
    expect(warning).not.toHaveTextContent('移除加购商品后下单');
    expect(within(order).queryByRole('alert')).not.toBeInTheDocument();

    const show = (next: CartPromotionPreview) => { preview = next; rendered.rerender(<CartProvider><CartPage /><Driver /></CartProvider>); };
    show(makePreview({ ...qualification, lifecycle: 'expired', status: 'expired' }));
    expect(orderButton()).toBeDisabled();
    show(makePreview({ ...qualification, lifecycle: 'disabled', status: 'unavailable' }));
    expect(orderButton()).toBeDisabled();
    show(makePreview({ ...qualification, status: 'invalid-selection', issues: [{ ruleId: sampleRule.id, message: '商品不符合活动' }] }));
    expect(orderButton()).toBeDisabled();
    show(makePreview({ ...qualification, issues: [{ ruleId: sampleRule.id, message: '资格待核对' }] }));
    expect(orderButton()).toBeDisabled();
    expect(within(panel()).getByText(/还差 1 件活动主品/)).not.toHaveTextContent('当前按原价结算');
    show(makePreview({ ...qualification, options: [{ catalogNumber: 'SYNTHETIC-PACK', price: 50, quantity: 1 }] }));
    expect(orderButton()).toBeDisabled();
    expect(within(panel()).getByRole('alert')).not.toHaveTextContent('当前按原价结算');
    show(makePreview(qualification, { issues: [{ ruleId: 'load', message: '合成核价错误' }] }));
    expect(orderButton()).toBeDisabled();
    show(makePreview(qualification, { viewKey: undefined }));
    expect(orderButton()).toBeDisabled();
    show(makePreview(qualification, { loading: true }));
    expect(within(order).getByRole('button', { name: '核价中…' })).toBeDisabled();

    // Older trusted responses can omit options; reducing the add-on must still work.
    show(makePreview({ ...qualification, options: undefined } as unknown as AddonQualification));
    expect(orderButton()).toBeEnabled();
    const row = screen.getByText('Sample add-on item').parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: '减少数量' }));
    expect(JSON.parse(screen.getByTestId('cart-data').textContent!)).toHaveLength(1);
  });

  it('旧版普通加购不足门槛可下单，赠品、选项型和失效活动仍阻止下单', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(cartRows()));
    const addon = { rule: sampleRule, active: true, triggered: false, details: { mainCount: 5, shortfall: 1 }, summary: '', adjustments: [] };
    let preview: CartPromotionPreview = { loading: false, viewKey: 'legacy-quote', evals: [addon], issues: [], adjustments: [],
      discountTotal: 0, lineDiscounts: {}, linePromotionLabels: {}, retry: vi.fn() };
    vi.spyOn(promotionPreviewModule, 'usePromotionPreview').mockImplementation(() => preview);
    const rendered = render(<CartProvider><CartPage /></CartProvider>);
    const order = (await screen.findByRole('heading', { name: '订单操作' })).parentElement!;
    const orderButton = () => within(order).getByRole('button', { name: '立即下单' });
    const warning = () => within(screen.getByRole('region', { name: '优惠加购' })).getByRole('alert');
    await waitFor(() => expect(orderButton()).toBeEnabled());
    expect(warning()).toHaveTextContent('当前按原价结算');
    const show = (next: CartPromotionPreview) => { preview = next; rendered.rerender(<CartProvider><CartPage /></CartProvider>); };
    show({ ...preview, evals: [{ ...addon, rule: { ...sampleRule, sharedQuotaMode: 'selection' } }] });
    expect(orderButton()).toBeDisabled();
    expect(warning()).not.toHaveTextContent('当前按原价结算');
    show({ ...preview, evals: [{ ...addon, rule: { ...sampleRule, addonOptions: [{ catalogNumber: 'SYNTHETIC-PACK', price: 50, quantity: 1 }] } }] });
    expect(orderButton()).toBeDisabled();
    expect(warning()).not.toHaveTextContent('当前按原价结算');
    show({ ...preview, evals: [{ ...addon, rule: { ...sampleRule, type: 'gift', giftTerms: ['SAMPLE-ADDON'] } }] });
    expect(orderButton()).toBeDisabled();
    expect(warning()).toHaveTextContent('补足后即可免费领取赠品。');
    expect(warning()).not.toHaveTextContent('当前按原价结算');
    show({ ...preview, evals: [{ ...addon, active: false }] });
    expect(orderButton()).toBeDisabled();
    expect(warning()).not.toHaveTextContent('当前按原价结算');
  });

  it.each([
    ['主品品牌不符', true, false],
    ['同品牌主品', false, false],
    ['额外无关商品', false, true],
  ])('旧版真实计算检查%s', async (_label, wrongBrand, addUnrelated) => {
    const rows = cartRows();
    if (wrongBrand) rows[0] = { ...rows[0], product: { ...rows[0].product, brand: 'Other Synthetic Brand' } };
    if (addUnrelated) rows.push({ product: { id: 'unrelated', name: 'Unrelated synthetic item', brand: 'Other Synthetic Brand',
      catalogNumber: 'UNRELATED-1', price: 20, inStock: true }, quantity: 1 });
    const lines = toCartLines(rows);
    const computation = computePromoAdjustments(lines);
    expect(computation.issues).toEqual([]);
    expect(hasMisbrandedEligibleAddonMain(lines, computation.evals)).toBe(wrongBrand);
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    render(<CartProvider><CartPage /></CartProvider>);
    const order = (await screen.findByRole('heading', { name: '订单操作' })).parentElement!;
    const button = await within(order).findByRole('button', { name: '立即下单' });
    if (wrongBrand) {
      await waitFor(() => expect(button).toBeDisabled());
      expect(screen.getByText('换购商品不符合活动范围，请刷新购物车后再试')).toBeInTheDocument();
      expect(screen.queryByText(/当前按原价结算/)).not.toBeInTheDocument();
    } else {
      await waitFor(() => expect(button).toBeEnabled());
      expect(screen.getByText(/当前按原价结算/)).toBeInTheDocument();
      expect(screen.queryByText('换购商品不符合活动范围，请刷新购物车后再试')).not.toBeInTheDocument();
    }
  });

  it('旧报价保留展示时，重新核价中或失败不承诺按原价结算', async () => {
    const rows = cartRows();
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    const resolved: CartPromotionPreview = { ...computePromoAdjustments(toCartLines(rows)), loading: false, viewKey: 'synthetic-resolved', retry: vi.fn() };
    let preview = resolved;
    vi.spyOn(promotionPreviewModule, 'usePromotionPreview').mockImplementation(() => preview);
    const rendered = render(<CartProvider><CartPage /></CartProvider>);
    const order = (await screen.findByRole('heading', { name: '订单操作' })).parentElement!;
    await waitFor(() => expect(within(order).getByRole('button', { name: '立即下单' })).toBeEnabled());
    expect(screen.getByText(/当前按原价结算/)).toBeInTheDocument();
    preview = { ...resolved, loading: true };
    rendered.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(within(order).getByRole('button', { name: '核价中…' })).toBeDisabled();
    expect(screen.getByText(/还差 1 件活动主品/)).toBeInTheDocument();
    expect(screen.queryByText(/当前按原价结算/)).not.toBeInTheDocument();
    preview = { ...resolved, viewKey: undefined, issues: [{ ruleId: 'load', message: '合成核价失败' }] };
    rendered.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(within(order).getByRole('button', { name: '立即下单' })).toBeDisabled();
    expect(screen.getByText(/还差 1 件活动主品/)).toBeInTheDocument();
    expect(screen.queryByText(/当前按原价结算/)).not.toBeInTheDocument();
  });

  it.each([
    ['已知 selection 无选项', selectionOnlyRule, true],
    ['已知选项规则但服务端未列出选项', selectionRule, true],
    ['本地未知的普通服务端规则', { id: 'server-only-synthetic', name: 'Server-only synthetic', addonPrice: 50 }, false],
  ] as const)('%s 不足门槛时使用正确的下单判断', async (_name, rule, blocked) => {
    const rows = cartRows();
    rows[1] = { ...rows[1], addon: { ruleId: rule.id, addonPrice: rule.addonPrice } };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    const qualification: AddonQualification = { ruleId: rule.id, name: rule.name, type: 'addon',
      lifecycle: 'active', status: 'not-qualified', canChooseAddon: false, issues: [],
      benefit: { kind: 'fixed_unit_price', amount: rule.addonPrice, currency: 'CNY' },
      qualification: { currentQuantity: 5, thresholdQuantity: 6, remainingQuantity: 1, progressPercent: 83, quota: 0, selectedQuantity: 1, remainingQuota: 0 },
      qualifyingLines: [], selectedAddons: [], selectionAvailability: 'unknown', options: [] };
    vi.spyOn(promotionPreviewModule, 'usePromotionPreview').mockReturnValue({ loading: false, viewKey: 'synthetic-selection',
      evals: [], issues: [], adjustments: [], discountTotal: 0, lineDiscounts: {}, linePromotionLabels: {}, retry: vi.fn(),
      serverLineTotals: [500, 300], serverLineBands: [[{ quantity: 5, unitPrice: 100 }], [{ quantity: 1, unitPrice: 300 }]],
      serverTotal: 800, qualifications: [qualification] });
    render(<CartProvider><CartPage /></CartProvider>);
    const order = (await screen.findByRole('heading', { name: '订单操作' })).parentElement!;
    if (blocked) expect(within(order).getByRole('button', { name: '立即下单' })).toBeDisabled();
    else expect(within(order).getByRole('button', { name: '立即下单' })).toBeEnabled();
    const warning = within(screen.getByRole('region', { name: '优惠加购' })).getByRole('alert');
    expect(warning).toHaveTextContent('还差 1 件活动主品');
    if (blocked) expect(warning).not.toHaveTextContent('当前按原价结算');
    else expect(warning).toHaveTextContent('当前按原价结算');
  });

  it('活动结束优先于不可用，未开启单独提示，失效选择只展示去重的问题', () => {
    const view = { ruleId: sampleRule.id, name: '合成活动', lifecycle: 'expired', status: 'unavailable',
      canChooseAddon: false, issues: [], benefit: { amount: 50 }, qualification: null };
    const preview = { loading: false, evals: [], issues: [], qualifications: [view] };
    const rendered = render(<CartPromotionPanel items={[cartRows()[1]]} preview={preview as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」活动已结束，请移除该加购商品后再下单。');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview, qualifications: [{ ...view, lifecycle: 'disabled' }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」活动暂未开启，请移除该加购商品后再下单。');
    const issue = { ruleId: sampleRule.id, message: '商品未参加活动，请移除后重新选择' };
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview, issues: [issue],
      qualifications: [{ ...view, lifecycle: 'active', status: 'invalid-selection', issues: [{ ...issue, message: `「合成活动」${issue.message}` }] }] } as never} />);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('「合成活动」商品未参加活动，请移除后重新选择');
    rendered.rerender(<CartPromotionPanel items={[cartRows()[1]]} preview={{ ...preview,
      qualifications: [{ ...view, lifecycle: 'active', status: 'invalid-selection' }] } as never} />);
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
      `「合成活动」${lifecycleText}，请移除该加购商品后再下单。`, '「合成活动」库存待确认',
    ]);
    // The top-level issue must also be replaced when it is absent from the view.
    rendered.rerender(<CartPromotionPanel items={rows} preview={{ ...preview,
      qualifications: [{ ...projected, issues: [] }] } as never} />);
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      `「合成活动」${lifecycleText}，请移除该加购商品后再下单。`, '「合成活动」库存待确认',
    ]);
    // The same issue is still meaningful when the activity is active.
    rendered.rerender(<CartPromotionPanel items={rows} preview={{ ...preview, issues: [],
      qualifications: [{ ...projected, lifecycle: 'active', status: 'invalid-selection', issues: [generic] }] } as never} />);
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
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, rule: giftRule,
      details: { mainCount: 4 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 2 件活动主品');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, rule: giftRule,
      details: { shortfall: 1, mainCount: 0 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('还差 1 件活动主品，补足后即可免费领取赠品。');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, rule: giftRule,
      details: { shortfall: 0, mainCount: 0 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('暂未达到活动门槛，补足活动主品后即可免费领取赠品。');
    rendered.rerender(<CartPromotionPanel items={[item]} preview={{ ...preview, evals: [{ ...entry, triggered: true,
      details: { usedQuota: 2, quota: 1 } }] } as never} />);
    expect(screen.getByRole('alert')).toHaveTextContent('「Synthetic add-on offer」已超出可享优惠额度，超出部分将按原价计算。');
  });

  it('真实购物车与弹层共用单次核价，关闭时不请求', async () => {
    const rows = [{ product: { id: 'dedupe-unique', catalogNumber: 'DEDUPE', brand: 'Sample', name: 'Dedupe', price: 10, inStock: true }, quantity: 1 }];
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    const quoteRequests = vi.fn(async () => new Response(JSON.stringify({ enabled: true, unified: true,
      lineTotals: [1000], lineBands: [[{ quantity: 1, unitPriceCents: 1000 }]], ordinaryLineTotals: [1000], total: 1000, statuses: [] })));
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, options?: RequestInit) =>
      url === '/api/promotions/cart' && options?.method === 'POST'
        ? quoteRequests()
        : new Response(null, { status: 204 }));
    const view = render(<CartProvider><CartPopover /></CartProvider>);
    await act(async () => {});
    expect(quoteRequests).toHaveBeenCalledTimes(0);
    view.rerender(<CartProvider><CartPopover /><CartPage /></CartProvider>);
    await waitFor(() => expect(quoteRequests).toHaveBeenCalledTimes(1));
    await screen.findByText('Dedupe');
    expect(screen.queryByRole('heading', { name: /常规购买/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));
    await waitFor(() => expect(screen.getAllByText('Dedupe').length).toBeGreaterThan(1));
    expect(quoteRequests).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));
    await act(async () => {});
    expect(quoteRequests).toHaveBeenCalledTimes(1);
  });

  it('共享额度两条规则默认折叠，展开只请求一次并支持失败重试', async () => {
    const main = { product: { id: 'shared-main', catalogNumber: 'MAIN', brand: 'Sample', name: 'Main', price: 100, inStock: true }, quantity: 1 };
    const qualification = (ruleId: string) => ({ ruleId, name: ruleId, sharedQuotaGroup: 'shared', canChooseAddon: true,
      status: 'qualified', lifecycle: 'active', issues: [], qualification: { currentQuantity: 1, selectedQuantity: 0, remainingQuota: 1 }, benefit: { amount: 9 }, options: [] });
    const preview = { loading: false, viewKey: 'shared-unique', evals: [], issues: [], adjustments: [], discountTotal: 0,
      lineDiscounts: {}, linePromotionLabels: {}, retry: () => {}, qualifications: [qualification('one'), qualification('two')] };
    const requests = vi.fn().mockRejectedValueOnce(new Error('inventory unavailable')).mockResolvedValueOnce(new Response(JSON.stringify({ rules: [
      { ruleId: 'one', addonPrice: 9, products: [] }, { ruleId: 'two', addonPrice: 8, products: [] },
    ] })));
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

  it('等待服务端分类时不按客户端价格分为直接购买或询价', async () => {
    const rows = [
      { product: { id: 'p', catalogNumber: 'P', brand: 'Sample', name: 'Pending', price: 0, inStock: true }, quantity: 1 },
    ];
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    render(<CartProvider><CartPage /></CartProvider>);
    expect(await screen.findByRole('status')).toHaveTextContent('正在核对商品价格…');
    expect(screen.getByRole('region', { name: '商品价格核对' })).toBeInTheDocument();
    expect(screen.queryByText('Pending · 待确认')).not.toBeInTheDocument();
    expect(screen.queryByText('直接购买')).not.toBeInTheDocument();
    expect(screen.queryByText('询价产品')).not.toBeInTheDocument();
  });

  it('重新核价保留原节点与分组，移除和新增按商品键隔离，迟到结果不能覆盖', async () => {
    const one = { id: 'warm-one', catalogNumber: 'WARM-ONE', brand: 'Sample', name: 'Warm One', price: 10, inStock: true };
    const two = { id: 'warm-two', catalogNumber: 'WARM-TWO', brand: 'Sample', name: 'Warm Two', price: 20, inStock: true };
    const three = { id: 'warm-three', catalogNumber: 'WARM-THREE', brand: 'Sample', name: 'Warm Three', price: 30, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([
      { product: one, quantity: 1 }, { product: two, quantity: 1 },
      { isQuickOrder: true, quickId: 'quick-warm', name: 'Quick Warm', brand: 'Sample', catalogNumber: 'QW', quantity: 1, unit: '盒' },
    ]));
    const quote = (quantities: number[], prices: number[], grouped = true) => new Response(JSON.stringify({ enabled: true, unified: true,
      lineTotals: quantities.map((n, i) => n * prices[i]), lineBands: quantities.map((n, i) => [{ quantity: n, unitPriceCents: prices[i] }]),
      ordinaryLineTotals: quantities.map((n, i) => n * prices[i]), total: quantities.reduce((sum, n, i) => sum + n * prices[i], 0), statuses: [],
      linePromotions: quantities.map(() => grouped ? [{ id: 'warm-group', name: '合成活动', role: 'qualifier', savedCents: 0 }] : []),
      appliedGroups: grouped ? [{ id: 'warm-group', name: '合成活动', savedCents: 0, lineIndices: quantities.map((_, i) => i) }] : [],
    }));
    const pending: Array<(value: Response) => void> = [];
    let quoteCalls = 0;
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
      if (!String(input).includes('/api/promotions/cart')) return Promise.resolve(new Response('{}', { status: 200 }));
      if (++quoteCalls === 1) return Promise.resolve(quote([1, 1], [1000, 2000]));
      return new Promise<Response>((resolve) => { pending.push(resolve); });
    }));
    function WarmDriver() {
      const cart = useCart();
      return <div><button onClick={() => cart.addItem(three)}>新增合成商品</button><button onClick={() => cart.addItem(one)}>重新加入商品</button></div>;
    }
    render(<CartProvider><CartPage /><WarmDriver /></CartProvider>);
    const oneLink = await screen.findByText('Warm One');
    const row = oneLink.parentElement!.parentElement!;
    const group = row.closest('section')!;
    const order = screen.getByRole('heading', { name: '订单操作' }).parentElement!;
    expect(within(order).getByText('¥30.00')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: '增加数量' }));
    expect(screen.getByText('Warm One').parentElement!.parentElement).toBe(row);
    expect(row.closest('section')).toBe(group);
    expect(within(group).getByText(/3 件商品/)).toBeInTheDocument();
    expect(screen.getByText('正在重新计算优惠…')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: '减少数量' })).toBeDisabled();
    expect(within(row).getByRole('button', { name: '增加数量' })).toBeDisabled();
    for (const price of within(row).getAllByText('¥10.00')) {
      expect(price).toHaveClass('text-[var(--brand-color-text-secondary)]');
      expect(price.closest('.opacity-50')).toBeNull();
    }
    expect(within(order).getByText('计算中…')).toBeInTheDocument();
    expect(within(order).getByRole('button', { name: '核价中…' })).toBeDisabled();
    expect(within(order).getByRole('button', { name: '提交询价' })).toBeDisabled();
    expect(screen.getByText('Quick Warm')).toBeInTheDocument();
    await act(async () => pending.shift()!(quote([2, 1], [1000, 2000])));
    expect(within(order).getByText('¥40.00')).toBeInTheDocument();
    expect(within(row).getByText('¥10.00')).toHaveClass('text-[var(--brand-color-text-interactive)]');
    expect(within(order).getByRole('button', { name: '立即下单' })).toBeEnabled();
    fireEvent.click(within(row).getByRole('button', { name: '移除 Warm One' }));
    expect(screen.queryByText('Warm One')).not.toBeInTheDocument();
    expect(screen.getByText('Warm Two').parentElement!.parentElement).toHaveTextContent('¥20.00');
    fireEvent.click(screen.getByRole('button', { name: '新增合成商品' }));
    expect(screen.getByText('Warm Three · 等待核价')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Warm Three' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新加入商品' }));
    expect(screen.getByText('Warm One · 等待核价')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Warm One' })).not.toBeInTheDocument();
    await act(async () => pending.shift()!(quote([1], [2000])));
    await act(async () => pending.shift()!(quote([1, 1], [2000, 3000])));
    expect(screen.getByText('Warm Three · 等待核价')).toBeInTheDocument();
    expect(screen.getByText('Warm One · 等待核价')).toBeInTheDocument();
    await act(async () => pending.shift()!(quote([1, 1, 1], [2000, 3000, 1000])));
    expect(within(order).getByText('¥60.00')).toBeInTheDocument();
    expect(screen.getByText('Warm Three').parentElement!.parentElement).toHaveTextContent('¥30.00');
    expect(screen.getByText('Warm One').parentElement!.parentElement).toHaveTextContent('¥10.00');
  });

  it('重新核价时保留服务端判定的询价商品，不按客户端价格改分类', async () => {
    const rows = [
      { product: { id: 'unpriced-stay-p', catalogNumber: 'UNPRICED-STAY-P', brand: 'Sample', name: 'Priced Stay', price: 10, inStock: true }, quantity: 1 },
      { product: { id: 'unpriced-stay-q', catalogNumber: 'UNPRICED-STAY-Q', brand: 'Sample', name: 'Inquiry Stay', price: 999, inStock: true }, quantity: 1 },
    ];
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
      if (!String(input).includes('/api/promotions/cart')) return Promise.resolve(new Response('{}'));
      if (++calls > 1) return new Promise<Response>(() => {});
      return Promise.resolve(new Response(JSON.stringify({ enabled: true, unified: true, lineTotals: [1000, null],
        lineBands: [[{ quantity: 1, unitPriceCents: 1000 }], null], ordinaryLineTotals: [1000, null], total: 1000, statuses: [] })));
    }));
    render(<CartProvider><CartPage /></CartProvider>);
    const inquiry = await screen.findByText('Inquiry Stay');
    const inquiryCard = inquiry.closest<HTMLElement>('div.relative')!;
    const pricedRow = screen.getByText('Priced Stay').parentElement!.parentElement!;
    fireEvent.click(within(pricedRow).getByRole('button', { name: '增加数量' }));
    expect(screen.getByText('Inquiry Stay').closest('div.relative')).toBe(inquiryCard);
    expect(inquiryCard).toHaveTextContent('待报价');
    expect(inquiryCard).not.toHaveTextContent('¥999.00');
    expect(within(inquiryCard).getByRole('button', { name: '增加数量' })).toBeDisabled();
  });

  it('带问题的旧模式结果不能替换有效快照，清空后不保留报价', async () => {
    const item = { id: 'issue-snapshot', catalogNumber: 'ISSUE-SNAPSHOT', brand: 'Sample', name: 'Issue Snapshot', price: 10, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product: item, quantity: 1 }]));
    const retry = vi.fn();
    let preview: ReturnType<typeof promotionPreviewModule.usePromotionPreview> = { loading: false, viewKey: 'good', retry,
      evals: [], issues: [], adjustments: [], discountTotal: 0, lineDiscounts: {}, linePromotionLabels: {},
      serverLineTotals: [10], serverLineBands: [[{ quantity: 1, unitPrice: 10 }]], serverTotal: 10 };
    vi.spyOn(promotionPreviewModule, 'usePromotionPreview').mockImplementation(() => preview);
    function ResetDriver() {
      const cart = useCart();
      return <div><button onClick={cart.clearCart}>清空合成车</button><button onClick={() => cart.addItem(item)}>重新添加合成商品</button></div>;
    }
    const tree = <CartProvider><CartPage /><ResetDriver /></CartProvider>;
    const view = render(tree);
    await within(screen.getByRole('region', { name: '订单操作' })).findByText('¥10.00');
    preview = { ...preview, viewKey: 'bad', serverLineTotals: [90], serverLineBands: [[{ quantity: 1, unitPrice: 90 }]], serverTotal: 90,
      issues: [{ ruleId: 'synthetic', message: '合成资格错误' }] };
    view.rerender(<CartProvider><CartPage /><ResetDriver /></CartProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('合成资格错误');
    expect(screen.queryByText('¥90.00')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '立即下单' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    expect(retry).toHaveBeenCalledTimes(1);
    preview = { ...preview, loading: true, viewKey: undefined, issues: [] };
    view.rerender(<CartProvider><CartPage /><ResetDriver /></CartProvider>);
    expect(screen.getByText('正在重新计算优惠…')).toBeInTheDocument();
    expect(screen.queryByText('¥90.00')).not.toBeInTheDocument();
    expect(screen.getAllByText('¥10.00').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '清空合成车' }));
    fireEvent.click(screen.getByRole('button', { name: '重新添加合成商品' }));
    expect(screen.getByText('正在核对商品价格…')).toBeInTheDocument();
    expect(screen.queryByText('¥10.00')).not.toBeInTheDocument();
  });

  it('身份切换或错误立即清除旧展示，忽略旧身份迟到结果，并支持失败重试', async () => {
    const item = { id: 'identity-quote', catalogNumber: 'IDENTITY-QUOTE', brand: 'Sample', name: 'Identity Quote', price: 10, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product: item, quantity: 1 }]));
    const quote = (cents: number) => new Response(JSON.stringify({ enabled: true, unified: true, lineTotals: [cents],
      lineBands: [[{ quantity: 1, unitPriceCents: cents }]], ordinaryLineTotals: [cents], total: cents, statuses: [] }));
    const pending: Array<(value: Response) => void> = [];
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
      if (!String(input).includes('/api/promotions/cart')) return Promise.resolve(new Response('{}', { status: 200 }));
      if (++calls === 1) return Promise.resolve(quote(1000));
      return new Promise<Response>((resolve) => { pending.push(resolve); });
    }));
    const view = render(<CartProvider><CartPage /></CartProvider>);
    await within(screen.getByRole('region', { name: '订单操作' })).findByText('¥10.00');
    sessionState.value = { data: { user: { id: 'viewer-b' } }, status: 'authenticated' };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByText('正在核对商品价格…')).toBeInTheDocument();
    expect(screen.queryByText('¥10.00')).not.toBeInTheDocument();
    sessionState.value = { data: { user: {} }, status: 'authenticated' };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('无法确认登录身份');
    sessionState.value = { data: null, status: 'unauthenticated' };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByText('正在核对商品价格…')).toBeInTheDocument();
    await act(async () => pending.shift()!(quote(9999)));
    expect(screen.queryByText('¥99.99')).not.toBeInTheDocument();
    await act(async () => pending.shift()!(new Response(JSON.stringify({ error: '合成核价错误' }), { status: 503 })));
    expect(await screen.findByRole('alert')).toHaveTextContent('合成核价错误');
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    expect(screen.queryByText(/合成核价错误/)).not.toBeInTheDocument();
    expect(screen.getByText('正在核对商品价格…')).toBeInTheDocument();
    await act(async () => pending.shift()!(quote(1200)));
    expect(await screen.findByRole('button', { name: '立即下单' })).toBeEnabled();
    expect(within(screen.getByRole('region', { name: '订单操作' })).getByText('¥12.00')).toBeInTheDocument();
  });

  it('备选方案被拒后能恢复默认，重新核价完成前不允许下单', async () => {
    const item = { id: 'rejected-plan', catalogNumber: 'REJECTED-PLAN', brand: 'Sample', name: 'Rejected Plan Product', price: 10, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product: item, quantity: 1 }]));
    const plans = [{ id: 'other', label: '备选方案', promotionIds: [], promotionNames: ['合成备选'], totalCents: 900, savedCents: 100, excludedPromotionIds: ['omit-a'] }];
    const quote = (cents: number) => new Response(JSON.stringify({ enabled: true, unified: true, lineTotals: [cents],
      lineBands: [[{ quantity: 1, unitPriceCents: cents }]], ordinaryLineTotals: [cents], total: cents, statuses: [],
      linePromotions: [[]], appliedGroups: [], alternativePlans: plans }));
    const requests: unknown[] = [];
    let rejectAlternative!: (response: Response) => void;
    let resolveDefault!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).includes('/api/promotions/cart')) return Promise.resolve(new Response('{}'));
      requests.push(JSON.parse(String(init?.body)));
      if (requests.length === 1) return Promise.resolve(quote(1000));
      if (requests.length === 2) return new Promise<Response>((resolve) => { rejectAlternative = resolve; });
      if (requests.length === 3) return new Promise<Response>((resolve) => { resolveDefault = resolve; });
      throw new Error('unexpected quote request');
    }));
    function PageSwitch() {
      const [visible, setVisible] = useState(true);
      const { setPromotionPreference } = useCart();
      return <>
        <button onClick={() => setVisible((current) => !current)}>切换页面</button>
        <button onClick={() => setPromotionPreference(null)}>重复默认</button>
        <button onClick={() => setPromotionPreference({ excludedPromotionIds: ['omit-a'] })}>重复方案</button>
        {visible && <CartPage />}
      </>;
    }
    render(<CartProvider><CartPopover /><PageSwitch /></CartProvider>);
    await screen.findByRole('button', { name: '立即下单' });
    expect(requests).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));
    fireEvent.click(screen.getByRole('button', { name: '重复默认' }));
    fireEvent.click(screen.getByRole('button', { name: '切换页面' }));
    fireEvent.click(screen.getByRole('button', { name: '切换页面' }));
    expect(requests).toHaveLength(1);
    fireEvent.change(screen.getByRole('combobox', { name: '切换其他方案' }), { target: { value: JSON.stringify(['omit-a']) } });
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ promotionPreference: { excludedPromotionIds: ['omit-a'] } });
    expect(screen.getByRole('button', { name: '恢复默认方案' })).toBeDisabled();
    await act(async () => rejectAlternative(new Response(JSON.stringify({ error: '合成备选方案被拒绝' }), { status: 409 })));
    const status = screen.getByRole('region', { name: '商品价格核对' });
    expect(within(status).getByRole('alert')).toHaveTextContent('合成备选方案被拒绝');
    expect(screen.getByRole('button', { name: '立即下单' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重复方案' }));
    fireEvent.click(screen.getByRole('button', { name: '切换页面' }));
    fireEvent.click(screen.getByRole('button', { name: '切换页面' }));
    expect(requests).toHaveLength(2);
    const restore = screen.getByRole('button', { name: '恢复默认方案' });
    expect(restore).toBeEnabled();
    fireEvent.click(restore);
    expect(requests).toHaveLength(3);
    expect(Array.isArray(requests[2])).toBe(true);
    expect(JSON.stringify(requests[2])).not.toContain('omit-a');
    expect(screen.getByText('正在核对商品价格…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '立即下单' })).not.toBeInTheDocument();
    expect(screen.queryByText('合成备选方案被拒绝，请刷新后重试')).not.toBeInTheDocument();
    await act(async () => resolveDefault(quote(1200)));
    const order = screen.getByRole('heading', { name: '订单操作' }).parentElement!;
    expect(within(order).getByText('¥12.00')).toBeInTheDocument();
    expect(within(order).getByRole('button', { name: '立即下单' })).toBeEnabled();
    expect(requests).toHaveLength(3);
  });

  it('旧模式同步同键同数量商品时，沿用同一请求但刷新价格与询价分类', async () => {
    sessionState.value = { data: { user: { id: 'synthetic-cart-owner' } }, status: 'authenticated' };
    const product = { id: 'legacy-sync', catalogNumber: 'LEGACY-SYNC', brand: 'Sample', name: 'Legacy Sync', price: 10, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product, quantity: 1 }]));
    let syncedItems = [{ product: { ...product, price: 20 }, quantity: 1 }];
    let quoteCalls = 0;
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
      if (String(input).includes('/api/promotions/cart')) {
        quoteCalls += 1;
        return Promise.resolve(new Response(JSON.stringify({ enabled: false })));
      }
      if (String(input) === '/api/cart') return Promise.resolve(new Response(JSON.stringify({ items: syncedItems })));
      return Promise.resolve(new Response('{}'));
    }));
    function SyncDriver() {
      const cart = useCart();
      const productItems = cart.items.filter((item): item is ProductCartItem => !item.isQuickOrder);
      const preview = promotionPreviewModule.usePromotionPreview(productItems, cart.promotionViewerKey, {
        promotionPreference: cart.promotionPreference, viewerReady: cart.promotionIdentityReady,
        identityError: cart.promotionIdentityError, quoteGeneration: cart.promotionQuoteGeneration,
      });
      return <><button onClick={() => void cart.syncFromDb()}>同步合成购物车</button><output data-testid="legacy-view-key">{preview.viewKey}</output></>;
    }
    render(<CartProvider><CartPage /><SyncDriver /></CartProvider>);
    await within(screen.getByRole('region', { name: '订单操作' })).findByText('¥10.00');
    const originalKey = screen.getByTestId('legacy-view-key').textContent;
    expect(originalKey).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '同步合成购物车' }));
    await within(screen.getByRole('region', { name: '订单操作' })).findByText('¥20.00');
    expect(screen.getByTestId('legacy-view-key')).toHaveTextContent(originalKey!);
    expect(quoteCalls).toBe(1);
    expect(screen.getByRole('button', { name: '立即下单' })).toBeEnabled();
    syncedItems = [{ product: { ...product, price: 0 }, quantity: 1 }];
    fireEvent.click(screen.getByRole('button', { name: '同步合成购物车' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '立即下单' })).not.toBeInTheDocument());
    expect(screen.getByText('Legacy Sync').closest('div.relative')).toHaveTextContent('待报价');
    expect(screen.getByTestId('legacy-view-key')).toHaveTextContent(originalKey!);
    expect(quoteCalls).toBe(1);
  });

  it('旧模式活动过期时同一核价标识更新优惠，并在下一次加载时保留到期结果', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-01T00:00:00.000Z'));
    const product = { id: 'expiring-legacy', catalogNumber: 'EXPIRING-LEGACY-1', brand: 'Sample', name: 'Expiring Legacy', price: 100, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product, quantity: 1 }]));
    let quoteCalls = 0;
    vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
      if (!String(input).includes('/api/promotions/cart')) return Promise.resolve(new Response('{}'));
      if (++quoteCalls === 1) return Promise.resolve(new Response(JSON.stringify({ enabled: false })));
      return new Promise<Response>(() => {});
    }));
    function QuoteKey() {
      const cart = useCart();
      const rows = cart.items.filter((item): item is ProductCartItem => !item.isQuickOrder);
      const preview = promotionPreviewModule.usePromotionPreview(rows, cart.promotionViewerKey, {
        promotionPreference: cart.promotionPreference, viewerReady: cart.promotionIdentityReady,
        identityError: cart.promotionIdentityError, quoteGeneration: cart.promotionQuoteGeneration,
      });
      return <output data-testid="expiring-view-key">{preview.viewKey}</output>;
    }
    const view = render(<CartProvider><CartPage /><QuoteKey /></CartProvider>);
    await screen.findByText('活动价 ¥60.00');
    const initialKey = screen.getByTestId('expiring-view-key').textContent;
    const order = screen.getByRole('heading', { name: '订单操作' }).parentElement!;
    expect(within(order).getByText('¥60.00')).toBeInTheDocument();
    expect(within(order).getByText('活动优惠 −¥40.00')).toBeInTheDocument();
    expect(screen.getByText('限时合成活动')).toBeInTheDocument();
    view.rerender(<CartProvider><CartPage /><QuoteKey /></CartProvider>);
    expect(quoteCalls).toBe(1);
    vi.setSystemTime(new Date('2026-11-03T00:00:00.000Z'));
    view.rerender(<CartProvider><CartPage /><QuoteKey /></CartProvider>);
    expect(screen.getByTestId('expiring-view-key')).toHaveTextContent(initialKey!);
    expect(within(order).getByText('¥100.00')).toBeInTheDocument();
    expect(within(order).queryByText(/活动优惠/)).not.toBeInTheDocument();
    expect(screen.queryByText('活动价 ¥60.00')).not.toBeInTheDocument();
    expect(screen.queryByText('限时合成活动')).not.toBeInTheDocument();
    expect(quoteCalls).toBe(1);
    const row = screen.getByText('Expiring Legacy').parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: '增加数量' }));
    expect(screen.getByText('正在重新计算优惠…')).toBeInTheDocument();
    expect(within(row).getAllByText('¥100.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('活动价 ¥60.00')).not.toBeInTheDocument();
    expect(within(order).getByRole('button', { name: '核价中…' })).toBeDisabled();
    expect(quoteCalls).toBe(2);
  });

  it('同一标识下更新完整结果，并在加载期间保留最新分组与资格', async () => {
    const product = { id: 'display-complete', catalogNumber: 'DISPLAY-COMPLETE', brand: 'Sample', name: 'Display Complete', price: 10, inStock: true };
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product, quantity: 1 }]));
    let preview: ReturnType<typeof promotionPreviewModule.usePromotionPreview> = { loading: false, viewKey: 'same-view', retry: vi.fn(),
      evals: [], issues: [], adjustments: [], discountTotal: 0, lineDiscounts: {}, linePromotionLabels: {},
      serverLineTotals: [10], serverLineBands: [[{ quantity: 1, unitPrice: 10 }]], serverTotal: 10,
      linePromotions: [[]], appliedGroups: [], statuses: [], qualifications: [] };
    vi.spyOn(promotionPreviewModule, 'usePromotionPreview').mockImplementation(() => preview);
    const panelSpy = vi.spyOn(promotionPanelModule, 'default');
    const view = render(<CartProvider><CartPage /></CartProvider>);
    await within(screen.getByRole('region', { name: '订单操作' })).findByText('¥10.00');
    const updatedStatuses = [{ id: 'status', name: '更新状态', version: 1, qualified: true, groups: [], discountedQuantity: 1, discountCents: 0, message: '更新状态' }];
    preview = { ...preview, statuses: updatedStatuses };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    preview = { ...preview, loading: true, viewKey: undefined };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(panelSpy.mock.calls.at(-1)?.[0].preview?.statuses).toEqual(updatedStatuses);
    preview = { ...preview, loading: false, viewKey: 'same-view', qualifications: [{ ruleId: 'selection-rule', name: '更新的资格', type: 'addon', canChooseAddon: true, status: 'qualified', lifecycle: 'active', issues: [],
      qualifyingLines: [], selectedAddons: [], selectionAvailability: 'unknown',
      qualification: { currentQuantity: 1, thresholdQuantity: 1, remainingQuantity: 0, progressPercent: 100, quota: 1, selectedQuantity: 0, remainingQuota: 1 },
      benefit: { kind: 'fixed_unit_price', amount: 9, currency: 'CNY' }, options: [] }] };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByText('更新的资格')).toBeInTheDocument();
    preview = { ...preview, loading: true, viewKey: undefined };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByText('更新的资格')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '选择换购商品' })).toBeDisabled();
    preview = { ...preview, loading: false, viewKey: 'same-view', serverLineTotals: [8], serverLineBands: [[{ quantity: 1, unitPrice: 8 }]],
      serverTotal: 8, discountTotal: 2, lineDiscounts: { '0': 2 }, linePromotionLabels: { '0': ['更新标签'] },
      linePromotions: [[{ id: 'updated-group', name: '更新分组', role: 'benefit', savedCents: 200 }]],
      appliedGroups: [{ id: 'updated-group', name: '更新分组', savedCents: 200, lineIndices: [0] }] };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByRole('heading', { name: /更新分组/ })).toBeInTheDocument();
    expect(screen.getByText('更新标签')).toBeInTheDocument();
    expect(screen.getByText('活动价 ¥8.00')).toBeInTheDocument();
    preview = { ...preview, loading: true, viewKey: undefined };
    view.rerender(<CartProvider><CartPage /></CartProvider>);
    expect(screen.getByRole('heading', { name: /更新分组/ })).toBeInTheDocument();
    expect(screen.getByText('更新标签')).toBeInTheDocument();
    expect(screen.getByText('活动价 ¥8.00')).toBeInTheDocument();
    expect(screen.getByText('更新的资格')).toBeInTheDocument();
  });

  it('统一模式按服务器覆盖结果展示无普通价商品，未覆盖商品仍询价', async () => {
    const rows = [
      { product: { id: 'p', catalogNumber: 'P', brand: 'Sample', name: 'Covered', price: 0, inStock: true }, quantity: 1 },
      { product: { id: 'q', catalogNumber: 'Q', brand: 'Sample', name: 'Inquiry', price: 0, inStock: true }, quantity: 1 },
    ];
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: true, unified: true,
      lineTotals: [5500, null], lineBands: [[{ quantity: 1, unitPriceCents: 5500 }], null],
      ordinaryLineTotals: [null, null], total: 5500, statuses: [] }), { status: 200 })));
    render(<CartProvider><CartPage /></CartProvider>);
    await waitFor(() => {
      expect(screen.getByText('Covered')).toBeInTheDocument();
      expect(screen.getAllByText('¥55.00').length).toBeGreaterThan(0);
      expect(screen.getByText('Inquiry')).toBeInTheDocument();
      expect(screen.getAllByText('询价产品').length).toBeGreaterThan(0);
    });
  });

  it('顶部购物车使用服务器覆盖价格，不按客户端零价判询价', async () => {
    const rows = [{ product: { id: 'p', catalogNumber: 'P', brand: 'Sample', name: 'Covered', price: 0, inStock: true }, quantity: 1 }];
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(rows));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: true, unified: true,
      lineTotals: [5500], lineBands: [[{ quantity: 1, unitPriceCents: 5500 }]],
      ordinaryLineTotals: [null], total: 5500, statuses: [] }), { status: 200 })));
    render(<CartProvider><CartPopover /></CartProvider>);
    fireEvent.click(screen.getByRole('button', { name: '购物车' }));
    await waitFor(() => expect(screen.getByText('¥55.00')).toBeInTheDocument());
    expect(screen.queryByText('待报价')).not.toBeInTheDocument();
  });

  it('按服务端资格选择变体包，按包数量加入且保存选择意图', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product: { id: 'm', catalogNumber: 'MAIN', brand: 'Sample', name: 'Main', price: 0, inStock: true }, quantity: 1 }]));
    const option = { id: 'p', variantId: 'v', catalogNumber: 'OPT-V', brand: 'Sample', name: 'Option', spec: 'S', inStock: true,
      addonOption: { catalogNumber: 'OPT-V', price: 30, quantity: 2 }, displayPrice: { salePrice: 50, hasPrice: true, isPromo: false, showGuestDiscount: false } };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('addon-products')) return new Response(JSON.stringify({ products: [option] }), { status: 200 });
      const items = JSON.parse(String(init?.body ?? '[]')) as Array<unknown>; const selected = items.length > 1;
      return new Response(JSON.stringify({ enabled: true, unified: true, lineTotals: selected ? [5500, 3000] : [5500],
        lineBands: selected ? [[{ quantity: 1, unitPriceCents: 5500 }], [{ quantity: 2, unitPriceCents: 1500 }]] : [[{ quantity: 1, unitPriceCents: 5500 }]],
        ordinaryLineTotals: selected ? [null, 10000] : [null], total: selected ? 8500 : 5500, statuses: [],
        qualifications: [{ ruleId: 'selection-rule', name: 'Selection', canChooseAddon: !selected, status: selected ? 'limit-reached' : 'qualified',
          lifecycle: 'active', issues: [], qualification: { currentQuantity: 1, selectedQuantity: selected ? 1 : 0, remainingQuota: selected ? 0 : 1 },
          benefit: { kind: 'fixed_unit_price', amount: 9, currency: 'CNY' }, options: [{ catalogNumber: 'OPT-V', price: 30, quantity: 2 }] }] }), { status: 200 });
    }));
    render(<CartProvider><CartPage /><Driver /></CartProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '选择换购商品' }));
    fireEvent.click(await screen.findByRole('button', { name: '加入购物车' }));
    await waitFor(() => {
      const rows = JSON.parse(screen.getByTestId('cart-data').textContent!);
      expect(rows[1]).toMatchObject({ quantity: 2, product: { id: 'p', variantId: 'v', catalogNumber: 'OPT-V' }, addon: { ruleId: 'selection-rule', addonPrice: 30 } });
    });
    const row = screen.getByText('Option').parentElement!.parentElement!;
    expect(within(row).getByRole('button', { name: '增加数量' })).toBeDisabled();
    fireEvent.click(within(row).getByRole('button', { name: '减少数量' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('cart-data').textContent!)).toHaveLength(1));
  });

  it('旧模式也按选项包价和包数量添加、增减', async () => {
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify([{ product: { id: 'm', catalogNumber: 'MAIN', brand: 'Sample', name: 'Main', price: 100, inStock: true }, quantity: 2 }]));
    const option = { id: 'p', variantId: 'v', catalogNumber: 'OPT-V', brand: 'Sample', name: 'Option', spec: 'S', inStock: true,
      addonOption: { catalogNumber: 'OPT-V', price: 30, quantity: 2 }, displayPrice: { salePrice: 50, hasPrice: true, isPromo: false, showGuestDiscount: false } };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify(String(input).includes('addon-products')
      ? { products: [option] } : { enabled: false }), { status: 200 })));
    render(<CartProvider><CartPage /><Driver /></CartProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '选择换购商品' }));
    fireEvent.click(await screen.findByRole('button', { name: '加入购物车' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('cart-data').textContent!)[1]).toMatchObject({ quantity: 2, addon: { addonPrice: 30 } }));
    let row = screen.getByText('Option').parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: '增加数量' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('cart-data').textContent!)[1].quantity).toBe(4));
    row = (await screen.findByText('Option')).parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: '减少数量' }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId('cart-data').textContent!)[1].quantity).toBe(2));
  });

  it('资格视图切换后忽略旧的选品响应', async () => {
    const main = { product: { id: 'm', catalogNumber: 'MAIN', brand: 'Sample', name: 'Main', price: 100, inStock: true }, quantity: 1 };
    let firstResolve!: (value: Response) => void; let secondResolve!: (value: Response) => void;
    const first = new Promise<Response>((resolve) => { firstResolve = resolve; });
    const second = new Promise<Response>((resolve) => { secondResolve = resolve; });
    let addonCalls = 0;
    const requests = vi.fn((input: string | URL | Request) => String(input).includes('addon-products')
      ? (++addonCalls === 1 ? first : second) : Promise.resolve(new Response('{}', { status: 200 })));
    vi.stubGlobal('fetch', requests);
    const makePreview = (viewKey: string) => ({ loading: false, viewKey, evals: [], issues: [], adjustments: [], discountTotal: 0,
      lineDiscounts: {}, linePromotionLabels: {}, retry: () => {}, statuses: [], serverLineTotals: [100],
      qualifications: [{ ruleId: 'selection-rule', name: 'Selection', canChooseAddon: true, status: 'qualified',
        qualification: { currentQuantity: 1, selectedQuantity: 0, remainingQuota: 1 }, benefit: { amount: 9 }, options: [] }] });
    const view = render(<CartProvider><CartPromotionPanel items={[main]} preview={makePreview('first') as never} /></CartProvider>);
    expect(addonCalls).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '选择换购商品' }));
    await waitFor(() => expect(addonCalls).toBe(1));
    view.rerender(<CartProvider><CartPromotionPanel items={[main]} preview={makePreview('second') as never} /></CartProvider>);
    fireEvent.click(screen.getByRole('button', { name: '选择换购商品' }));
    await waitFor(() => expect(addonCalls).toBe(2));
    const product = (name: string) => ({ id: name, catalogNumber: 'OPT-V', brand: 'Sample', name, inStock: true,
      addonOption: { catalogNumber: 'OPT-V', price: 30, quantity: 2 } });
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

  it('加载失败显示重试入口', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('network'));
    localStorage.setItem('libereal_guest_cart_v2', JSON.stringify(cartRows(6).slice(0, 1)));
    render(<CartProvider><CartPage /></CartProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '重新加载' }));
    fireEvent.click(await screen.findByRole('button', { name: '选择换购商品' }));
    expect(await screen.findByText('加购价 ¥50')).toBeInTheDocument();
  });
});
