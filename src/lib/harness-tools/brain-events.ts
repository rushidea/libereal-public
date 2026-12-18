import { createHmac, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { loadHarnessToolsConfig, resolveHarnessEnvironment, sha256Hex, type MonitorRegion } from './auth';
import type { BrainDomain } from './brain-contract';
import { inquiryHeadCheckpoints } from './brain-inquiry-head';
import { brainId } from './brain-projection';
import { HarnessServiceError } from './inquiry-tools-service';

type Scope = { clientId: string; region: MonitorRegion };
type Subject = 'order' | 'inquiry';
type EventSpec = readonly [domain: BrainDomain, summary: string];
export const brainEventTypes = {
  'inquiry.created': ['inquiry', '网站收到新询价'],
  'inquiry.updated': ['inquiry', '询价资料或状态已更新'],
  'inquiry.feedback_received': ['inquiry', '询价收到客户反馈'],
  'inquiry.feedback_updated': ['inquiry', '询价反馈处理状态已更新'],
  'inquiry.supplier_quote_reply_confirmed': ['inquiry', '供应商书面报价回复已确认'],
  'pricing.quote_version_changed': ['pricing', '报价版本或状态已更新'],
  'inquiry.converted': ['inquiry', '询价已转为订单'],
  'order.created': ['order', '网站已建立订单'],
  'order.status_changed': ['order', '订单处理状态已更新'],
  'purchase.created': ['purchase', '订单已建立采购单'],
  'purchase.updated': ['purchase', '采购单或备采明细已更新'],
  'purchase.supplier_payment_changed': ['purchase', '供应商付款记录已更新'],
  'purchase.supply_change': ['purchase', '供应变化处理记录已更新'],
  'fulfillment.parcel_dispatched': ['fulfillment', '订单已登记发运包裹'],
  'fulfillment.updated': ['fulfillment', '订单履约记录已更新'],
  'fulfillment.delivery_changed': ['fulfillment', '订单签收或到货记录已更新'],
  'finance.receivable_changed': ['finance', '订单应收记录已更新'],
  'finance.cash_posted': ['finance', '订单回款记录已更新'],
  'finance.invoice_changed': ['finance', '订单发票记录已更新'],
  'finance.updated': ['finance', '订单财务处理记录已更新'],
  'after_sale.case_created': ['after_sale', '订单新增售后案件'],
  'after_sale.case_updated': ['after_sale', '订单售后案件已推进'],
} as const satisfies Record<string, EventSpec>;
type EventType = keyof typeof brainEventTypes;
type Source = { name: string; kind: Subject; type: EventType; from: string; subject: string; time?: string;
  where?: string; state?: string; detail?: string; extra?: string; rowKey?: string; mutable?: boolean };
const feedbackInquiry = "CASE WHEN json_valid(e.metadata) THEN json_extract(e.metadata, '$.inquiryId') END";
// All SQL fragments are fixed program literals. Values from the request and from SQLite are bound separately.
const sources: Source[] = [
  { name: 'inquiry', kind: 'inquiry', type: 'inquiry.created', from: 'Inquiry e', subject: 'e.id' },
  { name: 'inquiry_archive', kind: 'inquiry', type: 'inquiry.updated', from: 'Inquiry e', subject: 'e.id', time: 'e.archivedAt', mutable: true },
  { name: 'inquiry_item', kind: 'inquiry', type: 'inquiry.updated', from: 'InquiryItem e', subject: 'e.inquiryId', time: 'e.updatedAt', state: 'json_array(e.position,e.productId,e.quantity,e.unitPrice,e.clientPrice,e.lineTotal,e.leadTime,e.available,e.ordered,e.pricingSource,e.metadata)', mutable: true },
  { name: 'inquiry_status', kind: 'inquiry', type: 'inquiry.updated', from: "Notification e JOIN Inquiry q ON e.linkUrl = '/account/inquiries?id=' || q.id OR e.linkUrl = '/account/inquiries/' || q.id", subject: 'q.id',
    where: "e.role = 'customer' AND e.type IN ('inquiry_status_updated','inquiry_leadtime_updated')" },
  { name: 'feedback', kind: 'inquiry', type: 'inquiry.feedback_received', from: 'InquiryFeedback e', subject: 'e.inquiryId' },
  { name: 'feedback_state', kind: 'inquiry', type: 'inquiry.feedback_updated', from: 'InquiryFeedback e', subject: 'e.inquiryId', time: 'e.updatedAt', where: 'e.updatedAt != e.createdAt', state: 'e.handlingStatus', mutable: true },
  { name: 'feedback_notification', kind: 'inquiry', type: 'inquiry.feedback_received', from: 'Notification e JOIN Inquiry q ON q.id = (' + feedbackInquiry + ')', subject: 'q.id',
    where: "e.type = 'inquiry_feedback_received' AND e.role = 'admin' AND e.email = 'admin'" },
  { name: 'supplier_audit', kind: 'inquiry', type: 'inquiry.supplier_quote_reply_confirmed', from: 'AuditLog e JOIN Inquiry q ON e.targetId = q.id', subject: 'q.id',
    where: "e.action = 'inquiry.supplier_quote_reply_confirmed' AND e.resource = 'inquiries' AND e.targetType = 'Inquiry'" },
  { name: 'quote', kind: 'inquiry', type: 'pricing.quote_version_changed', from: 'Quote e', subject: 'e.inquiryId', time: 'e.updatedAt', state: 'json_array(e.version,e.status,e.subtotal,e.validUntil)', mutable: true },
  { name: 'quote_line', kind: 'inquiry', type: 'pricing.quote_version_changed', from: 'QuoteItem e JOIN Quote q ON q.id=e.quoteId', subject: 'q.inquiryId', time: 'e.updatedAt', state: 'json_array(e.position,e.productId,e.quantity,e.orderedQty,e.unitPrice,e.lineTotal,e.leadTime,e.available,e.metadata)', mutable: true },
  { name: 'conversion', kind: 'inquiry', type: 'inquiry.converted', from: '"Order" e JOIN Inquiry q ON q.id=e.inquiryId', subject: 'q.id', extra: 'e.id' },
  { name: 'order', kind: 'order', type: 'order.created', from: '"Order" e', subject: 'e.id' },
  { name: 'order_state', kind: 'order', type: 'order.status_changed', from: '"Order" e', subject: 'e.id', time: 'e.updatedAt', where: 'e.updatedAt != e.createdAt', state: 'e.status', mutable: true },
  { name: 'order_history', kind: 'order', type: 'order.status_changed', from: 'OrderStatusHistory e', subject: 'e.orderId' },
  { name: 'order_event', kind: 'order', type: 'order.status_changed', from: 'OrderEvent e', subject: 'e.orderId' },
  { name: 'purchase', kind: 'order', type: 'purchase.created', from: 'PurchaseOrder e', subject: 'e.orderId' },
  { name: 'purchase_state', kind: 'order', type: 'purchase.updated', from: 'PurchaseOrder e', subject: 'e.orderId', time: 'e.updatedAt', where: 'e.updatedAt != e.createdAt', state: 'json_array(e.revision,e.status)', mutable: true },
  { name: 'requirement', kind: 'order', type: 'purchase.updated', from: 'PurchaseRequirement e', rowKey: 'e.orderItemId', subject: 'e.orderId', time: 'e.updatedAt', state: 'e.revision', mutable: true },
  { name: 'purchase_activity', kind: 'order', type: 'purchase.updated', from: 'PurchaseActivity e', subject: 'e.orderId', detail: 'e.action' },
  { name: 'parcel', kind: 'order', type: 'fulfillment.parcel_dispatched', from: 'FulfillmentParcel e', subject: 'e.orderId' },
  { name: 'shipment', kind: 'order', type: 'fulfillment.updated', from: 'Shipment e', subject: 'e.orderId', time: 'e.updatedAt', state: 'e.status', mutable: true },
  { name: 'fulfillment_event', kind: 'order', type: 'fulfillment.updated', from: 'FulfillmentEvent e JOIN FulfillmentParcel p ON p.id=e.parcelId', subject: 'p.orderId', detail: 'e.kind' },
  { name: 'receivable', kind: 'order', type: 'finance.receivable_changed', from: 'AccountReceivable e', subject: 'e.orderId', time: 'e.updatedAt', state: 'e.status', mutable: true },
  { name: 'cash', kind: 'order', type: 'finance.cash_posted', from: 'CustomerCashPosting e', subject: 'e.orderId' },
  { name: 'invoice_plan', kind: 'order', type: 'finance.invoice_changed', from: 'FinanceInvoicePlan e', subject: 'e.orderId' },
  { name: 'invoice_allocation', kind: 'order', type: 'finance.invoice_changed', from: 'FinanceInvoiceAllocation e JOIN FinanceInvoicePlan p ON p.id=e.planId JOIN FinanceInvoice i ON i.id=e.invoiceId', subject: 'p.orderId', time: 'i.createdAt' },
  { name: 'finance_event', kind: 'order', type: 'finance.updated', from: 'FinanceEvent e', subject: 'e.orderId', detail: 'e.action' },
  { name: 'after_sale_case', kind: 'order', type: 'after_sale.case_created', from: 'AfterSaleCase e', subject: 'e.orderId', extra: 'e.id' },
  { name: 'after_sale_event', kind: 'order', type: 'after_sale.case_updated', from: 'AfterSaleEvent e JOIN AfterSaleCase c ON c.id=e.caseId', subject: 'c.orderId', extra: 'c.id' },
];

type Row = { source: number | bigint; rid: string; key: string; subject: string; ms: number | bigint; state: string | null; detail: string | null; extra: string | null };
type Mark = [rowid: string, maxMs: number | null, edge?: string];
type Anchor = [rowid: string, identity: string, ms: number, version: string];
type Position = [ms: number, source: number, rowid: string];
type Cursor = { v: 1; since: number; base: Mark[]; end: Mark[] | null; pos: Position | null; anchors: (Anchor | null)[] };

function invalid(): never { throw new HarnessServiceError(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '事件参数无效'); }
function stale(): never { throw new HarnessServiceError(409, 'version_conflict', 'BRAIN_EVENT_CURSOR_STALE', '事件来源已变化'); }
function signature(scope: Scope, payload: Buffer) {
  const key = process.env.AUTH_SECRET?.trim();
  if (!key) throw new Error('Brain cursor signing unavailable');
  return createHmac('sha256', key)
    .update(JSON.stringify(['libereal.brain.events.v1', resolveHarnessEnvironment(loadHarnessToolsConfig()), scope.clientId, scope.region]))
    .update('\0').update(payload).digest();
}
function encode(cursor: Cursor, scope: Scope) {
  const payload = Buffer.from(JSON.stringify(cursor));
  return Buffer.concat([signature(scope, payload), payload]).toString('base64url');
}
function query(params: URLSearchParams, scope: Scope) {
  const allowed = new Set(['since', 'cursor', 'limit']);
  for (const key of params.keys()) if (!allowed.delete(key)) invalid();
  const limit = params.get('limit') ?? '50';
  if (!/^(?:[1-9]\d?|100)$/.test(limit) || params.has('cursor') === params.has('since')) invalid();
  const encoded = params.get('cursor');
  let cursor: Cursor;
  if (encoded !== null) {
    if (!/^[A-Za-z0-9_-]{44,8192}$/.test(encoded)) invalid();
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.toString('base64url') !== encoded || !timingSafeEqual(bytes.subarray(0, 32), signature(scope, bytes.subarray(32)))) invalid();
    try { cursor = JSON.parse(bytes.subarray(32).toString('utf8')); } catch { return invalid(); }
    if (cursor?.v !== 1 || cursor.base.length !== sources.length || cursor.anchors.length !== sources.length
      || (cursor.end !== null && cursor.end.length !== sources.length)) invalid();
  } else {
    const since = params.get('since')!;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(since)) invalid();
    const ms = Date.parse(since);
    const [seconds, fraction = ''] = since.slice(0, -1).split('.');
    if (!Number.isFinite(ms) || new Date(ms).toISOString() !== seconds + '.' + fraction.padEnd(3, '0') + 'Z') invalid();
    cursor = { v: 1, since: ms, base: sources.map(() => ['0', null]), end: null, pos: null, anchors: sources.map(() => null) };
  }
  return { cursor, limit: Number(limit) };
}

function millis(source: Source) {
  const col = source.time ?? 'e.createdAt';
  return 'CASE WHEN typeof(' + col + ") = 'integer' THEN " + col + ' ELSE CAST(ROUND((julianday(' + col + ') - 2440587.5) * 86400000) AS INTEGER) END';
}
function sourceSelect(s: Source, index: number) {
  return Prisma.raw('SELECT ' + index + ' AS source, e.rowid AS sequence, CAST(e.rowid AS TEXT) AS rid, ' + (s.rowKey ?? 'e.id') + ' AS key, '
    + s.subject + ' AS subject, (' + millis(s) + ') AS ms, CAST(' + (s.state ?? 'NULL') + ' AS TEXT) AS state, '
    + (s.detail ?? 'NULL') + ' AS detail, ' + (s.extra ?? 'NULL') + ' AS extra FROM ' + s.from + ' WHERE (' + (s.where ?? '1') + ')');
}
function eventType(source: Source, detail: string | null): EventType {
  if (source.name === 'purchase_activity') {
    if (['record_payment', 'record_payment_exception', 'review_payment_exception', 'approve_payment_attribution', 'correct_payment_attribution', 'review_payment_time'].includes(detail ?? '')) return 'purchase.supplier_payment_changed';
    if (['report_change', 'review_change_scope', 'resolve_change'].includes(detail ?? '')) return 'purchase.supply_change';
    if (['verify_bank_receipt', 'allocate_bank_receipt'].includes(detail ?? '')) return 'finance.cash_posted';
  }
  if (source.name === 'fulfillment_event' && (detail === 'warehouse_receipt' || detail === 'customer_delivery')) return 'fulfillment.delivery_changed';
  if (source.name === 'finance_event' && detail?.includes('invoice')) return 'finance.invoice_changed';
  return source.type;
}
function event(row: Row) {
  const source = sources[Number(row.source)], type = eventType(source, row.detail);
  const [domain, summary] = brainEventTypes[type];
  const occurredAt = new Date(Number(row.ms)).toISOString();
  const sourceVersion = sha256Hex(JSON.stringify([source.name, row.key, row.subject, row.extra, type, occurredAt, row.state]));
  return { eventId: [source.name, type, sourceVersion].join(':'), subjectKind: source.kind, subjectId: brainId(row.subject),
    domain, eventType: type, occurredAt, sourceVersion, summary,
    ...(type === 'inquiry.converted' ? { convertedOrderId: brainId(row.extra) } : {}),
    ...(domain === 'after_sale' ? { afterSaleCaseId: brainId(row.extra) } : {}) };
}

async function watermarks(db: Prisma.TransactionClient): Promise<Mark[]> {
  const statements = sources.map((s, i) => Prisma.raw('SELECT ' + i + ' AS source, CAST(COALESCE(MAX(e.rowid),0) AS TEXT) AS rid, '
    + (s.mutable ? 'MAX(' + millis(s) + ')' : 'NULL') + ' AS ms FROM ' + s.from + ' WHERE (' + (s.where ?? '1') + ')'));
  const rows = await db.$queryRaw<{ rid: string; ms: number | bigint | null }[]>(Prisma.sql`SELECT rid, ms FROM (${Prisma.join(statements, ' UNION ALL ')}) ORDER BY source`);
  return rows.map(row => [row.rid, row.ms === null ? null : Number(row.ms)]);
}
function shortHash(hex: string) { return Buffer.from(hex.slice(0, 32), 'hex').toString('base64url'); }
function rowIdentity(row: Row) { return shortHash(sha256Hex(JSON.stringify([row.key, row.subject, row.extra]))); }

// SQLite timestamps can coincide. Inspect the whole last millisecond of pre-existing rows so a
// second change at that exact clock value never disappears behind an exhausted cursor.
async function edges(db: Prisma.TransactionClient, marks: Mark[], needed: (index: number) => boolean) {
  const parts = marks.flatMap(([rowid, ms], i) => {
    if (ms === null || !needed(i)) return [];
    return [Prisma.sql`SELECT ${i} AS source, group_concat(entry,'') AS entries FROM
      (SELECT json_array(rid,key,subject,extra,state,detail) AS entry FROM (${sourceSelect(sources[i], i)})
        WHERE ms = ${ms} AND sequence <= CAST(${rowid} AS INTEGER) ORDER BY sequence)`];
  });
  if (!parts.length) return new Map<number, string>();
  const edges = await db.$queryRaw<{ source: number | bigint; entries: string | null }[]>(Prisma.join(parts, ' UNION ALL '));
  return new Map(edges.map(row => [Number(row.source), shortHash(sha256Hex(row.entries ?? ''))]));
}

const inquirySource = sources.findIndex(source => source.name === 'inquiry');
const emptyEdge = shortHash(sha256Hex(''));

async function scanWindow(db: Prisma.TransactionClient, cursor: Cursor) {
  const current = await watermarks(db);
  const end = cursor.end ?? current;
  const established = cursor.end ? [cursor.base, cursor.end] : [cursor.base];
  // A new inquiry lies beyond the previous rowid bound, even if its creation time was backdated.
  const heads = await inquiryHeadCheckpoints(db, [...established.map(marks => marks[inquirySource][0]), end[inquirySource][0]]);
  for (const marks of established) {
    const [rowid, , expected] = marks[inquirySource];
    if (expected !== undefined && heads.get(rowid) !== expected) stale();
    const prior = await edges(db, marks, i => Boolean(marks[i][2]));
    for (const [i, actual] of prior) {
      const [, oldTime, previous] = marks[i];
      if (actual === previous) continue;
      // A single row moving beyond its old timestamp is a normal update. If other rows stay at that
      // millisecond, a changed fingerprint cannot distinguish their rewrites from departures.
      const currentTime = current[i][1];
      if (actual !== emptyEdge || currentTime === null || oldTime === null || currentTime <= oldTime) stale();
    }
  }
  if (!cursor.end) {
    const frontier = await edges(db, end, i => sources[i].mutable === true);
    for (const [i, hash] of frontier) end[i][2] = hash;
    end[inquirySource][2] = heads.get(end[inquirySource][0]);
  }
  return end;
}
async function checkAnchors(db: Prisma.TransactionClient, cursor: Cursor) {
  const reads = cursor.anchors.flatMap((anchor, i) => anchor
    ? [Prisma.sql`${sourceSelect(sources[i], i)} AND e.rowid = CAST(${anchor[0]} AS INTEGER)`] : []);
  if (!reads.length) return;
  const rows = await db.$queryRaw<Row[]>(Prisma.join(reads, ' UNION ALL '));
  if (rows.length !== reads.length) stale();
  for (const row of rows) {
    const index = Number(row.source), anchor = cursor.anchors[index];
    if (!anchor || row.ms === null || rowIdentity(row) !== anchor[1]) stale();
    const changed = shortHash(event(row).sourceVersion) !== anchor[3];
    if (changed && (!sources[index].mutable || Number(row.ms) <= anchor[2])) stale();
  }
}

export async function readBrainEvents(params: URLSearchParams, scope: Scope) {
  const { cursor, limit } = query(params, scope);
  return prisma.$transaction(async db => {
    await checkAnchors(db, cursor);
    const end = await scanWindow(db, cursor);
    // Freeze insertion high-water marks for the whole paginated scan. A later append is read in the
    // following scan, even if its business date precedes the previous event or has the same millisecond.
    const selects = sources.map((s, i) => {
      const [baseRow, baseTime] = cursor.base[i], [endRow, endTime] = end[i];
      const updates = s.mutable && baseTime !== null ? Prisma.sql`OR ms > ${baseTime}` : Prisma.empty;
      return Prisma.sql`SELECT * FROM (${sourceSelect(s, i)}) WHERE ms >= ${cursor.since}
        AND sequence <= CAST(${endRow} AS INTEGER) AND (sequence > CAST(${baseRow} AS INTEGER) ${updates})
        ${s.mutable && endTime !== null ? Prisma.sql`AND ms <= ${endTime}` : Prisma.empty}`;
    });
    const pos = cursor.pos;
    const rows = await db.$queryRaw<Row[]>(Prisma.sql`SELECT source,rid,key,subject,ms,state,detail,extra FROM (${Prisma.join(selects, ' UNION ALL ')})
      ${pos ? Prisma.sql`WHERE (ms,source,sequence) > (${pos[0]},${pos[1]},CAST(${pos[2]} AS INTEGER))` : Prisma.empty}
      ORDER BY ms,source,sequence LIMIT ${limit + 1}`);
    const page = rows.slice(0, limit), hasMore = rows.length > limit;
    const events = page.map(row => {
      const result = event(row);
      cursor.anchors[Number(row.source)] = [row.rid, rowIdentity(row), Number(row.ms), shortHash(result.sourceVersion)];
      return result;
    });
    const last = page.at(-1);
    cursor.pos = hasMore && last ? [Number(last.ms), Number(last.source), last.rid] : null;
    cursor.end = hasMore ? end : null;
    if (!hasMore) cursor.base = end;
    return { events, nextCursor: encode(cursor, scope), hasMore };
  }, { timeout: 15_000 });
}
