'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Coins, CreditCard } from 'lucide-react';
import { isThirdPartyPaymentMethod, normalizeOrderPaymentMethod, ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { CORPORATE_INVOICE_REMINDER } from '@/lib/order-invoice';
import { InputAffix } from '@/components/ui';
import { formatBluePointsFromCents, parseBluePointsToCents } from '@/lib/points';
import type { DualWalletSource } from '@/lib/points-tier-engine';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface CheckoutDualWalletBalance {
  policyVersion: string;
  pointsPerYuan: number;
  personal: {
    cashWalletCents: number;
    rebatePoints: number;
    pendingRebatePoints: number;
    legacyPoints: number;
    lockedCashWalletCents?: number;
    spendableCashWalletCents?: number;
  };
  group: {
    id: string;
    name: string;
    status: string;
    usable: boolean;
    cashWalletCents: number;
    rebatePoints: number;
    legacyPoints: number;
    lockedCashWalletCents?: number;
    spendableCashWalletCents?: number;
  } | null;
}

export type CheckoutPointsBalance = {
  personalPoints: number;
  group: {
    id: string;
    name: string;
    points: number;
    status?: string;
    usable: boolean;
  } | null;
  dualWallet?: CheckoutDualWalletBalance | null;
};

const PAYMENT_METHODS = ORDER_PAYMENT_METHODS.map((method) => ({
  value: method.value,
  label: method.label,
  image: method.value === 'alipay' ? '/images/payments/alipay-payment.png' : undefined,
}));

function formatPrice(price: number) {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);
}

export function useCheckoutPointsBalance() {
  const [pointsBalance, setPointsBalance] = useState<CheckoutPointsBalance | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/points/balance')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && data) setPointsBalance(data as CheckoutPointsBalance);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return pointsBalance;
}

export type DualPointsDraft = {
  blue: string;
  green: string;
  walletSource: DualWalletSource;
  useGroupWallets?: boolean;
};

export function CheckoutPaymentFields({
  paymentMethod,
  onPaymentMethodChange,
  personalPoints,
  onPersonalPointsChange,
  groupPoints,
  onGroupPointsChange,
  pointsBalance,
  dualDraft, onDualChange,
  pointsError,
  pointsDiscount,
  invoiceTitle,
  onInvoiceTitleChange,
  invoiceTaxId,
  onInvoiceTaxIdChange,
  invoiceError,
  requireCorporateInvoice = true,
  compact = false,
  showPointsSection = true,
  showPaymentSection = true,
}: {
  paymentMethod: string;
  onPaymentMethodChange: (value: string) => void;
  personalPoints: number;
  onPersonalPointsChange: (value: number) => void;
  groupPoints: number;
  onGroupPointsChange: (value: number) => void;
  pointsBalance: CheckoutPointsBalance | null;
  dualDraft?: DualPointsDraft | null;
  onDualChange?: (value: DualPointsDraft | null) => void;
  pointsError?: string;
  pointsDiscount: number;
  invoiceTitle?: string;
  onInvoiceTitleChange?: (value: string) => void;
  invoiceTaxId?: string;
  onInvoiceTaxIdChange?: (value: string) => void;
  invoiceError?: string;
  requireCorporateInvoice?: boolean;
  compact?: boolean;
  /** 管理员代客接受报价时关闭。客户结算默认展示。 */
  showPointsSection?: boolean;
  /** 订单已选定付款方式时关闭，只保留积分。 */
  showPaymentSection?: boolean;
}) {
  const sectionClass = compact ? 'mb-4' : 'mb-8';
  const isPlatformPayment = isThirdPartyPaymentMethod(paymentMethod);
  const hasBluePointsActive = Boolean(
    dualDraft && !isPlatformPayment && (parseBluePointsToCents(dualDraft.blue || '0') ?? 0) > 0,
  );
  const activeWalletSource: DualWalletSource =
    dualDraft?.walletSource ?? (dualDraft?.useGroupWallets ? 'group' : 'personal');

  return (
    <div data-testid="checkout-payment-fields">
      {showPointsSection && <div className={`${sectionClass} rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
        <h2 className="mb-4 flex items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
          <Coins className="w-5 h-5 text-brand-600" />
          积分抵扣
        </h2>
        {pointsBalance?.dualWallet && (
          <div className={`mb-3 space-y-1 text-[length:var(--type-body)] tabular-nums ${uiSurfaces.textSecondary}`}>
            <p>个人蓝色积分 · 可用 {formatBluePointsFromCents(pointsBalance.dualWallet.personal.cashWalletCents)} 蓝分</p>
            <p>个人绿色积分 · 可用 {pointsBalance.dualWallet.personal.rebatePoints} 绿分 · 待解冻 {pointsBalance.dualWallet.personal.pendingRebatePoints} 绿分</p>
            {pointsBalance.dualWallet.group?.usable && <p>课题组 · {formatBluePointsFromCents(pointsBalance.dualWallet.group.cashWalletCents)} 蓝分 · {pointsBalance.dualWallet.group.rebatePoints} 绿分</p>}
            <p>100 绿色积分 = 1 元，新获绿色积分在确认收货满 30 天后自动入账。</p>
          </div>
        )}
        {onDualChange && pointsBalance?.dualWallet && (
          <label className="flex min-h-11 items-center gap-2 text-[length:var(--type-body)]">
            <input
              type="checkbox"
              checked={!!dualDraft}
              onChange={(event) =>
                onDualChange(
                  event.target.checked
                    ? { blue: '', green: '', walletSource: 'personal', useGroupWallets: false }
                    : null,
                )
              }
            />
            使用蓝色积分和绿色积分
          </label>
        )}
        {dualDraft && onDualChange ? (
          <div className="space-y-3 text-[length:var(--type-body)]">
            {pointsBalance?.dualWallet?.group?.usable && (
              <div className="space-y-1">
                <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                  积分账户来源（个人与课题组积分不可混用）
                </span>
                <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="积分账户来源">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[length:var(--type-meta)]">
                    <input
                      type="radio"
                      name="checkout-fields-wallet-source"
                      value="personal"
                      checked={activeWalletSource === 'personal'}
                      onChange={() =>
                        onDualChange({
                          ...dualDraft,
                          walletSource: 'personal',
                          useGroupWallets: false,
                        })
                      }
                    />
                    <span>个人积分账户</span>
                  </label>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[length:var(--type-meta)]">
                    <input
                      type="radio"
                      name="checkout-fields-wallet-source"
                      value="group"
                      checked={activeWalletSource === 'group'}
                      onChange={() =>
                        onDualChange({
                          ...dualDraft,
                          walletSource: 'group',
                          useGroupWallets: true,
                        })
                      }
                    />
                    <span>课题组积分账户</span>
                  </label>
                </div>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <label className="grid gap-1">
                  <span>使用蓝色积分</span>
                  <input
                    type="number"
                    aria-label="使用蓝色积分"
                    min="0"
                    step="0.01"
                    disabled={isPlatformPayment}
                    placeholder={isPlatformPayment ? '第三方平台暂不支持蓝分' : '输入使用蓝色积分（如 1.11）'}
                    value={isPlatformPayment ? '' : dualDraft.blue}
                    className={`min-h-11 w-full tabular-nums disabled:opacity-50 ${uiSurfaces.input}`}
                    onChange={(event) => onDualChange({ ...dualDraft, blue: event.target.value })}
                  />
                </label>
                {isPlatformPayment && (
                  <span className="text-[length:var(--type-meta)] text-[var(--brand-color-warning-text)]">
                    锐竞、喀斯玛暂不支持蓝色积分混合支付
                  </span>
                )}
              </div>
              <label className="grid gap-1">
                <span>使用绿色积分</span>
                <input
                  type="number"
                  aria-label="使用绿色积分"
                  min="0"
                  step="1"
                  placeholder="输入绿色积分整数"
                  value={dualDraft.green}
                  className={`min-h-11 w-full tabular-nums ${uiSurfaces.input}`}
                  onChange={(event) => onDualChange({ ...dualDraft, green: event.target.value })}
                />
              </label>
            </div>
          </div>
        ) : <>
          <p className="mb-4 text-[length:var(--type-body)] tabular-nums text-gray-600 dark:text-slate-700">{pointsBalance?.dualWallet && '以下仅使用历史积分。'}1 积分 = 1 元，可与个人积分、课题组积分合用，数量自行分配。</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-brand border border-gray-200 bg-white/70 p-4 dark:border-slate-400 dark:bg-slate-100/70">
              <p className="mb-2 text-right text-[length:var(--type-meta)] tabular-nums text-gray-600 dark:text-slate-700">
                可用 {pointsBalance?.personalPoints ?? 0}
              </p>
              <InputAffix
                type="number"
                label="个人积分"
                aria-label="个人积分"
                suffix="积分"
                min={0}
                max={pointsBalance?.personalPoints ?? 0}
                value={personalPoints}
                onChange={(event) => {
                  const next = Math.max(0, Math.floor(Number(event.target.value) || 0));
                  onPersonalPointsChange(next);
                }}
                className="tabular-nums"
                placeholder="输入抵扣积分"
              />
            </div>
            <div className="rounded-brand border border-gray-200 bg-white/70 p-4 dark:border-slate-400 dark:bg-slate-100/70">
              <p className="mb-2 text-right text-[length:var(--type-meta)] tabular-nums text-gray-600 dark:text-slate-700">
                可用 {pointsBalance?.group?.usable ? (pointsBalance.group.points ?? 0) : 0}
              </p>
              <InputAffix
                type="number"
                label={pointsBalance?.group ? `课题组积分 · ${pointsBalance.group.name}` : '课题组积分'}
                aria-label="课题组积分"
                suffix="积分"
                min={0}
                max={pointsBalance?.group?.usable ? (pointsBalance.group.points ?? 0) : 0}
                value={groupPoints}
                disabled={!pointsBalance?.group?.usable}
                onChange={(event) => {
                  const next = Math.max(0, Math.floor(Number(event.target.value) || 0));
                  onGroupPointsChange(next);
                }}
                className="tabular-nums"
                placeholder={
                  pointsBalance?.group?.status === 'pending'
                    ? '课题组待审核'
                    : pointsBalance?.group?.usable
                      ? '输入抵扣积分'
                      : '未加入课题组'
                }
              />
            </div>
          </div>
        </>}
        {pointsError && (
          <p className="mt-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{pointsDisplayText(pointsError)}</p>
        )}
        {!dualDraft && pointsDiscount > 0 && !pointsError && (
          <p className={`mt-3 text-[length:var(--type-body)] tabular-nums ${uiSurfaces.textInteractive}`}>
            本单抵扣 {formatPrice(pointsDiscount)}
            {paymentMethod === 'alipay' ? '（支付宝到账后扣减）' : '（下单后立即扣减）'}
          </p>
        )}
      </div>}

      {showPaymentSection && <div className={`${compact ? '' : 'mb-8'} rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
        <h2 className="mb-4 flex items-center gap-2 font-medium text-gray-900 dark:text-slate-900">
          <CreditCard className="w-5 h-5 text-brand-600" />
          付款方式
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="付款方式">
          {PAYMENT_METHODS.map((method) => {
            const disabledByBluePoints = hasBluePointsActive && isThirdPartyPaymentMethod(method.value);
            return (
              <label
                key={method.value}
                data-testid={`checkout-payment-${method.value}`}
                data-selected={paymentMethod === method.value}
                className={`dv-selection-card flex min-h-11 items-center gap-2 p-3 transition-colors ${
                  disabledByBluePoints
                    ? 'cursor-not-allowed border-gray-200 opacity-55 dark:border-slate-500'
                    : paymentMethod === method.value
                      ? 'cursor-pointer border-brand-400 bg-brand-50 dark:border-brand-600 dark:bg-brand-100/75'
                      : 'cursor-pointer border-gray-200 hover:border-brand-200 hover:bg-gray-50 dark:border-slate-400 dark:bg-slate-200/55 dark:hover:border-brand-500 dark:hover:bg-slate-200/80'
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  value={method.value}
                  checked={paymentMethod === method.value}
                  disabled={disabledByBluePoints}
                  onChange={() => {
                    if (disabledByBluePoints) return;
                    if (isThirdPartyPaymentMethod(method.value) && dualDraft && onDualChange) {
                      onDualChange({ ...dualDraft, blue: '' });
                    }
                    onPaymentMethodChange(method.value);
                  }}
                  className="accent-brand-600"
                  aria-label={method.label}
                />
                {method.image ? (
                  <Image src={method.image} alt={method.label} width={210} height={39} className="h-auto w-full max-w-[210px]" />
                ) : (
                  <span className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{method.label}</span>
                )}
                {disabledByBluePoints && (
                  <span className="ml-auto text-[11px] text-[var(--brand-color-warning-text)]">暂不支持蓝分混付</span>
                )}
              </label>
            );
          })}
        </div>
        {hasBluePointsActive && (
          <div className={`mt-3 ${uiSurfaces.statusWarning}`}>
            <p className="text-xs">
              已输入蓝色积分，目前暂不支持与锐竞、喀斯玛混合支付。
            </p>
          </div>
        )}
        {isPlatformPayment && (
          <div className="mt-3 rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
            <p className={`text-[length:var(--type-body)] ${uiSurfaces.text}`}>
              如有支付服务费，将在确认订单前显示。
            </p>
          </div>
        )}
        {normalizeOrderPaymentMethod(paymentMethod) === 'bank_transfer' && onInvoiceTitleChange && onInvoiceTaxIdChange && (
          <div className="mt-4 space-y-3 rounded-brand-lg border border-[var(--brand-color-border)] bg-[var(--surface-panel-muted)] p-4">
            <div className="rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
              <p className="text-[length:var(--type-meta)] leading-5 text-[var(--brand-color-warning-text)]">
                {CORPORATE_INVOICE_REMINDER}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                <span>
                  发票抬头
                  {requireCorporateInvoice && <span className="ml-0.5 text-[var(--brand-color-error-text)]">*</span>}
                </span>
                <input
                  type="text"
                  value={invoiceTitle ?? ''}
                  onChange={(event) => onInvoiceTitleChange(event.target.value)}
                  placeholder="请填写完整的单位、学校或公司全称"
                  aria-label="发票抬头"
                  className={`min-h-11 w-full px-3 text-[length:var(--type-body)] ${uiSurfaces.input}`}
                />
              </label>
              <label className="grid gap-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                <span>
                  统一社会信用代码（税号）
                  {requireCorporateInvoice && <span className="ml-0.5 text-[var(--brand-color-error-text)]">*</span>}
                </span>
                <input
                  type="text"
                  value={invoiceTaxId ?? ''}
                  onChange={(event) => onInvoiceTaxIdChange(event.target.value)}
                  placeholder="18 位统一社会信用代码（税号）"
                  aria-label="统一社会信用代码（税号）"
                  className={`min-h-11 w-full px-3 font-mono text-[length:var(--type-body)] uppercase ${uiSurfaces.input}`}
                />
              </label>
            </div>
            {invoiceError && (
              <p className="text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]" role="alert">
                {invoiceError}
              </p>
            )}
          </div>
        )}
      </div>}
    </div>
  );
}
