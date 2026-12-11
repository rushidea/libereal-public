import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as financeBoard } from '@/app/api/internal/harness/brain/finance/board/route';
import { GET as marketingBoard } from '@/app/api/internal/harness/brain/marketing/board/route';
import { GET as overviewToday } from '@/app/api/internal/harness/brain/overview/today/route';
import { HARNESS_HEADER_CLIENT_ID, HARNESS_HEADER_ENV, HARNESS_HEADER_REGION, HARNESS_HEADER_TOKEN, sha256Hex } from '@/lib/harness-tools/auth';
import { boardWindows, brainBoardQuery, type BoardModule, type Card, type Metric, type Section } from '@/lib/harness-tools/brain-board-contract';
import { ORDER_APPROVAL_TERMS_INCLUDE, orderApprovalTerms } from '@/lib/order-approval';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

const origin = 'https://staging.libereal.cn';
const token = 'phase4-synthetic-token';
const clientId = 'phase4-synthetic-monitor';
const buyer = 'internal-customer-synthetic-only';
const privateValue = 'hidden-synthetic-user@example.invalid';
const privateSku = '+86-12300000000';
const privateItem = '=Hidden synthetic department and buyer';
const privateGroup = 'internal-research-group-do-not-display';
const now = new Date('2026-12-03T03:00:00Z');
const orderId = 'ORD-20261126-001';
const unshippedOrder = 'ORD-20261203-001';
const itemId = 'fixture-signed-item';
const supplierId = 'fixture-purchase';
const financePath = '/finance/board';
const marketingPath = '/marketing/board';
const todayPath = '/overview/today';
const analytics = '?mode=analytics&range=month';
const date = (value: string) => new Date(value.includes('T') ? value : value + 'T00:00:00Z');
const cents = (value: number) => BigInt(value);
const actor = 'fixture-finance-actor';

function config(revoked = false) {
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({ enabled: true, environment: 'staging', clients: [{
    clientId, tokenSha256: sha256Hex(token), allowedRegions: ['cn', 'intl'], expiresAt: '2026-12-20T00:00:00Z',
    scopes: ['harness.brain.read'], revoked,
  }] }));
}
function request(path: string, region = 'cn', secret: string | null = token, headers?: Record<string, string>) {
  return new NextRequest(origin + '/api/internal/harness/brain' + path, { headers: {
    [HARNESS_HEADER_CLIENT_ID]: clientId, [HARNESS_HEADER_ENV]: 'staging', [HARNESS_HEADER_REGION]: region,
    ...(secret && { [HARNESS_HEADER_TOKEN]: secret }), ...headers,
  } });
}
type Board = {
  ok: boolean; dataScope: 'website'; region: string; date: string; kpis: Metric[]; transactions: Card[];
  modules: BoardModule[]; sections: Section[]; unconnectedSources: { id: string }[];
};
async function read(response: Response): Promise<Board> {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(body).toMatchObject({ ok: true, environment: 'staging', schemaVersion: 1, dataScope: 'website' });
  for (const value of [privateValue, privateSku, privateItem, privateGroup, buyer, token, process.env.AUTH_SECRET].filter(Boolean)) {
    expect(JSON.stringify(body)).not.toContain(value);
  }
  return body;
}

const moduleBy = (board: Board, id: string) => board.modules.find(row => row.id === id)!;
const metricBy = (section: { metrics: Metric[] }, id: string) => section.metrics.find(row => row.id === id)!;
const kpiBy = (board: Board, id: string) => board.kpis.find(row => row.id === id)?.value;

async function seedBuyer() {
  await prisma.user.create({ data: { id: buyer, email: privateValue, name: privateItem, phone: privateSku, role: 'customer', createdAt: date('2025-10-01') } });
}
async function accepted(id: string, lineId: string, at: string, total: number, extra: { group?: string; inquiryId?: string; productId?: string } = {}) {
  const created = date(at);
  const saved = await prisma.order.create({ data: { id, customerId: buyer, email: privateValue, subtotal: total, total, status: 'confirmed',
    paymentMethod: 'bank_transfer', createdAt: created, updatedAt: created, pointsGroupId: extra.group, inquiryId: extra.inquiryId,
    orderItems: { create: { id: lineId, name: privateItem, catalogNumber: privateSku, position: 0, quantity: 1, unitPrice: total,
      productId: extra.productId, createdAt: created, pricingSnapshot: JSON.stringify({ appliedSource: 'base_price', finalPrice: total,
        steps: [{ stage: 'base', applied: true, before: total, after: total }] }) } },
  }, include: ORDER_APPROVAL_TERMS_INCLUDE });
  await prisma.orderStatusHistory.create({ data: { orderId: id, fromStatus: 'pending', toStatus: 'confirmed', actorId: actor,
    actorEmail: privateValue, createdAt: created,
    metadata: JSON.stringify({ action: 'accept_order', version: 2, actorType: 'libereal_admin', orderVersion: 'a'.repeat(64),
      snapshot: orderApprovalTerms(saved) }),
  } });
}
async function financialRecords() {
  await seedBuyer();
  await accepted(orderId, itemId, '2026-11-26T02:00:00Z', 100);
  await accepted(unshippedOrder, 'fixture-unsigned-item', '2026-12-03T01:00:00Z', 300);
  await prisma.shipment.create({ data: { orderId, status: 'delivered', shippedAt: date('2026-11-28'), deliveredAt: date('2026-12-01T02:00:00Z'),
    createdAt: date('2026-11-28'), contactName: privateItem, items: { create: { orderItemId: itemId, quantity: 1 } } } });
  await prisma.purchaseOrder.create({ data: { id: supplierId, orderId, groupKey: 'fixture-group', status: 'ordered',
    createdAt: date('2026-11-26').toISOString(), updatedAt: date('2026-11-26').toISOString() } });
  const terms = { linePayableCents: 6000, supplier: privateItem, payee: privateItem };
  const source = { quantity: 1, name: privateItem, orderItemId: itemId };
  await prisma.purchaseRequirement.create({ data: { orderItemId: itemId, orderId, purchaseOrderId: supplierId, ownerId: actor,
    source: JSON.stringify(source), terms: JSON.stringify(terms), createdAt: date('2026-11-26').toISOString(), updatedAt: date('2026-11-26').toISOString() } });
  await prisma.purchaseActivity.createMany({ data: [
    { id: 'fixture-purchase-registration', orderId, purchaseOrderId: supplierId, action: 'register_order', actorId: actor,
      createdAt: date('2026-11-26T06:00:00Z').toISOString(),
      detail: JSON.stringify({ snapshot: { lines: [{ orderItemId: itemId, source, terms, revision: 1 }],
        operation: { occurredAt: '2026-11-26T05:00:00Z', execution: { totalCents: 6000, lines: [{ orderItemId: itemId, quantity: 1, payableCents: 5500 }] } } } }) },
    { id: 'fixture-supplier-paid', orderId, purchaseOrderId: supplierId, action: 'record_payment', actorId: actor, amountCents: cents(3500),
      createdAt: date('2026-12-01T04:00:00Z').toISOString(), detail: JSON.stringify({ snapshot: { operation: { amountCents: 3500,
        paymentEvidence: { occurredAt: '2026-11-30T14:00:00Z', payee: privateItem } } } }) },
  ] });
  await prisma.accountReceivable.create({ data: { id: 'fixture-ar', orderId, userId: buyer, amount: 100, status: 'open',
    confirmedAt: date('2026-11-26T02:00:00Z'), createdAt: date('2026-11-26T02:00:00Z'), updatedAt: date('2026-12-01T08:00:00Z'),
    termStartedAt: date('2026-12-01'), dueAt: date('2026-12-07') } });
  await prisma.creditTransaction.create({ data: { userId: buyer, orderId, amount: 100, type: 'reserve', balanceAfter: 100,
    actorId: actor, createdAt: date('2026-11-26T02:00:00Z') } });
  await prisma.financeEvent.create({ data: { orderId, action: 'set_term', actorId: actor, requestKey: 'fixture-term',
    intentHash: 'a', approvedHash: 'b', createdAt: date('2026-12-01T08:00:00Z'), detail: JSON.stringify({
      operation: { dueAt: '2026-12-07T00:00:00Z', before: { dueAt: '2026-11-28T16:00:00Z' } },
    }) } });
  await bankReceipt('fixture-bank-80', orderId, 8000, '2026-12-02T04:00:00Z', '2026-12-02T07:00:00Z');
  await bankAllocate('fixture-cash-80', orderId, 'fixture-bank-80', 8000, '2026-12-02T09:00:00Z', 'fixture-ar');
}
async function bankReceipt(id: string, order: string, amount: number, at: string, recordedAt: string, trace = id) {
  await prisma.purchaseActivity.create({ data: { id, orderId: order, actorId: actor, action: 'verify_bank_receipt',
    referenceKey: id, createdAt: recordedAt, detail: JSON.stringify({ snapshot: { operation: { bank: {
      receiptTotalCents: amount, occurredAt: at, bankTrace: trace, payer: privateItem,
    } } } }) } });
}
async function bankAllocate(id: string, order: string, source: string, amount: number, at: string, receivableId?: string) {
  await prisma.purchaseActivity.create({ data: { id, orderId: order, actorId: actor, action: 'record_customer_receipt',
    amountCents: cents(amount), createdAt: at, detail: JSON.stringify({ snapshot: { operation: { bankReceiptId: source } } }) } });
  const creditTransaction = receivableId ? await prisma.creditTransaction.create({ data: {
    userId: buyer, orderId: order, type: 'release', amount: -amount / 100, balanceAfter: 100 - amount / 100,
    reason: 'fixture release', actorId: actor, createdAt: date(at),
  } }) : null;
  await prisma.customerCashPosting.create({ data: { orderId: order, bankAllocationId: id, amountCents: cents(amount),
    releasedCents: receivableId ? cents(amount) : cents(0), creditTransactionId: creditTransaction?.id, receivableId, createdAt: date(at) } });
}
async function refundAndRecovery() {
  await prisma.afterSaleCase.create({ data: { id: 'fixture-case', orderId, orderItemId: itemId, quantity: 1, issue: 'shortage',
    channel: 'website', report: privateItem, reportedAt: date('2026-12-02T09:00:00Z'), sourceRow: 1, sourceReference: privateSku,
    sourceSha256: 'c'.repeat(64), sourceKey: 'fixture-supply', createdBy: actor, createdAt: date('2026-12-02T09:00:00Z') } });
  await prisma.afterSaleEvent.createMany({ data: [
    { action: 'refund_result', operation: { result: 'paid', amountCents: 2000 } },
    { action: 'supplier', operation: { outcome: 'financial_result', amountCents: 500 } },
    { action: 'refund_result', operation: { result: 'pending', amountCents: 7500 } },
  ].map(({ action, operation }, i) => ({ id: 'fixture-effect-' + i, caseId: 'fixture-case', action, actorId: actor,
    requestKey: 'request-' + i, businessKey: 'business-' + i, intentHash: 'c', approvedHash: 'd',
    occurredAt: date('2026-12-02T10:00:00Z'), createdAt: date('2026-12-02T11:00:00Z'),
    reference: privateValue, sha256: 'c'.repeat(64), documentRow: i + 1, detail: JSON.stringify({ operation }) })) });
}
async function invoiceWithLaterVoiding() {
  const recorded = date('2026-12-01T08:02:00Z');
  await prisma.financeInvoicePlan.create({ data: { id: 'fixture-plan', orderId, side: 'customer', partyKey: 'fixture-party',
    issuer: privateItem, recipient: privateValue, grossCents: cents(10000), trigger: 'delivered', ownerId: actor,
    reference: privateSku, sha256: 'e'.repeat(64), createdAt: date('2026-11-28') } });
  await prisma.financeInvoice.create({ data: { id: 'fixture-invoice', side: 'customer', partyKey: 'fixture-party',
    issuer: privateItem, recipient: privateValue, grossCents: cents(10000), number: privateSku, identityKey: 'fixture-invoice-identity',
    reference: privateItem, sha256: 'f'.repeat(64), actorId: actor, createdAt: recorded, issuedAt: date('2026-12-01T08:00:00Z'),
    allocations: { create: { planId: 'fixture-plan', amountCents: cents(10000) } } } });
  for (const action of ['open_correction', 'resolve_correction']) {
    await prisma.financeEvent.create({ data: { orderId, invoiceId: 'fixture-invoice', action, actorId: actor, requestKey: 'fixture-' + action,
      intentHash: 'c', approvedHash: 'd', createdAt: date('2026-12-02T04:00:' + (action === 'open_correction' ? '01' : '02') + 'Z'),
      detail: JSON.stringify({ operation: { outcome: 'voided' } }) } });
  }
}
async function inquiriesWithPrivateGap() {
  for (const [index, id] of ['INQ-ABCDEFGH', 'INQ-BCDEFGHJ'].entries()) {
    const item = 'fixture-gap-' + index;
    const created = date('2026-12-02T01:00:00Z');
    const price = index ? 56.78 : 12.34;
    await prisma.inquiry.create({ data: { id, userId: buyer, name: privateItem, email: privateValue, phone: privateSku,
      institution: privateItem, createdAt: created, inquiryItems: { create: { id: item, position: 0, name: privateItem,
        catalogNumber: privateSku, productId: index ? 'absent-historical-catalog-id' : null, metadata: JSON.stringify({ brand: privateValue }), createdAt: created } },
    } });
    await prisma.quote.create({ data: { inquiryId: id, version: 1, status: 'sent', subtotal: price, createdAt: created,
      sentAt: date('2026-12-02T03:00:00Z'), items: { create: { inquiryItemId: item, position: 0, name: privateItem,
        catalogNumber: privateSku, unitPrice: price, lineTotal: price, createdAt: created } },
    } });
  }
}

describe('Harness Phase 4 boards', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', origin);
    vi.stubEnv('AUTH_URL', origin);
    vi.stubEnv('NEXTAUTH_URL', origin);
    vi.stubEnv('AUTH_SECRET', 'phase4-test-secret-value');
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG_PATH', undefined);
    config();
    clearAllTables(getTestDb());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  it('uses five Shanghai calendar windows with exclusion boundaries and a null future', async () => {
    const expected = [
      ['7d', 'day', '2026-11-27', '2026-12-04', '2026-11-20', null],
      ['month', 'day', '2026-12-01', '2027-01-01', '2026-11-01', '2025-12-01'],
      ['quarter', 'week', '2026-10-01', '2027-01-01', '2026-07-01', '2025-10-01'],
      ['half_year', 'month', '2026-07-01', '2027-01-01', '2026-01-01', '2025-07-01'],
      ['year', 'month', '2026-01-01', '2027-01-01', null, '2025-01-01'],
    ];
    for (const [range, grain, start, end, previous, year] of expected) {
      const query = brainBoardQuery(new URLSearchParams('mode=analytics&range=' + range), true);
      if (query.mode !== 'analytics') throw new Error('Expected analytics');
      const windows = boardWindows(query, now);
      expect(query.granularity).toBe(grain);
      expect(windows.period).toMatchObject({ start, end, timeZone: 'Asia/Shanghai' });
      expect(windows.period.previous?.start ?? null).toBe(previous);
      expect(windows.period.yearAgo?.start ?? null).toBe(year);
      expect(windows.buckets.every((window, index, all) => !index || all[index - 1].end === window.start)).toBe(true);
    }
    const leap = boardWindows({ mode: 'analytics', range: 'year', granularity: 'day' }, date('2024-02-29T15:59:59Z'));
    expect(leap.buckets.length).toBe(366);
    expect(leap.bucketDays.find(window => window.start === '2024-02-29')?.end).toBe('2024-03-01');
    const board = await read(await financeBoard(request(financePath + analytics)));
    expect(moduleBy(board, 'fin_core_4line').series[0].values.slice(0, 4)).toEqual([0, 0, 0, null]);
  });

  it('applies staging machine authorization on both sides of the read', async () => {
    expect((await overviewToday(request(todayPath, 'cn', null))).status).toBe(401);
    for (const route of [financeBoard, marketingBoard, overviewToday]) {
      expect((await route(request(todayPath, 'unassigned'))).status).toBe(403);
      expect((await route(request(todayPath, 'cn', token, { cookie: 'browser-session=must-be-rejected' }))).status).toBe(403);
    }
    expect((await financeBoard(request(financePath + '?mode=daily&range=7d'))).status).toBe(400);
    expect((await financeBoard(request(financePath + '?mode=analytics&range=7d&range=7d'))).status).toBe(400);
    expect((await marketingBoard(request(marketingPath + '?mode=analytics&dimension=brand'))).status).toBe(400);
    expect((await overviewToday(request(todayPath + '?customer=' + privateValue))).status).toBe(400);
    const transaction = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (...args) => {
      const result = await Reflect.apply(transaction, prisma, args);
      config(true);
      return result;
    });
    const denied = await overviewToday(request(todayPath));
    expect(denied.status).toBe(403);
    expect(await denied.json()).not.toHaveProperty('kpis');
  });

  it('recognizes revenue at signing, dates cash independently, and keeps refunds out of payable', async () => {
    await financialRecords();
    await invoiceWithLaterVoiding();
    const before = await read(await financeBoard(request(financePath + '?mode=daily')));
    await refundAndRecovery();
    const files = getTestDb();
    const dataVersion = files.pragma('data_version', { simple: true });
    const board = await read(await financeBoard(request(financePath + analytics)));
    const daily = await read(await financeBoard(request(financePath, 'intl')));
    const today = await read(await overviewToday(request(todayPath)));
    const marketing = await read(await marketingBoard(request(marketingPath + analytics)));
    expect(daily.region).toBe('intl');
    expect(files.pragma('data_version', { simple: true })).toBe(dataVersion);
    expect(metricBy(daily.sections[3], 'supplier_due').value).toBe(2500);
    expect(metricBy(before.sections[3], 'supplier_due').value).toBe(2500);
    expect(kpiBy(today, 'confirmed_orders')).toBe(1);
    expect(kpiBy(today, 'confirmed_revenue')).toBe(30000);
    const core = moduleBy(board, 'fin_core_4line');
    expect(metricBy(core, 'revenue')).toMatchObject({ value: 10000, previous: 0, yearAgo: 0 });
    expect(metricBy(core, 'cost').value).toBe(6000);
    expect(metricBy(core, 'gross_profit').value).toBe(4000);
    expect(metricBy(core, 'cash_flow')).toMatchObject({ value: 6000, previous: -3500 });
    expect(metricBy(core, 'margin').value).toBe(40);
    expect(core.table.rows[0]).toMatchObject({ subject: { subjectKind: 'order', subjectId: orderId },
      cells: [orderId, '2026-12-01', 10000, 6000, 4000, 40] });
    expect(metricBy(moduleBy(marketing, 'mkt_cohort_rfm'), 'new_revenue').value).toBe(10000);
    expect(moduleBy(marketing, 'mkt_cohort_rfm').table.rows).toContainEqual({ cells: ['年度价值 · 高档', 1, null, null, null, 10000, null] });
    expect(metricBy(moduleBy(marketing, 'mkt_discount_mix'), 'margin').value).toBe(40);
    expect(metricBy(moduleBy(marketing, 'mkt_discount_mix'), 'regular').value).toBe(100);
    const ar = moduleBy(board, 'fin_ar_health');
    expect(metricBy(ar, 'dso').previous).toBe(15);
    expect(metricBy(ar, 'overdue_rate')).toMatchObject({ value: 0, previous: 100 });
    expect(metricBy(ar, 'default_rate').value).toBeNull();
    expect(metricBy(moduleBy(board, 'fin_profit_mix'), 'after_sale_loss').value).toBe(1500);
    const invoice = moduleBy(board, 'fin_ap_invoice');
    expect(invoice.series.find(row => row.id === 'invoice_delay')?.values[0]).toBe(0.25);
    expect(metricBy(invoice, 'invoice_delay').value).toBeNull();
    const refunds = moduleBy(board, 'fin_refund_pl');
    expect(metricBy(refunds, 'refunds').value).toBe(2000);
    expect(metricBy(refunds, 'recovered').value).toBe(500);
    expect(metricBy(refunds, 'net_loss').value).toBe(1500);
  });

  it('counts the verified receipt once, even with a later partial allocation or a duplicate gateway alias', async () => {
    await seedBuyer();
    await accepted(orderId, itemId, '2026-11-26T02:00:00Z', 100);
    const receivedAt = '2026-12-03T01:00:00Z';
    await bankReceipt('fixture-current-bank', orderId, 10000, receivedAt, '2026-12-03T01:02:00Z');
    const beforeAllocation = await read(await overviewToday(request(todayPath)));
    expect(kpiBy(beforeAllocation, 'cash_received')).toBe(10000);
    await bankAllocate('fixture-partial', orderId, 'fixture-current-bank', 4000, '2026-12-03T01:30:00Z');
    await bankReceipt('fixture-prior-bank', orderId, 2000, '2026-11-30T01:00:00Z', '2026-11-30T01:01:00Z');
    await bankAllocate('fixture-late-post', orderId, 'fixture-prior-bank', 2000, '2026-12-03T01:30:02Z');
    const daily = await read(await financeBoard(request(financePath)));
    expect(metricBy(daily.sections[1], 'cash_received').value).toBe(10000);
    expect(metricBy(daily.sections[1], 'cash_posted').value).toBe(4000);
    expect(metricBy(daily.sections[1], 'unallocated').value).toBe(6000);
    const nativeOrder = 'ORD-20261203-002';
    await accepted(nativeOrder, 'fixture-gateway-item', '2026-12-03T00:01:00Z', 30);
    await prisma.paymentAttempt.create({ data: { id: 'fixture-attempt', orderId: nativeOrder, provider: 'alipay',
      outTradeNo: 'fixture-out-trade', tradeNo: 'fixture-gateway-transfer', status: 'paid', amount: 30,
      createdAt: date('2026-12-03T00:00:01Z'), notifiedAt: date(receivedAt), paidAt: date(receivedAt) } });
    await prisma.customerCashPosting.create({ data: { orderId: nativeOrder, paymentAttemptId: 'fixture-attempt',
      amountCents: cents(3000), createdAt: date('2026-12-03T01:23:00Z') } });
    await bankReceipt('fixture-native-duplicate', nativeOrder, 3000, receivedAt, '2026-12-03T01:02:00Z', 'Fixture-Gateway-Transfer');
    const after = await read(await financeBoard(request(financePath + analytics)));
    expect(metricBy(moduleBy(after, 'fin_core_4line'), 'cash_received')).toMatchObject({ value: 13000, previous: 2000 });
  });

  it('keeps an old organization approval out of merchant acceptance and customer cohorts', async () => {
    await seedBuyer();
    await accepted(unshippedOrder, 'fixture-real-acceptance', '2026-12-03T01:00:00Z', 40);
    const unknown = 'ORD-20261203-009';
    const createdAt = date('2026-12-03T01:10:00Z');
    await prisma.order.create({ data: { id: unknown, ownerScope: 'organization', customerId: buyer, email: privateValue,
      subtotal: 500, total: 500, status: 'confirmed', createdAt, statusHistory: { create: {
        fromStatus: 'pending', toStatus: 'confirmed', actorId: buyer, actorEmail: privateValue, createdAt,
        metadata: JSON.stringify({ action: 'organization_approved' }),
      } },
    } });
    const overview = await read(await overviewToday(request(todayPath)));
    expect(kpiBy(overview, 'confirmed_orders')).toBe(1);
    expect(kpiBy(overview, 'confirmed_revenue')).toBe(4000);
    expect(kpiBy(overview, 'acceptance_proof_review')).toBe(1);
    expect(overview.transactions.find(row => row.subjectId === unknown)?.headline).toBe('订单接单依据待核对');
    const marketing = await read(await marketingBoard(request(marketingPath + analytics)));
    expect(metricBy(moduleBy(marketing, 'mkt_cohort_rfm'), 'aov').value).toBe(4000);
  });

  it('leaves overdue volume and the affected aging bucket unknown when one or more principals lack evidence', async () => {
    await seedBuyer();
    await prisma.order.create({ data: { id: 'ORD-20261101-001', email: privateValue, customerId: buyer, subtotal: 0, total: 0,
      status: 'confirmed', createdAt: date('2026-11-01'), updatedAt: date('2026-11-01'),
      receivable: { create: { userId: buyer, amount: 50, status: 'open', confirmedAt: date('2026-11-01'),
        dueAt: date('2026-11-03'), termStartedAt: date('2026-11-01'), createdAt: date('2026-11-01') } },
    } });
    expect(kpiBy(await read(await overviewToday(request(todayPath))), 'overdue_amount')).toBeNull();
    await accepted(orderId, itemId, '2026-11-26T02:00:00Z', 100);
    await prisma.accountReceivable.create({ data: { orderId, userId: buyer, amount: 100, status: 'open',
      confirmedAt: date('2026-11-26'), termStartedAt: date('2026-11-26'), dueAt: date('2026-11-29'), createdAt: date('2026-11-26') } });
    const overview = await read(await overviewToday(request(todayPath)));
    const daily = await read(await financeBoard(request(financePath)));
    expect(kpiBy(overview, 'overdue_count')).toBeNull();
    expect(kpiBy(overview, 'overdue_amount')).toBeNull();
    expect(metricBy(daily.sections[1], 'overdue_30').value).toBeNull();
    expect(metricBy(daily.sections[0], 'receivable_review').value).toBe(1);
  });

  it('uses published catalog labels while excluding inactive labels and credential-like catalog text', async () => {
    await seedBuyer();
    const samples = [
      { brand: 'Synthetic Public Brand', category: 'Synthetic Public Category', published: true },
      { brand: 'Synthetic Hidden Brand', category: 'Synthetic Hidden Category', published: false },
      { brand: 'Authorization Bearer confidential-value', category: process.env.AUTH_SECRET!, published: true },
      { brand: 'sk_live_synthetic_catalog_secret', category: 'Cookie: private-state=hidden', published: true },
    ];
    for (const [index, entry] of samples.entries()) {
      const brand = await prisma.brand.create({ data: { name: entry.brand, isActive: entry.published } });
      const category = await prisma.productCategory.create({ data: { name: entry.category, isActive: entry.published } });
      const product = await prisma.product.create({ data: { name: privateItem, catalogNumber: 'SYN-FIXTURE-' + index,
        brand: entry.brand, price: 10, brandRecordId: brand.id, categoryRecordId: category.id,
      } });
      await accepted('ORD-20261203-01' + index, 'fixture-catalog-item-' + index, '2026-12-03T01:05:00Z', 10, { productId: product.id });
    }
    const board = await read(await marketingBoard(request(marketingPath + analytics)));
    const rows = JSON.stringify(moduleBy(board, 'mkt_brand_gap').table.rows);
    expect(rows).toContain('Synthetic Public Brand');
    expect(rows).toContain('Synthetic Public Category');
    expect(rows).toContain('目录归属待核对');
    for (const sample of samples.slice(1)) {
      expect(rows).not.toContain(sample.brand);
      expect(rows).not.toContain(sample.category);
    }
  });

  it('shows opaque dormant groups and repeated unlisted SKU demand with only a safe inquiry drill-through', async () => {
    await seedBuyer();
    await prisma.researchGroup.create({ data: { id: privateGroup, name: privateItem, status: 'approved', createdAt: date('2026-08-01') } });
    for (const [i, day] of ['01', '11', '21'].entries()) {
      await accepted('ORD-202608' + day + '-001', 'fixture-group-line-' + i, '2026-08-' + day + 'T03:00:00Z', 90,
        { group: privateGroup });
    }
    await inquiriesWithPrivateGap();
    const board = await read(await marketingBoard(request(marketingPath + analytics)));
    expect(moduleBy(board, 'mkt_cohort_rfm').table.rows).toMatchObject([{ cells: [expect.stringMatching(/^课题组 [A-F0-9]{20}$/),
      null, 3, 10, 104, 27000, 27000] }]);
    expect(moduleBy(board, 'mkt_brand_gap').table.rows).toMatchObject([{ cells: ['未录入需求', expect.stringMatching(/^商品需求 [A-F0-9]{20}$/),
      2, 6912, null, null], subject: { subjectKind: 'inquiry', subjectId: expect.stringMatching(/^INQ-/) } }]);
    expect(board.unconnectedSources.map(source => source.id)).toEqual(['advertising_spend', 'storefront_traffic']);
    expect(metricBy(moduleBy(board, 'mkt_funnel_sla'), 'quoted').value).toBe(2);
    expect(moduleBy(board, 'mkt_funnel_sla').table.rows[1].cells).toEqual(['2 至不足 8 小时', 2, 0, 0]);
    expect(metricBy(moduleBy(board, 'mkt_promo_roi'), 'daily_inquiries')).toMatchObject({ unit: 'count_per_day', value: 0.67 });
    vi.stubEnv('AUTH_SECRET', undefined);
    const withoutKey = await read(await marketingBoard(request(marketingPath + analytics)));
    expect(moduleBy(withoutKey, 'mkt_cohort_rfm').table.rows).toEqual([]);
    expect(moduleBy(withoutKey, 'mkt_cohort_rfm').notes.join()).toContain('暂无法生成匿名标签');
    expect(moduleBy(withoutKey, 'mkt_brand_gap').table.rows).toEqual([]);
    expect(metricBy(moduleBy(withoutKey, 'mkt_brand_gap'), 'gaps').value).toBe(1);
    expect(moduleBy(withoutKey, 'mkt_brand_gap').notes.join()).toContain('暂无法生成匿名标签');
  });
});
