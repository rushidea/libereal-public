import type { NextRequest } from 'next/server';
import { brainV2SuppliersQuery, readBrainV2Suppliers } from '@/lib/harness-tools/brain-v2-read';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'suppliers', () => readBrainV2Suppliers(brainV2Query(request, brainV2SuppliersQuery)));
}
