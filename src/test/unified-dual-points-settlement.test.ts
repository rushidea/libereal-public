import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
vi.mock('@/lib/security/security-session-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/security/security-session-service')>();
  return {
    ...actual,
    getSecuritySessionState: vi.fn().mockResolvedValue({ known: true, active: true }),
    touchSecuritySession: vi.fn().mockResolvedValue(true),
    hasRecentSecuritySessionMfa: vi.fn().mockResolvedValue(false),
  };
});
vi.mock('@/lib/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/session')>()),
  requireAdminStepUp: mocks.requireAdminStepUp,
}));
vi.mock('@/lib/product-filter-cache', () => ({ invalidateProductFilters: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { prisma } from '@/lib/prisma';
import { finishCustomerReceivable } from '@/lib/customer-credit';
import {
  checkOrderGreenRebateSettlementEligibility,
  creditOrderPendingRebatePoints,
  settleEligiblePendingRebatePoints,
} from '@/lib/points-dual-wallet-service';
import { POST as injectPOST } from '@/app/api/admin/points/inject/route';
import { POST as adjustPOST } from '@/app/api/admin/points/adjust/route';
import { GET as logsGET } from '@/app/api/admin/points/logs/route';
import { PATCH as userPATCH } from '@/app/api/admin/users/[id]/route';
import { POST as redeemPOST } from '@/app/api/points/redeem/route';
import { PATCH as redemptionPATCH } from '@/app/api/admin/points/redemptions/[id]/route';
import { GET as listProductsGET, POST as createProductPOST, PUT as updateProductPUT } from '@/app/api/admin/products/route';
import { GET as getProductGET } from '@/app/api/admin/products/[id]/route';
import { GET as getAdminOrderGET } from '@/app/api/admin/orders/[id]/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

function req(url: string, body?: object, method = body ? 'POST' : 'GET'): NextRequest {
  return new NextRequest(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

function asAdmin() {
  mocks.auth.mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  });
  mocks.requireAdminStepUp.mockResolvedValue(null);
}

function asBuyer(id = 'buyer-1', email = 'buyer1@test.com') {
  mocks.auth.mockResolvedValue({
    user: { id, email, name: 'Buyer', role: 'customer', sessionId: 'session-buyer' },
  });
}

describe('Unified Green/Blue Points & 30-day Settlement Gate', () => {
  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    clearAllTables(getTestDb());
    seedAdmin(getTestDb());
    seedUser(getTestDb(), { id: 'buyer-1', email: 'buyer1@test.com', name: '林科研', points: 50, tier: 'tier-2' });
    asAdmin();
  });

  it('enforces paid + completed + 30-day post-receipt + closed after-sale gate for Green Point defrost', async () => {
    const day0 = new Date('2026-10-01T00:00:00.000Z');
    const day29 = new Date('2026-10-30T23:59:59.000Z');
    const day31 = new Date('2026-11-02T00:00:00.000Z');

    const order = await prisma.order.create({
      data: {
        id: 'ord-gate-1',
        email: 'buyer1@test.com',
        customer: { connect: { id: 'buyer-1' } },
        subtotal: 500,
        total: 500,
        status: 'completed',
        paymentMethod: 'alipay',
        paidAt: null,
        rebatePointsPolicyVersion: 'v-test',
        rebatePointsEarned: 1200,
        orderItems: {
          create: {
            id: 'oi-gate-1',
            position: 0,
            name: 'Synthetic Antibody',
            unitPrice: 500,
            quantity: 1,
            marginTier: 'T5',
            realTimeMarginBps: 2500,
            rebatePointsAllocated: 0,
            cashWalletCentsAllocated: 0,
            lineCashPaidCents: 50000,
            rebatePointsEarned: 1200,
          },
        },
        statusHistory: {
          create: {
            fromStatus: 'shipped',
            toStatus: 'completed',
            actorId: 'admin_test_id',
            actorEmail: 'admin@test.com',
            createdAt: day0,
          },
        },
        receivable: {
          create: {
            id: 'ar-gate-1',
            user: { connect: { id: 'buyer-1' } },
            amount: 500,
            status: 'open',
            confirmedAt: day0,
          },
        },
        afterSaleCases: {
          create: {
            id: 'as-gate-1',
            orderItemId: 'oi-gate-1',
            quantity: 1,
            issue: 'quality',
            channel: 'web',
            report: '待排查',
            reportedAt: day0,
            sourceReference: 'ref-1',
            sourceSha256: 'sha-1',
            sourceRow: 1,
            sourceKey: 'key-1',
            createdBy: 'admin_test_id',
            customerState: 'reported',
          },
        },
      },
    });

    await prisma.$transaction((tx) => creditOrderPendingRebatePoints(tx, { orderId: order.id, userId: 'buyer-1' }));

    // 1. Unpaid blocks even after 31 days
    expect(await checkOrderGreenRebateSettlementEligibility(prisma, order.id, day31)).toMatchObject({
      eligible: false,
      reason: 'order_unpaid',
    });

    // 2. Payment received on Day 0: receivable paid, order.paidAt set, legacy User.points untouched (no order_credit)
    const ar = await prisma.accountReceivable.findUniqueOrThrow({ where: { orderId: order.id } });
    await prisma.$transaction((tx) => finishCustomerReceivable(tx, ar, day0, 'admin_test_id'));

    const userAfterPay = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-1' } });
    expect(userAfterPay.points).toBe(50); // legacy untouched
    expect(userAfterPay.pendingRebatePoints).toBe(1200);
    expect(userAfterPay.rebatePoints).toBe(0);
    expect(await prisma.pointsLog.count({ where: { relatedId: order.id, type: 'order_credit' } })).toBe(0);

    // 3. Day 29 (< 30 days) blocks
    expect(await checkOrderGreenRebateSettlementEligibility(prisma, order.id, day29)).toMatchObject({
      eligible: false,
      reason: 'within_complaint_window',
    });

    // 4. Day 31 with open AfterSaleCase blocks
    expect(await checkOrderGreenRebateSettlementEligibility(prisma, order.id, day31)).toMatchObject({
      eligible: false,
      reason: 'open_after_sale_case',
    });
    expect(await settleEligiblePendingRebatePoints(day31)).toMatchObject({ settledOrders: 0, settledPoints: 0 });

    // 5. Close AfterSaleCase -> Day 31 settles idempotently into rebatePoints with expiresAt
    await prisma.afterSaleCase.update({ where: { id: 'as-gate-1' }, data: { customerState: 'closed' } });
    const run1 = await settleEligiblePendingRebatePoints(day31);
    const run2 = await settleEligiblePendingRebatePoints(day31);
    expect(run1).toEqual({ scanned: 1, settledOrders: 1, settledPoints: 1200, skipped: 0 });
    expect(run2).toEqual({ scanned: 0, settledOrders: 0, settledPoints: 0, skipped: 0 });

    const finalUser = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-1' } });
    expect(finalUser.pendingRebatePoints).toBe(0);
    expect(finalUser.rebatePoints).toBe(1200);

    // Verify GET /api/admin/orders/[id] exposes dual-wallet item fields
    const adminOrderRes = await getAdminOrderGET(
      req(`http://localhost/api/admin/orders/${order.id}`),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(adminOrderRes.status).toBe(200);
    const adminOrderJson = await adminOrderRes.json();
    expect(adminOrderJson.order.items[0]).toMatchObject({
      marginTier: 'T5',
      rebatePointsEarned: 1200,
      returnedQuantity: 0,
    });
  });

  it('supports Blue Point forward inject & decimal reverse with mandatory reason and logs filter', async () => {
    await prisma.researchGroup.create({
      data: { id: 'grp-blue', name: '张教授课题组', status: 'active', locked: true, cashWalletCents: 500 },
    });

    // Reject rebate_points in /inject
    const wrongWallet = await injectPOST(req('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'buyer-1',
      walletType: 'rebate_points',
      bluePoints: '1.11',
    }));
    expect(wrongWallet.status).toBe(400);

    // Inject 12.34 Blue Points by email -> 1234 cents
    const fwdRes = await injectPOST(req('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      email: 'BUYER1@test.com',
      bluePoints: '12.34',
      reason: '线下对公预充值',
    }));
    expect(fwdRes.status).toBe(200);
    expect(await fwdRes.json()).toMatchObject({
      ok: true,
      direction: 'inject',
      walletType: 'cash_wallet',
      amountCents: 1234,
      points: 1234,
      oldBalance: 0,
      newBalance: 1234,
    });

    // Reverse without reason -> 400
    const noReasonRes = await injectPOST(req('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'buyer-1',
      direction: 'reverse',
      bluePoints: '1.11',
      reason: '   ',
    }));
    expect(noReasonRes.status).toBe(400);

    // Reverse > balance -> 400
    const overRes = await injectPOST(req('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'buyer-1',
      direction: 'reverse',
      bluePoints: '99.00',
      reason: '超额冲红测试',
    }));
    expect(overRes.status).toBe(400);

    // Reverse 1.11 -> 1123 cents remaining, creates admin_inject_reverse & audit points.injection_reversed
    const revRes = await injectPOST(req('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'buyer-1',
      direction: 'reverse',
      bluePoints: '1.11',
      reason: '录入多写 1.11 蓝分冲红',
    }));
    expect(revRes.status).toBe(200);
    expect(await revRes.json()).toMatchObject({
      ok: true,
      direction: 'reverse',
      walletType: 'cash_wallet',
      amountCents: 111,
      oldBalance: 1234,
      newBalance: 1123,
    });

    // Reverse group 1.00 -> 400 cents remaining
    const grpRev = await injectPOST(req('http://localhost/api/admin/points/inject', {
      targetType: 'group',
      groupId: 'grp-blue',
      direction: 'reverse',
      amountCents: 100,
      reason: '课题组退回误注入蓝分',
    }));
    expect(grpRev.status).toBe(200);
    expect((await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-blue' } })).cashWalletCents).toBe(400);

    // Logs filter type=inject finds personal inject/reverse plus group reverse
    const logsRes = await logsGET(req('http://localhost/api/admin/points/logs?type=inject&walletType=cash_wallet'));
    const logsJson = await logsRes.json();
    expect(logsJson.total).toBe(3);
    expect(logsJson.logs.map((l: { type: string }) => l.type).sort()).toEqual([
      'admin_inject',
      'admin_inject_reverse',
      'group_admin_inject_reverse',
    ]);

    const audit = await prisma.auditLog.findFirst({ where: { action: 'points.injection_reversed', targetId: 'buyer-1' } });
    expect(audit).not.toBeNull();
  });

  it('routes adjust to Green Points only, rejects Blue Point edits in user editor, and runs loyalty redeem on rebatePoints', async () => {
    // /adjust rejects cash_wallet
    const badAdjust = await adjustPOST(req('http://localhost/api/admin/points/adjust', {
      userId: 'buyer-1',
      delta: 100,
      walletType: 'cash_wallet',
      reason: '错用入口',
    }));
    expect(badAdjust.status).toBe(400);

    // /adjust defaults to rebate_points
    const goodAdjust = await adjustPOST(req('http://localhost/api/admin/points/adjust', {
      userId: 'buyer-1',
      delta: 500,
      reason: '活动奖励绿色积分',
    }));
    expect(goodAdjust.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-1' } })).rebatePoints).toBe(500);

    // /admin/users/[id] blocks direct cashWalletCents/bluePoints edit, allows rebatePoints edit
    const blockedBlueEdit = await userPATCH(
      req('http://localhost/api/admin/users/buyer-1', { cashWalletCents: 999 }, 'PATCH'),
      { params: Promise.resolve({ id: 'buyer-1' }) },
    );
    expect(blockedBlueEdit.status).toBe(400);

    const okGreenEdit = await userPATCH(
      req('http://localhost/api/admin/users/buyer-1', { rebatePoints: 600 }, 'PATCH'),
      { params: Promise.resolve({ id: 'buyer-1' }) },
    );
    expect(okGreenEdit.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-1' } })).rebatePoints).toBe(600);

    // Redeem loyalty product spends rebatePoints (leaving legacy 50 untouched)
    getTestDb().prepare(`
      INSERT INTO PointsProduct (id, name, category, pointsCost, stock, isActive, createdAt, updatedAt)
      VALUES ('pp-green', '精美移液架', 'virtual', 250, 5, 1, datetime('now'), datetime('now'))
    `).run();
    asBuyer('buyer-1', 'buyer1@test.com');
    const redeemRes = await redeemPOST(req('http://localhost/api/points/redeem', { productId: 'pp-green' }));
    expect(redeemRes.status).toBe(200);
    const redeemJson = await redeemRes.json();
    expect(redeemJson).toMatchObject({ success: true, newPoints: 350, newRebatePoints: 350 });

    const buyerAfterRedeem = await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-1' } });
    expect(buyerAfterRedeem.rebatePoints).toBe(350);
    expect(buyerAfterRedeem.points).toBe(50);

    // Admin cancel redemption restores rebatePoints
    asAdmin();
    const cancelRes = await redemptionPATCH(
      req(`http://localhost/api/admin/points/redemptions/${redeemJson.redemptionId}`, { status: 'cancelled' }, 'PATCH'),
      { params: Promise.resolve({ id: redeemJson.redemptionId }) },
    );
    expect(cancelRes.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 'buyer-1' } })).rebatePoints).toBe(600);
  });

  it('persists and redacts product/variant costTaxBasis and costVatRate by cost permission', async () => {
    const createRes = await createProductPOST(req('http://localhost/api/admin/products', {
      catalogNumber: 'TAX-001',
      name: '合成含税品',
      brand: 'LIB-TEST',
      price: 200,
      costPrice: 120,
      costTaxBasis: 'excluded',
      costVatRate: 0.13,
      variants: [
        { catalogNumber: 'TAX-001-S', spec: '100uL', price: 200, costPrice: 110, costTaxBasis: 'included', costVatRate: 0.06 },
      ],
    }));
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).product;
    expect(created).toMatchObject({ costTaxBasis: 'excluded', costVatRate: 0.13 });
    expect(created.variants[0]).toMatchObject({ costTaxBasis: 'included', costVatRate: 0.06 });

    // Update via PUT and verify list + get retain tax metadata for super admin
    const putRes = await updateProductPUT(req('http://localhost/api/admin/products', {
      id: created.id,
      costTaxBasis: 'included',
      costVatRate: 0.09,
    }, 'PUT'));
    expect(putRes.status).toBe(200);
    expect((await putRes.json()).product).toMatchObject({ costTaxBasis: 'included', costVatRate: 0.09 });

    const listRes = await listProductsGET(req('http://localhost/api/admin/products?search=TAX-001'));
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).products[0]).toMatchObject({ costTaxBasis: 'included', costVatRate: 0.09 });

    // Downgrade admin to products.read only (no pricing/finance read) -> costTaxBasis & costVatRate must be redacted
    const db = getTestDb();
    seedUser(db, { id: 'reader_only', email: 'reader@test.com', name: 'Reader', role: 'admin' });
    db.prepare(`INSERT INTO AdminRole (id, key, name, description, updatedAt) VALUES ('role_prod_reader_only', 'prod_reader_only', '商品只读', '', datetime('now'))`).run();
    db.prepare(`INSERT OR IGNORE INTO AdminPermission (id, key, resource, action, name) VALUES ('perm_products_read', 'products.read', 'products', 'read', 'products.read')`).run();
    db.prepare(`INSERT OR IGNORE INTO AdminRolePermission (roleId, permissionId) SELECT 'role_prod_reader_only', id FROM AdminPermission WHERE key = 'products.read'`).run();
    db.prepare(`INSERT INTO AdminUserRole (userId, roleId) VALUES ('reader_only', 'role_prod_reader_only')`).run();
    mocks.auth.mockResolvedValue({
      user: { id: 'reader_only', email: 'reader@test.com', name: 'Reader', role: 'admin', sessionId: 's-reader' },
    });

    const restrictedList = await (await listProductsGET(req('http://localhost/api/admin/products?search=TAX-001'))).json();
    expect(restrictedList.products[0]).not.toHaveProperty('costTaxBasis');
    expect(restrictedList.products[0]).not.toHaveProperty('costVatRate');

    const restrictedDetail = await (await getProductGET(
      req(`http://localhost/api/admin/products/${created.id}`),
      { params: Promise.resolve({ id: created.id }) },
    )).json();
    expect(restrictedDetail.product).not.toHaveProperty('costTaxBasis');
    expect(restrictedDetail.product).not.toHaveProperty('costVatRate');
    expect(restrictedDetail.product.variants[0]).not.toHaveProperty('costTaxBasis');
    expect(restrictedDetail.product.variants[0]).not.toHaveProperty('costVatRate');
  });
});
