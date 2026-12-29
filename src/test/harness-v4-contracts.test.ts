import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getQueue } from '@/app/api/internal/harness/v2/read/queue/route';
import { GET as getEvents } from '@/app/api/internal/harness/v2/read/events/route';
import { GET as getOrder } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as getInquiry } from '@/app/api/internal/harness/v2/read/inquiries/[id]/route';
import { prisma } from '@/lib/prisma';
import { closeTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture, seedV2Order, seedV2Records, v2Request } from './harness-brain-v2-fixture';

const f = fixture;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function readV2(response: Response) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(body).toMatchObject({ ok: true, schemaVersion: 2, environment: 'staging', region: 'cn' });
  return body.data;
}

beforeEach(async () => {
  clearV2Database();
  configureV2();
  vi.stubEnv('AUTH_SECRET', 'synthetic-v4-events-hmac-secret-key-for-tests');
  await seedV2Records();
});

afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
});

describe('Harness V4 Public Contracts (v2/read/queue, v2/read/events, workbenchProjection)', () => {
  it('enforces harness.brain.v2.read scope without requiring legacy harness.brain.read', async () => {
    expect((await getQueue(v2Request('read/queue', { token: null }))).status).toBe(401);
    expect((await getQueue(v2Request('read/queue', { credential: 'legacy' }))).status).toBe(403);
    expect((await getQueue(v2Request('read/queue', { credential: 'execute' }))).status).toBe(403);
    expect((await getQueue(v2Request('read/queue', { region: 'intl' }))).status).toBe(403);
    expect((await getQueue(v2Request('read/queue?extra=1'))).status).toBe(400);

    const since = new Date(Date.now() - 60_000).toISOString();
    expect((await getEvents(v2Request(`read/events?since=${encodeURIComponent(since)}`, { credential: 'legacy' }))).status).toBe(403);
    expect((await getEvents(v2Request('read/events'))).status).toBe(400);
    expect((await getEvents(v2Request(`read/events?since=${encodeURIComponent(since)}&cursor=abc`))).status).toBe(400);
  });

  it('returns authoritative queue rows with totalCents, hasOpenWork, stageLabel, adminPath, and settledOrders', async () => {
    await seedV2Order();
    // Create a truly settled archived order to verify includeSettled=1
    await prisma.order.create({
      data: {
        id: 'ORD-SYNTH-SETTLED-001',
        customerId: f.customer.id,
        email: f.customer.email,
        subtotal: 500,
        total: 500,
        status: 'completed',
        paymentMethod: 'alipay',
        archivedAt: new Date(),
        addressSnapshot: { create: { name: f.customer.name, phone: '010-5550123', address: 'Synthetic Lab', institution: f.institution } },
      },
    });
    // Create a completed order that still has an open receivable (must stay active with hasOpenWork=true!)
    await prisma.order.create({
      data: {
        id: 'ORD-SYNTH-COMPLETED-OPENFIN',
        customerId: f.customer.id,
        email: f.customer.email,
        subtotal: 880,
        total: 880,
        status: 'completed',
        paymentMethod: 'bank_transfer',
        addressSnapshot: { create: { name: f.customer.name, phone: '010-5550123', address: 'Synthetic Lab', institution: f.institution } },
        receivable: {
          create: {
            userId: f.customer.id,
            amount: 880,
            status: 'open',
            confirmedAt: new Date(),
            dueAt: new Date(Date.now() + 7 * 86_400_000),
          },
        },
      },
    });

    const data = await readV2(await getQueue(v2Request('read/queue?kind=all&includeSettled=1&limit=50')));
    expect(data.projectionVersion).toBe(4);
    expect(typeof data.serverTime).toBe('string');

    const activeOrder = data.orders.find((o: { orderId: string }) => o.orderId === f.orderId);
    expect(activeOrder).toBeDefined();
    expect(activeOrder.totalCents).toBeGreaterThan(0);
    expect(activeOrder.hasOpenWork).toBe(true);
    expect(activeOrder.adminPath).toBe(`/admin/orders?orderId=${encodeURIComponent(f.orderId)}`);
    expect(typeof activeOrder.stageLabel).toBe('string');

    const openFinCompleted = data.orders.find((o: { orderId: string }) => o.orderId === 'ORD-SYNTH-COMPLETED-OPENFIN');
    expect(openFinCompleted).toBeDefined();
    expect(openFinCompleted.hasOpenWork).toBe(true);
    expect(openFinCompleted.currentStage).toBe('finance');
    expect(openFinCompleted.totalCents).toBe(88_000);

    const settled = data.settledOrders.find((o: { orderId: string }) => o.orderId === 'ORD-SYNTH-SETTLED-001');
    expect(settled).toBeDefined();
    expect(settled.hasOpenWork).toBe(false);
    expect(settled.archived).toBe(true);
    expect(settled.totalCents).toBe(50_000);
    // Open-finance completed order must NEVER appear in settledOrders
    expect(data.settledOrders.some((o: { orderId: string }) => o.orderId === 'ORD-SYNTH-COMPLETED-OPENFIN')).toBe(false);

    const inq = data.inquiries.find((i: { inquiryId: string }) => i.inquiryId === f.inquiryId);
    expect(inq).toBeDefined();
    expect(inq.adminPath).toBe(`/admin/inquiries?inquiryId=${encodeURIComponent(f.inquiryId)}`);
  });

  it('streams all 22 event types via v2/read/events with preserved HMAC cursor and adminPath', async () => {
    const startIso = new Date(Date.now() - 10_000).toISOString();
    await seedV2Order();

    const first = await readV2(await getEvents(v2Request(`read/events?since=${encodeURIComponent(startIso)}&limit=50`)));
    expect(first.projectionVersion).toBe(4);
    expect(first.eventTypesCount).toBe(22);
    expect(typeof first.nextCursor).toBe('string');
    expect(first.nextCursor.length).toBeGreaterThanOrEqual(44);
    expect(first.events.some((e: { eventType: string; subjectId: string }) => e.eventType === 'order.created' && e.subjectId === f.orderId)).toBe(true);
    for (const ev of first.events) {
      expect(ev.adminPath).toMatch(/^\/admin\/(?:orders\?orderId=|inquiries\?inquiryId=)/);
    }

    // Subsequent change (after-sale case creation) must arrive on cursor continuation
    await prisma.afterSaleCase.create({
      data: {
        id: 'AS-SYNTH-V4-001',
        orderId: f.orderId,
        orderItemId: f.orderItemId,
        quantity: 1,
        issue: 'damaged',
        channel: 'email',
        report: 'Synthetic vial cracked in transit',
        reportedAt: new Date(),
        sourceReference: 'email:synth-as-001',
        sourceSha256: 'a'.repeat(64),
        sourceRow: 1,
        sourceKey: 'synth-as-v4-key-001',
        createdBy: f.actor.id,
        customerState: 'reported',
        supplierState: 'unreviewed',
      },
    });
    const second = await readV2(await getEvents(v2Request(`read/events?cursor=${encodeURIComponent(first.nextCursor)}&limit=50`)));
    expect(second.events.some((e: { eventType: string; subjectId: string; afterSaleCaseId?: string }) =>
      e.eventType === 'after_sale.case_created' && e.subjectId === f.orderId && e.afterSaleCaseId === 'AS-SYNTH-V4-001')).toBe(true);

    // Tampered cursor must fail with 400
    const badCursor = await getEvents(v2Request(`read/events?cursor=${encodeURIComponent('A'.repeat(60))}&limit=50`));
    expect(badCursor.status).toBe(400);
  });

  it('attaches authoritative workbenchProjection and verified adminPaths to order & inquiry detail reads', async () => {
    await seedV2Order();
    await prisma.order.update({ where: { id: f.orderId }, data: { inquiryId: f.inquiryId } });

    const orderData = await readV2(await getOrder(v2Request(`read/orders/${f.orderId}`), params(f.orderId)));
    expect(orderData.workbenchProjection).toMatchObject({
      schemaVersion: 4,
      currentStage: 'order',
      hasOpenWork: true,
      archived: false,
      totalCents: 20_000,
      subtotalCents: 20_000,
      cashPostedCents: 0,
      cashOutstandingCents: 20_000,
      customerInvoicedCents: expect.any(Number),
      customerRemainingInvoiceableCents: expect.any(Number),
      invoicePortalMounted: false,
      openAfterSaleCount: 0,
      adminPaths: {
        detail: `/admin/orders?orderId=${encodeURIComponent(f.orderId)}`,
        logistics: `/admin/orders?orderId=${encodeURIComponent(f.orderId)}&section=logistics`,
        purchases: `/admin/purchases?orderId=${encodeURIComponent(f.orderId)}`,
        finance: `/admin/finance?orderId=${encodeURIComponent(f.orderId)}`,
        afterSales: `/admin/after-sales?orderId=${encodeURIComponent(f.orderId)}`,
        customer: `/admin/users?userId=${encodeURIComponent(f.customer.id)}&q=${encodeURIComponent(f.customer.id)}`,
      },
    });
    expect(JSON.stringify(orderData.workbenchProjection.adminPaths)).not.toContain(f.customer.email);
    expect(Array.isArray(orderData.workbenchProjection.nextRecommendedActions)).toBe(true);

    const inquiryData = await readV2(await getInquiry(v2Request(`read/inquiries/${f.inquiryId}`), params(f.inquiryId)));
    expect(inquiryData.workbenchProjection).toMatchObject({
      schemaVersion: 4,
      convertedOrderId: f.orderId,
      currentStage: 'converted',
      pendingFeedbackCount: 0,
      adminPaths: {
        detail: `/admin/inquiries?inquiryId=${encodeURIComponent(f.inquiryId)}`,
        customer: `/admin/users?userId=${encodeURIComponent(f.customer.id)}&q=${encodeURIComponent(f.customer.id)}`,
      },
    });
    expect(JSON.stringify(inquiryData.workbenchProjection.adminPaths)).not.toContain(f.customer.email);
  });

  it('aligns stage, settled status, native Alipay cash, and inquiry expiry/archived guards across queue and detail', async () => {
    await seedV2Order();
    // 1. Confirmed order with an ordered PO (and linked requirement so shortage=0) must project as fulfillment
    await prisma.order.update({ where: { id: f.orderId }, data: { status: 'confirmed' } });
    const nowIso = new Date().toISOString();
    await prisma.purchaseOrder.create({
      data: {
        id: 'PO-SYNTH-ORDERED-001',
        orderId: f.orderId,
        groupKey: 'synth-group-ordered-001',
        status: 'ordered',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });
    await prisma.purchaseRequirement.create({
      data: {
        orderItemId: f.orderItemId,
        orderId: f.orderId,
        ownerId: f.actor.id,
        purchaseOrderId: 'PO-SYNTH-ORDERED-001',
        source: '{}',
        terms: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });
    const orderedDetail = await readV2(await getOrder(v2Request(`read/orders/${f.orderId}`), params(f.orderId)));
    expect(orderedDetail.workbenchProjection.currentStage).toBe('fulfillment');
    expect(orderedDetail.workbenchProjection.hasOpenWork).toBe(true);

    // 2. Unarchived completed prepay order with no open finance work must match settledOrders AND detail (hasOpenWork=false)
    await prisma.order.create({
      data: {
        id: 'ORD-SYNTH-COMPLETED-CLEAN',
        customerId: f.customer.id,
        email: f.customer.email,
        subtotal: 300,
        total: 300,
        status: 'completed',
        paymentMethod: 'alipay',
        paidAt: new Date(),
        addressSnapshot: { create: { name: f.customer.name, phone: '010-5550123', address: 'Synthetic Lab', institution: f.institution } },
        paymentAttempts: {
          create: {
            provider: 'alipay',
            outTradeNo: 'SYNTH-ALIPAY-CLEAN-001',
            tradeNo: 'SYNTH-ALIPAY-TRADE-001',
            amount: 300,
            status: 'paid',
            notifiedAt: new Date(),
            paidAt: new Date(),
          },
        },
        events: {
          create: {
            type: 'payment_received',
            metadata: JSON.stringify({
              outTradeNo: 'SYNTH-ALIPAY-CLEAN-001',
              tradeNo: 'SYNTH-ALIPAY-TRADE-001',
            }),
          },
        },
      },
    });
    const queue = await readV2(await getQueue(v2Request('read/queue?kind=order&includeSettled=1&limit=50')));
    expect(queue.settledOrders.some((o: { orderId: string }) => o.orderId === 'ORD-SYNTH-COMPLETED-CLEAN')).toBe(true);
    const cleanDetail = await readV2(await getOrder(v2Request('read/orders/ORD-SYNTH-COMPLETED-CLEAN'), params('ORD-SYNTH-COMPLETED-CLEAN')));
    expect(cleanDetail.workbenchProjection.hasOpenWork).toBe(false);
    expect(cleanDetail.workbenchProjection.currentStage).toBe('completed');
    expect(cleanDetail.workbenchProjection.cashPostedCents).toBe(30_000);

    // 3. Archived inquiry with stale pending feedback must still have hasOpenWork=false and tab=archived adminPath
    await prisma.inquiryFeedback.create({
      data: {
        inquiryId: f.inquiryId,
        actorType: 'customer',
        actorUserId: f.customer.id,
        actorEmail: f.customer.email,
        channel: 'website',
        feedbackType: 'price_negotiation',
        content: 'Old negotiation feedback',
        handlingStatus: 'pending',
      },
    });
    const negotiationInq = await readV2(await getInquiry(v2Request(`read/inquiries/${f.inquiryId}`), params(f.inquiryId)));
    expect(negotiationInq.workbenchProjection.currentStage).toBe('pricing');

    await prisma.inquiry.update({ where: { id: f.inquiryId }, data: { archivedAt: new Date() } });
    const archivedInq = await readV2(await getInquiry(v2Request(`read/inquiries/${f.inquiryId}`), params(f.inquiryId)));
    expect(archivedInq.workbenchProjection.hasOpenWork).toBe(false);
    expect(archivedInq.workbenchProjection.archived).toBe(true);
    expect(archivedInq.workbenchProjection.adminPaths.detail).toBe(`/admin/inquiries?tab=archived&inquiryId=${encodeURIComponent(f.inquiryId)}`);
  });
});
