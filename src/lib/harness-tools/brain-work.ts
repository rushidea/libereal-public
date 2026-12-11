import type { Prisma } from '@prisma/client';
import { adminInquiryTodoWhere } from '@/lib/admin-inquiry-todo';
import { PENDING_INQUIRY_STATUSES } from '@/lib/inquiry-status';
import { alipayReconciliationCount } from '@/lib/payment-concurrency';
import { PENDING_SLA_HOURS } from '@/lib/site-analytics';

type OrderWhere = Prisma.OrderWhereInput;
type InquiryWhere = Prisma.InquiryWhereInput;
type Work<T> = { active: T; overdue: T };
export type OrderDomain = 'order' | 'purchase' | 'fulfillment' | 'finance' | 'after_sale';

export function brainWork(now: Date, financeOrders: string[] = [], financeInquiries: string[] = [], supplierCases: string[] = []) {
  const stale = new Date(now.getTime() - PENDING_SLA_HOURS * 3_600_000);
  const before = { lt: stale };
  const since = { gte: stale };
  const eligible = { status: { in: ['confirmed', 'partially_shipped'] } };
  const purchasePending = { status: { in: ['draft', 'approved', 'on_hold'] } };
  const stockWaiting: OrderWhere = { ...eligible, inventoryReservations: { some: { status: 'active' } } };
  const waitingForPurchase: OrderWhere = { status: 'confirmed', inventoryReservations: { none: { status: 'active' } }, orderItems: { some: {} }, purchaseOrders: { none: { status: { not: 'superseded' } } },
    fulfillmentParcels: { none: {} }, shipments: { none: {} } };
  const purchase: OrderWhere = { OR: [waitingForPurchase, { ...eligible, OR: [
    { purchaseRequirements: { some: { purchaseOrderId: null } } }, { purchaseOrders: { some: purchasePending } },
  ] }] };
  const openParcel = { status: { in: ['dispatched', 'in_transit', 'partially_received', 'exception'] } };
  const fulfillment: OrderWhere = { OR: [
    { status: { in: ['partially_shipped', 'shipped'] } },
    { ...eligible, purchaseOrders: { some: { status: 'ordered' } } }, stockWaiting,
    { fulfillmentParcels: { some: openParcel } },
  ] };
  const orderReview: OrderWhere = { OR: [{ status: 'pending' }, { status: 'confirmed', NOT: { OR: [purchase, fulfillment] } }] };
  const openReceivable = { status: { in: ['open', 'overdue'] } };
  const dueReceivable = { ...openReceivable, OR: [{ status: 'overdue' }, { dueAt: { lt: now } }] };
  const reconciliation = alipayReconciliationCount.select.paymentAttempts.where;
  const finance: OrderWhere = { OR: [...(financeOrders.length ? [{ id: { in: financeOrders } }] : []), { receivable: { is: openReceivable } }, { paymentAttempts: { some: reconciliation } }] };
  const openCase: Prisma.AfterSaleCaseWhereInput = { customerState: { not: 'closed' } };
  // The workbench's 48-hour attention window is measured from activity in each domain.
  // Finance has authoritative due dates; an outstanding receivable within terms is visible but not overdue.
  const order: Record<OrderDomain, Work<OrderWhere>> = {
    order: { active: orderReview, overdue: { AND: [orderReview, { createdAt: before }] } },
    purchase: { active: purchase, overdue: { AND: [purchase, { updatedAt: before },
      { purchaseOrders: { none: { updatedAt: { gte: stale.toISOString() } } } }, { purchaseActivities: { none: { createdAt: { gte: stale.toISOString() } } } },
      { purchaseRequirements: { none: { updatedAt: { gte: stale.toISOString() } } } }] } },
    fulfillment: { active: fulfillment, overdue: { AND: [fulfillment, { updatedAt: before },
      { fulfillmentParcels: { none: { OR: [{ createdAt: since }, { events: { some: { createdAt: since } } }] } } }] } },
    finance: { active: finance, overdue: { OR: [{ receivable: { is: dueReceivable } },
      { paymentAttempts: { some: { ...reconciliation, updatedAt: before } } }] } },
    after_sale: { active: { OR: [{ afterSaleCases: { some: openCase } }, ...(supplierCases.length ? [{ id: { in: supplierCases } }] : [])] }, overdue: {
      afterSaleCases: { some: { ...openCase, reportedAt: before, events: { none: { createdAt: since } } } },
    } },
  };
  const activeOrder: OrderWhere = { archivedAt: null, OR: [{ status: { in: ['unpaid', 'pending', 'confirmed', 'partially_shipped', 'shipped'] } },
    ...Object.values(order).map(rule => rule.active)] };
  const noOrders: InquiryWhere = { orders: { none: {} } };
  const openInquiry: InquiryWhere = { status: { in: [...PENDING_INQUIRY_STATUSES, 'quote_sent', 'quote_expired'] } };
  const pendingFeedback = { handlingStatus: 'pending' };
  const pricing: InquiryWhere = { ...openInquiry, ...noOrders, OR: [
    { hasUnresolvedPricing: true }, { feedbacks: { some: { ...pendingFeedback, feedbackType: 'price_negotiation' } } },
  ] };
  const inquiry: Record<'inquiry' | 'pricing', Work<InquiryWhere>> = {
    inquiry: {
      active: { AND: [openInquiry, { OR: [{ ...noOrders, ...adminInquiryTodoWhere() }, { feedbacks: { some: pendingFeedback } }] }] },
      overdue: { AND: [openInquiry, { OR: [{ ...noOrders, ...adminInquiryTodoWhere(stale) },
        { feedbacks: { some: { ...pendingFeedback, createdAt: before } } }] }] },
    },
    pricing: { active: pricing, overdue: { AND: [pricing, { createdAt: before }, { quotes: { none: { updatedAt: since } } },
      { inquiryItems: { none: { updatedAt: since } } }, { feedbacks: { none: { updatedAt: since } } }] } },
  };
  const activeInquiry: InquiryWhere = { archivedAt: null, OR: [
    { ...noOrders, ...openInquiry }, { orders: { some: activeOrder } }, ...(financeInquiries.length ? [{ id: { in: financeInquiries } }] : []),
    { ...openInquiry, feedbacks: { some: pendingFeedback } },
  ] };
  return { order, inquiry, activeInquiry, activeOrder, stale };
}
export type BrainWork = ReturnType<typeof brainWork>;
