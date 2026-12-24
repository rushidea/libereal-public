import type { NextRequest } from 'next/server';
import { brainV2FinanceQuery, readBrainV2Finance } from '@/lib/harness-tools/brain-v2-finance';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'finance', () =>
    readBrainV2Finance(brainV2Query(request, brainV2FinanceQuery)));
}
