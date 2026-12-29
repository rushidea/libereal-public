import type { NextRequest } from 'next/server';
import { readBrainV2Events } from '@/lib/harness-tools/brain-v2-queue';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';
import { v4EventsQuerySchema } from '@/lib/harness-tools/brain-v2-v4-contract';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(
    request,
    'harness.brain.v2.read',
    'events',
    async ({ client, region }) => readBrainV2Events(
      brainV2Query(request, v4EventsQuerySchema),
      { clientId: client.clientId, region },
    ),
    { preserveTopLevelKeys: ['nextCursor'] },
  );
}
