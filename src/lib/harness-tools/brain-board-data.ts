import { createHash, createHmac } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { verifiedAfterSalePayment } from '@/lib/after-sale-payment-source';
import { bankTraceKey } from '@/lib/bank-document';
import { alipayReceiptWhere } from '@/lib/payment-concurrency';
import { PurchaseError } from '@/lib/purchase-terms';
import { jsonObject } from '@/lib/order-catalog-repricing';
import { legacyAcceptanceEvidence, readPurchaseAcceptance } from '@/lib/purchase-acceptance';
import { loadPurchaseOrderSources } from '@/lib/purchase-source';
import { purchaseObject, purchaseOperation, type PurchaseActivity } from '@/lib/purchase-activity';
import { purchasePaymentRecords, supplierPaymentCorrections } from '@/lib/purchase-payments';
import { financeQueueAttention, invoiceStatus } from '@/lib/finance-workspace';
import { customerShipmentRows } from '@/lib/fulfillment-accounting';
import { merchantOrderQuoteAction } from '@/lib/order-approval';
import { decimalCents, integerCents, parsedTime, sumCents } from './brain-board-contract';

type Db = Prisma.TransactionClient;
const orderLimit = 5_000;
const recordLimit = 30_000;
const limitSize = (rows: unknown[], limit: number) => {
  if (rows.length > limit) throw new Error('Brain board source exceeded read limit');
};
function checkedRows<T>(rows: T[], limit = recordLimit) {
  limitSize(rows, limit);
  return rows;
}

export const subjectType = (ownerScope: string) => ownerScope === 'organization' ? '机构客户' : ownerScope === 'personal' ? '个人客户' : '客户类型待核对';

// Opaque labels are stable within the named use. No raw identifiers, contact fields or free text are returned.
export function opaqueLabel(domain: string, value: string) {
  const key = process.env.AUTH_SECRET?.trim();
  return key ? createHmac('sha256', key).update('libereal.brain.board.v1\0').update(domain).update('\0')
    .update(value).digest('hex').slice(0, 20).toUpperCase() : null;
}
function catalogLabel(value: string | null | undefined) {
  const name = value?.trim();
  if (!name || name.length > 80 || /[@<>\p{C}]|https?:|www\.|\b\d{7,}\b|(?:\d[ .+()-]?){9,}/iu.test(name)) return null;
  if (/\b(?:bearer|authorization|api[\s_-]*key|cookie|access[\s_-]*token|client[\s_-]*secret|password)\b|(?:\bsk[-_]|\bgh[pousr]_|\bxox[baprs]-|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\beyJ[A-Za-z0-9_-]{8,}\.)/iu.test(name)) return null;
  const secrets = [process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET].flatMap(value => value?.trim() ? [value.trim()] : []);
  return secrets.some(secret => name.includes(secret)) ? null : name;
}

// Input is restricted to persisted pricing decisions. Current prices never reconstruct a prior tier decision.
export function priceEvidence(raw: string | null, price: number) {
  const snapshot = jsonObject(raw);
  const match = decimalCents(typeof snapshot.finalPrice === 'number' ? snapshot.finalPrice : null) === decimalCents(price);
  const source = match && typeof snapshot.appliedSource === 'string' ? snapshot.appliedSource : '';
  const steps = Array.isArray(snapshot.steps) ? snapshot.steps.map(purchaseObject) : [];
  const base = steps.findLast(step => (step.stage === 'base' || step.stage === 'variant') && step.applied === true);
  const baseline = match && typeof base?.after === 'number' ? decimalCents(base.after) : null;
  const floor = match && snapshot.minimumPriceApplied === true;
  const promotion = source.startsWith('promotion:');
  const promotionId = promotion && /^[\w.:-]{1,160}$/.test(source.slice(10)) ? source.slice(10) : null;
  const layers = {
    customer_brand_discount: 'personal', personal_discount: 'personal', brand_discount: 'personal',
    user_brand_discount: 'personal', variant_price: 'regular',
    tier_discount: 'tier', brand_default_discount: 'brand',
    catalogue_price: 'regular', base_price: 'regular', catalog_price: 'regular',
  } as const;
  const discountStep = steps.find(step => step.stage === 'tier_discount' && step.applied === true);
  const effectiveSource = source === 'user_discount' ? discountStep?.source : source;
  const layer = promotion ? 'promotion' : typeof effectiveSource === 'string' && effectiveSource.startsWith('tier:') ? 'tier'
    : typeof effectiveSource === 'string' && Object.hasOwn(layers, effectiveSource) ? layers[effectiveSource as keyof typeof layers] : 'unknown';
  const sold = decimalCents(price);
  return { layer, baseline, unitDiscount: baseline !== null && sold !== null ? Math.max(0, baseline - sold) : null,
    floor, promotionId, known: match && (layer !== 'unknown' || source === 'unified_ordinary_price'),
    policyUnknown: !match || layer === 'unknown' };
}
export const discountAdjustment = (type: string) => ['coupon', 'promotion', 'promotion_bound', 'discount', 'discount_rate', 'amount_off',
  'buy_n_get_m', 'fixed_price', 'stack_discount', 'addon', 'bundle', 'gift'].includes(type);

const orderSelect = {
  id: true, inquiryId: true, customerId: true, ownerScope: true, organizationId: true, pointsGroupId: true,
  status: true, archivedAt: true, total: true, subtotal: true, paymentMethod: true, paidAt: true, createdAt: true, updatedAt: true,
} satisfies Prisma.OrderSelect;
type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type HistoryRow = Pick<Prisma.OrderStatusHistoryGetPayload<object>, 'id' | 'createdAt' | 'fromStatus' | 'toStatus' | 'metadata' | 'actorId'>;
type OrderItemRow = Pick<Prisma.OrderItemGetPayload<object>, 'id' | 'orderId' | 'productId' | 'quantity' | 'unitPrice' | 'pricingSnapshot'>;
type AdjustmentRow = Pick<Prisma.OrderAdjustmentGetPayload<object>, 'id' | 'orderId' | 'type' | 'amount' | 'createdAt'>;

type AcceptanceProof = NonNullable<Awaited<ReturnType<typeof readPurchaseAcceptance>>['proof']>;
function confirmedOrder(order: OrderRow, history: HistoryRow[], items: OrderItemRow[], adjustments: AdjustmentRow[], proof?: AcceptanceProof) {
  const at = parsedTime(proof?.at);
  if (at === null) return null;
  const confirmed = history.find(row => row.id === proof?.id);
  const metadata = jsonObject(confirmed?.metadata);
  const snapshot = purchaseObject(metadata.snapshot);
  const platform = proof?.origin === 'merchant_history' && snapshot.orderId === order.id;
  const face = platform && typeof snapshot.total === 'number' ? decimalCents(snapshot.total) : null;
  const saved = platform && Array.isArray(snapshot.lines) ? snapshot.lines.map(purchaseObject) : null;
  const itemMap = new Map(items.map(row => [row.id, row]));
  const lines = saved?.flatMap(line => {
    if (typeof line.id !== 'string' || typeof line.quantity !== 'number' || !Number.isSafeInteger(line.quantity) || line.quantity <= 0
      || typeof line.unitPrice !== 'number' || decimalCents(line.unitPrice) === null) return [];
    const existing = itemMap.get(line.id);
    const same = existing && existing.quantity === line.quantity && existing.unitPrice === line.unitPrice && existing.productId === line.productId;
    return [{ id: line.id, productId: typeof line.productId === 'string' ? line.productId : null, quantity: line.quantity,
      gross: decimalCents(line.unitPrice * line.quantity), pricing: priceEvidence(same ? existing.pricingSnapshot : null, line.unitPrice) }];
  }) ?? [];
  const bookedAdjustments = platform && Array.isArray(snapshot.adjustments) ? snapshot.adjustments.map(purchaseObject) : null;
  const types = new Map(adjustments.filter(row => row.createdAt.getTime() <= at).map(row => [row.id, row.type]));
  const adjustmentsAtConfirmation = bookedAdjustments?.map(row => ({
    type: typeof row.id === 'string' ? types.get(row.id) ?? null : null, amount: decimalCents(typeof row.amount === 'number' ? row.amount : null),
  }));
  const lineDiscount = lines.length && saved && lines.length === saved.length
    ? sumCents(lines.map(line => line.pricing.unitDiscount === null ? null : line.pricing.unitDiscount * line.quantity)) : null;
  const orderDiscount = adjustmentsAtConfirmation
    ? sumCents(adjustmentsAtConfirmation.map(row => row.type === null || row.amount === null ? null : discountAdjustment(row.type) ? Math.max(0, -row.amount) : 0)) : null;
  return { at, face, lines: saved && saved.length === lines.length ? lines : [], lineDiscount, orderDiscount,
    coupon: Boolean(adjustmentsAtConfirmation?.some(row => row.type === 'coupon')),
    promo: Boolean(adjustmentsAtConfirmation?.some(row => row.type && discountAdjustment(row.type))
      || lines.some(line => line.pricing.promotionId !== null)),
    discountEvidence: Boolean(saved && lines.length === saved.length && lines.length && lines.every(line => line.pricing.known)
      && adjustmentsAtConfirmation?.every(row => row.type !== null)),
  };
}

export async function readBoardCommerce(tx: Db, now: Date, since: number, history: boolean, daily: boolean) {
  const at = new Date(since);
  const cutoff = { lte: now };
  const orderWhere: Prisma.OrderWhereInput = {
    createdAt: cutoff,
    ...(!history && { OR: [
      { createdAt: { gte: at } }, { updatedAt: { gte: at } },
      { status: 'pending', archivedAt: null },
      ...(daily ? [{ purchaseOrders: { some: { status: { in: ['ordered', 'on_hold', 'approved'] } } } },
        { invoicePlans: { some: {} } }] : []),
      { statusHistory: { some: { createdAt: { gte: at } } } },
      { receivable: { OR: [{ status: { in: ['open', 'overdue'] } }, { dueAt: { gte: at } }, { paidAt: { gte: at } }] } },
      { cashPostings: { some: { createdAt: { gte: at } } } },
      { shipments: { some: { deliveredAt: { gte: at } } } },
      { paymentAttempts: { some: { AND: [alipayReceiptWhere, { OR: [
        { paidAt: { gte: at } }, { notifiedAt: { gte: at } },
      ] }] } } },
      { purchaseActivities: { some: { createdAt: { gte: at.toISOString() } } } },
      { invoicePlans: { some: { OR: [{ createdAt: { gte: at } }, { allocations: { some: { invoice: { createdAt: { gte: at } } } } }] } } },
      { afterSaleCases: { some: { OR: [{ customerState: { not: 'closed' } }, { supplierState: { notIn: ['resolved', 'no_claim'] } },
        { events: { some: { occurredAt: { gte: at } } } }] } } },
    ] }),
  };
  const inquiryWhere: Prisma.InquiryWhereInput = {
    createdAt: cutoff,
    OR: [{ createdAt: { gte: at } }, { archivedAt: null, status: 'pending_quote' },
      { quotes: { some: { OR: [{ sentAt: { gte: at } }, { declinedAt: { gte: at } }] } } }],
  };
  const [orders, inquiries, histories, items, adjustments, quotes, signals, acceptanceReviews] = await Promise.all([
    tx.order.findMany({ where: orderWhere, take: orderLimit + 1, orderBy: { id: 'asc' }, select: orderSelect }),
    tx.inquiry.findMany({ where: inquiryWhere, take: orderLimit + 1, orderBy: { id: 'asc' }, select: { id: true, status: true, createdAt: true, archivedAt: true, hasUnresolvedPricing: true } }),
    tx.orderStatusHistory.findMany({ where: { order: orderWhere, createdAt: cutoff }, take: recordLimit + 1,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, orderId: true, createdAt: true, fromStatus: true, toStatus: true, metadata: true, actorId: true } }),
    tx.orderItem.findMany({ where: { order: orderWhere }, take: recordLimit + 1,
      select: { id: true, orderId: true, productId: true, quantity: true, unitPrice: true, pricingSnapshot: true } }),
    tx.orderAdjustment.findMany({ where: { order: orderWhere, createdAt: cutoff }, take: recordLimit + 1,
      select: { id: true, orderId: true, type: true, amount: true, createdAt: true } }),
    tx.quote.findMany({ where: { inquiry: inquiryWhere, createdAt: cutoff, sentAt: cutoff, currency: 'CNY' }, take: recordLimit + 1,
      orderBy: [{ sentAt: 'asc' }, { version: 'asc' }], select: { id: true, inquiryId: true, sentAt: true, validUntil: true,
        declinedAt: true, declineReasonCode: true, status: true, subtotal: true } }),
    tx.inquiryFeedback.findMany({ where: { inquiry: inquiryWhere, createdAt: cutoff, feedbackType: 'intent_confirm', handlingStatus: 'pending' },
      take: recordLimit + 1, distinct: ['inquiryId'], select: { inquiryId: true } }),
    tx.purchaseActivity.findMany({ where: { order: orderWhere, action: 'verify_acceptance', purchaseOrderId: null,
      createdAt: { lte: now.toISOString() } }, take: recordLimit + 1, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, orderId: true, purchaseOrderId: true, orderItemId: true, actorId: true, action: true, requestKey: true,
        referenceKey: true, amountCents: true, detail: true, createdAt: true } }),
  ]);
  limitSize(orders, orderLimit);
  limitSize(inquiries, orderLimit);
  for (const group of [histories, items, adjustments, quotes, signals, acceptanceReviews]) limitSize(group, recordLimit);
  const groupedHistory = Map.groupBy(histories, row => row.orderId);
  const groupedItems = Map.groupBy(items, row => row.orderId);
  const groupedAdjustments = Map.groupBy(adjustments, row => row.orderId);
  const byInquiry = Map.groupBy(quotes, row => row.inquiryId);
  const intent = new Set(signals.map(row => row.inquiryId));
  const ordersWithHistory = new Set(histories.filter(row => row.toStatus === 'confirmed' && row.fromStatus === 'pending').map(row => row.orderId));
  const verifiedReviews = Map.groupBy(acceptanceReviews.map(row => ({ ...row, amountCents: integerCents(row.amountCents), detail: jsonObject(row.detail) })),
    row => row.orderId);
  const candidates = orders.filter(order => ordersWithHistory.has(order.id) || verifiedReviews.has(order.id));
  const proofs = new Map<string, AcceptanceProof>();
  if (candidates.length) {
    const ids = candidates.map(row => row.id);
    const orderId = { in: ids };
    const sourceCounts = await Promise.all([
      tx.creditTransaction.count({ where: { orderId } }),
      tx.paymentAttempt.count({ where: { orderId } }),
      tx.orderEvent.count({ where: { orderId, type: 'status_changed' } }),
      tx.auditLog.count({ where: { action: 'order.status_changed', resource: 'orders', targetType: 'Order', targetId: orderId } }),
    ]);
    if (sourceCounts.some(size => size > recordLimit)) throw new Error('Brain board acceptance sources exceeded read limit');
    const [sources, legacy] = await Promise.all([loadPurchaseOrderSources(tx, ids), legacyAcceptanceEvidence(tx, ids)]);
    for (const order of sources) {
      const result = await readPurchaseAcceptance(tx, order, verifiedReviews.get(order.id) ?? [], legacy);
      if (result.proof && (parsedTime(result.proof.at) ?? Infinity) <= now.getTime()) proofs.set(order.id, result.proof);
    }
  }
  return {
    orders: orders.map(order => {
      const history = groupedHistory.get(order.id) ?? [];
      const lines = groupedItems.get(order.id) ?? [];
      return { ...order, history, lines, confirmed: confirmedOrder(order, history, lines, groupedAdjustments.get(order.id) ?? [], proofs.get(order.id)),
        acceptanceReview: !proofs.has(order.id) && (ordersWithHistory.has(order.id) || verifiedReviews.has(order.id)
          || ['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(order.status)),
        awaitsAcceptance: !order.archivedAt && order.status === 'pending' && merchantOrderQuoteAction(order) === 'accept_order' };
    }),
    inquiries: inquiries.map(row => ({ ...row, quotes: byInquiry.get(row.id) ?? [], intent: intent.has(row.id) })),
  };
}

export type Commerce = Awaited<ReturnType<typeof readBoardCommerce>>;
export type BoardOrder = Commerce['orders'][number];
export type BoardInquiry = Commerce['inquiries'][number];

const paymentActions = ['record_payment', 'review_payment_time', 'correct_payment_attribution'];
const bankActions = ['verify_bank_receipt', 'record_customer_receipt'];
const recognitionActions = ['register_order', 'resolve_order_exception', 'approve_remaining', 'record_late_order_exception', 'resolve_change'];
const financeActions = ['verify_receivable_principal', 'restore_term', 'set_term', 'reconcile_supplier'];
const correctionActions = ['open_correction', 'resolve_correction'];
const invoiceEvents = ['create_plan', 'amend_plan', 'close_plan', 'chase_invoice'];

export async function readBoardFinance(tx: Db, commerce: Commerce, now: Date) {
  const cutoff = { lte: now };
  const orderId = { in: commerce.orders.map(row => row.id) };
  const bounds = { take: recordLimit + 1 };
  const [receivables, postings, purchases, activities, finance, cases, effects, plans, allocations, credit, creditChanges, correctionCount, gatewayRows, paymentAudits, deliveryCounts] = await Promise.all([
    tx.accountReceivable.findMany({ where: { orderId, createdAt: cutoff }, ...bounds,
      select: { id: true, orderId: true, userId: true, paymentTermDaysSnapshot: true, amount: true, status: true, confirmedAt: true, createdAt: true, updatedAt: true, dueAt: true,
        paidAt: true, termStartedAt: true } }),
    tx.customerCashPosting.findMany({ where: { orderId, createdAt: cutoff }, ...bounds, select: {
      id: true, orderId: true, receivableId: true, paymentAttemptId: true, amountCents: true, releasedCents: true, createdAt: true,
      bankAllocation: { select: { detail: true } }, paymentAttempt: { select: { paidAt: true } },
    } }),
    tx.purchaseOrder.findMany({ where: { orderId }, ...bounds,
      select: { id: true, orderId: true, status: true } }),
    tx.purchaseActivity.findMany({ where: { orderId, action: { in: [...paymentActions, ...bankActions, ...recognitionActions] },
      createdAt: { lte: now.toISOString() } }, ...bounds, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, orderId: true, purchaseOrderId: true, orderItemId: true, actorId: true, action: true, requestKey: true,
        referenceKey: true, amountCents: true, detail: true, createdAt: true } }),
    tx.financeEvent.findMany({ where: { orderId, action: { in: [...financeActions, ...invoiceEvents] }, createdAt: cutoff },
      ...bounds, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, orderId: true, planId: true, action: true, actorId: true, approvedHash: true, createdAt: true, detail: true } }),
    tx.afterSaleCase.findMany({ where: { orderId, createdAt: cutoff }, ...bounds, select: { id: true, orderId: true, orderItemId: true,
      customerState: true, supplierState: true, relatedCents: true, createdAt: true } }),
    tx.afterSaleEvent.findMany({ where: { case: { orderId }, action: { in: ['refund_result', 'supplier', 'approve_refund'] }, createdAt: cutoff,
      occurredAt: cutoff }, ...bounds, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      select: { id: true, caseId: true, action: true, occurredAt: true, createdAt: true, detail: true } }),
    tx.financeInvoicePlan.findMany({ where: { orderId, createdAt: cutoff }, ...bounds,
      select: { id: true, orderId: true, purchaseOrderId: true, side: true, grossCents: true, trigger: true, createdAt: true } }),
    tx.financeInvoiceAllocation.findMany({ where: { plan: { orderId }, invoice: { createdAt: cutoff } }, ...bounds,
      select: { planId: true, amountCents: true, invoice: { select: { id: true, issuedAt: true, createdAt: true, events: {
        where: { action: { in: correctionActions }, createdAt: cutoff }, take: 11, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { action: true, detail: true, createdAt: true },
      } } } } }),
    tx.creditAccount.findMany({ where: { createdAt: cutoff }, ...bounds,
      select: {
        status: true, baseLimit: true, overrideLimit: true, temporaryLimit: true, temporaryUntil: true, usedAmount: true,
        user: {
          select: {
            cashWalletCents: true,
            researchGroupMembership: {
              select: { group: { select: { id: true, status: true, cashWalletCents: true } } },
            },
          },
        },
      } }),
    tx.creditTransaction.findMany({ where: { orderId, createdAt: cutoff, type: { in: ['reserve', 'amount_adjust', 'release'] } }, ...bounds,
      select: { orderId: true, type: true, amount: true, createdAt: true } }),
    tx.purchaseActivity.count({ where: { action: 'correct_payment_attribution' } }),
    tx.paymentAttempt.findMany({ where: { ...alipayReceiptWhere, orderId, createdAt: cutoff }, ...bounds, select: {
      id: true, orderId: true, outTradeNo: true, tradeNo: true, paidAt: true, notifiedAt: true, createdAt: true, amount: true,
    } }),
    tx.auditLog.count({ where: { targetType: 'Order', resource: 'payments', targetId: orderId } }),
    Promise.all([
      tx.shipmentItem.count({ where: { shipment: { orderId } } }),
      tx.fulfillmentParcelLine.count({ where: { parcel: { orderId } } }),
      tx.fulfillmentLineResolution.count({ where: { parcelLine: { parcel: { orderId } } } }),
      tx.fulfillmentEvent.count({ where: { parcel: { orderId } } }),
    ]),
  ]);
  for (const group of [receivables, postings, purchases, activities, finance, cases, effects, plans, allocations, credit, creditChanges, gatewayRows]) limitSize(group, recordLimit);
  for (const row of allocations) limitSize(row.invoice.events, 10);
  if (paymentAudits > recordLimit) throw new Error('Brain board payment authority source exceeded read limit');
  if (deliveryCounts.some(value => value > recordLimit)) throw new Error('Brain board shipment source exceeded read limit');

  if (correctionCount > recordLimit) throw new Error('Brain board supplier corrections exceeded read limit');
  const [deliveries, correctionRows] = orderId.in.length
    ? await Promise.all([customerShipmentRows(tx, orderId.in), supplierPaymentCorrections(tx, orderId.in)]) : [[], []];
  const corrections = correctionRows.filter(row => (parsedTime(row.recordedAt) ?? Infinity) <= now.getTime());
  const approvedLedger: PurchaseActivity[] = activities.map(row => ({ ...row, amountCents: integerCents(row.amountCents), detail: jsonObject(row.detail) }));
  const activityByPurchase = Map.groupBy(approvedLedger, row => row.purchaseOrderId);
  const settlement = purchases.map(row => {
    const ledger = activityByPurchase.get(row.id) ?? [];
    const payments = purchasePaymentRecords(ledger, row.id, corrections);
    const registration = ledger.find(entry => entry.action === 'register_order');
    const operation = purchaseOperation(registration?.detail ?? {});
    const registered = purchaseObject(registration?.detail.snapshot);
    const approval = purchaseObject(operation.execution);
    const lines = Array.isArray(approval.lines) ? approval.lines.map(purchaseObject)
      : Array.isArray(registered.lines) ? registered.lines.map(purchaseObject) : [];
    const lineCosts = lines.flatMap(line => typeof line.orderItemId === 'string'
      ? [{ itemId: line.orderItemId, quantity: typeof line.quantity === 'number' ? line.quantity : purchaseObject(line.source).quantity,
        cents: integerCents(typeof line.payableCents === 'number' ? line.payableCents : Number(purchaseObject(line.terms).linePayableCents ?? NaN)) }] : []);
    const original = integerCents(typeof approval.totalCents === 'number' ? approval.totalCents : registration?.amountCents ?? null);
    const reworks = ledger.filter(entry => entry.action !== 'register_order' && recognitionActions.includes(entry.action))
      .flatMap(entry => { const at = parsedTime(entry.createdAt); return at === null ? [] : [at]; });
    return { ...row, registered: Boolean(registration), at: parsedTime(operation.occurredAt), bookedAt: parsedTime(registration?.createdAt),
      lineCosts, face: original, reworks, reworked: reworks.length > 0 || row.status === 'cancelled' || row.status === 'superseded', payments };
  });
  const bank = new Map(activities.flatMap(row => {
    if (row.action !== 'verify_bank_receipt') return [];
    const details = purchaseObject(purchaseOperation(jsonObject(row.detail)).bank);
    const trace = typeof details.bankTrace === 'string' && details.bankTrace ? bankTraceKey(details.bankTrace) : null;
    return [[row.id, { orderId: row.orderId, at: parsedTime(details.occurredAt), recordedAt: parsedTime(row.createdAt), trace,
      cents: integerCents(typeof details.receiptTotalCents === 'number' ? details.receiptTotalCents : null) }] as const];
  }));
  const cash = postings.map(row => {
    const allocation = purchaseOperation(jsonObject(row.bankAllocation?.detail));
    const verified = typeof allocation.bankReceiptId === 'string' ? bank.get(allocation.bankReceiptId) : undefined;
    return { ...row, at: parsedTime(row.paymentAttempt?.paidAt) ?? verified?.at ?? parsedTime(purchaseObject(allocation.bank).occurredAt)
      ?? parsedTime(allocation.occurredAt),
      cents: integerCents(row.amountCents), bankReceiptId: typeof allocation.bankReceiptId === 'string' ? allocation.bankReceiptId : null };
  });
  const nativePostings = new Map(cash.flatMap(row => row.paymentAttemptId ? [[row.paymentAttemptId, row] as const] : []));
  if (gatewayRows.filter(row => !nativePostings.has(row.id)).length > 1_000) throw new Error('Brain board unposted gateway evidence exceeded read limit');
  const gateway = [];
  for (const row of gatewayRows) {
    const native = nativePostings.get(row.id);
    let verified = native?.cents ?? null;
    if (!native) {
      try {
        verified = (await verifiedAfterSalePayment(tx, row.orderId, row.id)).amountCents;
      } catch (error) {
        if (!(error instanceof PurchaseError)) throw error;
      }
    }
    const confirmed = row.paidAt && row.tradeNo && verified === decimalCents(row.amount);
    gateway.push({ orderId: row.orderId, at: confirmed ? parsedTime(row.paidAt) : null,
      recordedAt: parsedTime(row.paidAt ?? row.notifiedAt ?? row.createdAt), cents: confirmed ? verified : null,
      aliases: [row.tradeNo, row.outTradeNo].flatMap(trace => trace ? [bankTraceKey(trace)] : []) });
  }
  const knownGateway = new Map(gateway.flatMap(row => row.cents === null ? [] : row.aliases.map(trace => [trace, row] as const)));
  const gatewayCounts = Map.groupBy(gateway, row => row.aliases[0] ?? '');
  const bankCounts = Map.groupBy([...bank], ([id, row]) => row.trace ?? id);
  const resolvedBanks = [...bankCounts.values()].map(rows => {
    const [, first] = rows[0];
    const duplicate = first.trace && knownGateway.get(first.trace);
    if (duplicate && rows.every(([, row]) => row.cents === duplicate.cents)) return null;
    const consistent = rows.every(([, row]) => row.at === first.at && row.cents === first.cents);
    return { ...first, cents: consistent && first.trace && !duplicate ? first.cents : null };
  }).filter(row => row !== null);
  const actualGateway = [...gatewayCounts.values()].map(rows => {
    const first = rows.find(row => row.cents !== null) ?? rows[0];
    const consistent = rows.every(row => row.cents === null || row.at === first.at && row.cents === first.cents);
    return { ...first, cents: consistent ? first.cents : null };
  });
  const verifiedOrderIds = new Set([...cash.map(row => row.orderId), ...gateway.map(row => row.orderId), ...resolvedBanks.map(row => row.orderId)]);
  const funding = [...resolvedBanks, ...actualGateway,
    ...cash.filter(row => !row.bankReceiptId && !row.paymentAttemptId).map(row => ({ at: null,
      recordedAt: parsedTime(row.createdAt), cents: null })),
    ...commerce.orders.flatMap(row => row.paidAt && !verifiedOrderIds.has(row.id)
      ? [{ at: null, recordedAt: parsedTime(row.paidAt), cents: null }] : []),
  ];
  const allocated = Map.groupBy(activities.filter(row => row.action === 'record_customer_receipt'), row => purchaseOperation(jsonObject(row.detail)).bankReceiptId);
  const unallocated = [...bankCounts.values()].flatMap(rows => {
    const [, receipt] = rows[0];
    if (receipt.trace && knownGateway.has(receipt.trace)) return [];
    const used = sumCents(rows.flatMap(([id]) => (allocated.get(id) ?? []).map(row => integerCents(row.amountCents))));
    const consistent = rows.every(([, row]) => row.at === receipt.at && row.cents === receipt.cents);
    return [{ ...receipt, cents: !consistent || receipt.cents === null || used === null ? null : Math.max(0, receipt.cents - used) }];
  });
  const caseOrders = new Map(cases.map(row => [row.id, row]));
  const afterSale = effects.map(row => {
    const op = purchaseObject(jsonObject(row.detail).operation);
    const order = caseOrders.get(row.caseId);
    const amount = integerCents(typeof op.amountCents === 'number' ? op.amountCents : null);
    return { orderId: order?.orderId ?? null, itemId: order?.orderItemId ?? null, at: row.occurredAt.getTime(),
      recordedAt: row.createdAt.getTime(), refunded: row.action === 'refund_result' && op.result === 'paid',
      recovered: row.action === 'supplier' && op.outcome === 'financial_result', amount };
  });
  const groupedFinance = Map.groupBy(finance, row => row.orderId);
  const deliveryByOrder = Map.groupBy(deliveries, row => row.shipment.orderId);
  const invoicesByPlan = Map.groupBy(allocations, row => row.planId);
  const invoices = plans.map(plan => {
    const history = groupedFinance.get(plan.orderId)?.filter(row => row.planId === plan.id) ?? [];
    const rows = invoicesByPlan.get(plan.id) ?? [];
    return { ...plan, history, allocations: rows.map(row => ({ ...row, status: invoiceStatus(row.invoice.events) })) };
  });
  return { receivables, cash, funding, settlement, cases, afterSale, invoices, credit, creditChanges: Map.groupBy(creditChanges, row => row.orderId),
    finance: groupedFinance, deliveryByOrder, unallocated };
}
export type FinanceData = Awaited<ReturnType<typeof readBoardFinance>>;

export async function readBoardCatalog(tx: Db, commerce: Commerce) {
  const ids = [...new Set(commerce.orders.flatMap(order => [...order.lines, ...(order.confirmed?.lines ?? [])]
    .flatMap(line => line.productId ? [line.productId] : [])))];
  const products = ids.length ? await tx.product.findMany({ where: { id: { in: ids }, deletedAt: null }, take: recordLimit + 1,
    select: { id: true, brandRecord: { select: { name: true, isActive: true } }, categoryRecord: { select: { name: true, isActive: true } } } }) : [];
  return new Map(checkedRows(products).map(row => [row.id, {
    brand: row.brandRecord?.isActive ? catalogLabel(row.brandRecord.name) : null,
    category: row.categoryRecord?.isActive ? catalogLabel(row.categoryRecord.name) : null,
  }]));
}
export type Catalog = Awaited<ReturnType<typeof readBoardCatalog>>;

export async function readBoardMarketing(tx: Db, commerce: Commerce, since: number, now: Date, analytics: boolean) {
  const cutoff = { lte: now };
  const bounds = { take: recordLimit + 1 };
  const [campaigns, coupons, grants, customers, gapItems, brands] = await Promise.all([
    tx.promotion.findMany({ ...bounds, where: { createdAt: cutoff, endsAt: { gte: new Date(since) } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], select: { id: true, status: true, startsAt: true, endsAt: true, ruleVersion: true, createdAt: true } }),
    tx.coupon.findMany({ ...bounds, where: { createdAt: cutoff }, select: { id: true, approvalStatus: true, validUntil: true } }),
    tx.couponInstance.findMany({ ...bounds, where: { createdAt: cutoff },
      select: { couponId: true, status: true, redeemedOrderId: true, redeemedAt: true, expiresAt: true, issueApprovalStatus: true, createdAt: true, approvedAt: true } }),
    analytics ? tx.user.findMany({ ...bounds, where: { createdAt: cutoff, role: 'customer' }, select: { id: true, createdAt: true } }) : [],
    analytics ? tx.inquiryItem.findMany({ ...bounds, where: { inquiry: { id: { in: commerce.inquiries.map(row => row.id) } },
      createdAt: cutoff }, select: { id: true, inquiryId: true, productId: true, catalogNumber: true, name: true, metadata: true } }) : [],
    analytics ? tx.brand.findMany({ ...bounds, where: { isActive: true, products: { some: { deletedAt: null } } }, select: { name: true } }) : [],
  ]);
  for (const group of [campaigns, coupons, grants, customers, gapItems, brands]) limitSize(group, recordLimit);
  const productIds = [...new Set(gapItems.flatMap(row => row.productId ? [row.productId] : []))];
  const knownProducts = productIds.length ? await tx.$queryRaw<Array<{ id: string }>>`
    SELECT value AS id FROM json_each(${JSON.stringify(productIds)})
      WHERE EXISTS (SELECT 1 FROM Product WHERE id=value) OR EXISTS (SELECT 1 FROM ProductVariant WHERE id=value)
    LIMIT ${recordLimit + 1}` : [];
  const knownIds = new Set(checkedRows(knownProducts).map(row => row.id));
  const unmatchedItems = gapItems.filter(row => !row.productId || !knownIds.has(row.productId));
  const codes = [...new Set(unmatchedItems.flatMap(row => {
    const code = row.catalogNumber?.trim().toLowerCase();
    return code && code.length <= 160 ? [code] : [];
  }))];
  const publishedMatches = codes.length ? await tx.$queryRaw<Array<{ code: string }>>`
    SELECT value AS code FROM json_each(${JSON.stringify(codes)})
      WHERE EXISTS (SELECT 1 FROM Product WHERE lower(trim(catalogNumber))=value)
        OR EXISTS (SELECT 1 FROM ProductVariant WHERE lower(trim(catalogNumber))=value)
    LIMIT ${recordLimit + 1}` : [];
  limitSize(publishedMatches, recordLimit);
  const matches = new Set(publishedMatches.map(row => row.code));
  const catalogBrands = new Map(brands.map(row => [row.name.trim().toLowerCase(), catalogLabel(row.name)]));
  const gaps = unmatchedItems.flatMap(row => {
    const code = row.catalogNumber?.trim().toLowerCase();
    const name = row.name.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!code || code.length > 160 || matches.has(code) || !name || name.length > 300) return [];
    const metadata = jsonObject(row.metadata);
    const brand = typeof metadata.brand === 'string' && metadata.brand.length <= 120 ? metadata.brand.trim().toLowerCase() : '';
    const canonical = JSON.stringify([brand, code, name]);
    const key = createHash('sha256').update(canonical).digest('hex');
    return [{ id: row.id, inquiryId: row.inquiryId, key, label: opaqueLabel('catalog-gap', canonical), brand: catalogBrands.get(brand) ?? null }];
  });
  const offerRows = gaps.length ? await tx.quoteItem.findMany({ ...bounds, where: {
    inquiryItemId: { in: gaps.map(row => row.id) }, available: true, quote: { currency: 'CNY', sentAt: cutoff },
  }, orderBy: [{ quote: { sentAt: 'desc' } }, { quote: { version: 'desc' } }, { id: 'asc' }],
  select: { inquiryItemId: true, lineTotal: true, quote: { select: { sentAt: true } } } }) : [];
  limitSize(offerRows, recordLimit);
  return { campaigns, coupons, grants, customers, gaps, offerRows: Map.groupBy(offerRows, row => row.inquiryItemId) };
}
export type MarketingData = Awaited<ReturnType<typeof readBoardMarketing>>;

export async function readDailyAttention(tx: Db, commerce: Commerce, now: Date) {
  const ids = commerce.orders.filter(row => !row.archivedAt).map(row => row.id);
  if (!ids.length) return new Map<string, { supplierDifferences: number; invoiceFollowups: number; customerInvoices: number; supplierPayments: number }>();
  const orderId = { in: ids };
  const counts = await Promise.all([
    tx.purchaseActivity.count({ where: { orderId } }), tx.purchaseRequirement.count({ where: { orderId } }),
    tx.purchaseReplacementLine.count({ where: { orderId } }), tx.financeEvent.count({ where: { orderId } }),
  ]);
  if (counts.some(count => count > recordLimit)) throw new Error('Brain board queue source exceeded read limit');
  return financeQueueAttention(tx, now, ids);
}
