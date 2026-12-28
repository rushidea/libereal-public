import { NextResponse } from 'next/server';
import { DISCOVERY_PAGE_SIZE, type DiscoveryCacheData, type DiscoveryItem } from '@/data/discoveries';
import { mergeDiscoveryCacheWithStale, refreshDiscoveries } from '@/lib/discoveries';
import { readDiscoveryCache, writeDiscoveryCache } from '@/lib/discoveries-cache';

export const dynamic = 'force-dynamic';

const RESPONSE_HEADERS = {
  'Cache-Control': 'public, max-age=300, stale-while-revalidate=21600',
};
const BACKGROUND_REFRESH_COOLDOWN_MS = 10 * 60 * 1000;

let inflightRefresh: Promise<DiscoveryCacheData> | null = null;
let lastBackgroundAttemptAt = 0;

function parseLimit(searchParams: URLSearchParams): number {
  const parsed = Number.parseInt(searchParams.get('limit') ?? '', 10);
  if (!Number.isFinite(parsed)) return DISCOVERY_PAGE_SIZE;
  return Math.min(200, Math.max(1, parsed));
}

function response(
  discoveries: DiscoveryItem[],
  updatedAt: string,
  source: 'cache' | 'fresh' | 'stale',
) {
  return NextResponse.json(
    { discoveries, updatedAt, source },
    { headers: RESPONSE_HEADERS },
  );
}

function countPopulatedJournals(cache: DiscoveryCacheData | null): number {
  if (!cache?.sources) return 0;
  return Object.values(cache.sources).filter((entry) => entry.fetched > 0).length;
}

function shouldPersistMergedCache(
  refreshed: DiscoveryCacheData,
  merged: DiscoveryCacheData,
  staleCache: DiscoveryCacheData | null,
): boolean {
  if (refreshed.discoveries.length === 0) return false;
  if (!staleCache || staleCache.discoveries.length === 0) return true;

  const freshJournalCount = countPopulatedJournals(refreshed);
  const staleJournalCount = countPopulatedJournals(staleCache);
  if (freshJournalCount === 0) return false;
  if (staleJournalCount > 0 && freshJournalCount * 2 < staleJournalCount) return false;

  return merged.discoveries.length >= staleCache.discoveries.length || freshJournalCount >= staleJournalCount;
}

function runDeduplicatedRefresh(staleCache: DiscoveryCacheData | null): Promise<DiscoveryCacheData> {
  if (inflightRefresh) return inflightRefresh;

  const run = async (): Promise<DiscoveryCacheData> => {
    const refreshed = await refreshDiscoveries();
    const merged = mergeDiscoveryCacheWithStale(refreshed, staleCache);
    if (shouldPersistMergedCache(refreshed, merged, staleCache)) {
      writeDiscoveryCache(merged);
    }
    return merged;
  };

  inflightRefresh = run().finally(() => {
    inflightRefresh = null;
  });
  return inflightRefresh;
}

export async function GET(request: Request) {
  const limit = parseLimit(new URL(request.url).searchParams);
  const freshCache = readDiscoveryCache();
  if (freshCache) {
    return response(freshCache.discoveries.slice(0, limit), freshCache.updatedAt, 'cache');
  }

  const staleCache = readDiscoveryCache({ allowStale: true });
  if (staleCache?.discoveries.length) {
    const now = Date.now();
    if (!inflightRefresh && now - lastBackgroundAttemptAt >= BACKGROUND_REFRESH_COOLDOWN_MS) {
      lastBackgroundAttemptAt = now;
      void runDeduplicatedRefresh(staleCache).catch((error) => {
        console.error('[Discoveries API] Background refresh failed:', error);
      });
    }
    return response(staleCache.discoveries.slice(0, limit), staleCache.updatedAt, 'stale');
  }

  try {
    const refreshed = await runDeduplicatedRefresh(null);
    if (refreshed.discoveries.length === 0) {
      return NextResponse.json(
        { discoveries: [], updatedAt: refreshed.updatedAt, source: 'fresh' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return response(refreshed.discoveries.slice(0, limit), refreshed.updatedAt, 'fresh');
  } catch (error) {
    console.error('[Discoveries API] Refresh failed:', error);
    return NextResponse.json(
      { discoveries: [], updatedAt: new Date().toISOString(), source: 'none' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
