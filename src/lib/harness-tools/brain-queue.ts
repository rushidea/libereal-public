import { Prisma } from '@prisma/client';
import { openSupplierCases } from '@/lib/after-sale-workspace';
import { financeQueueAttention } from '@/lib/finance-workspace';
import { alipayReconciliationCount } from '@/lib/payment-concurrency';
import { prisma } from '@/lib/prisma';
import { effectiveInquiryStatus } from '@/lib/quote-expiry';
import { isMonitorId, type MonitorRegion } from './auth';
import { brainDomains, inquiryStages, orderStages, type AttentionFlag, type BrainCounts, type BrainQueue,
  type BrainStage, type InquiryQueueRow, type InquiryStage, type OrderQueueRow, type OrderStage, type QueueKind } from './brain-contract';
import { brainFinancePage } from './brain-finance';
import { brainId, inquiryStatus, orderStatus, versioned } from './brain-projection';
import { brainWork, type BrainWork, type OrderDomain } from './brain-work';
import { HarnessServiceError } from './inquiry-tools-service';

type Db = Prisma.TransactionClient;
type Cursor = { inquiry: string | null; order: string | null; next: 'inquiry' | 'order' };
type Query = { kind: QueueKind; stage: BrainStage | null; limit: number; region: MonitorRegion; after: Cursor | null };
const inquiryStageSet = new Set<string>(inquiryStages);
const orderStageSet = new Set<string>(orderStages);
const orderDomains = ['order', 'purchase', 'fulfillment', 'finance', 'after_sale'] as const;
const newestOrder = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.OrderOrderByWithRelationInput[];
const badQuery = (): never => { throw new HarnessServiceError(400, 'validation_error', 'INVALID_BRAIN_QUERY', '队列查询参数无效'); };

function cursorFor(query: Pick<Query, 'region' | 'kind' | 'stage'>, row: Cursor) {
  return Buffer.from(JSON.stringify([query.region, query.kind, query.stage, row.inquiry, row.order, row.next])).toString('base64url');
}
export function brainQueueQuery(params: URLSearchParams, region: MonitorRegion): Query {
  const keys = [...params.keys()];
  if (keys.some(k => !['kind', 'stage', 'limit', 'cursor'].includes(k)) || keys.length !== new Set(keys).size) badQuery();
  const kind = params.get('kind') ?? 'all';
  if (kind !== 'all' && kind !== 'order' && kind !== 'inquiry') return badQuery();
  const stage = params.get('stage');
  if (stage !== null && !((kind !== 'order' && inquiryStageSet.has(stage)) || (kind !== 'inquiry' && orderStageSet.has(stage)))) badQuery();
  const size = params.get('limit') ?? '50';
  if (!/^(?:[1-9]\d?|100)$/.test(size)) badQuery();
  const query: Query = { kind, stage: stage as BrainStage | null, limit: Number(size), region, after: null };
  const token = params.get('cursor');
  if (token !== null) {
    if (!/^[\w-]{1,512}$/.test(token)) badQuery();
    let raw: unknown;
    try { raw = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')); } catch { return badQuery(); }
    if (!Array.isArray(raw) || raw.length !== 6 || (raw[3] !== null && !isMonitorId(raw[3])) || (raw[4] !== null && !isMonitorId(raw[4]))
      || (!raw[3] && !raw[4]) || (raw[5] !== 'inquiry' && raw[5] !== 'order')) return badQuery();
    const after: Cursor = { inquiry: raw[3], order: raw[4], next: raw[5] };
    if (cursorFor(query, after) !== token || (kind === 'order' && after.inquiry) || (kind === 'inquiry' && after.order)) badQuery();
    query.after = after;
  }
  return query;
}

function inquirySelect(work: BrainWork) {
  return {
    id: true, status: true, hasUnresolvedPricing: true, createdAt: true, archivedAt: true,
    quotes: { orderBy: { version: 'desc' }, take: 1, select: { status: true, validUntil: true, updatedAt: true } },
    inquiryItems: { orderBy: { updatedAt: 'desc' }, take: 1, select: { updatedAt: true } },
    feedbacks: { orderBy: { updatedAt: 'desc' }, take: 1, select: { updatedAt: true } },
    orders: { where: work.activeOrder, orderBy: newestOrder, take: 1, select: { id: true, createdAt: true } },
    _count: { select: { orders: true, inquiryItems: true, feedbacks: { where: { handlingStatus: 'pending' } } } },
  } satisfies Prisma.InquirySelect;
}
const orderSelect = {
  id: true, status: true, inquiryId: true, updatedAt: true, archivedAt: true, receivable: { select: { id: true } },
  _count: { select: { purchaseOrders: true, fulfillmentParcels: true, invoicePlans: true, afterSaleCases: true, ...alipayReconciliationCount.select } },
} satisfies Prisma.OrderSelect;
type InquiryRow = Prisma.InquiryGetPayload<{ select: ReturnType<typeof inquirySelect> }>;
type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type Matches = Record<OrderDomain, Set<string>>;
function idSet(rows: { id: string }[]) { return new Set(rows.map(row => row.id)); }

async function orderMatches(db: Db, work: BrainWork, ids: string[]): Promise<Matches> {
  const pairs = await Promise.all(orderDomains.map(async domain => {
    const found = ids.length ? await db.order.findMany({ where: { id: { in: ids }, archivedAt: null,
      AND: work.order[domain].active }, select: { id: true } }) : [];
    return [domain, idSet(found)] as const;
  }));
  return Object.fromEntries(pairs) as Matches;
}
function selectedOrderStage(row: OrderRow, matches: Matches): OrderStage {
  if (matches.after_sale.has(row.id)) return 'after_sale';
  if (row.status === 'pending' || row.status === 'unpaid') return 'order';
  if (matches.purchase.has(row.id)) return 'purchase';
  if (matches.fulfillment.has(row.id)) return 'fulfillment';
  if (matches.finance.has(row.id)) return 'finance';
  if (['completed', 'closed', 'cancelled'].includes(row.status) || row.archivedAt) return 'completed';
  return 'order';
}
function projectOrder(row: OrderRow, matches: Matches, overdue: boolean, extraFinancialRecords: number): OrderQueueRow {
  const currentStage = selectedOrderStage(row, matches);
  const afterSaleCount = row._count.afterSaleCases;
  const attentionFlags: AttentionFlag[] = [];
  if (overdue) attentionFlags.push('overdue');
  if (matches.after_sale.has(row.id)) attentionFlags.push('after_sale_open');
  if (currentStage === 'order' && row.status === 'confirmed') attentionFlags.push('human_review');
  const stageSummary = {
    order: { count: 1, pending: matches.order.has(row.id) },
    purchase: { count: row._count.purchaseOrders, pending: matches.purchase.has(row.id) },
    fulfillment: { count: row._count.fulfillmentParcels, pending: matches.fulfillment.has(row.id) },
    finance: { count: row._count.invoicePlans + Number(row.receivable !== null) + row._count.paymentAttempts + extraFinancialRecords, pending: matches.finance.has(row.id) },
    afterSale: { count: afterSaleCount, pending: matches.after_sale.has(row.id) },
  };
  return versioned({ orderId: brainId(row.id), sourceInquiryId: row.inquiryId === null ? null : brainId(row.inquiryId),
    status: orderStatus(row.status), currentStage, stageSummary, afterSaleCount, updatedAt: row.updatedAt.toISOString(), attentionFlags,
    summary: `采购单 ${stageSummary.purchase.count} 张，包裹 ${stageSummary.fulfillment.count} 个，售后 ${afterSaleCount} 件。` });
}
function projectInquiry(row: InquiryRow, work: { overdue: boolean; pricing: boolean; todo: boolean }, primaryId: string | null, latestOrder: Date | null, now: Date): InquiryQueueRow {
  const status = inquiryStatus(effectiveInquiryStatus(row.status, row.quotes[0], now));
  const stage: InquiryStage = primaryId ? 'converted' : work.pricing ? 'pricing'
    : status === 'quote_sent' ? 'awaiting_customer' : 'inquiry';
  const attentionFlags: AttentionFlag[] = [];
  if (work.overdue) attentionFlags.push('overdue');
  if (row.status === '待人工审核') attentionFlags.push('human_review');
  if (work.todo && !row.quotes.length && !primaryId) attentionFlags.push('missing_quote');
  if (row._count.feedbacks) attentionFlags.push('customer_feedback');
  const updatedAt = new Date(Math.max(row.createdAt.getTime(), latestOrder?.getTime() ?? 0, ...[row.quotes[0], row.inquiryItems[0], row.feedbacks[0]]
    .map(record => record?.updatedAt.getTime() ?? 0))).toISOString();
  return versioned({ inquiryId: brainId(row.id), status, stage, convertedOrderId: primaryId === null ? null : brainId(primaryId),
    itemCount: row._count.inquiryItems, updatedAt, attentionFlags, summary: `询价商品 ${row._count.inquiryItems} 项，待处理反馈 ${row._count.feedbacks} 条。` });
}

async function inquiryRows(db: Db, work: BrainWork, rows: InquiryRow[], now: Date) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const selectIds = (rule: Prisma.InquiryWhereInput) => db.inquiry.findMany({
    where: { id: { in: ids }, archivedAt: null, AND: rule }, select: { id: true },
  }).then(idSet);
  const converted = rows.filter(row => row._count.orders > 0).map(row => row.id);
  const missingPrimary = rows.filter(row => row._count.orders > 0 && !row.orders.length).map(row => row.id);
  const [overdue, pricing, todo, historical, finance, changes] = await Promise.all([
    selectIds({ OR: [work.inquiry.inquiry.overdue, work.inquiry.pricing.overdue] }),
    selectIds(work.inquiry.pricing.active), selectIds(work.inquiry.inquiry.active),
    missingPrimary.length ? db.inquiry.findMany({ where: { id: { in: missingPrimary } }, select: {
      id: true, orders: { orderBy: newestOrder, take: 1, select: { id: true } },
    } }) : [],
    converted.length ? brainFinancePage(db, work, now, { size: converted.length, onlyInquiries: converted }) : null,
    converted.length ? db.order.groupBy({ by: ['inquiryId'], where: { inquiryId: { in: converted } }, _max: { updatedAt: true } }) : [],
  ]);
  const updatedOrders = new Map(changes.map(group => [group.inquiryId, group._max.updatedAt]));
  const fallback = new Map(historical.map(row => [row.id, row.orders[0]?.id]));
  return rows.map(row => {
    const active = row.orders[0], other = finance?.primary.get(row.id);
    const chooseOther = other && (!active || active.createdAt < other.createdAt
      || (active.createdAt.getTime() === other.createdAt.getTime() && active.id < other.id));
    const primaryId = (chooseOther ? other.id : active?.id) ?? fallback.get(row.id) ?? null;
    return projectInquiry(row, { overdue: overdue.has(row.id), pricing: pricing.has(row.id), todo: todo.has(row.id) }, primaryId, updatedOrders.get(row.id) ?? null, now);
  });
}
async function orderRows(db: Db, work: BrainWork, rows: OrderRow[], now: Date) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const [matches, attention, sales, overdue] = await Promise.all([orderMatches(db, work, ids), financeQueueAttention(db, now, ids), openSupplierCases(db, ids, work.stale), db.order.findMany({
    where: { id: { in: ids }, archivedAt: null, OR: orderDomains.map(domain => work.order[domain].overdue) }, select: { id: true },
  }).then(idSet)]);
  for (const row of rows) {
    if (row.archivedAt) continue;
    const sale = sales.get(row.id);
    if (sale) matches.after_sale.add(row.id);
    if (sale?.overdue) overdue.add(row.id);
    const result = attention.get(row.id);
    if (!result) continue;
    matches.finance.add(row.id);
    if (result.invoiceFollowups) overdue.add(row.id);
  }
  return rows.map(row => projectOrder(row, matches, overdue.has(row.id), (attention.get(row.id)?.supplierDifferences ?? 0) + (attention.get(row.id)?.supplierPayments ?? 0)));
}

export async function singleOrderRow(db: Db, id: string, now: Date) {
  const row = await db.order.findUnique({ where: { id }, select: orderSelect });
  if (!row) return null;
  return (await orderRows(db, brainWork(now), [row], now))[0];
}
export async function singleInquiryRow(db: Db, id: string, now: Date) {
  const work = brainWork(now);
  const row = await db.inquiry.findUnique({ where: { id }, select: inquirySelect(work) });
  if (!row) return null;
  return { row: (await inquiryRows(db, work, [row], now))[0], createdAt: row.createdAt.toISOString(), archived: Boolean(row.archivedAt), latestQuote: row.quotes[0] };
}

async function globalCounts(db: Db, work: BrainWork): Promise<BrainCounts> {
  const entries = await Promise.all(brainDomains.map(async domain => {
    const count = (when: 'active' | 'overdue') => domain === 'inquiry' || domain === 'pricing'
      ? db.inquiry.count({ where: { AND: [work.activeInquiry, work.inquiry[domain][when]] } })
      : db.order.count({ where: { archivedAt: null, AND: work.order[domain][when] } });
    const [active, overdue] = await Promise.all([count('active'), count('overdue')]);
    return [domain, { active, overdue }] as const;
  }));
  return Object.fromEntries(entries) as BrainCounts;
}

// A domain filter includes concurrent work (for example finance on a purchase order).
// Both the database predicates and the continuation cursor apply before taking the next page.
// Match effectiveInquiryStatus against the latest version, including an expired quote
// that the expiry job has not settled. An earlier expired version cannot hide a fresh quote.
async function inquiryFilter(db: Db, query: Query, work: BrainWork, now: Date): Promise<Prisma.InquiryWhereInput> {
  const stage = query.stage;
  if (stage === 'converted') return { orders: { some: {} } };
  if (stage === 'pricing') return work.inquiry.pricing.active;
  if (stage !== 'awaiting_customer' && stage !== 'inquiry') return {};
  const expired = Prisma.sql`COALESCE(q.status = 'expired' OR (q.status = 'sent' AND
    (CASE WHEN typeof(q.validUntil) IN ('real','integer') THEN q.validUntil / 86400000.0 + 2440587.5
      ELSE julianday(q.validUntil) END) <= julianday(${now.toISOString()})), 0)`;
  const sent = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT i.id FROM Inquiry i LEFT JOIN Quote q ON q.id = (SELECT q2.id FROM Quote q2
      WHERE q2.inquiryId=i.id ORDER BY q2.version DESC LIMIT 1)
    WHERE i.archivedAt IS NULL AND i.status='quote_sent' AND i.has_unresolved_pricing=0
      AND NOT EXISTS(SELECT 1 FROM "Order" o WHERE o.inquiryId=i.id)
      AND NOT EXISTS(SELECT 1 FROM InquiryFeedback f WHERE f.inquiryId=i.id AND f.handlingStatus='pending' AND f.feedbackType='price_negotiation')
      AND ${expired} = ${stage === 'inquiry' ? 1 : 0}
      ${query.after?.inquiry ? Prisma.sql`AND i.id > ${query.after.inquiry}` : Prisma.empty}
    ORDER BY i.id LIMIT ${query.limit + 1}`);
  const matching: Prisma.InquiryWhereInput = { id: { in: sent.map(row => row.id) } };
  if (stage === 'awaiting_customer') return matching;
  return { OR: [matching, work.inquiry.inquiry.active,
    { orders: { none: {} }, status: { not: 'quote_sent' }, NOT: work.inquiry.pricing.active }] };
}
function orderFilter(stage: BrainStage | null, work: BrainWork): Prisma.OrderWhereInput {
  if (stage === 'completed') return { status: { in: ['completed', 'cancelled', 'closed'] }, NOT: { OR: orderDomains.map(d => work.order[d].active) } };
  if (stage === 'order') return { OR: [{ status: 'unpaid' }, work.order.order.active] };
  if (stage === 'purchase' || stage === 'fulfillment' || stage === 'finance' || stage === 'after_sale') return work.order[stage].active;
  return {};
}
export function readBrainQueue(query: Query, now = new Date()): Promise<BrainQueue> {
  const base = brainWork(now);
  return prisma.$transaction(async db => {
    const extra = await brainFinancePage(db, base, now, { size: query.limit + 1, afterOrder: query.after?.order,
      afterInquiry: query.after?.inquiry, totals: true });
    const work = brainWork(now, extra.orderIds, [...extra.primary.keys()], extra.saleIds);
    const inquiriesAllowed = query.kind !== 'order' && (!query.stage || inquiryStageSet.has(query.stage));
    const ordersAllowed = query.kind !== 'inquiry' && (!query.stage || orderStageSet.has(query.stage));
    const size = query.limit + 1;
    const filter = inquiriesAllowed ? await inquiryFilter(db, query, work, now) : {};
    const [counts, inquiryPage, orderPage] = await Promise.all([
      globalCounts(db, base),
      inquiriesAllowed ? db.inquiry.findMany({
        where: { AND: [work.activeInquiry, filter], ...(query.after?.inquiry ? { id: { gt: query.after.inquiry } } : {}) },
        orderBy: { id: 'asc' }, take: size, select: inquirySelect(work),
      }) : [],
      ordersAllowed ? db.order.findMany({
        where: { AND: [work.activeOrder, orderFilter(query.stage, work)], ...(query.after?.order ? { id: { gt: query.after.order } } : {}) },
        orderBy: { id: 'asc' }, take: size, select: orderSelect,
      }) : [],
    ]);
    let i = 0, j = 0;
    let next = query.after?.next ?? 'inquiry';
    while (i + j < query.limit && (i < inquiryPage.length || j < orderPage.length)) {
      if (i < inquiryPage.length && (next === 'inquiry' || j === orderPage.length)) {
        i++;
        next = 'order';
      } else {
        j++;
        next = 'inquiry';
      }
    }
    const [inquiries, orders] = await Promise.all([inquiryRows(db, work, inquiryPage.slice(0, i), now), orderRows(db, work, orderPage.slice(0, j), now)]);
    const nextCursor = i < inquiryPage.length || j < orderPage.length ? cursorFor(query, {
      inquiry: inquiries.at(-1)?.inquiryId ?? query.after?.inquiry ?? null,
      order: orders.at(-1)?.orderId ?? query.after?.order ?? null, next,
    }) : null;
    for (const domain of ['finance', 'after_sale'] as const) {
      counts[domain].active += extra.extra[domain].active;
      counts[domain].overdue += extra.extra[domain].overdue;
    }
    return { inquiries, orders, counts, nextCursor };
  }, { timeout: 15_000 });
}
