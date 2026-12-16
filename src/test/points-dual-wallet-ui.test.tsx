import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OrderPage from '@/app/order/page';
import ProductDetailClient from '@/app/products/[id]/ProductDetailClient';
import PointsHistoryTable from '@/components/points/PointsHistoryTable';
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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: routerPush, replace: vi.fn() }) }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'synthetic-buyer-1' } }, status: 'authenticated' }),
}));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));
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
      maxRedemptionCapPct: 8,
      rebatePct: 3.5,
      estimatedRebatePoints: 4742,
    });
  });

  it('ProductDetailClient displays Green Point estimate instead of rebate percentage and updates across variants', () => {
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
        maxRedemptionCapPct: 15,
        rebatePct: 8,
        estimatedRebatePoints: 20000,
      },
    };

    render(<ProductDetailClient product={product} variants={[largerVariant]} related={[]} />);

    const badge = screen.getByTestId('product-points-badge');
    expect(badge).toHaveTextContent('超值积分');
    expect(badge).toHaveTextContent('最高抵扣8%');
    expect(badge).toHaveTextContent('预计获得 4,742 Green Point');
    expect(within(badge).queryByText(/实付返利/)).toBeNull();
    expect(within(badge).queryByText(/3\.5%/)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /500 tests/ }));
    const switchedBadge = screen.getByTestId('product-points-badge');
    expect(switchedBadge).toHaveTextContent('尊享高返 / 积分畅抵');
    expect(switchedBadge).toHaveTextContent('最高抵扣15%');
    expect(switchedBadge).toHaveTextContent('预计获得 20,000 Green Point');
  });

  it('OrderPage previews and submits split dual-wallet deductions with checkoutRevision', async () => {
    const previewPayloads: Array<Record<string, unknown>> = [];
    const orderPayloads: Array<Record<string, unknown>> = [];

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
              totals: {
                redeemedRebatePoints: rebatePts,
                cashWalletCentsUsed: cashCents,
                externalCashPaidCents: payableCents,
                earnedRebatePoints: earned,
              },
              badges: [
                {
                  lineId: '0',
                  badgeGroup: 'vip',
                  badgeLabel: '尊享高返 / 积分畅抵',
                  maxRedemptionCapPct: 15,
                  rebatePct: 8,
                  estimatedRebatePoints: earned,
                },
              ],
              lines: [],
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
      return new Response(JSON.stringify({}), { status: 200 });
    }));

    render(<OrderPage />);

    const cashCheckbox = await screen.findByLabelText('现金充值余额');
    const rebateCheckbox = await screen.findByLabelText('消费返利积分');
    fireEvent.click(cashCheckbox);
    fireEvent.change(screen.getByLabelText('现金充值抵扣金额（元）'), { target: { value: '120' } });
    fireEvent.click(rebateCheckbox);
    fireEvent.change(screen.getByLabelText('消费返利抵扣积分'), { target: { value: '5000' } });

    await waitFor(() => {
      const latest = previewPayloads.at(-1);
      expect(latest?.pointsMode).toBe('dual_wallet');
      expect(latest?.requestedCashWalletCents).toBe(12000);
      expect(latest?.requestedRebatePoints).toBe(5000);
      expect(latest?.personalPoints).toBeUndefined();
      expect(latest?.groupPoints).toBeUndefined();
    });

    await waitFor(() => {
      expect(screen.getByText('应付总额').parentElement).toHaveTextContent('¥830.00');
    });
    expect(screen.getByText(/尊享高返 \/ 积分畅抵/)).toBeInTheDocument();
    expect(screen.getByText(/最高抵扣15%/)).toBeInTheDocument();
    expect(screen.getByText(/\+6,640 Green Point/)).toBeInTheDocument();
    expect(screen.queryByText(/返 8%/)).toBeNull();

    // Select a non-alipay payment method to submit straight to /api/orders
    fireEvent.click(screen.getByLabelText('对公转账'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /确认下单/ })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /确认下单/ }));
    const confirmModalBtn = await screen.findByRole('button', { name: '同意并确认提交' });
    fireEvent.click(confirmModalBtn);

    await waitFor(() => {
      expect(orderPayloads).toHaveLength(1);
    });
    expect(orderPayloads[0]).toMatchObject({
      pointsMode: 'dual_wallet',
      requestedCashWalletCents: 12000,
      requestedRebatePoints: 5000,
      checkoutRevision: 'rev-dual-99',
    });
    expect(orderPayloads[0].personalPoints).toBeUndefined();
    expect(orderPayloads[0].groupPoints).toBeUndefined();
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
            reason: '支付宝充值',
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
            reason: '订单返利入账',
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

    expect(screen.getByText('现金钱包充值')).toBeInTheDocument();
    expect(screen.getByText('+¥120.00')).toBeInTheDocument();
    expect(screen.getByText('永不过期')).toBeInTheDocument();
    expect(screen.getByText('返利积分已入账')).toBeInTheDocument();
    expect(screen.getByText('+800 积分')).toBeInTheDocument();
    expect(screen.getByText('-200 积分')).toBeInTheDocument();
  });
});
