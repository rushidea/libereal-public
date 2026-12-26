'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { isThirdPartyPaymentMethod } from '@/data/payment-methods';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { parseBluePointsToCents, formatBluePointsFromCents, formatYuanFromCents } from '@/lib/points';
import { type DualPointsDraft, CheckoutPaymentFields, useCheckoutPointsBalance } from '@/components/checkout/CheckoutPaymentFields';

type CouponOption = {
  instanceId: string;
  code: string;
  name: string;
  type: 'threshold' | 'unrestricted';
  threshold: number;
  discount: number;
  scopeLabel?: string;
};

type SettlementOrder = {
  id: string;
  subtotal: number;
  adjustmentTotal: number;
  total: number;
  pointsPersonal: number;
  pointsGroup: number;
  pointsGroupId: string | null;
  pointsDiscount: number;
  pointsApplied: boolean;
  adjustments: Array<{ id: string; type: string; label: string; amount: number; reason?: string | null }>;
  ownerPrepaySettlement: {
    eligible: boolean;
    couponCode: string | null;
    personalPoints: number;
    groupPoints: number;
    groupId: string | null;
  };
};

type SettlementProps = {
  orderId: string;
  paymentMethod: string;
  personalPoints: number;
  groupPoints: number;
  groupId?: string | null;
  couponCode?: string | null;
  onSettled: (order: SettlementOrder) => void;
};

export default function OrderPrepaySettlement(props: SettlementProps) {
  const key = JSON.stringify([props.orderId, props.personalPoints, props.groupPoints, props.couponCode]);
  return <SettlementForm key={key} {...props} />;
}

function SettlementForm({
  orderId,
  paymentMethod,
  personalPoints: initialPersonalPoints,
  groupPoints: initialGroupPoints,
  groupId: initialGroupId,
  couponCode: initialCouponCode,
  onSettled,
}: SettlementProps) {
  const { data: session, status } = useSession();
  const pointsBalance = useCheckoutPointsBalance();
  const [personalPoints, setPersonalPoints] = useState(initialPersonalPoints);
  const [groupPoints, setGroupPoints] = useState(initialGroupPoints);
  const [couponCode, setCouponCode] = useState(initialCouponCode ?? '');
  const [coupons, setCoupons] = useState<CouponOption[]>([]);
  const [dualDraft, setDualDraft] = useState<DualPointsDraft | null>(null);
  const [preview, setPreview] = useState<{ key: string; total: number; applied?: string }>();
  const isPlatformPayment = isThirdPartyPaymentMethod(paymentMethod);
  const requestedCashWalletCents = isPlatformPayment ? 0 : parseBluePointsToCents(dualDraft?.blue || '0');
  const requestedRebatePoints = Number(dualDraft?.green || 0);
  const invalid = requestedCashWalletCents === null || !Number.isSafeInteger(requestedRebatePoints) || requestedRebatePoints < 0;
  const groupId = groupPoints > 0
    ? (pointsBalance?.group?.usable ? pointsBalance.group.id : initialGroupId ?? undefined)
    : undefined;
  const walletSource = dualDraft?.walletSource ?? (dualDraft?.useGroupWallets ? 'group' : 'personal');
  const body = JSON.stringify(dualDraft
    ? {
        pointsMode: 'dual_wallet',
        requestedCashWalletCents,
        requestedRebatePoints,
        walletSource,
        useGroupWallets: walletSource === 'group',
        couponCode,
      }
    : { personalPoints, groupPoints, groupId, couponCode });
  const key = orderId + ':' + body;
  const previewTotal = preview?.key === key && !invalid ? preview.total : null;
  const [pointsDiscount, setPointsDiscount] = useState(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status !== 'authenticated' || session?.user?.role === 'admin') return;
    let cancelled = false;
    fetch('/api/coupons')
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setCoupons(data as CouponOption[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [status, session?.user?.role]);

  useEffect(() => {
    if (status !== 'authenticated' || session?.user?.role === 'admin') return;
    if (invalid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/orders/${encodeURIComponent(orderId)}/prepay-settlement/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      })
        .then(async (response) => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : '无法计算应付金额');
          return data as { total?: number; pointsDiscount?: number; dualWallet?: { totals: { cashWalletCentsUsed: number; redeemedRebatePoints: number } } };
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          const used = data.dualWallet?.totals;
          setPreview(typeof data.total === 'number' ? {
            key, total: data.total,
            applied: used ? `本单抵扣 ${formatBluePointsFromCents(used.cashWalletCentsUsed)} 蓝分 · ${used.redeemedRebatePoints} 绿分` : undefined,
          } : undefined);
          setPointsDiscount(typeof data.pointsDiscount === 'number' ? data.pointsDiscount : 0);
          setError('');
        })
        .catch((reason: unknown) => {
          if (reason instanceof DOMException && reason.name === 'AbortError') return;
          if (controller.signal.aborted) return;
          setPreview(undefined);
          setError(reason instanceof Error ? reason.message : '无法计算应付金额');
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [status, session?.user?.role, orderId, body, key, invalid]);

  if (status === 'loading' || session?.user?.role === 'admin') return null;

  async function submit() {
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/prepay-settlement`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : '更新应付金额失败');
      if (data.order) onSettled(data.order as SettlementOrder);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '更新应付金额失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section data-testid="order-prepay-settlement" className="rounded-brand-lg border border-brand-200 bg-brand-50/40 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
      <h3 className="text-sm font-medium text-gray-900 dark:text-slate-900">付款前选择积分和优惠券</h3>
      <p className="mt-1 text-xs leading-5 text-gray-600 dark:text-slate-700">
        管理员已代为接受报价。付款前可以调整积分和优惠券，支付宝等收款按更新后的应付金额收取。
      </p>
      <div className="mt-3">
        <CheckoutPaymentFields
          compact
          showPaymentSection={false}
          paymentMethod={paymentMethod}
          onPaymentMethodChange={() => {}}
          personalPoints={personalPoints}
          onPersonalPointsChange={setPersonalPoints}
          groupPoints={groupPoints}
          onGroupPointsChange={setGroupPoints}
          pointsBalance={pointsBalance}
          dualDraft={dualDraft}
          onDualChange={setDualDraft}
          pointsDiscount={preview?.applied ? 0 : pointsDiscount}
          pointsError={invalid ? '蓝色积分最多保留两位小数，绿色积分须为非负整数。' : error || undefined}
        />
        {previewTotal !== null && preview?.applied && <p className="text-sm tabular-nums">{preview.applied}</p>}
      </div>
      {coupons.length > 0 && (
        <div className="mb-3 space-y-1">
          <p className="text-xs text-gray-500 dark:text-slate-600">选择优惠券</p>
          {coupons.map((coupon) => (
            <button
              key={coupon.instanceId}
              type="button"
              onClick={() => setCouponCode(coupon.code)}
              className={`flex w-full min-h-11 flex-col items-start rounded-md border px-3 py-2 text-left text-sm ${couponCode.trim() === coupon.code ? 'border-brand-500 bg-[var(--surface-panel)]' : 'border-[var(--surface-border)] bg-[var(--surface-panel)]'}`}
            >
              <span className="text-gray-800 dark:text-slate-900">{coupon.name} · {coupon.type === 'threshold' ? `满 ${coupon.threshold} 减 ${coupon.discount}` : `减 ${coupon.discount}`}</span>
              <span className="text-xs text-brand-700">{coupon.scopeLabel || '全站商品'}</span>
            </button>
          ))}
        </div>
      )}
      <label className="mb-3 block text-xs text-gray-500 dark:text-slate-600">
        优惠券码（可选）
        <input
          value={couponCode}
          onChange={(event) => setCouponCode(event.target.value)}
          placeholder="不使用优惠券可留空"
          aria-label="优惠券码"
          className={`mt-1 min-h-11 w-full rounded-md px-3 py-2 text-sm ${uiSurfaces.input}`}
        />
      </label>
      <div className="mb-3 flex items-center justify-between text-sm">
        <span className="font-medium text-gray-700 dark:text-slate-800">预计应付</span>
        <span className="text-lg font-medium tabular-nums text-[var(--brand-color-text-interactive)]">{previewTotal == null ? '计算中' : formatYuanFromCents(Math.round(previewTotal * 100))}</span>
      </div>
      <button
        type="button"
        onClick={() => void submit()}
        disabled={submitting || previewTotal === null || Boolean(error)}
        className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50 ${uiSurfaces.buttonPrimary}`}
      >
        {submitting ? '正在更新应付' : '确认抵扣并更新应付'}
      </button>
    </section>
  );
}
