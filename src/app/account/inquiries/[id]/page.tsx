'use client';

import { StatusDot } from '@/components/ui/StatusDot';
import { formatDate } from '@/components/ui/formatDate';
import { KeyValueList } from '@/components/ui/KeyValueList';

import { use } from 'react';
import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, FileText, Clock,
  Building2, MapPin, MessageSquare
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { effectiveInquiryStatus, quoteIsExpired } from '@/lib/quote-expiry';
import InquiryFeedbackSection from '@/components/account/InquiryFeedbackSection';
import { AccountInquiryId, AccountRecordLoading, AccountRecordState } from '@/components/account/AccountRecordState';
import { useAccountRecord } from '@/components/account/useAccountRecord';
import { isInquiryRecord } from '@/lib/account-record-view';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { uiSurfaces } from '@/lib/ui-surfaces';

function translatePaymentMethod(method: string): string {
  const map: Record<string, string> = {
    'rjmart': '锐竞',
    'ruijing': '锐竞',
    'weixin': '微信支付',
    'zfb': '支付宝',
    'card': '银行卡',
    'corporate': '企业转账',
  };
  return map[method.toLowerCase()] || method;
}

type InquiryItem = {
  isQuickOrder?: boolean;
  name?: string;
  brand?: string;
  catalogNumber?: string;
  variantId?: string | null;
  spec?: string | null;
  unit?: string | null;
  quantity?: number;
  price?: number;
  category?: string | null;
  subcategory?: string | null;
  type?: string | null;
  leadTime?: string;
  customerLeadTime?: string | null;
  actualLeadTime?: string | null;
  available?: boolean;
  product?: {
    name?: string;
    brand?: string;
    catalogNumber?: string;
    promotionalPrice?: number;
    price?: number;
  };
};

type Inquiry = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  institution: string;
  department?: string;
  address?: string;
  notes?: string;
  items: InquiryItem[];
  subtotal: number;
  hasUnresolvedPricing?: boolean;
  status: string;
  paymentMethod?: string;
  leadTime?: string;
  identity?: string;
  advisorName?: string;
  advisorPhone?: string;
  createdAt: string;
  activeQuote?: {
    id: string;
    version: number;
    status: string;
    subtotal: number;
    validUntil?: string | null;
    sentAt?: string;
    acceptedAt?: string;
    declineReasonCode?: string | null;
    declineNote?: string | null;
    declinedAt?: string | null;
    declinedByEmail?: string | null;
    items: InquiryItem[];
  } | null;
  currentQuote?: { id: string; version: number; status: string; subtotal: number; validUntil?: string | null; sentAt?: string; acceptedAt?: string; items: InquiryItem[] } | null;
  quoteIsHistorical?: boolean;
  operationLogs?: string;
};

const STATUS_CONFIG: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }> = {
  pending_quote: { label: '待报价', tone: 'warning' },
  quote_sent: { label: '已报价', tone: 'success' },
  quote_expired: { label: '已过期', tone: 'warning' },
  closed: { label: '已关闭', tone: 'neutral' },
  declined: { label: '已放弃', tone: 'neutral' },
};

const formatPrice = (price: number) =>
  new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);


interface LogEntry {
  adminId: string;
  adminEmail: string;
  time: string;
  items: { name?: string; quantity?: number; price?: number | null; leadTime?: string }[];
}

function parseLogs(json: string): LogEntry[] {
  try {
    const entries = JSON.parse(json);
    return Array.isArray(entries) ? entries : [];
  } catch { return []; }
}

export default function InquiryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, status } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const quoteId = searchParams.get('quoteId');
  const version = searchParams.get('version');
  const query = quoteId && version ? `?quoteId=${encodeURIComponent(quoteId)}&version=${encodeURIComponent(version)}` : '';

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace(`/login?callbackUrl=${encodeURIComponent(`/account/inquiries/${encodeURIComponent(id)}${query}`)}`);
    }
  }, [id, query, status, router]);

  if (status !== 'authenticated') return <AccountRecordLoading shape="detail" message="正在加载询价详情…" />;
  return <InquiryDetail key={JSON.stringify([session?.user?.id, session?.user?.email, session?.user?.role, id, query])} id={id} query={query} quoteId={quoteId} version={version} />;
}

function validateInquiry(value: unknown): value is Inquiry {
  return isInquiryRecord(value);
}

function InquiryDetail({ id, query, quoteId, version }: { id: string; query: string; quoteId: string | null; version: string | null }) {
  useMarkNotificationModuleRead('inquiries');
  const { result, retry } = useAccountRecord(`/api/inquiries/${encodeURIComponent(id)}${query}`, validateInquiry, id);
  if (result.status === 'loading') return <AccountRecordLoading shape="detail" message="正在加载询价详情…" />;
  const versionUnavailable = result.status === 'ready' && query
    && (result.value.activeQuote?.id !== quoteId || String(result.value.activeQuote?.version) !== version);
  if (result.status !== 'ready' || versionUnavailable) {
    const missing = result.status === 'missing';
    const message = versionUnavailable ? '该报价版本无法查看' : missing ? '询价单不存在' : '询价详情暂时加载失败，请重试。';
    const back = versionUnavailable
      ? { href: `/account/inquiries/${encodeURIComponent(id)}`, label: '查看当前询价详情' }
      : { href: '/account/inquiries', label: '返回我的询价' };
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
          <h1 className="mb-4 text-[length:var(--type-display)] font-medium">询价单详情</h1>
          <AccountRecordState message={message} onRetry={missing || versionUnavailable ? undefined : retry} back={back} />
        </main>
        <MobileBottomNav />
        <SiteFooter />
      </div>
    );
  }

  const inquiry = result.value;
  const quote = inquiry.activeQuote;
  const parsedItems = quote?.items ?? inquiry.items;
  const parsedLogs = parseLogs(inquiry.operationLogs || '[]');
  const statusQuote = inquiry.quoteIsHistorical ? inquiry.currentQuote : quote;
  const quoteExpired = Boolean(quote && !inquiry.quoteIsHistorical && quoteIsExpired(quote));
  const s = STATUS_CONFIG[effectiveInquiryStatus(inquiry.status, statusQuote)] || STATUS_CONFIG['pending_quote'];

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-8 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
          <Link href="/account/inquiries" aria-label="返回我的询价" className={`grid min-h-[44px] min-w-[44px] place-items-center rounded-brand hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}>
            <ArrowLeft aria-hidden="true" className={`h-5 w-5 ${uiSurfaces.textSecondary}`} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-[length:var(--type-display)] font-medium text-gray-900 dark:text-slate-900">询价单详情</h1>
            <AccountInquiryId id={inquiry.id} className="text-[var(--brand-color-text-secondary)]" />
          </div>
          <StatusDot label={s.label} tone={s.tone} className="ml-auto" />
        </div>

        <section className="rounded-brand-lg border border-brand-200 bg-brand-50/60 p-5 dark:border-brand-500/30 dark:bg-brand-500/10" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className={`text-[length:var(--type-meta)] font-medium uppercase tracking-[0.14em] ${uiSurfaces.textInteractive}`}>当前采购状态</p>
              <h2 className="mt-1 text-[length:var(--type-section)] font-medium text-gray-900 dark:text-slate-900">
                {inquiry.quoteIsHistorical ? '历史报价版本（已被新版本替代）' : quoteExpired ? '报价已过期' : inquiry.activeQuote?.status === 'sent' ? '报价可供核对与接受' : inquiry.activeQuote?.status === 'accepted' ? '报价已接受，订单已生成' : '询价已提交，等待报价'}
              </h2>
              <p className="mt-1 text-[length:var(--type-body)] text-gray-600 dark:text-slate-600">
                {inquiry.quoteIsHistorical ? '该版本仅用于历史核对，不能接受；请打开当前报价版本。' : quoteExpired ? '当前报价不能接受。可以放弃该报价，或等待 Libereal 重新报价。' : inquiry.activeQuote?.status === 'sent' ? `下一步：确认报价 v${inquiry.activeQuote.version} 的商品、规格、数量与金额。` : inquiry.activeQuote?.status === 'accepted' ? '下一步：查看由该报价生成的订单记录。' : '下一步：Libereal 将根据本次提交准备报价；最终金额尚未确定。'}
              </p>
            </div>
            {inquiry.activeQuote && <span className={`whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} shadow-sm dark:bg-slate-200 ${uiSurfaces.textInteractive}`}>报价 v{inquiry.activeQuote.version}{inquiry.quoteIsHistorical ? ' · superseded' : ''}</span>}
          </div>
          {quote && (
            <KeyValueList className="mt-4 border-t border-brand-200/70 pt-4 dark:border-brand-500/20" items={[
              { label: '报价编号', value: <span className="break-all font-mono">{quote.id}</span> },
              { label: '发送时间', value: <span className="tabular-nums">{quote.sentAt ? formatDate(quote.sentAt) : '未提供'}</span> },
              { label: '有效期', value: <span className="tabular-nums">{quote.validUntil ? formatDate(quote.validUntil) : '未提供'}</span> },
            ]} />
          )}
          {inquiry.quoteIsHistorical && inquiry.currentQuote && (
            <Link href={`/account/inquiries/${encodeURIComponent(inquiry.id)}?quoteId=${encodeURIComponent(inquiry.currentQuote.id)}&version=${inquiry.currentQuote.version}`} className={`mt-4 inline-flex items-center text-[length:var(--type-button)] font-medium underline underline-offset-2 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}>
              查看当前报价 v{inquiry.currentQuote.version}
            </Link>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-1 space-y-5">
            <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-5">
              <h2 className="font-medium text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                <Building2 className={`w-4 h-4 ${uiSurfaces.textInteractive}`} /> 询价信息
              </h2>
              <div className="space-y-3 text-[length:var(--type-body)]">
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500">询价人</span>
                  <span className="text-gray-800 dark:text-slate-900 font-medium text-right">{inquiry.name}</span>
                </div>
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500">邮箱</span>
                  <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.email}</span>
                </div>
                {inquiry.phone && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">电话</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.phone}</span>
                  </div>
                )}
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500">单位</span>
                  <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.institution}</span>
                </div>
                {inquiry.department && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">部门</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.department}</span>
                  </div>
                )}
                {inquiry.address && (
                  <div className="flex items-start gap-2 mt-2 pt-2 border-t border-gray-100 dark:border-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-[var(--brand-color-text-secondary)] mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="text-gray-500 text-[length:var(--type-meta)] block">通讯地址</span>
                      <p className="text-gray-800 dark:text-slate-900 font-medium">{inquiry.address}</p>
                    </div>
                  </div>
                )}
                {inquiry.notes && (
                  <div className="flex items-start gap-2 mt-2 pt-2 border-t border-gray-100 dark:border-slate-400">
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-color-text-secondary)] mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="text-gray-500 text-[length:var(--type-meta)] block">备注</span>
                      <p className="text-gray-800 dark:text-slate-900 font-medium">{inquiry.notes}</p>
                    </div>
                  </div>
                )}
                {inquiry.identity && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">身份</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.identity}</span>
                  </div>
                )}
                {inquiry.advisorName && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">顾问</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.advisorName}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-5">
              <h2 className="font-medium text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                <FileText className={`w-4 h-4 ${uiSurfaces.textInteractive}`} /> 询价单信息
              </h2>
              <div className="space-y-3 text-[length:var(--type-body)]">
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500">提交时间</span>
                  <span className="text-gray-800 dark:text-slate-900 text-right">{formatDate(inquiry.createdAt)}</span>
                </div>
                {inquiry.activeQuote && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">报价发送</span>
                    <span className={`${uiSurfaces.textInteractive} text-right font-medium`}>
                      {inquiry.activeQuote.sentAt ? formatDate(inquiry.activeQuote.sentAt) : '未记录发送时间'}
                    </span>
                  </div>
                )}
                {inquiry.activeQuote?.status === 'accepted' && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">报价确认</span>
                    <span className={`${uiSurfaces.textInteractive} text-right font-medium`}>已确认</span>
                  </div>
                )}
                {inquiry.leadTime && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">货期</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.leadTime}</span>
                  </div>
                )}
                {inquiry.paymentMethod && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500">付款方式</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right font-medium">{translatePaymentMethod(inquiry.paymentMethod)}</span>
                  </div>
                )}
              </div>

              {inquiry.notes && (
                <div className="mt-4 pt-4 border-t border-gray-100 dark:border-slate-400">
                  <p className="text-[length:var(--type-meta)] text-gray-500 mb-1">备注</p>
                  <p className="text-[length:var(--type-body)] text-gray-700 dark:text-gray-600">{inquiry.notes}</p>
                </div>
              )}
            </div>

            {parsedLogs.length > 0 && (
              <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-5">
                <h2 className="font-medium text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                  <Clock className={`w-4 h-4 ${uiSurfaces.textInteractive}`} /> 操作记录
                </h2>
                <div className="space-y-4">
                        {parsedLogs.map((log, i) => (
                    <div key={i} className="text-[length:var(--type-body)]">
                      <div className="flex justify-between items-start mb-1">
                        <span className="font-medium text-gray-800 dark:text-slate-900">{log.adminEmail}</span>
                        <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{formatDate(log.time)}</span>
                      </div>
                      <div className="pl-3 border-l-2 border-gray-100 dark:border-slate-400 space-y-1">
                        {log.items?.map((item: { name?: string; quantity?: number; price?: number | null; leadTime?: string }, j: number) => (
                          <div key={j} className="text-[length:var(--type-meta)] text-gray-600 tabular-nums">
                            {item.name} × {item.quantity} @ {item.price == null ? '待报价' : formatPrice(item.price)} {item.leadTime && `| 货期: ${item.leadTime}`}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 dark:border-slate-400 bg-gray-50/50 dark:bg-gray-700/30">
                <h2 className="font-medium text-gray-800 dark:text-slate-900">询价产品明细</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[length:var(--type-body)] tabular-nums">
                  <thead className="border-b border-gray-100 bg-brand-50/40 text-gray-500 dark:border-slate-400 dark:bg-slate-200/40 dark:text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-medium">产品</th>
                      <th className="px-4 py-3 font-medium text-center">品牌</th>
                      <th className="px-4 py-3 font-medium text-center">Catalog No.</th>
                      <th className="px-4 py-3 font-medium text-center">数量</th>
                      <th className="px-4 py-3 font-medium text-center">单价</th>
                      <th className="px-4 py-3 font-medium text-center">期望 / 实际货期</th>
                      <th className="px-4 py-3 font-medium text-right">小计</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50 dark:divide-gray-200/50">
                    {parsedItems.map((item, i) => {
                      const name = item.name || item.product?.name || '未知产品';
                      const brand = item.brand || item.product?.brand || '-';
                      const catalogNumber = item.catalogNumber || item.product?.catalogNumber || '-';
                      const qty = item.quantity || 1;
                      const price = item.price ?? item.product?.price ?? item.product?.promotionalPrice ?? null;

                      return (
                        <tr key={i} className="hover:bg-gray-50/30 dark:hover:bg-gray-700/20">
                          <td className="px-4 py-3">
                            <div className="font-medium text-gray-800 dark:text-slate-900">{name}</div>
                            {(item.spec || item.unit) ? (
                              <div className="mt-0.5 text-[length:var(--type-meta)] text-gray-500">
                                规格：{item.spec || '-'} · 单位：{item.unit || '-'}
                                <PriceTraceCode itemKey={`acct-inq-item:${inquiry.id}:${catalogNumber}`} separator=" · " />
                              </div>
                            ) : (
                              <PriceTraceCode itemKey={`acct-inq-item:${inquiry.id}:${catalogNumber}`} className="mt-0.5 inline-block" />
                            )}
                            {item.isQuickOrder && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[length:var(--type-meta)] bg-orange-100 dark:bg-orange-500/30 text-orange-600 dark:text-orange-500 mt-0.5">快捷订单</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center text-gray-600 text-[length:var(--type-meta)]">{brand}</td>
                          <td className="px-4 py-3 text-center font-mono text-[length:var(--type-meta)] text-gray-500">{catalogNumber}</td>
                          <td className="px-4 py-3 text-center">
                            <span className="tabular-nums inline-flex items-center justify-center w-8 h-6 bg-gray-100 dark:bg-gray-700/50 rounded text-gray-700 font-medium text-[length:var(--type-meta)]">× {qty}</span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="relative isolate -mx-1 overflow-hidden rounded px-1 py-0.5">
                              <PriceTraceSurface itemKey={`acct-inq-unit:${inquiry.id}:${catalogNumber}`} />
                              <div className="relative z-10">
                                {price != null && price > 0 ? (
                                  <span className={`tabular-nums ${uiSurfaces.textInteractive} font-medium`}>{formatPrice(price)}</span>
                                ) : (
                                  <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">待报价</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center text-[length:var(--type-meta)]">
                            <span className="text-gray-500">
                              {item.customerLeadTime ? `${item.customerLeadTime}天` : '不限'}
                            </span>
                            {item.actualLeadTime ? (
                              <div className="mt-0.5">
                                <span className={`${uiSurfaces.textInteractive} font-medium`}>{item.actualLeadTime}天</span>
                                <span className="text-[length:var(--type-meta)] text-amber-800 dark:text-amber-100 ml-1">(24h有效)</span>
                              </div>
                            ) : (
                              <div className="mt-0.5 text-[var(--brand-color-text-secondary)]">实时: -</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-gray-800 dark:text-slate-900">
                            <div className="relative isolate -mx-1 inline-block overflow-hidden rounded px-1 py-0.5">
                              <PriceTraceSurface itemKey={`acct-inq-sub:${inquiry.id}:${catalogNumber}`} />
                              <span className="relative z-10 tabular-nums">
                                {price != null && price > 0 ? formatPrice(price * qty) : '待报价'}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="relative isolate overflow-hidden border-t border-gray-100 bg-brand-50/30 px-5 py-4 dark:border-slate-400 dark:bg-slate-200/30">
                  <PriceTraceSurface itemKey={`acct-inq-total:${inquiry.id}`} guardTamper />
                  <div className="relative z-10 flex justify-between items-center">
                    <span className="text-[length:var(--type-body)] text-gray-500">
                      {inquiry.activeQuote ? '报价合计' : inquiry.hasUnresolvedPricing ? '最终应付金额' : '询价单合计'}
                      <PriceTraceCode itemKey={`acct-inq-total:${inquiry.id}`} separator=" · " />
                    </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">({parsedItems.length} 项)</span>
                    <span className={`tabular-nums text-[length:var(--type-section)] font-medium ${uiSurfaces.textInteractive}`}>{inquiry.activeQuote ? formatPrice(inquiry.activeQuote.subtotal) : inquiry.hasUnresolvedPricing ? '待报价确认' : formatPrice(inquiry.subtotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5">
              <InquiryFeedbackSection
                inquiryId={inquiry.id}
                inquiryStatus={inquiry.status}
                activeQuote={inquiry.activeQuote}
                quoteIsHistorical={Boolean(inquiry.quoteIsHistorical)}
              />
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
