import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PointsPage from '@/app/account/points/page';
import OrderPage from '@/app/order/page';
import ProductDetailClient from '@/app/products/[id]/ProductDetailClient';
import PointsHistoryTable from '@/components/points/PointsHistoryTable';
import PointsTopupSection from '@/components/points/PointsTopupSection';
import { OrderDetailDrawer } from '@/components/admin/orders/OrderDetailDrawer';
import type { AdminOrderRecord } from '@/components/admin/orders/order-types';
import { computeStorefrontPointsBadge } from '@/lib/storefront-points-badge';
import { DEFAULT_PUBLIC_POINTS_TIER_POLICY, type PointsTierPolicy } from '@/lib/points-tier-engine';
import type { Product } from '@/types/Product';

const cart = vi.hoisted(() => ({
  items: [] as unknown[],
  syncFromDb: vi.fn(async () => {}),
  syncToDb: vi.fn(async () => {}),
  removeItem: vi.fn(),
  addItem: vi.fn(),
  isInCart: vi.fn(() => false),
}));
const routerPush = vi.hoisted(() => vi.fn());

vi.mock('@/context/CartContext', () => ({
  useCart: () => cart,
  getCartItemKey: (item: { product: { id: string; variantId?: string } }) =>
    item.product.variantId ? `${item.product.id}:${item.product.variantId}` : item.product.id,
  getProductCartKey: (product: { id: string; variantId?: string }) =>
    product.variantId ? `${product.id}:${product.variantId}` : product.id,
}));
vi.mock('@/context/CustomerNotificationsContext', () => ({ useMarkNotificationModuleRead: () => {} }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('tab=topup'), useRouter: () => ({ push: routerPush, replace: vi.fn() }) }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'synthetic-buyer-1' } }, status: 'authenticated' }),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
vi.mock('@/components/account/AccountSidebar', () => ({ default: () => null }));
vi.mock('@/components/account/OrganizationContextSelect', () => ({ default: () => null }));
vi.mock('@/components/legal/LegalConsentModal', () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: (ids: string[]) => void }) =>
    open ? (
      <button type="button" onClick={() => onConfirm(['legal-syn-1'])}>
        同意并确认提交
      </button>
    ) : null,
}));

const SYNTHETIC_UI_POLICY: PointsTierPolicy = {
  version: 'syn-ui-2026',
  pointsPerYuan: 100,
  cashWalletEarnsRebate: false,
  missingCostFallback: {
    rebateRate: 0,
    redemptionCapRate: 0,
    badgeGroup: 'basic',
    badgeLabel: '基础积分回馈',
  },
  belowMinMarginFallback: {
    maxMarginInclusive: 0.01,
    rebateRate: 0,
    redemptionCapRate: 0,
    badgeGroup: 'none',
    badgeLabel: '不参与高返利',
  },
  tiers: [
    { id: 'T1', name: 'Tier 1', priority: 1, marginMinExclusive: 0.01, marginMaxInclusive: 0.05, rebateRate: 0.01, redemptionCapRate: 0, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T2', name: 'Tier 2', priority: 2, marginMinExclusive: 0.05, marginMaxInclusive: 0.10, rebateRate: 0.02, redemptionCapRate: 0.02, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T3', name: 'Tier 3', priority: 3, marginMinExclusive: 0.10, marginMaxInclusive: 0.15, rebateRate: 0.03, redemptionCapRate: 0.04, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T4', name: 'Tier 4', priority: 4, marginMinExclusive: 0.15, marginMaxInclusive: 0.20, rebateRate: 0.04, redemptionCapRate: 0.06, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T5', name: 'Tier 5', priority: 5, marginMinExclusive: 0.20, marginMaxInclusive: 0.28, rebateRate: 0.06, redemptionCapRate: 0.10, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T6', name: 'Tier 6', priority: 6, marginMinExclusive: 0.28, marginMaxInclusive: 0.36, rebateRate: 0.08, redemptionCapRate: 0.15, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
    { id: 'T7', name: 'Tier 7', priority: 7, marginMinExclusive: 0.36, marginMaxInclusive: 0.45, rebateRate: 0.10, redemptionCapRate: 0.20, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
    { id: 'T8', name: 'Tier 8', priority: 8, marginMinExclusive: 0.45, marginMaxInclusive: 1.0, rebateRate: 0.12, redemptionCapRate: 0.30, badgeGroup: 'vip', badgeLabel: '尊享高返 / 积分畅抵' },
  ],
};

describe('Dual-wallet UI integration & badges', () => {
  beforeEach(() => {
    routerPush.mockReset();
    cart.items = [
      {
        product: {
          id: 'prod-syn-t6',
          name: 'Synthetic Serum Buffer',
          catalogNumber: 'SYN-UI-01',
          brand: 'Synthetic Lab',
          price: 1000,
          inStock: true,
          leadTime: '现货',
        },
        quantity: 1,
      },
    ];
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('computeStorefrontPointsBadge strips cost/margin fields and stays silent under zero default policy', () => {
    expect(
      computeStorefrontPointsBadge({
        salePriceYuan: 1000,
        costPriceYuan: 600,
        policy: DEFAULT_PUBLIC_POINTS_TIER_POLICY,
      }),
    ).toBeNull();

    const badge = computeStorefrontPointsBadge({
      salePriceYuan: 1000,
      costPriceYuan: 650, // 35% margin -> T6
      costTaxBasis: 'included',
      policy: SYNTHETIC_UI_POLICY,
    });
    expect(badge).toEqual({
      badgeGroup: 'vip',
      badgeLabel: '尊享高返 / 积分畅抵',
      greenTierLabel: 'Green 6',
      maxRedemptionCapPct: 15,
      rebatePct: 8,
      estimatedRebatePoints: 8000,
    });
    expect(badge).not.toHaveProperty('costPrice');
    expect(badge).not.toHaveProperty('realTimeMarginBps');

    const decimalPriceBadge = computeStorefrontPointsBadge({
      salePriceYuan: 1355,
      costPriceYuan: 1084, // 20% margin -> T4
      costTaxBasis: 'included',
      policy: {
        ...SYNTHETIC_UI_POLICY,
        tiers: SYNTHETIC_UI_POLICY.tiers.map((t) =>
          t.id === 'T4' ? { ...t, rebateRate: 0.035, redemptionCapRate: 0.08 } : t,
        ),
      },
    });
    expect(decimalPriceBadge).toEqual({
      badgeGroup: 'value',
      badgeLabel: '超值积分',
      greenTierLabel: 'Green 4',
      maxRedemptionCapPct: 8,
      rebatePct: 3.5,
      estimatedRebatePoints: 4742,
    });
  });

  it('ProductDetailClient displays Green tier label and Green Points estimate only and updates across variants', () => {
    const product: Product = {
      id: 'prod-syn-value',
      brand: 'Synthetic Lab',
      catalogNumber: 'SYN-VAL-01',
      name: 'Synthetic Probe Kit',
      price: 1355,
      displayPrice: { salePrice: 1355, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '100 tests',
      inStock: true,
      pointsBadge: {
        badgeGroup: 'value',
        badgeLabel: '超值积分',
        greenTierLabel: 'Green 4',
        maxRedemptionCapPct: 8,
        rebatePct: 3.5,
        estimatedRebatePoints: 4742,
      },
    };
    const largerVariant: Product = {
      ...product,
      id: 'prod-syn-value-500',
      variantId: 'var-500',
      catalogNumber: 'SYN-VAL-02',
      price: 2500,
      displayPrice: { salePrice: 2500, showGuestDiscount: false, isPromo: false, hasPrice: true },
      spec: '500 tests',
      pointsBadge: {
        badgeGroup: 'vip',
        badgeLabel: '尊享高返 / 积分畅抵',
        greenTierLabel: 'Green 6',
        maxRedemptionCapPct: 15,
        rebatePct: 8,
        estimatedRebatePoints: 20000,
      },
    };

    render(<ProductDetailClient product={product} variants={[largerVariant]} related={[]} />);

    const badge = screen.getByTestId('product-points-badge');
    expect(badge).toHaveTextContent('Green 4');
    expect(badge).toHaveTextContent('预计获得 4,742 Green Points');
    expect(within(badge).queryByText(/超值积分/)).toBeNull();
    expect(within(badge).queryByText(/最高抵扣/)).toBeNull();
    expect(within(badge).queryByText(/实付返利/)).toBeNull();
    expect(within(badge).queryByText(/3\.5%/)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /500 tests/ }));
    const switchedBadge = screen.getByTestId('product-points-badge');
    expect(switchedBadge).toHaveTextContent('Green 6');
    expect(switchedBadge).toHaveTextContent('预计获得 20,000 Green Points');
    expect(within(switchedBadge).queryByText(/尊享高返/)).toBeNull();
    expect(within(switchedBadge).queryByText(/最高抵扣/)).toBeNull();
  });

  it('OrderPage moves dual-wallet into settlement, keeps defaults unchecked, blocks third-party mixing, and submits cleanly', async () => {
    const previewPayloads: Array<Record<string, unknown>> = [];
    const orderPayloads: Array<Record<string, unknown>> = [];
    const alipayCalls: string[] = [];

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/points/balance')) {
        return new Response(
          JSON.stringify({
            rate: 1,
            personalPoints: 0,
            group: null,
            dualWallet: {
              policyVersion: 'syn-ui-2026',
              pointsPerYuan: 100,
              personal: {
                cashWalletCents: 20000, // ¥200.00
                rebatePoints: 15000, // 150.00 元 max
                pendingRebatePoints: 800,
                legacyPoints: 0,
              },
              group: null,
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/addresses')) {
        return new Response(
          JSON.stringify([
            {
              id: 'addr-1',
              name: '张三',
              phone: '13800000001',
              address: '上海市徐汇区合成路 100 号',
              institution: 'Synthetic Lab',
              label: null,
              isDefault: true,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/api/coupons')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/orders/pricing-preview')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        previewPayloads.push(parsed);
        const cashCents = Number(parsed.requestedCashWalletCents ?? 0);
        const rebatePts = Math.min(Number(parsed.requestedRebatePoints ?? 0), 15000);
        const payableCents = Math.max(0, 100000 - cashCents - rebatePts);
        const earned = Math.round(payableCents * 0.08);
        return new Response(
          JSON.stringify({
            subtotal: 1000,
            promotionDiscount: 0,
            promotionAdjustments: [],
            adjustmentTotal: 0,
            adjustments: [],
            totalBeforePoints: 1000,
            points: null,
            dualWallet: {
              policyVersion: 'syn-ui-2026',
              pointsPerYuan: 100,
              walletSource: parsed.walletSource === 'group' ? 'group' : 'personal',
              totals: {
                linePayableCents: 100000,
                maxOrderRebateRedeemPoints: 15000,
                redeemedRebatePoints: rebatePts,
                personalRebatePointsUsed: parsed.walletSource === 'group' ? 0 : rebatePts,
                groupRebatePointsUsed: parsed.walletSource === 'group' ? rebatePts : 0,
                cashWalletCentsUsed: cashCents,
                personalCashWalletCentsUsed: parsed.walletSource === 'group' ? 0 : cashCents,
                groupCashWalletCentsUsed: parsed.walletSource === 'group' ? cashCents : 0,
                externalCashPaidCents: payableCents,
                earnedRebatePoints: earned,
              },
              badges: [
                {
                  lineId: 'L0',
                  badgeGroup: 'vip',
                  badgeLabel: '尊享高返 / 积分畅抵',
                  greenTierLabel: 'Green 6',
                  maxRedemptionCapPct: 15,
                  rebatePct: 8,
                },
              ],
              lines: [
                {
                  lineId: 'L0',
                  linePayableCents: 100000,
                  maxRebateRedeemPoints: 15000,
                  redeemedRebatePoints: rebatePts,
                  cashWalletCentsAllocated: cashCents,
                  externalCashPaidCents: payableCents,
                  earnedRebatePoints: earned,
                  badgeGroup: 'vip',
                  badgeLabel: '尊享高返 / 积分畅抵',
                  greenTierLabel: 'Green 6',
                  maxRedemptionCapPct: 15,
                  rebatePct: 8,
                  estimatedRebatePoints: earned,
                },
              ],
            },
            total: payableCents / 100,
            checkoutRevision: 'rev-dual-99',
            items: [
              {
                productId: 'prod-syn-t6',
                catalogNumber: 'SYN-UI-01',
                unitPrice: 1000,
                quantity: 1,
                lineTotal: 1000,
                finalLineTotal: 1000,
                pricingSnapshot: '{}',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/orders') {
        const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        orderPayloads.push(parsed);
        return new Response(JSON.stringify({ orderId: 'ord-dual-created-1' }), { status: 201 });
      }
      if (url.includes('/alipay')) {
        alipayCalls.push(url);
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));

    render(<OrderPage />);

    // Standalone Image 1 card must be gone; inline settlement controls start unchecked and collapsed
    const cashCheckbox = await screen.findByLabelText('蓝色积分');
    const rebateCheckbox = await screen.findByLabelText('绿色积分');
    expect(screen.queryByRole('heading', { name: '蓝色积分与绿色积分抵扣' })).not.toBeInTheDocument();
    expect(cashCheckbox).not.toBeChecked();
    expect(rebateCheckbox).not.toBeChecked();
    expect(screen.queryByTestId('green-points-calculator-box')).not.toBeInTheDocument();
    expect(screen.queryByTestId('blue-points-calculator-box')).not.toBeInTheDocument();

    // Wait for initial preview to report product-type Green Points cap
    await waitFor(() => {
      expect(screen.getByText(/本单最多可用 15000 绿分/)).toBeInTheDocument();
    });

    // Activating Blue Points opens calculator box and disables third-party (rjmart / casmart) radios
    fireEvent.click(cashCheckbox);
    expect(screen.getByTestId('blue-points-calculator-box')).toBeVisible();
    expect(screen.getByRole('radio', { name: /锐竞/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /喀斯玛/ })).toBeDisabled();
    expect(document.body).not.toHaveTextContent(/现金钱包|返利积分|¥200\.00|永不过期/);
    expect(screen.getByText(/可用 200.00 蓝分/)).toBeVisible();

    fireEvent.change(screen.getByLabelText('使用蓝色积分'), { target: { value: '1.111' } });
    expect(screen.getByText(/最多保留两位小数/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('使用蓝色积分'), { target: { value: '1.11' } });
    await waitFor(() => expect(previewPayloads.at(-1)?.requestedCashWalletCents).toBe(111));
    fireEvent.change(screen.getByLabelText('使用蓝色积分'), { target: { value: '120' } });

    // Activating Green Points opens calculator box showing product-type cap calculation
    fireEvent.click(rebateCheckbox);
    expect(screen.getByTestId('green-points-calculator-box')).toBeVisible();
    expect(await screen.findByText(/本单最高可抵 15000 绿分/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('使用绿色积分'), { target: { value: '5000' } });

    await waitFor(() => {
      const latest = previewPayloads.at(-1);
      expect(latest?.pointsMode).toBe('dual_wallet');
      expect(latest?.walletSource).toBe('personal');
      expect(latest?.requestedCashWalletCents).toBe(12000);
      expect(latest?.requestedRebatePoints).toBe(5000);
      expect(latest?.personalPoints).toBeUndefined();
      expect(latest?.groupPoints).toBeUndefined();
    });

    await waitFor(() => {
      expect(screen.getByText('应付总额').parentElement).toHaveTextContent('¥830.00');
    });
    expect(screen.getByText('Green 6')).toBeInTheDocument();
    expect(screen.queryByText(/尊享高返/)).toBeNull();
    expect(screen.queryByText(/最高抵扣15%/)).toBeNull();
    expect(screen.getAllByText(/\+6,640 Green Points/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('+6,640 Green Points')).toBeInTheDocument();
    expect(screen.queryByText(/返 8%/)).toBeNull();

    // Select a non-alipay payment method and verify corporate invoice validation before filling fields
    fireEvent.click(screen.getByLabelText('对公转账'));
    expect(screen.getByText(/请仔细核对发票抬头与 18 位统一社会信用代码/)).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /确认下单/ })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    expect((await screen.findAllByText('选择对公转账时请填写发票抬头'))[0]).toBeVisible();
    expect(screen.queryByRole('button', { name: '同意并确认提交' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/发票抬头/), { target: { value: '合成测试大学' } });
    fireEvent.change(screen.getByLabelText(/统一社会信用代码/), { target: { value: '91110000000000001X' } });
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    const confirmModalBtn = await screen.findByRole('button', { name: '同意并确认提交' });
    fireEvent.click(confirmModalBtn);

    await waitFor(() => {
      expect(orderPayloads).toHaveLength(1);
    });
    expect(orderPayloads[0]).toMatchObject({
      paymentMethod: 'bank_transfer',
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '91110000000000001X',
      pointsMode: 'dual_wallet',
      walletSource: 'personal',
      requestedCashWalletCents: 12000,
      requestedRebatePoints: 5000,
      checkoutRevision: 'rev-dual-99',
    });
    expect(orderPayloads[0].personalPoints).toBeUndefined();
    expect(orderPayloads[0].groupPoints).toBeUndefined();
    expect(alipayCalls).toHaveLength(0);
  });

  it('keeps personal and group wallets strictly separated, allows Green Points with rjmart, and skips Alipay at zero total', async () => {
    const previewPayloads: Array<Record<string, unknown>> = [];
    const orderPayloads: Array<Record<string, unknown>> = [];
    const alipayCalls: string[] = [];

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/points/balance')) {
        return new Response(
          JSON.stringify({
            rate: 1,
            personalPoints: 0,
            group: null,
            dualWallet: {
              policyVersion: 'syn-ui-2026',
              pointsPerYuan: 100,
              personal: {
                cashWalletCents: 100000, // ¥1000.00 (allows 100% coverage)
                rebatePoints: 2000,
                pendingRebatePoints: 0,
                legacyPoints: 0,
              },
              group: {
                id: 'grp-1',
                name: '合成实验室课题组',
                status: 'active',
                usable: true,
                cashWalletCents: 50000,
                rebatePoints: 8000,
                legacyPoints: 0,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/addresses')) {
        return new Response(
          JSON.stringify([
            {
              id: 'addr-1',
              name: '张三',
              phone: '13800000001',
              address: '上海市徐汇区合成路 100 号',
              institution: 'Synthetic Lab',
              label: null,
              isDefault: true,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/api/coupons')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/orders/pricing-preview')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        previewPayloads.push(parsed);
        const walletSource = parsed.walletSource === 'group' ? 'group' : 'personal';
        const rebatePool = walletSource === 'group' ? 8000 : 2000;
        const cashPool = walletSource === 'group' ? 50000 : 100000;
        const rebatePts = Math.min(Number(parsed.requestedRebatePoints ?? 0), 15000, rebatePool);
        const cashCents = Math.min(Number(parsed.requestedCashWalletCents ?? 0), cashPool, 100000 - rebatePts);
        const payableCents = Math.max(0, 100000 - rebatePts - cashCents);
        return new Response(
          JSON.stringify({
            subtotal: 1000,
            promotionDiscount: 0,
            promotionAdjustments: [],
            adjustmentTotal: 0,
            adjustments: [],
            totalBeforePoints: 1000,
            points: null,
            dualWallet: {
              policyVersion: 'syn-ui-2026',
              pointsPerYuan: 100,
              walletSource,
              totals: {
                linePayableCents: 100000,
                maxOrderRebateRedeemPoints: 15000,
                redeemedRebatePoints: rebatePts,
                personalRebatePointsUsed: walletSource === 'personal' ? rebatePts : 0,
                groupRebatePointsUsed: walletSource === 'group' ? rebatePts : 0,
                cashWalletCentsUsed: cashCents,
                personalCashWalletCentsUsed: walletSource === 'personal' ? cashCents : 0,
                groupCashWalletCentsUsed: walletSource === 'group' ? cashCents : 0,
                externalCashPaidCents: payableCents,
                earnedRebatePoints: 0,
              },
              badges: [],
              lines: [
                {
                  lineId: 'L0',
                  linePayableCents: 100000,
                  maxRebateRedeemPoints: 15000,
                  redeemedRebatePoints: rebatePts,
                  cashWalletCentsAllocated: cashCents,
                  externalCashPaidCents: payableCents,
                  earnedRebatePoints: 0,
                  badgeGroup: 'vip',
                  badgeLabel: '尊享高返 / 积分畅抵',
                  greenTierLabel: 'Green 6',
                  maxRedemptionCapPct: 15,
                  rebatePct: 8,
                },
              ],
            },
            total: payableCents / 100,
            checkoutRevision: 'rev-dual-zero',
            items: [
              {
                productId: 'prod-syn-t6',
                catalogNumber: 'SYN-UI-01',
                unitPrice: 1000,
                quantity: 1,
                lineTotal: 1000,
                finalLineTotal: 1000,
                pricingSnapshot: '{}',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/api/orders') {
        const parsed = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        orderPayloads.push(parsed);
        return new Response(JSON.stringify({ orderId: 'ord-zero-1' }), { status: 201 });
      }
      if (url.includes('/alipay')) {
        alipayCalls.push(url);
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));

    render(<OrderPage />);

    // No merge checkbox; mutually exclusive account radio defaults to personal
    expect(await screen.findByText('个人与课题组积分不可混用')).toBeVisible();
    expect(screen.queryByText(/合并使用课题组/)).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /个人积分账户/ })).toBeChecked();

    // Selecting rjmart disables Blue Points while keeping Green Points usable
    fireEvent.click(screen.getByLabelText('锐竞'));
    expect(screen.getByLabelText('蓝色积分')).toBeDisabled();
    expect(screen.getByText('锐竞/喀斯玛暂不支持蓝分混合支付')).toBeVisible();

    // Switch to group account and activate Green Points
    fireEvent.click(screen.getByRole('radio', { name: /课题组/ }));
    const rebateCheckbox = screen.getByLabelText('绿色积分');
    expect(rebateCheckbox).toBeEnabled();
    fireEvent.click(rebateCheckbox);
    await waitFor(() => {
      expect(previewPayloads.at(-1)?.walletSource).toBe('group');
      expect(previewPayloads.at(-1)?.requestedRebatePoints).toBe(8000);
    });

    // Switch to Alipay + personal wallet and cover 100% with Blue Points -> total === 0 skips /alipay
    fireEvent.click(screen.getByLabelText('支付宝'));
    fireEvent.click(screen.getByRole('radio', { name: /个人积分账户/ }));
    fireEvent.click(screen.getByLabelText('蓝色积分'));
    await waitFor(() => {
      expect(screen.getByText('应付总额').parentElement).toHaveTextContent('¥0.00');
    });

    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    fireEvent.click(await screen.findByRole('button', { name: '同意并确认提交' }));

    await waitFor(() => {
      expect(orderPayloads).toHaveLength(1);
    });
    expect(orderPayloads[0]).toMatchObject({
      paymentMethod: 'alipay',
      walletSource: 'personal',
      requestedCashWalletCents: 100000,
    });
    expect(alipayCalls).toHaveLength(0);
  });

  it('shows account balances in points and only prices the Alipay charge in CNY', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      personalPoints: 0, group: null, dualWallet: { group: null, personal: {
        cashWalletCents: 111, rebatePoints: 500, pendingRebatePoints: 25,
      } },
    })));
    render(<PointsPage />);
    expect(await screen.findByText('1.11 蓝分')).toBeVisible();
    expect(screen.getByText('确认收货满 30 天后自动入账')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/现金钱包|返利积分|¥1\.11/);
    expect(screen.getByText('预付充值说明')).toBeVisible();
    expect(screen.queryByLabelText('购买蓝色积分')).toBeNull();

    cleanup();
    render(
      <PointsTopupSection
        balance={{
          personalPoints: 0,
          group: null,
          dualWallet: {
            policyVersion: 'syn-ui-2026',
            pointsPerYuan: 100,
            group: null,
            personal: { cashWalletCents: 111, rebatePoints: 500, pendingRebatePoints: 25, legacyPoints: 0 },
          },
        }}
        onBalanceChange={() => {}}
        topupEnabled
      />,
    );
    const input = screen.getByLabelText('购买蓝色积分');
    fireEvent.change(input, { target: { value: '1.111' } });
    expect(screen.getByRole('button', { name: /支付宝支付/ })).toBeDisabled();
    fireEvent.change(input, { target: { value: '2.22' } });
    expect(screen.getByRole('button', { name: '支付宝支付 ¥2.22' })).toBeEnabled();
  });

  it('PointsHistoryTable renders wallet units, labels, and expiration status clearly', () => {
    render(
      <PointsHistoryTable
        logs={[
          {
            id: 'log-cash',
            delta: 12000,
            type: 'topup_cash_wallet',
            walletType: 'cash_wallet',
            expiresAt: null,
            expiredAt: null,
            reason: '支付宝现金钱包充值',
            adminEmail: null,
            createdAt: '2026-12-15T08:00:00.000Z',
          },
          {
            id: 'log-rebate',
            delta: 800,
            type: 'order_rebate_settled',
            walletType: 'rebate_points',
            expiresAt: '2027-12-31T15:59:59.000Z',
            expiredAt: null,
            reason: '订单返利积分入账',
            adminEmail: null,
            createdAt: '2026-12-15T09:00:00.000Z',
          },
          {
            id: 'log-clawback',
            delta: -200,
            type: 'order_rebate_clawback',
            walletType: 'rebate_points',
            expiresAt: null,
            expiredAt: null,
            reason: '退货扣回返利',
            adminEmail: null,
            createdAt: '2026-12-15T10:00:00.000Z',
          },
        ]}
      />,
    );

    expect(screen.getByText('蓝色积分充值')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/现金钱包|返利积分|¥/);
    expect(screen.getByText('+120.00 蓝分')).toBeInTheDocument();
    expect(screen.getByText('永不过期')).toBeInTheDocument();
    expect(screen.getByText('绿色积分已入账')).toBeInTheDocument();
    expect(screen.getByText('+800 绿分')).toBeInTheDocument();
    expect(screen.getByText('-200 绿分')).toBeInTheDocument();
  });

  it('OrderDetailDrawer shows per-line rebate breakdown and gates cost/margin columns by canSeeCostAndMargin', () => {
    const baseOrder: AdminOrderRecord = {
      id: 'ORD-REBATE-1',
      name: '测试科研',
      email: 'buyer@test.com',
      phone: '13800000000',
      institution: '合成大学',
      subtotal: 1000,
      total: 950,
      status: 'confirmed',
      createdAt: '2026-12-19T00:00:00.000Z',
      paymentMethod: 'bank_transfer',
      rebatePointsPolicyVersion: 'libereal-t1-t8-v1',
      rebatePointsUsed: 5000,
      rebatePointsEarned: 4750,
      rebatePointsClawedBack: 0,
      cashWalletCentsUsed: 0,
      cashWalletCentsRefunded: 0,
      rebateSettlement: {
        status: 'pending',
        reason: 'within_complaint_window',
        receivedAt: '2026-12-19T00:00:00.000Z',
        unlockAt: '2027-01-18T00:00:00.000Z',
      },
      canSeeCostAndMargin: true,
      detailLoaded: true,
      items: [
        {
          id: 'oi-1',
          name: '合成酶试剂盒',
          catalogNumber: 'SYN-KIT-01',
          quantity: 1,
          price: 1000,
          marginTier: 'T5',
          realTimeMarginBps: 2500,
          resolvedUnitCostCents: 75000,
          rebateRate: 0.05,
          redemptionCapRate: 0.12,
          rebateBasisCents: 95000,
          rebatePointsAllocated: 5000,
          cashWalletCentsAllocated: 0,
          rebatePointsEarned: 4750,
          rebatePointsClawedBack: 0,
          returnedQuantity: 0,
        },
      ],
    };

    const noop = () => {};
    const asyncNoop = async () => {};
    const { rerender } = render(
      <OrderDetailDrawer
        order={baseOrder}
        detailError=""
        archivedTab={false}
        permissions={['orders.read', 'pricing.read']}
        orderItems={baseOrder.items}
        setOrderItems={noop}
        onClose={noop}
        onRetryDetail={noop}
        fetchData={asyncNoop}
        updateOrderStatus={async () => null}
        beginMfaStepUp={asyncNoop}
        requestConfirmation={noop}
        onArchiveOrder={noop}
        onDeleteOrder={noop}
        onRestoreOrder={noop}
      />,
    );

    expect(screen.getByText('积分与返利明细')).toBeVisible();
    expect(screen.getByText('libereal-t1-t8-v1')).toBeVisible();
    expect(screen.getByText(/待解冻 · 确认收货未满 30 天/)).toBeVisible();
    expect(screen.getByText('实时毛利 / 成本')).toBeVisible();
    expect(screen.getByText('25.00%')).toBeVisible();
    expect(screen.getByText('成本 ¥750.00')).toBeVisible();
    expect(screen.getByText('¥950.00 × 5%')).toBeVisible();
    expect(screen.getByText('+4750 绿分')).toBeVisible();

    const redactedOrder: AdminOrderRecord = {
      ...baseOrder,
      canSeeCostAndMargin: false,
      items: [{ ...baseOrder.items[0], realTimeMarginBps: undefined, resolvedUnitCostCents: undefined }],
    };
    rerender(
      <OrderDetailDrawer
        order={redactedOrder}
        detailError=""
        archivedTab={false}
        permissions={['orders.read']}
        orderItems={redactedOrder.items}
        setOrderItems={noop}
        onClose={noop}
        onRetryDetail={noop}
        fetchData={asyncNoop}
        updateOrderStatus={async () => null}
        beginMfaStepUp={asyncNoop}
        requestConfirmation={noop}
        onArchiveOrder={noop}
        onDeleteOrder={noop}
        onRestoreOrder={noop}
      />,
    );
    expect(screen.queryByText('实时毛利 / 成本')).toBeNull();
    expect(screen.queryByText('25.00%')).toBeNull();
    expect(screen.getByText('¥950.00 × 5%')).toBeVisible();
  });

  it('OrderDetailDrawer still renders the rebate card for historical pre-dual-wallet orders', () => {
    const noop = () => {};
    const asyncNoop = async () => {};
    const legacyOrder: AdminOrderRecord = {
      id: 'demo-seed-ORD-001',
      email: 'legacy@example.com',
      name: '合成用户',
      phone: '13800000000',
      institution: '合成实验室',
      status: 'pending',
      paymentMethod: 'bank_transfer',
      subtotal: 500,
      total: 500,
      createdAt: '2026-12-18T17:51:05.000Z',
      rebatePointsPolicyVersion: null,
      items: [],
      adjustments: [],
      detailLoaded: true,
    };

    render(
      <OrderDetailDrawer
        order={legacyOrder}
        detailError=""
        archivedTab={false}
        permissions={['orders.read']}
        orderItems={legacyOrder.items}
        setOrderItems={noop}
        onClose={noop}
        onRetryDetail={noop}
        fetchData={asyncNoop}
        updateOrderStatus={async () => null}
        beginMfaStepUp={asyncNoop}
        requestConfirmation={noop}
        onArchiveOrder={noop}
        onDeleteOrder={noop}
        onRestoreOrder={noop}
      />,
    );

    expect(screen.getByText('积分与返利明细')).toBeVisible();
    expect(screen.getByText('历史订单（双钱包前）')).toBeVisible();
    expect(screen.getByText(/本单创建于双钱包上线前/)).toBeVisible();
  });

  it('PointsPage shop tab checks spendable green points instead of legacy points', async () => {
    const products = [
      {
        id: 'pp-3000',
        name: '云盘会员',
        description: '5TB 云存储空间',
        category: 'digital',
        imageUrl: null,
        pointsCost: 3000,
        stock: 10,
        metadata: null,
      },
      {
        id: 'pp-8000',
        name: '洗发水',
        description: '个人装洗发水',
        category: 'physical',
        imageUrl: null,
        pointsCost: 8000,
        stock: -1,
        metadata: null,
      },
    ];

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/points/products')) {
        return Response.json({ products });
      }
      if (url.includes('/api/points/balance')) {
        return Response.json({
          personalPoints: 0,
          group: null,
          dualWallet: {
            group: null,
            personal: { cashWalletCents: 0, rebatePoints: 5000, pendingRebatePoints: 0 },
          },
        });
      }
      return Response.json({ currentPoints: 0, currentTier: 'standard', groupLogs: [] });
    }));

    render(<PointsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '积分商城' }));

    const cloudHeading = await screen.findByRole('heading', { name: '云盘会员' });
    const cloudCard = cloudHeading.closest('div.p-4') as HTMLElement;
    expect(within(cloudCard).getByText('所需绿色积分')).toBeVisible();
    expect(within(cloudCard).getByText('3,000 绿分')).toBeVisible();
    expect(within(cloudCard).getByRole('button', { name: '兑换' })).toBeEnabled();

    const shampooHeading = screen.getByRole('heading', { name: '洗发水' });
    const shampooCard = shampooHeading.closest('div.p-4') as HTMLElement;
    expect(within(shampooCard).getByRole('button', { name: '兑换' })).toBeDisabled();
    expect(within(shampooCard).getByText('还差 3,000 绿分')).toBeVisible();

    cleanup();

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/points/products')) {
        return Response.json({ products: [products[0]] });
      }
      if (url.includes('/api/points/balance')) {
        return Response.json({
          personalPoints: 99999,
          group: null,
          dualWallet: {
            group: null,
            personal: { cashWalletCents: 0, rebatePoints: 100, pendingRebatePoints: 0 },
          },
        });
      }
      return Response.json({ currentPoints: 99999, currentTier: 'standard', groupLogs: [] });
    }));

    render(<PointsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '积分商城' }));
    const blockedHeading = await screen.findByRole('heading', { name: '云盘会员' });
    const blockedCard = blockedHeading.closest('div.p-4') as HTMLElement;
    expect(within(blockedCard).getByRole('button', { name: '兑换' })).toBeDisabled();
    expect(within(blockedCard).getByText('还差 2,900 绿分')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/现金钱包|返利积分|¥/);
  });
});
