import { prisma } from '@/lib/prisma';
import { INACTIVE_ORDER_STATUSES } from '@/lib/order-domain';
import { boardWindows, card, cardLimit, dateKey, dayMilliseconds, inside, metric, safeSubject, siteScope, startOfDay,
  sumCents, type BoardQuery, type Card } from './brain-board-contract';
import { readBoardCatalog, readBoardCommerce, readBoardFinance, readBoardMarketing, readDailyAttention, type Commerce } from './brain-board-data';
import { financeAnalytics, financeDaily, financeFacts } from './brain-board-finance';
import { marketingAnalytics, marketingDaily, marketingSources } from './brain-board-marketing';

const financeSources = [
  { id: 'finance_history_coverage', label: '部分历史财务留痕', reason: '缺少原审批版本、资金时间或历史合同条款的记录按待核对处理。' },
];
const dailyFinanceSources = [
  ...financeSources,
  { id: 'finance_offline_requests', label: '线下催票和付款安排', reason: '未统一录入高校催票与定金要求，需查财务台账或原书面条件。' },
];
const dailyMarketingSources = [
  ...marketingSources,
  { id: 'coupon_claim_history', label: '客户自助领券', reason: '领券与人工定向发放没有独立、完整的历史记录。' },
];

function dailyStart(now: Date) {
  return startOfDay(now.getTime()) - 29 * dayMilliseconds;
}
function historicalStart(windows: ReturnType<typeof boardWindows>) {
  return Math.min(windows.current.start, windows.previous?.start ?? Infinity, windows.yearAgo?.start ?? Infinity);
}

export async function readBrainFinanceBoard(query: BoardQuery, now = new Date()) {
  return prisma.$transaction(async db => {
    if (query.mode === 'daily') {
      const commerce = await readBoardCommerce(db, now, dailyStart(now), false, true);
      const [data, attention] = await Promise.all([readBoardFinance(db, commerce, now), readDailyAttention(db, commerce, now)]);
      return { ...siteScope, mode: query.mode, date: dateKey(now.getTime()), sections: financeDaily(commerce, data, attention, now).sections,
        unconnectedSources: dailyFinanceSources };
    }
    const windows = boardWindows(query, now);
    const dimension = query.dimension ?? 'brand';
    const commerce = await readBoardCommerce(db, now, historicalStart(windows), false, false);
    const [data, catalog] = await Promise.all([readBoardFinance(db, commerce, now), readBoardCatalog(db, commerce)]);
    return { ...siteScope, mode: query.mode, range: query.range, granularity: query.granularity, dimension,
      period: windows.period, buckets: windows.bucketDays, modules: financeAnalytics(commerce, data, catalog, dimension, windows, now),
      unconnectedSources: financeSources };
  }, { timeout: 15_000 });
}

export async function readBrainMarketingBoard(query: BoardQuery, now = new Date()) {
  return prisma.$transaction(async db => {
    if (query.mode === 'daily') {
      const since = dailyStart(now);
      const commerce = await readBoardCommerce(db, now, since, false, true);
      const [finance, marketing] = await Promise.all([readBoardFinance(db, commerce, now), readBoardMarketing(db, commerce, since, now, false)]);
      return { ...siteScope, mode: query.mode, date: dateKey(now.getTime()),
        sections: marketingDaily(commerce, marketing, financeFacts(commerce, finance, now), now).sections,
        unconnectedSources: dailyMarketingSources };
    }
    const windows = boardWindows(query, now);
    // Include the equal-length clean pre-campaign baselines and full order history for first-order and repurchase cohorts.
    const since = historicalStart(windows) - 365 * dayMilliseconds;
    const commerce = await readBoardCommerce(db, now, since, true, false);
    const [finance, marketing, catalog] = await Promise.all([
      readBoardFinance(db, commerce, now), readBoardMarketing(db, commerce, since, now, true), readBoardCatalog(db, commerce),
    ]);
    return { ...siteScope, mode: query.mode, range: query.range, granularity: query.granularity,
      period: windows.period, buckets: windows.bucketDays,
      modules: marketingAnalytics(commerce, marketing, catalog, financeFacts(commerce, finance, now), windows), unconnectedSources: marketingSources };
  }, { timeout: 15_000 });
}

function transactions(commerce: Commerce, now: Date) {
  const today = { start: startOfDay(now.getTime()), end: now.getTime() + 1 };
  return [
    ...commerce.inquiries.filter(row => inside(row.createdAt.getTime(), today)).map(row => ({
      at: row.createdAt.getTime(), card: card('inquiry', '收到新询价',
        '当天新增询价已在网站建档。', '请查看商品需求、报价进度与待核对条件。', safeSubject('inquiry', row.id)),
    })),
    ...commerce.orders.flatMap(row => {
      const last = row.history.findLast(entry => inside(entry.createdAt.getTime(), today));
      if (!last && !inside(row.createdAt.getTime(), today)) return [];
      const at = last?.createdAt.getTime() ?? row.createdAt.getTime();
      const accepted = Boolean(row.confirmed && inside(row.confirmed.at, today));
      const cancelled = last && INACTIVE_ORDER_STATUSES.some(status => status === last.toStatus);
      const shipped = last && ['shipped', 'partially_shipped', 'completed'].includes(last.toStatus);
      const subject = safeSubject('order', row.id);
      const headline = cancelled ? '订单已结束处理' : shipped ? '订单履约有进展' : accepted ? '商家已确认接单'
        : row.acceptanceReview ? '订单接单依据待核对' : '网站收到订单';
      const reason = cancelled ? '网站记录了取消或关闭。' : shipped ? '订单状态有新的发运或完成记录。'
        : accepted ? '接单记录已进入网站订单历史。' : row.acceptanceReview ? '看到了订单状态记录，商家接单凭据尚无法核实。' : '订单当天建档或有状态更新。';
      const next = cancelled ? '请核对是否仍有退款、采购或票据待收尾。' : shipped ? '请查看发货和客户签收材料。'
        : accepted ? '请查看采购准备、付款与交付条件。' : '请核对付款方式、接单条件与报价。';
      return [{ at, card: card('order', headline, reason, next, subject) }];
    }),
  ].sort((a, b) => b.at - a.at).slice(0, cardLimit).map(row => row.card);
}

function interleave(first: Card[], second: Card[]) {
  return first.flatMap((row, index) => second[index] ? [row, second[index]] : [row]).concat(second.slice(first.length)).slice(0, cardLimit);
}

export async function readBrainToday(now = new Date()) {
  return prisma.$transaction(async db => {
    const since = dailyStart(now);
    const today = { start: startOfDay(now.getTime()), end: now.getTime() + 1 };
    const commerce = await readBoardCommerce(db, now, since, false, true);
    const [data, marketingData, attention] = await Promise.all([
      readBoardFinance(db, commerce, now), readBoardMarketing(db, commerce, since, now, false), readDailyAttention(db, commerce, now),
    ]);
    const finance = financeDaily(commerce, data, attention, now);
    const marketing = marketingDaily(commerce, marketingData, financeFacts(commerce, data, now), now);
    const accepted = commerce.orders.filter(row => row.confirmed && inside(row.confirmed.at, today));
    return { ...siteScope, date: dateKey(now.getTime()), kpis: [
      metric('new_inquiries', '今日新增询价', 'count', commerce.inquiries.filter(row => inside(row.createdAt.getTime(), today)).length),
      metric('confirmed_orders', '今日成单', 'count', accepted.length),
      metric('confirmed_revenue', '今日成单金额', 'cny_cents', sumCents(accepted.map(row => row.confirmed!.face))),
      metric('cash_received', '今日客户实收', 'cny_cents', finance.cash.received),
      metric('overdue_count', '当前逾期应收', 'count', finance.overdueCount),
      metric('overdue_amount', '当前逾期应收金额', 'cny_cents', finance.overdueAmount),
      metric('awaiting_acceptance', '待商家确认接单', 'count', commerce.orders.filter(row => row.awaitsAcceptance).length),
      metric('acceptance_proof_review', '接单依据待核对', 'count', commerce.orders.filter(row => !row.archivedAt && row.acceptanceReview
        && (inside(row.createdAt.getTime(), today) || row.history.some(entry => entry.toStatus === 'confirmed' && inside(entry.createdAt.getTime(), today)))).length),
      metric('open_after_sales', '未结售后', 'count', finance.openAfterSales),
      metric('l3_pending', '待签批事项', 'count', null),
    ], alerts: interleave(finance.alert, marketing.alert), transactions: transactions(commerce, now),
    finance: finance.highlights, marketing: marketing.highlights, unconnectedSources: [...dailyFinanceSources, ...dailyMarketingSources] };
  }, { timeout: 15_000 });
}
