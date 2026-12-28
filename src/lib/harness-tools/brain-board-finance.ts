import { creditLimitForAccount } from '@/lib/customer-credit';
import { invoiceStatus } from '@/lib/finance-workspace';
import { confirmedFromShipmentRows } from '@/lib/fulfillment-accounting';
import { jsonObject } from '@/lib/order-catalog-repricing';
import { purchaseObject } from '@/lib/purchase-activity';
import { collectibleReceivableCents } from '@/lib/receivable-balance';
import { average, boardModule, card, cardLimit, change, dateKey, dayMilliseconds, decimalCents, detailLimit, detailRow, inside,
  integerCents, metric, parsedTime, percent, safeSubject, startOfDay, sumCents,
  type BoardDimension, type BoardWindows, type MetricSpec, type Section, type Window } from './brain-board-contract';
import { subjectType, type BoardOrder, type Catalog, type Commerce, type FinanceData } from './brain-board-data';

const money = (id: string, label: string): MetricSpec => ({ id, label, unit: 'cny_cents' });
const rate = (id: string, label: string): MetricSpec => ({ id, label, unit: 'percent' });
const duration = (id: string, label: string): MetricSpec => ({ id, label, unit: 'days' });
const count = (id: string, label: string): MetricSpec => ({ id, label, unit: 'count' });
const orderColumn = { id: 'order', label: '订单' };
const orderDetail = (orderId: string) => safeSubject('order', orderId);
const pendingSales = ['refund_prepared', 'refund_approved', 'refund_followup'];
const saleIsOpen = (row: FinanceData['cases'][number]) => row.customerState !== 'closed' || !['resolved', 'no_claim'].includes(row.supplierState);
const supportedCash = (row: FinanceData['cash'][number]) => row.at === null ? row.createdAt.getTime() : null;

export const agingBrackets = [
  count('not_started', '未起账期'), count('current', '账期内'), count('overdue_30', '逾期 1–30 天'),
  count('overdue_60', '逾期 31–60 天'), count('overdue_90', '逾期 61–90 天'), count('overdue_long', '逾期 90 天以上'),
];

function agingBucket(due: number | null, at: number) {
  if (due === null) return 0;
  const elapsed = Math.floor((at - due) / dayMilliseconds);
  if (elapsed < 1) return 1;
  if (elapsed <= 30) return 2;
  if (elapsed <= 60) return 3;
  if (elapsed <= 90) return 4;
  return 5;
}

type Outstanding = { orderId: string; userId: string; due: number | null; dueKnown: boolean; cents: number | null };
type WindowCash = { received: number | null; posted: number | null; paid: number | null; refunded: number | null; recovered: number | null };
type Purchase = FinanceData['settlement'][number];

export function financeFacts(commerce: Commerce, data: FinanceData, now: Date) {
  const users = new Map(commerce.orders.map(row => [row.id, row]));
  const postings = Map.groupBy(data.cash, row => row.orderId);
  const purchases = Map.groupBy(data.settlement, row => row.orderId);
  const sales = Map.groupBy(data.afterSale, row => row.orderId);
  const currentTime = now.getTime();
  const signed = commerce.orders.flatMap(order => {
    const at = shipmentSigned(order, data, currentTime + 1);
    return at === null ? [] : [{ order, at, revenue: order.confirmed?.face ?? null }];
  });

  function receivableTerms(row: FinanceData['receivables'][number], cutoff: number) {
    const changes = (data.finance.get(row.orderId) ?? []).filter(event =>
      event.action === 'set_term' || event.action === 'restore_term');
    const settled = changes.findLast(event => event.createdAt.getTime() < cutoff);
    const following = changes.find(event => event.createdAt.getTime() >= cutoff);
    if (settled || following) {
      const operation = purchaseObject(jsonObject((settled ?? following)!.detail).operation);
      const source = settled ? operation : purchaseObject(operation.before);
      const due = parsedTime(source.dueAt);
      return { due, dueKnown: source.dueAt === null || due !== null };
    }
    const due = row.termStartedAt && row.termStartedAt.getTime() >= cutoff ? null : parsedTime(row.dueAt);
    return { due, dueKnown: row.dueAt === null || row.termStartedAt !== null };
  }
  function historicalPrincipal(row: FinanceData['receivables'][number], order: BoardOrder, cutoff: number) {
    const changes = (data.creditChanges.get(row.orderId) ?? []).filter(change => change.createdAt.getTime() < cutoff);
    const reserve = changes.find(change => change.type === 'reserve');
    const base = reserve ? decimalCents(reserve.amount) : order.confirmed?.at !== undefined
      && order.confirmed.at < cutoff ? order.confirmed.face : null;
    const adjusts = changes.filter(change => change.type === 'amount_adjust');
    if (!reserve && adjusts.length) return null;
    return sumCents([base, ...adjusts.map(change => decimalCents(change.amount))]);
  }

  function recordedReceivable(row: FinanceData['receivables'][number], cutoff: number): Outstanding | null {
    const order = users.get(row.orderId);
    if (!order || row.confirmedAt.getTime() >= cutoff || row.createdAt.getTime() >= cutoff
      || order.archivedAt && order.archivedAt.getTime() < cutoff) return null;
    const events = (data.finance.get(order.id) ?? []).filter(event => event.createdAt.getTime() < cutoff);
    const payments = (postings.get(order.id) ?? []).filter(item => item.receivableId === row.id);
    if (cutoff > currentTime) {
      if (!['open', 'overdue'].includes(row.status)) return null;
      const cents = collectibleReceivableCents(row, { ...order, cashPostings: payments, financeEvents: events });
      return { orderId: row.orderId, userId: row.userId, due: parsedTime(row.dueAt), dueKnown: true, cents: !cents && order.total <= 0 && row.amount > 0 ? null : cents };
    }

    // Historical payable status and terms come from timed records. The present balance and status cannot prove an earlier balance.
    const cancelled = order.history.find(entry => ['cancelled', 'closed'].includes(entry.toStatus));
    if (cancelled && cancelled.createdAt.getTime() < cutoff) return null;
    const terms = receivableTerms(row, cutoff);
    const paidBefore = payments.filter(payment => payment.createdAt.getTime() < cutoff);
    const principal = historicalPrincipal(row, order, cutoff);
    const paid = sumCents(paidBefore.map(payment => payment.cents));
    const ambiguous = row.status === 'cancelled' && !cancelled
      || Boolean(row.paidAt && row.paidAt.getTime() < cutoff && row.status === 'paid' && !paidBefore.length);
    const cents = !ambiguous && principal !== null && paid !== null ? Math.max(0, principal - paid) : null;
    return { orderId: row.orderId, userId: row.userId, ...terms, cents };
  }

  function outstanding(cutoff: number) {
    return data.receivables.flatMap(row => {
      const result = recordedReceivable(row, cutoff);
      return result && (result.cents === null || result.cents > 0) ? [result] : [];
    });
  }

  function cash(window: Window): WindowCash {
    // Monetary movement is grouped on confirmed bank/gateway, supplier document, or refund-result dates.
    // The posting date is only an evidence cutoff and flags a known receipt whose cash date is missing.
    const customer = data.cash.filter(row => inside(row.at, window) || inside(supportedCash(row), window));
    const funding = data.funding.filter(row => inside(row.at ?? row.recordedAt, window));
    const supplier = data.settlement.flatMap(row => row.payments).filter(payment =>
      inside(parsedTime(payment.occurredAt) ?? parsedTime(payment.recordedAt), window));
    const receipts = data.afterSale.filter(row => inside(row.at, window));
    return {
      received: sumCents(funding.map(row => row.at === null ? null : row.cents)),
      posted: sumCents(customer.map(row => row.at === null ? null : row.cents)),
      paid: sumCents(supplier.map(row => row.occurredAt ? row.amountCents : null)),
      refunded: sumCents(receipts.filter(row => row.refunded).map(row => row.amount)),
      recovered: sumCents(receipts.filter(row => row.recovered).map(row => row.amount)),
    };
  }

  function costForOrder(order: BoardOrder, end: number) {
    const accepted = order.confirmed;
    if (!accepted?.lines.length) return { cents: null, direct: new Map<string, number>(), unallocated: null };
    const commitments = (purchases.get(order.id) ?? []).filter(row => row.registered || row.reworked);
    if (!commitments.length || commitments.some(row => row.face === null || row.at === null || row.bookedAt === null
      || row.at >= end || row.bookedAt >= end || row.reworks.some(at => at < end) || row.reworked && end > currentTime)) return { cents: null, direct: new Map<string, number>(), unallocated: null };
    const costs = commitments.flatMap(row => row.lineCosts);
    const covers = accepted.lines.every(line => costs.filter(cost => cost.itemId === line.id)
      .reduce((quantity, cost) => quantity + (typeof cost.quantity === 'number' ? cost.quantity : 0), 0) === line.quantity);
    if (!covers || costs.some(cost => cost.cents === null || !accepted.lines.some(line => line.id === cost.itemId))) {
      return { cents: null, direct: new Map<string, number>(), unallocated: null };
    }
    const total = sumCents(commitments.map(row => row.face));
    const lineTotal = sumCents(costs.map(row => row.cents));
    if (total === null || lineTotal === null || total < lineTotal) return { cents: null, direct: new Map<string, number>(), unallocated: null };
    const direct = new Map(accepted.lines.map(line => [line.id, sumCents(costs.filter(cost => cost.itemId === line.id).map(cost => cost.cents))!]));
    return { cents: total, direct, unallocated: total - lineTotal };
  }

  function pendingPurchase(po: Purchase) {
    if (!po.registered && po.payments.length === 0) return null;
    const paid = sumCents(po.payments.map(payment => payment.amountCents));
    const outstanding = po.face === null || paid === null || po.reworked ? null : Math.max(0, po.face - paid);
    return { orderId: po.orderId, at: po.at, face: po.face, paid, outstanding };
  }

  return { cash, outstanding, costForOrder, pendingPurchase, postings, purchases, sales, users, currentTime, signed, receivableTerms, historicalPrincipal };
}
export type FinanceFacts = ReturnType<typeof financeFacts>;
const core = [
  money('revenue', '确认营收'), money('cost', '匹配采购成本'), money('gross_profit', '实算毛利'), rate('margin', '毛利率'),
  { ...money('cash_flow', '经营净现金流'), kind: 'bar' as const }, { ...money('cash_received', '客户实收'), chart: false },
  { ...money('supplier_paid', '供应商实付'), chart: false }, { ...money('refunds', '客户实退'), chart: false },
];

function coreReading(facts: FinanceFacts, window: Window) {
  const orders = facts.signed.filter(row => inside(row.at, window));
  const revenue = sumCents(orders.map(row => row.revenue));
  const cost = sumCents(orders.map(row => facts.costForOrder(row.order, window.end).cents));
  const gross = revenue === null || cost === null ? null : revenue - cost;
  const cash = facts.cash(window);
  return { revenue, cost, gross_profit: gross, margin: percent(gross, revenue),
    cash_flow: cash.received === null || cash.paid === null || cash.refunded === null ? null : sumCents([cash.received, -cash.paid, -cash.refunded]),
    cash_received: cash.received, supplier_paid: cash.paid, refunds: cash.refunded };
}

type ProfitRow = { orders: Set<string>; revenue: (number | null)[]; costs: (number | null)[]; discounts: (number | null)[];
  losses: (number | null)[]; subjectId: string | null };
function profitGroups(commerce: Commerce, facts: FinanceFacts, catalog: Catalog, dimension: BoardDimension, window: Window) {
  const groups = new Map<string, ProfitRow>();
  const unallocated = '订单级调整或维度待核对';
  function group(label: string, orderId: string, booked: boolean) {
    const row = groups.get(label) ?? { orders: new Set(), revenue: [], costs: [], discounts: [], losses: [], subjectId: orderId };
    if (booked) row.orders.add(orderId);
    if (row.subjectId !== orderId) row.subjectId = null;
    groups.set(label, row);
    return row;
  }
  const recognized = new Set(facts.signed.filter(row => inside(row.at, window)).map(row => row.order.id));
  for (const order of commerce.orders) {
    const accepted = order.confirmed;
    const booked = Boolean(accepted && inside(accepted.at, window));
    const accrued = recognized.has(order.id);
    const foundSales = (facts.sales.get(order.id) ?? []).filter(row => (row.refunded || row.recovered) && inside(row.at, window));
    if (!booked && !accrued && !foundSales.length) continue;
    const cost = accrued ? facts.costForOrder(order, window.end) : null;
    const grouped = (accepted?.lines ?? []).map(line => ({ ...line, label: dimension === 'customer_type' ? subjectType(order.ownerScope)
      : catalog.get(line.productId ?? '')?.[dimension] ?? '目录归属待核对' }));
    const labels = [...new Set(grouped.map(line => line.label))];
    const fallback = labels.length === 1 ? labels[0] : dimension === 'customer_type' ? subjectType(order.ownerScope) : unallocated;
    function saleLoss(sales: typeof foundSales) {
      return sumCents(sales.map(sale => sale.amount === null ? null : sale.refunded ? sale.amount : -sale.amount));
    }
    if (labels.length <= 1) {
      const row = group(fallback, order.id, booked);
      if (accrued) {
        row.revenue.push(accepted?.face ?? null);
        row.costs.push(cost?.cents ?? null);
        row.discounts.push(sumCents([accepted?.orderDiscount ?? null, accepted?.lineDiscount ?? null]));
      }
      row.losses.push(saleLoss(foundSales));
      continue;
    }
    for (const line of grouped) {
      const row = group(line.label, order.id, booked);
      if (accrued) {
        row.revenue.push(line.gross);
        row.costs.push(cost?.direct.get(line.id) ?? null);
        row.discounts.push(line.pricing.unitDiscount === null ? null : line.pricing.unitDiscount * line.quantity);
      }
      row.losses.push(saleLoss(foundSales.filter(sale => sale.itemId === line.id)));
    }
    const subtotal = sumCents(grouped.map(line => line.gross));
    const allocated = group(unallocated, order.id, false);
    if (accrued) {
      allocated.revenue.push(subtotal === null || accepted?.face == null ? null : accepted.face - subtotal);
      allocated.costs.push(cost?.unallocated ?? null);
      allocated.discounts.push(accepted?.orderDiscount ?? null);
    }
    allocated.losses.push(saleLoss(foundSales.filter(sale => !grouped.some(line => line.id === sale.itemId))));
  }
  return groups;
}

const profitSpecs = [count('orders', '成单数'), money('revenue', '确认营收'), money('cost', '采购成本'),
  money('discounts', '折扣与券让利'), money('after_sale_loss', '售后净损失'), money('gross_profit', '实算毛利'), rate('margin', '毛利率')];
function profitReading(groups: ReturnType<typeof profitGroups>) {
  const output = [...groups.values()];
  const revenue = sumCents(output.flatMap(row => row.revenue));
  const cost = sumCents(output.flatMap(row => row.costs));
  const gross = revenue === null || cost === null ? null : revenue - cost;
  return { orders: new Set(output.flatMap(row => [...row.orders])).size, revenue, cost, discounts: sumCents(output.flatMap(row => row.discounts)),
    after_sale_loss: sumCents(output.flatMap(row => row.losses)), gross_profit: gross, margin: percent(gross, revenue) };
}

const arSpecs = [duration('dso', '应收周转天数'), rate('collection_rate', '当期回款率'), rate('overdue_rate', '逾期余额占比'),
  rate('credit_utilization', '现时授信使用率'), rate('default_rate', '违约率'), ...agingBrackets];
function totalBoardCreditLimitCents(rows: FinanceData['credit'], now: Date): number | null {
  let baseAndPersonalSum = 0;
  const activeGroups = new Map<string, { cashWalletCents: number; extraCapacityCents: number }>();
  for (const row of rows) {
    const personalCents = Math.max(0, Math.round(row.user.cashWalletCents ?? 0));
    const baseWithPersonal = decimalCents(creditLimitForAccount({
      ...row,
      bluePointsTemporaryLimit: personalCents / 100,
    }, now));
    if (baseWithPersonal === null) return null;
    baseAndPersonalSum += baseWithPersonal;

    const group = row.user.researchGroupMembership?.group;
    if (group && group.status === 'active') {
      const groupCents = Math.max(0, Math.round(group.cashWalletCents ?? 0));
      if (groupCents > personalCents) {
        const withGroup = decimalCents(creditLimitForAccount({
          ...row,
          bluePointsTemporaryLimit: groupCents / 100,
        }, now));
        if (withGroup === null) return null;
        const extra = Math.max(0, withGroup - baseWithPersonal);
        const existing = activeGroups.get(group.id);
        if (existing) existing.extraCapacityCents += extra;
        else activeGroups.set(group.id, { cashWalletCents: groupCents, extraCapacityCents: extra });
      }
    }
  }
  let groupAdditionSum = 0;
  for (const group of activeGroups.values()) {
    groupAdditionSum += Math.min(group.cashWalletCents, group.extraCapacityCents);
  }
  return baseAndPersonalSum + groupAdditionSum;
}

function arReading(data: FinanceData, facts: FinanceFacts, window: Window) {
  const opening = facts.outstanding(window.start);
  const closing = facts.outstanding(window.end);
  const outstanding = sumCents(closing.map(row => row.cents));
  const starting = sumCents(opening.map(row => row.cents));
  const overdue = closing.some(row => !row.dueKnown) ? null
    : sumCents(closing.filter(row => row.due !== null && row.due < window.end).map(row => row.cents));
  const due = sumCents(data.receivables.flatMap(row => {
    const order = facts.users.get(row.orderId);
    if (!order || row.createdAt.getTime() >= window.end || row.confirmedAt.getTime() >= window.end) return [];
    const statusAsOf = order.history.findLast(entry => entry.createdAt.getTime() < window.end)?.toStatus;
    if (statusAsOf === 'cancelled' || statusAsOf === 'closed') return [];
    const terms = facts.receivableTerms(row, window.end);
    if (!terms.dueKnown) return [null];
    if (!inside(terms.due, window)) return [];
    return [window.end > facts.currentTime ? decimalCents(row.amount) : facts.historicalPrincipal(row, order, window.end)];
  }));
  const receipts = data.cash.filter(row => row.receivableId && (inside(row.at, window) || inside(supportedCash(row), window)));
  const received = sumCents(receipts.map(row => row.at === null ? null : row.cents));
  const creditSales = sumCents(data.receivables.filter(row => inside(row.confirmedAt.getTime(), window))
    .map(row => {
      const order = facts.users.get(row.orderId);
      return order ? facts.historicalPrincipal(row, order, window.end) : null;
    }));
  const days = (window.end - window.start) / dayMilliseconds;
  const creditUsed = window.end > facts.currentTime ? sumCents(data.credit.map(row => decimalCents(row.usedAmount))) : null;
  const creditLimit = window.end > facts.currentTime ? totalBoardCreditLimitCents(data.credit, new Date(facts.currentTime)) : null;
  return {
    dso: starting !== null && outstanding !== null && creditSales ? Math.round((starting + outstanding) / 2 / creditSales * days * 100) / 100 : null,
    collection_rate: percent(received, due), overdue_rate: percent(overdue, outstanding),
    credit_utilization: percent(creditUsed, creditLimit), default_rate: null,
    ...Object.fromEntries(agingBrackets.map((group, index) => [group.id, closing.some(row => row.cents === null || !row.dueKnown)
      ? null : closing.filter(row => agingBucket(row.due, window.end) === index).length])),
  };
}

const apSpecs = [rate('deposit_share', '已付定金占比'), duration('balance_days', '尾款结算周期'), duration('cash_gap', '资金垫资天数'),
  duration('invoice_delay', '客户签收至开票'), rate('supplier_invoice_on_time', '来票及时率'), rate('supplier_difference_rate', '来票差额率')];
function shipmentSigned(order: BoardOrder, data: FinanceData, at: number) {
  const rows = data.deliveryByOrder.get(order.id) ?? [];
  const lines = order.confirmed?.lines.length ? order.confirmed.lines : order.lines;
  if (!confirmedFromShipmentRows(lines, rows, at - 1)) return null;
  const delivered = rows.flatMap(row => row.effectiveQuantity && row.shipment.deliveredAt ? [row.shipment.deliveredAt.getTime()] : []);
  return delivered.length ? Math.max(...delivered) : null;
}
function invoiceAllocations(plan: FinanceData['invoices'][number], end: number) {
  return plan.allocations.filter(row => row.invoice.createdAt.getTime() < end
    && invoiceStatus(row.invoice.events.filter(event => event.createdAt.getTime() < end)) === 'recorded');
}
function apEvidence(data: FinanceData, facts: FinanceFacts, window: Window) {
  const customer = data.invoices.flatMap(plan => {
    if (plan.side !== 'customer' || plan.createdAt.getTime() >= window.end) return [];
    const order = facts.users.get(plan.orderId);
    const signedAt = order && shipmentSigned(order, data, window.end);
    if (!signedAt) return [];
    return invoiceAllocations(plan, window.end).flatMap(row => inside(row.invoice.issuedAt.getTime(), window) && row.invoice.issuedAt.getTime() >= signedAt
      ? [{ order: plan.orderId, invoiceId: row.invoice.id, at: row.invoice.issuedAt.getTime(), duration: (row.invoice.issuedAt.getTime() - signedAt) / dayMilliseconds }] : []);
  });
  const supplier = data.settlement.flatMap(po => {
    if (po.face === null || po.at === null || po.reworks.some(at => at < window.end) || !po.payments.length || !po.payments.every(row => row.occurredAt)) return [];
    const paid = po.payments.filter(row => parsedTime(row.occurredAt)! < window.end && parsedTime(row.recordedAt)! < window.end);
    const amount = sumCents(paid.map(row => row.amountCents));
    const booked = paid.map(row => parsedTime(row.occurredAt)!);
    const last = booked.length ? Math.max(...booked) : null;
    const complete = amount !== null && amount >= po.face && last !== null && inside(last, window);
    const deposits = sumCents(paid.filter(row => parsedTime(row.occurredAt)! < po.at!).map(row => row.amountCents));
    const receipts = (facts.postings.get(po.orderId) ?? []).filter(row => row.at !== null && row.at < window.end).map(row => row.at!);
    const gap = booked.length && receipts.length ? (Math.min(...receipts) - Math.min(...booked)) / dayMilliseconds : null;
    return [{ po, paid: amount, deposits, complete, balance: complete && last >= po.at ? (last - po.at) / dayMilliseconds : null, gap }];
  });
  const checks = [...data.finance.values()].flatMap(events => events.filter(row => row.action === 'reconcile_supplier' && inside(row.createdAt.getTime(), window)));
  const retained = new Map(checks.flatMap(row => {
    const op = purchaseObject(jsonObject(row.detail).operation);
    return typeof op.purchaseOrderId === 'string' && (op.outcome === 'matched' || op.outcome === 'followup')
      ? [[op.purchaseOrderId, op.outcome] as const] : [];
  }));
  const delays = [...new Map(customer.map(row => [row.order + ':' + row.invoiceId, row])).values()];
  const periodPaid = supplier.filter(row => row.complete);
  return { customer: delays, supplier: periodPaid, readings: {
    deposit_share: percent(sumCents(periodPaid.map(row => row.deposits)), sumCents(periodPaid.map(row => row.paid))),
    balance_days: average(periodPaid.flatMap(row => row.balance !== null ? [row.balance] : [])),
    cash_gap: average(periodPaid.flatMap(row => row.gap !== null ? [row.gap] : [])),
    invoice_delay: average(delays.map(row => row.duration)), supplier_invoice_on_time: null,
    supplier_difference_rate: percent([...retained.values()].filter(outcome => outcome === 'followup').length, retained.size),
  } };
}

const refundSpecs = [money('refunds', '客户实退'), rate('refund_rate', '退款额占实收比例'),
  money('recovered', '供方实际追回'), rate('recovery_rate', '索赔回收率'), money('net_loss', '售后净损失')];

function refundReading(facts: FinanceFacts, window: Window) {
  const cash = facts.cash(window);
  return { refunds: cash.refunded, refund_rate: percent(cash.refunded, cash.received), recovered: cash.recovered,
    recovery_rate: null, net_loss: cash.refunded === null || cash.recovered === null ? null : sumCents([cash.refunded, -cash.recovered]) };
}

export function financeAnalytics(commerce: Commerce, data: FinanceData, catalog: Catalog, dimension: BoardDimension, windows: BoardWindows, now: Date) {
  const facts = financeFacts(commerce, data, now);
  const groups = (window: Window) => profitGroups(commerce, facts, catalog, dimension, window);
  const summarized = (row: ProfitRow) => profitReading(new Map([['row', row]]));
  const current = groups(windows.current);
  const previous = windows.previous && groups(windows.previous);
  const yearAgo = windows.yearAgo && groups(windows.yearAgo);
  const comparisonColumns = [
    ...(windows.previous ? [{ id: 'previous_change', label: '营收环比', unit: 'percent' as const }] : []),
    ...(windows.yearAgo ? [{ id: 'year_ago_change', label: '营收同比', unit: 'percent' as const }] : []),
  ];
  const profitRows = [...current].map(([label, row]) => {
    const values = summarized(row);
    const prevGroup = previous?.get(label);
    const yearGroup = yearAgo?.get(label);
    return { rank: values.revenue, row: detailRow([label, ...profitSpecs.map(field => values[field.id as keyof typeof values]),
      ...(windows.previous ? [change(values.revenue, prevGroup ? summarized(prevGroup).revenue : 0)] : []),
      ...(windows.yearAgo ? [change(values.revenue, yearGroup ? summarized(yearGroup).revenue : 0)] : []),
    ], safeSubject('order', row.subjectId)) };
  }).sort((a, b) => (b.rank ?? -Infinity) - (a.rank ?? -Infinity)).map(item => item.row);

  const matching = facts.signed.filter(row => inside(row.at, windows.current)).sort((a, b) => b.at - a.at);
  const currentAp = apEvidence(data, facts, windows.current);
  const closing = facts.outstanding(windows.current.end);
  const afterSale = data.afterSale.filter(row => (row.refunded || row.recovered) && inside(row.at, windows.current)).sort((a, b) => b.at - a.at);
  return [
    boardModule('fin_core_4line', '核心经营四线走势', core, windows, window => coreReading(facts, window), {
      columns: [orderColumn, { id: 'delivered', label: '确认签收日期' }, ...core.slice(0, 4)], rows: matching.map(row => {
        const cost = facts.costForOrder(row.order, windows.current.end).cents;
        const profit = row.revenue === null || cost === null ? null : row.revenue - cost;
        const subject = orderDetail(row.order.id);
        return detailRow([subject?.subjectId ?? '单号未展示', dateKey(row.at), row.revenue, cost, profit,
          percent(profit, row.revenue)], subject);
      }),
    }, ['权责营收按平台核实的客户签收日期确认，金额取原接单快照。采购成本与同一批已签收订单配比；缺少采购凭据、旧运单签收或库存批次成本时，对应金额待核对。',
      '实收按核验银行回单全额或支付宝成功流水计入，以实际到账时点归期；跨单核销不会重复记现金。实付和实退分别按付款、退款凭证实际发生时间。',
      '本期按截至当前时刻的读数显示。前期与去年同期使用完整日历区间。']),
    boardModule('fin_profit_mix', '盈利结构拆解', profitSpecs, windows, window => profitReading(groups(window)), {
      columns: [{ id: 'dimension', label: dimension === 'brand' ? '品牌' : dimension === 'category' ? '商品分类' : '客户类型' },
        ...profitSpecs, ...comparisonColumns], rows: profitRows,
    }, ['商品按现有目录中可核验的品牌或分类归组。多组订单的运费和订单级折扣如无分摊凭据，单独列在待核对组。',
      '各组的成单数按组内订单去重。售后净损失随同一订单归组，另列于毛利；同组售后按实际凭证的发生时点统计。']),
    boardModule('fin_ar_health', '应收效率与回款健康', arSpecs, windows, window => arReading(data, facts, window), {
      columns: [orderColumn, { id: 'aging', label: '账龄' }, { id: 'due', label: '到期日' }, money('open', '未收余额')],
      rows: closing.sort((a, b) => (b.cents ?? -1) - (a.cents ?? -1)).map(row => {
        const subject = orderDetail(row.orderId);
        return detailRow([subject?.subjectId ?? '单号未展示', row.dueKnown ? agingBrackets[agingBucket(row.due, windows.current.end)].label : '原账期待核对',
          row.due === null ? null : dateKey(row.due), row.cents], subject);
      }),
    }, ['应收周转天数以期初、期末应收平均余额除以同期确认的赊销额，再乘区间天数。回款率以关联应收的已核销实收除以同期到期应收。',
      '历史余额按当时已核验的本金、调额和核销记录回放。账期变更或旧账本金无法复原时留空。六档沿用网站账龄规则。',
      '历史有人工授信变更和余额流水，自动额度调整与违约认定缺少完整留痕；使用率只显示当前可核验用量。']),
    boardModule('fin_ap_invoice', '采购资金及双边票据效率', apSpecs, windows, window => apEvidence(data, facts, window).readings, {
      columns: [orderColumn, { id: 'kind', label: '记录' }, money('paid', '已付金额'), duration('days', '耗时天数')],
      rows: [
        ...currentAp.customer.map(row => {
          const subject = orderDetail(row.order);
          return detailRow([subject?.subjectId ?? '单号未展示', '签收至开票', null, Math.round(row.duration * 100) / 100], subject);
        }),
        ...currentAp.supplier.map(row => {
          const subject = orderDetail(row.po.orderId);
          return detailRow([subject?.subjectId ?? '单号未展示', '供应商已结算', row.paid, row.balance === null ? null : Math.round(row.balance * 100) / 100], subject);
        }),
      ],
    }, ['定金以完成结算的采购单中订货前有凭证的实付为基础；尾款周期从实际订货到末次实际付款。',
      '垫资天数为同单首次供应商实付至首次客户实收，不等同于需要完整库存账龄的现金周转周期。',
      '来票差额率仅统计有对账结论的采购单。历史供应商约定送票日未统一落表，无法计算及时率。']),
    boardModule('fin_refund_pl', '售后退款与追偿', refundSpecs, windows, window => refundReading(facts, window), {
      columns: [orderColumn, { id: 'date', label: '发生日期' }, { id: 'effect', label: '实际结果' }, money('amount', '实际金额')],
      rows: afterSale.map(row => {
        const subject = safeSubject('order', row.orderId);
        return detailRow([subject?.subjectId ?? '单号未展示', dateKey(row.at), row.refunded ? '客户退款成功' : '已追回或实际抵扣', row.amount], subject);
      }),
    }, ['客户退款以渠道成功回执确认，供方追偿以已追回或实际抵扣的凭证确认。两条流水各自记账，客户退款不会冲减采购应付。',
      '索赔申请金额没有统一台账，回收率留空。退款额占比使用同期实际实收作分母，跨期退款可能超过当期实收。']),
  ];
}

type DailyAttention = ReadonlyMap<string, { supplierDifferences: number; invoiceFollowups: number; customerInvoices: number; supplierPayments: number }>;
export function financeDaily(commerce: Commerce, data: FinanceData, attention: DailyAttention, now: Date) {
  const facts = financeFacts(commerce, data, now);
  const time = now.getTime();
  const todayStart = startOfDay(time);
  const todayEnd = todayStart + dayMilliseconds;
  const actualToday = { start: todayStart, end: time + 1 };
  const cash = facts.cash(actualToday);
  const receivables = facts.outstanding(time + 1);
  const overdue = receivables.filter(row => row.due !== null && row.due < time);
  const overdueCount = overdue.some(row => row.cents === null) ? null : overdue.length;
  const dueToday = receivables.filter(row => inside(row.due, { start: todayStart, end: todayEnd }));
  const dueUnknown = receivables.filter(row => row.cents === null);
  const pendingRefund = data.cases.filter(row => pendingSales.includes(row.customerState));
  const suppliers = data.settlement.flatMap(row => {
    const state = facts.pendingPurchase(row);
    return state && (state.outstanding === null || state.outstanding > 0) ? [state] : [];
  });
  const unallocated = data.unallocated.filter(row => row.cents === null || row.cents > 0);
  const readyOrders = [...attention].filter(([, row]) => row.customerInvoices > 0);
  const invoicePlans = new Set(data.invoices.filter(plan => plan.side === 'customer').map(plan => plan.orderId));
  const signedWithoutPlan = facts.signed.filter(row => !row.order.archivedAt && !invoicePlans.has(row.order.id));
  const supplierQueue = [...attention].reduce((sum, [, row]) => sum + row.supplierPayments, 0);
  const differences = [...attention].reduce((sum, [, row]) => sum + row.supplierDifferences, 0);
  const followups = [...attention].reduce((sum, [, row]) => sum + row.invoiceFollowups, 0);
  const alert = [
    ...pendingRefund.slice(0, cardLimit).map(row => card('after_sale', '客户退款待处理',
      '这张售后单已进入退款准备、批准或结果跟进环节。', '请查看售后凭证、当前批准状态和已退款金额。', orderDetail(row.orderId))),
    ...[...attention].filter(([, row]) => row.supplierDifferences > 0).slice(0, cardLimit).map(([id]) =>
      card('finance', '供应商发票或付款仍有差额', '最新对账结论要求继续跟进。', '请核对原订单、供应商付款和来票分摊。', orderDetail(id))),
    ...dueUnknown.slice(0, cardLimit).map(row => card('finance', '应收本金待核对',
      '当前可核验的订单金额和应收记录不足以确认余额。', '请对照原接单凭据，再办理核销或修改账期。', orderDetail(row.orderId))),
  ].slice(0, cardLimit);

  const receivableRows = [...receivables].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  const arCards = [
    ...dueToday.slice(0, Math.floor(cardLimit / 2)).map(row => card('finance', '应收款今天到期',
      '账期约定在当天到期，系统仍有待核对或未核销余额。', '请先核对是否有到账回单，再决定是否提醒客户。', orderDetail(row.orderId))),
    ...overdue.filter(row => row.due! < todayStart).slice(0, Math.floor(cardLimit / 2)).map(row => card('finance', '应收款已逾期',
      '约定账期已过，系统内仍有未核销余额。', '请核对实收、原账期与仍待回款的金额。', orderDetail(row.orderId))),
  ];
  const sections: Section[] = [
    { id: 'fin_attention', label: '财务待拍板与异常', metrics: [
      metric('pending_supplier_payment', '待处理供应商付款', 'count', supplierQueue),
      metric('pending_refund', '待处理客户退款', 'count', pendingRefund.length),
      metric('supplier_differences', '供应商对账差额', 'count', differences),
      metric('receivable_review', '应收本金待核对', 'count', dueUnknown.length),
    ], cards: alert },
    { id: 'fin_receivables', label: '应收账龄与回款核销', metrics: [
      metric('cash_received', '今日实收', 'cny_cents', cash.received),
      metric('cash_posted', '今日已核销实收', 'cny_cents', cash.posted),
      metric('unallocated_count', '待分配银行回单', 'count', unallocated.length),
      metric('unallocated', '已核实未分配回款', 'cny_cents', sumCents(unallocated.map(row => row.cents))),
      metric('due_today', '今日到期', 'count', dueToday.length),
      metric('overdue_count', '逾期应收', 'count', overdueCount),
      ...agingBrackets.map((bucket, index) => {
        const rows = receivables.filter(row => agingBucket(row.due, time) === index);
        return metric(bucket.id, bucket.label, bucket.unit, rows.some(row => row.cents === null) ? null : rows.length);
      }),
    ], cards: arCards, details: {
      columns: [orderColumn, { id: 'due', label: '到期日' }, money('outstanding', '未收金额')],
      rows: receivableRows.slice(0, detailLimit).map(row => {
        const subject = orderDetail(row.orderId);
        return detailRow([subject?.subjectId ?? '单号未展示', row.due === null ? null : dateKey(row.due), row.cents], subject);
      }),
    } },
    { id: 'fin_customer_invoices', label: '客户开票队列', metrics: [
      metric('pending_invoice', '有可开票计划的订单', 'count', readyOrders.length),
      metric('signed_without_plan', '已签收，开票安排待核对', 'count', signedWithoutPlan.length),
      metric('reimbursement_urgent', '已录入高校催票', 'count', null),
    ], cards: [
      ...readyOrders.slice(0, cardLimit).map(([id]) => card('finance', '客户发票可继续处理',
        '财务工作台已确认这张订单有满足开票触发条件的计划。', '请核对开票资料、覆盖金额和开票时间。', orderDetail(id))),
      ...signedWithoutPlan.slice(0, cardLimit).map(row => card('finance', '订单已签收，开票安排待核对',
        '已核实客户签收，网站还没有这张订单的客户开票计划。', '请先确认客户是否需要开票及其开票范围。', orderDetail(row.order.id))),
    ].slice(0, cardLimit) },
    { id: 'fin_supplier_payables', label: '供应商应付和来票', metrics: [
      metric('payables', '可核对供应商待付', 'count', supplierQueue),
      metric('pending_supplier_invoices', '已到跟进时间的来票', 'count', followups),
      metric('deposit_due', '待付定金', 'cny_cents', null),
      metric('supplier_due', '已登记待付', 'cny_cents', sumCents(suppliers.map(row => row.outstanding))),
    ], cards: [...attention].filter(([, row]) => row.supplierPayments > 0 || row.invoiceFollowups > 0).slice(0, cardLimit).map(([id, row]) =>
      card('purchase', row.supplierPayments ? '供应商款项待处理' : '供应商来票须跟进',
        '网站采购与财务台账显示仍有已登记的待办。', '请对照采购承诺、付款凭据和后续来票。', orderDetail(id))) },
  ];
  return {
    sections, alert, cash, overdueCount, overdueAmount: sumCents(overdue.map(row => row.cents)),
    openAfterSales: data.cases.filter(saleIsOpen).length,
    highlights: [
      card('finance', '今日回款与待认领银行回单', '已核销实收 ' + (cash.posted === null ? '缺日期待核对' : '¥' + (cash.posted / 100).toFixed(2))
        + '，已核验但仍待分配回单 ' + unallocated.length + ' 笔。', '请在财务页核对原回单与订单分摊。'),
      card('finance', '今日应收到期与新逾期',
        '今日到期记录 ' + dueToday.length + ' 条。' + (overdueCount === null ? '部分逾期本金仍待核对。'
          : '今天到期且已过约定时刻 ' + overdue.filter(row => row.due! >= todayStart).length + ' 笔。'),
        '请先核销已到款，再跟进未付余额。'),
      card('finance', '客户开票和供应商待付', '当前有 ' + readyOrders.length + ' 张订单进入开票处理，另有 ' + supplierQueue
        + ' 张采购单存在可核对的待付款项。', '请按开票条件和已确认的采购付款安排处理。'),
    ],
  };
}
