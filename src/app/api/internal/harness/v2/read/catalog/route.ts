import type { NextRequest } from 'next/server';
import { brainV2CatalogQuery, readBrainV2Catalog } from '@/lib/harness-tools/brain-v2-read';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainV2Route(request, 'harness.brain.v2.read', 'catalog', () => readBrainV2Catalog(brainV2Query(request, brainV2CatalogQuery)));
}
