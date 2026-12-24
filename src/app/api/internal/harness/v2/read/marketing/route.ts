import type { NextRequest } from 'next/server';
import { brainV2MarketingQuery, readBrainV2Marketing } from '@/lib/harness-tools/brain-v2-marketing';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'marketing', () =>
    readBrainV2Marketing(brainV2Query(request, brainV2MarketingQuery)));
}
