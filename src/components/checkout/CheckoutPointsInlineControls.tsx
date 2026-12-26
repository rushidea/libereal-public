'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';
import { isThirdPartyPaymentMethod } from '@/data/payment-methods';
import { formatBluePointsFromCents, formatPoints, formatYuanFromCents } from '@/lib/points';
import type { CustomerSafeDualWalletSummary } from '@/lib/points-dual-wallet-checkout';
import type { DualWalletSource } from '@/lib/points-tier-engine';
import { POINTS_BADGE_TONE_CLASSES } from '@/lib/storefront-points-badge';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { CheckoutPointsBalance } from '@/components/checkout/CheckoutPaymentFields';

export interface CheckoutOrderLineLabel {
  key: string;
  name: string;
  brand?: string;
  catalogNumber?: string;
}

export interface CheckoutPointsInlineControlsProps {
  pointsBalance: (CheckoutPointsBalance & {
    group?: (NonNullable<CheckoutPointsBalance['group']> & {
      locked?: boolean;
      role?: string;
    }) | null;
  }) | null;
  pricingPreviewDualWallet: CustomerSafeDualWalletSummary | null;
  pricingPreviewLoading: boolean;
  orderLines: ReadonlyArray<CheckoutOrderLineLabel>;
  totalBeforePointsCents: number;
  paymentMethod: string;
  walletSource: DualWalletSource;
  onWalletSourceChange: (next: DualWalletSource) => void;
  useRebatePoints: boolean;
  onUseRebatePointsChange: (checked: boolean, suggestedPoints: number) => void;
  rebatePointsInput: string;
  onRebatePointsInputChange: (value: string) => void;
  useCashWallet: boolean;
  onUseCashWalletChange: (checked: boolean, suggestedBluePoints: string) => void;
  bluePointsInput: string;
  onBluePointsInputChange: (value: string) => void;
  blueInputValid: boolean;
  useLegacyPointsFallback: boolean;
  onUseLegacyPointsFallbackChange: (checked: boolean) => void;
  personalPointsInput: number;
  onPersonalPointsInputChange: (value: number) => void;
  groupPointsInput: number;
  onGroupPointsInputChange: (value: number) => void;
  legacyPointsDiscount: number;
  pointsError: string;
}

export default function CheckoutPointsInlineControls({
  pointsBalance,
  pricingPreviewDualWallet,
  pricingPreviewLoading,
  orderLines,
  totalBeforePointsCents,
  paymentMethod,
  walletSource,
  onWalletSourceChange,
  useRebatePoints,
  onUseRebatePointsChange,
  rebatePointsInput,
  onRebatePointsInputChange,
  useCashWallet,
  onUseCashWalletChange,
  bluePointsInput,
  onBluePointsInputChange,
  blueInputValid,
  useLegacyPointsFallback,
  onUseLegacyPointsFallbackChange,
  personalPointsInput,
  onPersonalPointsInputChange,
  groupPointsInput,
  onGroupPointsInputChange,
  legacyPointsDiscount,
  pointsError,
}: CheckoutPointsInlineControlsProps) {
  if (!pointsBalance) return null;

  const dw = pointsBalance.dualWallet ?? null;
  const hasDualWalletPayload = Boolean(dw);
  const isDualWalletMode = hasDualWalletPayload && !useLegacyPointsFallback;
  const hasLegacyBalance =
    (pointsBalance.personalPoints ?? 0) > 0
    || Boolean(pointsBalance.group?.usable && (pointsBalance.group.points ?? 0) > 0);
  const isThirdParty = isThirdPartyPaymentMethod(paymentMethod);

  if (isDualWalletMode && dw) {
    const groupUsable = Boolean(dw.group?.usable);
    const activeSource: DualWalletSource = walletSource === 'group' && groupUsable ? 'group' : 'personal';
    const sourceLabel = activeSource === 'group' ? '课题组账户' : '个人账户';

    const availableCashCents =
      activeSource === 'group' && dw.group
        ? dw.group.cashWalletCents
        : dw.personal.cashWalletCents;
    const availableRebatePoints =
      activeSource === 'group' && dw.group
        ? dw.group.rebatePoints
        : dw.personal.rebatePoints;

    const maxOrderCap = pricingPreviewDualWallet
      ? (pricingPreviewDualWallet.totals.maxOrderRebateRedeemPoints
        ?? pricingPreviewDualWallet.lines.reduce((sum, line) => sum + line.maxRebateRedeemPoints, 0))
      : null;
    const usableGreenMax =
      maxOrderCap != null ? Math.min(maxOrderCap, availableRebatePoints) : availableRebatePoints;

    const redeemedRebatePoints = pricingPreviewDualWallet?.totals.redeemedRebatePoints ?? 0;
    const cashWalletCentsUsed = pricingPreviewDualWallet?.totals.cashWalletCentsUsed ?? 0;
    const remainingAfterGreenCents = Math.max(0, totalBeforePointsCents - redeemedRebatePoints);
    const usableBlueMaxCents = Math.min(availableCashCents, remainingAfterGreenCents);
    const suggestedBluePoints = formatBluePointsFromCents(usableBlueMaxCents).replaceAll(',', '');
    const greenLines = pricingPreviewDualWallet?.lines ?? [];

    return (
      <div
        data-testid="checkout-inline-points"
        className={`mt-3 space-y-2.5 border-t pt-3 ${uiSurfaces.border}`}
      >
        {dw.group && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--brand-color-text-secondary)]">
              <span>积分使用账户</span>
              <span>个人与课题组积分不可混用</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="积分使用账户">
              <label
                className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                  activeSource === 'personal'
                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text)]'
                    : `${uiSurfaces.border} text-[var(--brand-color-text-secondary)]`
                }`}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="dual-wallet-source"
                    value="personal"
                    checked={activeSource === 'personal'}
                    onChange={() => onWalletSourceChange('personal')}
                    className="h-4 w-4 accent-brand-600"
                  />
                  <span>个人积分账户</span>
                </span>
                <span className="tabular-nums">
                  {dw.personal.rebatePoints} 绿分 · {formatBluePointsFromCents(dw.personal.cashWalletCents)} 蓝分
                </span>
              </label>

              <label
                className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                  !groupUsable
                    ? `cursor-not-allowed opacity-55 ${uiSurfaces.border} text-[var(--brand-color-text-secondary)]`
                    : activeSource === 'group'
                      ? 'cursor-pointer border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-active)] text-[var(--brand-color-text)]'
                      : `cursor-pointer ${uiSurfaces.border} text-[var(--brand-color-text-secondary)]`
                }`}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="dual-wallet-source"
                    value="group"
                    checked={activeSource === 'group'}
                    disabled={!groupUsable}
                    onChange={() => onWalletSourceChange('group')}
                    className="h-4 w-4 accent-brand-600"
                  />
                  <span>课题组 · {dw.group.name}</span>
                </span>
                <span className="tabular-nums">
                  {!groupUsable
                    ? '待审核不可用'
                    : `${dw.group.rebatePoints} 绿分 · ${formatBluePointsFromCents(dw.group.cashWalletCents)} 蓝分`}
                </span>
              </label>
            </div>
          </div>
        )}

        {/* 绿色积分激活行与计算小框 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="checkout-use-rebate-points"
              className={`flex min-h-11 items-center gap-2 text-sm text-[var(--brand-color-text)] ${
                availableRebatePoints <= 0 ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
              }`}
            >
              <input
                id="checkout-use-rebate-points"
                type="checkbox"
                checked={useRebatePoints}
                disabled={availableRebatePoints <= 0}
                onChange={(event) => onUseRebatePointsChange(event.target.checked, usableGreenMax)}
                className="h-4 w-4 accent-brand-600"
              />
              <span className="font-medium">绿色积分</span>
            </label>
            <span className="text-xs tabular-nums text-[var(--brand-color-text-secondary)]">
              {useRebatePoints && redeemedRebatePoints > 0 ? (
                <span className="font-medium text-[var(--brand-color-text-interactive)]">
                  -{redeemedRebatePoints} 绿分（-{formatYuanFromCents(redeemedRebatePoints)}）
                </span>
              ) : maxOrderCap === 0 ? (
                '本单所选商品暂不支持绿分抵扣'
              ) : maxOrderCap != null ? (
                availableRebatePoints > 0
                  ? `本单最多可用 ${usableGreenMax} 绿分（账户可用 ${availableRebatePoints}）`
                  : `可用 0 绿分（本单商品最高可抵 ${maxOrderCap} 绿分）`
              ) : (
                `可用 ${availableRebatePoints} 绿分`
              )}
            </span>
          </div>

          {useRebatePoints && (
            <div
              data-testid="green-points-calculator-box"
              className={`space-y-2.5 rounded-brand p-3.5 text-xs ${uiSurfaces.panel}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--brand-color-text)]">
                <span className="tabular-nums">
                  {pricingPreviewLoading && maxOrderCap == null
                    ? '核算可用绿分中…'
                    : maxOrderCap != null
                      ? `本单最高可抵 ${maxOrderCap} 绿分（${formatYuanFromCents(maxOrderCap)}）`
                      : '本单可用绿分'}
                </span>
                <span className="tabular-nums text-[var(--brand-color-text-secondary)]">
                  {sourceLabel}可用 {availableRebatePoints} · 本次上限 {usableGreenMax} 绿分
                </span>
              </div>

              {maxOrderCap === 0 ? (
                <p className="text-xs text-[var(--brand-color-warning-text)]">
                  本单暂不支持绿分抵扣
                </p>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    id="checkout-rebate-points-input"
                    type="number"
                    aria-label="使用绿色积分"
                    min={0}
                    max={usableGreenMax}
                    step={1}
                    disabled={availableRebatePoints <= 0}
                    value={rebatePointsInput}
                    onChange={(event) => {
                      const raw = event.target.value;
                      if (raw === '') {
                        onRebatePointsInputChange('0');
                        return;
                      }
                      const next = Math.max(0, Math.floor(Number(raw) || 0));
                      onRebatePointsInputChange(String(next));
                    }}
                    className={`min-h-11 min-w-0 flex-1 px-3 py-2 text-sm tabular-nums disabled:opacity-50 ${uiSurfaces.input}`}
                    placeholder={`输入使用绿分（最多 ${usableGreenMax}）`}
                  />
                  <button
                    type="button"
                    disabled={availableRebatePoints <= 0 || usableGreenMax <= 0}
                    onClick={() => onRebatePointsInputChange(String(usableGreenMax))}
                    className={`min-h-11 shrink-0 rounded-lg border px-3 text-xs font-medium disabled:opacity-40 ${uiSurfaces.border} ${uiSurfaces.buttonSecondary}`}
                  >
                    用满本单可用
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums text-[var(--brand-color-text-secondary)]">
                <span>100 绿分 = ¥1 · 确认收货满 30 天后可用</span>
                <span className="font-medium text-[var(--brand-color-text-interactive)]">
                  本单实际抵扣：{redeemedRebatePoints} 绿分（{formatYuanFromCents(redeemedRebatePoints)}）
                </span>
              </div>

              {greenLines.length > 0 && (
                <details className={`border-t border-dashed pt-2 ${uiSurfaces.border}`}>
                  <summary className="cursor-pointer text-xs text-[var(--brand-color-text-interactive)]">
                    查看各商品绿分明细
                  </summary>
                  <ul className="mt-2 space-y-1.5">
                    {greenLines.map((line, idx) => {
                      const matchedOrderLine = orderLines[idx];
                      const title = matchedOrderLine?.name || `商品明细 #${idx + 1}`;
                      return (
                        <li
                          key={line.lineId || idx}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--brand-color-text-secondary)]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[var(--brand-color-text)]">{title}</span>
                            {line.greenTierLabel && (
                              <span
                                className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] tabular-nums ${POINTS_BADGE_TONE_CLASSES[line.badgeGroup]}`}
                              >
                                {line.greenTierLabel}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 tabular-nums text-[var(--brand-color-text)]">
                            {line.maxRebateRedeemPoints > 0 ? `可用 ${line.maxRebateRedeemPoints} 绿分` : '不可抵扣'}
                            {line.earnedRebatePoints > 0 ? ` · +${formatPoints(line.earnedRebatePoints)} Green Points` : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>

        {/* 蓝色积分激活行与计算小框 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="checkout-use-cash-wallet"
              className={`flex min-h-11 items-center gap-2 text-sm text-[var(--brand-color-text)] ${
                isThirdParty || availableCashCents <= 0 ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
              }`}
            >
              <input
                id="checkout-use-cash-wallet"
                type="checkbox"
                checked={useCashWallet && !isThirdParty}
                disabled={isThirdParty || availableCashCents <= 0}
                onChange={(event) => onUseCashWalletChange(event.target.checked, suggestedBluePoints)}
                className="h-4 w-4 accent-brand-600"
              />
              <span className="font-medium">蓝色积分</span>
            </label>
            <span className="text-xs tabular-nums text-[var(--brand-color-text-secondary)]">
              {isThirdParty ? (
                <span className="text-[var(--brand-color-warning-text)]">
                  锐竞/喀斯玛暂不支持蓝分混合支付
                </span>
              ) : useCashWallet && cashWalletCentsUsed > 0 ? (
                <span className="font-medium text-[var(--brand-color-text-interactive)]">
                  -{formatBluePointsFromCents(cashWalletCentsUsed)} 蓝分（-{formatYuanFromCents(cashWalletCentsUsed)}）
                </span>
              ) : (
                `可用 ${formatBluePointsFromCents(availableCashCents)} 蓝分`
              )}
            </span>
          </div>

          {useCashWallet && !isThirdParty && (
            <div
              data-testid="blue-points-calculator-box"
              className={`space-y-2.5 rounded-brand p-3.5 text-xs ${uiSurfaces.panel}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums text-[var(--brand-color-text-secondary)]">
                <span>
                  {sourceLabel}可用 {formatBluePointsFromCents(availableCashCents)} · 本单剩余可抵 {formatBluePointsFromCents(remainingAfterGreenCents)} 蓝分
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="checkout-cash-wallet-input"
                  type="number"
                  aria-label="使用蓝色积分"
                  min={0}
                  step="0.01"
                  disabled={availableCashCents <= 0}
                  value={bluePointsInput}
                  onChange={(event) => onBluePointsInputChange(event.target.value)}
                  className={`min-h-11 min-w-0 flex-1 px-3 py-2 text-sm tabular-nums disabled:opacity-50 ${uiSurfaces.input}`}
                  placeholder="输入使用蓝色积分（如 1.11）"
                />
                <button
                  type="button"
                  disabled={availableCashCents <= 0 || usableBlueMaxCents <= 0}
                  onClick={() => onBluePointsInputChange(suggestedBluePoints)}
                  className={`min-h-11 shrink-0 rounded-lg border px-3 text-xs font-medium disabled:opacity-40 ${uiSurfaces.border} ${uiSurfaces.buttonSecondary}`}
                >
                  全部使用
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums text-[var(--brand-color-text-secondary)]">
                <span>暂不支持与锐竞、喀斯玛混合支付</span>
                <span className="font-medium text-[var(--brand-color-text-interactive)]">
                  本单实际抵扣：{formatBluePointsFromCents(cashWalletCentsUsed)} 蓝分（{formatYuanFromCents(cashWalletCentsUsed)}）
                </span>
              </div>
            </div>
          )}
        </div>

        {!blueInputValid && (
          <p role="alert" className={uiSurfaces.statusError}>
            请输入非负蓝色积分，最多保留两位小数。
          </p>
        )}
        {pointsError && (
          <p role="alert" className={uiSurfaces.statusError}>
            {pointsDisplayText(pointsError)}
          </p>
        )}

        {hasLegacyBalance && (
          <div className={`border-t border-dashed pt-2 ${uiSurfaces.border}`}>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-[var(--brand-color-text-secondary)]">
              <input
                type="checkbox"
                checked={useLegacyPointsFallback}
                onChange={(event) => onUseLegacyPointsFallbackChange(event.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              <span>改用历史积分账户</span>
            </label>
          </div>
        )}
      </div>
    );
  }

  // Legacy points fallback (only when account lacks dualWallet or user explicitly switches to legacy account)
  const showLegacyPanel = !hasDualWalletPayload && !hasLegacyBalance ? false : true;
  if (!showLegacyPanel) {
    return pointsError ? (
      <p role="alert" className={`mt-2 ${uiSurfaces.statusError}`}>
        {pointsDisplayText(pointsError)}
      </p>
    ) : null;
  }

  return (
    <div
      data-testid="checkout-inline-legacy-points"
      className={`mt-3 space-y-3 border-t pt-3 ${uiSurfaces.border}`}
    >
      {hasDualWalletPayload && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-[var(--brand-color-text-secondary)]">
          <input
            type="checkbox"
            checked={useLegacyPointsFallback}
            onChange={(event) => onUseLegacyPointsFallbackChange(event.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          <span>改用历史积分账户</span>
        </label>
      )}
      <p className="text-xs tabular-nums text-[var(--brand-color-text-secondary)]">
        历史积分 1 积分 = ¥1.00，可自行填写个人积分或课题组积分。
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className={`rounded-brand-lg p-3 ${uiSurfaces.panel}`}>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--brand-color-text)]">个人积分</span>
            <span className="tabular-nums text-[var(--brand-color-text-secondary)]">
              可用 {pointsBalance.personalPoints ?? 0}
            </span>
          </div>
          <input
            type="number"
            aria-label="个人积分"
            min={0}
            max={pointsBalance.personalPoints ?? 0}
            value={personalPointsInput}
            onChange={(event) => {
              const next = Math.max(0, Math.floor(Number(event.target.value) || 0));
              onPersonalPointsInputChange(next);
            }}
            className={`min-h-11 w-full px-3 py-2 text-sm tabular-nums ${uiSurfaces.input}`}
            placeholder="输入抵扣积分"
          />
        </div>
        <div className={`rounded-brand-lg p-3 ${uiSurfaces.panel}`}>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--brand-color-text)]">
              课题组积分{pointsBalance.group ? ` · ${pointsBalance.group.name}` : ''}
            </span>
            <span className="tabular-nums text-[var(--brand-color-text-secondary)]">
              可用 {pointsBalance.group?.usable ? (pointsBalance.group.points ?? 0) : 0}
            </span>
          </div>
          <input
            type="number"
            aria-label="课题组积分"
            min={0}
            max={pointsBalance.group?.usable ? (pointsBalance.group.points ?? 0) : 0}
            value={groupPointsInput}
            disabled={!pointsBalance.group?.usable}
            onChange={(event) => {
              const next = Math.max(0, Math.floor(Number(event.target.value) || 0));
              onGroupPointsInputChange(next);
            }}
            className={`min-h-11 w-full px-3 py-2 text-sm tabular-nums disabled:opacity-50 ${uiSurfaces.input}`}
            placeholder={
              pointsBalance.group?.status === 'pending'
                ? '课题组待审核'
                : pointsBalance.group?.usable
                  ? '输入抵扣积分'
                  : '未加入课题组'
            }
          />
        </div>
      </div>
      {legacyPointsDiscount > 0 && !pointsError && (
        <p className="text-xs tabular-nums text-[var(--brand-color-text-interactive)]">
          本单抵扣 {formatYuanFromCents(Math.round(legacyPointsDiscount * 100))}
          {paymentMethod === 'alipay' ? '（支付宝到账后扣减）' : '（下单后立即扣减）'}
        </p>
      )}
      {pointsError && (
        <p role="alert" className={uiSurfaces.statusError}>
          {pointsDisplayText(pointsError)}
        </p>
      )}
    </div>
  );
}
