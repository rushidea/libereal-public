import { DEFAULT_PUBLIC_POINTS_TIER_POLICY, type PointsTierPolicy } from '@/lib/points-tier-engine';

/**
 * Active T1-T8 margin-tiered points policy.
 * Public source ships the zero-rate safe default policy; deployment overlays
 * replace this file (or provide commercial rates in private build artifacts).
 */
export const ACTIVE_POINTS_TIER_POLICY: PointsTierPolicy = DEFAULT_PUBLIC_POINTS_TIER_POLICY;

let testPolicyOverride: PointsTierPolicy | null = null;

export function getActivePointsTierPolicy(): PointsTierPolicy {
  return testPolicyOverride ?? ACTIVE_POINTS_TIER_POLICY;
}

export function setPointsTierPolicyForTest(policy: PointsTierPolicy | null): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('TEST_ONLY_POLICY_OVERRIDE');
  }
  testPolicyOverride = policy;
}
