import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  requireAdminStepUp: vi.fn(),
  sendAdminOperationalEmail: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/admin-mfa-settings', () => ({
  isAdminMfaScenarioEnabled: vi.fn(async () => false),
  requiresAdminMfaForPermission: vi.fn(async () => false),
}));
vi.mock('@/lib/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/session')>()),
  requireAdminStepUp: mocks.requireAdminStepUp,
}));
vi.mock('@/lib/legal-documents', () => ({
  getRequiredLegalConsent: vi.fn(async () => ({
    requiredIds: [],
    snapshot: { acceptedAt: '2026-12-15T00:00:00.000Z', documents: [] },
  })),
  validateAcceptedLegalIds: vi.fn(() => ({ ok: true, missingIds: [] })),
}));
vi.mock('@/lib/alipay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/alipay')>()),
  getAlipaySdk: () => ({
    config: { appId: '9021000000000000', sellerId: '2088000000000000' },
    sdk: { checkNotifySign: () => true },
  }),
}));
vi.mock('@/lib/mail', () => ({
  sendAdminOperationalEmail: mocks.sendAdminOperationalEmail,
}));

import { prisma } from '@/lib/prisma';
import type { PointsTierPolicy } from '@/lib/points-tier-engine';
import { setPointsTierPolicyForTest } from '@/lib/points-tier-policy';
import { finishCustomerReceivable } from '@/lib/customer-credit';
import { settleEligiblePendingRebatePoints } from '@/lib/points-dual-wallet-service';
import { POST as topupPOST } from '@/app/api/points/topup/route';
import { GET as balanceGET } from '@/app/api/points/balance/route';
import { GET as logsGET } from '@/app/api/points/logs/route';
import { POST as alipayNotifyPOST } from '@/app/api/payments/alipay/notify/route';
import { POST as alipayPOST } from '@/app/api/orders/[id]/alipay/route';
import {
  resolveUnifiedPromoGroupIds,
  sumOrderMerchandiseDiscountYuan,
} from '@/lib/points-dual-wallet-checkout';
import { POST as pricingPreviewPOST } from '@/app/api/orders/pricing-preview/route';
import { POST as ordersPOST } from '@/app/api/orders/route';
import { GET as adminOrderGET, PATCH as adminOrderPATCH } from '@/app/api/admin/orders/[id]/route';
import { POST as shipmentPOST } from '@/app/api/admin/orders/[id]/shipments/route';
import { POST as pointsRefundPOST } from '@/app/api/admin/orders/[id]/points-refund/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

const E2E_SYNTHETIC_POLICY: PointsTierPolicy = {
  version: 'e2e-synthetic-policy-v1',
  pointsPerYuan: 100,
  cashWalletEarnsRebate: true,
  missingCostFallback: {
    rebateRate: 0.01,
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

function asBuyer() {
  mocks.auth.mockResolvedValue({
    user: {
      id: 'buyer-e2e',
      email: 'buyer@synthetic.test',
      name: 'Synthetic Buyer',
      role: 'customer',
      sessionId: 'sess-buyer-e2e',
    },
  });
}

function asAdmin() {
  mocks.auth.mockResolvedValue({
    user: {
      id: 'admin_test_id',
      email: 'admin@test.com',
      name: 'Admin',
      role: 'admin',
      sessionId: 'sess-admin-e2e',
    },
  });
}

function jsonReq(url: string, body: unknown, method = 'POST') {
  return new NextRequest(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Dual-wallet T1-T8 end-to-end route integration', () => {
  beforeAll(() => {
    getTestDb();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CASH_WALLET_TOPUP_ENABLED', 'true');
    clearAllTables(getTestDb());
    seedAdmin(getTestDb());
    seedUser(getTestDb(), {
      id: 'buyer-e2e',
      email: 'buyer@synthetic.test',
      name: 'Synthetic Buyer',
      role: 'customer',
    });
    getTestDb().prepare(`UPDATE "User" SET kycStatus = 'approved' WHERE id = ?`).run('buyer-e2e');
    mocks.requireAdminStepUp.mockImplementation(async (user) => user);
    setPointsTierPolicyForTest(E2E_SYNTHETIC_POLICY);
    asBuyer();
  });

  afterEach(() => {
    setPointsTierPolicyForTest(null);
    vi.unstubAllEnvs();
  });

  afterAll(() => {
    closeTestDb();
  });

  it('rejects POST /api/points/topup with 403 when CASH_WALLET_TOPUP_ENABLED is unset', async () => {
    vi.stubEnv('CASH_WALLET_TOPUP_ENABLED', '');
    const res = await topupPOST(
      jsonReq('https://libereal.cn/api/points/topup', { amountYuan: 100, targetType: 'personal' }),
    );
    expect(res.status).toBe(403);
  });

  it('completes cash topup -> Alipay notify (idempotent) -> balance & wallet-filtered logs E2E', async () => {
    const topupRes = await topupPOST(
      jsonReq('https://libereal.cn/api/points/topup', { amountYuan: 1000, targetType: 'personal' }),
    );
    expect(topupRes.status).toBe(200);
    const topupJson = await topupRes.json();
    expect(topupJson).toMatchObject({
      amount: 1000,
      amountCents: 100000,
      targetType: 'personal',
      walletType: 'cash_wallet',
    });

    const notifyParams = () =>
      new Request('https://libereal.cn/api/payments/alipay/notify', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          app_id: '9021000000000000',
          seller_id: '2088000000000000',
          out_trade_no: topupJson.outTradeNo,
          total_amount: '1000.00',
          trade_status: 'TRADE_SUCCESS',
          trade_no: '2026121500001',
          sign: 'mock-sign',
        }),
      });

    const n1 = await alipayNotifyPOST(notifyParams());
    expect(n1.status).toBe(200);
    expect(await n1.text()).toBe('success');

    // Duplicate Alipay notify must remain strictly idempotent
    const n2 = await alipayNotifyPOST(notifyParams());
    expect(n2.status).toBe(200);

    const balRes = await balanceGET();
    expect(balRes.status).toBe(200);
    const balJson = await balRes.json();
    expect(balJson.dualWallet.personal).toEqual({
      cashWalletCents: 100000,
      rebatePoints: 0,
      pendingRebatePoints: 0,
    });

    const logsRes = await logsGET(new NextRequest('https://libereal.cn/api/points/logs?walletType=cash_wallet'));
    expect(logsRes.status).toBe(200);
    const logsJson = await logsRes.json();
    expect(logsJson.logs).toHaveLength(1);
    expect(logsJson.logs[0]).toMatchObject({
      delta: 100000,
      walletType: 'cash_wallet',
      expiresAt: null,
      relatedId: topupJson.topupId,
    });
  });

  it('runs preview -> create -> confirm (pending) -> partial line return -> completed settlement E2E', async () => {
    await prisma.user.update({
      where: { id: 'buyer-e2e' },
      data: { rebatePoints: 15000, cashWalletCents: 50000 },
    });
    await prisma.researchGroup.create({
      data: {
        id: 'grp-e2e',
        name: 'Synthetic Lab',
        status: 'active',
        rebatePoints: 30000,
        cashWalletCents: 60000,
      },
    });
    await prisma.researchGroupMember.create({
      data: { groupId: 'grp-e2e', userId: 'buyer-e2e', role: 'owner' },
    });
    await prisma.creditAccount.create({
      data: { userId: 'buyer-e2e', baseLimit: 50000, usedAmount: 0, status: 'active' },
    });

    const prodT2 = await prisma.product.create({
      data: {
        id: 'prod-e2e-t2',
        name: 'Synthetic Reagent T2',
        catalogNumber: 'SYN-E2E-T2',
        brand: 'Synthetic Brand',
        price: 1000,
        costPrice: 920,
        costTaxBasis: 'included',
      },
    });
    const prodT7 = await prisma.product.create({
      data: {
        id: 'prod-e2e-t7',
        name: 'Synthetic Reagent T7',
        catalogNumber: 'SYN-E2E-T7',
        brand: 'Synthetic Brand',
        price: 1000,
        costPrice: 600,
        costTaxBasis: 'included',
      },
    });

    const previewPayload = {
      items: [
        { productId: prodT2.id, catalogNumber: prodT2.catalogNumber, brand: prodT2.brand, name: prodT2.name, price: 1000, quantity: 1 },
        { productId: prodT7.id, catalogNumber: prodT7.catalogNumber, brand: prodT7.brand, name: prodT7.name, price: 1000, quantity: 1 },
      ],
      paymentMethod: 'bank_transfer',
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '91110000000000001X',
      pointsMode: 'dual_wallet',
      walletSource: 'group',
      requestedRebatePoints: 25000,
      requestedCashWalletCents: 60000,
    };

    const previewRes = await pricingPreviewPOST(
      jsonReq('https://libereal.cn/api/orders/pricing-preview', previewPayload),
    );
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json();

    expect(previewJson.dualWallet.walletSource).toBe('group');
    expect(previewJson.dualWallet.totals).toEqual({
      linePayableCents: 200000,
      maxOrderRebateRedeemPoints: 22000,
      redeemedRebatePoints: 22000,
      personalRebatePointsUsed: 0,
      groupRebatePointsUsed: 22000,
      cashWalletCentsUsed: 60000,
      personalCashWalletCentsUsed: 0,
      groupCashWalletCentsUsed: 60000,
      externalCashPaidCents: 118000,
      earnedRebatePoints: 9960,
    });
    expect(previewJson.dualWallet.lines.map((l: { maxRebateRedeemPoints: number }) => l.maxRebateRedeemPoints)).toEqual([2000, 20000]);
    expect(previewJson.total).toBe(1180);

    // Must never leak cost or internal margin bps/tiers to storefront caller
    const previewText = JSON.stringify(previewJson);
    expect(previewText).not.toContain('resolvedUnitCostCents');
    expect(previewText).not.toContain('realTimeMarginBps');
    expect(previewText).not.toContain('"tier"');

    // Tampered checkoutRevision must fail closed with 409
    const badRevRes = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        ...previewPayload,
        acceptedLegalIds: [],
        checkoutRevision: '0'.repeat(64),
      }),
    );
    expect(badRevRes.status).toBe(409);

    const createRes = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        ...previewPayload,
        acceptedLegalIds: [],
        checkoutRevision: previewJson.checkoutRevision,
      }),
    );
    expect(createRes.status).toBe(200);
    const createJson = await createRes.json();
    const orderId = createJson.orderId as string;

    const afterCreateOrder = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { orderItems: { orderBy: { position: 'asc' } } },
    });
    expect(afterCreateOrder.rebatePointsPolicyVersion).toBe(E2E_SYNTHETIC_POLICY.version);
    expect(afterCreateOrder.rebatePointsUsed).toBe(22000);
    expect(afterCreateOrder.cashWalletCentsUsed).toBe(60000);
    expect(afterCreateOrder.rebatePointsEarned).toBe(9960);
    expect(afterCreateOrder.orderItems[0].marginTier).toBe('T2');
    expect(afterCreateOrder.orderItems[1].marginTier).toBe('T7');

    // Admin confirms order -> credits pendingRebatePoints once
    asAdmin();
    const detailRes = await adminOrderGET(
      new NextRequest(`https://libereal.cn/api/admin/orders/${orderId}`),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(detailRes.status).toBe(200);
    const approvalVersion = (await detailRes.json()).order.approvalPreview.version as string;

    const confirmRes = await adminOrderPATCH(
      jsonReq(`https://libereal.cn/api/admin/orders/${orderId}`, { status: 'confirmed', approvalVersion }, 'PATCH'),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(confirmRes.status).toBe(200);

    const afterConfirmUser = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-e2e' } });
    expect(afterConfirmUser.pendingRebatePoints).toBe(9960);
    expect(afterConfirmUser.rebatePoints).toBe(15000);
    expect(afterConfirmUser.cashWalletCents).toBe(50000);

    // Admin processes partial line return on T2 line -> refunds 2000 redeemed pts & claws back 1960 pending rebate
    const t2Item = afterCreateOrder.orderItems[0];
    const t7Item = afterCreateOrder.orderItems[1];
    const refundRes = await pointsRefundPOST(
      jsonReq(`https://libereal.cn/api/admin/orders/${orderId}/points-refund`, {
        orderItemId: t2Item.id,
        returnQuantity: 1,
        reason: '客户退回T2单品',
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(refundRes.status).toBe(200);
    const refundJson = await refundRes.json();
    expect(refundJson.mode).toBe('dual_wallet');
    expect(refundJson.reversal.refundRedeemedRebatePoints).toBe(2000);
    expect(refundJson.reversal.clawbackEarnedRebatePoints).toBe(1960);
    expect(refundJson.reversal.clawbackFromPendingPoints).toBe(1960);

    const afterReturnUser = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-e2e' } });
    expect(afterReturnUser.pendingRebatePoints).toBe(8000);

    // Ship and deliver order, then complete -> stays pending on Day 0 (requires 30 days post-receipt with no open after-sales)
    const shipRes = await shipmentPOST(
      jsonReq(`https://libereal.cn/api/admin/orders/${orderId}/shipments`, {
        method: 'logistics',
        carrier: 'SF',
        trackingNumber: 'SYN-SF-001',
        items: [
          { orderItemId: t2Item.id, quantity: 1 },
          { orderItemId: t7Item.id, quantity: 1 },
        ],
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(shipRes.status).toBe(201);

    await prisma.shipment.updateMany({
      where: { orderId },
      data: { status: 'delivered', deliveredAt: new Date() },
    });

    const completeRes = await adminOrderPATCH(
      jsonReq(`https://libereal.cn/api/admin/orders/${orderId}`, { status: 'completed' }, 'PATCH'),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(completeRes.status).toBe(200);

    const day0User = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-e2e' } });
    const day0Group = await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-e2e' } });
    expect(day0User.pendingRebatePoints).toBe(8000);
    expect(day0User.rebatePoints).toBe(15000);
    expect(day0Group.rebatePoints).toBe(8000 + refundJson.refundGroupRebatePoints);

    const day0Batch = await settleEligiblePendingRebatePoints(new Date());
    expect(day0Batch.settledOrders).toBe(0);

    // Day 31 WITHOUT payment still blocked by unpaid / open receivable gate
    const day31Unpaid = await settleEligiblePendingRebatePoints(new Date(Date.now() + 31 * 86_400_000));
    expect(day31Unpaid.settledOrders).toBe(0);

    // Receive bank-transfer payment -> skips legacy order_credit and settles after 30 days post-receipt
    const receivable = await prisma.accountReceivable.findUniqueOrThrow({ where: { orderId } });
    await prisma.$transaction((tx) =>
      finishCustomerReceivable(tx, receivable, new Date()),
    );

    const day0AfterPay = await settleEligiblePendingRebatePoints(new Date());
    expect(day0AfterPay.settledOrders).toBe(0);

    const day31Batch = await settleEligiblePendingRebatePoints(new Date(Date.now() + 31 * 86_400_000));
    expect(day31Batch).toMatchObject({ settledOrders: 1, settledPoints: 8000 });

    const finalUser = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-e2e' } });
    const finalGroup = await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-e2e' } });
    expect(finalUser.pendingRebatePoints).toBe(0);
    expect(finalUser.rebatePoints).toBe(15000 + 8000 + refundJson.refundPersonalRebatePoints);
    expect(finalUser.cashWalletCents).toBe(50000);
    expect(finalGroup.rebatePoints).toBe(8000 + refundJson.refundGroupRebatePoints);
    expect(finalGroup.cashWalletCents).toBe(0);

    const settledLog = await prisma.pointsLog.findFirstOrThrow({
      where: { userId: 'buyer-e2e', relatedId: orderId, type: 'order_rebate_settled' },
    });
    expect(settledLog.delta).toBe(8000);
    expect(settledLog.walletType).toBe('rebate_points');
    expect(settledLog.expiresAt).not.toBeNull();
  });

  it('restores personal and group dual wallets cleanly when a pending order is cancelled', async () => {
    await prisma.user.update({
      where: { id: 'buyer-e2e' },
      data: { rebatePoints: 10000, cashWalletCents: 20000 },
    });
    await prisma.researchGroup.create({
      data: {
        id: 'grp-cancel',
        name: 'Cancel Group',
        status: 'active',
        rebatePoints: 15000,
        cashWalletCents: 30000,
      },
    });
    await prisma.researchGroupMember.create({
      data: { groupId: 'grp-cancel', userId: 'buyer-e2e', role: 'member' },
    });

    const prod = await prisma.product.create({
      data: {
        id: 'prod-cancel',
        name: 'Synthetic Cancel Product',
        catalogNumber: 'SYN-CANCEL',
        brand: 'Synthetic Brand',
        price: 1000,
        costPrice: 600,
        costTaxBasis: 'included',
      },
    });

    const createRes = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 1000, quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        pointsMode: 'dual_wallet',
        walletSource: 'personal',
        requestedRebatePoints: 20000, // caps at personal 10000 without touching group
        requestedCashWalletCents: 40000, // caps at personal 20000 without touching group
        acceptedLegalIds: [],
      }),
    );
    expect(createRes.status).toBe(200);
    const { orderId } = await createRes.json();

    const midGroup = await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-cancel' } });
    expect(midGroup.rebatePoints).toBe(15000);
    expect(midGroup.cashWalletCents).toBe(30000);

    asAdmin();
    const cancelRes = await adminOrderPATCH(
      jsonReq(`https://libereal.cn/api/admin/orders/${orderId}`, { status: 'cancelled' }, 'PATCH'),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(cancelRes.status).toBe(200);

    const restoredUser = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-e2e' } });
    const restoredGroup = await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-cancel' } });
    expect(restoredUser.rebatePoints).toBe(10000);
    expect(restoredUser.cashWalletCents).toBe(20000);
    expect(restoredGroup.rebatePoints).toBe(15000);
    expect(restoredGroup.cashWalletCents).toBe(30000);
  });

  it('blocks third-party payment with Blue Points while allowing Green Points, and skips Alipay at zero payable', async () => {
    await prisma.user.update({
      where: { id: 'buyer-e2e' },
      data: { rebatePoints: 20000, cashWalletCents: 100000 },
    });
    const prod = await prisma.product.create({
      data: {
        id: 'prod-3p',
        name: 'Synthetic 3P Product',
        catalogNumber: 'SYN-3P',
        brand: 'Synthetic Brand',
        price: 1000,
        costPrice: 600,
        costTaxBasis: 'included',
      },
    });

    const badPreview = await pricingPreviewPOST(
      jsonReq('https://libereal.cn/api/orders/pricing-preview', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 1000, quantity: 1 }],
        paymentMethod: 'rjmart',
        pointsMode: 'dual_wallet',
        requestedCashWalletCents: 100,
      }),
    );
    expect(badPreview.status).toBe(400);
    expect(await badPreview.json()).toMatchObject({ code: 'BLUE_POINTS_THIRD_PARTY_FORBIDDEN' });

    const badOrder = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 1000, quantity: 1 }],
        paymentMethod: 'casmart',
        pointsMode: 'dual_wallet',
        requestedCashWalletCents: 100,
        acceptedLegalIds: [],
      }),
    );
    expect(badOrder.status).toBe(400);
    expect(await badOrder.json()).toMatchObject({ code: 'BLUE_POINTS_THIRD_PARTY_FORBIDDEN' });

    // Green Points remain allowed with third-party platforms
    const greenPreview = await pricingPreviewPOST(
      jsonReq('https://libereal.cn/api/orders/pricing-preview', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 1000, quantity: 1 }],
        paymentMethod: 'rjmart',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 5000,
        requestedCashWalletCents: 0,
      }),
    );
    expect(greenPreview.status).toBe(200);
    expect((await greenPreview.json()).total).toBe(950);

    // Full Blue Points coverage with Alipay creates a pending order with autoCloseAt=null and blocks /alipay
    const fullOrderRes = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 1000, quantity: 1 }],
        paymentMethod: 'alipay',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 0,
        requestedCashWalletCents: 100000,
        acceptedLegalIds: [],
      }),
    );
    expect(fullOrderRes.status).toBe(200);
    const fullOrderJson = await fullOrderRes.json();
    const zeroOrder = await prisma.order.findUniqueOrThrow({ where: { id: fullOrderJson.orderId } });
    expect(zeroOrder.total).toBe(0);
    expect(zeroOrder.status).toBe('pending');
    expect(zeroOrder.autoCloseAt).toBeNull();

    const alipayRes = await alipayPOST(
      new Request(`https://libereal.cn/api/orders/${zeroOrder.id}/alipay`, { method: 'POST' }),
      { params: Promise.resolve({ id: zeroOrder.id }) },
    );
    expect(alipayRes.status).toBe(409);
  });

  it('rejects mixing legacy and dual-wallet checkout params and legacy refund payloads on dual-wallet orders', async () => {
    const prod = await prisma.product.create({
      data: {
        id: 'prod-guard',
        name: 'Synthetic Guard Product',
        catalogNumber: 'SYN-GUARD',
        brand: 'Synthetic Brand',
        price: 500,
        costPrice: 300,
        costTaxBasis: 'included',
      },
    });

    const mixedPreview = await pricingPreviewPOST(
      jsonReq('https://libereal.cn/api/orders/pricing-preview', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 500, quantity: 1 }],
        paymentMethod: 'bank_transfer',
        personalPoints: 10,
        requestedRebatePoints: 100,
      }),
    );
    expect(mixedPreview.status).toBe(400);

    const mixedOrder = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 500, quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        personalPoints: 10,
        requestedRebatePoints: 100,
        acceptedLegalIds: [],
      }),
    );
    expect(mixedOrder.status).toBe(400);

    // Create a valid dual-wallet order, then test legacy refund payload rejection
    const createRes = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        items: [{ productId: prod.id, catalogNumber: prod.catalogNumber, brand: prod.brand, name: prod.name, price: 500, quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 0,
        acceptedLegalIds: [],
      }),
    );
    expect(createRes.status).toBe(200);
    const { orderId } = await createRes.json();

    asAdmin();
    const legacyRefundRes = await pointsRefundPOST(
      jsonReq(`https://libereal.cn/api/admin/orders/${orderId}/points-refund`, { refundYuan: 100 }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(legacyRefundRes.status).toBe(400);
  });

  it('allocates brand-scoped coupons only to in-scope lines, groups unified promos, and redacts margin/cost for orders.read-only admins', async () => {
    const db = getTestDb();
    await prisma.product.createMany({
      data: [
        { id: 'prod-in-brand', name: '品牌A试剂', catalogNumber: 'BR-A-1', brand: 'BrandA', price: 1000, costPrice: 700, costTaxBasis: 'included' }, // 30% -> T2
        { id: 'prod-out-brand', name: '品牌B试剂', catalogNumber: 'BR-B-1', brand: 'BrandB', price: 1000, costPrice: 500, costTaxBasis: 'included' }, // 50% -> T3
      ],
    });
    await prisma.coupon.create({
      data: {
        id: 'coup-brand-a',
        name: 'BrandA满500减200',
        type: 'threshold',
        threshold: 500,
        discount: 200,
        scopeType: 'brand',
        scopeTargets: JSON.stringify(['BrandA']),
        approvalStatus: 'auto',
        instances: {
          create: { id: 'inst-brand-a', userId: 'buyer-e2e', code: 'BRANDA200', status: 'active', issueApprovalStatus: 'auto' },
        },
      },
    });

    const previewRes = await pricingPreviewPOST(
      jsonReq('https://libereal.cn/api/orders/pricing-preview', {
        items: [
          { productId: 'prod-in-brand', catalogNumber: 'BR-A-1', brand: 'BrandA', name: '品牌A试剂', price: 1000, quantity: 1 },
          { productId: 'prod-out-brand', catalogNumber: 'BR-B-1', brand: 'BrandB', name: '品牌B试剂', price: 1000, quantity: 1 },
        ],
        paymentMethod: 'bank_transfer',
        couponCode: 'BRANDA200',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 0,
      }),
    );
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json();
    // BrandA line absorbs the entire ¥200 coupon (payable ¥800), BrandB stays untouched at ¥1000!
    expect(previewJson.dualWallet.lines[0].linePayableCents).toBe(80000);
    expect(previewJson.dualWallet.lines[1].linePayableCents).toBe(100000);

    // Unified promo group resolver pairs qualifier + benefit lines without merging unrelated single-item discounts
    const groups = resolveUnifiedPromoGroupIds(
      [
        { selectedPromotionId: null, unifiedOccupiedPromotionId: 'gift-1' },
        { selectedPromotionId: 'gift-1', unifiedOccupiedPromotionId: 'gift-1' },
        { selectedPromotionId: 'sale-1', unifiedOccupiedPromotionId: 'sale-1' },
        { selectedPromotionId: 'sale-1', unifiedOccupiedPromotionId: 'sale-1' },
      ],
      [{}, {}, {}, {}],
    );
    expect(groups).toEqual(['gift-1', 'gift-1', null, null]);
    expect(sumOrderMerchandiseDiscountYuan([
      { type: 'discount', amount: -100 },
      { type: 'manual', amount: -25.5 },
      { type: 'shipping', amount: 50 },
      { type: 'coupon', amount: -200 },
      { type: 'discount', amount: 30 },
    ])).toBe(125.5);

    // Verify orders.read-only admin cannot see realTimeMarginBps or resolvedUnitCostCents
    const createRes = await ordersPOST(
      jsonReq('https://libereal.cn/api/orders', {
        items: [
          { productId: 'prod-in-brand', catalogNumber: 'BR-A-1', brand: 'BrandA', name: '品牌A试剂', price: 1000, quantity: 1 },
        ],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 0,
        acceptedLegalIds: [],
      }),
    );
    expect(createRes.status).toBe(200);
    const { orderId } = await createRes.json();

    asAdmin();
    const superRes = await adminOrderGET(
      new NextRequest(`https://libereal.cn/api/admin/orders/${orderId}`),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(superRes.status).toBe(200);
    const superJson = await superRes.json();
    expect(superJson.order.canSeeCostAndMargin).toBe(true);
    expect(superJson.order.items[0].realTimeMarginBps).toBe(3000);
    expect(superJson.order.items[0].resolvedUnitCostCents).toBe(70000);
    expect(superJson.order.items[0].rebateRate).toBeGreaterThan(0);
    expect(superJson.order.rebateSettlement).toMatchObject({ status: 'not_credited' });

    seedUser(db, { id: 'orders_reader', email: 'reader@test.com', name: 'Reader', role: 'admin' });
    db.prepare(`INSERT OR IGNORE INTO AdminRole (id, key, name, description, updatedAt) VALUES ('role_ord_read', 'ord_read', '订单只读', '', datetime('now'))`).run();
    db.prepare(`INSERT OR IGNORE INTO AdminPermission (id, key, resource, action, name) VALUES ('perm_orders_read', 'orders.read', 'orders', 'read', 'orders.read')`).run();
    db.prepare(`INSERT OR IGNORE INTO AdminRolePermission (roleId, permissionId) SELECT 'role_ord_read', id FROM AdminPermission WHERE key = 'orders.read'`).run();
    db.prepare(`INSERT INTO AdminUserRole (userId, roleId) VALUES ('orders_reader', 'role_ord_read')`).run();
    mocks.auth.mockResolvedValue({
      user: { id: 'orders_reader', email: 'reader@test.com', name: 'Reader', role: 'admin', sessionId: 'sess-ord-read' },
    });
    const readerRes = await adminOrderGET(
      new NextRequest(`https://libereal.cn/api/admin/orders/${orderId}`),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(readerRes.status).toBe(200);
    const readerJson = await readerRes.json();
    expect(readerJson.order.canSeeCostAndMargin).toBe(false);
    expect(readerJson.order.items[0]).not.toHaveProperty('realTimeMarginBps');
    expect(readerJson.order.items[0]).not.toHaveProperty('resolvedUnitCostCents');
    expect(readerJson.order.items[0].marginTier).toBeTruthy();
    expect(readerJson.order.items[0].rebatePointsEarned).toBeGreaterThan(0);
  });
});
