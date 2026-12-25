'use client';

import { StatusDot } from '@/components/ui/StatusDot';
import { formatDate } from '@/components/ui/formatDate';
import { EmptyState } from '@/components/ui/EmptyState';
import { RelativeTime } from '@/components/ui/RelativeTime';

import { uiSurfaces } from '@/lib/ui-surfaces';

import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Package, FileText, Check, Clock, ExternalLink } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { captureQuoteReview, matchesQuoteReview, QuoteReviewDialog, type QuoteReview } from '@/components/account/InquiriesPanel';
import { QuoteQuantityEditor } from '@/components/account/QuoteQuantityEditor';
import { customerCanAcceptQuote, effectiveInquiryStatus, quoteIsExpired } from '@/lib/quote-expiry';
import DeclineQuoteDialog from '@/components/account/DeclineQuoteDialog';
import InquiryFeedbackSection from '@/components/account/InquiryFeedbackSection';
import { useCheckoutPointsBalance } from '@/components/checkout/CheckoutPaymentFields';
import type { QuoteConfirmSettlementFields } from '@/lib/admin-acting-points';
import { startAlipayCheckout } from '@/lib/alipay-checkout-client';
import { formatQuoteConfirmError } from '@/lib/credit-summary';

import Breadcrumb from '@/components/Breadcrumb';
import { ORDER_STATUS_LABELS } from '@/lib/order-domain';
import { AccountInquiryId, AccountRecordLoading, AccountRecordState, useAccountNotice } from '@/components/account/AccountRecordState';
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
  return <MyInquiries key={JSON.stringify([session.user?.id, session.user?.email, session.user?.role, session.user?.sessionId])} session={session} />;
}

function MyInquiries({ session }: { session: NonNullable<ReturnType<typeof useSession>['data']> }) {
  const router = useRouter();
  useMarkNotificationModuleRead('inquiries');
  const actorRole = session?.user?.role;
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const latestInquiries = useRef<Inquiry[]>([]);
  const confirmationQuote = useRef<QuoteReview | null>(null);
  const submissionPending = useRef(false);
  const [declineQuote, setDeclineQuote] = useState<QuoteIdentity | null>(null);
  const [quoteNotice, setQuoteNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [orderLinksError, setOrderLinksError] = useState(false);
  const loadingRequest = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);
  const [quoteReview, setQuoteReview] = useState<QuoteReview | null>(null);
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

  function closeQuoteConfirmation(stale = false) {
    confirmationQuote.current = null;
    setQuoteReview(null);
    if (stale) setQuoteNotice('报价已更新，请重新确认。');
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
      if (reviewed && !matchesQuoteReview(reviewed, byId.get(reviewed.inquiryId))) closeQuoteConfirmation(true);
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
    if (submissionPending.current || confirmationQuote.current) return;
    const review = captureQuoteReview(inquiry, selectedItems[inquiry.id], editedQuantities[inquiry.id]);
    if (!review) return;
    if (!matchesQuoteReview(review, latestInquiries.current.find((current) => current.id === review.inquiryId))) {
      closeQuoteConfirmation(true);
      return;
    }
    clearNotice();
    setQuoteNotice('');
    confirmationQuote.current = review;
    setQuoteReview(review);
  }

  function findReviewedInquiry(review: QuoteReview) {
    if (!mounted.current || confirmationQuote.current !== review) return;
    const inquiry = latestInquiries.current.find((current) => current.id === review.inquiryId);
    if (!inquiry?.activeQuote || !matchesQuoteReview(review, inquiry)) {
      closeQuoteConfirmation(true);
      return;
    }
    return inquiry;
  }

  async function submitOrder(review: QuoteReview, settlement: QuoteConfirmSettlementFields, acceptedIds: string[]) {
    if (submissionPending.current) return;
    const currentInquiry = findReviewedInquiry(review);
    if (!currentInquiry) return;
    const { inquiryId, quoteId, version: quoteVersion, lines } = review;
    const persisted = acceptanceAttemptsRef.current[inquiryId];
    const persistedLegalIds = persisted?.quoteId === quoteId && persisted.quoteVersion === quoteVersion
      ? persisted.acceptedLegalIds
      : undefined;
    const acceptedLegalIds = persistedLegalIds ?? acceptedIds;
    submissionPending.current = true;
    closeQuoteConfirmation();
    setSubmitting(true);
    try {
      const itemIndices = lines.map((line) => line.index);
      const itemIds = lines.map((line) => line.id);
      const quantityVector = lines.map((line) => line.quantity);
      const requestQuantities = Object.fromEntries(lines.map((line) => [line.index, line.quantity]));
      const currentAttempt = acceptanceAttemptsRef.current[inquiryId];
      const normalizedLegalIds = [...new Set(acceptedLegalIds)].sort();
      const groupId = settlement.groupId ?? '';
      const paymentFingerprint = JSON.stringify({
        method: settlement.paymentMethod,
        invoiceTitle: settlement.invoiceTitle ?? '',
        invoiceTaxId: settlement.invoiceTaxId ?? '',
        personalPoints: settlement.personalPoints,
        groupPoints: settlement.groupPoints,
        groupId,
      });
      const matches = currentAttempt
        && currentAttempt.quoteId === quoteId && currentAttempt.quoteVersion === quoteVersion
        && JSON.stringify(currentAttempt.itemIndices) === JSON.stringify(itemIndices)
        && JSON.stringify(currentAttempt.quantities) === JSON.stringify(quantityVector)
        && JSON.stringify(currentAttempt.acceptedLegalIds) === JSON.stringify(normalizedLegalIds)
        && currentAttempt.paymentFingerprint === paymentFingerprint;
      const attemptId = matches ? currentAttempt.attemptId : `quote-${inquiryId}-${quoteId}-${quoteVersion}-${crypto.randomUUID()}`;
      if (!matches) {
        const attempt = { inquiryId, quoteId, quoteVersion, itemIndices: [...itemIndices], itemIds, quantities: [...quantityVector], acceptedLegalIds: normalizedLegalIds, actorScope: actorScope(currentInquiry), attemptId, createdAt: new Date().toISOString(), paymentFingerprint };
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
          quoteId,
          quoteVersion,
          acceptanceAttemptId: attemptId,
          acceptedLegalIds,
          paymentMethod: settlement.paymentMethod || undefined,
          invoiceTitle: settlement.invoiceTitle || undefined,
          invoiceTaxId: settlement.invoiceTaxId || undefined,
          personalPoints: settlement.personalPoints,
          groupPoints: settlement.groupPoints,
          groupId: settlement.groupId,
        }),
      });
      if (res.ok) {
        const data = await res.json() as { orderId?: string };
        if (!mounted.current) return;
        delete acceptanceAttemptsRef.current[inquiryId];
        setAcceptanceAttempts(prev => { const next = { ...prev }; delete next[inquiryId]; return next; });
        clearSelection(inquiryId, true);
        if (data.orderId && settlement.paymentMethod === 'alipay') {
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

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '我的询价' }
        ]} />

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="inquiries" />
          <div className="min-w-0 flex-1">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 pt-1">
          <div>
            <h1 className="libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">我的询价</h1>
            <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">管理您的询价记录</p>
          </div>
          {!loadError && quoteSentCount > 0 && (
            <div className="inline-flex items-center rounded-brand border border-[var(--brand-color-border)] px-3 py-1.5">
              <StatusDot label={`${quoteSentCount} 条新报价待确认`} tone="warning" />
            </div>
          )}
        </header>

        {notice && <div className="mb-4">{notice}</div>}
        {quoteNotice && (
          <p role="alert" className={`mb-4 rounded-brand border border-[var(--brand-color-border)] px-4 py-3 text-[length:var(--type-body)] ${uiSurfaces.panel}`}>
            {quoteNotice}
          </p>
        )}
        {orderLinksError && !loadError && (
          <div className="mb-4"><AccountRecordState message="部分关联订单暂时加载失败。" onRetry={() => void fetchInquiries()} /></div>
        )}
        {loadError ? (
          <AccountRecordState message="询价暂时加载失败，请重试。" onRetry={() => void fetchInquiries()} />
        ) : inquiries.length === 0 ? (
          <EmptyState title="暂无询价记录" icon={<Package className="size-5" />} secondaryAction={{ href: '/', label: '去逛逛' }} className={uiSurfaces.panel} />
        ) : (
          <div className="space-y-4">
            {inquiries.map((inquiry) => {
              const items = parseItems(inquiry.activeQuote?.items ?? inquiry.items);
              const quoteExpired = Boolean(inquiry.activeQuote && quoteIsExpired(inquiry.activeQuote));
              const quoteOpen = customerCanAcceptQuote({ inquiryStatus: inquiry.status, quote: inquiry.activeQuote });
              const statusCfg = STATUS_CONFIG[effectiveInquiryStatus(inquiry.status, inquiry.activeQuote)] || STATUS_CONFIG['pending_quote'];
              const linkedOrders = inquiryOrders[inquiry.id] || [];
              const isExpanded = selectedInquiry?.id === inquiry.id;
              const orderStatusTone = (status: string): 'neutral' | 'success' | 'warning' | 'info' => {
                if (status === 'completed') return 'success';
                if (status === 'pending' || status === 'unpaid') return 'warning';
                if (status === 'confirmed' || status === 'shipped' || status === 'partially_shipped') return 'info';
                return 'neutral';
              };

              return (
                <div
                  key={inquiry.id}
                  className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}
                >
                  <div
                    className={`cursor-pointer px-5 py-4 transition-colors ${isExpanded ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]'}`}
                    onClick={() => setSelectedInquiry(isExpanded ? null : inquiry)}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <AccountInquiryId id={inquiry.id} className="font-mono text-[var(--brand-color-text)]" />
                          <StatusDot label={statusCfg.label} tone={statusCfg.tone} />
                          {inquiry.ownerScope === 'organization' && (
                            <span className="rounded border border-[var(--brand-color-border)] px-1.5 py-0.5 text-[11px] text-[var(--brand-color-text-secondary)]">
                              组织采购
                            </span>
                          )}
                          {linkedOrders.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded border border-[var(--brand-color-border)] px-1.5 py-0.5 text-[11px] text-[var(--brand-color-text-secondary)]">
                              <ExternalLink className="h-3 w-3" />
                              {linkedOrders.length} 张订单
                            </span>
                          )}
                          <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                            <RelativeTime value={inquiry.createdAt} />
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                          {inquiry.institution}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-4">
                        <div className="text-right">
                          <p className={`tabular-nums text-[length:var(--type-card-title)] font-medium ${uiSurfaces.textInteractive}`}>
                            {inquiry.hasUnresolvedPricing ? '待报价确认' : formatPrice(inquiry.activeQuote?.subtotal ?? inquiry.subtotal)}
                          </p>
                          <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                            {inquiry.hasUnresolvedPricing ? '已知价仅作部分小计' : `${items.length} 种产品`}
                          </p>
                        </div>
                        <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                          {isExpanded ? '收起' : '查看明细'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-[var(--brand-color-border)] bg-[var(--surface-muted)] p-5">
                      {quoteExpired && inquiry.activeQuote && (
                        <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-brand border border-[var(--brand-color-border)] px-4 py-3 ${uiSurfaces.statusWarning}`}>
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 shrink-0" />
                            <p className="text-[length:var(--type-card-body)] font-medium">报价已过期</p>
                          </div>
                          <p className="text-[length:var(--type-card-meta)]">
                            报价版本：v{inquiry.activeQuote.version} · 有效期：{inquiry.activeQuote.validUntil ? formatDate(inquiry.activeQuote.validUntil) : '未提供'}
                          </p>
                        </div>
                      )}

                      {quoteOpen && inquiry.activeQuote && (
                        <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-brand border border-[var(--brand-color-border)] px-4 py-3 ${uiSurfaces.statusSuccess}`}>
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0" />
                            <p className="text-[length:var(--type-card-body)] font-medium">您的询价已收到报价</p>
                          </div>
                          <p className="text-[length:var(--type-card-meta)]">
                            报价版本：v{inquiry.activeQuote.version} · 报价时间：{inquiry.activeQuote.sentAt ? formatDate(inquiry.activeQuote.sentAt) : '-'}
                          </p>
                        </div>
                      )}

                      {linkedOrders.length > 0 && (
                        <div className="mb-4">
                          <p className="mb-2 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">已生成的订单</p>
                          <div className={`divide-y divide-[var(--brand-color-border)] overflow-hidden rounded-brand border border-[var(--brand-color-border)] ${uiSurfaces.panel}`}>
                            {linkedOrders.map((order) => (
                              <Link
                                key={order.id}
                                href={`/account/orders/${encodeURIComponent(order.id)}`}
                                className={`flex min-h-[44px] items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                              >
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <Package className={`h-4 w-4 shrink-0 ${uiSurfaces.textInteractive}`} />
                                  <span className="font-mono text-[length:var(--type-card-body)] text-[var(--brand-color-text)]">{order.id}</span>
                                  <StatusDot
                                    label={(ORDER_STATUS_LABELS as Record<string, string>)[order.status] || order.status}
                                    tone={orderStatusTone(order.status)}
                                  />
                                </div>
                                <div className="flex shrink-0 items-center gap-3">
                                  <span className="tabular-nums text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">{formatPrice(order.subtotal)}</span>
                                  <ExternalLink className="h-3.5 w-3.5 text-[var(--brand-color-text-secondary)]" />
                                </div>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}

                      {quoteOpen && (
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                            选择产品生成订单（已选 {selectedItems[inquiry.id]?.size || 0} 种）
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); selectAll(inquiry.id, items); }}
                              className={`min-h-[44px] min-w-[44px] px-2 text-[length:var(--type-card-meta)] font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                            >
                              全选
                            </button>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); clearSelection(inquiry.id); }}
                              className={`min-h-[44px] min-w-[44px] px-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] underline hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                            >
                              清除
                            </button>
                          </div>
                        </div>
                      )}

                      <div className={`divide-y divide-[var(--brand-color-border)] overflow-hidden rounded-brand border border-[var(--brand-color-border)] ${uiSurfaces.panel}`}>
                        {items.map((item, i) => {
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
                              className={`px-4 py-3.5 transition-colors ${canSelect ? 'cursor-pointer' : ''} ${
                                isOrdered
                                  ? 'bg-[var(--surface-muted)] opacity-70'
                                  : isSelected
                                    ? 'bg-[var(--surface-hover)]'
                                    : ''
                              }`}
                              onClick={() => canSelect && !acceptanceAttempts[inquiry.id] ? toggleItem(inquiry.id, i) : undefined}
                            >
                              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                <div className="flex min-w-0 flex-1 items-start gap-3">
                                  {canSelect && (
                                    <div
                                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                                        isSelected
                                          ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                                          : 'border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]'
                                      }`}
                                    >
                                      {isSelected && <Check className="h-3 w-3" />}
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="truncate text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                                        {name || '未知产品'}
                                      </p>
                                      {isOrdered && (
                                        <span className="whitespace-nowrap rounded border border-[var(--brand-color-border)] px-1.5 py-0.5 text-[11px] text-[var(--brand-color-text-secondary)]">
                                          已转订单
                                        </span>
                                      )}
                                      {needsQuote && !isOrdered && (
                                        <span className="whitespace-nowrap rounded border border-[var(--brand-color-border)] px-1.5 py-0.5 text-[11px] text-[var(--brand-color-warning-text)]">
                                          待报价
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 truncate font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                      {brand} · {catNum}
                                    </p>
                                    <p className="mt-1 tabular-nums text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                      报价 {quotedQty} · 已接受 {alreadyAccepted} · 剩余 {remaining}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-4 md:shrink-0 md:justify-end">
                                  <div className="text-left md:text-right">
                                    <p className={`tabular-nums text-[length:var(--type-card-body)] font-medium ${needsQuote ? 'text-[var(--brand-color-warning-text)]' : uiSurfaces.textInteractive}`}>
                                      {needsQuote ? '待报价' : formatPrice(price)}
                                    </p>
                                    <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                      货期：{leadTime || '-'}
                                    </p>
                                  </div>

                                  <div className="shrink-0" onClick={(e) => canEdit && e.stopPropagation()}>
                                    {canEdit ? (
                                      <QuoteQuantityEditor
                                        quotedQuantity={quotedQty}
                                        orderedQty={alreadyAccepted}
                                        minQuantity={item.minQuantity}
                                        quantityStep={item.quantityStep}
                                        value={finalQty}
                                        disabled={Boolean(acceptanceAttempts[inquiry.id])}
                                        onChange={(nextQty) => setItemQty(inquiry.id, i, nextQty)}
                                        className={`${uiSurfaces.input} min-h-[44px] w-20 px-2 py-1 text-center text-[length:var(--type-card-body)] font-medium tabular-nums`}
                                      />
                                    ) : (
                                      <span className="inline-block min-w-[3.5rem] text-center tabular-nums text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                                        {isOrdered ? '已转订单' : `×${finalQty}`}
                                      </span>
                                    )}
                                  </div>

                                  <div className="min-w-[5.5rem] text-right">
                                    {needsQuote ? (
                                      <p className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-warning-text)]">待报价</p>
                                    ) : (
                                      <p className="tabular-nums text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">{formatPrice(subtotal)}</p>
                                    )}
                                    <p className="tabular-nums text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">×{finalQty}</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {quoteExpired && inquiry.activeQuote && (
                        <div className="mt-4 border-t border-[var(--brand-color-border)] pt-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                              报价已过期，不能再接受。可以放弃该报价，或等待重新报价。
                            </p>
                            <button
                              type="button"
                              data-testid="decline-quote-button"
                              onClick={(e) => { e.stopPropagation(); setDeclineQuote(quoteIdentity(inquiry)); }}
                              className={`min-h-[44px] min-w-[44px] w-full rounded-brand border border-[var(--brand-color-border)] px-4 py-2 text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)] transition-colors hover:bg-[var(--surface-hover)] sm:w-auto ${uiSurfaces.focusRing}`}
                            >
                              放弃
                            </button>
                          </div>
                        </div>
                      )}

                      {(quoteOpen || acceptanceAttempts[inquiry.id]) && (
                        <div className="mt-4 border-t border-[var(--brand-color-border)] pt-4">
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
                              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                  <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">已选产品小计</p>
                                  <p className={`tabular-nums text-[length:var(--type-section)] font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(selTotal)}</p>
                                  {selCount > 0 && (
                                    <p className="tabular-nums text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                      本次接受 {selQty} 件 · {selCount} 种产品
                                    </p>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-3">
                                  {selCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); clearSelection(inquiry.id); }}
                                      className={`min-h-[44px] min-w-[44px] px-2 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)] underline hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                                    >
                                      清除选择
                                    </button>
                                  )}
                                  {inquiry.activeQuote?.status === 'sent' && linkedOrders.length === 0 && items.every((line) => (line.orderedQty ?? (line.ordered ? line.quantity || 1 : 0)) === 0) && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); setDeclineQuote(quoteIdentity(inquiry)); }}
                                      className={`min-h-[44px] min-w-[44px] px-2 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)] underline hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                                    >
                                      放弃报价
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); openQuoteConfirmation(inquiry); }}
                                    disabled={selCount === 0 || submitting}
                                    className={`min-h-[44px] min-w-[44px] rounded-brand px-6 py-2.5 text-[length:var(--type-card-body)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
                                  >
                                    确认提交订单 ({selCount})
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      <div className="mt-4 border-t border-[var(--brand-color-border)] pt-4">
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
          </div>
        </div>
      </main>

      {quoteReview && (
        <QuoteReviewDialog
          review={quoteReview}
          actorRole={actorRole}
          payment={{
            paymentMethod: quotePaymentMethod,
            onPaymentMethodChange: setQuotePaymentMethod,
            personalPoints,
            onPersonalPointsChange: setPersonalPoints,
            groupPoints,
            onGroupPointsChange: setGroupPoints,
            pointsBalance,
          }}
          onClose={() => closeQuoteConfirmation()}
          canContinue={() => Boolean(findReviewedInquiry(quoteReview))}
          onSubmit={(settlement, acceptedIds) => void submitOrder(quoteReview, settlement, acceptedIds)}
        />
      )}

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
