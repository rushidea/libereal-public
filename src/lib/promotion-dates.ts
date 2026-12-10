export const OPEN_ENDED_PROMOTION_END = '2099-12-31T23:59:59.000Z';
export const OPEN_ENDED_PROMOTION_LABEL = '长期有效（售完即止）';

export function isOpenEndedPromotionEnd(value: string | Date | null | undefined): boolean {
  if (!value) return false;
  const date = typeof value === 'string' ? new Date(value) : value;
  return date.getUTCFullYear() >= 2099;
}
