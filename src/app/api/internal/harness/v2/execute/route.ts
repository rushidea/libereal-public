import type { NextRequest } from 'next/server';
import { executeBrainV2 } from '@/lib/harness-tools/brain-v2-execute';
import { brainV2Body, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function POST(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.execute', 'execute', async identity => {
    return executeBrainV2(await brainV2Body(request, 96_000), identity);
  });
}
