import type { CartPricingView } from './cart-pricing-view';

type CartPricedGroup = { id: string | null; name: string | null; savedCents: number; lineIndices: number[] };

/** Preview indexes always refer to the original cart request, including inquiry rows. */
export function groupCartPricedItems(
  items: readonly unknown[],
  preview?: Partial<Pick<CartPricingView, 'linePromotions' | 'appliedGroups'>> | null,
  originalIndices: readonly number[] = items.map((_, index) => index),
): CartPricedGroup[] {
  if (originalIndices.length !== items.length || new Set(originalIndices).size !== originalIndices.length
    || originalIndices.some((index) => !Number.isSafeInteger(index) || index < 0)) throw new Error('INVALID_CART_LINE_MAPPING');
  const groups = new Map<string, CartPricedGroup>();
  for (const group of preview?.appliedGroups ?? []) {
    groups.set(group.id, { id: group.id, name: group.name, savedCents: group.savedCents, lineIndices: [] });
  }
  const ordinary: CartPricedGroup = { id: null, name: null, savedCents: 0, lineIndices: [] };
  for (const index of originalIndices) {
    const promotions = preview?.linePromotions?.[index]?.filter((entry) => groups.has(entry.id)) ?? [];
    const primary = promotions.find((entry) => entry.role === 'benefit' && entry.savedCents > 0)
      ?? promotions.find((entry) => entry.role === 'benefit')
      ?? promotions.find((entry) => entry.role === 'qualifier');
    const group = primary ? groups.get(primary.id)! : ordinary;
    group.lineIndices.push(index);
  }
  return [...groups.values(), ordinary].filter((group) => group.lineIndices.length > 0);
}
