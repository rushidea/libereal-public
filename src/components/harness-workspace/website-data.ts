import { displayedOrderStatus, isOrderStatus, ORDER_STATUS_LABELS } from '@/lib/order-domain';
import {
  emptyWorkspace, type AgingBucket, type BusinessAnalytics, type BusinessOrder,
  type FinanceAttention, type MarketingPromotion, type OrderList, type Resource,
  type TrendPoint, type WorkspaceData,
} from './contracts';

type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : {};
const number = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
const count = (value: unknown): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value : null;
const date = (value: unknown): string | null => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;

export function parseAnalytics(value: unknown): BusinessAnalytics {
  const data = object(value);
  const generatedAt = date(data.generatedAt);
  if (!generatedAt || !data.kpi || !data.todo) throw new Error('Invalid analytics response');
  const kpi = object(data.kpi), todo = object(data.todo), insights = object(data.insights), receivable = object(data.receivable);
  const revenue30d: TrendPoint[] | null = Array.isArray(insights.revenue30d)
    ? insights.revenue30d.map((value) => {
      const row = object(value), amount = number(row.revenue);
      if (!date(row.date) || !text(row.label) || amount === null) throw new Error('Invalid revenue series');
      return { date: row.date as string, label: row.label as string, amount };
    }) : null;
  const aging: AgingBucket[] | null = Array.isArray(insights.receivableAging)
    ? insights.receivableAging.map((value) => {
      const row = object(value), amount = number(row.amount), quantity = count(row.count);
      if (!text(row.key) || !text(row.label) || amount === null || quantity === null) throw new Error('Invalid receivable series');
      return { key: row.key as string, label: row.label as string, amount, count: quantity };
    }) : null;
  const funnel = object(insights.inquiryFunnel);
  return {
    generatedAt, pendingInquiries: count(kpi.pendingInquiries), pendingOrders: count(kpi.pendingOrders),
    overdueInquiries: count(todo.overdueInquiries), overdueOrders: count(todo.overdueOrders),
    newCustomersMonth: count(kpi.newCustomersMonth), revenueToday: number(kpi.revenueToday),
    revenue30d, receivableAmount: number(receivable.totalAmount), receivableCount: count(receivable.count),
    receivableOverdueCount: count(receivable.overdueCount), aging,
    inquiryCounts: insights.inquiryFunnel ? {
      inquiries: count(funnel.inquiries), quoted: count(funnel.quoted), ordered: count(funnel.ordered),
    } : null,
  };
}

export function parseOrders(value: unknown): OrderList {
  const data = object(value);
  if (!Array.isArray(data.orders) || count(data.total) === null || count(data.pageSize) === null) throw new Error('Invalid order response');
  const rows: BusinessOrder[] = data.orders.map((value) => {
    const row = object(value);
    if (!text(row.id) || !text(row.status) || !date(row.createdAt)) throw new Error('Invalid order record');
    if (row.paidAt !== null && date(row.paidAt) === null) throw new Error('Missing or invalid payment observation');
    const status = displayedOrderStatus({
      status: row.status as string,
      paymentMethod: text(row.paymentMethod),
      paidAt: date(row.paidAt),
    });
    return {
      id: row.id as string, label: row.id as string,
      href: '/admin/orders?orderId=' + encodeURIComponent(row.id as string),
      customer: text(row.institution) ?? text(row.name) ?? '未提供客户名称',
      status, statusLabel: isOrderStatus(status) ? ORDER_STATUS_LABELS[status] : status,
      amount: number(row.total), createdAt: row.createdAt as string,
    };
  });
  return { rows, total: data.total as number, pageSize: data.pageSize as number };
}

export function parseFinance(value: unknown): FinanceAttention[] {
  const data = object(value);
  if (!Array.isArray(data.orders)) throw new Error('Invalid finance response');
  return data.orders.map((value) => {
    const row = object(value), attention = object(row.attention);
    if (!text(row.id) || count(attention.supplierDifferences) === null || count(attention.invoiceFollowups) === null) throw new Error('Invalid finance attention');
    return {
      id: row.id as string, label: row.id as string,
      href: '/admin/finance?orderId=' + encodeURIComponent(row.id as string),
      supplierDifferences: attention.supplierDifferences as number,
      invoiceFollowups: attention.invoiceFollowups as number,
    };
  });
}

export function parsePromotions(value: unknown): MarketingPromotion[] {
  const data = object(value);
  if (!Array.isArray(data.promotions)) throw new Error('Invalid promotions response');
  return data.promotions.map((value) => {
    const row = object(value);
    if (!text(row.id) || !text(row.name) || !text(row.status)) throw new Error('Invalid promotion');
    return {
      id: row.id as string, name: row.name as string, label: row.name as string,
      href: '/admin/promotions', status: row.status as string,
      startsAt: date(row.startsAt), endsAt: date(row.endsAt),
    };
  });
}

class AccessFailure extends Error {}

/** Read-only website adapter. No model keys, task submission, quote settlement,
 * approvals, financial writes, browser message persistence or arbitrary proxy. */
export async function loadWebsiteWorkspace(fetcher: typeof fetch, signal: AbortSignal): Promise<WorkspaceData> {
  const read = async (url: string): Promise<unknown> => {
    const response = await fetcher(url, { signal, cache: 'no-store', credentials: 'same-origin' });
    if (response.status === 401) throw new AccessFailure('登录已失效，请重新登录。');
    if (response.status === 403) throw new AccessFailure('当前账号没有查看权限，或需要完成身份验证。');
    if (!response.ok) throw new Error('读取失败，请稍后刷新。');
    return response.json();
  };
  const access = object(await read('/api/admin/access?view=current'));
  if (!Array.isArray(access.permissions) || !access.permissions.every((p) => typeof p === 'string')) throw new AccessFailure('无法确认当前账号的权限。');
  const permissions = access.permissions as string[];
  if (!permissions.includes('admin.access')) throw new AccessFailure('当前账号没有工作台访问权限。');
  async function resource<T>(permission: string, url: string, parse: (value: unknown) => T): Promise<Resource<T>> {
    if (!permissions.includes(permission)) return { state: 'unavailable', message: '当前账号没有查看这项业务的权限。' };
    try { return { state: 'ready', data: parse(await read(url)) }; }
    catch (error) {
      if (signal.aborted || error instanceof AccessFailure) throw error;
      return { state: 'error', message: '这项业务暂时无法读取，请刷新重试。' };
    }
  }
  const [analytics, orders, finance, promotions] = await Promise.all([
    resource('admin.access', '/api/admin/analytics', parseAnalytics),
    resource('orders.read', '/api/admin/orders?page=1&pageSize=12', parseOrders),
    resource('finance.read', '/api/admin/finance?attention=1', parseFinance),
    resource('pricing.read', '/api/admin/promotions', parsePromotions),
  ]);
  return { ...emptyWorkspace('unavailable'), analytics, orders, finance, promotions, permissions };
}
