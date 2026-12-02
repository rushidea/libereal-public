import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as inquiryChain } from '@/app/api/internal/harness/brain/inquiries/[id]/chain/route';
import { GET as orderChain } from '@/app/api/internal/harness/brain/orders/[id]/chain/route';
import { GET as overview } from '@/app/api/internal/harness/brain/overview/route';
import { GET as workQueue } from '@/app/api/internal/harness/brain/work-queue/route';
import {
  HARNESS_HEADER_CLIENT_ID, HARNESS_HEADER_ENV, HARNESS_HEADER_REGION, HARNESS_HEADER_TOKEN, sha256Hex,
} from '@/lib/harness-tools/auth';
import { brainDomains, type BrainEnvelope, type BrainInquiryChain, type BrainOrderChain, type BrainOverview, type BrainQueue } from '@/lib/harness-tools/brain-contract';
import { financeWorkspace } from '@/lib/finance-workspace';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { prisma } from '@/lib/prisma';
import { prepareSupplierQuoteReview, recordSupplierQuoteReply, validateSupplierQuoteReply } from '@/lib/supplier-quote-review';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';
import { advanceFixtureClock, orderId, secondOrderId, seedContinuationFixture, seedExchangeFixture } from './harness-continuation-fixture';

const origin = 'https://staging.libereal.cn';
const base = '/api/internal/harness/brain';
const token = 'synthetic-brain-test-token';
const clientId = 'synthetic-brain-client';
const expiry = '2031-06-01T00:00:00.000Z';
const now = '2031-05-03T03:00:00.000Z';
const sensitive = 'SYNTHETIC-PRIVATE-BRAIN';
const openInquiryId = 'synthetic-inquiry-open';
const singleInquiryId = 'synthetic-inquiry-single';
const multiInquiryId = 'synthetic-inquiry-multi';
const standaloneOrderId = 'synthetic-standalone-order';
const singleOrderId = 'synthetic-single-conversion';
const olderOrderId = 'synthetic-older-conversion';
const recentOrderId = 'synthetic-recent-conversion';

const routes = [
  { name: 'work queue', path: '/work-queue', get: workQueue },
  { name: 'inquiry chain', path: '/inquiries/' + openInquiryId + '/chain',
    get: (req: NextRequest) => inquiryChain(req, { params: Promise.resolve({ id: openInquiryId }) }) },
  { name: 'order chain', path: '/orders/' + orderId + '/chain',
    get: (req: NextRequest) => orderChain(req, { params: Promise.resolve({ id: orderId }) }) },
  { name: 'overview', path: '/overview', get: overview },
] as const;

function configure(changes: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) {
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true, environment: 'staging', clients: [{
      clientId, tokenSha256: sha256Hex(token), allowedRegions: ['cn'], expiresAt: expiry, scopes: ['harness.brain.read'],
      ...changes,
    }], ...settings,
  }));
}

function request(path: string, changes: Record<string, string | null> = {}, url = origin, method = 'GET') {
  const headers = new Headers({
    [HARNESS_HEADER_CLIENT_ID]: clientId,
    [HARNESS_HEADER_ENV]: 'staging',
    [HARNESS_HEADER_TOKEN]: token,
    [HARNESS_HEADER_REGION]: 'cn',
  });
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) headers.delete(key);
    else headers.set(key, value);
  }
  return new NextRequest(url + base + path, { headers, method });
}

async function read<T>(response: Response, region = 'cn'): Promise<BrainEnvelope<T>> {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(body).toMatchObject({ ok: true, schemaVersion: 1, environment: 'staging', region });
  expect(Number.isFinite(Date.parse(body.readAt))).toBe(true);
  const serialized = JSON.stringify(body);
  for (const marker of [sensitive, token, 'SYNTHETIC-HIDDEN-PAYER', 'SYNTHETIC-HIDDEN-ACCOUNT',
    'SYNTHETIC-HIDDEN-REFUND-PARTY', 'SYNTHETIC-HIDDEN-REFUND-ACCOUNT', 'SYNTH-BANK-PRIMARY']) {
    expect(serialized).not.toContain(marker);
  }
  expect(serialized).not.toMatch(/"(?:email|phone|address|institution|customerName|notes|report|actorEmail|operationLogs|receivingAccount|bankTrace|cookie|token)"\s*:/i);
  return body;
}

async function rejected(response: Response, status: number, errorClass: string, code: string) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('etag')).toBeNull();
  expect(body).toEqual({ ok: false, errorClass, code, retryable: status >= 500, message: expect.any(String) });
}

function getInquiry(id: string) {
  return inquiryChain(request('/inquiries/' + id + '/chain'), { params: Promise.resolve({ id }) });
}

function getOrder(id: string) {
  return orderChain(request('/orders/' + id + '/chain'), { params: Promise.resolve({ id }) });
}

async function seedQueue() {
  const oldDate = new Date('2031-04-29T03:00:00.000Z');
  const recentDate = new Date('2031-05-02T03:00:00.000Z');
  const brand = await prisma.brand.create({ data: {
    name: 'Synthetic Brain Brand', slug: 'synthetic-brain-brand', isActive: true,
    supplierQuoteRequiredAbove: 1_000, defaultDiscountRate: 0.9,
  } });
  const product = await prisma.product.create({ data: {
    catalogNumber: 'SYNTH-BRAIN', name: sensitive, brand: brand.name, brandRecordId: brand.id,
    price: 2_000, originalPrice: 2_000,
  } });
  for (const id of [openInquiryId, singleInquiryId, multiInquiryId, 'synthetic-inquiry-archived']) {
    await prisma.inquiry.create({ data: {
      id, name: sensitive, email: sensitive + '@example.invalid', phone: '0000', address: sensitive, institution: sensitive,
      notes: sensitive, operationLogs: JSON.stringify([{ email: sensitive }]), createdAt: oldDate,
      archivedAt: id.endsWith('archived') ? recentDate : null,
      hasUnresolvedPricing: id === openInquiryId,
      inquiryItems: { create: {
        position: 0, name: sensitive, productId: product.id, quantity: 1, createdAt: oldDate, updatedAt: oldDate,
      } },
    } });
  }
  for (const [id, inquiryId, createdAt] of [
    [standaloneOrderId, null, recentDate], [singleOrderId, singleInquiryId, recentDate],
    [olderOrderId, multiInquiryId, oldDate], [recentOrderId, multiInquiryId, recentDate],
  ] as const) {
    await prisma.order.create({ data: { id, inquiryId, email: sensitive + '@example.invalid', subtotal: 100, total: 100, createdAt } });
  }
  await seedFeedback('pending', oldDate);
  await seedFeedback('resolved', oldDate);
}

function seedFeedback(handlingStatus: string, createdAt = new Date()) {
  return prisma.inquiryFeedback.create({ data: {
    inquiryId: openInquiryId, actorType: 'customer', actorEmail: sensitive + '@example.invalid', actorName: sensitive,
    channel: 'email', channelReference: sensitive, feedbackType: 'consultation', content: sensitive, resolutionNote: sensitive,
    handlingStatus, createdAt, updatedAt: createdAt,
  } });
}

function checkVersion(response: Response, payload: { objectVersion: string }) {
  expect(payload.objectVersion).toMatch(/^[0-9a-f]{64}$/);
  expect(response.headers.get('etag')).toBe('W/"' + payload.objectVersion + '"');
}

describe('Harness brain read routes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', origin);
    vi.stubEnv('AUTH_URL', origin);
    vi.stubEnv('NEXTAUTH_URL', origin);
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG_PATH', undefined);
    vi.stubEnv('FULFILLMENT_CARRIER_SOURCE', 'synthetic-carrier-feed');
    vi.stubEnv('FULFILLMENT_CARRIER_SECRET', 'synthetic-fixture-carrier-secret-with-32-bytes');
    clearAllTables(getTestDb());
    configure();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  it.each(routes)('enforces machine-only staging authorization for $name', async ({ path, get }) => {
    const forbidden = async (req: NextRequest) => rejected(await get(req), 403, 'forbidden', 'BRAIN_FORBIDDEN');

    const noToken = { [HARNESS_HEADER_TOKEN]: null };
    const cookie = '__Secure-authjs.session-token=' + sensitive;
    await rejected(await get(request(path, noToken)), 401, 'unauthorized', 'BRAIN_UNAUTHORIZED');
    await rejected(await get(request(path, { [HARNESS_HEADER_TOKEN]: 'wrong-synthetic-token' })), 401, 'unauthorized', 'BRAIN_UNAUTHORIZED');
    await forbidden(request(path, { ...noToken, [HARNESS_HEADER_CLIENT_ID]: null, cookie }));
    await forbidden(request(path, { cookie }));
    await forbidden(request(path, { authorization: 'Bearer ' + sensitive }));
    await forbidden(request(path, { 'x-admin-role': 'admin' }));
    await forbidden(request(path, { [HARNESS_HEADER_ENV]: 'production' }));
    await forbidden(request(path, { [HARNESS_HEADER_REGION]: null }));
    await forbidden(request(path, { [HARNESS_HEADER_REGION]: 'regional-other' }));
    await forbidden(request(path, { [HARNESS_HEADER_REGION]: 'intl' }));
    await forbidden(request(path, { 'x-forwarded-host': 'staging.libereal.cn' }, 'https://example.invalid'));

    vi.stubEnv('AUTH_URL', 'https://example.invalid');
    await forbidden(request(path));
    vi.stubEnv('AUTH_URL', origin);

    configure({ scopes: ['events.read'], allowedRegions: undefined, expiresAt: undefined });
    await forbidden(request(path));
    configure({ expiresAt: now });
    await forbidden(request(path));
    configure({ revoked: true });
    await forbidden(request(path));
    configure({}, { enabled: false });
    await rejected(await get(request(path)), 503, 'disabled', 'BRAIN_DISABLED');
  });

  it('does not admit reserved write scopes or grant an existing write scope', async () => {
    configure({ scopes: ['harness.brain.read', 'harness.brain.write.draft'] });
    await rejected(await workQueue(request('/work-queue')), 503, 'disabled', 'BRAIN_DISABLED');
    configure({ scopes: ['harness.brain.read', 'inquiry.lease'] });
    await rejected(await workQueue(request('/work-queue')), 503, 'disabled', 'BRAIN_DISABLED');
    configure({ allowedRegions: undefined });
    await rejected(await workQueue(request('/work-queue')), 503, 'disabled', 'BRAIN_DISABLED');
    configure();
    await rejected(await workQueue(request('/work-queue', {}, origin, 'POST')), 405, 'validation_error', 'BRAIN_METHOD_FORBIDDEN');
    await rejected(await overview(request('/overview?unexpected=1')), 400, 'validation_error', 'INVALID_BRAIN_REQUEST');
  });

  it('pages mixed work and keeps site counts independent of kind, stage, cursor and page size', async () => {
    await seedQueue();
    configure({ allowedRegions: ['cn', 'intl'] });
    const first = await read<BrainQueue>(await workQueue(request('/work-queue?limit=1')));
    expect(first.inquiries).toHaveLength(1);
    expect(first.orders).toHaveLength(0);
    expect(Object.keys(first.counts)).toEqual([...brainDomains]);
    expect(first.counts.pricing).toEqual({ active: 1, overdue: 1 });
    expect(first.counts.order).toEqual({ active: 4, overdue: 1 });
    for (const domain of brainDomains) {
      expect(first.counts[domain].overdue).toBeGreaterThanOrEqual(0);
      expect(first.counts[domain].active).toBeGreaterThanOrEqual(first.counts[domain].overdue);
    }
    expect(first.nextCursor).toBeTruthy();
    const savedCursor = encodeURIComponent(first.nextCursor!);
    await rejected(await workQueue(request('/work-queue?limit=1&cursor=' + savedCursor, { [HARNESS_HEADER_REGION]: 'intl' })),
      400, 'validation_error', 'INVALID_BRAIN_REQUEST');
    await rejected(await workQueue(request('/work-queue?kind=inquiry&cursor=' + savedCursor)),
      400, 'validation_error', 'INVALID_BRAIN_REQUEST');
    await rejected(await workQueue(request('/work-queue?stage=pricing&cursor=' + savedCursor)),
      400, 'validation_error', 'INVALID_BRAIN_REQUEST');

    const inquiryIds = first.inquiries.map(row => row.inquiryId);
    const orderIds: string[] = [];
    let cursor = first.nextCursor;
    for (let pageIndex = 1; cursor && pageIndex < 8; pageIndex++) {
      const page: BrainEnvelope<BrainQueue> = await read<BrainQueue>(await workQueue(request('/work-queue?limit=1&cursor=' + encodeURIComponent(cursor))));
      expect(page.inquiries.length + page.orders.length).toBe(1);
      expect(page.counts).toEqual(first.counts);
      inquiryIds.push(...page.inquiries.map(row => row.inquiryId));
      orderIds.push(...page.orders.map(row => row.orderId));
      cursor = page.nextCursor;
    }
    expect(cursor).toBeNull();
    expect(inquiryIds.sort()).toEqual([multiInquiryId, openInquiryId, singleInquiryId].sort());
    expect(orderIds.sort()).toEqual([standaloneOrderId, singleOrderId, olderOrderId, recentOrderId].sort());

    const pricing = await read<BrainQueue>(await workQueue(request('/work-queue?kind=inquiry&stage=pricing&limit=100',
      { [HARNESS_HEADER_REGION]: 'intl' })), 'intl');
    expect(pricing.inquiries).toEqual([expect.objectContaining({
      inquiryId: openInquiryId, stage: 'pricing', itemCount: 1, convertedOrderId: null,
    })]);
    expect(pricing.orders).toEqual([]);
    expect(pricing.counts).toEqual(first.counts);
    expect(pricing.nextCursor).toBeNull();
    const converted = await read<BrainQueue>(await workQueue(request('/work-queue?kind=inquiry&stage=converted')));
    expect(Object.fromEntries(converted.inquiries.map(row => [row.inquiryId, row.convertedOrderId])))
      .toEqual({ [singleInquiryId]: singleOrderId, [multiInquiryId]: recentOrderId });
    const orders = await read<BrainQueue>(await workQueue(request('/work-queue?kind=order&stage=order')));
    expect(orders.inquiries).toEqual([]);
    expect(orders.orders).toHaveLength(4);
    expect(orders.orders).toContainEqual(expect.objectContaining({
      orderId: recentOrderId, sourceInquiryId: multiInquiryId, currentStage: 'order', afterSaleCount: 0,
    }));
  });

  it.each(['?kind=other', '?kind=order&stage=pricing', '?stage=unrecognized', '?limit=0', '?limit=101',
    '?kind=all&kind=all', '?cursor=broken', '?unexpected=1'])('rejects an invalid queue query %s', async search => {
    await rejected(await workQueue(request('/work-queue' + search)), 400, 'validation_error', 'INVALID_BRAIN_REQUEST');
  });

  it('projects inquiry evidence, a stable version, and zero, one or multiple converted orders', async () => {
    await seedQueue();
    const response = await getInquiry(openInquiryId);
    const open = await read<BrainInquiryChain>(response);
    checkVersion(response, open);
    expect(open).toMatchObject({
      currentStage: 'pricing', convertedOrderId: null, convertedOrderIds: [],
      inquiry: { itemCount: 1, archived: false }, feedback: { count: 2, pendingCount: 1, resolvedCount: 1, ignoredCount: 0 },
      supplierEvidence: { count: 1, entries: [{ status: 'not_prepared', quantity: 1 }] },
      pricing: { itemCount: 1, unresolvedPricing: true },
      availableActions: [{ domain: 'inquiry', enabled: false }, { domain: 'pricing', enabled: false }],
    });

    advanceFixtureClock();
    const repeated = await getInquiry(openInquiryId);
    const reread = await read<BrainInquiryChain>(repeated);
    expect(reread.readAt).not.toBe(open.readAt);
    expect(reread.objectVersion).toBe(open.objectVersion);
    expect(repeated.headers.get('etag')).toBe(response.headers.get('etag'));
    await seedFeedback('ignored');
    const updated = await getInquiry(openInquiryId);
    const changed = await read<BrainInquiryChain>(updated);
    expect(changed.feedback).toEqual({
      count: 3, pendingCount: 1, resolvedCount: 1, ignoredCount: 1,
      types: { consultation: 3, intent_confirm: 0, price_negotiation: 0, terms_change: 0, unknown: 0 },
    });
    expect(changed.objectVersion).not.toBe(open.objectVersion);
    checkVersion(updated, changed);

    expect(await read<BrainInquiryChain>(await getInquiry(singleInquiryId))).toMatchObject({
      currentStage: 'converted', convertedOrderId: singleOrderId, convertedOrderIds: [singleOrderId], availableActions: [],
    });
    expect(await read<BrainInquiryChain>(await getInquiry(multiInquiryId))).toMatchObject({
      currentStage: 'converted', convertedOrderId: recentOrderId, convertedOrderIds: [recentOrderId, olderOrderId], availableActions: [],
    });
    expect(await read<BrainOrderChain>(await getOrder(recentOrderId))).toMatchObject({
      sourceInquiryId: multiInquiryId, sourceInquiry: { inquiryId: multiInquiryId, itemCount: 1 },
    });
    expect(await read<BrainOrderChain>(await getOrder(standaloneOrderId))).toMatchObject({ sourceInquiryId: null, sourceInquiry: null });
  });

  it('retains the verified supplier offer after conversion and excludes malformed stored terms', async () => {
    await seedQueue();
    const item = await prisma.inquiryItem.findFirstOrThrow({ where: { inquiryId: openInquiryId } });
    const actor = { id: 'synthetic-reviewer', email: sensitive + '@example.invalid' };
    const review = await prisma.$transaction(tx => prepareSupplierQuoteReview(tx, { inquiryId: openInquiryId, inquiryItemId: item.id, actor }));
    const reply = { supplier: sensitive, channel: sensitive, reference: sensitive, currency: 'CNY', taxBasis: 'included',
      supplierUnitPrice: 100, customerUnitPrice: review.scope.customerPricing.finalPrice, leadTime: sensitive, conditions: sensitive,
      customerConditions: sensitive, validUntil: '2031-05-04T00:00:00.000Z' };
    await prisma.$transaction(tx => recordSupplierQuoteReply(tx, { inquiryId: openInquiryId, reviewId: review.reviewId,
      requestHash: review.requestHash, reply, actor }));
    const expected = { currency: 'CNY', taxBasis: 'included', supplierUnitPrice: 100, customerUnitPrice: reply.customerUnitPrice, validUntil: reply.validUntil };
    const product = await prisma.product.findUniqueOrThrow({ where: { id: item.productId! }, select: { id: true, originalPrice: true } });
    await prisma.product.update({ where: { id: product.id }, data: { originalPrice: 2400 } });
    expect((await read<BrainInquiryChain>(await getInquiry(openInquiryId))).supplierEvidence)
      .toEqual({ count: 1, entries: [{ status: 'source_changed', quantity: 1, quote: null }] });
    await prisma.product.update({ where: { id: product.id }, data: { originalPrice: product.originalPrice } });
    await prisma.order.create({ data: { inquiryId: openInquiryId, status: 'completed', paidAt: new Date(), email: actor.email, total: 12, subtotal: 12 } });
    await prisma.inquiry.update({ where: { id: openInquiryId }, data: { status: 'closed' } });
    expect((await read<BrainInquiryChain>(await getInquiry(openInquiryId))).supplierEvidence)
      .toEqual({ count: 1, entries: [{ status: 'succeeded', quantity: 1, quote: expected }] });
    vi.setSystemTime(new Date('2031-05-05T00:00:00.000Z'));
    expect((await read<BrainInquiryChain>(await getInquiry(openInquiryId))).supplierEvidence.entries)
      .toEqual([{ status: 'expired', quantity: 1, quote: expected }]);

    const invalid = { ...reply, taxBasis: ['included'] };
    expect(() => validateSupplierQuoteReply(invalid, new Date(now))).toThrow();
    const task = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: review.reviewId } });
    const result = { ...JSON.parse(task.result!), reply: invalid, replyHash: pricingContentHash({ requestHash: review.requestHash, reply: invalid }) };
    await prisma.backgroundTask.update({ where: { id: task.id }, data: { result: JSON.stringify(result) } });
    expect((await read<BrainInquiryChain>(await getInquiry(openInquiryId))).supplierEvidence).toEqual({ count: 0, entries: [] });
  });

  it('puts a completed order in finance only while an unissued customer invoice is ready and has a balance', async () => {
    const id = 'synthetic-completed-invoice';
    await prisma.order.create({ data: { id, status: 'completed', paidAt: new Date(now), email: sensitive + '@example.invalid', subtotal: 40, total: 40 } });
    const plan = await prisma.financeInvoicePlan.create({ data: { orderId: id, side: 'customer', trigger: 'manual', grossCents: 4000,
      partyKey: 'order:' + id, issuer: sensitive, recipient: sensitive, ownerId: 'synthetic-finance', reference: sensitive, sha256: sha256Hex(id) } });
    const queue = async () => read<BrainQueue>(await workQueue(request('/work-queue?kind=order&stage=finance&limit=1')));
    expect((await queue()).orders).toEqual([]);
    const at = new Date(now);
    await prisma.financeEvent.create({ data: { orderId: id, planId: plan.id, action: 'confirm_condition', actorId: 'synthetic-finance',
      requestKey: id, intentHash: sha256Hex(id), approvedHash: sha256Hex(id), detail: JSON.stringify({ operation: { occurredAt: at.toISOString() } }), createdAt: at } });
    const view = await prisma.$transaction(tx => financeWorkspace(tx, id));
    expect(view.invoicePlans[0]).toMatchObject({ remainingCents: 4000, manualAt: now });
    const page = await queue();
    expect(page.counts.finance).toEqual({ active: 1, overdue: 0 });
    expect(page.orders).toEqual([expect.objectContaining({ orderId: id, currentStage: 'finance',
      stageSummary: expect.objectContaining({ finance: { count: 1, pending: true } }) })]);
    const chain = await read<BrainOrderChain>(await getOrder(id));
    expect(chain).toMatchObject({ currentStage: 'finance', stages: { finance: { invoiceStatus: 'not_issued' } } });
    expect(chain.availableActions.map(action => action.domain)).toContain('finance');

    const invoice = await prisma.financeInvoice.create({ data: { side: 'customer', partyKey: plan.partyKey, issuer: plan.issuer, recipient: plan.recipient,
      number: id, identityKey: sha256Hex(id), reference: sensitive, sha256: sha256Hex(id), issuedAt: at, grossCents: 4000, actorId: 'synthetic-finance' } });
    await prisma.financeInvoiceAllocation.create({ data: { invoiceId: invoice.id, planId: plan.id, amountCents: 4000 } });
    expect(await queue()).toMatchObject({ orders: [], counts: { finance: { active: 0, overdue: 0 } } });
    expect((await read<BrainOrderChain>(await getOrder(id))).stages.finance.invoiceStatus).toBe('complete');
  });

  it('keeps an actual unpaid supplier contract in finance after the order and customer receivable close', async () => {
    const f = await seedContinuationFixture();
    await prisma.order.updateMany({ data: { status: 'completed', paidAt: new Date() } });
    await prisma.accountReceivable.updateMany({ data: { status: 'paid' } });
    await prisma.fulfillmentParcel.updateMany({ data: { status: 'delivered' } });
    await prisma.afterSaleEvent.deleteMany({ where: { caseId: f.caseId } });
    await prisma.afterSaleCase.delete({ where: { id: f.caseId } });
    await prisma.financeEvent.create({ data: { orderId, planId: f.invoicePlanId, action: 'close_plan', actorId: 'synthetic-finance',
      requestKey: 'synthetic-plan-closed', intentHash: sha256Hex(orderId), approvedHash: sha256Hex(orderId),
      detail: JSON.stringify({ operation: { occurredAt: new Date().toISOString(), stoppedCents: 10_000 } }), createdAt: new Date() } });
    const view = await prisma.$transaction(tx => financeWorkspace(tx, orderId));
    const due = view.purchases.reduce((sum, po) => sum + (po.dueCents ?? 0), 0);
    expect(due).toBe(6600);
    const queue = async () => read<BrainQueue>(await workQueue(request('/work-queue?kind=order&stage=finance')));
    expect(await queue()).toMatchObject({ orders: [{ orderId, currentStage: 'finance', stageSummary: { finance: { pending: true } } }],
      counts: { finance: { active: 1, overdue: 0 } } });
    expect(await read<BrainOrderChain>(await getOrder(orderId))).toMatchObject({ currentStage: 'finance', stages: { finance: { supplierPayablePending: 66 } } });

    for (const po of view.purchases) {
      if (!po.dueCents) continue;
      await prisma.purchaseActivity.create({ data: { id: 'synthetic-settle-' + po.id, orderId, purchaseOrderId: po.id, action: 'record_payment',
        actorId: 'synthetic-finance', amountCents: BigInt(po.dueCents), detail: '{}', createdAt: new Date().toISOString() } });
    }
    expect(await queue()).toMatchObject({ orders: [], counts: { finance: { active: 0, overdue: 0 } } });
    expect((await read<BrainOrderChain>(await getOrder(orderId))).stages.finance.supplierPayablePending).toBe(0);
  });

  it('uses outstanding parcel-level supplier decisions on a closed historical after-sale case', async () => {
    const f = await seedContinuationFixture();
    const old = new Date('2031-04-25T00:00:00.000Z');
    await prisma.afterSaleCase.update({ where: { id: f.caseId }, data: { customerState: 'closed', supplierState: 'resolved', reportedAt: old } });
    await prisma.afterSaleEvent.updateMany({ where: { caseId: f.caseId }, data: { createdAt: old } });
    const chain = await read<BrainOrderChain>(await getOrder(orderId));
    expect(chain.stages.afterSale.cases[0]).toMatchObject({ caseStatus: 'closed', supplierState: 'unreviewed' });
    expect(chain.currentStage).toBe('after_sale');
    const queue = await read<BrainQueue>(await workQueue(request('/work-queue?kind=order&stage=after_sale')));
    expect(queue).toMatchObject({ orders: [{ orderId, currentStage: 'after_sale', attentionFlags: expect.arrayContaining(['overdue']) }],
      counts: { after_sale: { active: 1, overdue: 1 } } });
  });

  it('returns every attached after-sale case, keeps sibling orders separate, and versions visible state', async () => {
    const fixture = await seedContinuationFixture();
    const sibling = await read<BrainOrderChain>(await getOrder(secondOrderId));
    expect(sibling.stages.afterSale).toEqual({ cases: [], count: 0, state: 'none' });
    const siblingCase = await prisma.afterSaleCase.create({ data: {
      id: 'synthetic-sibling-case', orderId: secondOrderId, orderItemId: 'synthetic-sibling-line',
      quantity: 1, issue: 'other', channel: 'email', report: sensitive, reportedAt: new Date(),
      sourceReference: sensitive, sourceSha256: sha256Hex(sensitive), sourceRow: 1,
      sourceKey: sha256Hex('synthetic-sibling-case'), createdBy: 'synthetic-operator',
      customerState: 'closed', supplierState: 'no_claim',
    } });
    const response = await getOrder(orderId);
    const initial = await read<BrainOrderChain>(response);
    checkVersion(response, initial);
    expect(initial.currentStage).toBe('after_sale');
    expect(initial.stages).toMatchObject({
      order: { currency: 'CNY', itemCount: 2 },
      purchase: { requirementCount: 2, purchaseOrderCount: 2 },
      fulfillment: { packageCount: 2, directShipmentCount: 1 },
      finance: { currency: 'CNY', allocatedAmount: 80 },
      afterSale: { count: 1, state: 'present', cases: [{ caseId: fixture.caseId }] },
    });
    expect(initial.availableActions).toContainEqual({
      domain: 'after_sale', code: 'review_after_sale', phase: 3, requiresApproval: true, enabled: false,
    });

    advanceFixtureClock();
    const repeated = await getOrder(orderId);
    const reread = await read<BrainOrderChain>(repeated);
    expect(reread.readAt).not.toBe(initial.readAt);
    expect(reread.objectVersion).toBe(initial.objectVersion);
    expect(repeated.headers.get('etag')).toBe(response.headers.get('etag'));

    const exchange = await seedExchangeFixture(fixture);
    const updated = await getOrder(orderId);
    const changed = await read<BrainOrderChain>(updated);
    expect(changed.stages.afterSale).toMatchObject({ count: 2, state: 'present' });
    expect(changed.stages.afterSale.cases.map(row => row.caseId).sort()).toEqual([fixture.caseId, exchange.caseId].sort());
    expect(changed.objectVersion).not.toBe(initial.objectVersion);
    checkVersion(updated, changed);
    expect((await read<BrainOrderChain>(await getOrder(secondOrderId))).stages.afterSale).toMatchObject({
      count: 1, state: 'present', cases: [{ caseId: siblingCase.id }],
    });
    const saleQueue = await read<BrainQueue>(await workQueue(request('/work-queue?kind=order&stage=after_sale')));
    expect(saleQueue.orders).toEqual([expect.objectContaining({
      orderId, afterSaleCount: 2, currentStage: 'after_sale',
      stageSummary: expect.objectContaining({ afterSale: { count: 2, pending: true } }),
    })]);
    expect(saleQueue.counts.after_sale).toEqual({ active: 1, overdue: 0 });
  });

  it('aggregates staging operations, finance and all five promotion states without exposing a promotion name', async () => {
    // The shared analytics query also reads pending recipes and organizations.
    getTestDb().exec(`
      CREATE TABLE IF NOT EXISTS UserCreatedRecipe (id TEXT PRIMARY KEY, status TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY, status TEXT NOT NULL);
    `);
    await seedQueue();
    const previous = new Date('2031-05-01T00:00:00.000Z');
    const upcoming = new Date('2031-05-05T00:00:00.000Z');
    const nextMonth = new Date('2031-06-05T00:00:00.000Z');
    for (const [status, startsAt, endsAt] of [
      ['active', previous, upcoming], ['active', upcoming, nextMonth], ['paused', previous, upcoming],
      ['draft', previous, upcoming], ['active', new Date('2031-04-01T00:00:00.000Z'), previous],
    ] as const) {
      await prisma.promotion.create({ data: { name: sensitive, status, startsAt, endsAt, type: 'discount_rate', value: 0.9 } });
    }

    const res = await overview(request('/overview', { host: 'staging.libereal.cn' }, 'http://127.0.0.1:3000'));
    const result = await read<BrainOverview>(res);
    expect(result.analytics).toMatchObject({
      pendingInquiries: 1, overdueInquiries: 1, pendingOrders: 4, overdueOrders: 1,
      newCustomersMonth: 0, currency: 'CNY', revenueToday: 0,
    });
    expect(result.analytics.revenue30d).toHaveLength(30);
    expect(result.finance).toMatchObject({
      currency: 'CNY', receivableAmount: 0, receivableCount: 0, receivableOverdueCount: 0, attentionOrders: 0,
      supplierDifferences: 0, invoiceFollowups: 0,
    });
    expect(result.promotions).toEqual({ activeCount: 1, scheduledCount: 1, pausedCount: 1, draftCount: 1, endedCount: 1 });
  });

  it('returns the same safe error for missing documents and denies reads revoked while in flight', async () => {
    await seedQueue();
    const missing = 'synthetic-unknown-document';
    await rejected(await getInquiry(missing), 404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND');
    await rejected(await getOrder(missing), 404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND');
    await rejected(await orderChain(request('/orders/invalid/chain'), { params: Promise.resolve({ id: '..' }) }),
      400, 'validation_error', 'INVALID_BRAIN_REQUEST');
    for (const id of [openInquiryId, missing]) {
      configure();
      const { promise: params, resolve } = Promise.withResolvers<{ id: string }>();
      const pending = inquiryChain(request('/inquiries/' + id + '/chain'), { params });
      configure({ revoked: true });
      resolve({ id });
      await rejected(await pending, 403, 'forbidden', 'BRAIN_FORBIDDEN');
    }
  });
});
