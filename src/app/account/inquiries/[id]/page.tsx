'use client';

import { use } from 'react';
import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, FileText, Clock, Check, X,
  Building2, MapPin, MessageSquare
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import { InquiryIdDisplay } from '@/components/InquiryIdDisplay';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { effectiveInquiryStatus, quoteIsExpired } from '@/lib/quote-expiry';
import InquiryFeedbackSection from '@/components/account/InquiryFeedbackSection';
import { AccountRecordLoading, AccountRecordState } from '@/components/account/AccountRecordState';
import { useAccountRecord } from '@/components/account/useAccountRecord';
import { isInquiryRecord } from '@/lib/account-record-view';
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

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  'pending_quote': { label: '待报价', color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-500/20', icon: Clock },
  'quote_sent': { label: '已报价', color: 'text-brand-700 dark:text-brand-300', bg: 'bg-brand-50 dark:bg-brand-500/20', icon: FileText },
  'quote_expired': { label: '已过期', color: 'text-amber-800 dark:text-amber-200', bg: 'bg-amber-50 dark:bg-amber-500/20', icon: Clock },
  'closed': { label: '已关闭', color: 'text-gray-500 dark:text-gray-400', bg: 'bg-gray-100 dark:bg-gray-500/20', icon: Check },
  'declined': { label: '已放弃', color: 'text-gray-600 dark:text-gray-400', bg: 'bg-gray-100 dark:bg-gray-500/20', icon: X },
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

  if (status !== 'authenticated') return <AccountRecordLoading />;
  return <InquiryDetail key={JSON.stringify([session?.user?.id, session?.user?.email, session?.user?.role, id, query])} id={id} query={query} quoteId={quoteId} version={version} />;
}

function validateInquiry(value: unknown): value is Inquiry {
  return isInquiryRecord(value);
}

function InquiryDetail({ id, query, quoteId, version }: { id: string; query: string; quoteId: string | null; version: string | null }) {
  useMarkNotificationModuleRead('inquiries');
  const { result, retry } = useAccountRecord(`/api/inquiries/${encodeURIComponent(id)}${query}`, validateInquiry, id);
  if (result.status === 'loading') return <AccountRecordLoading />;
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
            <InquiryIdDisplay id={inquiry.id} className="text-gray-400" />
          </div>
          <span className={`ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium ${s.bg} ${s.color}`}>
            <s.icon size={14} />
            {s.label}
          </span>
        </div>

        <section className="rounded-2xl border border-brand-200 bg-brand-50/60 p-5 dark:border-brand-500/30 dark:bg-brand-500/10" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-700 dark:text-brand-500">当前采购状态</p>
              <h2 className="mt-1 text-[length:var(--type-section)] font-medium text-gray-900 dark:text-slate-900">
                {inquiry.quoteIsHistorical ? '历史报价版本（已被新版本替代）' : quoteExpired ? '报价已过期' : inquiry.activeQuote?.status === 'sent' ? '报价可供核对与接受' : inquiry.activeQuote?.status === 'accepted' ? '报价已接受，订单已生成' : '询价已提交，等待报价'}
              </h2>
              <p className="mt-1 text-sm text-gray-600 dark:text-slate-600">
                {inquiry.quoteIsHistorical ? '该版本仅用于历史核对，不能接受；请打开当前报价版本。' : quoteExpired ? '当前报价不能接受。可以放弃该报价，或等待 Libereal 重新报价。' : inquiry.activeQuote?.status === 'sent' ? `下一步：确认报价 v${inquiry.activeQuote.version} 的商品、规格、数量与金额。` : inquiry.activeQuote?.status === 'accepted' ? '下一步：查看由该报价生成的订单记录。' : '下一步：Libereal 将根据本次提交准备报价；最终金额尚未确定。'}
              </p>
            </div>
            {inquiry.activeQuote && <span className="whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 shadow-sm dark:bg-slate-200 dark:text-brand-600">报价 v{inquiry.activeQuote.version}{inquiry.quoteIsHistorical ? ' · superseded' : ''}</span>}
          </div>
          {quote && (
            <dl className="dv-kv-list mt-4 border-t border-brand-200/70 pt-4 text-[length:var(--type-body)] dark:border-brand-500/20">
              <div className="dv-kv-row"><dt className="dv-kv-key">报价编号</dt><dd className="dv-kv-value break-all font-mono">{quote.id}</dd></div>
              <div className="dv-kv-row"><dt className="dv-kv-key">发送时间</dt><dd className="dv-kv-value tabular-nums">{quote.sentAt ? new Date(quote.sentAt).toLocaleString('zh-CN') : '未提供'}</dd></div>
              <div className="dv-kv-row"><dt className="dv-kv-key">有效期</dt><dd className="dv-kv-value tabular-nums">{quote.validUntil ? new Date(quote.validUntil).toLocaleString('zh-CN') : '未提供'}</dd></div>
            </dl>
          )}
          {inquiry.quoteIsHistorical && inquiry.currentQuote && (
            <Link href={`/account/inquiries/${encodeURIComponent(inquiry.id)}?quoteId=${encodeURIComponent(inquiry.currentQuote.id)}&version=${inquiry.currentQuote.version}`} className="mt-4 inline-flex text-sm font-semibold text-brand-700 underline underline-offset-2 dark:text-brand-500">
              查看当前报价 v{inquiry.currentQuote.version}
            </Link>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-1 space-y-5">
            <div className="bg-white dark:bg-slate-200/65 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-400 p-5">
              <h2 className="font-semibold text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-brand-600 dark:text-brand-500" /> 询价信息
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500 dark:text-gray-400">询价人</span>
                  <span className="text-gray-800 dark:text-slate-900 font-medium text-right">{inquiry.name}</span>
                </div>
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500 dark:text-gray-400">邮箱</span>
                  <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.email}</span>
                </div>
                {inquiry.phone && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">电话</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.phone}</span>
                  </div>
                )}
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500 dark:text-gray-400">单位</span>
                  <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.institution}</span>
                </div>
                {inquiry.department && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">部门</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.department}</span>
                  </div>
                )}
                {inquiry.address && (
                  <div className="flex items-start gap-2 mt-2 pt-2 border-t border-gray-100 dark:border-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-gray-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="text-gray-500 dark:text-gray-400 text-xs block">通讯地址</span>
                      <p className="text-gray-800 dark:text-slate-900 font-medium">{inquiry.address}</p>
                    </div>
                  </div>
                )}
                {inquiry.notes && (
                  <div className="flex items-start gap-2 mt-2 pt-2 border-t border-gray-100 dark:border-slate-400">
                    <MessageSquare className="w-3.5 h-3.5 text-gray-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="text-gray-500 dark:text-gray-400 text-xs block">备注</span>
                      <p className="text-gray-800 dark:text-slate-900 font-medium">{inquiry.notes}</p>
                    </div>
                  </div>
                )}
                {inquiry.identity && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">身份</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.identity}</span>
                  </div>
                )}
                {inquiry.advisorName && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">顾问</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.advisorName}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-200/65 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-400 p-5">
              <h2 className="font-semibold text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                <FileText className="w-4 h-4 text-brand-600 dark:text-brand-500" /> 询价单信息
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                  <span className="text-gray-500 dark:text-gray-400">提交时间</span>
                  <span className="text-gray-800 dark:text-slate-900 text-right">{new Date(inquiry.createdAt).toLocaleString('zh-CN')}</span>
                </div>
                {inquiry.activeQuote && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">报价发送</span>
                    <span className="text-brand-600 dark:text-brand-500 text-right font-medium">
                      {inquiry.activeQuote.sentAt ? new Date(inquiry.activeQuote.sentAt).toLocaleString('zh-CN') : '未记录发送时间'}
                    </span>
                  </div>
                )}
                {inquiry.activeQuote?.status === 'accepted' && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">报价确认</span>
                    <span className="text-brand-600 dark:text-brand-500 text-right font-medium">已确认</span>
                  </div>
                )}
                {inquiry.leadTime && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">货期</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right">{inquiry.leadTime}</span>
                  </div>
                )}
                {inquiry.paymentMethod && (
                  <div className="flex justify-between items-start border-b border-gray-50 dark:border-slate-400 pb-2">
                    <span className="text-gray-500 dark:text-gray-400">付款方式</span>
                    <span className="text-gray-800 dark:text-slate-900 text-right font-medium">{translatePaymentMethod(inquiry.paymentMethod)}</span>
                  </div>
                )}
              </div>

              {inquiry.notes && (
                <div className="mt-4 pt-4 border-t border-gray-100 dark:border-slate-400">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">备注</p>
                  <p className="text-sm text-gray-700 dark:text-gray-600">{inquiry.notes}</p>
                </div>
              )}
            </div>

            {parsedLogs.length > 0 && (
              <div className="bg-white dark:bg-slate-200/65 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-400 p-5">
                <h2 className="font-semibold text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-brand-600 dark:text-brand-500" /> 操作记录
                </h2>
                <div className="space-y-4">
                        {parsedLogs.map((log, i) => (
                    <div key={i} className="text-sm">
                      <div className="flex justify-between items-start mb-1">
                        <span className="font-medium text-gray-800 dark:text-slate-900">{log.adminEmail}</span>
                        <span className="text-xs text-gray-400">{new Date(log.time).toLocaleString('zh-CN')}</span>
                      </div>
                      <div className="pl-3 border-l-2 border-gray-100 dark:border-slate-400 space-y-1">
                        {log.items?.map((item: { name?: string; quantity?: number; price?: number | null; leadTime?: string }, j: number) => (
                          <div key={j} className="text-xs text-gray-600 dark:text-gray-500">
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
            <div className="bg-white dark:bg-slate-200/65 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-400 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 dark:border-slate-400 bg-gray-50/50 dark:bg-gray-700/30">
                <h2 className="font-semibold text-gray-800 dark:text-slate-900">询价产品明细</h2>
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
                            {(item.spec || item.unit) && <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">规格：{item.spec || '-'} · 单位：{item.unit || '-'}</div>}
                            {item.isQuickOrder && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-orange-100 dark:bg-orange-500/30 text-orange-600 dark:text-orange-500 mt-0.5">快捷订单</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center text-gray-600 dark:text-gray-500 text-xs">{brand}</td>
                          <td className="px-4 py-3 text-center font-mono text-xs text-gray-500 dark:text-gray-400">{catalogNumber}</td>
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex items-center justify-center w-8 h-6 bg-gray-100 dark:bg-gray-700/50 rounded text-gray-700 dark:text-gray-300 font-medium text-xs">× {qty}</span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            {price != null && price > 0 ? (
                              <span className="text-brand-600 dark:text-brand-500 font-medium">{formatPrice(price)}</span>
                            ) : (
                              <span className="text-xs text-gray-400 dark:text-gray-500">待报价</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center text-xs">
                            <span className="text-gray-500 dark:text-gray-400">
                              {item.customerLeadTime ? `${item.customerLeadTime}天` : '不限'}
                            </span>
                            {item.actualLeadTime ? (
                              <div className="mt-0.5">
                                <span className="text-brand-600 dark:text-brand-500 font-medium">{item.actualLeadTime}天</span>
                                <span className="text-xs text-amber-600 dark:text-amber-500 ml-1">(24h有效)</span>
                              </div>
                            ) : (
                              <div className="mt-0.5 text-gray-400 dark:text-gray-500">实时: -</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-gray-800 dark:text-slate-900">
                            {price != null && price > 0 ? formatPrice(price * qty) : '待报价'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-gray-100 bg-brand-50/30 px-5 py-4 dark:border-slate-400 dark:bg-slate-200/30">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-500 dark:text-gray-400">{inquiry.activeQuote ? '报价合计' : inquiry.hasUnresolvedPricing ? '最终应付金额' : '询价单合计'}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-400 dark:text-gray-500">({parsedItems.length} 项)</span>
                    <span className="text-xl font-bold text-brand-600 dark:text-brand-500">{inquiry.activeQuote ? formatPrice(inquiry.activeQuote.subtotal) : inquiry.hasUnresolvedPricing ? '待报价确认' : formatPrice(inquiry.subtotal)}</span>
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
