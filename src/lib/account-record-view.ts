import type { AlipayPaymentStatus } from '@/data/alipay-payment';

const alipayPaymentStatuses = {
  pending: true,
  processing: true,
  paid: true,
  expired: true,
  closed: true,
  failed: true,
  reconciliation: true,
} satisfies Record<AlipayPaymentStatus, true>;


export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDatedRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !('error' in value)
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.status === 'string' && value.status.length > 0
    && typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))
    && Array.isArray(value.items) && value.items.every(isRecord);
}

function isOptionalDate(value: unknown): boolean {
  return value == null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
}

function isOptionalString(value: unknown): boolean {
  return value == null || typeof value === 'string';
}

function isOptionalAlipayPayment(value: unknown): boolean {
  return value == null || (isRecord(value) && value.provider === 'alipay'
    && typeof value.status === 'string' && Object.hasOwn(alipayPaymentStatuses, value.status)
    && typeof value.expiresAt === 'string' && Number.isFinite(Date.parse(value.expiresAt))
    && isOptionalDate(value.paidAt) && isOptionalDate(value.notifiedAt)
    && isOptionalString(value.outTradeNo) && isOptionalString(value.tradeNo) && isOptionalString(value.attemptStatus));
}

export function isLinkedOrderRecord(value: unknown, inquiryId: string): boolean {
  return isDatedRecord(value) && value.inquiryId === inquiryId
    && typeof value.subtotal === 'number' && Number.isFinite(value.subtotal);
}

function isOptionalCustomerInvoices(value: unknown): boolean {
  return value == null || (Array.isArray(value) && value.every((entry) => isRecord(entry)
    && typeof entry.id === 'string' && entry.id.length > 0
    && typeof entry.number === 'string'
    && typeof entry.amountCents === 'number' && Number.isFinite(entry.amountCents)
    && typeof entry.grossCents === 'number' && Number.isFinite(entry.grossCents)
    && typeof entry.issuedAt === 'string' && Number.isFinite(Date.parse(entry.issuedAt))
    && typeof entry.downloadable === 'boolean'
    && (entry.ext == null || entry.ext === 'pdf' || entry.ext === 'ofd')));
}

export function isOrderRecord(value: unknown): boolean {
  return isDatedRecord(value)
    && typeof value.subtotal === 'number' && Number.isFinite(value.subtotal)
    && typeof value.adjustmentTotal === 'number' && Number.isFinite(value.adjustmentTotal)
    && typeof value.total === 'number' && Number.isFinite(value.total)
    && Array.isArray(value.adjustments) && value.adjustments.every(isRecord)
    && Array.isArray(value.shipments) && value.shipments.every(isRecord)
    && isOptionalAlipayPayment(value.payment)
    && isOptionalCustomerInvoices(value.customerInvoices);
}

function isOptionalQuote(value: unknown): boolean {
  return value == null || (isRecord(value)
    && typeof value.id === 'string' && typeof value.status === 'string'
    && typeof value.version === 'number' && Number.isInteger(value.version)
    && typeof value.subtotal === 'number' && Number.isFinite(value.subtotal)
    && Array.isArray(value.items) && value.items.every(isRecord));
}

export function isInquiryRecord(value: unknown): boolean {
  return isDatedRecord(value)
    && typeof value.subtotal === 'number' && Number.isFinite(value.subtotal)
    && isOptionalQuote(value.activeQuote) && isOptionalQuote(value.currentQuote);
}
