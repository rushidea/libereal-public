'use client';

import { StatusDot } from '@/components/ui/StatusDot';
import { formatDate } from '@/components/ui/formatDate';
import { EmptyState } from '@/components/ui/EmptyState';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { LoadingButton } from '@/components/ui/LoadingButton';

import { uiSurfaces } from '@/lib/ui-surfaces';

import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Package, FileText, Check, Clock, ExternalLink } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import LegalConsentModal from '@/components/legal/LegalConsentModal';
import { QuoteAcceptancePreview, QuoteQuantityEditor } from '@/components/account/QuoteQuantityEditor';
import { QuoteQuantityNudgeNotice } from '@/components/account/QuoteQuantityNudge';
import { findQuoteQuantityNudges } from '@/lib/quote-quantity-nudge';
import { customerCanAcceptQuote, effectiveInquiryStatus, quoteIsExpired } from '@/lib/quote-expiry';
import DeclineQuoteDialog from '@/components/account/DeclineQuoteDialog';
import InquiryFeedbackSection from '@/components/account/InquiryFeedbackSection';
import { CheckoutPaymentFields, useCheckoutPointsBalance } from '@/components/checkout/CheckoutPaymentFields';
import { InquiryIdDisplay } from '@/components/InquiryIdDisplay';
import { quoteConfirmSettlementFields } from '@/lib/admin-acting-points';
import { describeCheckoutPayable } from '@/lib/checkout-payment';
import { startAlipayCheckout } from '@/lib/alipay-checkout-client';
import { formatQuoteConfirmError } from '@/lib/credit-summary';

import Breadcrumb from '@/components/Breadcrumb';
import { ORDER_STATUS_LABELS } from '@/lib/order-domain';
import { AccountRecordLoading, AccountRecordState, useAccountNotice } from '@/components/account/AccountRecordState';
import { isInquiryRecord, isLinkedOrderRecord, isRecord } from '@/lib/account-record-view';

interface InquiryItem {
  id?: string;
  isQuickOrder?: boolean;
  name?: string;
  brand?: string;
  catalogNumber?: string;
  product?: {
    name?: string;
    brand?: string;
    catalogNumber?: string;
    promotionalPrice?: number;
    price?: number;
  };
  quantity?: number;
  orderedQty?: number;
  price?: number;
  unit?: string;
  leadTime?: string;
  customerLeadTime?: string | null;
  actualLeadTime?: string | null;
  available?: boolean | null;
  ordered?: boolean;
  locked?: boolean;
  minQuantity?: number | null;
  quantityStep?: number | null;
  category?: string | null;
  subcategory?: string | null;
  type?: string | null;
}

interface Order {
  id: string;
  inquiryId: string;
  email: string;
  items: InquiryItem[];
  subtotal: number;
  status: string;
  paymentMethod?: string;
  createdAt: string;
}

interface Inquiry {
  id: string;
  name: string;
  email: string;
  institution: string;
  department?: string;
  items: InquiryItem[];
  subtotal: number;
  hasUnresolvedPricing?: boolean;
  status: string;
  createdAt: string;
  organizationId?: string | null;
  ownerScope?: 'personal' | 'organization';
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
  orderCount?: number;
  orders?: Order[];
  feedbackSummary?: { totalCount: number; pendingCount: number };
}

const STATUS_CONFIG: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }> = {
  pending_quote: { label: '待报价', tone: 'warning' },
  quote_sent: { label: '已报价', tone: 'success' },
  quote_expired: { label: '已过期', tone: 'warning' },
  closed: { label: '待报价', tone: 'warning' },
  declined: { label: '已放弃', tone: 'neutral' },
};

type AcceptanceSnapshot = { inquiryId: string; quoteId: string; quoteVersion: number; itemIndices: number[]; itemIds: string[]; quantities: number[]; acceptedLegalIds: string[]; actorScope: string; attemptId: string; createdAt: string; paymentFingerprint?: string };
const ACCEPTANCE_STORAGE_PREFIX = 'libereal:pending-acceptance:';
function remainingQuantity(item: InquiryItem) {
  const quoted = item.quantity || 1;
  return Math.max(0, quoted - Math.min(quoted, item.orderedQty ?? (item.ordered ? quoted : 0)));
}
function acceptanceStorageKey(snapshot: AcceptanceSnapshot) {
  return `${ACCEPTANCE_STORAGE_PREFIX}${encodeURIComponent(snapshot.actorScope)}:${snapshot.inquiryId}:${snapshot.quoteId}:v${snapshot.quoteVersion}:${snapshot.itemIds.join(',')}:${snapshot.quantities.join(',')}`;
}
function validAcceptanceSnapshot(snapshot: AcceptanceSnapshot, items: InquiryItem[]) {
  return Array.isArray(snapshot.itemIndices) && Array.isArray(snapshot.itemIds) && Array.isArray(snapshot.quantities)
    && snapshot.itemIndices.length > 0 && snapshot.itemIndices.length === snapshot.itemIds.length && snapshot.itemIndices.length === snapshot.quantities.length
    && snapshot.itemIndices.every((idx, n) => Number.isInteger(idx) && idx >= 0 && idx < items.length && snapshot.itemIds[n] === (items[idx].id ?? String(idx)) && Number.isInteger(snapshot.quantities[n]) && snapshot.quantities[n] > 0)
    && new Set(snapshot.itemIndices).size === snapshot.itemIndices.length && Array.isArray(snapshot.acceptedLegalIds) && snapshot.acceptedLegalIds.every((id) => typeof id === 'string')
    && typeof snapshot.actorScope === 'string' && snapshot.actorScope.length > 0 && typeof snapshot.attemptId === 'string' && snapshot.attemptId.length > 0;
}
function removeAcceptanceSnapshots(inquiryId: string) {
  if (typeof window === 'undefined') return;
  for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
    const key = window.sessionStorage.key(i);
    if (key?.includes(`:${inquiryId}:`)) { try { window.sessionStorage.removeItem(key); } catch {} }
  }
}

type QuoteIdentity = { inquiryId: string; quoteId: string; version: number };
type QuoteConfirmation = QuoteIdentity & { itemIndices: number[]; itemIds: string[] };

function quoteIdentity(inquiry: Inquiry): QuoteIdentity | null {
  const quote = inquiry.activeQuote;
  return quote ? { inquiryId: inquiry.id, quoteId: quote.id, version: quote.version } : null;
}

function matchesQuoteIdentity(identity: QuoteIdentity, inquiry?: Inquiry): boolean {
  return inquiry?.id === identity.inquiryId && inquiry.activeQuote?.id === identity.quoteId
    && inquiry.activeQuote.version === identity.version;
}

export default function MyInquiriesPage() {
  const { data: session, status } = useSession();
  if (status === 'loading') return <AccountRecordLoading shape="list" message="正在加载询价…" />;
  if (status !== 'authenticated' || !session) {
    return (
      <div className="min-h-screen libereal-service-page flex items-center justify-center px-4">
        <AccountRecordState message="请先登录查看您的询价记录" back={{ href: '/login', label: '前往登录' }} />
      </div>
    );
  }
  return <MyInquiries key={JSON.stringify([session.user?.id, session.user?.email, session.user?.role])} session={session} />;
}

function MyInquiries({ session }: { session: NonNullable<ReturnType<typeof useSession>['data']> }) {
  const router = useRouter();
  useMarkNotificationModuleRead('inquiries');
  const actorRole = session?.user?.role;
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const latestInquiries = useRef<Inquiry[]>([]);
  const confirmationQuote = useRef<QuoteConfirmation | null>(null);
  const submissionPending = useRef(false);
  const [declineQuote, setDeclineQuote] = useState<QuoteIdentity | null>(null);
  const [quoteNotice, setQuoteNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [orderLinksError, setOrderLinksError] = useState(false);
  const loadingRequest = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [acceptanceAttempts, setAcceptanceAttempts] = useState<Record<string, AcceptanceSnapshot>>({});
  const acceptanceAttemptsRef = useRef<Record<string, AcceptanceSnapshot>>({});
  const [submitting, setSubmitting] = useState(false);
  const [quotePaymentMethod, setQuotePaymentMethod] = useState('');
  const [personalPoints, setPersonalPoints] = useState(0);
  const [groupPoints, setGroupPoints] = useState(0);
  const pointsBalance = useCheckoutPointsBalance();
  const [selectedItems, setSelectedItems] = useState<Record<string, Set<number>>>({});
  const [editedQuantities, setEditedQuantities] = useState<Record<string, Record<number, number>>>({});
  const [inquiryOrders, setInquiryOrders] = useState<Record<string, Order[]>>({});
  const actorScope = (inq: Inquiry) => `${session?.user?.id || session?.user?.email || 'unknown'}:${inq.ownerScope || 'personal'}:${inq.organizationId || ''}`;

  function closeStaleConfirmation() {
    confirmationQuote.current = null;
    setShowConfirmModal(false);
    setShowLegalModal(false);
    setQuoteNotice('报价已更新，请重新确认。');
  }

  async function fetchInquiries(options?: { silent?: boolean }) {
    if (!mounted.current) return;
    loadingRequest.current?.abort();
    const controller = new AbortController();
    loadingRequest.current = controller;
    const { signal } = controller;
    if (!options?.silent) {
      setLoading(true);
      setLoadError(false);
    }
    try {
      const res = await fetch('/api/my-orders', { cache: 'no-store', signal });
      if (!res.ok) throw new Error('Could not load inquiries');
      const data: unknown = await res.json();
      if (!isRecord(data) || 'error' in data || !Array.isArray(data.inquiries) || !data.inquiries.every(isInquiryRecord)) {
        throw new Error('Invalid inquiries response');
      }
      if (signal.aborted) return;
      const freshInquiries = data.inquiries as Inquiry[];
      const byId = new Map(freshInquiries.map((inquiry) => [inquiry.id, inquiry]));
      const changedQuotes = latestInquiries.current.flatMap((inquiry) => {
        const previous = quoteIdentity(inquiry);
        return previous && !matchesQuoteIdentity(previous, byId.get(previous.inquiryId)) ? [inquiry.id] : [];
      });
      latestInquiries.current = freshInquiries;
      setInquiries(freshInquiries);
      setSelectedInquiry((current) => current ? byId.get(current.id) ?? null : null);
      setDeclineQuote((current) => current && matchesQuoteIdentity(current, byId.get(current.inquiryId)) ? current : null);
      setLoadError(false);
      if (changedQuotes.length) {
        for (const id of changedQuotes) delete acceptanceAttemptsRef.current[id];
        const changed = new Set(changedQuotes);
        setAcceptanceAttempts((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !changed.has(id))));
        setSelectedItems((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !changed.has(id))));
        setEditedQuantities((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !changed.has(id))));
      }
      const reviewed = confirmationQuote.current;
      if (reviewed && !matchesQuoteIdentity(reviewed, byId.get(reviewed.inquiryId))) closeStaleConfirmation();
      if (typeof window !== 'undefined') freshInquiries.forEach((inq) => {
        const quote = inq.activeQuote;
        if (!quote || acceptanceAttemptsRef.current[inq.id]) return;
        for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
          const key = window.sessionStorage.key(i);
          if (!key?.startsWith(ACCEPTANCE_STORAGE_PREFIX) || !key.includes(`:${inq.id}:`)) continue;
          try {
            const snapshot = JSON.parse(window.sessionStorage.getItem(key) || '') as AcceptanceSnapshot;
            if (snapshot.quoteId === quote.id && snapshot.quoteVersion === quote.version && snapshot.actorScope === actorScope(inq) && validAcceptanceSnapshot(snapshot, quote.items)) {
              acceptanceAttemptsRef.current[inq.id] = snapshot;
              setAcceptanceAttempts((prev) => ({ ...prev, [inq.id]: snapshot }));
              setSelectedItems((prev) => ({ ...prev, [inq.id]: new Set(snapshot.itemIndices) }));
              setEditedQuantities((prev) => ({ ...prev, [inq.id]: Object.fromEntries(snapshot.itemIndices.map((idx, n) => [idx, snapshot.quantities[n]])) }));
              break;
            }
          } catch { try { window.sessionStorage.removeItem(key); } catch {} }
        }
      });

      const inqsWithOrders = freshInquiries.filter((inq) => (inq.orderCount || 0) > 0);
      const orderResults = await Promise.allSettled(inqsWithOrders.map(async (inq) => {
        const response = await fetch(`/api/orders/${encodeURIComponent(inq.id)}/confirm-items`, { cache: 'no-store', signal });
        if (!response.ok) throw new Error('Could not load related orders');
        const data: unknown = await response.json();
        if (!isRecord(data) || !Array.isArray(data.orders) || !data.orders.every((order) => isLinkedOrderRecord(order, inq.id))) {
          throw new Error('Invalid related orders response');
        }
        return [inq.id, data.orders as Order[]] as const;
      }));
      if (signal.aborted) return;
      const relatedOrders = orderResults.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      setInquiryOrders(Object.fromEntries(relatedOrders));
      setOrderLinksError(relatedOrders.length < inqsWithOrders.length);
    } catch {
      if (!signal.aborted) setLoadError(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }

  const loadInitialInquiries = useEffectEvent(() => { void fetchInquiries(); });
  useEffect(() => {
    mounted.current = true;
    let active = true;
    queueMicrotask(() => { if (active) loadInitialInquiries(); });
    return () => {
      active = false;
      mounted.current = false;
      loadingRequest.current?.abort();
    };
  }, []);

  function formatPrice(price: number) {
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);
  }

  function parseItems(items: InquiryItem[]): InquiryItem[] { return items; }

  function toggleItem(inquiryId: string, idx: number) {
    setSelectedItems(prev => {
      const copy = { ...prev };
      if (!copy[inquiryId]) copy[inquiryId] = new Set();
      const set = new Set(copy[inquiryId]);
      if (set.has(idx)) set.delete(idx);
      else set.add(idx);
      copy[inquiryId] = set;
      return copy;
    });
  }

  function selectAll(inquiryId: string, items: InquiryItem[]) {
    if (acceptanceAttemptsRef.current[inquiryId]) return;
    const selectableIndices = items
      .map((item, idx) => ((item.orderedQty ?? (item.ordered ? item.quantity || 1 : 0)) < (item.quantity || 1) && item.available !== false && item.price != null) ? idx : -1)
      .filter(idx => idx >= 0);
    setSelectedItems(prev => ({
      ...prev,
      [inquiryId]: new Set(selectableIndices),
    }));
  }

  function clearSelection(inquiryId: string, force = false) {
    if (acceptanceAttemptsRef.current[inquiryId] && !force) return;
    setSelectedItems(prev => {
      const copy = { ...prev };
      delete copy[inquiryId];
      return copy;
    });
    setEditedQuantities(prev => {
      const copy = { ...prev };
      delete copy[inquiryId];
      return copy;
    });
    delete acceptanceAttemptsRef.current[inquiryId];
    removeAcceptanceSnapshots(inquiryId);
    setAcceptanceAttempts(prev => { const next = { ...prev }; delete next[inquiryId]; return next; });
  }

  function getItemQty(inquiryId: string, idx: number, defaultQty: number) {
    return editedQuantities[inquiryId]?.[idx] ?? defaultQty;
  }

  function setItemQty(inquiryId: string, idx: number, qty: number) {
    setEditedQuantities(prev => {
      const copy = { ...prev };
      if (!copy[inquiryId]) copy[inquiryId] = {};
      copy[inquiryId][idx] = qty;
      return { ...copy };
    });
  }

  function openQuoteConfirmation(inquiry: Inquiry) {
    const quote = inquiry.activeQuote;
    const identity = quoteIdentity(inquiry);
    const itemIndices = Array.from(selectedItems[inquiry.id] ?? []);
    if (!quote || !identity || !itemIndices.length || submissionPending.current || confirmationQuote.current) return;
    if (!matchesQuoteIdentity(identity, latestInquiries.current.find((current) => current.id === inquiry.id))) {
      closeStaleConfirmation();
      return;
    }
    confirmationQuote.current = { ...identity, itemIndices, itemIds: itemIndices.map((index) => quote.items[index]?.id ?? String(index)) };
    setQuoteNotice('');
    clearNotice();
    setSelectedInquiry(inquiry);
    setShowConfirmModal(true);
  }

  async function submitOrder(acceptedLegalIds: string[]) {
    if (submissionPending.current) return;
    const reviewed = confirmationQuote.current;
    if (!reviewed) return;
    const { inquiryId, itemIndices, itemIds } = reviewed;
    const currentInquiry = latestInquiries.current.find((inquiry) => inquiry.id === inquiryId);
    const quote = currentInquiry?.activeQuote;
    if (!currentInquiry || !quote || !matchesQuoteIdentity(reviewed, currentInquiry)
      || itemIndices.some((index, position) => !quote.items[index] || (quote.items[index].id ?? String(index)) !== itemIds[position])) {
      closeStaleConfirmation();
      return;
    }
    submissionPending.current = true;
    confirmationQuote.current = null;
    setSubmitting(true);
    try {
      const quantities = editedQuantities[inquiryId] || {};
      const quantityVector = itemIndices.map((idx) => quantities[idx] ?? remainingQuantity(quote.items[idx]));
      const requestQuantities = Object.fromEntries(itemIndices.map((idx, n) => [idx, quantityVector[n]]));
      const currentAttempt = acceptanceAttemptsRef.current[inquiryId];
      const normalizedLegalIds = [...new Set(acceptedLegalIds)].sort();
      const settlement = quoteConfirmSettlementFields({
        actorRole,
        paymentMethod: quotePaymentMethod,
        personalPoints,
        groupPoints,
        groupId: pointsBalance?.group?.usable ? pointsBalance.group.id : undefined,
      });
      const groupId = settlement.groupId ?? '';
      const paymentFingerprint = JSON.stringify({ method: settlement.paymentMethod, personalPoints: settlement.personalPoints, groupPoints: settlement.groupPoints, groupId });
      const matches = currentAttempt
        && currentAttempt.quoteId === quote.id && currentAttempt.quoteVersion === quote.version
        && JSON.stringify(currentAttempt.itemIndices) === JSON.stringify(itemIndices)
        && JSON.stringify(currentAttempt.quantities) === JSON.stringify(quantityVector)
        && JSON.stringify(currentAttempt.acceptedLegalIds) === JSON.stringify(normalizedLegalIds)
        && currentAttempt.paymentFingerprint === paymentFingerprint;
      const attemptId = matches ? currentAttempt.attemptId : `quote-${inquiryId}-${quote.id}-${quote.version}-${crypto.randomUUID()}`;
      if (!matches) {
        const attempt = { inquiryId, quoteId: quote.id, quoteVersion: quote.version, itemIndices: [...itemIndices], itemIds: itemIndices.map((idx) => quote.items[idx]?.id ?? String(idx)), quantities: [...quantityVector], acceptedLegalIds: normalizedLegalIds, actorScope: actorScope(currentInquiry), attemptId, createdAt: new Date().toISOString(), paymentFingerprint };
        removeAcceptanceSnapshots(inquiryId);
        try { window.sessionStorage.setItem(acceptanceStorageKey(attempt), JSON.stringify(attempt)); } catch {}
        acceptanceAttemptsRef.current[inquiryId] = attempt;
        setAcceptanceAttempts(prev => ({ ...prev, [inquiryId]: attempt }));
      }
      const res = await fetch(`/api/orders/${inquiryId}/confirm-items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attemptId },
        body: JSON.stringify({
          itemIndices,
          quantities: requestQuantities,
          quoteId: quote?.id,
          quoteVersion: quote?.version,
          acceptanceAttemptId: attemptId,
          acceptedLegalIds,
          paymentMethod: settlement.paymentMethod || undefined,
          personalPoints: settlement.personalPoints,
          groupPoints: settlement.groupPoints,
          groupId: settlement.groupId,
        }),
      });
      if (res.ok) {
        const data = await res.json() as { orderId?: string };
        if (!mounted.current) return;
        setShowConfirmModal(false);
        delete acceptanceAttemptsRef.current[inquiryId];
        setAcceptanceAttempts(prev => { const next = { ...prev }; delete next[inquiryId]; return next; });
        clearSelection(inquiryId, true);
        if (data.orderId && quotePaymentMethod === 'alipay') {
          try {
            await startAlipayCheckout(data.orderId);
            return;
          } catch (payError) {
            if (!mounted.current) return;
            showNotice(payError instanceof Error ? payError.message : '支付宝支付创建失败');
          }
        }
        if (data.orderId) router.push(`/account/orders/${encodeURIComponent(data.orderId)}`);
        else await fetchInquiries();
      } else {
        const err = await res.json();
        const code = typeof err.code === 'string' ? err.code : null;
        if (code === 'QUOTE_STALE' || code === 'QUOTE_EXPIRED' || code === 'QUOTE_NOT_ACTIONABLE' || code === 'QUOTE_VERSION_CONFLICT' || res.status === 400 || res.status === 409) {
          await fetchInquiries();
        }
        if (mounted.current) showNotice(formatQuoteConfirmError(err, res.status));
      }
    } catch (e) {
      console.error(e);
      if (mounted.current) showNotice('提交失败');
    } finally {
      submissionPending.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  if (loading) return <AccountRecordLoading shape="list" message="正在加载询价…" />;

  const quoteSentCount = inquiries.filter((inquiry) => customerCanAcceptQuote({
    inquiryStatus: inquiry.status,
    quote: inquiry.activeQuote,
  })).length;

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 pb-8">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '我的询价' }
        ]} />

        <div className="mb-4 bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <FileText className={`${uiSurfaces.textInteractive}`} size={22} />
              <div>
                <h1 className="text-[length:var(--type-display)] font-medium text-gray-900 dark:text-slate-900">我的询价</h1>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">管理您的询价记录</p>
              </div>
            </div>
            {!loadError && quoteSentCount > 0 && (
              <span className="text-[length:var(--type-meta)] bg-amber-100 dark:bg-amber-500/30 text-amber-800 dark:text-amber-100 px-3 py-1 rounded-full">
                {quoteSentCount} 条新报价待确认
              </span>
            )}
          </div>
        </div>

        {notice && <div className="mb-4">{notice}</div>}
        {quoteNotice && <p role="alert" className="mb-4 rounded-brand border border-brand-200 px-4 py-3 text-[length:var(--type-body)]">{quoteNotice}</p>}
        {orderLinksError && !loadError && (
          <div className="mb-4"><AccountRecordState message="部分关联订单暂时加载失败。" onRetry={() => void fetchInquiries()} /></div>
        )}
        {loadError ? (
          <AccountRecordState message="询价暂时加载失败，请重试。" onRetry={() => void fetchInquiries()} />
        ) : inquiries.length === 0 ? (
          <EmptyState title="暂无询价记录" icon={<Package className="size-5" />} secondaryAction={{ href: "/", label: "去逛逛" }} className={uiSurfaces.panel} />
        ) : (
          <div className="space-y-4">
            {inquiries.map((inquiry) => {
              const items = parseItems(inquiry.activeQuote?.items ?? inquiry.items);
              const quoteExpired = Boolean(inquiry.activeQuote && quoteIsExpired(inquiry.activeQuote));
              const quoteOpen = customerCanAcceptQuote({ inquiryStatus: inquiry.status, quote: inquiry.activeQuote });
              const statusCfg = STATUS_CONFIG[effectiveInquiryStatus(inquiry.status, inquiry.activeQuote)] || STATUS_CONFIG['pending_quote'];
              const linkedOrders = inquiryOrders[inquiry.id] || [];

              return (
                <div
                  key={inquiry.id}
                  className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 overflow-hidden hover:shadow-md transition-shadow"
                >
                  <div
                    className="p-6 cursor-pointer"
                    onClick={() => setSelectedInquiry(selectedInquiry?.id === inquiry.id ? null : inquiry)}
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <InquiryIdDisplay id={inquiry.id} className="text-gray-800 dark:text-slate-900" />
                          <StatusDot label={statusCfg.label} tone={statusCfg.tone} />
                          {inquiry.ownerScope === 'organization' && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[length:var(--type-meta)] font-medium text-blue-700">组织采购</span>}
                          {linkedOrders.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[length:var(--type-meta)] font-medium bg-blue-100 dark:bg-blue-500/30 text-blue-800 dark:text-blue-100">
                              <ExternalLink className="w-3 h-3" />
                              {linkedOrders.length} 张订单
                            </span>
                          )}
                        </div>
                        <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]"><RelativeTime value={inquiry.createdAt} /></p>
                      </div>
                      <div className="text-right">
                          <p className={`tabular-nums text-[length:var(--type-card-title)] font-medium ${uiSurfaces.textInteractive}`}>{inquiry.hasUnresolvedPricing ? '待报价确认' : formatPrice(inquiry.activeQuote?.subtotal ?? inquiry.subtotal)}</p>
                        <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{inquiry.hasUnresolvedPricing ? '已知价仅作部分小计' : `${items.length} 种产品`}</p>
                      </div>
                    </div>
                    <p className="text-[length:var(--type-body)] text-gray-600">{inquiry.institution}</p>
                  </div>

                  {selectedInquiry?.id === inquiry.id && (
                    <div className="border-t border-gray-100 dark:border-slate-400 bg-gray-50/50 dark:bg-gray-700/30 p-6">
                      {quoteExpired && inquiry.activeQuote && (
                        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/40 dark:bg-amber-500/15">
                          <div className="mb-2 flex items-center gap-2 text-amber-800 dark:text-amber-100">
                            <Clock className="w-5 h-5" />
                            <p className="font-medium">报价已过期</p>
                          </div>
                          <p className="text-[length:var(--type-body)] text-amber-800/80 dark:text-amber-100/80">
                            报价版本：v{inquiry.activeQuote.version} · 有效期：{inquiry.activeQuote.validUntil ? formatDate(inquiry.activeQuote.validUntil) : '未提供'}
                          </p>
                        </div>
                      )}

                      {quoteOpen && inquiry.activeQuote && (
                        <div className="mb-4 p-4 bg-brand-50 dark:bg-brand-500/20 border border-brand-200 dark:border-brand-500/40 rounded-xl">
                          <div className={`flex items-center gap-2 ${uiSurfaces.textInteractive} mb-2`}>
                            <FileText className="w-5 h-5" />
                            <p className="font-medium">您的询价已收到报价</p>
                          </div>
                          <p className={`text-[length:var(--type-body)] ${uiSurfaces.textInteractive}/80 ${uiSurfaces.textInteractive}/70`}>
                            报价版本：v{inquiry.activeQuote.version} · 报价时间：{inquiry.activeQuote.sentAt ? formatDate(inquiry.activeQuote.sentAt) : '-'}
                          </p>
                        </div>
                      )}

                      {linkedOrders.length > 0 && (
                        <div className="mb-4">
                          <p className="text-[length:var(--type-body)] font-medium text-gray-700 dark:text-gray-600 mb-2">已生成的订单</p>
                          <div className="space-y-2">
                            {linkedOrders.map(order => (
                              <Link
                                key={order.id}
                                href={`/account/orders/${encodeURIComponent(order.id)}`}
                                className={`flex items-center justify-between p-3 bg-blue-50 dark:bg-blue-500/20 border border-blue-200 dark:border-blue-500/40 rounded-xl hover:bg-blue-100 dark:hover:bg-blue-500/30 transition-colors min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                              >
                                <div className="flex items-center gap-2">
                                  <Package className="w-4 h-4 text-blue-600 dark:text-blue-500" />
                                  <span className="text-[length:var(--type-body)] font-mono text-blue-800 dark:text-blue-100">{order.id}</span>
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[length:var(--type-meta)] font-medium ${
 order.status === 'pending' ? 'bg-amber-100 dark:bg-amber-500/30 text-amber-800 dark:text-amber-100' :
 order.status === 'confirmed' ? 'bg-blue-100 dark:bg-blue-500/30 text-blue-800 dark:text-blue-100' :
 order.status === 'shipped' ? 'bg-purple-100 dark:bg-purple-500/30 text-purple-700 dark:text-purple-600' :
 'bg-brand-100 dark:bg-brand-500/30 text-[var(--brand-color-text-interactive)]'
 }`}>
                                    {(ORDER_STATUS_LABELS as Record<string, string>)[order.status] || order.status}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="tabular-nums text-[length:var(--type-body)] font-medium text-blue-800 dark:text-blue-100">{formatPrice(order.subtotal)}</span>
                                  <ExternalLink className="w-4 h-4 text-blue-600 dark:text-blue-500" />
                                </div>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}

                      {quoteOpen && (
                        <div className="mb-3 flex items-center justify-between">
                          <p className="text-[length:var(--type-body)] font-medium text-gray-700 dark:text-gray-600">
                            选择产品生成订单（已选 {selectedItems[inquiry.id]?.size || 0} 种）
                          </p>
                          <div className="flex gap-2">
                            <button
                              onClick={(e) => { e.stopPropagation(); selectAll(inquiry.id, items); }}
                              className={`text-[length:var(--type-meta)] text-blue-600 dark:text-blue-500 hover:text-blue-700 dark:hover:text-blue-600 underline min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              全选
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); clearSelection(inquiry.id); }}
                              className={`text-[length:var(--type-meta)] text-gray-500 hover:text-gray-700 dark:hover:text-gray-600 underline min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              清除
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="space-y-3">
                        {items.map((item, i) => {
                          // 支持两种数据结构：
                          // 1. 平铺结构（来自 /api/inquiry 创建的询价单）
                          // 2. 嵌套结构（来自产品列表/快速下单）
                          const isQuick = item.isQuickOrder;
                          const productInfo = (item.product && typeof item.product === 'object') ? item.product : null;
                          const name = isQuick ? item.name : (item.name || productInfo?.name);
                          const brand = isQuick ? item.brand : (item.brand || productInfo?.brand);
                          const catNum = isQuick ? item.catalogNumber : (item.catalogNumber || productInfo?.catalogNumber);
                          const price = isQuick
                            ? item.price
                            : (item.price ?? productInfo?.promotionalPrice ?? productInfo?.price);
                          const qty = item.quantity || 1;
                          const quotedQty = qty;
                          const alreadyAccepted = Math.min(quotedQty, item.orderedQty ?? (item.ordered ? quotedQty : 0));
                          const remaining = Math.max(0, quotedQty - alreadyAccepted);
                          const leadTime = item.actualLeadTime || item.customerLeadTime || item.leadTime;
                          const isOrdered = remaining === 0;
                          const isSelected = selectedItems[inquiry.id]?.has(i) || false;
                          const canEdit = quoteOpen && price != null && remaining > 0 && item.available !== false && !item.locked;
                          const canSelect = canEdit;
                          const finalQty = getItemQty(inquiry.id, i, remaining);
                          const subtotal = (price || 0) * finalQty;
                          const needsQuote = !price || price === 0;

                          return (
                            <div
                              key={i}
                              className={`bg-white dark:bg-slate-200/75 rounded-xl border transition-colors ${
 canSelect ? 'cursor-pointer' : ''
 } ${
 isOrdered ? 'border-gray-200 dark:border-slate-400 bg-gray-50/50 dark:bg-slate-700/50 opacity-70' :
 isSelected ? 'border-brand-300 dark:border-brand-500 bg-brand-50/50 dark:bg-brand-500/20' : 'border-gray-100 dark:border-slate-400'
 }`}
                              onClick={() => canSelect && !acceptanceAttempts[inquiry.id] ? toggleItem(inquiry.id, i) : undefined}
                            >
                              <div className="p-4 flex items-center gap-3">
                                {canSelect && (
                                  <div className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
 isSelected ? 'bg-brand-500 dark:bg-brand-600 border-brand-500 dark:border-brand-600' : 'border-gray-300 dark:border-slate-400'
 }`}>
                                    {isSelected && <Check className="w-3 h-3 text-white" />}
                                  </div>
                                )}

                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-[length:var(--type-body)] font-medium text-gray-900 dark:text-slate-900 truncate">{name || '未知产品'}</p>
                                    {isOrdered && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[length:var(--type-meta)] font-medium bg-gray-200 dark:bg-gray-600/50 text-gray-500 whitespace-nowrap">
                                        已转订单
                                      </span>
                                    )}
                                    {needsQuote && !isOrdered && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[length:var(--type-meta)] font-medium bg-amber-100 dark:bg-amber-500/30 text-amber-800 dark:text-amber-100 whitespace-nowrap">
                                        待报价
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[length:var(--type-meta)] text-gray-500 mt-0.5 truncate">{brand} · {catNum}</p>
                                </div>

                                <div className="text-right flex-shrink-0">
                                  {needsQuote ? (
                                    <p className="text-[length:var(--type-body)] font-medium text-amber-800 dark:text-amber-100">待报价</p>
                                  ) : (
                                    <p className="tabular-nums text-[length:var(--type-body)] font-medium text-gray-800 dark:text-slate-900">{formatPrice(subtotal)}</p>
                                  )}
                                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">×{finalQty}</p>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-3 border-t border-gray-100 px-4 pb-4 pt-3 text-[length:var(--type-card-body)] tabular-nums sm:grid-cols-4 dark:border-slate-400">
                                <div>
                                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-1">单价</p>
                                  <p className={`font-medium ${needsQuote ? 'text-amber-800 dark:text-amber-100' : '${uiSurfaces.textInteractive}'}`}>
                                    {needsQuote ? '待报价' : formatPrice(price)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-1">数量</p>
                                  {canEdit ? (
                                    <QuoteQuantityEditor
                                      quotedQuantity={quotedQty}
                                      orderedQty={alreadyAccepted}
                                      minQuantity={item.minQuantity}
                                      quantityStep={item.quantityStep}
                                      value={finalQty}
                                      disabled={Boolean(acceptanceAttempts[inquiry.id])}
                                      onChange={(qty) => setItemQty(inquiry.id, i, qty)}
                                      className="w-20 px-2 py-1 border border-gray-200 dark:border-slate-400 rounded-lg text-[length:var(--type-body)] font-medium text-gray-700 dark:text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-400"
                                    />
                                  ) : (
                                    <p className="font-medium text-gray-700 dark:text-slate-900">{finalQty}</p>
                                  )}
                                </div>
                                <div>
                                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-1">接受情况</p>
                                  <p className="text-[length:var(--type-meta)] font-medium text-gray-600">报价 {quotedQty} · 已接受 {alreadyAccepted} · 剩余 {remaining}</p>
                                </div>
                                <div>
                                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-1">货期</p>
                                  <p className="font-medium text-gray-700 dark:text-slate-900 text-[length:var(--type-meta)]">{leadTime || '-'}</p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {quoteExpired && inquiry.activeQuote && (
                        <div className="mt-4 border-t border-gray-200 pt-4 dark:border-slate-400">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-[length:var(--type-body)] text-gray-600">报价已过期，不能再接受。可以放弃该报价，或等待重新报价。</p>
                            <button
                              type="button"
                              data-testid="decline-quote-button"
                              onClick={(e) => { e.stopPropagation(); setDeclineQuote(quoteIdentity(inquiry)); }}
                              className={`min-h-[44px] w-full rounded-xl border border-gray-300 px-4 py-2.5 text-[length:var(--type-body)] font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dark:border-slate-500 dark:text-slate-900 dark:hover:bg-slate-300/50 sm:w-auto min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              放弃
                            </button>
                          </div>
                        </div>
                      )}

                      {(quoteOpen || acceptanceAttempts[inquiry.id]) && (
                        <div className="mt-4 pt-4 border-t border-gray-200 dark:border-slate-400">
                          {(() => {
                            const selId = selectedItems[inquiry.id];
                            const selCount = selId?.size || 0;
                            const selected = items.map((item, idx) => ({ item, idx })).filter(({ idx }) => selId?.has(idx));
                            const selQty = selected.reduce((sum, { item, idx }) => sum + getItemQty(inquiry.id, idx, remainingQuantity(item)), 0);
                            const selTotal = selCount > 0 ? selected
                              .reduce((sum, { item, idx }) => {
                                const p = item.price ?? (item.product?.promotionalPrice ?? item.product?.price);
                                return sum + (p || 0) * getItemQty(inquiry.id, idx, remainingQuantity(item));
                              }, 0) : 0;

                            return (
                              <div className="flex items-center justify-between gap-4">
                                <div>
                                  <p className="font-medium text-gray-700 dark:text-gray-600">已选产品小计</p>
                                  <p className={`tabular-nums text-[length:var(--type-section)] font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(selTotal)}</p>
                                  {selCount > 0 && <p className="text-[length:var(--type-meta)] text-gray-500">本次接受 {selQty} 件 · {selCount} 种产品</p>}
                                </div>
                                <div className="flex items-center gap-3">
                                  {selCount > 0 && (
                                    <button
                                      onClick={(e) => { e.stopPropagation(); clearSelection(inquiry.id); }}
                                      className={`text-[length:var(--type-body)] text-gray-500 hover:text-gray-700 dark:hover:text-gray-600 underline min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                                    >
                                      清除选择
                                    </button>
                                  )}
                                  {inquiry.activeQuote?.status === 'sent' && linkedOrders.length === 0 && items.every((line) => (line.orderedQty ?? (line.ordered ? line.quantity || 1 : 0)) === 0) && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); setDeclineQuote(quoteIdentity(inquiry)); }}
                                      className={`text-[length:var(--type-body)] text-gray-600 underline min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                                    >
                                      放弃报价
                                    </button>
                                  )}
                                  <button
                                    onClick={(e) => { e.stopPropagation(); openQuoteConfirmation(inquiry); }}
                                    disabled={selCount === 0 || submitting}
                                    className={`bg-brand-500 hover:bg-brand-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-[length:var(--type-body)] font-medium px-6 py-2.5 rounded-xl transition-colors min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                                  >
                                    确认提交订单 ({selCount})
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      <div className="mt-4">
                        <InquiryFeedbackSection
                          inquiryId={inquiry.id}
                          inquiryStatus={inquiry.status}
                          activeQuote={inquiry.activeQuote}
                          onSubmitted={() => { void fetchInquiries({ silent: true }); }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {showConfirmModal && selectedInquiry && (() => {
        const items = parseItems(selectedInquiry.activeQuote?.items ?? selectedInquiry.items);
        const selId = selectedItems[selectedInquiry.id];
        const selItems = items.map((item, idx) => ({ item, idx })).filter(({ idx }) => selId?.has(idx));
        const selTotal = selItems.reduce((sum, { item, idx }) => {
          return sum + (item.price || 0) * getItemQty(selectedInquiry.id, idx, remainingQuantity(item));
        }, 0);
        const settlement = quoteConfirmSettlementFields({
          actorRole,
          paymentMethod: quotePaymentMethod,
          personalPoints,
          groupPoints,
          groupId: pointsBalance?.group?.usable ? pointsBalance.group.id : undefined,
        });
        const payable = describeCheckoutPayable({
          goodsSubtotal: selTotal,
          paymentMethod: quotePaymentMethod,
          personalPoints: settlement.personalPoints,
          groupPoints: settlement.groupPoints,
        });
        const quantityNudges = findQuoteQuantityNudges(selItems.map(({ item, idx }) => ({
          key: item.id || String(idx),
          name: item.name,
          catalogNumber: item.catalogNumber,
          quantity: getItemQty(selectedInquiry.id, idx, remainingQuantity(item)),
          category: item.category,
          subcategory: item.subcategory,
          type: item.type,
        })));

        return (
          <div className="fixed inset-0 z-site-overlay flex justify-center overflow-y-auto bg-black/40 px-4 pb-4 pt-[calc(var(--site-header-height)+var(--site-header-gap))]">
            <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-xl p-6 max-w-2xl w-full mx-4 my-4">
              <h3 className="mb-2 text-[length:var(--type-section)] font-medium text-gray-900 dark:text-slate-900">确认提交订单</h3>
              <p className="text-[length:var(--type-body)] text-gray-600 mb-4">
                {actorRole === 'admin'
                  ? `你正在代客户接受报价 v${selectedInquiry.activeQuote?.version}。请核对报价编号、商品、规格、数量与金额。本次选择将转为独立订单。数量可以多于报价，按报价单价计。积分由客户在结算时自行选择，此处不能代扣。`
                  : `你正在接受报价 v${selectedInquiry.activeQuote?.version}。确认前请核对报价编号、商品、规格、数量与金额；本次选择将转为独立订单。数量可以多于报价，按报价单价计。积分可与支付宝或其他付款方式组合抵扣。`}
              </p>
              <QuoteQuantityNudgeNotice nudges={quantityNudges} />
              <QuoteAcceptancePreview lines={selItems.map(({ item, idx }) => ({
                name: item.name || item.product?.name || '产品',
                quotedQuantity: item.quantity || 1,
                quantity: getItemQty(selectedInquiry.id, idx, remainingQuantity(item)),
                unitPrice: item.price || 0,
              }))} />
              <CheckoutPaymentFields
                paymentMethod={quotePaymentMethod}
                onPaymentMethodChange={setQuotePaymentMethod}
                personalPoints={settlement.personalPoints}
                onPersonalPointsChange={setPersonalPoints}
                groupPoints={settlement.groupPoints}
                onGroupPointsChange={setGroupPoints}
                pointsBalance={pointsBalance}
                pointsDiscount={payable.pointsDiscount}
                showPointsSection={actorRole !== 'admin'}
                compact
              />
              <div className="bg-brand-50 dark:bg-brand-500/20 rounded-xl p-3 mb-4">
                <p className={`break-words text-[length:var(--type-body)] tabular-nums ${uiSurfaces.textInteractive}`}>
                  报价 {selectedInquiry.activeQuote?.id} · 商品 {formatPrice(selTotal)} · 应付 <span className="tabular-nums font-medium">{formatPrice(payable.payable)}</span>
                </p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => { confirmationQuote.current = null; setShowConfirmModal(false); }}
                  className={`flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-slate-400 text-gray-600 dark:text-gray-600 text-[length:var(--type-body)] font-medium hover:bg-gray-50 dark:hover:bg-gray-400/20 transition-colors min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                >
                  取消
                </button>
                <LoadingButton
                  onClick={() => { setShowConfirmModal(false); setShowLegalModal(true); }}
                  disabled={submitting || !quotePaymentMethod}
                  className={`flex-1 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
                  loading={submitting}
                  loadingLabel="提交中…"
                >
                  确认提交
                </LoadingButton>
              </div>
            </div>
          </div>
        );
      })()}

      <LegalConsentModal
        open={showLegalModal}
        onClose={() => { confirmationQuote.current = null; setShowLegalModal(false); }}
        onConfirm={async (acceptedIds) => {
          setShowLegalModal(false);
          const reviewed = confirmationQuote.current;
          if (!reviewed) return;
          const persisted = acceptanceAttemptsRef.current[reviewed.inquiryId];
          const persistedLegalIds = persisted?.quoteId === reviewed.quoteId && persisted.quoteVersion === reviewed.version
            ? persisted.acceptedLegalIds
            : undefined;
          await submitOrder(persistedLegalIds ?? acceptedIds);
        }}
        submitting={submitting}
      />

      {declineQuote && (
        <DeclineQuoteDialog
          inquiryId={declineQuote.inquiryId}
          quoteId={declineQuote.quoteId}
          quoteVersion={declineQuote.version}
          onClose={() => setDeclineQuote(null)}
          onDeclined={() => { setDeclineQuote(null); void fetchInquiries(); }}
        />
      )}

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
