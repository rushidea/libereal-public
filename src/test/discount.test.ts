import { describe, it, expect } from 'vitest';
import {
  DEFAULT_TIER,
  TIERS,
  getTierByRollingSpend,
} from '@/lib/discount';

describe('getTierByRollingSpend', () => {
  it('selects the highest matching tier threshold and falls back to DEFAULT_TIER', () => {
    const customTiers = [
      { level: 1, min: 0, name: 'tier-a', creditLimit: 1000, discountRate: 1 },
      { level: 2, min: 5000, name: 'tier-b', creditLimit: 3000, discountRate: 0.95 },
    ];
    expect(getTierByRollingSpend(0, customTiers).name).toBe('tier-a');
    expect(getTierByRollingSpend(5000, customTiers).name).toBe('tier-b');
    expect(getTierByRollingSpend(100, [])).toEqual(DEFAULT_TIER);
    expect(TIERS[0]).toEqual(DEFAULT_TIER);
  });
});
