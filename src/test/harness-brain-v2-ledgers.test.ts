import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as calendar } from '@/app/api/internal/harness/v2/read/calendar/route';
import { GET as finance } from '@/app/api/internal/harness/v2/read/finance/route';
import { GET as marketing } from '@/app/api/internal/harness/v2/read/marketing/route';
import { GET as operations } from '@/app/api/internal/harness/v2/read/operations/route';
import { GET as users } from '@/app/api/internal/harness/v2/read/users/route';
import * as ledgerSource from '@/lib/harness-tools/brain-v2-ledger-source';
import { prisma } from '@/lib/prisma';
import { closeTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture as f, seedV2Order, seedV2Records, v2Request } from './harness-brain-v2-fixture';

const day = 86_400_000;
const now = new Date('2040-06-10T03:00:00Z');
const date = (days: number) => new Date(now.getTime() + days * day);

beforeEach(() => {
  clearV2Database();
  configureV2();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
});

async function read(response: Response) {
  const raw = await response.text();
  expect(response.status, raw).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toBeNull();
  const body = JSON.parse(raw);
  expect(body).toMatchObject({ ok: true, schemaVersion: 2, region: 'cn' });
  return { raw, data: body.data };
}

describe.each([
  ['operations', operations, ''],
  ['marketing', marketing, ''],
  ['finance', finance, ''],
  ['calendar', calendar, '?startDate=2040-06-10&endDate=2040-06-12'],
] as const)('%s machine-only access', (tool, route, query) => {
  const path = 'read/' + tool + query;
  it('rejects missing and legacy credentials plus browser credentials', async () => {
    expect((await route(v2Request(path, { token: null }))).status).toBe(401);
    expect((await route(v2Request(path, { credential: 'legacy' }))).status).toBe(403);
    expect((await route(v2Request(path, { headers: { Cookie: 'session=synthetic' } }))).status).toBe(403);
    expect((await route(v2Request(path, { headers: { Authorization: 'Bearer synthetic-browser' } }))).status).toBe(403);
  });

  it('rejects unknown query parameters', async () => {
    const response = await route(v2Request(path + (query ? '&' : '?') + 'unknown=1'));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: 'INVALID_BRAIN_V2_REQUEST' });
  });
});

it('reads operations queues, preserves the approval version and excludes task secrets', async () => {
  await seedV2Records();
  await seedV2Order();
  await prisma.researchGroup.create({ data: { id: 'synthetic-group-pending', name: 'Synthetic Pending Lab' } });
  const user = await prisma.user.create({ data: {
    name: 'Synthetic Pending User', email: 'pending@example.invalid', approvalStatus: 'pending', registrationStage: 'formal',
    institutionName: f.institution, researchGroupMembership: { create: { groupId: 'synthetic-group-pending' } },
  } });
  await prisma.organization.create({ data: { name: 'Synthetic Pending Organization', ownerUserId: user.id } });
  await prisma.backgroundTask.createMany({ data: [
    { id: 'synthetic-failed-task', type: 'harness.brain.review.prepare_purchase_order', status: 'failed', updatedAt: now,
      payload: JSON.stringify({ subjectId: f.orderId, secret: 'synthetic-hidden-payload' }), lastError: 'synthetic-hidden-error' },
    { id: 'synthetic-pending-task', type: 'email.send', status: 'pending', updatedAt: date(-1), payload: '{}' },
    { id: 'synthetic-done-task', type: 'order.purchase_prepare', status: 'succeeded', payload: '{}' },
  ] });
  await prisma.shipmentTracking.create({ data: {
    id: 'synthetic-tracking', orderId: f.orderId, waybillNo: 'SYNTHETIC-WAYBILL-4321', isException: true,
    carrierCode: 'synthetic-carrier', exceptionReasonCode: 'DELIVERY_EXCEPTION', latestAcceptTime: now,
    latestRemark: 'synthetic-hidden-tracking-remark',
  } });
  await prisma.afterSaleCase.create({ data: {
    id: 'synthetic-after-sales', orderId: f.orderId, orderItemId: f.orderItemId, quantity: 1, relatedCents: 1234,
    issue: 'synthetic_issue', channel: 'synthetic', report: 'synthetic-hidden-report', reportedAt: now,
    sourceReference: 'Synthetic document', sourceSha256: 'synthetic-hash', sourceRow: 1, sourceKey: 'synthetic-sale-key', createdBy: f.actor.id,
  } });

  const { raw, data } = await read(await operations(v2Request('read/operations?limit=1')));
  expect(data.summary).toEqual({ actionableTasks: 1, failedTasks: 1, logisticsExceptions: 1, openAfterSales: 1,
    pendingFormalUsers: 1, pendingResearchGroups: 1, pendingOrganizations: 1 });
  expect(data.tasks).toMatchObject({ page: 1, limit: 1, hasMore: true, rows: [{
    id: 'synthetic-failed-task', category: 'order_purchase', status: 'failed', subjectKind: 'order', subjectId: f.orderId,
    title: '订单与采购待办', errorSummary: '后台任务执行失败，请到管理后台查看详情。',
  }] });
  const page2 = await read(await operations(v2Request('read/operations?page=2&limit=1')));
  expect(page2.data.tasks).toMatchObject({ hasMore: false, rows: [{
    id: 'synthetic-pending-task', category: 'delivery', title: '发送消息与催办提醒', errorSummary: null,
  }] });
  expect(page2.data.logisticsExceptions.rows).toEqual([]);
  expect(page2.data.summary).toEqual(data.summary);
  expect(data.logisticsExceptions.rows).toMatchObject([{
    trackingTail: '4321', customerInstitution: f.institution, exceptionText: '派送异常',
  }]);
  expect(data.afterSales.rows).toMatchObject([{ id: 'synthetic-after-sales', claimAmountCents: 1234 }]);
  expect(data.pendingGroups.rows).toMatchObject([{ name: 'Synthetic Pending Lab', memberCount: 1, institution: f.institution }]);
  const baseline = await read(await users(v2Request('read/users?approvalStatus=pending')));
  expect(data.pendingUsers.rows).toMatchObject([{ id: user.id, emailDomain: 'example.invalid', expectedVersion: baseline.data.users.rows[0].expectedVersion }]);
  expect(data.pendingUsers.rows[0].expectedVersion).toMatch(/^[a-f0-9]{64}$/);
  for (const secret of ['synthetic-hidden-', 'SYNTHETIC-WAYBILL-4321', 'pending@example.invalid', 'synthetic-stored-password']) {
    expect(raw).not.toContain(secret);
  }
});

it('localizes logistics exception codes and safely handles unknown or missing reasons', async () => {
  await seedV2Records();
  await seedV2Order();
  const cases = [
    ['DELAYED', '运输延误'],
    ['TRANSIT_DELAY', '运输延误'],
    ['DAMAGED', '包裹破损'],
    ['LOST', '包裹疑似遗失'],
    ['RETURNED', '退回异常'],
    ['ADDRESS_EXCEPTION', '收货地址异常'],
    ['TEMP_EXCEPTION', '冷链温控异常'],
    ['COLD_CHAIN_ALERT', '冷链温控异常'],
    ['SYNTHETIC_UNKNOWN_REASON', '物流轨迹异常'],
    ['synthetic private carrier text', '物流轨迹异常'],
    [null, '物流轨迹异常'],
  ] as const;
  const rows = cases.map(([exceptionReasonCode, exceptionText], index) => ({
    id: 'synthetic-tracking-reason-' + index, exceptionReasonCode, exceptionText,
  }));
  await prisma.shipmentTracking.createMany({ data: rows.map(({ id, exceptionReasonCode }) => ({
    id, orderId: f.orderId, waybillNo: id, carrierCode: 'synthetic-carrier', isException: true,
    exceptionReasonCode, latestRemark: 'synthetic-hidden-tracking-remark',
  })) });

  const { raw, data } = await read(await operations(v2Request('read/operations')));
  expect(data.logisticsExceptions.rows).toHaveLength(rows.length);
  for (const { id, exceptionText } of rows) {
    expect(data.logisticsExceptions.rows).toContainEqual(expect.objectContaining({ id, exceptionText }));
  }
  expect(raw).not.toMatch(/SYNTHETIC_UNKNOWN_REASON|synthetic private carrier text|synthetic-hidden-tracking-remark/);
});

it('filters promotion and coupon pages and aggregates orders, issue counts and gaps', async () => {
  await seedV2Records();
  await seedV2Order();
  await prisma.promotion.createMany({ data: [
    { id: 'synthetic-promo-active', name: 'Synthetic Active Promotion', code: 'SYNTH-ACTIVE', type: 'fixed_price',
      value: 25, status: 'active', startsAt: date(-2), endsAt: date(2), createdAt: date(-3) },
    { id: 'synthetic-promo-scheduled', name: 'Synthetic Scheduled Promotion', type: 'discount_rate',
      value: 0.8, status: 'active', startsAt: date(2), endsAt: date(5), createdAt: date(-2) },
    { id: 'synthetic-promo-open', name: 'Synthetic Open Promotion', type: 'amount_off',
      value: 9, status: 'active', startsAt: date(-1), endsAt: new Date('2099-12-31T23:59:59Z'), createdAt: date(-1) },
    { id: 'synthetic-promo-ended', name: 'Synthetic Ended Promotion', type: 'amount_off',
      value: 5, status: 'active', startsAt: date(-10), endsAt: now, createdAt: date(-10) },
  ] });
  await prisma.promotionProduct.create({ data: { promotionId: 'synthetic-promo-active', productId: f.productId, groupKey: 'main' } });
  await prisma.coupon.createMany({ data: [
    { id: 'synthetic-pending-coupon', name: 'Synthetic Unrestricted Coupon', type: 'unrestricted',
      discount: 12.34, approvalStatus: 'pending', requiresApproval: true, validFrom: date(-1) },
    { id: 'synthetic-threshold-coupon', name: 'Synthetic Threshold Coupon', type: 'threshold',
      threshold: 25, discount: 5.5, approvalStatus: 'approved', validFrom: date(-1), validUntil: date(4), usedCount: 2, maxUses: 10 },
  ] });
  await prisma.couponInstance.createMany({ data: [
    { code: 'synthetic-secret-coupon-one', couponId: 'synthetic-threshold-coupon', status: 'active', expiresAt: date(10) },
    { code: 'synthetic-secret-coupon-two', couponId: 'synthetic-threshold-coupon', status: 'used', expiresAt: date(2) },
    { code: 'synthetic-secret-coupon-three', couponId: 'synthetic-threshold-coupon', status: 'active', expiresAt: date(-1) },
  ] });
  await prisma.discountTemplate.create({ data: { name: 'Synthetic Discount Template', discountRate: 0.85 } });
  await prisma.pricingAdjustmentBatch.create({ data: { id: 'synthetic-pricing-batch', planId: 'synthetic-pricing-plan', mode: 'synthetic',
    status: 'applied', scopeSummary: '{}', reason: 'Synthetic adjustment', totalItems: 3, appliedItems: 3, chunkSize: 20,
    selectionHash: 'synthetic-selection-hash', riskSummary: 'synthetic-hidden-risk', changesCost: true, createdById: f.actor.id, createdByEmail: f.actor.email } });
  // The shared SQLite test fixture still requires the retired PointsProduct.updatedAt column.
  const points = { id: 'synthetic-points-product', name: 'Synthetic Points Item' };
  await prisma.$executeRaw`INSERT INTO PointsProduct (id, name, category, pointsCost, updatedAt)
    VALUES (${points.id}, ${points.name}, 'physical', 12, ${now.toISOString()})`;
  await prisma.pointsRedemption.create({ data: { userId: f.customer.id, productId: points.id, productName: points.name, pointsCost: 12 } });
  await prisma.order.update({ where: { id: f.orderId }, data: { status: 'confirmed', paidAt: now } });
  await prisma.orderItem.update({ where: { id: f.orderItemId }, data: { realTimeMarginBps: 35,
    pricingSnapshot: JSON.stringify({ finalPrice: 100, appliedSource: 'promotion:synthetic-promo-active',
      regularCostDiscountRate: 'synthetic-hidden-cost', minimumPriceApplied: true }) } });
  await prisma.inquiry.update({ where: { id: f.inquiryId }, data: { createdAt: date(-1) } });
  await prisma.inquiryItem.create({ data: { inquiryId: f.inquiryId, position: 1, catalogNumber: 'SYNTH-GAP',
    name: 'Synthetic Gap', quantity: 1, metadata: JSON.stringify({ brand: f.brand, secret: 'synthetic-hidden-meta' }) } });

  const { raw, data } = await read(await marketing(v2Request('read/marketing?limit=2')));
  expect(data.summary).toMatchObject({ activePromotions: 2, scheduledPromotions: 1, endedPromotions: 1, pendingCouponApprovals: 1,
    activeCoupons: 1, expiringCoupons7d: 1, salesCents30d: 20000, promoOrderCount30d: 1, lowMarginOrderCount30d: 1, pendingPointsRedemptions: 1 });
  expect(data.promotions).toMatchObject({ hasMore: true, rows: [
    { name: 'Synthetic Open Promotion', isOpenEnded: true, status: 'active' },
    { name: 'Synthetic Scheduled Promotion', isOpenEnded: false, status: 'scheduled' },
  ] });
  expect(data.coupons.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Synthetic Unrestricted Coupon', couponType: 'unrestricted', approvalStatus: 'pending', maxUses: null }),
    expect.objectContaining({ name: 'Synthetic Threshold Coupon', approvalStatus: 'approved', issuedCount: 3,
      expiringInstances7d: 1, minSpendCents: 2500, discountValueCents: 550 }),
  ]));
  expect(data.pricingHealth).toMatchObject({ discountTemplateCount: 1, recentBatches: [{ id: 'synthetic-pricing-batch', affectedCount: 3 }],
    catalogGaps30d: [{ skuOrQuery: 'SYNTH-GAP', brandName: f.brand, inquiryHits: 1 }] });
  expect(data.pointsAndWechat.pendingRedemptions).toMatchObject([{ productName: 'Synthetic Points Item', institutionName: f.institution }]);
  const filtered = await read(await marketing(v2Request('read/marketing?status=active&q=SYNTH-ACTIVE')));
  expect(filtered.data.promotions.rows).toMatchObject([{ name: 'Synthetic Active Promotion', orderCount30d: 1, salesCents30d: 20000, skuCount: 1 }]);
  expect(filtered.data.coupons.rows).toEqual([]);
  expect(filtered.data.summary).toEqual(data.summary);
  expect(raw).not.toMatch(/synthetic-(?:hidden|secret)-|regularCostDiscountRate|minimumPriceApplied/);
});

it('tolerates legacy percentage coupons and non-v1 promotion ruleDefinition rows without failing the marketing ledger', async () => {
  await seedV2Records();
  await prisma.promotion.create({
    data: {
      id: 'synthetic-legacy-rule-promo',
      name: 'Synthetic Legacy Rule Promo',
      code: 'SYNTH-LEGACY',
      type: 'rule',
      value: 0.9,
      status: 'archived_legacy',
      ruleDefinition: '{"legacy":true}',
      startsAt: date(-5),
      endsAt: date(5),
    },
  });
  await prisma.coupon.createMany({
    data: [
      {
        id: 'synthetic-percentage-coupon',
        name: 'Synthetic Percentage Coupon',
        type: 'percentage',
        threshold: 500,
        discount: 10,
        approvalStatus: 'auto',
        validFrom: date(-1),
      },
      {
        id: 'synthetic-custom-coupon',
        name: 'Synthetic Legacy Custom Coupon',
        type: 'legacy_fixed',
        threshold: 0,
        discount: 20,
        approvalStatus: 'legacy_status',
        validFrom: date(-1),
      },
    ],
  });
  const response = await marketing(v2Request('read/marketing?limit=10'));
  expect(response.status).toBe(200);
  const { data } = await read(response);
  expect(data.promotions.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'synthetic-legacy-rule-promo', template: 'rule', status: 'draft' }),
    ]),
  );
  expect(data.coupons.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'synthetic-percentage-coupon', couponType: 'percentage', approvalStatus: 'auto' }),
      expect.objectContaining({ id: 'synthetic-custom-coupon', couponType: 'unrestricted', approvalStatus: 'auto' }),
    ]),
  );
});

async function seedFinanceOrders() {
  await seedV2Records();
  await seedV2Order();
  const other = await prisma.order.create({ data: {
    id: 'synthetic-current-order', customerId: f.customer.id, email: f.customer.email, subtotal: 100, total: 100,
    invoiceTaxId: 'SYNTHETIC-TAX-IDENTIFIER',
  } });
  await prisma.accountReceivable.createMany({ data: [
    { id: 'synthetic-ar-overdue', orderId: f.orderId, userId: f.customer.id, amount: 200, confirmedAt: date(-30), dueAt: date(-5) },
    { id: 'synthetic-ar-current', orderId: other.id, userId: f.customer.id, amount: 100, confirmedAt: date(-10), dueAt: date(5) },
  ] });
}

it('masks cash and invoice identifiers at the SQL projection and reconciles the finance totals', async () => {
  await seedFinanceOrders();
  const account = '6222021001123458821';
  const taxId = 'SYNTHETIC-TAX-IDENTIFIER';
  const invoiceNumber = '12345678901234567890';
  const purchaseId = 'synthetic-purchase';
  const receipt = JSON.stringify({ snapshot: { operation: { bank: {
    payer: 'Synthetic Payer', bankName: 'Synthetic Bank', receivingAccount: account, occurredAt: now.toISOString(),
    receiptTotalCents: 7000, memo: 'Synthetic reference ' + account, taxNumber: taxId,
  } } }, secret: 'synthetic-hidden-receipt' });
  await prisma.purchaseActivity.createMany({ data: [
    { id: 'synthetic-bank-receipt', orderId: f.orderId, actorId: f.actor.id, action: 'verify_bank_receipt', detail: receipt, createdAt: now.toISOString() },
    { id: 'synthetic-bank-allocation', orderId: f.orderId, actorId: f.actor.id, action: 'record_customer_receipt', amountCents: 4000,
      detail: JSON.stringify({ snapshot: { operation: { bankReceiptId: 'synthetic-bank-receipt' } } }), createdAt: now.toISOString() },
  ] });
  await prisma.creditTransaction.create({ data: { id: 'synthetic-release', orderId: f.orderId, userId: f.customer.id,
    type: 'release', amount: 40, balanceAfter: 0 } });
  await prisma.customerCashPosting.create({ data: { id: 'synthetic-cash', orderId: f.orderId, receivableId: 'synthetic-ar-overdue',
    bankAllocationId: 'synthetic-bank-allocation', amountCents: 4000, releasedCents: 4000, creditTransactionId: 'synthetic-release' } });
  await prisma.purchaseOrder.create({ data: { id: purchaseId, orderId: f.orderId, groupKey: 'synthetic-group',
    status: 'ordered', createdAt: now.toISOString(), updatedAt: now.toISOString(), activities: { create: [
      { id: 'synthetic-po-register', action: 'register_order', actorId: f.actor.id, createdAt: now.toISOString(),
        detail: JSON.stringify({ snapshot: { operation: { execution: { totalCents: 14000, lines: [{ terms: {
          supplier: 'Synthetic Supplier', regularCostDiscountRate: 'synthetic-hidden-floor',
        } }] } } } }) },
      { id: 'synthetic-po-payment', action: 'record_payment', actorId: f.actor.id, createdAt: now.toISOString(),
        detail: '{}', amountCents: 3000 },
    ] } } });
  await prisma.financeInvoicePlan.create({ data: { id: 'synthetic-plan', orderId: f.orderId, side: 'customer', partyKey: 'synthetic-party',
    issuer: 'Synthetic Issuer', recipient: 'Synthetic Recipient', grossCents: 12000, trigger: 'accepted', ownerId: f.actor.id,
    reference: 'Synthetic invoice plan', sha256: 'synthetic-plan-hash', createdAt: date(-1) } });
  await prisma.financeInvoice.create({ data: { id: 'synthetic-invoice', side: 'customer', partyKey: 'synthetic-party',
    issuer: 'Synthetic Issuer', recipient: 'Synthetic Recipient', number: invoiceNumber, identityKey: 'synthetic-invoice-identity',
    reference: 'Synthetic invoice reference', sha256: 'synthetic-invoice-hash', issuedAt: date(-1), grossCents: 7000, actorId: f.actor.id,
    allocations: { create: { planId: 'synthetic-plan', amountCents: 7000 } } } });
  await prisma.financeEvent.create({ data: { orderId: f.orderId, action: 'reconcile_supplier', actorId: f.actor.id, requestKey: 'synthetic-reconcile',
    intentHash: 'synthetic-intent', approvedHash: 'synthetic-approval',
    detail: JSON.stringify({ operation: { purchaseOrderId: purchaseId, outcome: 'followup', paymentGateway: 'synthetic-hidden-gateway' } }) } });

  const { data, raw } = await read(await finance(v2Request('read/finance')));
  expect(data.kpis).toMatchObject({ openReceivableCount: 2, openReceivableCents: 26000, overdueReceivableCount: 1, overdueReceivableCents: 16000,
    unallocatedCashCents: 3000, unallocatedCashCount: 1, pendingCustomerInvoiceCents: 5000, pendingCustomerInvoiceCount: 1,
    pendingSupplierPayableCents: 11000, supplierReconcileDiffCount: 1, grossMarginPercent30d: null, netRefundLossCents30d: 0 });
  expect(data.agingBuckets).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'current', amountCents: 10000, count: 1 }),
    expect.objectContaining({ key: 'overdue_1_30', amountCents: 16000, count: 1 }),
  ]));
  expect(data.cashPostings.rows).toEqual([expect.objectContaining({
    id: 'synthetic-cash', accountTail4: '••••8821', payerName: 'Synthetic Payer', bankName: 'Synthetic Bank', unallocatedCents: 3000,
  })]);
  expect(data.cashPostings.rows[0].memoSummary).not.toMatch(/\d{13,}/);
  expect(data.invoices.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'synthetic-invoice', amountCents: 7000, invoiceCodeMasked: '12••••7890', status: 'recorded' }),
    expect.objectContaining({ id: 'synthetic-plan', amountCents: 5000, invoiceCodeMasked: null, status: 'pending' }),
  ]));
  expect(data.supplierPayables.rows).toMatchObject([{ purchaseOrderId: purchaseId, supplierName: 'Synthetic Supplier',
    totalCents: 14000, paidCents: 3000, balanceCents: 11000, hasDifference: true }]);
  for (const secret of [account, invoiceNumber, taxId, 'regularCostDiscountRate', 'receivingAccount', 'synthetic-hidden-']) {
    expect(raw).not.toContain(secret);
  }
  const page1 = await read(await finance(v2Request('read/finance?tab=receivables&limit=1')));
  expect(page1.data.receivables).toMatchObject({ hasMore: true, rows: [{ id: 'synthetic-ar-overdue', overdueDays: 5, allocatedCents: 4000 }] });
  const page2 = await read(await finance(v2Request('read/finance?tab=receivables&limit=1&page=2')));
  expect(page2.data.receivables).toMatchObject({ hasMore: false, rows: [{ id: 'synthetic-ar-current' }] });
  expect(page2.data.invoices.rows).toEqual([]);
  const attention = await read(await finance(v2Request('read/finance?attentionOnly=1&aging=overdue_1_30&q=Synthetic')));
  expect(attention.data.receivables.rows).toMatchObject([{ id: 'synthetic-ar-overdue' }]);
  expect(attention.data.kpis).toEqual(data.kpis);
});

it('validates calendar ranges and real dates', async () => {
  for (const query of [
    'startDate=2040-06-01&endDate=2040-10-01',
    'startDate=2040-06-11&endDate=2040-06-10',
    'startDate=2040-02-30&endDate=2040-03-01',
  ]) {
    const response = await calendar(v2Request('read/calendar?' + query));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: 'INVALID_BRAIN_V2_REQUEST' });
  }
});

it('projects calendar sources on exact Shanghai dates without undated fallback events', async () => {
  await seedFinanceOrders();
  const midnight = new Date('2040-06-09T16:00:00Z');
  await prisma.accountReceivable.update({ where: { id: 'synthetic-ar-overdue' }, data: { dueAt: midnight } });
  await prisma.accountReceivable.update({ where: { id: 'synthetic-ar-current' }, data: { dueAt: null } });
  await prisma.inquiry.update({ where: { id: f.inquiryId }, data: { createdAt: new Date('2040-06-09T16:15:00Z') } });
  await prisma.quote.createMany({ data: [
    { id: 'synthetic-quote', inquiryId: f.inquiryId, version: 1, status: 'sent', subtotal: 100, validUntil: date(1) },
    { id: 'synthetic-undated-quote', inquiryId: f.inquiryId, version: 2, status: 'sent', subtotal: 100 },
    { id: 'synthetic-outside-quote', inquiryId: f.inquiryId, version: 3, status: 'sent', subtotal: 100,
      validUntil: new Date('2040-06-12T16:00:00Z') },
  ] });
  await prisma.promotion.createMany({ data: [
    { id: 'synthetic-calendar-promo', name: 'Synthetic Calendar Promotion', type: 'fixed_price', value: 10,
      status: 'active', startsAt: date(0), endsAt: date(2) },
    { id: 'synthetic-calendar-open', name: 'Synthetic Calendar Open Promotion', type: 'fixed_price', value: 10,
      status: 'active', startsAt: date(1), endsAt: new Date('2099-12-31T23:59:59Z') },
  ] });
  const { data } = await read(await calendar(v2Request('read/calendar?startDate=2040-06-10&endDate=2040-06-12')));
  expect(data).toMatchObject({ startDate: '2040-06-10', endDate: '2040-06-12', timeZone: 'Asia/Shanghai' });
  expect(data.events).toMatchObject([
    { id: 'receivable:synthetic-ar-overdue', date: '2040-06-10', title: '对公应收账款到期' },
    { id: 'promotion-start:synthetic-calendar-promo', date: '2040-06-10', title: '促销活动开始' },
    { id: 'promotion-start:synthetic-calendar-open', date: '2040-06-11', title: '促销活动开始' },
    { id: 'quote:synthetic-quote', date: '2040-06-11', title: '报价单到期' },
    { id: 'inquiry:' + f.inquiryId, date: '2040-06-12', title: '询价单报价截止（48 小时）' },
    { id: 'promotion-end:synthetic-calendar-promo', date: '2040-06-12', title: '促销活动结束' },
  ]);
  expect(data.events[0]).toMatchObject({ timestamp: midnight.toISOString(), amountCents: 20000, urgency: 'today', subjectKind: 'order' });
  const sentinel = await read(await calendar(v2Request('read/calendar?startDate=2099-12-31&endDate=2100-01-01')));
  expect(sentinel.data.events).toEqual([]);
});

it('returns only the last four digits of formatted bank accounts and omits tails for short identifiers', async () => {
  await seedV2Records();
  await seedV2Order();
  for (const [id, receivingAccount] of [
    ['synthetic-formatted-receipt', '６２２２-０２１０ ０１１２ ３４５８８２１'],
    ['synthetic-short-receipt', 'Synthetic Account 1-2-3'],
  ]) {
    await prisma.purchaseActivity.create({ data: { id, orderId: f.orderId, actorId: f.actor.id, action: 'verify_bank_receipt',
      createdAt: now.toISOString(), detail: JSON.stringify({ snapshot: { operation: { bank: {
        receivingAccount, payer: receivingAccount, bankName: 'Synthetic Bank', occurredAt: now.toISOString(), receiptTotalCents: 1000,
        memo: '0012345678901234567890',
      } } } }) } });
  }
  const { raw, data } = await read(await finance(v2Request('read/finance?tab=cash&attentionOnly=1')));
  expect(data.cashPostings.rows).toMatchObject([
    { id: 'synthetic-formatted-receipt', accountTail4: '••••8821', payerName: '', unallocatedCents: 1000 },
    { id: 'synthetic-short-receipt', accountTail4: '', payerName: '', unallocatedCents: 1000 },
  ]);
  expect(data.kpis).toMatchObject({ unallocatedCashCount: 2, unallocatedCashCents: 2000 });
  expect(raw).not.toMatch(/６２２２|0012345678901234567890|Synthetic Account 1-2-3/);
});

it('includes the other dated calendar sources, keeps the latest invoice review, and caps events', async () => {
  vi.spyOn(ledgerSource, 'readLedgerWechat').mockResolvedValue([{
    slug: '001-synthetic-calendar-article', title: '测试公众号推文',
    status: 'scheduled', scheduledDate: '2040-06-11', publishedDate: null,
    source: 'repo_file', summary: '', issue: '', cover: '', wechatUrl: '', expectedVersion: null,
  }]);
  await seedV2Records();
  await seedV2Order();
  await prisma.inquiry.update({ where: { id: f.inquiryId }, data: { status: 'closed' } });
  await prisma.creditAccount.update({ where: { userId: f.customer.id }, data: { temporaryUntil: now, temporaryLimit: 12 } });
  await prisma.order.update({ where: { id: f.orderId }, data: { autoCloseAt: now } });
  await prisma.coupon.create({ data: { id: 'synthetic-calendar-coupon', name: 'Synthetic Calendar Coupon', type: 'threshold',
    discount: 7, validUntil: now } });
  const supplier = await prisma.supplier.create({ data: { name: 'Synthetic Calendar Supplier' } });
  await prisma.supplierBrandAgreement.create({ data: { id: 'synthetic-calendar-supplier', supplierId: supplier.id, brandKey: f.brand,
    validUntil: now, regularCostDiscountRate: 0.731923 } });
  const stock = await prisma.inventoryAccount.create({ data: { productId: f.productId } });
  await prisma.inventoryBatch.create({ data: { id: 'synthetic-calendar-stock', inventoryAccountId: stock.id,
    batchNumber: 'Synthetic Stock Batch', quantity: 1, expiryDate: now } });
  const purchase = await prisma.purchaseOrder.create({ data: { id: 'synthetic-calendar-purchase', orderId: f.orderId,
    groupKey: 'synthetic-calendar-group', status: 'ordered', createdAt: now.toISOString(), updatedAt: now.toISOString() } });
  await prisma.financeInvoicePlan.create({ data: { id: 'synthetic-calendar-plan', orderId: f.orderId, side: 'supplier', purchaseOrderId: purchase.id,
    partyKey: 'synthetic-calendar-party', issuer: supplier.name, recipient: 'Synthetic Recipient', grossCents: 12000,
    trigger: 'manual', ownerId: f.actor.id, reference: 'Synthetic reference', sha256: 'synthetic-calendar-hash' } });
  await prisma.financeEvent.createMany({ data: [0, 1].map(index => ({
    id: 'synthetic-chase-' + index, orderId: f.orderId, planId: 'synthetic-calendar-plan', action: 'chase_invoice', actorId: f.actor.id,
    requestKey: 'synthetic-chase-key-' + index, intentHash: 'synthetic-intent', approvedHash: 'synthetic-hash',
    detail: JSON.stringify({ operation: { nextReviewAt: date(index).toISOString(), taxId: 'synthetic-hidden-tax' } }), createdAt: date(index - 2),
  })) });
  await prisma.backgroundTask.createMany({ data: [
    { id: 'synthetic-calendar-task', type: 'order.reminder', runAt: now, payload: '{"secret":"synthetic-hidden-task"}' },
    { id: 'synthetic-calendar-inquiry-task', type: 'harness.brain.review.prepare_quote', runAt: now, payload: '{}' },
  ] });
  const path = 'read/calendar?startDate=2040-06-10&endDate=2040-06-11';
  const { raw, data } = await read(await calendar(v2Request(path)));
  expect(data.events).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'order:' + f.orderId, subjectKind: 'order', title: '超时未付订单自动关闭' }),
    expect.objectContaining({ title: '临时授信额度到期', amountCents: 1200 }),
    expect.objectContaining({ id: 'coupon:synthetic-calendar-coupon', category: 'promotion_window', title: '优惠券到期' }),
    expect.objectContaining({ id: 'agreement:synthetic-calendar-supplier', category: 'invoice_supply', title: '供应商合作协议到期' }),
    expect.objectContaining({ id: 'inventory:synthetic-calendar-stock', category: 'invoice_supply', title: '库存批次到期' }),
    expect.objectContaining({ id: 'invoice:synthetic-chase-1', date: '2040-06-11', title: '开票与追票跟进' }),
    expect.objectContaining({ id: 'task:synthetic-calendar-task', subjectKind: 'task', title: '发送消息与催办提醒' }),
    expect.objectContaining({ id: 'task:synthetic-calendar-inquiry-task', subjectKind: 'task', title: '复核询价与报价' }),
    expect.objectContaining({ id: 'wechat:001-synthetic-calendar-article', date: '2040-06-11', title: '公众号推文排期发布' }),
  ]));
  expect(raw).not.toMatch(/synthetic-chase-0|synthetic-hidden-|regularCostDiscountRate|0\.731923/);
  await prisma.backgroundTask.createMany({ data: Array.from({ length: 305 }, (_, index) => ({
    id: 'synthetic-extra-task-' + index, type: 'order.reminder', runAt: date(1), payload: '{}',
  })) });
  const capped = await read(await calendar(v2Request(path)));
  expect(capped.data.events).toHaveLength(300);
  expect(capped.data.events[0].timestamp).toBe(now.toISOString());
});
