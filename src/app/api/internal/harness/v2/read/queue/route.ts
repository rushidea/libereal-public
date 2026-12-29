import type { NextRequest } from 'next/server';
import { readBrainV2Queue } from '@/lib/harness-tools/brain-v2-queue';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';
import { v4QueueQuerySchema } from '@/lib/harness-tools/brain-v2-v4-contract';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(
    request,
    'harness.brain.v2.read',
    'queue',
    async ({ region }) => readBrainV2Queue(brainV2Query(request, v4QueueQuerySchema), region),
    { preserveTopLevelKeys: ['nextCursor'] },
  );
}
