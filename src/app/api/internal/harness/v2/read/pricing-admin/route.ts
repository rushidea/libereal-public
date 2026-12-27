import type { NextRequest } from 'next/server';
import { brainV2PricingAdminQuery, readBrainV2PricingAdmin } from '@/lib/harness-tools/brain-v2-pricing-admin';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(
    request,
    'harness.brain.v2.read',
    'pricing-admin',
    () => readBrainV2PricingAdmin(brainV2Query(request, brainV2PricingAdminQuery)),
  );
}
