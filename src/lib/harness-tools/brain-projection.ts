import { isInquiryStatus } from '@/lib/inquiry-status';
import { isOrderStatus } from '@/lib/order-domain';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { isMonitorId } from './auth';
import type { BrainAction, BrainDomain, EnumValue } from './brain-contract';

export function allowedValue<T extends readonly string[]>(values: T, value: unknown): EnumValue<T> {
  return typeof value === 'string' && values.includes(value) ? value as T[number] : 'unknown';
}
export const inquiryStatus = (value: unknown) => isInquiryStatus(value) ? value : 'unknown';
export const orderStatus = (value: unknown) => isOrderStatus(value) ? value : 'unknown';
export function brainId(value: unknown) {
  if (!isMonitorId(value)) throw new Error('Invalid stored business identifier');
  return value;
}
// Versions hash the returned business fields (including any projected updatedAt), never the request's readAt or unprojected source data.
export function versioned<T extends object>(fields: T) {
  return { ...fields, objectVersion: pricingContentHash(fields) };
}
const actionPolicy = {
  inquiry: ['review_inquiry', 2], pricing: ['review_pricing', 2], order: ['review_merchant_approval', 3],
  purchase: ['review_purchase_preparation', 2], fulfillment: ['review_fulfillment_event', 2],
  finance: ['review_finance_action', 3], after_sale: ['review_after_sale', 3],
} as const;
export function actionPreviews(domains: readonly BrainDomain[]): BrainAction[] {
  return domains.map(domain => {
    const [code, phase] = actionPolicy[domain];
    return { domain, code, phase, requiresApproval: phase === 3, enabled: false };
  });
}
