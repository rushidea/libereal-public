import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as previewDraft } from '@/app/api/internal/harness/brain/drafts/preview/route';
import { GET as events } from '@/app/api/internal/harness/brain/events/route';
import { GET as inquiryChain } from '@/app/api/internal/harness/brain/inquiries/[id]/chain/route';
import { GET as orderChain } from '@/app/api/internal/harness/brain/orders/[id]/chain/route';
import {
  HARNESS_HEADER_CLIENT_ID, HARNESS_HEADER_ENV, HARNESS_HEADER_REGION, HARNESS_HEADER_TOKEN, sha256Hex,
} from '@/lib/harness-tools/auth';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';
import { advanceFixtureClock, directLineId, orderId, secondOrderId, seedContinuationFixture } from './harness-continuation-fixture';

const origin = 'https://staging.libereal.cn';
const base = '/api/internal/harness/brain';
const contractHeader = 'x-libereal-harness-brain-contract';
const token = 'synthetic-brain-phase2-token';
const otherToken = 'synthetic-brain-phase2-other-token';
const cursorSecret = 'synthetic-brain-phase2-cursor-secret';
const clientId = 'synthetic-brain-phase2';
const otherClientId = 'synthetic-brain-phase2-other';
const now = '2031-05-03T03:00:00.000Z';
const since = '2020-01-01T00:00:00.000Z';
const timestamp = '2031-05-03T02:00:00.000Z';
const inquiryId = 'synthetic-phase2-inquiry';
const inquiryItemId = 'synthetic-phase2-inquiry-line';
const quoteId = 'synthetic-phase2-quote';
const quoteItemId = 'synthetic-phase2-quote-line';
const conversionInquiryId = 'synthetic-phase2-conversion';
const convertedOrderId = 'synthetic-phase2-converted-order';
const privateText = 'SYNTHETIC-PHASE2-PRIVATE-TEXT';
const phone = '15600001111';
const hashPattern = /^[a-f0-9]{64}$/;
const fetchDenied = vi.fn(async () => { throw new Error('Live network I/O is disabled in this suite'); });

type Envelope = { ok: true; schemaVersion: 1; environment: 'staging'; region: 'cn' | 'intl'; readAt: string };
type Event = {
  domain: string; eventId: string; eventType: string; occurredAt: string; sourceVersion: string; summary: string;
  subjectId: string; subjectKind: 'inquiry' | 'order'; convertedOrderId?: string; afterSaleCaseId?: string;
};
type EventPage = Envelope & { events: Event[]; nextCursor: string; hasMore: boolean };
type Chain = Envelope & { objectVersion: string; availableActions: Record<string, unknown>[] };
type Draft = Envelope & {
  objectVersion: string; actionHash: string; draftId: string; allowed: boolean; blockers: string[];
  facts: Record<string, number | boolean | null>;
};
type DraftRequest = {
  subjectKind: 'order' | 'inquiry'; subjectId: string; domain: string; actionCode: string;
  afterSaleCaseId?: string; params?: Record<string, unknown>;
};

function configure(revoked = false) {
  const authority = { allowedRegions: ['cn', 'intl'], expiresAt: '2031-06-01T00:00:00.000Z', scopes: ['harness.brain.read'] };
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true, environment: 'staging', clients: [
      { ...authority, clientId, tokenSha256: sha256Hex(token), revoked },
      { ...authority, clientId: otherClientId, tokenSha256: sha256Hex(otherToken) },
    ],
  }));
}

function request(path: string, options: { body?: string; headers?: Record<string, string>; method?: string } = {}) {
  return new NextRequest(origin + base + path, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers: {
      [HARNESS_HEADER_CLIENT_ID]: clientId, [HARNESS_HEADER_ENV]: 'staging',
      [HARNESS_HEADER_TOKEN]: token, [HARNESS_HEADER_REGION]: 'cn',
      ...(options.body !== undefined && { 'content-type': 'application/json' }),
      ...options.headers,
    },
    body: options.body,
  });
}

function poll(query: Record<string, string> | string, headers?: Record<string, string>) {
  return events(request('/events?' + new URLSearchParams(query), { headers }));
}

function draft(data: DraftRequest) {
  return previewDraft(request('/drafts/preview', { body: JSON.stringify(data) }));
}

function inquiryPreview(params?: DraftRequest['params']): DraftRequest {
  return { subjectKind: 'inquiry', subjectId: inquiryId, domain: 'inquiry', actionCode: 'prepare_quote_draft', params };
}

function readChain(subject: 'inquiry' | 'order', id: string, contract?: string) {
  const route = subject === 'inquiry' ? inquiryChain : orderChain;
  const path = subject === 'inquiry' ? 'inquiries' : 'orders';
  return route(request('/' + path + '/' + id + '/chain', {
    headers: contract ? { [contractHeader]: contract } : {},
  }), { params: Promise.resolve({ id }) });
}

async function safeBody(response: Response, status: number) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toBeNull();
  const encoded = JSON.stringify(body);
  for (const secret of [token, otherToken, cursorSecret, privateText, phone, '@example.invalid',
    'SYNTHETIC-HIDDEN-', 'SYNTH-BANK-', 'SYNTH-DIRECT-WAYBILL']) {
    expect(encoded).not.toContain(secret);
  }
  expect(encoded).not.toMatch(/"(?:email|phone|address|institution|name|customerName|notes|report|actorEmail|receivingAccount|bankTrace|cookie|token|attachment)"\s*:/i);
  return body;
}

async function success<T extends Envelope>(response: Response): Promise<T> {
  const body = await safeBody(response, 200);
  expect(body).toMatchObject({ ok: true, schemaVersion: 1, environment: 'staging', region: 'cn', readAt: expect.any(String) });
  expect(new Date(body.readAt).toISOString()).toBe(body.readAt);
  return body;
}

async function failure(response: Response, status: number, code: string) {
  const body = await safeBody(response, status);
  expect(response.headers.get('etag')).toBeNull();
  expect(body).toEqual({ ok: false, errorClass: expect.any(String), code, retryable: false, message: expect.any(String) });
  return body;
}

async function page(response: Response) {
  const body = await success<EventPage>(response);
  expect(response.headers.get('etag')).toBeNull();
  expect(body.nextCursor).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(typeof body.hasMore).toBe('boolean');
  return body;
}

async function seedInquiry() {
  const at = new Date(timestamp);
  const brand = await prisma.brand.create({ data: {
    name: 'Synthetic Phase 2 Brand', slug: 'synthetic-phase-2-brand', isActive: true,
    supplierQuoteRequiredAbove: 1000, defaultDiscountRate: 0.9,
  } });
  const product = await prisma.product.create({ data: {
    catalogNumber: 'SYNTH-PHASE2', name: privateText, brand: brand.name, brandRecordId: brand.id,
    price: 2000, originalPrice: 2000,
  } });
  const customer = { name: privateText, email: 'phase2-customer@example.invalid', phone, institution: privateText,
    address: privateText, notes: privateText, createdAt: at };
  await prisma.inquiry.create({ data: {
    ...customer, id: inquiryId, hasUnresolvedPricing: true,
    inquiryItems: { create: { id: inquiryItemId, position: 0, name: privateText, productId: product.id,
      quantity: 1, createdAt: at, updatedAt: at } },
    quotes: { create: { id: quoteId, version: 1, subtotal: 2000, createdAt: at, updatedAt: at, items: { create: {
      id: quoteItemId, position: 0, inquiryItemId, productId: product.id, catalogNumber: product.catalogNumber,
      name: privateText, unitPrice: 2000, quantity: 1, lineTotal: 2000, notes: privateText, createdAt: at, updatedAt: at,
    } } } },
  } });
  await prisma.inquiry.create({ data: { ...customer, id: conversionInquiryId } });
  await prisma.order.create({ data: {
    id: convertedOrderId, inquiryId: conversionInquiryId, email: customer.email, subtotal: 50, total: 50,
    status: 'pending', paymentMethod: 'alipay', paidAt: at, createdAt: at, updatedAt: at,
    orderItems: { create: [{ position: 0, productId: product.id, name: privateText,
      catalogNumber: product.catalogNumber, quantity: 1, unitPrice: 50 }] },
  } });
  await prisma.inquiryFeedback.create({ data: {
    inquiryId, actorType: 'customer', actorEmail: customer.email, actorName: privateText, channel: 'email',
    feedbackType: 'consultation', content: privateText, resolutionNote: privateText, createdAt: at, updatedAt: at,
  } });
  await prisma.notification.create({ data: {
    role: 'admin', email: 'admin', type: 'inquiry_feedback_received', title: privateText, content: privateText,
    metadata: JSON.stringify({ inquiryId, internal: privateText }), createdAt: at,
  } });
}

function audit(id: string, at: string) {
  return prisma.auditLog.create({ data: {
    id, action: 'inquiry.supplier_quote_reply_confirmed', resource: 'inquiries', targetType: 'Inquiry', targetId: inquiryId,
    createdAt: new Date(at), actorEmail: 'phase2-operator@example.invalid', reason: privateText, afterData: privateText,
  } });
}

async function readOnly<T>(run: () => Promise<T>) {
  const observer = getTestDb();
  const before = observer.pragma('data_version', { simple: true });
  await prisma.$executeRaw`PRAGMA query_only = ON`;
  try {
    const [pragma] = await prisma.$queryRaw<{ query_only: number | bigint }[]>`PRAGMA query_only`;
    expect(Number(pragma.query_only)).toBe(1);
    return await run();
  } finally {
    await prisma.$executeRaw`PRAGMA query_only = OFF`;
    expect(observer.pragma('data_version', { simple: true })).toBe(before);
  }
}

describe('Harness brain phase 2 routes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', origin);
    vi.stubEnv('AUTH_URL', origin);
    vi.stubEnv('NEXTAUTH_URL', origin);
    vi.stubEnv('AUTH_SECRET', cursorSecret);
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG_PATH', undefined);
    vi.stubEnv('FULFILLMENT_CARRIER_SOURCE', 'synthetic-carrier-feed');
    vi.stubEnv('FULFILLMENT_CARRIER_SECRET', 'synthetic-fixture-carrier-secret-with-32-bytes');
    fetchDenied.mockClear();
    vi.stubGlobal('fetch', fetchDenied);
    clearAllTables(getTestDb());
    configure();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
    expect(fetchDenied).not.toHaveBeenCalled();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  it('serves all seven domains, with conversion and after-sale joined to the correct subjects', async () => {
    const fixture = await seedContinuationFixture();
    await seedInquiry();
    await audit('synthetic-initial-supplier-audit', timestamp);
    await prisma.purchaseActivity.create({ data: {
      id: 'synthetic-phase2-supply-change', orderId, purchaseOrderId: fixture.supplier.direct, actorId: 'synthetic-operator',
      action: 'report_change', detail: JSON.stringify({ note: privateText }), createdAt: now,
    } });
    const result = await readOnly(async () => page(await poll({ since, limit: '100' })));
    expect(result.hasMore).toBe(false);
    expect([...new Set(result.events.map(row => row.domain))].sort()).toEqual([
      'after_sale', 'finance', 'fulfillment', 'inquiry', 'order', 'pricing', 'purchase',
    ]);
    for (const eventType of [
      'inquiry.created', 'inquiry.updated', 'inquiry.feedback_received', 'inquiry.supplier_quote_reply_confirmed',
      'pricing.quote_version_changed',
    ]) {
      expect(result.events).toContainEqual(expect.objectContaining({ subjectKind: 'inquiry', subjectId: inquiryId, eventType }));
    }
    expect(result.events.filter(row => row.eventType === 'inquiry.feedback_received' && row.subjectId === inquiryId)).toHaveLength(2);
    expect(result.events).toContainEqual(expect.objectContaining({
      eventType: 'inquiry.converted', subjectKind: 'inquiry', subjectId: conversionInquiryId, convertedOrderId,
    }));
    for (const eventType of [
      'order.created', 'order.status_changed', 'purchase.created', 'purchase.updated', 'purchase.supplier_payment_changed', 'purchase.supply_change',
      'fulfillment.parcel_dispatched', 'fulfillment.delivery_changed', 'finance.receivable_changed', 'finance.cash_posted',
      'finance.invoice_changed', 'after_sale.case_created', 'after_sale.case_updated',
    ]) {
      expect(result.events).toContainEqual(expect.objectContaining({ subjectKind: 'order', subjectId: orderId, eventType }));
    }
    const afterSale = result.events.filter(row => row.domain === 'after_sale');
    expect(afterSale.length).toBeGreaterThan(1);
    expect(afterSale.every(row => row.subjectKind === 'order' && row.subjectId === orderId && row.afterSaleCaseId === fixture.caseId)).toBe(true);
    for (const row of result.events) {
      expect(row.sourceVersion).toMatch(hashPattern);
      expect(row.eventId).toMatch(/^[a-z_]+:[a-z_.]+:[a-f0-9]{64}$/);
      expect(row.eventId.endsWith(':' + row.sourceVersion)).toBe(true);
      expect(new Date(row.occurredAt).toISOString()).toBe(row.occurredAt);
      expect(row.summary).toMatch(/[\u4e00-\u9fff]/);
    }
  });

  it('keeps same-time pages stable and consumes a late append after the frozen scan', async () => {
    await seedInquiry();
    await audit('synthetic-audit-z', timestamp);
    await audit('synthetic-audit-a', timestamp);
    const full = await page(await poll({ since, limit: '100' }));
    expect(full.events.length).toBeGreaterThan(2);
    expect(full.hasMore).toBe(false);

    let current = await page(await poll({ since, limit: '1' }));
    expect(current.hasMore).toBe(true);
    await audit('synthetic-late-audit', since);
    const observed = [...current.events];
    for (let remaining = full.events.length; current.hasMore && remaining > 0; remaining--) {
      current = await page(await poll({ cursor: current.nextCursor, limit: '1' }));
      expect(current.events).toHaveLength(1);
      observed.push(...current.events);
    }
    expect(current.hasMore).toBe(false);
    expect(observed).toEqual(full.events);
    expect(new Set(observed.map(row => row.eventId)).size).toBe(observed.length);

    const late = await page(await poll({ cursor: current.nextCursor }));
    expect(late.events).toEqual([expect.objectContaining({ occurredAt: since,
      eventType: 'inquiry.supplier_quote_reply_confirmed', subjectId: inquiryId })]);
    expect(late.hasMore).toBe(false);
    const idle = await page(await poll({ cursor: late.nextCursor }));
    expect(idle).toMatchObject({ events: [], hasMore: false, nextCursor: late.nextCursor });
    await prisma.auditLog.delete({ where: { id: 'synthetic-late-audit' } });
    await audit('synthetic-replacement-audit', since);
    await failure(await poll({ cursor: idle.nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
  });

  it('validates strict UTC, unambiguous queries, cursor integrity, and cursor scope', async () => {
    for (const query of ['', 'cursor=', 'cursor=broken', 'since=2031-02-29T00:00:00Z', 'since=2020-01-01T24:00:00Z',
      'since=2020-01-01T00:00:00%2B00:00', 'since=2020-01-01T00:00:00.0000Z', 'since=2020-01-01T00:00:00z',
      `since=${since}&since=${since}`, `since=${since}&cursor=bad`, `since=${since}&limit=0`, `since=${since}&limit=101`,
      `since=${since}&limit=01`, `since=${since}&unknown=1`]) {
      await failure(await poll(query), 400, 'INVALID_BRAIN_REQUEST');
    }
    const { nextCursor } = await page(await poll({ since: '2020-01-01T00:00:00.0Z' }));
    const bytes = Buffer.from(nextCursor, 'base64url');
    bytes[0] ^= 1;
    await failure(await poll({ cursor: bytes.toString('base64url') }), 400, 'INVALID_BRAIN_REQUEST');
    await failure(await poll({ cursor: nextCursor }, { [HARNESS_HEADER_REGION]: 'intl' }), 400, 'INVALID_BRAIN_REQUEST');
    await failure(await poll({ cursor: nextCursor }, {
      [HARNESS_HEADER_CLIENT_ID]: otherClientId, [HARNESS_HEADER_TOKEN]: otherToken,
    }), 400, 'INVALID_BRAIN_REQUEST');
  });

  it('continues after an ordinary quote update and reports same-time anchor drift', async () => {
    await seedInquiry();
    const initial = await page(await poll({ since }));
    const firstQuote = initial.events.find(row => row.eventType === 'pricing.quote_version_changed' && row.eventId.startsWith('quote:'));
    expect(firstQuote).toBeDefined();
    await prisma.quote.update({ where: { id: quoteId }, data: { status: 'sent', updatedAt: new Date(now) } });
    const changed = await page(await poll({ cursor: initial.nextCursor }));
    expect(changed.events).toEqual([expect.objectContaining({
      domain: 'pricing', eventType: 'pricing.quote_version_changed', occurredAt: now, subjectKind: 'inquiry', subjectId: inquiryId,
    })]);
    expect(changed.events[0].eventId).not.toBe(firstQuote!.eventId);
    await prisma.quote.update({ where: { id: quoteId }, data: { status: 'accepted', updatedAt: new Date(now) } });
    await failure(await poll({ cursor: changed.nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
  });

  it('detects a non-anchor quote rewrite at the old frontier when a different quote advances', async () => {
    await seedInquiry();
    const third = 'synthetic-quote-moving';
    // A and B are tied at the frontier; B is the last row anchoring the quote source. C starts earlier.
    for (const [id, version, at] of [['synthetic-quote-anchor', 2, timestamp], [third, 3, since]] as const) {
      await prisma.quote.create({ data: { id, version, inquiryId, status: 'draft', subtotal: 100, createdAt: new Date(at), updatedAt: new Date(at) } });
    }
    const complete = await page(await poll({ since, limit: '100' }));
    const open = await page(await poll({ since, limit: '1' }));
    expect(complete.hasMore).toBe(false);
    expect(open.hasMore).toBe(true);
    await prisma.quote.update({ where: { id: quoteId }, data: { subtotal: 1999, updatedAt: new Date(timestamp) } });
    await prisma.quote.update({ where: { id: third }, data: { status: 'sent', updatedAt: new Date(now) } });
    for (const cursor of [complete.nextCursor, open.nextCursor]) {
      await failure(await poll({ cursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
    }
  });

  it('detects same-millisecond changes to quotation details without exposing private line metadata', async () => {
    await seedInquiry();
    const updatedAt = new Date(timestamp);
    const changes = [
      () => prisma.inquiryItem.update({ where: { id: inquiryItemId }, data: {
        metadata: JSON.stringify({ note: privateText }), updatedAt,
      } }),
      () => prisma.inquiryItem.update({ where: { id: inquiryItemId }, data: { leadTime: '10 days', updatedAt } }),
      () => prisma.quoteItem.update({ where: { id: quoteItemId }, data: { available: false, updatedAt } }),
      () => prisma.quoteItem.update({ where: { id: quoteItemId }, data: {
        metadata: JSON.stringify({ note: privateText }), updatedAt,
      } }),
    ];
    for (const change of changes) {
      const { nextCursor } = await page(await poll({ since }));
      await change();
      await failure(await poll({ cursor: nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
    }
    const refreshed = await page(await poll({ since }));
    expect(JSON.stringify(refreshed.events)).not.toContain(privateText);
    expect(Buffer.from(refreshed.nextCursor, 'base64url').toString('utf8')).not.toContain(privateText);
  });

  it('distinguishes newly inserted inquiries from an edit of any existing head in the fixed rowid range', async () => {
    await seedInquiry();
    const old = Array.from({ length: 129 }, (_, i) => ({ id: 'synthetic-old-head-' + i,
      name: privateText, email: 'local@example.invalid', phone, institution: privateText, address: privateText, createdAt: new Date('2018-01-01T00:00:00Z') }));
    await prisma.inquiry.createMany({ data: old });
    const beforeTailEdit = await page(await poll({ since, limit: '100' }));
    await prisma.inquiry.update({ where: { id: old[128].id }, data: { notes: privateText } });
    await failure(await poll({ cursor: beforeTailEdit.nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
    let complete = await page(await poll({ since, limit: '100' }));
    const newId = 'synthetic-head-append';
    await prisma.inquiry.create({ data: { id: newId, name: privateText, email: 'local@example.invalid', phone, institution: privateText,
      address: privateText, notes: privateText, createdAt: new Date(timestamp) } });
    complete = await page(await poll({ cursor: complete.nextCursor }));
    expect(complete.events).toMatchObject([{ subjectId: newId, eventType: 'inquiry.created' }]);
    for (const data of [{ paymentMethod: 'bank_transfer' }, { notes: privateText + ' edited' }, { address: privateText + ' edited' }]) {
      const oldV1 = await success<Chain>(await readChain('inquiry', inquiryId));
      const oldV2 = await success<Chain>(await readChain('inquiry', inquiryId, '2'));
      const open = await page(await poll({ since, limit: '1' }));
      await prisma.inquiry.update({ where: { id: inquiryId }, data });
      await failure(await poll({ cursor: complete.nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
      await failure(await poll({ cursor: open.nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
      const v1 = await success<Chain>(await readChain('inquiry', inquiryId));
      const v2 = await success<Chain>(await readChain('inquiry', inquiryId, '2'));
      const preview = await success<Draft>(await draft(inquiryPreview()));
      expect(v1.objectVersion).toBe(oldV1.objectVersion);
      expect(v2.objectVersion).not.toBe(oldV2.objectVersion);
      expect(preview.objectVersion).toBe(v2.objectVersion);
      complete = await page(await poll({ since, limit: '100' }));
      const payload = Buffer.from(complete.nextCursor, 'base64url').subarray(32).toString();
      for (const sensitive of [privateText, phone, 'bank_transfer', '@example.invalid']) expect(payload).not.toContain(sensitive);
    }
    // A pre-since archive timestamp did not become an event or an anchor in the current feed.
    await prisma.inquiry.update({ where: { id: inquiryId }, data: { archivedAt: new Date('2019-01-01T00:00:00Z') } });
    const archived = await page(await poll({ since, limit: '100' }));
    await prisma.inquiry.update({ where: { id: inquiryId }, data: { archivedAt: null } });
    await failure(await poll({ cursor: archived.nextCursor }), 409, 'BRAIN_EVENT_CURSOR_STALE');
  });

  it('returns the negotiated contract receipt on both successful v2 chains, including an empty action list', async () => {
    await seedInquiry();
    for (const [kind, id] of [['inquiry', conversionInquiryId], ['order', convertedOrderId]] as const) {
      const legacy = await readChain(kind, id);
      expect(legacy.headers.has(contractHeader)).toBe(false);
      await success<Chain>(legacy);
      const v2 = await readChain(kind, id, '2');
      expect(v2.headers.get(contractHeader)).toBe('2');
      const body = await success<Chain>(v2);
      if (kind === 'inquiry') expect(body.availableActions).toEqual([]);
    }
    const missing = await readChain('inquiry', 'synthetic-missing', '2');
    expect(missing.headers.has(contractHeader)).toBe(false);
    await failure(missing, 404, 'BRAIN_OBJECT_NOT_FOUND');
  });

  it('preserves legacy actions unless the client explicitly negotiates chain contract 2', async () => {
    await seedInquiry();
    const legacyInquiry = await success<Chain>(await readChain('inquiry', inquiryId));
    const legacyOrder = await success<Chain>(await readChain('order', convertedOrderId));
    expect(legacyInquiry.availableActions).toEqual([
      { domain: 'inquiry', code: 'review_inquiry', phase: 2, requiresApproval: false, enabled: false },
      { domain: 'pricing', code: 'review_pricing', phase: 2, requiresApproval: false, enabled: false },
    ]);
    expect(legacyOrder.availableActions).toContainEqual({
      domain: 'order', code: 'review_merchant_approval', phase: 3, requiresApproval: true, enabled: false,
    });
    const v2Inquiry = await success<Chain>(await readChain('inquiry', inquiryId, '2'));
    const v2Order = await success<Chain>(await readChain('order', convertedOrderId, '2'));
    expect(v2Inquiry.availableActions.map(action => [action.domain, action.actionCode, action.riskTier, action.requiresApproval])).toEqual([
      ['inquiry', 'prepare_quote_draft', 'L2_AUTO_DRAFT', false],
      ['inquiry', 'prepare_supplier_review', 'L2_AUTO_DRAFT', false],
      ['pricing', 'preview_pricing_impact', 'L2_AUTO_DRAFT', false],
    ]);
    expect(v2Order.availableActions).toContainEqual(expect.objectContaining({
      domain: 'order', actionCode: 'prepare_merchant_approval', riskTier: 'L3_HUMAN_APPROVAL', requiresApproval: true,
    }));
    for (const action of [...v2Inquiry.availableActions, ...v2Order.availableActions]) {
      expect(action).toMatchObject({ executableNow: false, phase3WriteReady: false });
      expect(action).not.toHaveProperty('code');
    }
    expect(v2Inquiry.objectVersion).not.toBe(legacyInquiry.objectVersion);
    expect(v2Order.objectVersion).not.toBe(legacyOrder.objectVersion);
    await failure(await readChain('order', convertedOrderId, '3'), 400, 'INVALID_BRAIN_REQUEST');
  });

  it('previews all ten actions with their exact risk and immutable draft metadata under SQLite query-only', async () => {
    const fixture = await seedContinuationFixture();
    await seedInquiry();
    const cases: Array<[DraftRequest, boolean]> = [
      [inquiryPreview({ lineOverrides: [{ inquiryItemId, quantity: 2 }] }), false],
      [{ subjectKind: 'inquiry', subjectId: inquiryId, domain: 'inquiry', actionCode: 'prepare_supplier_review', params: { inquiryItemId } }, false],
      [{ subjectKind: 'inquiry', subjectId: inquiryId, domain: 'pricing', actionCode: 'preview_pricing_impact', params: { quoteItemId, newPrice: 1800 } }, false],
      [{ subjectKind: 'order', subjectId: convertedOrderId, domain: 'order', actionCode: 'prepare_merchant_approval' }, true],
      [{ subjectKind: 'order', subjectId: orderId, domain: 'purchase', actionCode: 'prepare_purchase_order' }, false],
      [{ subjectKind: 'order', subjectId: orderId, domain: 'purchase', actionCode: 'prepare_supplier_payment',
        params: { purchaseOrderId: fixture.supplier.direct, amountCents: 1000 } }, true],
      [{ subjectKind: 'order', subjectId: orderId, domain: 'purchase', actionCode: 'prepare_supply_change',
        params: { purchaseOrderId: fixture.supplier.direct, changeKind: 'delay', affectedLines: [{ orderItemId: directLineId, quantity: 1 }] } }, true],
      [{ subjectKind: 'order', subjectId: orderId, domain: 'fulfillment', actionCode: 'prepare_fulfillment_event',
        params: { intent: { action: 'warehouse_receipt', parcelId: fixture.inbound.id, lines: [{ parcelLineId: fixture.inbound.lines[0].id, quantity: 1 }] } } }, false],
      [{ subjectKind: 'order', subjectId: orderId, domain: 'finance', actionCode: 'prepare_finance_action',
        params: { intent: { action: 'invoice', planId: fixture.invoicePlanId, amountCents: 1000 } } }, true],
      [{ subjectKind: 'order', subjectId: orderId, domain: 'after_sale', actionCode: 'prepare_after_sale_action',
        afterSaleCaseId: fixture.caseId, params: { intent: { action: 'refund', amountCents: 1000 } } }, true],
    ];
    await readOnly(async () => {
      const ids = new Set<string>();
      for (const [input, isL3] of cases) {
        const { params: _params, ...subjectAndAction } = input;
        const response = await draft(input);
        const { readAt, ...result } = await success<Draft>(response);
        expect(result).toMatchObject({ ...subjectAndAction, riskTier: isL3 ? 'L3_HUMAN_APPROVAL' : 'L2_AUTO_DRAFT',
          requiresYubikeyApproval: isL3, phase3WriteReady: false, executableNow: false,
          allowed: expect.any(Boolean), blockers: expect.any(Array), previewSummary: expect.stringMatching(/[\u4e00-\u9fff]/),
          actionHash: expect.stringMatching(hashPattern), objectVersion: expect.stringMatching(hashPattern), draftId: expect.stringMatching(hashPattern),
        });
        expect(result.blockers.every(message => /[\u4e00-\u9fff]/.test(message))).toBe(true);
        expect(result.allowed).toBe(result.blockers.length === 0);
        expect(Object.values(result.facts).every(value => value === null || typeof value === 'boolean' || Number.isFinite(value))).toBe(true);
        expect(result.draftId).toBe(sha256Hex(JSON.stringify([
          input.subjectKind, input.subjectId, input.domain, input.actionCode, result.objectVersion, result.actionHash,
        ])));
        expect(response.headers.get('etag')).toBe('W/"' + result.objectVersion + '"');
        expect(result.objectVersion).toBe((await success<Chain>(await readChain(input.subjectKind, input.subjectId, '2'))).objectVersion);

        advanceFixtureClock();
        const { readAt: later, ...repeated } = await success<Draft>(await draft(input));
        expect(later).not.toBe(readAt);
        expect(repeated).toEqual(result);
        ids.add(result.draftId);
      }
      expect(ids.size).toBe(10);
    });
  });

  it('binds supplier review quantity, result and hash to the same original or remaining quote scope', async () => {
    await seedInquiry();
    await prisma.inquiryItem.update({ where: { id: inquiryItemId }, data: { quantity: 10 } });
    await prisma.quoteItem.update({ where: { id: quoteItemId }, data: { quantity: 10, orderedQty: 6 } });
    const review = (params?: DraftRequest['params']) => draft({ subjectId: inquiryId, subjectKind: 'inquiry',
      domain: 'inquiry', actionCode: 'prepare_supplier_review', params }).then(success<Draft>);
    await readOnly(async () => {
      const implicit = await review({ inquiryItemId });
      const original = await review({ inquiryItemId, quantity: 10 });
      const partial = await review({ inquiryItemId, quantity: 4 });
      for (const result of [implicit, original, partial]) expect(result.allowed).toBe(true);
      expect(implicit.facts.quantity).toBe(10);
      expect(original.facts.quantity).toBe(10);
      expect(implicit.actionHash).toBe(original.actionHash);
      expect(implicit.draftId).toBe(original.draftId);
      expect(partial.facts.quantity).toBe(4);
      expect(partial.actionHash).not.toBe(original.actionHash);
      expect((await review()).facts.quantity).toBe(4);
      expect((await review({ inquiryItemId, quantity: 5 })).allowed).toBe(false);
    });
  });

  it('counts only linked, pending order impact and keeps a converted inquiry blocked', async () => {
    await seedInquiry();
    const product = await prisma.product.findUniqueOrThrow({ where: { brand_catalogNumber: { brand: 'Synthetic Phase 2 Brand', catalogNumber: 'SYNTH-PHASE2' } }, select: { id: true, catalogNumber: true } });
    async function addOrder(id: string, status: string, sourceId: string) {
      return prisma.order.create({ data: { id, inquiryId: sourceId, email: 'synthetic@example.invalid', subtotal: 50, total: 50, status,
        createdAt: new Date(timestamp), updatedAt: new Date(timestamp), orderItems: { create: { position: 0, productId: product.id,
          catalogNumber: product.catalogNumber, name: privateText, quantity: 1, unitPrice: 50 } } } });
    }
    const linked = 'synthetic-linked-pending';
    await addOrder(linked, 'pending', inquiryId);
    await addOrder('synthetic-linked-confirmed', 'confirmed', inquiryId);
    await addOrder('synthetic-unrelated-pending', 'pending', conversionInquiryId);
    await prisma.quoteItem.update({ where: { id: quoteItemId }, data: { metadata: JSON.stringify({ repricingOrderId: linked }) } });
    const rawPreview = () => draft({ subjectKind: 'inquiry', subjectId: inquiryId, domain: 'pricing', actionCode: 'preview_pricing_impact',
      params: { quoteItemId, newPrice: 1800 } });
    const calculate = () => rawPreview().then(success<Draft>);
    const first = await readOnly(calculate);
    expect(first.facts.affectedPendingOrderCount).toBe(1);
    expect(first.allowed).toBe(false);
    expect(first.blockers).toContain('该单据当前阶段无需此项草案。');
    const linkedLine = await prisma.orderItem.findFirstOrThrow({ where: { orderId: linked } });
    await prisma.orderItem.update({ where: { id: linkedLine.id }, data: { catalogNumber: 'SYNTH-CHANGED', productId: null } });
    const changed = await readOnly(calculate);
    expect(changed.facts.affectedPendingOrderCount).toBe(0);
    expect(changed.objectVersion).not.toBe(first.objectVersion);
    expect(changed.objectVersion).toBe((await success<Chain>(await readChain('inquiry', inquiryId, '2'))).objectVersion);
    await prisma.quoteItem.update({ where: { id: quoteItemId }, data: { metadata: JSON.stringify({ repricingOrderId: 'synthetic-unrelated-pending' }) } });
    await failure(await rawPreview(), 404, 'BRAIN_OBJECT_NOT_FOUND');
  });

  it('changes actionHash and draftId when preview parameters or the underlying object change', async () => {
    await seedInquiry();
    function overrides(quantity: number) { return inquiryPreview({ lineOverrides: [{ inquiryItemId, quantity }] }); }
    const first = await success<Draft>(await draft(overrides(1)));
    const changedParams = await success<Draft>(await draft(overrides(2)));
    expect(changedParams.facts.quantity).toBe(2);
    expect(changedParams.objectVersion).toBe(first.objectVersion);
    expect(changedParams.actionHash).not.toBe(first.actionHash);
    expect(changedParams.draftId).not.toBe(first.draftId);
    advanceFixtureClock();
    await prisma.inquiryItem.update({ where: { id: inquiryItemId }, data: { quantity: 3, updatedAt: new Date() } });
    const changedObject = await success<Draft>(await draft(overrides(2)));
    expect(changedObject.objectVersion).not.toBe(changedParams.objectVersion);
    expect(changedObject.actionHash).not.toBe(changedParams.actionHash);
    expect(changedObject.draftId).not.toBe(changedParams.draftId);
  });

  it('rejects untrusted fields, cross-order cases, browser credentials and non-JSON inputs', async () => {
    const fixture = await seedContinuationFixture();
    await seedInquiry();
    const good = inquiryPreview();
    for (const malformed of [
      { ...good, approved: true }, { ...good, unknown: privateText }, { ...good, domain: 'finance' },
      { ...good, subjectKind: 'order' }, { ...good, afterSaleCaseId: fixture.caseId },
      { ...good, params: { lineOverrides: [{ inquiryItemId, quantity: 1, mfaVerified: true }] } },
      { ...good, params: { lineOverrides: [{ inquiryItemId, quantity: 1 }, { inquiryItemId, quantity: 2 }] } },
    ]) {
      await failure(await previewDraft(request('/drafts/preview', { body: JSON.stringify(malformed) })), 400, 'INVALID_BRAIN_REQUEST');
    }
    const sale: DraftRequest = { subjectKind: 'order', subjectId: secondOrderId, domain: 'after_sale',
      actionCode: 'prepare_after_sale_action', afterSaleCaseId: fixture.caseId };
    const foreign = await failure(await draft(sale), 404, 'BRAIN_OBJECT_NOT_FOUND');
    const unknown = await failure(await draft({ ...sale, afterSaleCaseId: 'synthetic-no-case' }), 404, 'BRAIN_OBJECT_NOT_FOUND');
    expect(foreign).toEqual(unknown);
    const body = JSON.stringify(good);
    const forbiddenHeaders: Record<string, string>[] = [
      { cookie: 'synthetic-session=' + privateText }, { authorization: 'Bearer ' + privateText },
      { 'x-mfa-verified': 'true' }, { [HARNESS_HEADER_REGION]: 'unknown' }, { [HARNESS_HEADER_ENV]: 'production' },
    ];
    for (const headers of forbiddenHeaders) {
      await failure(await previewDraft(request('/drafts/preview', { body, headers })), 403, 'BRAIN_FORBIDDEN');
      await failure(await poll({ since }, headers), 403, 'BRAIN_FORBIDDEN');
    }
    await failure(await previewDraft(request('/drafts/preview', { body, headers: { [HARNESS_HEADER_TOKEN]: 'wrong' } })), 401, 'BRAIN_UNAUTHORIZED');
    await failure(await previewDraft(request('/drafts/preview')), 405, 'BRAIN_METHOD_FORBIDDEN');
    await failure(await previewDraft(request('/drafts/preview', { body: 'not-json' })), 400, 'INVALID_BRAIN_REQUEST');
    await failure(await previewDraft(request('/drafts/preview', { body, headers: { 'content-type': 'text/plain' } })),
      415, 'INVALID_BRAIN_MEDIA_TYPE');
    await failure(await previewDraft(request('/drafts/preview', { body: JSON.stringify({ ...good, params: { text: '测'.repeat(6000) } }) })),
      413, 'BRAIN_BODY_TOO_LARGE');
  });

  it('withholds existing drafts, missing-object errors and events when authority is revoked after the database read', async () => {
    await seedInquiry();
    const transact = prisma.$transaction.bind(prisma);
    const denied = [];
    for (const run of [() => draft(inquiryPreview()), () => draft({ ...inquiryPreview(), subjectId: 'synthetic-absent-inquiry' }),
      () => poll({ since })]) {
      configure();
      const transaction = vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (
        read: (db: Prisma.TransactionClient) => Promise<unknown>, options?: { timeout?: number },
      ) => {
        try { return await transact(read, options); }
        finally { configure(true); }
      }) as typeof prisma.$transaction);
      try {
        denied.push(await failure(await run(), 403, 'BRAIN_FORBIDDEN'));
        expect(transaction).toHaveBeenCalledOnce();
      } finally {
        transaction.mockRestore();
      }
    }
    expect(denied).toEqual([denied[0], denied[0], denied[0]]);
  });
});
