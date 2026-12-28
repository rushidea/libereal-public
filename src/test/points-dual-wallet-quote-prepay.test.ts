import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';

const authMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth', () => ({
  auth: (...args: unknown[]) => authMock(...args),
}));

import { prisma } from '@/lib/prisma';
import type { PointsTierPolicy } from '@/lib/points-tier-engine';
import { setPointsTierPolicyForTest } from '@/lib/points-tier-policy';
import { POST as quotePOST } from '@/app/api/inquiries/[id]/quote/route';
import { POST as confirmQuotePOST } from '@/app/api/orders/[id]/confirm-items/route';
import { PATCH as orderPATCH } from '@/app/api/orders/[id]/route';
import { POST as settlePOST } from '@/app/api/orders/[id]/prepay-settlement/route';
import { POST as previewPOST } from '@/app/api/orders/[id]/prepay-settlement/preview/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

const QUOTE_SYNTHETIC_POLICY: PointsTierPolicy = {
  version: 'quote-prepay-synthetic-v1',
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

const admin = { id: 'admin_test_id', email: 'admin@test.com', role: 'admin' as const };
const buyer = { id: 'buyer_dual', email: 'q-dual@synthetic.test', role: 'customer' as const };

function asUser(user: typeof admin | typeof buyer) {
  authMock.mockResolvedValue({
    user: {
      id: user.id,
      email: user.email,
      name: user.role === 'admin' ? 'Admin' : 'Synthetic Buyer',
      role: user.role,
      sessionId: `session-${user.id}`,
    },
  });
}

describe('Dual-wallet quote confirm-items & prepay-settlement', () => {
  beforeAll(() => {
    const db = getTestDb();
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='organization_members'").get()) {
      const mig = (name: string) =>
        readFileSync(join(process.cwd(), 'prisma/migrations', name, 'migration.sql'), 'utf8');
      db.exec(
        mig('20260808090000_add_organization_rbac_tables').replace(
          'CREATE TABLE "organizations"',
          'CREATE TABLE IF NOT EXISTS "organizations"',
        ),
      );
      db.exec(mig('20260808110000_update_organization_membership_lifecycle'));
      db.exec(mig('20260809130000_add_member_permission_overrides'));
    }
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
    setPointsTierPolicyForTest(QUOTE_SYNTHETIC_POLICY);

    await prisma.user.update({
      where: { id: buyer.id },
      data: { rebatePoints: 6000, cashWalletCents: 10000 },
    });
    await prisma.researchGroup.create({
      data: {
        id: 'grp-quote',
        name: 'Synthetic Quote Lab',
        status: 'active',
        rebatePoints: 10000,
        cashWalletCents: 20000,
      },
    });
    await prisma.researchGroupMember.create({
      data: { groupId: 'grp-quote', userId: buyer.id, role: 'owner' },
    });
    await prisma.product.create({
      data: {
        id: 'prod-quote-t5',
        name: 'Synthetic Quote Product',
        catalogNumber: 'SYN-Q-T5',
        brand: 'Synthetic Brand',
        price: 500,
        costPrice: 380, // (500-380)/500 = 24% -> T5
        costTaxBasis: 'included',
      },
    });
    await prisma.inquiry.create({
      data: {
        id: 'inq-dual',
        user: { connect: { id: buyer.id } },
        name: 'Synthetic Buyer',
        email: buyer.email,
        phone: '13800000000',
        institution: 'Synthetic University',
        status: 'pending_quote',
        operationLogs: '[]',
        inquiryItems: {
          create: {
            id: 'inq-dual-item-0',
            position: 0,
            productId: 'prod-quote-t5',
            catalogNumber: 'SYN-Q-T5',
            name: 'Synthetic Quote Product',
            unitPrice: 500,
            quantity: 2,
            lineTotal: 1000,
          },
        },
      },
    });
  });

  async function sendQuote() {
    asUser(admin);
    const res = await quotePOST(
      new NextRequest('http://localhost:3000/api/inquiries/inq-dual/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ productId: 'prod-quote-t5', catalogNumber: 'SYN-Q-T5', name: 'Synthetic Quote Product', price: 500, quantity: 2 }],
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(res.status).toBe(200);
    const quote = await prisma.quote.findFirstOrThrow({ where: { inquiryId: 'inq-dual' } });
    return quote.id;
  }

  it('supports dual_wallet mode on customer confirm-items and locks snapshots without leaking cost', async () => {
    const quoteId = await sendQuote();
    asUser(buyer);

    // Line total = 1000.00 (100000 cents), cost = 76000 -> T5 (24% margin, cap 10% = 10000 pts, rebate 6%)
    const res = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 2 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'cust-dual-confirm-1',
          acceptedLegalIds: ['site-sales-terms', 'customer-purchase'],
          paymentMethod: 'alipay',
          invoiceTitle: '合成测试大学',
          invoiceTaxId: '91110000000000001X',
          pointsMode: 'dual_wallet',
          walletSource: 'personal',
          requestedRebatePoints: 15000, // caps at personal 6000 (never touches group)
          requestedCashWalletCents: 15000, // caps at personal 10000 (never touches group)
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const json = await res.json();

    expect(json.dualWallet.totals).toEqual({
      linePayableCents: 100000,
      maxOrderRebateRedeemPoints: 10000,
      redeemedRebatePoints: 6000,
      personalRebatePointsUsed: 6000,
      groupRebatePointsUsed: 0,
      cashWalletCentsUsed: 10000,
      personalCashWalletCentsUsed: 10000,
      groupCashWalletCentsUsed: 0,
      externalCashPaidCents: 84000,
      earnedRebatePoints: 5640, // (100000 - 6000) * 6% = 5640
    });
    const serialized = JSON.stringify(json.dualWallet);
    expect(serialized).not.toContain('resolvedUnitCostCents');
    expect(serialized).not.toContain('realTimeMarginBps');
    expect(serialized).not.toContain('"tier"');

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
    const dbGroup = await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-quote' } });
    expect(dbUser.rebatePoints).toBe(0);
    expect(dbUser.cashWalletCents).toBe(0);
    expect(dbGroup.rebatePoints).toBe(10000);
    expect(dbGroup.cashWalletCents).toBe(20000);

    const dbOrder = await prisma.order.findUniqueOrThrow({
      where: { id: json.orderId },
      include: { orderItems: true },
    });
    expect(dbOrder.total).toBe(840);
    expect(dbOrder.rebatePointsUsed).toBe(6000);
    expect(dbOrder.cashWalletCentsUsed).toBe(10000);
    expect(dbOrder.orderItems[0].marginTier).toBe('T5');
  });

  it('rejects admin proxy deduction or mixed legacy + dual-wallet params on confirm-items', async () => {
    const quoteId = await sendQuote();

    // Admin cannot pass requestedRebatePoints > 0
    const adminAttempt = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 2 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'admin-dual-block',
          paymentMethod: 'alipay',
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 100,
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(adminAttempt.status).toBe(400);

    // Customer cannot mix legacy personalPoints and dual-wallet params
    asUser(buyer);
    const mixedAttempt = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 2 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'mixed-block',
          paymentMethod: 'alipay',
          personalPoints: 10,
          requestedRebatePoints: 100,
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(mixedAttempt.status).toBe(400);
  });

  it('previews, applies idempotently, re-adjusts cleanly, and blocks legacy points on prepay-settlement', async () => {
    const quoteId = await sendQuote();
    await prisma.coupon.create({
      data: {
        id: 'coup-200',
        name: '满500减200',
        type: 'threshold',
        threshold: 500,
        discount: 200,
        approvalStatus: 'auto',
        instances: {
          create: {
            id: 'inst-save200',
            userId: buyer.id,
            code: 'SAVE200',
            status: 'active',
            issueApprovalStatus: 'auto',
          },
        },
      },
    });

    // Admin proxy-accepts without deducting points
    asUser(admin);
    const acceptRes = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 2 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'proxy-dual-base',
          paymentMethod: 'alipay',
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(acceptRes.status).toBe(200);
    const { orderId } = await acceptRes.json();

    // Buyer previews dual-wallet + coupon SAVE200:
    // Net linePayable = 1000 - 200 = 800.00 (80000 cents), cost = 76000 -> margin (80000-76000)/80000 = 5.00% -> T1!
    // T1 cap = 0%, rebate = 1%!
    asUser(buyer);
    const prevRes = await previewPOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 5000,
          requestedCashWalletCents: 10000,
          couponCode: 'SAVE200',
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(prevRes.status, await prevRes.clone().text()).toBe(200);
    const prevJson = await prevRes.json();
    expect(prevJson.total).toBe(700); // 800 - 100 cashWallet (0 rebate cap on T1!)
    expect(prevJson.dualWallet.totals.redeemedRebatePoints).toBe(0);
    expect(prevJson.dualWallet.totals.cashWalletCentsUsed).toBe(10000);
    expect(prevJson.dualWallet.totals.earnedRebatePoints).toBe(800); // 80000 * 1% = 800

    // Preview does not mutate balances
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).cashWalletCents).toBe(10000);

    // Apply dual-wallet settlement with Idempotency-Key
    const apply1 = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-dual-1' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 5000,
          requestedCashWalletCents: 10000,
          couponCode: 'SAVE200',
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(apply1.status, await apply1.clone().text()).toBe(200);
    expect((await apply1.json()).order.total).toBe(700);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).cashWalletCents).toBe(0);

    // Replay same key -> unchanged
    const replay1 = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-dual-1' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 5000,
          requestedCashWalletCents: 10000,
          couponCode: 'SAVE200',
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(replay1.status).toBe(200);
    expect(await replay1.json()).toMatchObject({ replayed: true, unchanged: true });

    // Remove coupon and change cash wallet -> margin goes back to T5 (24%), previous 10000 cashWallet released cleanly
    const apply2 = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-dual-2' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 5000,
          requestedCashWalletCents: 5000,
          couponCode: '',
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(apply2.status, await apply2.clone().text()).toBe(200);
    const apply2Json = await apply2.json();
    expect(apply2Json.order.total).toBe(900); // 1000 - 50 rebate - 50 cashWallet
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).rebatePoints).toBe(1000);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).cashWalletCents).toBe(5000);

    // Reject legacy personalPoints on an already-dual-wallet order
    const legacyAttempt = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ personalPoints: 10 }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(legacyAttempt.status).toBe(400);
    expect(await legacyAttempt.json()).toMatchObject({ code: 'DUAL_WALLET_ORDER_LEGACY_POINTS_FORBIDDEN' });

    // Switch strictly between group wallet and personal wallet (no mixing)
    const useGroupWallet = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-dual-3' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 10000,
          requestedCashWalletCents: 0,
          walletSource: 'group',
          couponCode: '',
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(useGroupWallet.status).toBe(200);
    const useGroupJson = await useGroupWallet.json();
    expect(useGroupJson.order.pointsGroupId).toBe('grp-quote');
    expect(useGroupJson.dualWallet.totals.groupRebatePointsUsed).toBe(10000);
    expect(useGroupJson.dualWallet.totals.personalRebatePointsUsed).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).rebatePoints).toBe(6000);
    expect((await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-quote' } })).rebatePoints).toBe(0);

    const switchToPersonal = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-dual-4' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 10000,
          requestedCashWalletCents: 0,
          walletSource: 'personal',
          couponCode: '',
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(switchToPersonal.status).toBe(200);
    const toggleJson = await switchToPersonal.json();
    expect(toggleJson.unchanged).toBe(false);
    expect(toggleJson.order.pointsGroupId).toBeNull();
    expect(toggleJson.dualWallet.totals.personalRebatePointsUsed).toBe(6000);
    expect(toggleJson.dualWallet.totals.groupRebatePointsUsed).toBe(0);
    expect((await prisma.researchGroup.findUniqueOrThrow({ where: { id: 'grp-quote' } })).rebatePoints).toBe(10000);

    // Reject Blue Points on third-party orders in confirm-items & prepay-settlement while allowing Green Points
    // (covered in dedicated test below after fresh inquiry setup)

    // Admin CAN reprice items on an unpaid/pending dual-wallet order and re-allocate snapshots/wallets cleanly
    asUser(admin);
    const editItemsAttempt = await orderPATCH(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ catalogNumber: 'SYN-Q-T5', name: 'Synthetic Quote Product', quantity: 1, unitPrice: 500 }],
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(editItemsAttempt.status, await editItemsAttempt.clone().text()).toBe(200);
    const repricedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { orderItems: true, adjustments: true },
    });
    // At ¥500 on T5 (10% cap = 5000 pts), excess 1000 pts are refunded -> total = ¥450
    expect(repricedOrder.subtotal).toBe(500);
    expect(repricedOrder.total).toBe(450);
    expect(repricedOrder.rebatePointsUsed).toBe(5000);
    expect(repricedOrder.orderItems[0].unitPrice).toBe(500);
    expect(repricedOrder.orderItems[0].rebatePointsAllocated).toBe(5000);
    expect(repricedOrder.rebatePointsEarned).toBe(repricedOrder.orderItems[0].rebatePointsEarned);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).rebatePoints).toBe(1000);

    // Lowering price further to ¥420 (margin 9.5% -> T2, 2% cap = 840 pts) refunds another 4160 green points
    const lowerAgain = await orderPATCH(
      new NextRequest(`http://localhost:3000/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ catalogNumber: 'SYN-Q-T5', name: 'Synthetic Quote Product', quantity: 1, unitPrice: 420 }],
        }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(lowerAgain.status).toBe(200);
    const loweredOrder = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(loweredOrder.rebatePointsUsed).toBe(840);
    expect(loweredOrder.total).toBe(411.6);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).rebatePoints).toBe(5160);
  });

  it('blocks org co-member from spending another user’s dual wallet when confirming their org inquiry', async () => {
    const db = getTestDb();
    const actor = { id: 'buyer_org_actor', email: 'actor@synthetic.test', role: 'customer' as const };
    seedUser(db, { id: actor.id, email: actor.email, name: 'Org Actor', role: 'customer' });
    await prisma.organization.create({
      data: { id: 'org-cross', name: 'Synthetic Org', ownerUserId: actor.id, status: 'active' },
    });
    await prisma.organizationMember.create({
      data: { id: 'mem-actor', organizationId: 'org-cross', userId: actor.id, status: 'active' },
    });
    await prisma.inquiry.update({
      where: { id: 'inq-dual' },
      data: { ownerScope: 'organization', organizationId: 'org-cross' },
    });
    const quoteId = await sendQuote();

    authMock.mockResolvedValue({
      user: { id: actor.id, email: actor.email, name: 'Org Actor', role: 'customer', sessionId: 'sess-actor' },
    });
    const crossAttempt = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 2 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'cross-user-dual',
          paymentMethod: 'alipay',
          pointsMode: 'dual_wallet',
          requestedRebatePoints: 100,
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(crossAttempt.status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).rebatePoints).toBe(6000);
  });

  it('blocks Blue Points on third-party orders in confirm-items & prepay-settlement while allowing Green Points', async () => {
    await prisma.creditAccount.create({
      data: { userId: buyer.id, baseLimit: 50000, usedAmount: 0, status: 'active' },
    });
    const quoteId = await sendQuote();

    asUser(buyer);
    const thirdPartyConfirmBlue = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 1 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'cust-3p-blue-block',
          paymentMethod: 'rjmart',
          pointsMode: 'dual_wallet',
          requestedCashWalletCents: 100,
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(thirdPartyConfirmBlue.status).toBe(400);
    expect(await thirdPartyConfirmBlue.json()).toMatchObject({ code: 'BLUE_POINTS_THIRD_PARTY_FORBIDDEN' });

    asUser(admin);
    const proxyCasmartRes = await confirmQuotePOST(
      new NextRequest('http://localhost:3000/api/orders/inq-dual/confirm-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemIndices: [0],
          quantities: { 0: 2 },
          quoteId,
          quoteVersion: 1,
          acceptanceAttemptId: 'proxy-casmart-dual',
          paymentMethod: 'casmart',
        }),
      }),
      { params: Promise.resolve({ id: 'inq-dual' }) },
    );
    expect(proxyCasmartRes.status).toBe(200);
    const casmartOrderId = (await proxyCasmartRes.json()).orderId as string;

    asUser(buyer);
    const casmartBlueBlocked = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${casmartOrderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedCashWalletCents: 100,
          requestedRebatePoints: 0,
        }),
      }),
      { params: Promise.resolve({ id: casmartOrderId }) },
    );
    expect(casmartBlueBlocked.status).toBe(400);
    expect(await casmartBlueBlocked.json()).toMatchObject({ code: 'BLUE_POINTS_THIRD_PARTY_FORBIDDEN' });

    const casmartGreenAllowed = await settlePOST(
      new NextRequest(`http://localhost:3000/api/orders/${casmartOrderId}/prepay-settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-casmart-green' },
        body: JSON.stringify({
          pointsMode: 'dual_wallet',
          requestedCashWalletCents: 0,
          requestedRebatePoints: 1000,
        }),
      }),
      { params: Promise.resolve({ id: casmartOrderId }) },
    );
    expect(casmartGreenAllowed.status).toBe(200);
    expect((await casmartGreenAllowed.json()).order.total).toBe(990);
  });
});
