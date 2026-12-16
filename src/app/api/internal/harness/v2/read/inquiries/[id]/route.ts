import type { NextRequest } from 'next/server';
import { brainV2DetailQuery, readBrainV2Inquiry } from '@/lib/harness-tools/brain-v2-read';
import { brainV2Id, brainV2Parse, brainV2Query, brainV2Route, type BrainV2Params } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest, { params }: BrainV2Params) {
  return brainV2Route(request, 'harness.brain.v2.read', 'inquiries', async () => {
    const id = brainV2Parse(brainV2Id, (await params).id);
    return readBrainV2Inquiry(id, brainV2Query(request, brainV2DetailQuery));
  });
}
