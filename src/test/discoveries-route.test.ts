import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveryCacheData, DiscoveryItem } from '@/data/discoveries';

const mocks = vi.hoisted(() => ({
  readDiscoveryCache: vi.fn(),
  writeDiscoveryCache: vi.fn(),
  refreshDiscoveries: vi.fn(),
}));

vi.mock('@/lib/discoveries-cache', () => ({
  readDiscoveryCache: mocks.readDiscoveryCache,
  writeDiscoveryCache: mocks.writeDiscoveryCache,
}));

vi.mock('@/lib/discoveries', async () => {
  const actual = await vi.importActual<typeof import('@/lib/discoveries')>('@/lib/discoveries');
  return {
    ...actual,
    refreshDiscoveries: mocks.refreshDiscoveries,
  };
});

const item: DiscoveryItem = {
  id: 'cmi-1',
  journalId: 'cmi',
  journal: 'Cellular & Molecular Immunology',
  institution: '中国科学技术大学、中国免疫学会',
  city: '合肥',
  title: '论文标题',
  authors: ['Author One'],
  articleType: '研究论文',
  publishedAt: '2026-07-17',
  url: 'https://doi.org/10.1000/example',
};

const fullSources: DiscoveryCacheData['sources'] = {
  jbr: { fetched: 1, available: true },
  cjnm: { fetched: 1, available: true },
  kd: { fetched: 1, available: true },
  er: { fetched: 1, available: true },
  sm: { fetched: 1, available: true },
  bdr: { fetched: 1, available: true },
  smab: { fetched: 1, available: true },
  rmp: { fetched: 1, available: true },
  cmi: { fetched: 2, available: true },
  inm: { fetched: 1, available: true },
  cme: { fetched: 1, available: true },
  jzusb: { fetched: 1, available: true },
  bdm: { fetched: 1, available: true },
  eav: { fetched: 1, available: true },
  wjp: { fetched: 1, available: true },
  phenomics: { fetched: 1, available: true },
  lifemet: { fetched: 1, available: true },
  tn: { fetched: 1, available: true },
  medx: { fetched: 1, available: true },
  jim: { fetched: 1, available: true },
};

const cache: DiscoveryCacheData = {
  discoveries: [item, { ...item, id: 'cmi-2' }],
  updatedAt: '2026-07-20T00:00:00.000Z',
  sources: fullSources,
};

let GET: typeof import('@/app/api/discoveries/route').GET;

describe('GET /api/discoveries', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.readDiscoveryCache.mockReturnValue(null);
    mocks.refreshDiscoveries.mockResolvedValue(cache);
    ({ GET } = await import('@/app/api/discoveries/route'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns a fresh cache and respects the requested limit', async () => {
    mocks.readDiscoveryCache.mockReturnValueOnce(cache);
    const response = await GET(new Request('https://libereal.cn/api/discoveries?limit=1'));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      discoveries: [{ id: 'cmi-1' }],
      source: 'cache',
    });
    expect(mocks.refreshDiscoveries).not.toHaveBeenCalled();
  });

  it('allows limits up to 200 for 20-journal views', async () => {
    const many = Array.from({ length: 160 }, (_, index) => ({ ...item, id: `cmi-${index}` }));
    mocks.readDiscoveryCache.mockReturnValueOnce({ ...cache, discoveries: many });
    const response = await GET(new Request('https://libereal.cn/api/discoveries?limit=180'));

    expect(response.status).toBe(200);
    const payload = await response.json() as { discoveries: DiscoveryItem[] };
    expect(payload.discoveries).toHaveLength(160);
  });

  it('writes successful refresh results to the cache', async () => {
    const response = await GET(new Request('https://libereal.cn/api/discoveries'));

    expect(response.status).toBe(200);
    expect(mocks.writeDiscoveryCache).toHaveBeenCalledWith(cache);
    await expect(response.json()).resolves.toMatchObject({ source: 'fresh' });
  });

  it('returns stale data immediately without waiting for background refresh failures', async () => {
    mocks.readDiscoveryCache
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(cache);
    mocks.refreshDiscoveries.mockRejectedValue(new Error('upstream unavailable'));

    const response = await GET(new Request('https://libereal.cn/api/discoveries'));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ source: 'stale' });
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.refreshDiscoveries).toHaveBeenCalledTimes(1);
    expect(mocks.writeDiscoveryCache).not.toHaveBeenCalled();
  });

  it('does not block on slow upstream refresh when stale cache exists and avoids overwriting with tiny partial results', async () => {
    let resolveRefresh!: (value: DiscoveryCacheData) => void;
    mocks.refreshDiscoveries.mockImplementationOnce(
      () => new Promise<DiscoveryCacheData>((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const kdItem: DiscoveryItem = {
      ...item,
      id: 'kd-1',
      journalId: 'kd',
      journal: 'Kidney Diseases',
      institution: '南京大学医学院附属金陵医院等',
      city: '南京',
    };
    const emptySources = Object.fromEntries(
      Object.keys(fullSources).map((id) => [id, { fetched: 0, available: false }]),
    ) as DiscoveryCacheData['sources'];

    mocks.readDiscoveryCache
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(cache);

    const response = await GET(new Request('https://libereal.cn/api/discoveries'));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      discoveries: [{ id: 'cmi-1' }, { id: 'cmi-2' }],
      source: 'stale',
    });

    resolveRefresh({
      discoveries: [kdItem],
      updatedAt: '2026-12-28T01:00:00.000Z',
      sources: { ...emptySources, kd: { fetched: 1, available: true } },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mocks.writeDiscoveryCache).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent cold refreshes into a single upstream fetch', async () => {
    let resolveRefresh!: (value: DiscoveryCacheData) => void;
    mocks.refreshDiscoveries.mockImplementationOnce(
      () => new Promise<DiscoveryCacheData>((resolve) => {
        resolveRefresh = resolve;
      }),
    );

    const req1 = GET(new Request('https://libereal.cn/api/discoveries?limit=1'));
    const req2 = GET(new Request('https://libereal.cn/api/discoveries?limit=2'));

    resolveRefresh(cache);
    const [res1, res2] = await Promise.all([req1, req2]);

    expect(mocks.refreshDiscoveries).toHaveBeenCalledTimes(1);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    await expect(res1.json()).resolves.toMatchObject({ discoveries: [{ id: 'cmi-1' }], source: 'fresh' });
    await expect(res2.json()).resolves.toMatchObject({ discoveries: [{ id: 'cmi-1' }, { id: 'cmi-2' }], source: 'fresh' });
  });

  it('returns 503 when no current or stale data exists', async () => {
    mocks.refreshDiscoveries.mockResolvedValue({ ...cache, discoveries: [] });
    const response = await GET(new Request('https://libereal.cn/api/discoveries'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ discoveries: [] });
  });
});
