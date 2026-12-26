'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Coins,
  FileText,
  FlaskConical,
  MessageSquare,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Users,
} from 'lucide-react';
import { DualAxisLineChart, InquiryFunnel, PaymentMethodDonut, ReceivableAgingBar } from '@/components/admin/OperationsCharts';
import { AdminPageHeader, adminErrorMessage, useAdminAccess } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function AdminPage() {
  return (
    <Suspense fallback={<div className={`flex min-h-screen items-center justify-center ${uiSurfaces.mutedText}`}>加载中...</div>}>
      <AdminDashboardContent />
    </Suspense>
  );
}

interface AnalyticsTodo {
  orders?: number;
  inquiries?: number;
  users?: number;
  community?: number;
  organizations?: number;
  overdueOrders?: number;
  overdueInquiries?: number;
}

interface AnalyticsKpi {
  revenueToday?: number;
  cancelledToday?: number;
  newCustomersMonth?: number;
  pendingOrders?: number;
  pendingInquiries?: number;
}

interface RevenuePoint {
  date: string;
  label: string;
  amount: number;
}

interface OrderStatusSlice {
  status: string;
  label: string;
  count: number;
}

interface Revenue30dPoint {
  date: string;
  label: string;
  revenue: number;
  orderCount: number;
}

interface PaymentMethodSlice {
  method: string;
  label: string;
  amount: number;
  count: number;
}

interface InquiryFunnelData {
  inquiries: number;
  quoted: number;
  ordered: number;
  completed: number;
  quotedRate: number;
  orderedRate: number;
  completedRate: number;
}

interface ReceivableAgingSlice {
  key: string;
  label: string;
  amount: number;
  count: number;
}

interface ActivityItem {
  id: string;
  kind: string;
  action: string;
  title: string;
  actorEmail: string | null;
  message: string;
  createdAt: string;
}

interface AnalyticsResponse {
  todo: AnalyticsTodo;
  kpi: AnalyticsKpi;
  insights?: {
    revenueWeek?: RevenuePoint[];
    orderStatus?: OrderStatusSlice[];
    revenue30d?: Revenue30dPoint[];
    paymentMethod?: PaymentMethodSlice[];
    inquiryFunnel?: InquiryFunnelData;
    receivableAging?: ReceivableAgingSlice[];
    receivableAgingTotal?: number;
  };
  receivable?: { count: number; totalAmount: number; overdueCount: number };
  activity?: ActivityItem[];
  generatedAt: string;
}

const SYNC_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const ACTIVITY_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function AdminDashboardContent() {
  const { can, loaded: accessLoaded, ok: accessOk, error: accessError } = useAdminAccess();
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const fetchAnalytics = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setAnalyticsError('');
    try {
      const res = await fetch('/api/admin/analytics', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const body = await res.json().catch(() => null) as (AnalyticsResponse & { error?: unknown }) | null;
      if (!res.ok) {
        throw new Error(adminErrorMessage(body?.error, { status: res.status, fallback: '统计数据暂时无法获取，请稍后重试。' }));
      }
      setAnalytics(body);
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setAnalyticsError(e instanceof Error ? e.message : '统计数据暂时无法获取，请稍后重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void fetchAnalytics(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [fetchAnalytics]);

  const todo = analytics?.todo;
  const kpi = analytics?.kpi;

  const todoItems = useMemo(
    () =>
      [
        { key: 'orders', label: '待处理订单', count: todo?.orders ?? 0, overdue: todo?.overdueOrders ?? 0, href: '/admin/orders', permission: 'orders.read' as const, icon: <ShoppingCart className="h-5 w-5" /> },
        { key: 'inquiries', label: '待报价询价', count: todo?.inquiries ?? 0, overdue: todo?.overdueInquiries ?? 0, href: '/admin/inquiries', permission: 'inquiries.read' as const, icon: <MessageSquare className="h-5 w-5" /> },
        { key: 'users', label: '待审核用户', count: todo?.users ?? 0, overdue: 0, href: '/admin/users?approvalStatus=pending&registrationStage=formal&deactivated=active', permission: 'customers.read' as const, icon: <Users className="h-5 w-5" /> },
        { key: 'community', label: '待审社区', count: todo?.community ?? 0, overdue: 0, href: '/admin/community', permission: 'content.read' as const, icon: <FlaskConical className="h-5 w-5" /> },
        { key: 'organizations', label: '待审组织', count: todo?.organizations ?? 0, overdue: 0, href: '/admin/organizations', permission: 'organizations.read' as const, icon: <Building2 className="h-5 w-5" /> },
      ].filter((item) => can(item.permission)),
    [can, todo],
  );

  const kpiItems = useMemo(
    () =>
      [
        { label: '今日营业额', value: `¥${(kpi?.revenueToday ?? 0).toLocaleString('zh-CN')}`, hint: (kpi?.cancelledToday ?? 0) > 0 ? `含取消 ¥${(kpi?.cancelledToday ?? 0).toLocaleString('zh-CN')}` : null, danger: false, permission: 'orders.read' as const, icon: <TrendingUp className="h-5 w-5" /> },
        { label: '本月新客户', value: `${(kpi?.newCustomersMonth ?? 0).toLocaleString('zh-CN')}`, hint: null, danger: false, permission: 'customers.read' as const, icon: <Users className="h-5 w-5" /> },
        { label: '待处理订单', value: `${(kpi?.pendingOrders ?? 0).toLocaleString('zh-CN')}`, hint: (todo?.overdueOrders ?? 0) > 0 ? `${todo?.overdueOrders} 笔超时` : null, danger: (todo?.overdueOrders ?? 0) > 0, permission: 'orders.read' as const, icon: <ShoppingCart className="h-5 w-5" /> },
        { label: '待报价询价', value: `${(kpi?.pendingInquiries ?? 0).toLocaleString('zh-CN')}`, hint: (todo?.overdueInquiries ?? 0) > 0 ? `${todo?.overdueInquiries} 笔超时` : null, danger: (todo?.overdueInquiries ?? 0) > 0, permission: 'inquiries.read' as const, icon: <MessageSquare className="h-5 w-5" /> },
      ].filter((item) => can(item.permission)),
    [can, kpi, todo],
  );

  if (accessLoaded && !accessOk) {
    return (
      <div className={`rounded-brand-lg p-8 text-center ${uiSurfaces.panelStrong}`}>
        <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${uiSurfaces.statusError}`}>
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h2 className={`mb-2 text-xl font-medium ${uiSurfaces.titleText}`}>后台权限服务暂时无法使用</h2>
        <p className={`mb-6 text-sm ${uiSurfaces.textSecondary}`}>{accessError || '请稍后重新加载页面'}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={`px-6 py-2.5 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
        >
          重新加载
        </button>
      </div>
    );
  }

  if (!accessLoaded || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      </div>
    );
  }

  if (analyticsError) {
    return (
      <div className={`rounded-brand-lg p-8 text-center ${uiSurfaces.panelStrong}`}>
        <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${uiSurfaces.statusWarning}`}>
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h2 className={`mb-2 text-xl font-medium ${uiSurfaces.titleText}`}>数据加载失败</h2>
        <p className={`mb-6 text-sm ${uiSurfaces.textSecondary}`}>{analyticsError}</p>
        <button
          type="button"
          onClick={() => void fetchAnalytics()}
          className={`px-6 py-2.5 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
        >
          重新加载
        </button>
      </div>
    );
  }

  const syncTime = analytics?.generatedAt
    ? SYNC_TIME_FORMATTER.format(new Date(analytics.generatedAt))
    : null;

  const canOrders = can('orders.read');
  const canFinance = can('finance.read');
  const canInquiries = can('inquiries.read');
  const showInsights = Boolean(
    analytics?.insights &&
      ((canOrders && (analytics.insights.revenue30d || analytics.insights.orderStatus || analytics.insights.revenueWeek)) ||
        (canFinance && (analytics.insights.paymentMethod || analytics.insights.receivableAging)) ||
        (canInquiries && analytics.insights.inquiryFunnel)),
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="管理工作台"
        description={syncTime ? `实时查看待办事项、经营指标与系统动态 · 数据更新于 ${syncTime}` : '实时查看待办事项、经营指标与系统动态'}
        secondaryActions={(
          <button
            type="button"
            onClick={() => void fetchAnalytics()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新统计
          </button>
        )}
      />

      <section aria-labelledby="todo-heading">
        <h2 id="todo-heading" className={`mb-3 text-lg font-medium ${uiSurfaces.titleText}`}>今日待处理</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
          {todoItems.map((item) => (
            <TodoCard
              key={item.key}
              label={item.label}
              count={item.count}
              overdue={item.overdue}
              href={item.href}
              icon={item.icon}
            />
          ))}
          {todoItems.length === 0 && (
            <p className={`col-span-full text-sm ${uiSurfaces.mutedText}`}>当前账号暂无待处理事项权限。</p>
          )}
        </div>
      </section>

      <section aria-labelledby="kpi-heading">
        <h2 id="kpi-heading" className={`mb-3 text-lg font-medium ${uiSurfaces.titleText}`}>经营概览</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {kpiItems.map((item) => (
            <KpiCard
              key={item.label}
              label={item.label}
              value={item.value}
              hint={item.hint}
              danger={item.danger}
              icon={item.icon}
            />
          ))}
          {kpiItems.length === 0 && (
            <p className={`col-span-full text-sm ${uiSurfaces.mutedText}`}>当前账号暂无经营概览指标权限。</p>
          )}
        </div>
      </section>

      {showInsights && analytics?.insights && (
        <section aria-labelledby="insights-heading">
          <h2 id="insights-heading" className={`mb-3 text-lg font-medium ${uiSurfaces.titleText}`}>数据洞察</h2>
          <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-3">
            {canOrders && analytics.insights.revenue30d && (
              <DualAxisLineChart data={analytics.insights.revenue30d} className="lg:col-span-2" />
            )}
            {canOrders && analytics.insights.orderStatus && (
              <OrderStatusChart data={analytics.insights.orderStatus} />
            )}
            {canFinance && analytics.insights.paymentMethod && (
              <PaymentMethodDonut data={analytics.insights.paymentMethod} />
            )}
            {canInquiries && analytics.insights.inquiryFunnel && (
              <InquiryFunnel data={analytics.insights.inquiryFunnel} />
            )}
            {canFinance && analytics.insights.receivableAging && (
              <ReceivableAgingBar
                data={analytics.insights.receivableAging}
                total={analytics.insights.receivableAgingTotal ?? 0}
              />
            )}
            {canOrders && !canFinance && analytics.insights.revenueWeek && (
              <RevenueChart data={analytics.insights.revenueWeek} />
            )}
          </div>
        </section>
      )}

      {analytics?.activity && analytics.activity.length > 0 && can('audit.read') && (
        <section aria-labelledby="activity-heading">
          <h2 id="activity-heading" className={`mb-3 text-lg font-medium ${uiSurfaces.titleText}`}>最近动态</h2>
          <div className={`divide-y divide-[var(--surface-border)] rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel}`}>
            {analytics.activity.map((item) => (
              <div key={item.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <span
                  className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${
                    item.kind === 'order'
                      ? uiSurfaces.statusInfo
                      : item.kind === 'payment'
                        ? uiSurfaces.statusSuccess
                        : `bg-[var(--surface-muted)] ${uiSurfaces.textSecondary}`
                  }`}
                >
                  {item.kind === 'order' ? (
                    <ShoppingCart className="h-4 w-4" />
                  ) : item.kind === 'payment' ? (
                    <Coins className="h-4 w-4" />
                  ) : (
                    <FileText className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm font-medium ${uiSurfaces.titleText}`}>{item.title}</p>
                  <p className={`truncate text-xs ${uiSurfaces.textSecondary}`}>
                    {item.actorEmail ?? '系统'} · {item.message}
                  </p>
                </div>
                <time className={`flex-shrink-0 text-[11px] tabular-nums ${uiSurfaces.mutedText}`}>
                  {ACTIVITY_TIME_FORMATTER.format(new Date(item.createdAt))}
                </time>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function niceWeekCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 1) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(value)));
  const norm = value / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * mag;
}

function RevenueChart({ data, className }: { data: RevenuePoint[]; className?: string }) {
  const W = 560;
  const H = 200;
  const PAD = { top: 20, right: 16, bottom: 28, left: 52 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const max = Math.max(...data.map((d) => d.amount), 1);
  const niceMax = niceWeekCeil(max);
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
  const y = (v: number) => PAD.top + innerH - (v / niceMax) * innerH;

  const points = data.map((d, i) => `${(PAD.left + i * stepX).toFixed(1)},${y(d.amount).toFixed(1)}`);
  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => ({
      y: PAD.top + innerH - f * innerH,
      label: Math.round(niceMax * f),
    }))
    .filter((_, i, arr) => !(niceMax === 1 && i > 0 && i < arr.length - 1));

  const hasData = data.some((d) => d.amount > 0);
  const last = data[data.length - 1];

  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel} ${className ?? ''}`}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>近 7 天营业额</h3>
        {last && (
          <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
            今日 <b className={uiSurfaces.textInteractive}>¥{last.amount.toLocaleString('zh-CN')}</b>
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full tabular-nums" role="img" aria-label="近 7 天营业额折线图">
        {gridLines.map((g) => (
          <g key={g.y}>
            <line x1={PAD.left} y1={g.y} x2={W - PAD.right} y2={g.y} stroke="var(--surface-border)" strokeWidth="1" strokeDasharray="3 3" />
            <text x={PAD.left - 6} y={g.y + 3} textAnchor="end" fontSize="10" fill="var(--text-muted)">
              {g.label}
            </text>
          </g>
        ))}
        {hasData ? (
          <>
            <polyline points={points.join(' ')} fill="none" stroke="var(--brand-color-primary, #0d9488)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {data.map((d, i) => (
              <g key={d.date}>
                <circle cx={PAD.left + i * stepX} cy={y(d.amount)} r="3.5" fill="var(--brand-color-primary, #0d9488)" />
                <text x={PAD.left + i * stepX} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                  {d.label}
                </text>
              </g>
            ))}
          </>
        ) : (
          <>
            <line x1={PAD.left} y1={y(0)} x2={W - PAD.right} y2={y(0)} stroke="var(--surface-border)" strokeWidth="1.5" />
            {data.map((d, i) => (
              <text key={d.date} x={PAD.left + i * stepX} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                {d.label}
              </text>
            ))}
            <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="12" fill="var(--text-muted)">
              近 7 天暂无订单数据
            </text>
          </>
        )}
      </svg>
    </div>
  );
}

const STATUS_COLORS = ['#0d9488', '#0284c7', '#d97706', '#7c3aed', '#dc2626', '#64748b'];

function OrderStatusChart({ data, className }: { data: OrderStatusSlice[]; className?: string }) {
  const total = data.reduce((s, d) => s + d.count, 0);
  const R = 44;
  const CX = 60;
  const CY = 60;
  const C = 2 * Math.PI * R;

  const arcs = data.map((d, i) => {
    const frac = total > 0 ? d.count / total : 0;
    const dash = frac * C;
    const prior = data.slice(0, i).reduce((sum, item) => sum + (total > 0 ? item.count / total : 0), 0);
    const offset = -prior * C;
    return { ...d, color: STATUS_COLORS[i % STATUS_COLORS.length], dash, offset };
  });

  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel} ${className ?? ''}`}>
      <h3 className={`mb-2 text-sm font-medium ${uiSurfaces.titleText}`}>订单状态分布</h3>
      <div className="flex items-center gap-4">
        <div className="relative flex-shrink-0">
          <svg viewBox="0 0 120 120" className="h-28 w-28" role="img" aria-label="订单状态分布环形图">
            <circle cx={CX} cy={CY} r={R} fill="none" stroke="var(--surface-muted)" strokeWidth="16" />
            {total > 0 && arcs.map((a) => (
              <circle
                key={a.status}
                cx={CX}
                cy={CY}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(a.dash - 1.5, 0)} ${C - Math.max(a.dash - 1.5, 0)}`}
                strokeDashoffset={a.offset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${CX} ${CY})`}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <b className={`text-lg leading-none tabular-nums ${uiSurfaces.titleText}`}>{total}</b>
            <span className={`mt-0.5 text-[10px] ${uiSurfaces.mutedText}`}>全部订单</span>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5 tabular-nums">
          {total === 0 && <li className={`text-xs ${uiSurfaces.mutedText}`}>暂无订单数据</li>}
          {arcs.map((a) => (
            <li key={a.status} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: a.color }} />
              <span className={`truncate ${uiSurfaces.textSecondary}`}>{a.label}</span>
              <span className={`ml-auto font-medium ${uiSurfaces.titleText}`}>{a.count}</span>
              <span className={`w-9 text-right ${uiSurfaces.mutedText}`}>
                {total > 0 ? Math.round((a.count / total) * 100) : 0}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function TodoCard({ label, count, overdue, href, icon }: { label: string; count: number; overdue: number; href: string; icon: React.ReactNode }) {
  const hasOverdue = overdue > 0;
  return (
    <Link
      href={href}
      className={`flex min-h-11 flex-col gap-2 rounded-brand-lg p-4 transition-all sm:rounded-brand-lg ${uiSurfaces.focusRing} ${
        hasOverdue ? uiSurfaces.statusError : uiSurfaces.panel
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-brand ${
            hasOverdue ? uiSurfaces.statusError : `${uiSurfaces.bgLayout} ${uiSurfaces.textInteractive}`
          }`}
        >
          {icon}
        </div>
        {hasOverdue && (
          <span className={`${uiSurfaces.badgeError} inline-flex items-center gap-1 tabular-nums`}>
            <AlertTriangle className="h-3 w-3" /> 超时 {overdue}
          </span>
        )}
      </div>
      <p className={`text-2xl font-medium leading-none tabular-nums ${uiSurfaces.titleText}`}>{count.toLocaleString('zh-CN')}</p>
      <p className={`text-xs ${uiSurfaces.textSecondary}`}>{label}</p>
      <span className={`mt-1 inline-flex items-center gap-1 text-xs font-medium ${uiSurfaces.textInteractive}`}>
        去处理 <ArrowRight className="h-3.5 w-3.5" />
      </span>
    </Link>
  );
}

function KpiCard({ label, value, hint, danger, icon }: { label: string; value: string; hint: string | null; danger: boolean; icon: React.ReactNode }) {
  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel}`}>
      <div className="mb-1 flex items-center gap-2">
        <span className={danger ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.textInteractive}>{icon}</span>
        <span className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>{label}</span>
      </div>
      <p className={`text-xl font-medium tabular-nums sm:text-2xl ${uiSurfaces.titleText}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] tabular-nums text-[var(--brand-color-error-text)]">{hint}</p>}
    </div>
  );
}
