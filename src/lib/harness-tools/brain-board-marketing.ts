import { isQuoteDeclineReasonCode, QUOTE_DECLINE_REASONS } from '@/lib/quote-decline';
import { PENDING_SLA_HOURS } from '@/lib/site-analytics';
import { average, boardModule, card, cardLimit, change, dateKey, dayMilliseconds, decimalCents, detailRow, inside,
  metric, percent, safeSubject, startOfDay, sumCents, type BoardWindows, type MetricSpec, type Section, type Window } from './brain-board-contract';
import { opaqueLabel, priceEvidence, type BoardInquiry, type BoardOrder, type Catalog, type Commerce, type MarketingData } from './brain-board-data';
import type { FinanceFacts } from './brain-board-finance';

export const marketingSources = [
  { id: 'advertising_spend', label: '站外广告费用', reason: '网站业务库没有站外投放费用，无法计算获客成本或广告投资回报。' },
  { id: 'storefront_traffic', label: '前台曝光、访客与无结果搜索', reason: '未接入曝光、访客 UV 和无结果搜索流量，本页漏斗从网站询价开始。' },
];

const count = (id: string, label: string): MetricSpec => ({ id, label, unit: 'count' });
const perDay = (id: string, label: string): MetricSpec => ({ id, label, unit: 'count_per_day' });
const money = (id: string, label: string): MetricSpec => ({ id, label, unit: 'cny_cents' });
const rate = (id: string, label: string): MetricSpec => ({ id, label, unit: 'percent' });
const duration = (id: string, label: string): MetricSpec => ({ id, label, unit: 'days' });
const hourMilliseconds = 3_600_000;
const missingPseudonyms = '暂无法生成匿名标签，相关明细未显示。';
const pseudonymsUnavailable = () => !process.env.AUTH_SECRET?.trim();
const knownPromotionChannels = ['regular', 'promoted', 'unknown'] as const;
const confirmed = (commerce: Commerce) => commerce.orders.filter(
  (row): row is BoardOrder & { confirmed: NonNullable<BoardOrder['confirmed']> } => row.confirmed !== null);
const booked = (commerce: Commerce, window: Window) => confirmed(commerce).filter(row => inside(row.confirmed.at, window));

function marketingFacts(data: MarketingData, commerce: Commerce) {
  const buyers = new Map(data.customers.map(row => [row.id, row.createdAt.getTime()]));
  const orders = confirmed(commerce).sort((a, b) => a.confirmed.at - b.confirmed.at || a.id.localeCompare(b.id));
  const byCustomer = Map.groupBy(orders.filter(row => row.customerId && buyers.has(row.customerId)), row => row.customerId!);
  const byGroup = Map.groupBy(orders.filter(row => row.pointsGroupId), row => row.pointsGroupId!);
  const byInquiry = Map.groupBy(commerce.orders.filter(row => row.inquiryId), row => row.inquiryId!);
  const redemptions = Map.groupBy(data.grants.filter(row => row.redeemedOrderId && row.redeemedAt), row => row.redeemedOrderId!);
  function promotionChannel(order: typeof orders[number], cutoff: number) {
    if (order.confirmed.promo || redemptions.get(order.id)?.some(row => row.redeemedAt!.getTime() < cutoff)) return 'promoted';
    return order.confirmed.discountEvidence ? 'regular' : 'unknown';
  }
  function isNewBuyer(order: BoardOrder, window: Window) {
    const at = order.customerId ? byCustomer.get(order.customerId)?.[0]?.confirmed.at : null;
    return at == null ? null : inside(at, window);
  }
  const offers = (inquiry: BoardInquiry, end: number) => inquiry.quotes.filter(row => row.sentAt && row.sentAt.getTime() < end && row.subtotal > 0);
  return { buyers, byCustomer, byGroup, byInquiry, redemptions, promotionChannel, isNewBuyer, offers };
}
type MarketingFacts = ReturnType<typeof marketingFacts>;

const slaBands = [
  '不足 2 小时', '2 至不足 8 小时', '8 至 24 小时', '超过 24 小时',
];
const bandIndex = (elapsed: number) => elapsed < 0 ? -1 : elapsed < 2 ? 0 : elapsed < 8 ? 1 : elapsed <= 24 ? 2 : 3;
const funnelSpecs: MetricSpec[] = [
  count('inquiries', '询价'), count('quoted', '收到有效报价'), count('converted', '报价后转单'), count('confirmed', '已核实商家接单'),
  rate('quote_rate', '有效报价率'), rate('quote_to_order', '报价转单率'), rate('end_to_end', '端到端成单率'),
  count('regular', '常态成单'), count('promoted', '促销或券成单'), { ...count('unknown', '营销来源待核对'), chart: false },
  count('expired', '报价过期'), ...QUOTE_DECLINE_REASONS.map(reason => count(reason.code, reason.label)),
];

function funnelData(commerce: Commerce, facts: MarketingFacts, window: Window) {
  const inquiries = commerce.inquiries.filter(row => inside(row.createdAt.getTime(), window));
  const records = inquiries.map(row => {
    const offers = facts.offers(row, window.end).filter(offer => offer.sentAt!.getTime() >= row.createdAt.getTime());
    const first = offers[0];
    const latest = offers.at(-1);
    const sentAt = first?.sentAt?.getTime() ?? null;
    const linked = (facts.byInquiry.get(row.id) ?? []).filter(order =>
      sentAt !== null && order.createdAt.getTime() >= sentAt && order.createdAt.getTime() < window.end);
    const accepted = linked.flatMap(order => order.confirmed && order.confirmed.at < window.end ? [{ ...order, confirmed: order.confirmed }] : []);
    const decline = latest?.declinedAt && latest.declinedAt.getTime() < window.end && isQuoteDeclineReasonCode(latest.declineReasonCode)
      ? latest.declineReasonCode : null;
    const expired = latest?.validUntil != null && latest.validUntil.getTime() < window.end && latest.status !== 'accepted';
    return { id: row.id, sentAt, elapsed: sentAt === null ? null : (sentAt - row.createdAt.getTime()) / hourMilliseconds,
      linked: linked.length > 0, accepted, reason: accepted.length || linked.length ? null : decline ?? (expired ? 'expired' : null) };
  });
  const quoted = records.filter(row => row.sentAt !== null);
  const converted = records.filter(row => row.linked);
  const complete = records.filter(row => row.accepted.length);
  const orders = records.flatMap(row => row.accepted);
  return { records, readings: {
    inquiries: inquiries.length, quoted: quoted.length, converted: converted.length, confirmed: complete.length,
    quote_rate: percent(quoted.length, inquiries.length), quote_to_order: percent(converted.length, quoted.length),
    end_to_end: percent(complete.length, inquiries.length),
    ...Object.fromEntries(knownPromotionChannels.map(channel => [channel, orders.filter(order => facts.promotionChannel(order, window.end) === channel).length])),
    ...Object.fromEntries(['expired', ...QUOTE_DECLINE_REASONS.map(reason => reason.code)].map(reason =>
      [reason, records.filter(row => row.reason === reason).length])),
  } };
}

function funnelModule(commerce: Commerce, facts: MarketingFacts, windows: BoardWindows) {
  const { records } = funnelData(commerce, facts, windows.current);
  const bands = slaBands.map((band, index) => {
    const matching = records.filter(row => row.elapsed !== null && bandIndex(row.elapsed) === index);
    const complete = matching.filter(row => row.accepted.length);
    return detailRow([band, matching.length, complete.length, percent(complete.length, matching.length)]);
  });
  return boardModule('mkt_funnel_sla', '全链路转化与响应时效', funnelSpecs, windows, window => funnelData(commerce, facts, window).readings, {
    columns: [{ id: 'item', label: '分组或询价' }, count('offers', '有效报价'), count('orders', '成单'), rate('rate', '报价后成单率')],
    rows: [...bands, ...records.filter(row => row.sentAt !== null).sort((a, b) => b.sentAt! - a.sentAt!).map(row => {
      const subject = safeSubject('inquiry', row.id);
      return detailRow([subject?.subjectId ?? '询价单号未展示', 1, Number(Boolean(row.accepted.length)), null], subject);
    })],
  }, ['以区间内新询价为起点，跟踪截至区间末首次已发且有金额的有效报价、所连订单和已接单状态。',
    '成单率按询价去重，常态和活动成单按关联订单计数。掉单只使用报价过期或网站记录的标准拒绝原因，缺货、货期或规格的自由描述未参与统计。']);
}

const cohortSpecs = [count('new_customers', '新增客户'), duration('first_order_days', '注册至首单'), money('new_revenue', '新客营收'),
  money('old_revenue', '老客营收'), rate('old_revenue_share', '老客营收占比'), money('aov', '客单价'),
  rate('repeat_quarter', '近 3 个月复购率'), rate('repeat_half', '近 6 个月复购率'), rate('repeat_year', '近 12 个月复购率'),
  duration('repeat_interval', '复购间隔'), money('annual_value', '近 12 个月每客金额')];

function monthsBefore(end: number, count: number) {
  const current = new Date(startOfDay(end - 1) + 8 * hourMilliseconds);
  const month = current.getUTCMonth() - count;
  const days = new Date(Date.UTC(current.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return Date.UTC(current.getUTCFullYear(), month, Math.min(current.getUTCDate(), days)) - 8 * hourMilliseconds;
}
function repeatCohort(facts: MarketingFacts, window: Window) {
  const eligible = [...facts.byCustomer.values()].map(rows => rows.filter(row => inside(row.confirmed.at, window))).filter(rows => rows.length);
  return { rate: percent(eligible.filter(rows => rows.length >= 2).length, eligible.length), eligible };
}
function annualCustomerValue(facts: MarketingFacts, finance: FinanceFacts, end: number) {
  const start = monthsBefore(end, 12);
  const recognized = finance.signed.filter(row => inside(row.at, { start, end }));
  const groups = Map.groupBy(recognized.filter(row => row.order.customerId && facts.buyers.has(row.order.customerId)),
    row => row.order.customerId!);
  const annual = [...groups.values()].map(rows => sumCents(rows.map(row => row.revenue)));
  const values = annual.filter(value => value !== null).sort((a, b) => a - b);
  return { values, complete: annual.length === values.length && recognized.every(row => row.order.customerId && facts.buyers.has(row.order.customerId)) };
}
function annualValueBands(facts: MarketingFacts, finance: FinanceFacts, end: number) {
  const annual = annualCustomerValue(facts, finance, end);
  const entries = annual.values;
  const lower = entries[Math.ceil(entries.length / 4) - 1];
  const upper = entries[entries.length - Math.ceil(entries.length / 4)];
  const bands = entries.length ? [
    { label: '年度价值 · 高档', values: entries.filter(value => value >= upper) },
    { label: '年度价值 · 中档', values: entries.filter(value => value < upper && value > lower) },
    { label: '年度价值 · 低档', values: entries.filter(value => value < upper && value <= lower) },
  ].map(band => detailRow([band.label, band.values.length, null, null, null, sumCents(band.values), null])) : [];
  return { bands, incomplete: !annual.complete };
}
function cohortsReading(commerce: Commerce, data: MarketingData, facts: MarketingFacts, finance: FinanceFacts, window: Window) {
  const orders = booked(commerce, window);
  const signed = finance.signed.filter(row => inside(row.at, window));
  const buyerFirst = (order: BoardOrder) => order.customerId ? facts.byCustomer.get(order.customerId)?.[0]?.id : undefined;
  const oldRevenue = sumCents(signed.filter(row => buyerFirst(row.order) !== undefined && buyerFirst(row.order) !== row.order.id).map(row => row.revenue));
  const newRevenue = sumCents(signed.filter(row => buyerFirst(row.order) === row.order.id).map(row => row.revenue));
  const known = signed.every(row => buyerFirst(row.order) !== undefined);
  const recognized = sumCents(signed.map(row => row.revenue));
  const amount = sumCents(orders.map(row => row.confirmed.face));
  const period = (months: number) => repeatCohort(facts, { start: monthsBefore(window.end, months), end: window.end });
  const year = period(12);
  const annual = annualCustomerValue(facts, finance, window.end);
  const annualTotal = sumCents(annual.values);
  const intervals = [...facts.byCustomer.values()].flatMap(rows =>
    rows.flatMap((row, index) => index && inside(row.confirmed.at, window) ? [(row.confirmed.at - rows[index - 1].confirmed.at) / dayMilliseconds] : []));
  const conversions = [...facts.byCustomer].flatMap(([id, rows]) => {
    const first = rows[0].confirmed.at;
    const registered = facts.buyers.get(id)!;
    return first >= registered && inside(first, window) ? [(first - registered) / dayMilliseconds] : [];
  });
  return {
    new_customers: data.customers.filter(row => inside(row.createdAt.getTime(), window)).length, first_order_days: average(conversions),
    new_revenue: known ? newRevenue : null, old_revenue: known ? oldRevenue : null, old_revenue_share: known ? percent(oldRevenue, recognized) : null,
    aov: amount !== null && orders.length ? Math.round(amount / orders.length) : null,
    repeat_quarter: period(3).rate, repeat_half: period(6).rate, repeat_year: year.rate, repeat_interval: average(intervals),
    annual_value: annual.complete && annualTotal !== null && annual.values.length ? Math.round(annualTotal / annual.values.length) : null,
  };
}

function dormantGroups(facts: MarketingFacts, windows: BoardWindows) {
  const end = windows.current.end;
  const annualStart = monthsBefore(end, 12);
  const history = [...facts.byGroup].flatMap(([id, orders]) => {
    const visible = orders.filter(row => row.confirmed.at < end);
    if (visible.length < 3) return [];
    const last = visible.at(-1)!.confirmed.at;
    const span = (last - visible[0].confirmed.at) / (visible.length - 1);
    const value = sumCents(visible.map(row => row.confirmed.face));
    const annual = sumCents(visible.filter(row => row.confirmed.at >= annualStart).map(row => row.confirmed.face));
    return span > 0 && value !== null && annual !== null && value > 0
      ? [{ id, count: visible.length, gap: (end - last) / dayMilliseconds, meanInterval: span / dayMilliseconds, annual, value }] : [];
  }).sort((a, b) => b.value - a.value || b.count - a.count || a.id.localeCompare(b.id));
  const minimum = history[Math.ceil(history.length / 4) - 1]?.value;
  return history.filter(row => row.value >= minimum && row.gap > row.meanInterval * 1.5).flatMap(row => {
    const label = opaqueLabel('research-group', row.id);
    return label ? [detailRow(['课题组 ' + label, null, row.count, Number(row.meanInterval.toFixed(2)), Number(row.gap.toFixed(2)), row.annual, row.value])] : [];
  });
}

function cohortModule(commerce: Commerce, data: MarketingData, facts: MarketingFacts, finance: FinanceFacts, windows: BoardWindows) {
  const dormant = dormantGroups(facts, windows);
  const annual = annualValueBands(facts, finance, windows.current.end);
  return boardModule('mkt_cohort_rfm', '客户增长与课题组留存', cohortSpecs, windows, window => cohortsReading(commerce, data, facts, finance, window), {
    columns: [{ id: 'group', label: '价值分层或匿名课题组' }, count('buyers', '客户数'), count('orders', '历史成单'), duration('interval', '平均复购间隔'),
      duration('days_inactive', '距上次下单'), money('annual_value', '近一年金额'), money('lifetime_value', '累计金额')],
    rows: [...annual.bands, ...dormant],
  }, ['新增客户和复购按注册与成单统计。营收按客户签收入账，订单为客户首单时归新客。复购率为对应滚动月数内下过至少两单的客户占有成单客户的比例。',
    '年度价值按近 12 个月每名客户累计签收营收计算，以可核验金额的四分位数分层。分层只展示汇总，课题组行另显示成单额。',
    '仅使用订单保存的课题组积分关联。至少三单且累计金额进入这些组的前四分之一，距上单超过自身平均间隔 1.5 倍时列在表里。',
    ...(annual.incomplete ? ['有已签收订单缺客户关联或原接单金额，完整每客值留空；分层只统计可核验客户。'] : []),
    '匿名课题组使用站点密钥生成标签。缺少历史客户关联或组关联的订单不会凭名称补齐。',
    ...(pseudonymsUnavailable() ? [missingPseudonyms] : [])]);
}

const promoSpecs = [
  count('orders', '可归因活动或券成单'), perDay('daily_inquiries', '区间日均询价'), perDay('daily_orders', '区间日均成单'),
  money('aov', '活动单客单价'), money('discounts', '活动单折扣与券让利'), rate('margin', '活动单可核验毛利率'),
  rate('new_share', '活动单新客占比'), count('new_coupon_orders', '新客券成单'), count('existing_coupon_orders', '老客券成单'),
  { ...count('incremental_expansion', '券带来的增量成单'), chart: false },
];
function promotionalOrders(commerce: Commerce, facts: MarketingFacts, window: Window) {
  return booked(commerce, window).filter(order => facts.promotionChannel(order, window.end) === 'promoted');
}
function daysIn(window: Window) {
  return (startOfDay(window.end - 1) - startOfDay(window.start)) / dayMilliseconds + 1;
}
function promoReading(commerce: Commerce, facts: MarketingFacts, finance: FinanceFacts, window: Window) {
  const orders = promotionalOrders(commerce, facts, window);
  const amount = sumCents(orders.map(row => row.confirmed.face));
  const signed = finance.signed.filter(row => inside(row.at, window) && row.order.confirmed
    && facts.promotionChannel({ ...row.order, confirmed: row.order.confirmed }, window.end) === 'promoted');
  const revenue = sumCents(signed.map(row => row.revenue));
  const cost = sumCents(signed.map(row => finance.costForOrder(row.order, window.end).cents));
  const knownBuyers = orders.filter(order => facts.isNewBuyer(order, window) !== null);
  const newBuyers = knownBuyers.filter(order => facts.isNewBuyer(order, window));
  const couponOrders = orders.filter(row => row.confirmed.coupon
    || facts.redemptions.get(row.id)?.some(coupon => coupon.redeemedAt!.getTime() < window.end));
  return {
    orders: orders.length, daily_inquiries: average([commerce.inquiries.filter(row => inside(row.createdAt.getTime(), window)).length / daysIn(window)]),
    daily_orders: average([booked(commerce, window).length / daysIn(window)]),
    aov: amount !== null && orders.length ? Math.round(amount / orders.length) : null,
    discounts: sumCents(orders.map(row => sumCents([row.confirmed.lineDiscount, row.confirmed.orderDiscount]))),
    margin: percent(revenue === null || cost === null ? null : revenue - cost, revenue),
    new_share: knownBuyers.length === orders.length ? percent(newBuyers.length, orders.length) : null,
    new_coupon_orders: couponOrders.some(row => facts.isNewBuyer(row, window) === null) ? null : couponOrders.filter(row => facts.isNewBuyer(row, window)).length,
    existing_coupon_orders: couponOrders.some(row => facts.isNewBuyer(row, window) === null) ? null : couponOrders.filter(row => facts.isNewBuyer(row, window) === false).length,
    incremental_expansion: null,
  };
}
const published = (status: string) => status === 'active' || status === 'ended';
function promotionModule(commerce: Commerce, data: MarketingData, facts: MarketingFacts, finance: FinanceFacts, windows: BoardWindows) {
  const estimates = (window: Window) => {
    const orders = booked(commerce, window);
    const bookValue = sumCents(orders.map(row => row.confirmed.face));
    const signed = finance.signed.filter(row => inside(row.at, window));
    const revenue = sumCents(signed.map(row => row.revenue));
    const cost = sumCents(signed.map(row => finance.costForOrder(row.order, window.end).cents));
    const newKnown = orders.every(order => facts.isNewBuyer(order, window) !== null);
    return [
      average([commerce.inquiries.filter(row => inside(row.createdAt.getTime(), window)).length / daysIn(window)]),
      average([orders.length / daysIn(window)]),
      orders.length && bookValue !== null ? Math.round(bookValue / orders.length) : null,
      sumCents(orders.map(row => sumCents([row.confirmed.orderDiscount, row.confirmed.lineDiscount]))),
      percent(revenue === null || cost === null ? null : revenue - cost, revenue),
      newKnown ? percent(orders.filter(row => facts.isNewBuyer(row, window)).length, orders.length) : null,
    ];
  };
  const campaigns = data.campaigns.filter(row => published(row.status));
  const activeIn = (window: Window) => campaigns.some(row => row.startsAt.getTime() < window.end && row.endsAt.getTime() > window.start);
  const rows = campaigns.flatMap(row => {
    const start = row.startsAt.getTime();
    const end = Math.min(row.endsAt.getTime(), windows.current.end);
    const covered = start < end && start < windows.current.end && end > windows.current.start;
    if (!covered) return [];
    const label = opaqueLabel('promotion', row.id);
    if (!label) return [];
    const activity = { start: Math.max(start, windows.current.start), end };
    const elapsed = activity.end - activity.start;
    const before = { start: start - elapsed, end: start };
    const after = { start: row.endsAt.getTime(), end: row.endsAt.getTime() + elapsed };
    const beforeRead = elapsed <= 365 * dayMilliseconds && !activeIn(before) ? estimates(before) : Array<null>(6).fill(null);
    const afterRead = after.end <= windows.asOf && !activeIn(after) ? estimates(after) : Array<null>(6).fill(null);
    return [
      detailRow(['活动 ' + label, '活动期', ...estimates(activity)]),
      detailRow(['活动 ' + label, '活动前等长区间', ...beforeRead]),
      detailRow(['活动 ' + label, '活动后等长区间', ...afterRead]),
    ];
  });
  return boardModule('mkt_promo_roi', '促销与优惠券复盘', promoSpecs, windows,
    window => promoReading(commerce, facts, finance, window), {
      columns: [{ id: 'promotion', label: '活动标识' }, { id: 'phase', label: '比较区间' }, perDay('inquiries', '日均询价'), perDay('orders', '日均成单'),
        money('aov', '客单价'), money('discounts', '总让利'), rate('margin', '毛利率'), rate('new_share', '新客成单占比')],
      rows,
    }, ['活动期与前后等长常态期比较全站询价和成单。其他活动重叠或后期还未结束时，常态基准留空。',
      '活动复盘使用现有排期版本。实际成交由订单价格快照或核销关联识别，毛利按有签收凭据的订单和同单成本计算。活动期对照不能证明券的因果增量。',
      '新客券与老客券分别计数。已确认买家历史不全、采购成本未齐或让利字段缺失时，对应指标留空。',
      ...(pseudonymsUnavailable() ? [missingPseudonyms] : [])]);
}

const discountLayers = [
  rate('personal', '客户专属'), rate('tier', '客户等级'), rate('brand', '品牌默认'), rate('promotion', '促销特价'), rate('regular', '原价'),
];
const discountSpecs = [...discountLayers, rate('discount_depth', '平均折扣深度'), rate('margin', '可核验毛利率'),
  { ...money('unclassified_revenue', '定价归属待核对'), chart: false }];
function discountReading(finance: FinanceFacts, window: Window) {
  const signed = finance.signed.filter(row => inside(row.at, window));
  const lines = signed.flatMap(row => row.order.confirmed?.lines ?? []);
  const realRevenue = sumCents(signed.map(row => row.revenue));
  const base = sumCents(lines.map(line => line.pricing.baseline === null ? null : line.pricing.baseline * line.quantity));
  const cut = sumCents(lines.map(line => line.pricing.unitDiscount === null ? null : line.pricing.unitDiscount * line.quantity));
  const cost = sumCents(signed.map(row => finance.costForOrder(row.order, window.end).cents));
  const allocated = signed.map(row => {
    const items = row.order.confirmed?.lines ?? [];
    const layers = new Set(items.map(line => line.pricing.layer));
    if (row.revenue === null || !items.length) return null;
    if (layers.size === 1) return [{ layer: items[0].pricing.layer, amount: row.revenue }];
    const subtotal = sumCents(items.map(line => line.gross));
    if (subtotal === null || subtotal > row.revenue) return null;
    return [...items.map(line => ({ layer: line.pricing.layer, amount: line.gross })),
      { layer: 'unknown', amount: row.revenue - subtotal }];
  });
  const complete = allocated.every(row => row !== null);
  const splits = allocated.flatMap(row => row ?? []);
  return {
    ...Object.fromEntries(discountLayers.map(layer => [layer.id, complete
      ? percent(sumCents(splits.filter(line => line.layer === layer.id).map(line => line.amount)), realRevenue) : null])),
    discount_depth: complete ? percent(cut, base) : null,
    margin: percent(cost === null || realRevenue === null ? null : realRevenue - cost, realRevenue),
    unclassified_revenue: complete ? sumCents(splits.filter(line => line.layer === 'unknown').map(line => line.amount)) : null,
  };
}

function discountModule(catalog: Catalog, finance: FinanceFacts, windows: BoardWindows) {
  const signed = finance.signed.filter(row => inside(row.at, windows.current));
  const brands = Map.groupBy(signed.flatMap(row => row.order.confirmed?.lines ?? []), line => catalog.get(line.productId ?? '')?.brand ?? '目录品牌待核对');
  const table = [...brands].map(([brand, lines]) => {
    const amount = sumCents(lines.map(line => line.gross));
    const base = sumCents(lines.map(line => line.pricing.baseline === null ? null : line.pricing.baseline * line.quantity));
    const discount = sumCents(lines.map(line => line.pricing.unitDiscount === null ? null : line.pricing.unitDiscount * line.quantity));
    return detailRow([brand, amount, ...discountLayers.map(layer => percent(sumCents(lines.filter(line => line.pricing.layer === layer.id).map(line => line.gross)), amount)),
      percent(discount, base)]);
  }).sort((a, b) => Number(b.cells[1] ?? -1) - Number(a.cells[1] ?? -1));
  return boardModule('mkt_discount_mix', '三层折扣结构', discountSpecs, windows, window => discountReading(finance, window), {
    columns: [{ id: 'brand', label: '品牌' }, money('amount', '商品成交金额'), ...discountLayers, rate('depth', '折扣深度')], rows: table,
  }, ['档位来自同版定价快照，营收按实际签收归期。多档订单的让利如没有行级分摊，无法准确分给各档；表内商品行金额仍可核验。',
    '原价、规格价和可识别折扣按快照记载归档。缺版本或无法从旧快照区分折扣层的成交额单列待核对。',
    '采购成本按同单可核验凭据计算。历史价格和销量仅反映相关变化，无法单独识别价格弹性。']);
}

function growth(commerce: Commerce, catalog: Catalog, window: Window, dimension: 'brand' | 'category') {
  const rows = booked(commerce, window).flatMap(order => order.confirmed.lines.map(line => ({ line, order: order.id })));
  const groups = Map.groupBy(rows, row => catalog.get(row.line.productId ?? '')?.[dimension] ?? '目录归属待核对');
  return new Map([...groups].map(([label, values]) => [label, {
    amount: sumCents(values.map(row => row.line.gross)), orders: new Set(values.map(row => row.order)),
  }]));
}
export function gapRows(commerce: Commerce, data: MarketingData, window: Window) {
  const inScope = new Set(commerce.inquiries.filter(row => inside(row.createdAt.getTime(), window)).map(row => row.id));
  const groups = Map.groupBy(data.gaps.filter(row => inScope.has(row.inquiryId)), row => row.key);
  return [...groups].flatMap(([key, rows]) => {
    const inquiryCount = new Set(rows.map(row => row.inquiryId)).size;
    if (inquiryCount < 2) return [];
    const quotes = rows.map(row => data.offerRows.get(row.id)?.find(offer => (offer.quote.sentAt?.getTime() ?? Infinity) < window.end));
    const estimated = sumCents(quotes.map(row => decimalCents(row?.lineTotal)));
    const subject = rows.map(row => safeSubject('inquiry', row.inquiryId)).find(Boolean);
    const brand = rows[0].brand;
    return [{ key, label: rows[0].label, inquiryCount, estimated, subject, brand }];
  }).sort((a, b) => b.inquiryCount - a.inquiryCount || (b.estimated ?? -1) - (a.estimated ?? -1) || a.key.localeCompare(b.key));
}

function gapModule(commerce: Commerce, data: MarketingData, catalog: Catalog, windows: BoardWindows) {
  const dimensions = ['brand', 'category'] as const;
  const listRows = dimensions.flatMap(dimension => {
    const analysis = growth(commerce, catalog, windows.current, dimension);
    const prev = windows.previous && growth(commerce, catalog, windows.previous, dimension);
    const yearAgo = windows.yearAgo && growth(commerce, catalog, windows.yearAgo, dimension);
    const ranked = [...analysis].map(([label, row]) => {
      const previous = prev?.get(label);
      const year = yearAgo?.get(label);
      const previousChange = prev ? change(row.amount, previous ? previous.amount : 0) : null;
      const yearChange = yearAgo ? change(row.amount, year ? year.amount : 0) : null;
      return { label, ...row, previousChange, yearChange };
    });
    const type = dimension === 'brand' ? '品牌' : '品类';
    const rankBy = (key: 'amount' | 'previousChange' | 'yearChange', description: string) => [...ranked]
      .filter(row => row[key] !== null && (key === 'amount' || row[key]! > 0))
      .sort((a, b) => b[key]! - a[key]! || a.label.localeCompare(b.label)).slice(0, 3)
      .map(row => detailRow([type + ' · ' + description, row.label, row.orders.size, row.amount, row.previousChange, row.yearChange]));
    return [...rankBy('amount', '成交额'), ...rankBy('previousChange', '环比增速'), ...rankBy('yearChange', '同比增速')];
  });
  const gaps = gapRows(commerce, data, windows.current);
  return boardModule('mkt_brand_gap', '品牌品类增长与目录缺口', [
    count('brands', '已核验有成单的品牌组'), count('categories', '已核验有成单的品类组'), count('gaps', '重复未录入需求'),
    money('gap_estimate', '缺口已报价估单额'),
  ], windows, window => {
    const rows = gapRows(commerce, data, window);
    return {
      brands: [...growth(commerce, catalog, window, 'brand').keys()].filter(label => label !== '目录归属待核对').length,
      categories: [...growth(commerce, catalog, window, 'category').keys()].filter(label => label !== '目录归属待核对').length,
      gaps: rows.length, gap_estimate: sumCents(rows.map(row => row.estimated)),
    };
  }, {
    columns: [{ id: 'dimension', label: '项目' }, { id: 'label', label: '目录分类或匿名需求' }, count('occurrences', '成单或询价次数'),
      money('amount', '成交或已报价估单额'), rate('previous_change', '环比'), rate('year_change', '同比')],
    rows: [...listRows, ...gaps.flatMap(row => row.label ? [detailRow(['未录入需求', (row.brand ? row.brand + ' · ' : '') + '商品需求 ' + row.label,
      row.inquiryCount, row.estimated, null, null], row.subject)] : [])],
  }, ['品牌和品类按当前可核验目录关系分组。表中分别列成交额、正向环比增速和正向同比增速前三组。',
    '缺口须在两张以上不同询价单重复出现，并且现有商品与规格目录均无对应货号。品牌仅在匹配公共目录时展示；客户录入的货号、品名和联系信息均以同一匿名标签归组。',
    '估单额仅用此前已实际发出的可用报价；同组有未报价明细时留空。样本范围内没有可靠报价的缺口只统计频次。',
    ...(pseudonymsUnavailable() ? [missingPseudonyms] : [])]);
}

export function marketingAnalytics(commerce: Commerce, data: MarketingData, catalog: Catalog, finance: FinanceFacts, windows: BoardWindows) {
  const facts = marketingFacts(data, commerce);
  return [
    funnelModule(commerce, facts, windows), cohortModule(commerce, data, facts, finance, windows),
    promotionModule(commerce, data, facts, finance, windows), discountModule(catalog, finance, windows),
    gapModule(commerce, data, catalog, windows),
  ];
}

export function marketingDaily(commerce: Commerce, data: MarketingData, finance: FinanceFacts, now: Date) {
  const time = now.getTime();
  const today = startOfDay(time);
  const horizon = today + 8 * dayMilliseconds;
  const active = data.campaigns.filter(row => row.status === 'active' && row.startsAt <= now && row.endsAt > now);
  const upcoming = data.campaigns.filter(row => row.status === 'active' && inside(row.startsAt.getTime(), { start: time + 1, end: horizon }));
  const expiring = active.filter(row => row.endsAt.getTime() < horizon);
  const ended = data.campaigns.filter(row => published(row.status) && inside(row.endsAt.getTime(), { start: today - 6 * dayMilliseconds, end: time + 1 }));
  const activeCoupons = new Map(data.coupons.map(row => [row.id, row]));
  const expiresWithin = (row: MarketingData['grants'][number]) => {
    if (row.status !== 'active' || !['approved', 'auto'].includes(row.issueApprovalStatus)
      || !['approved', 'auto'].includes(activeCoupons.get(row.couponId)?.approvalStatus ?? '')) return false;
    const end = Math.min(row.expiresAt?.getTime() ?? Infinity, activeCoupons.get(row.couponId)?.validUntil?.getTime() ?? Infinity);
    return inside(end, { start: time + 1, end: horizon });
  };
  const redeemed = data.grants.filter(row => row.redeemedOrderId && inside(row.redeemedAt?.getTime() ?? null, { start: today, end: time + 1 }));
  const expiringCoupons = data.grants.filter(expiresWithin);
  const pendingCoupons = data.grants.filter(row => row.issueApprovalStatus === 'pending').length
    + data.coupons.filter(row => row.approvalStatus === 'pending').length;
  const couponMismatches = data.grants.filter(row => row.status === 'used' && (!row.redeemedOrderId || !row.redeemedAt));
  const intent = commerce.inquiries.filter(row => !row.archivedAt && row.status === 'pending_quote'
    && row.intent && !row.quotes.some(quote => quote.sentAt && quote.subtotal > 0));
  const deadline = time - PENDING_SLA_HOURS * hourMilliseconds;
  const overdue = commerce.inquiries.filter(row => !row.archivedAt && row.status === 'pending_quote' && row.createdAt.getTime() < deadline);
  const unresolved = commerce.inquiries.filter(row => !row.archivedAt && row.status === 'pending_quote' && row.hasUnresolvedPricing);
  const currentOrders = booked(commerce, { start: today, end: time + 1 });
  const markedFloor = currentOrders.filter(order => order.confirmed.lines.some(line => line.pricing.floor));
  const loss = currentOrders.filter(order => {
    const cost = finance.costForOrder(order, time + 1).cents;
    return cost !== null && order.confirmed.face !== null && order.confirmed.face < cost;
  });
  const activeCampaignRows = [...active.map(row => ({ row, status: '进行中' })), ...upcoming.map(row => ({ row, status: '即将开始' })),
    ...ended.map(row => ({ row, status: '近期结束' }))].slice(0, 40);
  const scenario = { start: today - 29 * dayMilliseconds, end: time + 1 };
  const funnel = funnelData(commerce, marketingFacts(data, commerce), scenario).readings;
  const pricingCards = [
    ...unresolved.slice(0, cardLimit).map(row => card('pricing', '询价仍有价格待核对',
      '这笔询价有未解决的价格，报价流程需要有效依据。', '请核对客户专属、等级与品牌默认折扣及最低价要求。', safeSubject('inquiry', row.id))),
    ...markedFloor.slice(0, cardLimit).map(row => card('pricing', '成单价格触发最低价保护',
      '该订单定价快照记录了最低价保护。', '请对照适用折扣和最低成交价，确认是否调整规则。', safeSubject('order', row.id))),
  ].slice(0, cardLimit);
  const metrics = [
    metric('coupon_redeemed_today', '今日已核销', 'count', redeemed.length),
    metric('coupon_expires_soon', '未来七日将过期', 'count', expiringCoupons.length),
    metric('coupon_waiting_approval', '待二次审批', 'count', pendingCoupons),
    metric('coupon_claimed', '客户自助领取', 'count', null),
  ];
  const alert = [
    ...loss.slice(0, cardLimit).map(row => card('finance', '已成单价低于对应采购成本',
      '这张订单的接单金额低于有凭据的采购成本。', '请核对成本、折扣与供应商运费是否都已正确登记。', safeSubject('order', row.id))),
    ...overdue.slice(0, cardLimit).map(row => card('inquiry', '询价超过报价处理时限',
      '这笔询价已超过网站规定的待处理时间。', '请查看还缺哪项价格或供货条件。', safeSubject('inquiry', row.id))),
    ...(couponMismatches.length ? [card('marketing', '存在优惠券核销记录待核对', '有券显示已用，缺关联订单或核销时间。',
      '请对照原订单与优惠券核销记录。')] : []),
    ...(pendingCoupons ? [card('marketing', '有优惠券待二次审批', '本次待发券包含需人工确认的优惠券模板或实例。',
      '请查看券适用范围、让利金额和审批状态。')] : []),
  ].slice(0, cardLimit);
  const sections: Section[] = [
    { id: 'mkt_attention', label: '营销待拍板与异常', metrics: [
      metric('promotion_drafts', '促销草稿', 'count', data.campaigns.filter(row => row.status === 'draft').length),
      metric('coupon_review', '核销记录不完整', 'count', couponMismatches.length),
      metric('negative_margin_orders', '有凭据的负毛利订单', 'count', loss.length),
    ], cards: alert },
    { id: 'mkt_schedule', label: '促销排期和成效', metrics: [
      metric('active_campaigns', '活动进行中', 'count', active.length), metric('upcoming_campaigns', '未来七日开始', 'count', upcoming.length),
      metric('expiring_campaigns', '未来七日结束', 'count', expiring.length), metric('recent_campaigns', '近七日已结束', 'count', ended.length),
    ], cards: [], details: {
      columns: [{ id: 'status', label: '排期状态' }, { id: 'starts', label: '开始日期' }, { id: 'ends', label: '结束日期' },
        count('orders', '近三十天关联成单'), money('amount', '近三十天关联成单额')],
      rows: activeCampaignRows.map(({ row, status }) => {
        const matches = booked(commerce, scenario).filter(order => order.confirmed.lines.some(line => line.pricing.promotionId === row.id));
        return detailRow([status, dateKey(row.startsAt.getTime()), dateKey(row.endsAt.getTime()), matches.length, sumCents(matches.map(order => order.confirmed.face))]);
      }),
    } },
    { id: 'mkt_coupons', label: '优惠券发放与核销', metrics: [
      metric('issued_today', '今日发放或批准', 'count', data.grants.filter(row => {
        const at = row.issueApprovalStatus === 'approved' ? row.approvedAt : row.issueApprovalStatus === 'auto' ? row.createdAt : null;
        return inside(at?.getTime() ?? null, { start: today, end: time + 1 });
      }).length), ...metrics,
    ], cards: alert.filter(row => row.domain === 'marketing') },
    { id: 'mkt_pricing_health', label: '三层折扣生效情况', metrics: [
      metric('unresolved_prices', '询价价格待核对', 'count', unresolved.length),
      metric('floor_orders', '今日触发最低价保护', 'count', markedFloor.length),
      metric('pricing_versions_unknown', '今日定价归属待核对', 'count', currentOrders.filter(order =>
        !order.confirmed.lines.length || order.confirmed.lines.some(line => line.pricing.policyUnknown)).length),
    ], cards: pricingCards },
    { id: 'mkt_quick_funnel', label: '近三十天快捷转化漏斗', metrics: [
      ...funnelSpecs.slice(0, 7).map(row => metric(row.id, row.label, row.unit, funnel[row.id as keyof typeof funnel] ?? null)),
      metric('high_intent', '未报价的客户确认意向', 'count', intent.length),
    ], cards: intent.slice(0, cardLimit).map(row => card('inquiry', '客户已确认意向，尚未见有效报价',
      '询价记录有客户的确认意向，尚无已发出的有效报价。', '请查看缺少的价格、规格或交期，并跟进报价。', safeSubject('inquiry', row.id))) },
  ];
  const highlights = [
    card('marketing', '促销活动排期', '已有 ' + active.length + ' 项活动生效，未来七日有 ' + upcoming.length + ' 项开始、' + expiring.length + ' 项结束。',
      '请在营销页核对活动时间和已记录的成单。'),
    card('marketing', '优惠券核销与过期', '今日核销 ' + redeemed.length + ' 张，未来七天有 ' + expiringCoupons.length + ' 张将到期。',
      '请核对异常核销和到期券的适用范围。'),
    ...(pricingCards.length ? pricingCards.slice(0, 2) : []),
    ...sections[4].cards.slice(0, 2),
  ];
  return { sections, alert, highlights };
}
