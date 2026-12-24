import type { NextRequest } from 'next/server';
import { brainV2OperationsQuery, readBrainV2Operations } from '@/lib/harness-tools/brain-v2-operations';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'operations', () =>
    readBrainV2Operations(brainV2Query(request, brainV2OperationsQuery)));
}
