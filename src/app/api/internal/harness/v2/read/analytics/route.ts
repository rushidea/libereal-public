import type { NextRequest } from 'next/server';
import { brainV2AnalyticsInput, readBrainV2Analytics } from '@/lib/harness-tools/brain-v2-analytics';
import { brainV2Body, brainV2Parse, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function POST(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'analytics', async () => {
    return readBrainV2Analytics(brainV2Parse(brainV2AnalyticsInput, await brainV2Body(request)));
  });
}
