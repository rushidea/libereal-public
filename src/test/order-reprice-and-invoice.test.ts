import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  requireAdminStepUp: vi.fn(),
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
    snapshot: { acceptedAt: '2026-12-17T00:00:00.000Z', documents: [] },
  })),
  validateAcceptedLegalIds: vi.fn(() => ({ ok: true, missingIds: [] })),
}));
vi.mock('@/lib/mail', () => ({
  sendAdminOperationalEmail: vi.fn(async () => undefined),
}));

import { prisma } from '@/lib/prisma';
import type { PointsTierPolicy } from '@/lib/points-tier-engine';
import { setPointsTierPolicyForTest } from '@/lib/points-tier-policy';
import { POST as ordersPOST } from '@/app/api/orders/route';
import { PATCH as orderPATCH } from '@/app/api/orders/[id]/route';
import { POST as confirmQuotePOST } from '@/app/api/orders/[id]/confirm-items/route';
import { DELETE as adjustmentDELETE } from '@/app/api/admin/orders/[id]/adjustments/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

const SYNTHETIC_POLICY: PointsTierPolicy = {
  version: 'reprice-invoice-synthetic-v1',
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
    { id: 'T1', name: 'Tier 1', priority: 1, marginMinExclusive: 0.01, marginMaxInclusive: 0.10, rebateRate: 0.02, redemptionCapRate: 0.05, badgeGroup: 'basic', badgeLabel: '基础积分回馈' },
    { id: 'T2', name: 'Tier 2', priority: 2, marginMinExclusive: 0.10, marginMaxInclusive: 0.30, rebateRate: 0.06, redemptionCapRate: 0.10, badgeGroup: 'value', badgeLabel: '超值积分' },
    { id: 'T3', name: 'Tier 3', priority: 3, marginMinExclusive: 0.30, marginMaxInclusive: 1.0, rebateRate: 0.10, redemptionCapRate: 0.25, badgeGroup: 'vip', badgeLabel: '尊享高返' },
  ],
};

function req(url: string, body: unknown, method = 'POST') {
  return new NextRequest(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function asUser(user: { id: string; email: string; role: 'customer' | 'admin' }) {
  mocks.auth.mockResolvedValue({
    user: { id: user.id, email: user.email, name: user.role, role: user.role, sessionId: `sess-${user.id}` },
  });
}

const buyer = { id: 'buyer-ri', email: 'buyer-ri@synthetic.test', role: 'customer' as const };
const admin = { id: 'admin_test_id', email: 'admin@test.com', role: 'admin' as const };

describe('Order dual-wallet repricing & corporate invoice contract', () => {
  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  afterEach(() => {
    setPointsTierPolicyForTest(null);
  });

  beforeEach(async () => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedUser(db, { id: buyer.id, email: buyer.email, name: 'Synthetic Buyer', role: 'customer' });
    setPointsTierPolicyForTest(SYNTHETIC_POLICY);
    await prisma.user.update({
      where: { id: buyer.id },
      data: { rebatePoints: 10000, cashWalletCents: 20000 },
    });
    await prisma.product.create({
      data: {
        id: 'prod-ri-1',
        name: 'Synthetic Lipid Probe',
        catalogNumber: 'SYN-L267',
        brand: 'SyntheticBrand',
        price: 1000,
        costPrice: 600, // 40% margin -> T3 (10% rebate, 25% cap)
        costTaxBasis: 'included',
        stockQuantity: 10,
      },
    });
  });

  it('requires invoiceTitle and invoiceTaxId across bank_transfer, third-party platforms, and alipay, exempts 100% Blue Points orders, and allows admin edits', async () => {
    asUser(buyer);

    const missingTitle = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTaxId: '91110000000000001X',
        acceptedLegalIds: [],
      }),
    );
    expect(missingTitle.status).toBe(400);
    expect(await missingTitle.json()).toMatchObject({
      code: 'CORPORATE_INVOICE_REQUIRED',
      field: 'invoiceTitle',
    });

    const rjmartMissingTitle = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'rjmart',
        acceptedLegalIds: [],
      }),
    );
    expect(rjmartMissingTitle.status).toBe(400);
    expect(await rjmartMissingTitle.json()).toMatchObject({
      code: 'CORPORATE_INVOICE_REQUIRED',
      field: 'invoiceTitle',
    });

    const badTax = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '123',
        acceptedLegalIds: [],
      }),
    );
    expect(badTax.status).toBe(400);
    expect(await badTax.json()).toMatchObject({
      code: 'CORPORATE_INVOICE_REQUIRED',
      field: 'invoiceTaxId',
    });

    const bankOk = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: ' 合成测试大学 ',
        invoiceTaxId: ' 91000000000000001a ',
        acceptedLegalIds: [],
      }),
    );
    expect(bankOk.status).toBe(200);
    const { orderId: bankOrderId } = await bankOk.json();
    const bankOrder = await prisma.order.findUniqueOrThrow({ where: { id: bankOrderId } });
    expect(bankOrder.invoiceTitle).toBe('合成测试大学');
    expect(bankOrder.invoiceTaxId).toBe('91000000000000001A');

    // Alipay with payable > 0 also requires corporate invoice fields
    const alipayMissing = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'alipay',
        acceptedLegalIds: [],
      }),
    );
    expect(alipayMissing.status).toBe(400);
    expect(await alipayMissing.json()).toMatchObject({
      code: 'CORPORATE_INVOICE_REQUIRED',
      field: 'invoiceTitle',
    });

    const alipayOk = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'alipay',
        invoiceTitle: '合成医科大学',
        invoiceTaxId: '91110000000000001X',
        acceptedLegalIds: [],
      }),
    );
    expect(alipayOk.status).toBe(200);
    const { orderId: alipayOrderId } = await alipayOk.json();
    const alipayOrder = await prisma.order.findUniqueOrThrow({ where: { id: alipayOrderId } });
    expect(alipayOrder.invoiceTitle).toBe('合成医科大学');
    expect(alipayOrder.invoiceTaxId).toBe('91110000000000001X');

    // 100% Blue Points order is exempt from invoice fields and stores null
    await prisma.user.update({ where: { id: buyer.id }, data: { cashWalletCents: 150000 } });
    const fullBlueOk = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'alipay',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 0,
        requestedCashWalletCents: 100000,
        invoiceTitle: '不应写入全额蓝分单的抬头',
        invoiceTaxId: '91110000000000001X',
        acceptedLegalIds: [],
      }),
    );
    expect(fullBlueOk.status).toBe(200);
    const { orderId: fullBlueOrderId } = await fullBlueOk.json();
    const fullBlueOrder = await prisma.order.findUniqueOrThrow({ where: { id: fullBlueOrderId } });
    expect(fullBlueOrder.total).toBe(0);
    expect(fullBlueOrder.invoiceTitle).toBeNull();
    expect(fullBlueOrder.invoiceTaxId).toBeNull();

    // Admin can update corporate invoice info on non-zero orders, but not on 100% Blue Points orders
    asUser(admin);
    const editFullBlueInvoice = await orderPATCH(
      req(`http://localhost:3000/api/orders/${fullBlueOrderId}`, {
        invoiceTitle: '合成大学',
        invoiceTaxId: '91110000000000001X',
      }, 'PATCH'),
      { params: Promise.resolve({ id: fullBlueOrderId }) },
    );
    expect(editFullBlueInvoice.status).toBe(400);

    const editAlipayInvoice = await orderPATCH(
      req(`http://localhost:3000/api/orders/${alipayOrderId}`, {
        invoiceTitle: '合成大学附属医院',
        invoiceTaxId: '91110000000000003Z',
      }, 'PATCH'),
      { params: Promise.resolve({ id: alipayOrderId }) },
    );
    expect(editAlipayInvoice.status).toBe(200);

    const editBankInvoice = await orderPATCH(
      req(`http://localhost:3000/api/orders/${bankOrderId}`, {
        invoiceTitle: '合成测试医院',
        invoiceTaxId: '91110000000000002Y',
      }, 'PATCH'),
      { params: Promise.resolve({ id: bankOrderId }) },
    );
    expect(editBankInvoice.status).toBe(200);
    const updatedBankOrder = await prisma.order.findUniqueOrThrow({ where: { id: bankOrderId } });
    expect(updatedBankOrder.invoiceTitle).toBe('合成测试医院');
    expect(updatedBankOrder.invoiceTaxId).toBe('91110000000000002Y');
  });

  it('requires corporate invoice fields for customer confirm-items with bank_transfer while keeping admin proxy optional', async () => {
    await prisma.inquiry.create({
      data: {
        id: 'inq-ri-1',
        userId: buyer.id,
        name: 'Synthetic Buyer',
        email: buyer.email,
        phone: '13800000000',
        institution: 'Synthetic University',
        status: 'quote_sent',
        operationLogs: '[]',
      },
    });
    const quote = await prisma.quote.create({
      data: {
        id: 'quote-ri-1',
        inquiryId: 'inq-ri-1',
        version: 1,
        status: 'sent',
        subtotal: 2000,
        sentAt: new Date(),
        items: {
          create: [{
            position: 0,
            productId: 'prod-ri-1',
            catalogNumber: 'SYN-L267',
            name: 'Synthetic Lipid Probe',
            unitPrice: 1000,
            quantity: 2,
            lineTotal: 2000,
          }],
        },
      },
    });

    asUser(buyer);
    const missingInvoice = await confirmQuotePOST(
      req('http://localhost:3000/api/orders/inq-ri-1/confirm-items', {
        itemIndices: [0],
        quantities: { 0: 1 },
        quoteId: quote.id,
        quoteVersion: 1,
        paymentMethod: 'bank_transfer',
      }),
      { params: Promise.resolve({ id: 'inq-ri-1' }) },
    );
    expect(missingInvoice.status).toBe(400);
    expect(await missingInvoice.json()).toMatchObject({ code: 'CORPORATE_INVOICE_REQUIRED' });

    const customerOk = await confirmQuotePOST(
      req('http://localhost:3000/api/orders/inq-ri-1/confirm-items', {
        itemIndices: [0],
        quantities: { 0: 1 },
        quoteId: quote.id,
        quoteVersion: 1,
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成研究所',
        invoiceTaxId: '91110000000000001X',
      }),
      { params: Promise.resolve({ id: 'inq-ri-1' }) },
    );
    expect(customerOk.status).toBe(200);
    const { orderId: custOrderId } = await customerOk.json();
    const custOrder = await prisma.order.findUniqueOrThrow({ where: { id: custOrderId } });
    expect(custOrder.invoiceTitle).toBe('合成研究所');
    expect(custOrder.invoiceTaxId).toBe('91110000000000001X');

    asUser(admin);
    const adminProxyOk = await confirmQuotePOST(
      req('http://localhost:3000/api/orders/inq-ri-1/confirm-items', {
        itemIndices: [0],
        quantities: { 0: 1 },
        quoteId: quote.id,
        quoteVersion: 1,
        paymentMethod: 'bank_transfer',
      }),
      { params: Promise.resolve({ id: 'inq-ri-1' }) },
    );
    expect(adminProxyOk.status).toBe(200);
  });

  it('allows admin to reprice dual-wallet pending orders (0 points & active points) and blocks deleting points adjustments', async () => {
    asUser(buyer);
    // 1. Order with 0 points redeemed (regression scenario from screenshot)
    const zeroPtsRes = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 0,
        requestedCashWalletCents: 0,
        acceptedLegalIds: [],
      }),
    );
    expect(zeroPtsRes.status).toBe(200);
    const { orderId: zeroOrderId } = await zeroPtsRes.json();

    asUser(admin);
    const repriceZero = await orderPATCH(
      req(`http://localhost:3000/api/orders/${zeroOrderId}`, {
        items: [
          {
            productId: 'prod-ri-1',
            catalogNumber: 'SYN-L267',
            name: 'Synthetic Lipid Probe',
            price: 1273.7,
            quantity: 1,
          },
        ],
        confirmWarnings: true,
      }, 'PATCH'),
      { params: Promise.resolve({ id: zeroOrderId }) },
    );
    expect(repriceZero.status, await repriceZero.clone().text()).toBe(200);
    const repricedZero = await prisma.order.findUniqueOrThrow({
      where: { id: zeroOrderId },
      include: { orderItems: true },
    });
    expect(repricedZero.subtotal).toBe(1273.7);
    expect(repricedZero.total).toBe(1273.7);
    expect(repricedZero.orderItems[0].unitPrice).toBe(1273.7);
    expect(repricedZero.rebatePointsEarned).toBe(12737);

    // 2. Order with active green + blue points redeemed
    asUser(buyer);
    const activePtsRes = await ordersPOST(
      req('http://localhost:3000/api/orders', {
        items: [{ productId: 'prod-ri-1', quantity: 1 }],
        paymentMethod: 'bank_transfer',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
        pointsMode: 'dual_wallet',
        requestedRebatePoints: 10000,
        requestedCashWalletCents: 15000,
        acceptedLegalIds: [],
      }),
    );
    expect(activePtsRes.status).toBe(200);
    const { orderId: activeOrderId } = await activePtsRes.json();
    const initialActive = await prisma.order.findUniqueOrThrow({
      where: { id: activeOrderId },
      include: { adjustments: true },
    });
    expect(initialActive.total).toBe(750);

    // Admin cannot manually delete the system-generated points adjustment row
    asUser(admin);
    const rebateAdj = initialActive.adjustments.find((a) => a.type === 'rebate_points_redeem');
    expect(rebateAdj).toBeDefined();
    const deleteAdjRes = await adjustmentDELETE(
      req(`http://localhost:3000/api/admin/orders/${activeOrderId}/adjustments`, {
        adjustmentId: rebateAdj!.id,
      }, 'DELETE'),
      { params: Promise.resolve({ id: activeOrderId }) },
    );
    expect(deleteAdjRes.status).toBe(409);
    expect(await deleteAdjRes.json()).toMatchObject({ error: 'ORDER_AMOUNT_LOCKED' });

    // Admin lowers unit price to ¥700 (cost 600 -> margin 14.29% -> T2: 10% cap = 7000 pts -> excess 3000 green pts refunded)
    const repriceActive = await orderPATCH(
      req(`http://localhost:3000/api/orders/${activeOrderId}`, {
        items: [
          {
            productId: 'prod-ri-1',
            catalogNumber: 'SYN-L267',
            name: 'Synthetic Lipid Probe',
            price: 700,
            quantity: 1,
          },
        ],
        confirmWarnings: true,
      }, 'PATCH'),
      { params: Promise.resolve({ id: activeOrderId }) },
    );
    expect(repriceActive.status, await repriceActive.clone().text()).toBe(200);
    const repricedActive = await prisma.order.findUniqueOrThrow({
      where: { id: activeOrderId },
      include: { orderItems: true, adjustments: true },
    });
    expect(repricedActive.subtotal).toBe(700);
    expect(repricedActive.rebatePointsUsed).toBe(7000);
    expect(repricedActive.cashWalletCentsUsed).toBe(15000);
    expect(repricedActive.total).toBe(480); // 700 - 70 (green) - 150 (blue)
    const buyerAfter = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
    expect(buyerAfter.rebatePoints).toBe(3000);
    expect(buyerAfter.cashWalletCents).toBe(5000);
  });
});
