import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { isOpenEndedPromotionEnd } from '@/lib/promotion-dates';
import { receivableCashAmounts, receivableOutstandingCents } from '@/lib/receivable-balance';
import { dateKey, dayMilliseconds } from './brain-board-contract';
import {
  cents, isLedgerDate, ledgerTaskCategory, ledgerTaskStatuses, ledgerTaskTitles, midnightShanghai, openReceivable,
  orderInstitution, orderInstitutionSelect, readLedgerInvoiceFollowups, readLedgerWechat, storedDate,
} from './brain-v2-ledger-source';
import { brainV2Privacy } from './brain-v2-redaction';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isLedgerDate);
export const brainV2CalendarQuery = z.strictObject({ startDate: day, endDate: day }).refine(({ startDate, endDate }) =>
  startDate <= endDate && midnightShanghai(endDate) - midnightShanghai(startDate) <= 93 * dayMilliseconds);

type Event = {
  id: string;
  category: 'receivable_due' | 'quote_sla' | 'promotion_window' | 'invoice_supply' | 'content_task';
  title: string;
  detail?: string;
  amountCents?: number;
  counterparty?: string;
  subjectKind?: 'order' | 'inquiry' | 'promotion' | 'coupon' | 'purchase' | 'task';
  subjectId?: string;
  adminPath: string;
};

const maxEvents = 300;
const inquirySla = 2 * dayMilliseconds;

export async function readBrainV2Calendar(input: z.infer<typeof brainV2CalendarQuery>, now = new Date()) {
  const start = midnightShanghai(input.startDate);
  const end = midnightShanghai(input.endDate) + dayMilliseconds;
  const window = { gte: new Date(start), lt: new Date(end) };
  const articles = await readLedgerWechat();
  return prisma.$transaction(async tx => {
    const [receivables, credits, quotes, inquiries, orders, starts, ends, coupons, followups, agreements, inventory, tasks] = await Promise.all([
      tx.accountReceivable.findMany({ where: { ...openReceivable, dueAt: window }, take: maxEvents,
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], select: { id: true, orderId: true, dueAt: true, amount: true,
          status: true, order: { select: { ...orderInstitutionSelect, total: true, cashPostings: { select: receivableCashAmounts } } } } }),
      tx.creditAccount.findMany({ where: { temporaryUntil: window }, take: maxEvents,
        orderBy: [{ temporaryUntil: 'asc' }, { id: 'asc' }], select: { id: true, temporaryUntil: true, temporaryLimit: true,
          user: { select: { institutionName: true, institution: true } } } }),
      tx.quote.findMany({ where: { validUntil: window }, take: maxEvents,
        orderBy: [{ validUntil: 'asc' }, { id: 'asc' }], select: { id: true, inquiryId: true, validUntil: true, subtotal: true } }),
      tx.inquiry.findMany({ where: { status: 'pending_quote', createdAt: { gte: new Date(start - inquirySla), lt: new Date(end - inquirySla) } },
        take: maxEvents, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, createdAt: true, institution: true } }),
      tx.order.findMany({ where: { autoCloseAt: window }, take: maxEvents, orderBy: [{ autoCloseAt: 'asc' }, { id: 'asc' }],
        select: { id: true, autoCloseAt: true, total: true, ...orderInstitutionSelect } }),
      tx.promotion.findMany({ where: { startsAt: window }, take: maxEvents, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, startsAt: true } }),
      tx.promotion.findMany({ where: { endsAt: window }, take: maxEvents, orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, endsAt: true } }),
      tx.coupon.findMany({ where: { validUntil: window }, take: maxEvents, orderBy: [{ validUntil: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, validUntil: true } }),
      readLedgerInvoiceFollowups(tx),
      tx.supplierBrandAgreement.findMany({ where: { status: 'active', validUntil: window }, take: maxEvents,
        orderBy: [{ validUntil: 'asc' }, { id: 'asc' }], select: { id: true, brandKey: true, validUntil: true,
          supplier: { select: { name: true } } } }),
      tx.inventoryBatch.findMany({ where: { status: 'active', expiryDate: window }, take: maxEvents,
        orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }], select: { id: true, batchNumber: true, expiryDate: true } }),
      tx.backgroundTask.findMany({ where: { status: { in: ledgerTaskStatuses }, runAt: window }, take: maxEvents,
        orderBy: [{ runAt: 'asc' }, { id: 'asc' }], select: { id: true, type: true, runAt: true } }),
    ]);
    const today = midnightShanghai(dateKey(now.getTime()));
    const events: Array<Required<Omit<Event, 'amountCents' | 'counterparty' | 'subjectKind' | 'subjectId'>> & {
      timestamp: string; date: string; urgency: 'overdue' | 'today' | 'soon' | 'normal';
      amountCents: number | null; counterparty: string | null; subjectKind: Event['subjectKind'] | null; subjectId: string | null;
    }> = [];
    function add(at: Date | null, event: Event) {
      if (!at || at.getTime() < start || at.getTime() >= end) return;
      const time = at.getTime();
      const urgency = time < today ? 'overdue' : time < today + dayMilliseconds ? 'today'
        : time < today + 8 * dayMilliseconds ? 'soon' : 'normal';
      events.push({ ...event, detail: event.detail ?? '', timestamp: at.toISOString(), date: dateKey(time), urgency,
        amountCents: event.amountCents ?? null, counterparty: event.counterparty || null,
        subjectKind: event.subjectKind ?? null, subjectId: event.subjectId ?? null });
    }
    for (const row of receivables) add(row.dueAt, { id: 'receivable:' + row.id, category: 'receivable_due',
      title: 'Receivable due', amountCents: receivableOutstandingCents(row.amount, row.status, row.order.cashPostings, row.order.total),
      counterparty: orderInstitution(row.order),
      subjectKind: 'order', subjectId: row.orderId, adminPath: '/admin/finance' });
    for (const row of credits) add(row.temporaryUntil, { id: 'credit:' + row.id, category: 'receivable_due',
      title: 'Temporary credit expires', amountCents: cents(row.temporaryLimit),
      counterparty: row.user.institutionName || row.user.institution || '', adminPath: '/admin/finance' });
    for (const row of quotes) add(row.validUntil, { id: 'quote:' + row.id, category: 'quote_sla',
      title: 'Quote expires', amountCents: cents(row.subtotal), subjectKind: 'inquiry', subjectId: row.inquiryId, adminPath: '/admin/inquiries' });
    for (const row of inquiries) add(new Date(row.createdAt.getTime() + inquirySla), { id: 'inquiry:' + row.id, category: 'quote_sla',
      title: '48-hour inquiry SLA', counterparty: row.institution || '', subjectKind: 'inquiry', subjectId: row.id, adminPath: '/admin/inquiries' });
    for (const row of orders) add(row.autoCloseAt, { id: 'order:' + row.id, category: 'content_task',
      title: 'Order automatically closes', amountCents: cents(row.total), counterparty: orderInstitution(row),
      subjectKind: 'order', subjectId: row.id, adminPath: '/admin/orders' });
    for (const row of starts) add(row.startsAt, { id: 'promotion-start:' + row.id, category: 'promotion_window',
      title: 'Promotion starts', detail: row.name, subjectKind: 'promotion', subjectId: row.id, adminPath: '/admin/promotions' });
    for (const row of ends) {
      if (isOpenEndedPromotionEnd(row.endsAt)) continue;
      add(row.endsAt, { id: 'promotion-end:' + row.id, category: 'promotion_window', title: 'Promotion ends',
        detail: row.name, subjectKind: 'promotion', subjectId: row.id, adminPath: '/admin/promotions' });
    }
    for (const row of coupons) add(row.validUntil, { id: 'coupon:' + row.id, category: 'promotion_window',
      title: 'Coupon expires', detail: row.name, subjectKind: 'coupon', subjectId: row.id, adminPath: '/admin/coupons' });
    for (const row of followups) add(storedDate(row.nextReviewAt), { id: 'invoice:' + row.id, category: 'invoice_supply',
      title: 'Invoice follow-up', subjectKind: 'order', subjectId: row.orderId, adminPath: '/admin/finance' });
    for (const row of agreements) add(row.validUntil, { id: 'agreement:' + row.id, category: 'invoice_supply',
      title: 'Supplier agreement expires', detail: row.brandKey, counterparty: row.supplier.name, adminPath: '/admin/purchases' });
    for (const row of inventory) add(row.expiryDate, { id: 'inventory:' + row.id, category: 'invoice_supply',
      title: 'Inventory batch expires', detail: row.batchNumber, adminPath: '/admin/inventory' });
    for (const row of tasks) add(row.runAt, { id: 'task:' + row.id, category: 'content_task',
      title: ledgerTaskTitles[ledgerTaskCategory(row.type)], subjectKind: 'task', subjectId: row.id, adminPath: '/admin/tasks' });
    for (const article of articles) {
      if (article.status !== 'scheduled' || !article.scheduledDate) continue;
      add(new Date(midnightShanghai(article.scheduledDate)), { id: 'wechat:' + article.slug, category: 'content_task',
        title: 'WeChat article scheduled', detail: article.title, adminPath: '/admin/wechat-articles' });
    }
    events.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
    return {
      ...brainV2Privacy('business_sensitive', 'fulfillment', 'finance', 'promotion', 'procurement'),
      ...input, timeZone: 'Asia/Shanghai', events: events.slice(0, maxEvents),
    };
  }, { timeout: 15_000 });
}
