import { isThirdPartyPaymentMethod, normalizeOrderPaymentMethod, type OrderPaymentMethod } from '@/data/payment-methods';
import {
  calculateCheckoutFeeAdjustments,
  calculateCheckoutSettlementAdjustments,
} from '@/lib/checkout-fees';
import type { ShippingItemInput, ShippingQuote } from '@/lib/checkout-shipping';

export type CheckoutAdjustment = {
  type: string;
  label: string;
  amount: number;
  reason?: string | null;
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Payment-method fees follow the public checkout policy.
 * Deployment-specific rates stay in calculateCheckoutFeeAdjustments; this helper does not embed them.
 */
export function paymentMethodAdjustments(paymentMethod: unknown, netMerchandise: number): CheckoutAdjustment[] {
  const normalized = normalizeOrderPaymentMethod(paymentMethod);
  if (!normalized) return [];
  return calculateCheckoutFeeAdjustments(netMerchandise, isThirdPartyPaymentMethod(normalized));
}

export function checkoutSettlementAdjustments(input: {
  paymentMethod: unknown;
  netMerchandise: number;
  addressText?: string | null;
  items?: ShippingItemInput[];
  shippingFeeOverride?: number | null;
}): {
  shipping: ShippingQuote;
  effectiveShippingFee: number;
  shippingAdjustment: CheckoutAdjustment | null;
  feeAdjustments: CheckoutAdjustment[];
  adjustments: CheckoutAdjustment[];
} {
  const normalized = normalizeOrderPaymentMethod(input.paymentMethod);
  return calculateCheckoutSettlementAdjustments({
    netMerchandise: input.netMerchandise,
    isThirdPartyPayment: normalized ? isThirdPartyPaymentMethod(normalized) : false,
    addressText: input.addressText,
    items: input.items,
    shippingFeeOverride: input.shippingFeeOverride,
  });
}

export function describeCheckoutPayable(input: {
  goodsSubtotal: number;
  paymentMethod: unknown;
  addressText?: string | null;
  items?: ShippingItemInput[];
  personalPoints?: number;
  groupPoints?: number;
}) {
  const paymentMethod = normalizeOrderPaymentMethod(input.paymentMethod);
  const settlement = checkoutSettlementAdjustments({
    paymentMethod,
    netMerchandise: input.goodsSubtotal,
    addressText: input.addressText,
    items: input.items,
  });
  const shippingFee = settlement.effectiveShippingFee;
  const fees = settlement.feeAdjustments;
  const feeTotal = roundMoney(fees.reduce((sum, fee) => sum + fee.amount, 0));
  const payableBeforePoints = roundMoney(input.goodsSubtotal + shippingFee + feeTotal);
  const requestedPoints = Math.max(0, Math.floor(input.personalPoints ?? 0)) + Math.max(0, Math.floor(input.groupPoints ?? 0));
  const pointsDiscount = Math.min(requestedPoints, Math.max(0, payableBeforePoints));
  return {
    paymentMethod,
    shipping: settlement.shipping,
    shippingFee,
    fees,
    adjustments: settlement.adjustments,
    payableBeforePoints,
    pointsDiscount,
    payable: roundMoney(payableBeforePoints - pointsDiscount),
  };
}

export function pointsRedeemAdjustment(breakdown: {
  personalPoints: number;
  groupPoints: number;
  pointsDiscount: number;
} | null | undefined): CheckoutAdjustment | null {
  if (!breakdown || breakdown.pointsDiscount <= 0) return null;
  return {
    type: 'points_redeem',
    label: '积分抵扣',
    amount: -breakdown.pointsDiscount,
    reason: [
      breakdown.personalPoints > 0 ? `个人 ${breakdown.personalPoints} 分` : null,
      breakdown.groupPoints > 0 ? `课题组 ${breakdown.groupPoints} 分` : null,
    ].filter(Boolean).join(' + ') || null,
  };
}

export function isCheckoutPaymentMethod(value: unknown): value is OrderPaymentMethod {
  return normalizeOrderPaymentMethod(value) != null;
}
