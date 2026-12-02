import type { NextRequest } from 'next/server';
import { readBrainEvents } from '@/lib/harness-tools/brain-events';
import { brainGet } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';
export function GET(request: NextRequest) {
  return brainGet(request, (region, clientId) => readBrainEvents(request.nextUrl.searchParams, { region, clientId }), true);
}
