import {
  calculateShippingQuote,
  type CheckoutShippingPolicy,
  type ShippingItemInput,
  type ShippingQuote,
} from '@/lib/checkout-shipping';

export type CheckoutFeeMode = 'gross_up' | 'additive';

export type CheckoutFeePolicy = {
  platformRate: number;
  platformFeeMode?: CheckoutFeeMode;
  transferFee: number;
  shipping?: CheckoutShippingPolicy | null;
};

export type CheckoutFeeAdjustment = {
  type: 'shipping' | 'platform_fee' | 'transfer_fee';
  label: string;
  amount: number;
  reason?: string | null;
};

export type CheckoutSettlementResult = {
  shipping: ShippingQuote;
  effectiveShippingFee: number;
  shippingAdjustment: CheckoutFeeAdjustment | null;
  feeAdjustments: CheckoutFeeAdjustment[];
  adjustments: CheckoutFeeAdjustment[];
};

/** Merchant-specific checkout fees and shipping tariffs are supplied by deployment policy; public defaults add none. */
export const PUBLIC_CHECKOUT_FEE_POLICY: CheckoutFeePolicy = {
  platformRate: 0,
  platformFeeMode: 'gross_up',
  transferFee: 0,
  shipping: null,
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculatePlatformFeeAmount(
  baseAmount: number,
  policy: Pick<CheckoutFeePolicy, 'platformRate' | 'platformFeeMode'>,
): number {
  const base = Number.isFinite(baseAmount) ? Math.max(0, roundMoney(baseAmount)) : 0;
  const rate = policy.platformRate;
  if (!(base > 0) || !(rate > 0) || !(rate < 1)) return 0;

  if ((policy.platformFeeMode ?? 'gross_up') === 'additive') {
    return roundMoney(base * rate);
  }
  const gross = roundMoney(base / (1 - rate));
  return roundMoney(gross - base);
}

export function calculateCheckoutFeeAdjustments(
  baseAmount: number,
  isThirdPartyPayment: boolean,
  policy: CheckoutFeePolicy = PUBLIC_CHECKOUT_FEE_POLICY,
): Array<{ type: 'platform_fee' | 'transfer_fee'; label: string; amount: number; reason?: string | null }> {
  if (!isThirdPartyPayment) return [];
  const adjustments: Array<{ type: 'platform_fee' | 'transfer_fee'; label: string; amount: number; reason?: string | null }> = [];
  const platformFee = calculatePlatformFeeAmount(baseAmount, policy);
  if (platformFee > 0) {
    const pct = Math.round(policy.platformRate * 10000) / 100;
    const modeNote = (policy.platformFeeMode ?? 'gross_up') === 'gross_up'
      ? `第三方平台 ${pct}%（总价 ÷ ${(1 - policy.platformRate).toFixed(2)}）`
      : `第三方平台 ${pct}%`;
    adjustments.push({
      type: 'platform_fee',
      label: '平台服务费',
      amount: platformFee,
      reason: modeNote,
    });
  }
  if (policy.transferFee > 0) {
    adjustments.push({ type: 'transfer_fee', label: '转账手续费', amount: policy.transferFee });
  }
  return adjustments;
}

export function calculateCheckoutSettlementAdjustments(
  input: {
    netMerchandise: number;
    isThirdPartyPayment: boolean;
    addressText?: string | null;
    items?: ShippingItemInput[];
    shippingFeeOverride?: number | null;
  },
  policy: CheckoutFeePolicy = PUBLIC_CHECKOUT_FEE_POLICY,
): CheckoutSettlementResult {
  const netMerchandise = Number.isFinite(input.netMerchandise) ? Math.max(0, roundMoney(input.netMerchandise)) : 0;
  const shipping = calculateShippingQuote(
    {
      netMerchandise,
      addressText: input.addressText,
      items: input.items ?? [],
    },
    policy.shipping,
  );
  const hasOverride = typeof input.shippingFeeOverride === 'number' && Number.isFinite(input.shippingFeeOverride);
  const effectiveShippingFee = hasOverride
    ? roundMoney(Math.max(0, input.shippingFeeOverride!))
    : shipping.fee;

  const shippingAdjustment: CheckoutFeeAdjustment | null = effectiveShippingFee > 0
    ? {
        type: 'shipping',
        label: '运费',
        amount: effectiveShippingFee,
        reason: hasOverride ? '人工调整' : shipping.reason,
      }
    : null;

  const platformFeeBase = roundMoney(netMerchandise + effectiveShippingFee);
  const feeAdjustments = calculateCheckoutFeeAdjustments(
    platformFeeBase,
    input.isThirdPartyPayment,
    policy,
  );

  return {
    shipping,
    effectiveShippingFee,
    shippingAdjustment,
    feeAdjustments,
    adjustments: [
      ...(shippingAdjustment ? [shippingAdjustment] : []),
      ...feeAdjustments,
    ],
  };
}
