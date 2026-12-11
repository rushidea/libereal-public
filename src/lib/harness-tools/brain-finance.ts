import type { Prisma } from '@prisma/client';
import { openSupplierCases } from '@/lib/after-sale-workspace';
import { financeQueueAttention, financeAttentionCandidates } from '@/lib/finance-workspace';
import type { BrainWork } from './brain-work';

interface Options {
  size: number; afterOrder?: string | null; afterInquiry?: string | null; onlyInquiries?: string[]; totals?: boolean;
}
type Linked = { id: string; createdAt: Date };
const batch = 100;

// Some financial and supplier-side work depends on historical evidence. Resolve candidates in
// bounded batches with the domain readers; retain only the requested page's keys and counts.
export async function brainFinancePage(db: Prisma.TransactionClient, work: BrainWork, now: Date, options: Options) {
  const orderIds: string[] = [], saleIds: string[] = [], primary = new Map<string, Linked>();
  const extra = { finance: { active: 0, overdue: 0 }, after_sale: { active: 0, overdue: 0 } };
  let after: string | undefined;
  for (;;) {
    const rows = await db.order.findMany({
      where: { archivedAt: null, ...(after ? { id: { gt: after } } : {}),
        ...(options.onlyInquiries ? { inquiryId: { in: options.onlyInquiries } } : {}), OR: [financeAttentionCandidates, { afterSaleCases: { some: { customerState: 'closed' } } }] },
      select: { id: true, createdAt: true, inquiry: { select: { id: true, archivedAt: true } } },
      orderBy: { id: 'asc' }, take: batch,
    });
    if (!rows.length) break;
    const ids = rows.map(row => row.id);
    const [attention, sales] = await Promise.all([financeQueueAttention(db, now, ids), openSupplierCases(db, ids, work.stale)]);
    if (options.totals) {
      const types = [
        { domain: 'finance' as const, active: [...attention.keys()], due: [...attention].filter(([, row]) => row.invoiceFollowups > 0).map(([id]) => id) },
        { domain: 'after_sale' as const, active: [...sales.keys()], due: [...sales].filter(([, row]) => row.overdue).map(([id]) => id) },
      ];
      for (const { domain, active, due } of types) {
        if (!active.length) continue;
        const [baseActive, baseOverdue] = await Promise.all([
          db.order.count({ where: { id: { in: active }, AND: work.order[domain].active } }),
          due.length ? db.order.count({ where: { id: { in: due }, AND: work.order[domain].overdue } }) : 0,
        ]);
        extra[domain].active += active.length - baseActive;
        extra[domain].overdue += due.length - baseOverdue;
      }
    }
    for (const row of rows) {
      if (!attention.has(row.id) && !sales.has(row.id)) continue;
      if (!options.afterOrder || row.id > options.afterOrder) {
        if (attention.has(row.id) && orderIds.length < options.size) orderIds.push(row.id);
        if (sales.has(row.id) && saleIds.length < options.size) saleIds.push(row.id);
      }
      const inquiry = row.inquiry;
      if (!inquiry || inquiry.archivedAt || (options.afterInquiry && inquiry.id <= options.afterInquiry)) continue;
      const previous = primary.get(inquiry.id);
      if (!previous || previous.createdAt < row.createdAt || (previous.createdAt.getTime() === row.createdAt.getTime() && previous.id < row.id)) {
        primary.set(inquiry.id, { id: row.id, createdAt: row.createdAt });
      }
    }
    const kept = [...primary.keys()].sort();
    for (const id of kept.slice(options.size)) primary.delete(id);
    if (rows.length < batch) break;
    after = rows[rows.length - 1].id;
  }
  return { orderIds, saleIds, primary, extra };
}
