'use client';

import { StatusDot } from '@/components/ui/StatusDot';
import { formatDate } from '@/components/ui/formatDate';
import { EmptyState } from '@/components/ui/EmptyState';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { LoadingButton } from '@/components/ui/LoadingButton';

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Package, FileText, Check, Clock, ExternalLink } from 'lucide-react';
import { AccountInquiryId, AccountRecordLoading, useAccountNotice } from '@/components/account/AccountRecordState';
import { uiSurfaces } from '@/lib/ui-surfaces';
import LegalConsentChecklist from '@/components/legal/LegalConsentChecklist';
import { Modal } from '@/components/ui/Modal';
import { QuoteAcceptancePreview, QuoteQuantityEditor } from '@/components/account/QuoteQuantityEditor';
import { QuoteQuantityNudgeNotice } from '@/components/account/QuoteQuantityNudge';
import { findQuoteQuantityNudges } from '@/lib/quote-quantity-nudge';
import { customerCanAcceptQuote, effectiveInquiryStatus, quoteIsExpired } from '@/lib/quote-expiry';
import DeclineQuoteDialog from '@/components/account/DeclineQuoteDialog';
import InquiryFeedbackSection from '@/components/account/InquiryFeedbackSection';
import { CheckoutPaymentFields, useCheckoutPointsBalance } from '@/components/checkout/CheckoutPaymentFields';
import { quoteConfirmSettlementFields, type QuoteConfirmSettlementFields } from '@/lib/admin-acting-points';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { describeCheckoutPayable } from '@/lib/checkout-payment';
import { formatOrderPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { validateCorporateInvoiceInput } from '@/lib/order-invoice';
import { startAlipayCheckout } from '@/lib/alipay-checkout-client';
import { formatQuoteConfirmError } from '@/lib/credit-summary';

interface InquiryItem {
  notes?: string | null;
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

interface LinkedOrder {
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
  feedbackSummary?: { totalCount: number; pendingCount: number };
}

const STATUS_CONFIG: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }> = {
  pending_quote: { label: '待报价', tone: 'warning' },
  quote_sent: { label: '已报价', tone: 'success' },
  quote_expired: { label: '已过期', tone: 'warning' },
  closed: { label: '待报价', tone: 'warning' },
  declined: { label: '已放弃', tone: 'neutral' },
};

const formatPrice = (price: number) => {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);
};

function parseItems(items: InquiryItem[]): InquiryItem[] { return items; }
function remainingQuantity(item: Pick<InquiryItem, 'quantity' | 'orderedQty' | 'ordered'>) {
  const quoted = item.quantity || 1;
  return Math.max(0, quoted - Math.min(quoted, item.orderedQty ?? (item.ordered ? quoted : 0)));
}

type AcceptanceSnapshot = { inquiryId: string; quoteId: string; quoteVersion: number; itemIndices: number[]; itemIds: string[]; quantities: number[]; acceptedLegalIds: string[]; actorScope: string; attemptId: string; createdAt: string; paymentFingerprint?: string };
const ACCEPTANCE_STORAGE_PREFIX = 'libereal:pending-acceptance:';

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

const LINKED_ORDER_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: '待确认', color: uiSurfaces.badgeWarning },
  confirmed: { label: '已确认', color: uiSurfaces.badgeInfo },
  shipped: { label: '已发货', color: uiSurfaces.badgeInfo },
  completed: { label: '已完成', color: uiSurfaces.badgeSuccess },
};

type QuoteReviewItem = {
  id?: string;
  name?: string;
  product?: { name?: string };
  price?: number;
  quantity?: number;
  ordered?: boolean;
  orderedQty?: number;
  catalogNumber?: string;
  category?: string | null;
  subcategory?: string | null;
  type?: string | null;
};

type ReviewInquiry = {
  id: string;
  status: string;
  address?: string | null;
  ownerScope?: string;
  organizationId?: string | null;
  activeQuote?: { id: string; version: number; status: string; validUntil?: string | null; items: QuoteReviewItem[] } | null;
};

function quoteReviewFingerprint(inquiry: ReviewInquiry) {
  return JSON.stringify([inquiry.id, inquiry.status, inquiry.ownerScope, inquiry.organizationId, inquiry.activeQuote]);
}

export function captureQuoteReview(inquiry: ReviewInquiry, indices: ReadonlySet<number> | undefined, quantities: Record<number, number> | undefined) {
  const quote = inquiry.activeQuote;
  if (!quote || !indices?.size) return null;
  const selected = Array.from(indices, (index) => ({ index, item: quote.items[index] }));
  if (selected.some(({ item }) => !item)) return null;
  const lines = selected.map(({ index, item }) => ({
    index,
    id: item.id ?? String(index),
    quantity: quantities?.[index] ?? remainingQuantity(item),
    quotedQuantity: item.quantity || 1,
    unitPrice: item.price || 0,
    name: item.name || item.product?.name || '产品',
    nudge: {
      key: item.id || String(index),
      name: item.name,
      catalogNumber: item.catalogNumber,
      category: item.category,
      subcategory: item.subcategory,
      type: item.type,
    },
  }));
  return { inquiryId: inquiry.id, quoteId: quote.id, version: quote.version, address: inquiry.address ?? null, fingerprint: quoteReviewFingerprint(inquiry), lines };
}

export type QuoteReview = NonNullable<ReturnType<typeof captureQuoteReview>>;

export function matchesQuoteReview(review: QuoteReview, inquiry?: ReviewInquiry) {
  return !!inquiry?.activeQuote && review.fingerprint === quoteReviewFingerprint(inquiry)
    && customerCanAcceptQuote({ inquiryStatus: inquiry.status, quote: inquiry.activeQuote });
}

type QuoteReviewPayment = {
  paymentMethod: string;
  onPaymentMethodChange: (method: string) => void;
  personalPoints: number;
  onPersonalPointsChange: (points: number) => void;
  groupPoints: number;
  onGroupPointsChange: (points: number) => void;
  pointsBalance: ReturnType<typeof useCheckoutPointsBalance>;
};

export function QuoteReviewDialog({
  review, actorRole, payment, onClose, canContinue, onSubmit,
}: {
  review: QuoteReview;
  actorRole: string | undefined;
  payment: QuoteReviewPayment;
  onClose: () => void;
  canContinue: () => boolean;
  onSubmit: (settlement: QuoteConfirmSettlementFields, acceptedIds: string[]) => void;
}) {
  const [confirmed, setConfirmed] = useState<QuoteConfirmSettlementFields | null>(null);
  const [invoiceTitle, setInvoiceTitle] = useState('');
  const [invoiceTaxId, setInvoiceTaxId] = useState('');
  const [invoiceError, setInvoiceError] = useState('');
  const [acceptedIds, setAcceptedIds] = useState<string[]>([]);
  const [requiredIds, setRequiredIds] = useState<string[] | null>(null);
  const legalCancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (confirmed) legalCancel.current?.focus({ preventScroll: true });
  }, [confirmed]);

  // Keep the original quote-row order for the preview and amount calculation.
  const lines = [...review.lines].sort((left, right) => left.index - right.index);
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const settlement = confirmed ?? quoteConfirmSettlementFields({
    actorRole,
    paymentMethod: payment.paymentMethod,
    invoiceTitle: normalizeOrderPaymentMethod(payment.paymentMethod) === 'bank_transfer' ? invoiceTitle : undefined,
    invoiceTaxId: normalizeOrderPaymentMethod(payment.paymentMethod) === 'bank_transfer' ? invoiceTaxId : undefined,
    personalPoints: payment.personalPoints,
    groupPoints: payment.groupPoints,
    groupId: payment.pointsBalance?.group?.usable ? payment.pointsBalance.group.id : undefined,
  });
  const payable = describeCheckoutPayable({
    goodsSubtotal: subtotal,
    paymentMethod: settlement.paymentMethod,
    addressText: review.address,
    items: lines.map((line) => ({
      quantity: line.quantity,
      name: line.name,
      category: line.nudge.category,
      subcategory: line.nudge.subcategory,
    })),
    personalPoints: settlement.personalPoints,
    groupPoints: settlement.groupPoints,
  });
  const description = confirmed
    ? '提交订单前请阅读并同意下列条款与协议。'
    : actorRole === 'admin'
      ? `你正在代客户接受报价 v${review.version}。请核对报价编号、商品、规格、数量与金额。本次选择将转为独立订单。数量可以多于报价，按报价单价计。积分由客户在结算时自行选择，此处不能代扣。`
      : `你正在接受报价 v${review.version}。确认前请核对报价编号、商品、规格、数量与金额；本次选择将转为独立订单。数量可以多于报价，按报价单价计。积分可与支付宝或其他付款方式组合抵扣。`;

  return (
    <Modal open title={confirmed ? '确认采购协议' : '确认提交订单'} description={description} onClose={onClose} className="max-w-2xl!">
      <div className="mt-4">
        {!confirmed && <QuoteQuantityNudgeNotice nudges={findQuoteQuantityNudges(lines.map(({ nudge, quantity }) => ({ ...nudge, quantity })))} />}
        <QuoteAcceptancePreview lines={lines} />
        {!confirmed && (
          <CheckoutPaymentFields
            {...payment}
            onPaymentMethodChange={(nextMethod) => {
              setInvoiceError('');
              payment.onPaymentMethodChange(nextMethod);
            }}
            personalPoints={settlement.personalPoints}
            groupPoints={settlement.groupPoints}
            pointsDiscount={payable.pointsDiscount}
            invoiceTitle={invoiceTitle}
            onInvoiceTitleChange={(value) => {
              setInvoiceTitle(value);
              if (invoiceError) setInvoiceError('');
            }}
            invoiceTaxId={invoiceTaxId}
            onInvoiceTaxIdChange={(value) => {
              setInvoiceTaxId(value);
              if (invoiceError) setInvoiceError('');
            }}
            invoiceError={invoiceError}
            requireCorporateInvoice={actorRole !== 'admin'}
            showPointsSection={actorRole !== 'admin'}
            compact
          />
        )}
        <div className="mb-4 rounded-brand bg-[var(--brand-color-primary-bg)] p-3">
          <p className={`break-words tabular-nums ${uiSurfaces.textInteractive}`}>
            报价 {review.quoteId} · 商品 {formatPrice(subtotal)}
            {payable.shipping.enabled ? ` · 运费 ${payable.shippingFee === 0 ? '免运费' : formatPrice(payable.shippingFee)}` : ''}
            {payable.fees.map((fee) => ` · ${fee.label} ${formatPrice(fee.amount)}`).join('')}
            {' · '}应付 <span className="font-medium">{formatPrice(payable.payable)}</span>
          </p>
        </div>
        {confirmed && (
          <>
            <p className={`mb-2 text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>付款方式 {formatOrderPaymentMethod(confirmed.paymentMethod)}</p>
            {normalizeOrderPaymentMethod(confirmed.paymentMethod) === 'bank_transfer' && (confirmed.invoiceTitle || confirmed.invoiceTaxId) && (
              <div className="mb-3 rounded-lg border border-[var(--brand-color-border)] bg-[var(--surface-panel-muted)] px-3 py-2 text-[length:var(--type-meta)] text-[var(--brand-color-text)]">
                <p>发票抬头：{confirmed.invoiceTitle || '—'}</p>
                <p className="mt-0.5 font-mono">统一社会信用代码（税号）：{confirmed.invoiceTaxId || '—'}</p>
              </div>
            )}
            <LegalConsentChecklist context="checkout" acceptedIds={acceptedIds} onChange={setAcceptedIds} onRequiredIdsChange={setRequiredIds} />
          </>
        )}
        <div className="mt-5 flex gap-3">
          <button
            ref={confirmed ? legalCancel : undefined}
            data-modal-initial-focus
            type="button"
            onClick={onClose}
            className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px] flex-1 text-[length:var(--type-button)]`}
          >
            取消
          </button>
          {confirmed ? (
            <LoadingButton
              key="legal"
              onClick={() => onSubmit(confirmed, acceptedIds)}
              disabled={requiredIds === null || requiredIds.some((id) => !acceptedIds.includes(id))}
              className={`flex-1 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
            >
              同意并提交订单
            </LoadingButton>
          ) : (
            <LoadingButton
              key="preview"
              onClick={() => {
                const invoiceCheck = validateCorporateInvoiceInput({
                  paymentMethod: payment.paymentMethod,
                  invoiceTitle,
                  invoiceTaxId,
                  required: actorRole !== 'admin',
                });
                if (!invoiceCheck.ok) {
                  setInvoiceError(invoiceCheck.error);
                  return;
                }
                setInvoiceError('');
                if (canContinue()) {
                  setConfirmed({
                    ...settlement,
                    ...(invoiceCheck.invoiceTitle ? { invoiceTitle: invoiceCheck.invoiceTitle } : {}),
                    ...(invoiceCheck.invoiceTaxId ? { invoiceTaxId: invoiceCheck.invoiceTaxId } : {}),
                  });
                }
              }}
              disabled={!payment.paymentMethod}
              className={`flex-1 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
            >
              确认提交
            </LoadingButton>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function InquiriesPanel() {
  const { data: session, status } = useSession();
  if (status === 'loading') return <AccountRecordLoading shape="list" inline message="正在加载询价…" />;
  const viewer = JSON.stringify([session?.user?.id, session?.user?.email, session?.user?.role, session?.user?.sessionId]);
  return <InquiriesContent key={viewer} session={session} />;
}

function InquiriesContent({ session }: { session: ReturnType<typeof useSession>['data'] }) {
  const router = useRouter();
  const mounted = useRef(false);
  const submissionPending = useRef(false);
  const confirmationQuote = useRef<QuoteReview | null>(null);
  const latestInquiries = useRef<Inquiry[]>([]);
  const inquiryRead = useRef(0);
  const [quoteNotice, setQuoteNotice] = useState('');
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const actorRole = session?.user?.role;
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);
  const [quoteReview, setQuoteReview] = useState<QuoteReview | null>(null);
  const [acceptanceAttempts, setAcceptanceAttempts] = useState<Record<string, AcceptanceSnapshot>>({});
  const acceptanceAttemptsRef = useRef<Record<string, AcceptanceSnapshot>>({});
  const [submitting, setSubmitting] = useState(false);
  const [quotePaymentMethod, setQuotePaymentMethod] = useState('');
  const [personalPoints, setPersonalPoints] = useState(0);
  const [groupPoints, setGroupPoints] = useState(0);
  const [showDecline, setShowDecline] = useState(false);
  const pointsBalance = useCheckoutPointsBalance();
  const [selectedItems, setSelectedItems] = useState<Record<string, Set<number>>>({});
  const [editedQuantities, setEditedQuantities] = useState<Record<string, Record<number, number>>>({});
  const [inquiryOrders, setInquiryOrders] = useState<Record<string, LinkedOrder[]>>({});
  const actorScope = useCallback((inq: Inquiry) => `${session?.user?.id || session?.user?.email || 'unknown'}:${inq.ownerScope || 'personal'}:${inq.organizationId || ''}`, [session?.user?.id, session?.user?.email]);

  const closeQuoteConfirmation = useCallback((stale = false) => {
    confirmationQuote.current = null;
    setQuoteReview(null);
    if (stale) setQuoteNotice('报价已更新，请重新确认。');
  }, []);

  const fetchInquiries = useCallback(async (preserveSelection = true, options?: { silent?: boolean }) => {
    if (!mounted.current) return;
    const revision = ++inquiryRead.current;
    const currentRead = () => mounted.current && inquiryRead.current === revision;
    if (!options?.silent) setLoading(true);
    try {
      const res = await fetch('/api/my-orders');
      const data = await res.json();
      const freshInquiries: Inquiry[] = data.inquiries || [];
      if (!currentRead()) return;
      latestInquiries.current = freshInquiries;
      setInquiries(freshInquiries);
      const reviewed = confirmationQuote.current;
      if (reviewed && !matchesQuoteReview(reviewed, freshInquiries.find((inquiry) => inquiry.id === reviewed.inquiryId))) {
        closeQuoteConfirmation(true);
      }
      if (typeof window !== 'undefined') {
        freshInquiries.forEach((inq) => {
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
      }

      const ordersMap: Record<string, LinkedOrder[]> = {};
      const inqsWithOrders = freshInquiries.filter((inq) => (inq.orderCount || 0) > 0);
      await Promise.all(inqsWithOrders.map(async (inq) => {
        try {
          const r = await fetch(`/api/orders/${inq.id}/confirm-items`);
          if (r.ok) {
            const d = await r.json();
            ordersMap[inq.id] = d.orders || [];
          }
        } catch {}
      }));
      if (!currentRead()) return;
      setInquiryOrders(ordersMap);

      if (preserveSelection) {
        setSelectedInquiry(prev => {
          if (!prev) return prev;
          const updated = freshInquiries.find((o) => o.id === prev.id);
          return updated || null;
        });
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (currentRead()) setLoading(false);
    }
  }, [actorScope, closeQuoteConfirmation]);

  useEffect(() => {
    let current = true;
    queueMicrotask(() => { if (current) void fetchInquiries(); });
    return () => { current = false; };
  }, [fetchInquiries]);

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
      .map((item, idx) => {
        if (item.ordered || item.available === false || (item.orderedQty ?? 0) >= (item.quantity || 1)) return -1;
        const isQ = item.isQuickOrder;
        const p = isQ
          ? item.price
          : (item.price ?? item.product?.promotionalPrice ?? item.product?.price);
        return p != null ? idx : -1;
      })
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
    const persistedLegalIds = persisted?.acceptedLegalIds;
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

  const quoteSentCount = inquiries.filter((inquiry) => customerCanAcceptQuote({
    inquiryStatus: inquiry.status,
    quote: inquiry.activeQuote,
  })).length;

  if (loading) return <AccountRecordLoading shape="list" inline message="正在加载询价…" />;

  return (
    <div className="space-y-4">
      {notice}
      {quoteNotice && <p role="alert" className="text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{quoteNotice}</p>}
      <div className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panelStrong}`}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <FileText className={uiSurfaces.textInteractive} size={22} />
            <div>
              <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>我的询价</h2>
              <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>管理您的询价记录</p>
            </div>
          </div>
          {quoteSentCount > 0 && (
            <span className={`${uiSurfaces.badgeWarning} text-[var(--brand-color-text)]! min-h-0 px-3 py-1 text-[length:var(--type-meta)]`}>
              {quoteSentCount} 条新报价待确认
            </span>
          )}
        </div>
      </div>

      {inquiries.length === 0 ? (
        <EmptyState title="暂无询价记录" icon={<Package className="size-5" />} className={uiSurfaces.panel} />
      ) : (
        <div className="space-y-4">
          {inquiries.map(inquiry => {
            const quoteExpired = Boolean(inquiry.activeQuote && quoteIsExpired(inquiry.activeQuote));
            const quoteOpen = customerCanAcceptQuote({ inquiryStatus: inquiry.status, quote: inquiry.activeQuote });
            const statusCfg = STATUS_CONFIG[effectiveInquiryStatus(inquiry.status, inquiry.activeQuote)] || STATUS_CONFIG['pending_quote'];
            const items = parseItems(inquiry.activeQuote?.items ?? inquiry.items);
            const linkedOrders = inquiryOrders[inquiry.id] || [];

            return (
              <div key={inquiry.id} className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
                <div
                  className="p-6 cursor-pointer"
                  onClick={() => setSelectedInquiry(selectedInquiry?.id === inquiry.id ? null : inquiry)}
                >
                  <div className="flex items-start justify-between">
                    <div className="min-w-0">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <AccountInquiryId id={inquiry.id} className={uiSurfaces.titleText} />
                        <StatusDot label={statusCfg.label} tone={statusCfg.tone} />
                      </div>
                      <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}><RelativeTime value={inquiry.createdAt} /></p>
                      <p className={`mt-1 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>{inquiry.institution}</p>
                    </div>
                    <div className="text-right">
                      <p className={`tabular-nums text-[length:var(--type-card-title)] font-medium ${uiSurfaces.textInteractive}`}>{inquiry.hasUnresolvedPricing ? '待报价确认' : formatPrice(inquiry.activeQuote?.subtotal ?? inquiry.subtotal)}</p>
                      <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>{inquiry.hasUnresolvedPricing ? '已知价仅作部分小计' : `${items.length} 种产品`}</p>
                    </div>
                  </div>
                </div>

                {selectedInquiry?.id === inquiry.id && (
                  <div className={`space-y-3 border-t p-6 ${uiSurfaces.border} bg-[var(--surface-muted)]`}>
                    {quoteExpired && inquiry.activeQuote && (
                      <div className="rounded-[var(--brand-border-radius)] border border-amber-200 bg-amber-50 p-4">
                        <div className="mb-2 flex items-center gap-2 text-amber-800">
                          <Clock className="w-5 h-5" />
                          <p className="font-medium">报价已过期</p>
                        </div>
                        <p className="text-[length:var(--type-body)] text-amber-800/80">
                          报价版本：v{inquiry.activeQuote.version} · 有效期：{inquiry.activeQuote.validUntil ? formatDate(inquiry.activeQuote.validUntil) : '未提供'}
                        </p>
                      </div>
                    )}

                    {quoteOpen && inquiry.activeQuote && (
                      <div className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] p-4">
                        <div className="mb-2 flex items-center gap-2 text-[var(--brand-color-success-text)]">
                          <FileText className="w-5 h-5" />
                          <p className="font-medium">您的询价已收到报价</p>
                        </div>
                        <p className="text-[length:var(--type-body)] text-[var(--brand-color-success-text)]">
                          报价版本：v{inquiry.activeQuote.version} · 报价时间：{inquiry.activeQuote.sentAt ? formatDate(inquiry.activeQuote.sentAt) : '-'}
                        </p>
                      </div>
                    )}

                    {linkedOrders.length > 0 && (
                      <div>
                        <p className={`mb-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>已生成的订单</p>
                        <div className="space-y-2">
                          {linkedOrders.map(order => {
                            const statusInfo = LINKED_ORDER_STATUS[order.status] || { label: order.status, color: uiSurfaces.badge };
                            return (
                              <Link
                                key={order.id}
                                href={`/account/orders/${encodeURIComponent(order.id)}`}
                                className={`flex items-center justify-between rounded-[var(--brand-border-radius)] border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-3 transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px]`}
                              >
                                <div className="flex items-center gap-2">
                                  <Package className="h-4 w-4 text-[var(--brand-color-text)]" />
                                  <span className="font-mono text-[length:var(--type-body)] text-[var(--brand-color-text)]">{order.id}</span>
                                  <span className={`${statusInfo.color} min-h-0 px-2 py-0.5 text-[length:var(--type-meta)] font-medium`}>
                                    {statusInfo.label}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="tabular-nums text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{formatPrice(order.subtotal)}</span>
                                  <ExternalLink className="h-4 w-4 text-[var(--brand-color-text)]" />
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {quoteOpen && (
                      <div className="flex items-center justify-between">
                        <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                          选择产品生成订单（已选 {selectedItems[inquiry.id]?.size || 0} 种）
                        </p>
                        <div className="flex gap-2">
                          <button
                            onClick={(e) => { e.stopPropagation(); selectAll(inquiry.id, items); }}
                            className={`text-[length:var(--type-meta)] underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px]`}
                          >
                            全选
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); clearSelection(inquiry.id); }}
                            className={`text-[length:var(--type-meta)] underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px]`}
                          >
                            清除
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3">
                      {items.map((item, i) => {
                        // 支持两种数据结构：
                        // 1. 平铺结构（来自 /api/inquiry 创建的询价单）：{name, brand, catalogNumber, price, quantity, customerLeadTime, actualLeadTime, ...}
                        // 2. 嵌套结构（来自产品列表/快速下单）：{isQuickOrder, name?, product: {name, brand, ...} | null}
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
                            className={`rounded-[var(--brand-border-radius)] border transition-colors ${uiSurfaces.panel} ${
                              canSelect ? 'cursor-pointer' : ''
                            } ${
                              isOrdered ? 'border-[var(--surface-border-muted)] bg-[var(--surface-disabled)] opacity-70' :
                              isSelected ? 'border-[var(--brand-color-primary-border-hover)] bg-[var(--brand-color-primary-bg)]' : ''
                            }`}
                            onClick={() => canSelect && !acceptanceAttempts[inquiry.id] ? toggleItem(inquiry.id, i) : undefined}
                          >
                            <div className="p-4 flex items-center gap-3">
                              {canSelect && (
                                <div className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-[var(--brand-border-radius-sm)] border-2 transition-colors ${
                                  isSelected ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)]' : 'border-[var(--surface-border)]'
                                }`}>
                                  {isSelected && <Check className="h-3 w-3 text-[var(--brand-color-text-on-primary)]" />}
                                </div>
                              )}

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className={`truncate text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{name || '未知产品'}</p>
                                  {isOrdered && (
                                    <span className={`${uiSurfaces.badge} min-h-0 whitespace-nowrap px-2 py-0.5 text-[length:var(--type-meta)] font-medium`}>
                                      已转订单
                                    </span>
                                  )}
                                  {needsQuote && !isOrdered && (
                                    <span className={`${uiSurfaces.badgeWarning} text-[var(--brand-color-text)]! min-h-0 whitespace-nowrap px-2 py-0.5 text-[length:var(--type-meta)] font-medium`}>
                                      待报价
                                    </span>
                                  )}
                                </div>
                                <p className={`mt-0.5 truncate text-[length:var(--type-meta)] ${uiSurfaces.textQuaternary}`}>
                                  {brand} · {catNum}
                                  <PriceTraceCode itemKey={`acct-inq-item:${inquiry.id}:${catNum || i}`} separator=" ·" />
                                </p>
                              </div>

                              <div className="text-right flex-shrink-0">
                                <div className="relative isolate -mx-1 inline-block overflow-hidden rounded px-1">
                                  <PriceTraceSurface itemKey={`acct-inq-sub:${inquiry.id}:${catNum || i}`} />
                                  <div className="relative z-10">
                                    {needsQuote ? (
                                      <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">待报价</p>
                                    ) : (
                                      <p className={`tabular-nums text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{formatPrice(subtotal)}</p>
                                    )}
                                  </div>
                                </div>
                                <p className={`mt-0.5 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>×{finalQty}</p>
                              </div>
                            </div>

                            <div className={`grid grid-cols-2 gap-3 sm:grid-cols-4 border-t px-4 pb-4 pt-3 text-[length:var(--type-body)] ${uiSurfaces.border}`}>
                              <div className="relative isolate -mx-1 overflow-hidden rounded px-1">
                                <PriceTraceSurface itemKey={`acct-inq-unit:${inquiry.id}:${catNum || i}`} />
                                <p className={`relative z-10 mb-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>单价</p>
                                <p className={`relative z-10 font-medium tabular-nums ${needsQuote ? uiSurfaces.text : uiSurfaces.textInteractive}`}>
                                  {needsQuote ? '待报价' : formatPrice(price)}
                                </p>
                              </div>
                              <div>
                                <p className={`mb-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>数量</p>
                                {canEdit ? (
                                  <QuoteQuantityEditor
                                    quotedQuantity={quotedQty}
                                    orderedQty={alreadyAccepted}
                                    minQuantity={item.minQuantity}
                                    quantityStep={item.quantityStep}
                                    value={finalQty}
                                    disabled={Boolean(acceptanceAttempts[inquiry.id])}
                                    onChange={(qty) => setItemQty(inquiry.id, i, qty)}
                                    className={`w-20 px-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.inputCompact} ${uiSurfaces.focusRing}`}
                                  />
                                ) : (
                                  <p className={`font-medium ${uiSurfaces.textSecondary}`}>{finalQty}</p>
                                )}
                              </div>
                              <div>
                                <p className={`mb-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>接受情况</p>
                                <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>报价 {quotedQty} · 已接受 {alreadyAccepted} · 剩余 {remaining}</p>
                              </div>
                              <div>
                                <p className={`mb-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>货期</p>
                                <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>{leadTime || '-'}</p>
                                {item.notes && <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>{item.notes}</p>}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {quoteExpired && inquiry.activeQuote && (
                      <div className={`mt-4 border-t pt-4 ${uiSurfaces.border}`}>
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>报价已过期，不能再接受。可以放弃该报价，或等待重新报价。</p>
                          <button
                            type="button"
                            data-testid="decline-quote-button"
                            onClick={(e) => { e.stopPropagation(); setSelectedInquiry(inquiry); setShowDecline(true); }}
                            className={`min-h-[44px] w-full rounded-brand border border-gray-300 px-4 py-2.5 text-[length:var(--type-body)] font-medium text-gray-700 sm:w-auto min-w-[44px] ${uiSurfaces.focusRing}`}
                          >
                            放弃
                          </button>
                        </div>
                      </div>
                    )}

                    {(quoteOpen || acceptanceAttempts[inquiry.id]) && (
                      <div className={`mt-4 border-t pt-4 ${uiSurfaces.border}`}>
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
                              <div className="relative isolate -mx-1 overflow-hidden rounded px-1 py-0.5">
                                <PriceTraceSurface itemKey={`acct-inq-sel:${inquiry.id}`} />
                                <p className={`relative z-10 font-medium ${uiSurfaces.titleText}`}>
                                  已选产品小计
                                  <PriceTraceCode itemKey={`acct-inq-sel:${inquiry.id}`} separator=" ·" />
                                </p>
                                <p className={`relative z-10 tabular-nums text-[length:var(--type-section)] font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(selTotal)}</p>
                                {selCount > 0 && <p className={`relative z-10 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>本次接受 {selQty} 件 · {selCount} 种产品</p>}
                              </div>
                              <div className="flex items-center gap-3">
                                {selCount > 0 && (
                                  <button
                                    onClick={(e) => { e.stopPropagation(); clearSelection(inquiry.id); }}
                                    className={`text-[length:var(--type-body)] underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px]`}
                                  >
                                    清除选择
                                  </button>
                                )}
                                {inquiry.activeQuote?.status === 'sent' && items.every((line) => (line.orderedQty ?? (line.ordered ? line.quantity || 1 : 0)) === 0) && (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); setSelectedInquiry(inquiry); setShowDecline(true); }}
                                    className={`text-[length:var(--type-body)] underline ${uiSurfaces.textSecondary} min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                                  >
                                    放弃报价
                                  </button>
                                )}
                                <button
                                    onClick={(e) => { e.stopPropagation(); openQuoteConfirmation(inquiry); }}
                                  disabled={selCount === 0 || submitting}
                                  className={`${uiSurfaces.buttonPrimary} px-6 text-[length:var(--type-body)] min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing} hover:bg-[var(--brand-color-primary-active)]!`}
                                >
                                  确认提交订单 ({selCount})
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                    <InquiryFeedbackSection
                      inquiryId={inquiry.id}
                      inquiryStatus={inquiry.status}
                      activeQuote={inquiry.activeQuote}
                      onSubmitted={() => { void fetchInquiries(true, { silent: true }); }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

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

      {showDecline && selectedInquiry?.activeQuote && (
        <DeclineQuoteDialog
          inquiryId={selectedInquiry.id}
          quoteId={selectedInquiry.activeQuote.id}
          quoteVersion={selectedInquiry.activeQuote.version}
          onClose={() => setShowDecline(false)}
          onDeclined={() => { setShowDecline(false); void fetchInquiries(); }}
        />
      )}

    </div>
  );
}
