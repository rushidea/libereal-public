import type { PromotionPreference } from './cart-pricing-view';

export const INVALID_PROMOTION_PREFERENCE = 'INVALID_PROMOTION_PREFERENCE';
export const PROMOTION_PREFERENCE_UNAVAILABLE = 'PROMOTION_PREFERENCE_UNAVAILABLE';
export const MAX_PROMOTION_EXCLUSIONS = 16;

export function isPromotionPreferenceId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128 && !/[^A-Za-z0-9._:-]/.test(value);
}

/** An omitted preference and an empty exclusion list both select the default plan. */
export function parsePromotionPreference(value: unknown): Required<PromotionPreference> | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => key !== 'excludedPromotionIds')) throw new Error(INVALID_PROMOTION_PREFERENCE);
  if (!Object.hasOwn(value, 'excludedPromotionIds')) return;
  const ids: unknown = (value as Record<string, unknown>).excludedPromotionIds;
  if (!Array.isArray(ids) || ids.length > MAX_PROMOTION_EXCLUSIONS || [...ids].some((id) => !isPromotionPreferenceId(id))) {
    throw new Error(INVALID_PROMOTION_PREFERENCE);
  }
  return ids.length ? { excludedPromotionIds: [...new Set(ids as string[])].sort() } : undefined;
}
