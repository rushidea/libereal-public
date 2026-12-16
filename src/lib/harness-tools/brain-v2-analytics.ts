import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { dateKey, dayMilliseconds, inside, percent, sumCents, type Window } from './brain-board-contract';
import { readBoardCatalog, readBoardCommerce, readBoardFinance, readBoardMarketing, type BoardOrder, type Catalog } from './brain-board-data';
import { financeFacts, type FinanceFacts } from './brain-board-finance';
import { brainV2Privacy } from './brain-v2-redaction';
import { BrainV2Error } from './brain-v2-route';

const granularity = z.enum(['day', 'week', 'month']);
const dimension = z.enum(['brand', 'category', 'customer_type', 'stage']);
const midnight = (date: string) => Date.parse(date + 'T00:00:00+08:00');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const stamp = midnight(value);
  return Number.isFinite(stamp) && dateKey(stamp) === value;
});

export const brainV2AnalyticsInput = z.strictObject({
  startDate: day, endDate: day, granularity,
  groupBy: dimension.default('stage'),
  page: z.number().int().min(1).max(1_000).default(1),
  limit: z.number().int().min(1).max(100).default(25),
});
type Input = z.infer<typeof brainV2AnalyticsInput>;
const excludedStage = ['closed', 'cancelled'];

function periodWindows(range: Window, unit: z.infer<typeof granularity>) {
  const windows: Window[] = [];
  for (let start = range.start; start < range.end;) {
    const localDay = new Date(dateKey(start) + 'T00:00:00Z');
    let end = start + dayMilliseconds;
    if (unit === 'week') end = start + (7 - (localDay.getUTCDay() + 6) % 7) * dayMilliseconds;
    if (unit === 'month') {
      localDay.setUTCDate(1);
      localDay.setUTCMonth(localDay.getUTCMonth() + 1);
      end = midnight(localDay.toISOString().slice(0, 10));
    }
    end = Math.min(end, range.end);
    windows.push({ start, end });
    start = end;
  }
  return windows;
}

function stageAt(order: BoardOrder, end: number) {
  const prior = order.history.findLast(row => row.createdAt.getTime() < end);
  if (prior) return prior.toStatus;
  if (order.updatedAt.getTime() < end) return order.status;
  return order.history[0]?.fromStatus ?? 'unknown';
}

function overdueAt(facts: FinanceFacts, end: number) {
  const outstanding = facts.outstanding(end);
  const overdue = outstanding.filter(row => row.dueKnown && row.due !== null && row.due < end);
  return { overdue, total: outstanding.some(row => !row.dueKnown) ? null : sumCents(overdue.map(row => row.cents)) };
}

function measures(orders: BoardOrder[], facts: FinanceFacts, window: Window) {
  const accepted = orders.filter(order => inside(order.confirmed?.at ?? null, window));
  const confirmedSalesCents = sumCents(accepted.map(order => order.confirmed?.face ?? null));
  const procurementCostEstimateCents = sumCents(accepted.map(order => facts.costForOrder(order, window.end).cents));
  const grossProfitEstimateCents = confirmedSalesCents === null || procurementCostEstimateCents === null ? null
    : confirmedSalesCents - procurementCostEstimateCents;
  const signedRevenueCents = sumCents(facts.signed.filter(row => inside(row.at, window)).map(row => row.revenue));
  const overdue = overdueAt(facts, window.end);
  return {
    confirmedSalesCents, confirmedOrderCount: accepted.length,
    createdOrderCount: orders.filter(row => inside(row.createdAt.getTime(), window)).length,
    procurementCostEstimateCents, grossProfitEstimateCents,
    grossMarginEstimatePercent: percent(grossProfitEstimateCents, confirmedSalesCents),
    signedRevenueCents, overdueReceivableCents: overdue.total, overdueOrderCount: overdue.overdue.length,
    confirmedPromotionOrderCount: accepted.filter(order => order.confirmed?.promo).length,
    currentAcceptanceReviewCount: orders.filter(order => order.acceptanceReview && inside(order.createdAt.getTime(), window)).length,
  };
}

type Group = { orderIds: Set<string>; sales: (number | null)[]; costs: (number | null)[] };

function groupMeasures(orders: BoardOrder[], facts: FinanceFacts, catalog: Catalog, window: Window, groupBy: Input['groupBy']) {
  const groups = new Map<string, Group>();
  function add(key: string, id: string, sales: number | null, cost: number | null) {
    const row = groups.get(key) ?? { orderIds: new Set<string>(), sales: [], costs: [] };
    row.orderIds.add(id);
    row.sales.push(sales);
    row.costs.push(cost);
    groups.set(key, row);
  }

  for (const order of orders) {
    const confirmed = order.confirmed;
    if (!confirmed || !inside(confirmed.at, window)) continue;
    const costs = facts.costForOrder(order, window.end);
    if (groupBy === 'stage' || groupBy === 'customer_type') {
      add(groupBy === 'stage' ? stageAt(order, window.end) : order.ownerScope, order.id, confirmed.face, costs.cents);
      continue;
    }
    const totalLineValue = sumCents(confirmed.lines.map(line => line.gross));
    if (!confirmed.lines.length || confirmed.face === null || totalLineValue === null) {
      add('unknown', order.id, confirmed.face, costs.cents);
      continue;
    }
    for (const line of confirmed.lines) {
      const catalogGroup = line.productId ? catalog.get(line.productId)?.[groupBy] : null;
      add(catalogGroup ?? 'unknown', order.id, line.gross, costs.direct.get(line.id) ?? null);
    }
    const remainder = confirmed.face - totalLineValue;
    if (remainder !== 0 || costs.unallocated) add('order_adjustments', order.id, remainder, costs.unallocated);
  }
  return [...groups].map(([key, row]) => {
    const confirmedSalesCents = sumCents(row.sales);
    const procurementCostEstimateCents = sumCents(row.costs);
    return { key, confirmedOrderCount: row.orderIds.size, confirmedSalesCents, procurementCostEstimateCents,
      grossMarginEstimatePercent: percent(confirmedSalesCents === null || procurementCostEstimateCents === null
        ? null : confirmedSalesCents - procurementCostEstimateCents, confirmedSalesCents) };
  }).sort((a, b) => b.confirmedOrderCount - a.confirmedOrderCount || a.key.localeCompare(b.key));
}

function pageOf<T>(rows: T[], { page, limit }: Input) {
  const offset = (page - 1) * limit;
  return { page, limit, rows: rows.slice(offset, offset + limit), hasMore: offset + limit < rows.length };
}

export function readBrainV2Analytics(input: Input, now = new Date()) {
  const start = midnight(input.startDate);
  const requestedEnd = midnight(input.endDate) + dayMilliseconds;
  if (start >= requestedEnd || start > now.getTime() || requestedEnd - start > 366 * dayMilliseconds) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_DATE_RANGE');
  }
  const end = Math.min(requestedEnd, now.getTime() + 1);
  const range = { start, end };
  return prisma.$transaction(async tx => {
    const commerce = await readBoardCommerce(tx, now, start, false, false);
    const [data, catalog, marketing] = await Promise.all([
      readBoardFinance(tx, commerce, now), readBoardCatalog(tx, commerce), readBoardMarketing(tx, commerce, start, now, false),
    ]);
    const facts = financeFacts(commerce, data, now);
    const overdue = overdueAt(facts, end);
    const overdueOrders = new Map(overdue.overdue.map(row => [row.orderId, row]));
    const groupOrders = commerce.orders.filter(row => row.pointsGroupId &&
      (inside(row.createdAt.getTime(), range) || inside(row.confirmed?.at ?? null, range) || overdueOrders.has(row.id)));
    const byGroup = Map.groupBy(groupOrders, row => row.pointsGroupId!);
    const groups = await tx.researchGroup.findMany({ where: { id: { in: [...byGroup.keys()] } },
      select: { id: true, name: true, status: true }, orderBy: { id: 'asc' } });
    const active = marketing.campaigns.filter(row => row.status === 'active' && row.startsAt <= now && row.endsAt >= now);
    const activePage = pageOf(active, input);
    const activeNames = new Map((await tx.promotion.findMany({
      where: { id: { in: activePage.rows.map(row => row.id) } },
      select: { id: true, name: true, type: true, value: true },
    })).map(row => [row.id, row]));
    const groupRows = groupMeasures(commerce.orders, facts, catalog, range, input.groupBy);
    const stages = commerce.orders.filter(row => inside(row.createdAt.getTime(), range))
      .map(row => stageAt(row, end));
    const overdueRows = overdue.overdue.sort((a, b) => (a.due ?? 0) - (b.due ?? 0) || a.orderId.localeCompare(b.orderId))
      .map(row => ({ orderId: row.orderId, userId: row.userId, dueAt: row.due === null ? null : new Date(row.due).toISOString(),
        outstandingCents: row.cents }));
    return {
      ...brainV2Privacy('business_sensitive', 'commercial_pricing', 'finance', 'procurement', 'customer_institution', 'promotion'),
      currency: 'CNY', timeZone: 'Asia/Shanghai', asOf: new Date(end - 1).toISOString(),
      startDate: input.startDate, endDate: input.endDate, granularity: input.granularity, groupBy: input.groupBy,
      metricDefinitions: {
        currentAcceptanceReviewCount: {
          statusObservedAt: now.toISOString(), groupedBy: 'order_created_at',
          description: '观察时仍缺已核实接单依据的订单，按订单创建日归入时间段。',
        },
      },
      totals: { ...measures(commerce.orders, facts, range), closedNewOrderCount: stages.filter(stage => excludedStage.includes(stage)).length },
      series: periodWindows(range, input.granularity).map(window => ({
        startDate: dateKey(window.start), endDate: dateKey(window.end - 1), ...measures(commerce.orders, facts, window),
      })),
      groups: pageOf(groupRows, input),
      overdueReceivables: pageOf(overdueRows, input),
      researchGroups: pageOf(groups.map(group => {
        const orders = byGroup.get(group.id) ?? [];
        const confirmed = orders.filter(row => inside(row.confirmed?.at ?? null, range));
        return { ...group, confirmedOrderCount: confirmed.length, confirmedSalesCents: sumCents(confirmed.map(row => row.confirmed?.face ?? null)),
          recentOrders: orders.length, overdueReceivableCents: sumCents(orders.flatMap(row => {
            const due = overdueOrders.get(row.id);
            return due ? [due.cents] : [];
          })) };
      }), input),
      promotions: { observedAt: now.toISOString(), activeCount: active.length,
        active: { ...activePage, rows: activePage.rows.map(row => ({ ...row, ...activeNames.get(row.id) })) } },
    };
  }, { timeout: 15_000 });
}
