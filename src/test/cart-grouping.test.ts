import { expect, it } from 'vitest';
import { groupCartPricedItems } from '@/lib/cart-promotions/cart-grouping';

it('分组保留每个来源行一次，主品和加购归组且金额以分为单位', () => {
  const groups = groupCartPricedItems([{}, {}, {}, {}], {
    linePromotions: [
      [{ id: 'a', name: 'A', role: 'qualifier', savedCents: 0 }, { id: 'b', name: 'B', role: 'benefit', savedCents: 25 }],
      [{ id: 'a', name: 'A', role: 'benefit', savedCents: 150 }],
      [{ id: 'a', name: 'A', role: 'qualifier', savedCents: 0 }], [],
    ],
    appliedGroups: [{ id: 'a', name: 'A', savedCents: 150, lineIndices: [0, 1, 2] }, { id: 'b', name: 'B', savedCents: 25, lineIndices: [0] }],
  });
  expect(groups.flatMap((group) => group.lineIndices).sort()).toEqual([0, 1, 2, 3]);
  expect(groups.find((group) => group.id === 'a')?.lineIndices).toEqual([1, 2]);
  expect(groups.find((group) => group.id === 'b')?.lineIndices).toEqual([0]);
  expect(groups.reduce((sum, group) => sum + group.savedCents, 0)).toBe(175);
  expect(groupCartPricedItems([{}, {}], null, [2, 4])[0].lineIndices).toEqual([2, 4]);
});
