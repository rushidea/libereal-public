import type { NextRequest } from 'next/server';
import { readBrainQueue, brainQueueQuery } from '@/lib/harness-tools/brain-queue';
import { brainGet } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainGet(request, region => readBrainQueue(brainQueueQuery(request.nextUrl.searchParams, region)), true);
}
