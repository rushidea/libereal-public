import type { NextRequest } from 'next/server';
import { readBrainOverview } from '@/lib/harness-tools/brain-overview';
import { brainGet } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainGet(request, () => readBrainOverview());
}
