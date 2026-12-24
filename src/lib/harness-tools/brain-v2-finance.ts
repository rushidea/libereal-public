import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { invoiceTimeline } from '@/lib/finance-invoice-timeline';
import { receivableOrderBalance, receivableOutstandingCents, receivablePrincipal } from '@/lib/receivable-balance';
import { dayMilliseconds, percent } from './brain-board-contract';
import {
  cents, jsonField, ledgerOffset, ledgerPage, ledgerRecent, ledgerSalesWhere, openReceivable, orderInstitution, orderInstitutionSelect,
  readLedgerInvoiceFollowups, rollingLedgerWindow, storedDate,
} from './brain-v2-ledger-source';
import { brainV2Privacy } from './brain-v2-redaction';
import { brainV2Pagination } from './brain-v2-route';

const agingLabels = {
  current: 'Current', overdue_1_30: '1–30 days overdue', overdue_31_60: '31–60 days overdue',
  overdue_61_90: '61–90 days overdue', overdue_90_plus: 'More than 90 days overdue', principal_review: 'Principal review',
};
const agingKeys = ['current', 'overdue_1_30', 'overdue_31_60', 'overdue_61_90', 'overdue_90_plus', 'principal_review'] as const;
export const brainV2FinanceQuery = z.strictObject({
  ...brainV2Pagination,
  tab: z.enum(['all', 'receivables', 'cash', 'invoices', 'payables']).default('all'),
  aging: z.enum(['all', ...agingKeys]).default('all'),
  attentionOnly: z.enum(['0', '1']).default('0'),
  q: z.string().trim().max(120).default(''),
});

function agingBucket(overdueDays: number, requiresReview: boolean): typeof agingKeys[number] {
  if (requiresReview) return 'principal_review';
  if (!overdueDays) return 'current';
  if (overdueDays <= 30) return 'overdue_1_30';
  if (overdueDays <= 60) return 'overdue_31_60';
  return overdueDays <= 90 ? 'overdue_61_90' : 'overdue_90_plus';
}

async function financeReceivables(tx: Prisma.TransactionClient, now: Date) {
  const rows = await tx.accountReceivable.findMany({
    where: openReceivable, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    select: { id: true, orderId: true, userId: true, amount: true, status: true, dueAt: true,
      user: { select: { name: true, creditAccount: { select: { status: true } },
        researchGroupMembership: { select: { group: { select: { name: true } } } } } },
      order: { select: { ...receivableOrderBalance, ...orderInstitutionSelect,
        researchGroup: { select: { name: true } } } } },
  });
  return rows.flatMap(row => {
    const { order, user } = row;
    const principal = receivablePrincipal(order, row, order.financeEvents);
    const principalCents = principal?.cents ?? cents(row.amount);
    const outstandingCents = receivableOutstandingCents(row.amount, row.status, order.cashPostings, (principal?.cents ?? 0) / 100);
    if (outstandingCents === 0 && principal) return [];
    const overdueDays = row.dueAt ? Math.max(0, Math.ceil((now.getTime() - row.dueAt.getTime()) / dayMilliseconds)) : 0;
    return [{
      id: row.id, orderId: row.orderId, orderNumber: row.orderId, institutionName: orderInstitution(order),
      researchGroupName: order.researchGroup?.name ?? user.researchGroupMembership?.group.name ?? null, customerName: user.name ?? '',
      principalCents, allocatedCents: Math.max(0, principalCents - outstandingCents), outstandingCents, dueAt: row.dueAt,
      overdueDays, agingBucket: agingBucket(overdueDays, !principal), creditStatus: user.creditAccount?.status ?? '',
    }];
  });
}

type CashSource = {
  id: string; payerName: string | null; bankName: string | null; accountTail4: string;
  amountCents: bigint; unallocatedCents: bigint; occurredAt: string | bigint; hasBankReceipt: bigint;
};

async function financeCash(tx: Prisma.TransactionClient) {
  // Follow the allocation to the verified receipt inside SQLite. Only the masked tail crosses into Prisma.
  const allocation = (key: string) => jsonField(Prisma.sql`allocation.detail`, '$.snapshot.operation.' + key);
  const receipt = (key: string) => jsonField(Prisma.sql`receipt.detail`, '$.snapshot.operation.bank.' + key);
  const rows = await tx.$queryRaw<CashSource[]>`
    WITH RECURSIVE
    bank AS (
      SELECT receipt.id, receipt.orderId, receipt.createdAt, ${receipt('payer')} AS payerName,
        ${receipt('bankName')} AS bankName, ${receipt('receivingAccount')} AS account,
        ${receipt('receiptTotalCents')} AS receiptCents, ${receipt('occurredAt')} AS occurredAt
      FROM PurchaseActivity receipt WHERE receipt.action = 'verify_bank_receipt'
    ),
    allocations AS (
      SELECT allocation.id, allocation.orderId, allocation.amountCents, ${allocation('bankReceiptId')} AS bankReceiptId,
        ${allocation('bank.receivingAccount')} AS account, ${allocation('bank.payer')} AS payerName,
        ${allocation('bank.bankName')} AS bankName, ${allocation('bank.occurredAt')} AS occurredAt,
        ${allocation('bank.receiptTotalCents')} AS receiptCents
      FROM PurchaseActivity allocation WHERE allocation.action = 'record_customer_receipt'
          OR EXISTS (SELECT 1 FROM CustomerCashPosting posting WHERE posting.bankAllocationId = allocation.id)
    ),
    used AS (
      SELECT bankReceiptId, orderId, SUM(amountCents) AS allocatedCents
      FROM allocations WHERE bankReceiptId IS NOT NULL GROUP BY bankReceiptId, orderId
    ),
    entries AS (
      SELECT posting.id, COALESCE(bank.payerName, allocation.payerName, customer.name, '') AS payerName,
        COALESCE(bank.bankName, allocation.bankName, '') AS bankName, COALESCE(bank.account, allocation.account, '') AS account,
        posting.amountCents,
        CASE WHEN bank.id IS NOT NULL AND ROW_NUMBER() OVER (
          PARTITION BY bank.id ORDER BY posting.createdAt, posting.id
        ) = 1 THEN MAX(0, COALESCE(bank.receiptCents, 0) - COALESCE(used.allocatedCents, 0))
        WHEN bank.id IS NULL AND allocation.bankReceiptId IS NULL THEN MAX(0, COALESCE(allocation.receiptCents, 0) - posting.amountCents)
        ELSE 0 END AS unallocatedCents,
        COALESCE(bank.occurredAt, allocation.occurredAt, payment.paidAt, posting.createdAt) AS occurredAt,
        CASE WHEN allocation.id IS NULL THEN 0 ELSE 1 END AS hasBankReceipt
      FROM CustomerCashPosting posting
      JOIN "Order" orders ON orders.id = posting.orderId
      LEFT JOIN User customer ON customer.id = orders.customerId
      LEFT JOIN PaymentAttempt payment ON payment.id = posting.paymentAttemptId
      LEFT JOIN allocations allocation ON allocation.id = posting.bankAllocationId
      LEFT JOIN bank ON bank.id = allocation.bankReceiptId AND bank.orderId = posting.orderId
      LEFT JOIN used ON used.bankReceiptId = bank.id AND used.orderId = bank.orderId
      UNION ALL
      SELECT bank.id, bank.payerName, bank.bankName, COALESCE(bank.account, ''), COALESCE(bank.receiptCents, 0),
        MAX(0, COALESCE(bank.receiptCents, 0) - COALESCE(used.allocatedCents, 0)),
        COALESCE(bank.occurredAt, bank.createdAt), 1
      FROM bank LEFT JOIN used ON used.bankReceiptId = bank.id AND used.orderId = bank.orderId
      WHERE NOT EXISTS (SELECT 1 FROM allocations allocation
        JOIN CustomerCashPosting posting ON posting.bankAllocationId = allocation.id
        WHERE allocation.bankReceiptId = bank.id AND posting.orderId = bank.orderId)
    ),
    digits(id, position, tail) AS (
      SELECT id, length(CAST(account AS TEXT)), '' FROM entries
      UNION ALL
      SELECT digits.id, position - 1,
        CASE WHEN instr('0123456789０１２３４５６７８９', substr(CAST(entries.account AS TEXT), position, 1)) > 0
          THEN ((instr('0123456789０１２３４５６７８９', substr(CAST(entries.account AS TEXT), position, 1)) - 1) % 10) || tail
          ELSE tail END
      FROM digits JOIN entries ON entries.id = digits.id WHERE position > 0 AND length(tail) < 4
    )
    SELECT entries.id,
      CASE WHEN length(account) > 0 AND instr(payerName, account) > 0 THEN '' ELSE payerName END AS payerName,
      CASE WHEN length(account) > 0 AND instr(bankName, account) > 0 THEN '' ELSE bankName END AS bankName,
      CASE WHEN length(tail) = 4 THEN '••••' || tail ELSE '' END AS accountTail4,
      amountCents, unallocatedCents, occurredAt, hasBankReceipt
    FROM entries JOIN digits ON digits.id = entries.id WHERE position = 0 OR length(tail) = 4
  `;
  return rows.map(row => ({
    id: row.id, payerName: row.payerName ?? '', bankName: row.bankName ?? '', accountTail4: row.accountTail4,
    amountCents: Number(row.amountCents), unallocatedCents: Number(row.unallocatedCents), occurredAt: storedDate(row.occurredAt),
    memoSummary: Number(row.hasBankReceipt) ? 'Verified bank receipt' : 'Recorded customer payment',
    status: Number(row.unallocatedCents) > 0 ? 'unallocated' : 'allocated',
  })).sort((a, b) => (b.occurredAt?.getTime() ?? 0) - (a.occurredAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
}

type InvoiceDocument = {
  id: string; invoiceCodeMasked: string; status: string; amountCents: bigint;
  side: string; counterpartyName: string; issuedAt: bigint | string;
};
async function financeInvoices(tx: Prisma.TransactionClient, now: Date) {
  const operation = (key: string) => jsonField(Prisma.sql`event.detail`, '$.operation.' + key);
  const [plans, docs, changes, followups] = await Promise.all([
    tx.financeInvoicePlan.findMany({ where: { createdAt: { lte: now } }, orderBy: [...ledgerRecent],
      select: { id: true, side: true, orderId: true, purchaseOrderId: true, issuer: true, recipient: true,
        trigger: true, grossCents: true,
        allocations: { orderBy: { id: 'asc' }, select: { id: true, invoiceId: true, amountCents: true,
          invoice: { select: { issuedAt: true } } } } } }),
    tx.$queryRaw<InvoiceDocument[]>`
      WITH corrections AS (
        SELECT invoiceId, CASE WHEN action = 'open_correction' THEN 'correction_pending'
          WHEN ${operation('outcome')} = 'voided' THEN 'voided' ELSE 'recorded' END AS status,
          ROW_NUMBER() OVER (PARTITION BY invoiceId ORDER BY createdAt DESC, id DESC) AS position
        FROM FinanceEvent event WHERE action IN ('open_correction', 'resolve_correction') AND invoiceId IS NOT NULL
      )
      SELECT invoice.id, invoice.side, invoice.grossCents AS amountCents, invoice.issuedAt,
        CASE WHEN invoice.side = 'supplier' THEN invoice.issuer ELSE invoice.recipient END AS counterpartyName,
        COALESCE(corrections.status, 'recorded') AS status,
        CASE WHEN length(invoice.number) >= 8 THEN substr(invoice.number, 1, 2) || '••••' || substr(invoice.number, -4)
          WHEN length(invoice.number) > 4 THEN '••••' || substr(invoice.number, -4) ELSE '••••' END AS invoiceCodeMasked
      FROM FinanceInvoice invoice LEFT JOIN corrections ON corrections.invoiceId = invoice.id AND corrections.position = 1
    `,
    tx.$queryRaw<Array<{ planId: string; replacementPlanId: string | null; action: string; occurredAt: string | null;
      stoppedCents: number | bigint | null }>>`
      SELECT planId, ${jsonField(Prisma.sql`event.detail`, '$.replacementPlanId')} AS replacementPlanId, action,
        COALESCE(${operation('effectiveAt')}, ${operation('occurredAt')}, createdAt) AS occurredAt,
        ${operation('stoppedCents')} AS stoppedCents
      FROM FinanceEvent event WHERE action IN ('amend_plan', 'close_plan') AND planId IS NOT NULL ORDER BY createdAt, id
    `,
    readLedgerInvoiceFollowups(tx),
  ]);
  const byDocument = new Map(docs.map(doc => [doc.id, doc]));
  const amendments = new Map(changes.filter(event => event.action === 'amend_plan').map(event => [event.replacementPlanId, event]));
  const closes = new Map(changes.filter(event => event.action === 'close_plan').map(event => [event.planId, event]));
  const byFollowup = new Map(followups.map(row => [row.planId, storedDate(row.nextReviewAt)]));
  const timeline = invoiceTimeline(plans.map(plan => ({
    id: plan.id, grossCents: Number(plan.grossCents), amendedFromPlanId: amendments.get(plan.id)?.planId ?? null,
    effectiveAt: storedDate(amendments.get(plan.id)?.occurredAt ?? null)?.toISOString() ?? null, scopeEffectiveAt: null,
    closedAt: storedDate(closes.get(plan.id)?.occurredAt ?? null)?.toISOString() ?? null,
    stoppedCents: Number(closes.get(plan.id)?.stoppedCents ?? 0),
    allocations: plan.allocations.map(row => ({
      id: row.id, issuedAt: row.invoice.issuedAt.toISOString(), amountCents: Number(row.amountCents),
      status: byDocument.get(row.invoiceId)?.status ?? 'recorded',
    })),
  })), now.getTime());
  const plansWithAllocations = plans.map(plan => ({
    id: plan.id, side: plan.side === 'supplier' ? 'supplier' as const : 'customer' as const, orderId: plan.orderId,
    purchaseOrderId: plan.purchaseOrderId, counterpartyName: plan.side === 'supplier' ? plan.issuer : plan.recipient,
    trigger: plan.trigger, remainingCents: timeline.remaining.get(plan.id) ?? 0, closed: (storedDate(closes.get(plan.id)?.occurredAt ?? null)?.getTime() ?? Infinity) <= now.getTime(),
    nextReviewAt: byFollowup.get(plan.id) ?? null, allocations: plan.allocations.filter(row => row.invoice.issuedAt <= now).map(row => ({
      id: row.id, invoice: byDocument.get(row.invoiceId)!, amountCents: Number(row.amountCents), issuedAt: row.invoice.issuedAt,
    })),
  }));
  const documentAllocations = Map.groupBy(plansWithAllocations.flatMap(plan => plan.allocations), row => row.invoice.id);
  const standalone = docs.filter(doc => !documentAllocations.has(doc.id)).flatMap(doc => {
    const issuedAt = storedDate(doc.issuedAt);
    return issuedAt && issuedAt <= now ? [{
      id: doc.id, side: doc.side === 'supplier' ? 'supplier' as const : 'customer' as const,
      orderId: null, purchaseOrderId: null, counterpartyName: doc.counterpartyName, trigger: '',
      status: doc.status, amountCents: Number(doc.amountCents), invoiceCodeMasked: doc.invoiceCodeMasked, nextReviewAt: null, issuedAt,
    }] : [];
  });
  return { plans: plansWithAllocations, documentAllocations, standalone };
}

async function financePayables(tx: Prisma.TransactionClient) {
  const op = (key: string) => jsonField(Prisma.sql`activity.detail`, '$.snapshot.operation.' + key);
  const terms = (key: string) => jsonField(Prisma.sql`line.terms`, '$.' + key);
  const reconcile = (key: string) => jsonField(Prisma.sql`event.detail`, '$.operation.' + key);
  return tx.$queryRaw<Array<{ purchaseOrderId: string; orderId: string; supplierName: string; totalCents: bigint;
    paidCents: bigint; balanceCents: bigint; reconcileStatus: string; updatedAt: string }>>`
    WITH registrations AS (
      SELECT purchaseOrderId, COALESCE(${op('execution.totalCents')}, amountCents) AS totalCents,
        ${op('execution.lines[0].terms.supplier')} AS supplierName,
        ROW_NUMBER() OVER (PARTITION BY purchaseOrderId ORDER BY createdAt DESC, id DESC) AS position
      FROM PurchaseActivity activity WHERE action = 'register_order'
    ),
    line_values AS (
      SELECT purchaseOrderId, ${terms('supplier')} AS supplierName, ${terms('linePayableCents')} AS amountCents
      FROM PurchaseRequirement line WHERE purchaseOrderId IS NOT NULL
      UNION ALL
      SELECT purchaseOrderId, ${terms('supplier')}, ${terms('linePayableCents')} FROM PurchaseReplacementLine line
    ),
    terms AS (
      SELECT purchaseOrderId, MIN(supplierName) AS supplierName, SUM(amountCents) AS totalCents
      FROM line_values GROUP BY purchaseOrderId
    ),
    corrected AS (
      SELECT ${op('source.paymentId')} AS sourceId FROM PurchaseActivity activity WHERE action = 'correct_payment_attribution'
    ),
    paid AS (
      SELECT purchaseOrderId, SUM(COALESCE(amountCents, ${op('amountCents')})) AS paidCents
      FROM PurchaseActivity activity WHERE action IN ('record_payment', 'correct_payment_attribution')
        AND NOT EXISTS (SELECT 1 FROM corrected WHERE sourceId = activity.id)
      GROUP BY purchaseOrderId
    ),
    reviews AS (
      SELECT ${reconcile('purchaseOrderId')} AS purchaseOrderId, ${reconcile('outcome')} AS outcome,
        ROW_NUMBER() OVER (PARTITION BY ${reconcile('purchaseOrderId')} ORDER BY createdAt DESC, id DESC) AS position
      FROM FinanceEvent event WHERE action = 'reconcile_supplier'
    )
    SELECT po.id AS purchaseOrderId, po.orderId, po.updatedAt,
      COALESCE(registrations.supplierName, terms.supplierName, '') AS supplierName,
      COALESCE(registrations.totalCents, terms.totalCents, 0) AS totalCents,
      COALESCE(paid.paidCents, 0) AS paidCents,
      CASE WHEN po.status = 'cancelled' OR (po.status IN ('superseded', 'draft', 'approved') AND registrations.purchaseOrderId IS NULL)
        THEN 0 ELSE MAX(0, COALESCE(registrations.totalCents, terms.totalCents, 0) - COALESCE(paid.paidCents, 0)) END AS balanceCents,
      COALESCE(reviews.outcome, 'unreviewed') AS reconcileStatus
    FROM PurchaseOrder po
    LEFT JOIN registrations ON registrations.purchaseOrderId = po.id AND registrations.position = 1
    LEFT JOIN terms ON terms.purchaseOrderId = po.id
    LEFT JOIN paid ON paid.purchaseOrderId = po.id
    LEFT JOIN reviews ON reviews.purchaseOrderId = po.id AND reviews.position = 1
    WHERE po.status NOT IN ('draft', 'superseded') OR registrations.purchaseOrderId IS NOT NULL OR paid.purchaseOrderId IS NOT NULL
    ORDER BY po.updatedAt DESC, po.id
  `;
}

async function financePeriod(tx: Prisma.TransactionClient, now: Date) {
  const period = rollingLedgerWindow(now);
  const result = jsonField(Prisma.sql`event.detail`, '$.operation.result');
  const outcome = jsonField(Prisma.sql`event.detail`, '$.operation.outcome');
  const amount = jsonField(Prisma.sql`event.detail`, '$.operation.amountCents');
  const [lines, losses] = await Promise.all([
    tx.orderItem.findMany({
      where: { order: ledgerSalesWhere(now) },
      select: { unitPrice: true, quantity: true, realTimeMarginBps: true },
    }),
    tx.$queryRaw<Array<{ net: bigint }>>`
      SELECT COALESCE(SUM(CASE WHEN action = 'refund_result' AND ${result} = 'paid' THEN ${amount}
        WHEN action = 'supplier' AND ${outcome} = 'financial_result' THEN -${amount} END), 0) AS net
      FROM AfterSaleEvent event
      WHERE (CASE WHEN typeof(occurredAt) IN ('integer','real') THEN occurredAt
        ELSE unixepoch(occurredAt) * 1000 END) BETWEEN ${period.gte.getTime()} AND ${now.getTime()}
        AND action IN ('refund_result', 'supplier')
    `,
  ]);
  const revenue = lines.reduce((sum, line) => sum + cents(line.unitPrice) * line.quantity, 0);
  const profit = lines.some(line => line.realTimeMarginBps === null && line.unitPrice > 0) ? null : lines.reduce((sum, line) =>
    sum + cents(line.unitPrice) * line.quantity * (line.realTimeMarginBps ?? 0) / 10_000, 0);
  return { grossMarginPercent30d: percent(profit, revenue), netRefundLossCents30d: Number(losses[0].net) };
}

export function readBrainV2Finance(input: z.infer<typeof brainV2FinanceQuery>, now = new Date()) {
  return prisma.$transaction(async tx => {
    const [receivables, cash, invoiceSource, payables, period] = await Promise.all([
      financeReceivables(tx, now), financeCash(tx), financeInvoices(tx, now), financePayables(tx), financePeriod(tx, now),
    ]);
    const invoiceStates = new Map<string, string>();
    const invoiced = new Map<string, number>();
    const pendingCustomerInvoices = new Map<string, number>();
    const planInvoices = invoiceSource.plans.flatMap(({ remainingCents, closed, allocations, ...plan }) => {
      if (plan.side === 'customer') {
        if (remainingCents > 0) pendingCustomerInvoices.set(plan.id, remainingCents);
        const state = remainingCents > 0 ? 'pending' : allocations.some(row => row.invoice.status !== 'voided') ? 'recorded' : 'closed';
        const prior = invoiceStates.get(plan.orderId);
        if (!prior || state === 'pending' || prior === 'closed') invoiceStates.set(plan.orderId, state);
      } else if (plan.purchaseOrderId) {
        const recorded = allocations.reduce((sum, row) => sum + (row.invoice.status === 'voided' ? 0 : row.amountCents), 0);
        invoiced.set(plan.purchaseOrderId, (invoiced.get(plan.purchaseOrderId) ?? 0) + recorded);
      }
      const rows = allocations.map(({ id, invoice, ...row }): typeof plan & {
        amountCents: number; status: string; invoiceCodeMasked: string | null; issuedAt: Date | null;
      } => ({
        ...plan, ...row, id: invoiceSource.documentAllocations.get(invoice.id)?.length === 1 ? invoice.id : id,
        status: invoice.status, invoiceCodeMasked: invoice.invoiceCodeMasked,
      }));
      if (remainingCents > 0 || !rows.length) rows.push({ ...plan, amountCents: remainingCents,
        status: closed ? 'closed' : remainingCents > 0 ? 'pending' : 'scheduled', invoiceCodeMasked: null, issuedAt: null });
      return rows;
    });
    const invoices = [...planInvoices, ...invoiceSource.standalone];
    const supplierPayables = payables.map(row => ({
      ...row, poNumber: row.purchaseOrderId, totalCents: Number(row.totalCents), paidCents: Number(row.paidCents),
      balanceCents: Number(row.balanceCents), invoicedCents: invoiced.get(row.purchaseOrderId) ?? 0,
      hasDifference: row.reconcileStatus === 'followup',
    }));
    const agingBuckets = agingKeys.map(key => ({ key, label: agingLabels[key], amountCents: 0, count: 0 }));
    const bucketByKey = new Map(agingBuckets.map(bucket => [bucket.key, bucket]));
    for (const row of receivables) {
      const bucket = bucketByKey.get(row.agingBucket)!;
      bucket.count++;
      bucket.amountCents += row.outstandingCents;
    }
    const collectible = receivables.filter(row => row.agingBucket !== 'principal_review');
    const overdue = collectible.filter(row => row.overdueDays > 0);
    const unallocated = cash.filter(row => row.unallocatedCents > 0);
    const query = input.q.toLowerCase();
    const matches = (...values: Array<string | null>) => !query || values.some(value => value?.toLowerCase().includes(query));
    const attention = input.attentionOnly === '1';
    const offset = ledgerOffset(input);
    const tab = (name: typeof input.tab) => input.tab === 'all' || input.tab === name;
    return {
      ...brainV2Privacy('business_sensitive', 'finance', 'order_payment', 'customer_institution'),
      kpis: {
        openReceivableCents: collectible.reduce((sum, row) => sum + row.outstandingCents, 0), openReceivableCount: collectible.length,
        overdueReceivableCents: overdue.reduce((sum, row) => sum + row.outstandingCents, 0), overdueReceivableCount: overdue.length,
        unallocatedCashCents: unallocated.reduce((sum, row) => sum + row.unallocatedCents, 0), unallocatedCashCount: unallocated.length,
        pendingCustomerInvoiceCents: [...pendingCustomerInvoices.values()].reduce((sum, value) => sum + value, 0),
        pendingCustomerInvoiceCount: pendingCustomerInvoices.size,
        pendingSupplierPayableCents: supplierPayables.reduce((sum, row) => sum + row.balanceCents, 0),
        supplierReconcileDiffCount: supplierPayables.filter(row => row.hasDifference).length,
        ...period,
      },
      agingBuckets,
      receivables: ledgerPage(tab('receivables') ? receivables.filter(row =>
        (input.aging === 'all' || row.agingBucket === input.aging) && (!attention || row.agingBucket !== 'current')
        && matches(row.orderNumber, row.institutionName, row.researchGroupName, row.customerName),
      ).map(row => ({ ...row, invoiceStatus: invoiceStates.get(row.orderId) ?? 'none' })) : [], input, offset),
      cashPostings: ledgerPage(tab('cash') ? (attention ? unallocated : cash)
        .filter(row => matches(row.payerName, row.bankName, row.id)) : [], input, offset),
      invoices: ledgerPage(tab('invoices') ? invoices.filter(row =>
        (!attention || row.status === 'pending' || row.status === 'correction_pending')
        && matches(row.id, row.orderId, row.purchaseOrderId, row.counterpartyName, row.invoiceCodeMasked)) : [], input, offset),
      supplierPayables: ledgerPage(tab('payables') ? supplierPayables.filter(row =>
        (!attention || row.hasDifference || row.balanceCents > 0)
        && matches(row.poNumber, row.orderId, row.supplierName)) : [], input, offset),
    };
  }, { timeout: 15_000 });
}
