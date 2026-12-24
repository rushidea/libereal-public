import type { NextRequest } from 'next/server';
import { brainV2CalendarQuery, readBrainV2Calendar } from '@/lib/harness-tools/brain-v2-calendar';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'calendar', () =>
    readBrainV2Calendar(brainV2Query(request, brainV2CalendarQuery)));
}
