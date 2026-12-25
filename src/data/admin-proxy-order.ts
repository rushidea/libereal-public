import { isThirdPartyPaymentMethod } from '@/data/payment-methods';
import { calculateCheckoutSettlementAdjustments } from '@/lib/checkout-fees';
import type { ShippingItemInput, ShippingQuote } from '@/lib/checkout-shipping';

export const ADMIN_PROXY_ORDER_PATH = '/api/admin/orders';

export type AdminProxyOrderItem = {
  productId: string;
  variantId?: string | null;
  name: string;
  brand: string;
  catalogNumber: string;
  spec: string | null;
  unit?: string | null;
  price: number;
  quantity: number;
  shippedQty: 0;
  leadTime: null;
  status: 'pending';
};

export type AdminProxyOrderAddress = {
  id: string;
  name: string;
  phone: string;
  address: string;
  institution: string | null;
};

export type AdminProxyOrderBody = {
  items: AdminProxyOrderItem[];
  paymentMethod: string;
  customerId?: string;
  customerEmail: string;
  platformFee: number;
  transferFee: number;
  shippingFee: number;
  addressId?: string;
  addressName?: string;
  addressPhone?: string;
  addressText?: string;
  addressInstitution?: string | null;
};

const ADMIN_MFA_ERRORS = new Set([
  'Admin MFA required',
  'Recent MFA verification required',
  'Admin authenticator policy required',
  '安全验证已失效，请重新验证',
]);

export function proxyOrderCheckoutCharges(input: {
  paymentMethod: string;
  subtotal: number;
  addressText?: string | null;
  items?: ShippingItemInput[];
  shippingFeeOverride?: number | null;
}): {
  shipping: ShippingQuote;
  shippingFee: number;
  platformFee: number;
  transferFee: number;
} {
  const settlement = calculateCheckoutSettlementAdjustments({
    netMerchandise: Math.max(0, Number.isFinite(input.subtotal) ? input.subtotal : 0),
    isThirdPartyPayment: isThirdPartyPaymentMethod(input.paymentMethod || ''),
    addressText: input.addressText,
    items: input.items,
    shippingFeeOverride: input.shippingFeeOverride,
  });
  const platformFee = settlement.feeAdjustments
    .filter((adj) => adj.type === 'platform_fee')
    .reduce((sum, adj) => sum + adj.amount, 0);
  const transferFee = settlement.feeAdjustments
    .filter((adj) => adj.type === 'transfer_fee')
    .reduce((sum, adj) => sum + adj.amount, 0);
  return {
    shipping: settlement.shipping,
    shippingFee: settlement.effectiveShippingFee,
    platformFee: Math.round((platformFee + Number.EPSILON) * 100) / 100,
    transferFee: Math.round((transferFee + Number.EPSILON) * 100) / 100,
  };
}

export function proxyOrderServiceFees(
  paymentMethod: string,
  subtotal: number,
  options?: { addressText?: string | null; items?: ShippingItemInput[]; shippingFeeOverride?: number | null },
) {
  const charges = proxyOrderCheckoutCharges({
    paymentMethod,
    subtotal,
    addressText: options?.addressText,
    items: options?.items,
    shippingFeeOverride: options?.shippingFeeOverride,
  });
  return {
    shippingFee: charges.shippingFee,
    platformFee: charges.platformFee,
    transferFee: charges.transferFee,
  };
}

export function buildAdminProxyOrderBody(input: {
  items: AdminProxyOrderItem[];
  paymentMethod: string;
  customerId?: string;
  customerEmail: string;
  subtotal: number;
  shippingItems?: ShippingItemInput[];
  shippingFeeOverride?: number | null;
  address?: AdminProxyOrderAddress | null;
}): AdminProxyOrderBody {
  const fees = proxyOrderServiceFees(input.paymentMethod, input.subtotal, {
    addressText: input.address?.address ?? null,
    items: input.shippingItems,
    shippingFeeOverride: input.shippingFeeOverride,
  });
  const body: AdminProxyOrderBody = {
    items: input.items,
    paymentMethod: input.paymentMethod,
    customerId: input.customerId,
    customerEmail: input.customerEmail,
    shippingFee: fees.shippingFee,
    platformFee: fees.platformFee,
    transferFee: fees.transferFee,
  };
  if (input.address) {
    body.addressId = input.address.id;
    body.addressName = input.address.name;
    body.addressPhone = input.address.phone;
    body.addressText = input.address.address;
    body.addressInstitution = input.address.institution;
  }
  return body;
}

export function adminProxyOrderErrorMessage(status: number, error: unknown): string {
  if (status === 403 && typeof error === 'string' && ADMIN_MFA_ERRORS.has(error)) {
    return '此操作需要再次确认身份。请到安全设置完成验证后再下单。';
  }
  if (status === 403) return '没有代客下单权限，请联系管理员开通后再试';
  if (typeof error === 'string' && /[\u4e00-\u9fff]/.test(error)) return error;
  return '创建订单失败，请重试';
}
