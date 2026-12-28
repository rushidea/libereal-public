import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveryCacheData } from '@/data/discoveries';
import {
  DISCOVERIES_CACHE_MAX_AGE_MS,
  getDiscoveriesCacheDir,
  getDiscoveriesCacheFilePath,
  getJournalCoversCacheDir,
  readDiscoveryCache,
  resetDiscoveryMemoryCacheForTest,
  writeDiscoveryCache,
} from '@/lib/discoveries-cache';

function buildCache(updatedAt: string, id = 'cmi-1'): DiscoveryCacheData {
  return {
    discoveries: [{
      id,
      journalId: 'cmi',
      journal: 'Cellular & Molecular Immunology',
      institution: '中国科学技术大学、中国免疫学会',
      city: '合肥',
      title: 'Test article',
      authors: ['Author A'],
      articleType: '研究论文',
      publishedAt: '2026-12-20',
      url: 'https://doi.org/10.1000/test',
    }],
    updatedAt,
    sources: {
      jbr: { fetched: 0, available: false },
      cjnm: { fetched: 0, available: false },
      kd: { fetched: 0, available: false },
      er: { fetched: 0, available: false },
      sm: { fetched: 0, available: false },
      bdr: { fetched: 0, available: false },
      smab: { fetched: 0, available: false },
      rmp: { fetched: 0, available: false },
      cmi: { fetched: 1, available: true },
      inm: { fetched: 0, available: false },
      cme: { fetched: 0, available: false },
      jzusb: { fetched: 0, available: false },
      bdm: { fetched: 0, available: false },
      eav: { fetched: 0, available: false },
      wjp: { fetched: 0, available: false },
      phenomics: { fetched: 0, available: false },
      lifemet: { fetched: 0, available: false },
      tn: { fetched: 0, available: false },
      medx: { fetched: 0, available: false },
      jim: { fetched: 0, available: false },
    },
  };
}

describe('discoveries-cache', () => {
  let tmpDir: string;
  const origDiscoveriesDir = process.env.DISCOVERIES_CACHE_DIR;
  const origCacheDir = process.env.CACHE_DIRECTORY;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'libereal-discoveries-cache-'));
    delete process.env.DISCOVERIES_CACHE_DIR;
    delete process.env.CACHE_DIRECTORY;
    resetDiscoveryMemoryCacheForTest();
  });

  afterEach(() => {
    if (origDiscoveriesDir === undefined) delete process.env.DISCOVERIES_CACHE_DIR;
    else process.env.DISCOVERIES_CACHE_DIR = origDiscoveriesDir;
    if (origCacheDir === undefined) delete process.env.CACHE_DIRECTORY;
    else process.env.CACHE_DIRECTORY = origCacheDir;
    resetDiscoveryMemoryCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('prefers DISCOVERIES_CACHE_DIR over CACHE_DIRECTORY and legacy src/data', () => {
    expect(getDiscoveriesCacheDir()).toBe(path.join(process.cwd(), 'src/data'));
    expect(getJournalCoversCacheDir()).toBe(path.join(process.cwd(), 'src/data/journal-covers'));

    process.env.CACHE_DIRECTORY = tmpDir;
    expect(getDiscoveriesCacheDir()).toBe(path.join(tmpDir, 'discoveries'));
    expect(getJournalCoversCacheDir()).toBe(path.join(tmpDir, 'discoveries', 'covers'));

    const explicit = path.join(tmpDir, 'custom');
    process.env.DISCOVERIES_CACHE_DIR = explicit;
    expect(getDiscoveriesCacheDir()).toBe(explicit);
    expect(getDiscoveriesCacheFilePath()).toBe(path.join(explicit, 'discoveries-cache.json'));
    expect(getJournalCoversCacheDir()).toBe(path.join(explicit, 'covers'));
  });

  it('writes atomically, serves from memory, and respects staleness', () => {
    process.env.CACHE_DIRECTORY = tmpDir;
    const freshData = buildCache(new Date(Date.now() - 1000).toISOString(), 'cmi-fresh');
    writeDiscoveryCache(freshData);

    const writtenFile = getDiscoveriesCacheFilePath();
    expect(fs.existsSync(writtenFile)).toBe(true);
    expect(readDiscoveryCache()?.discoveries[0].id).toBe('cmi-fresh');

    // Memory cache serves even after disk removal
    fs.unlinkSync(writtenFile);
    expect(readDiscoveryCache()?.discoveries[0].id).toBe('cmi-fresh');

    // Stale entry returns null unless allowStale is true
    const staleData = buildCache(
      new Date(Date.now() - DISCOVERIES_CACHE_MAX_AGE_MS - 60_000).toISOString(),
      'cmi-stale',
    );
    writeDiscoveryCache(staleData);
    expect(readDiscoveryCache()).toBeNull();
    expect(readDiscoveryCache({ allowStale: true })?.discoveries[0].id).toBe('cmi-stale');
  });

  it('falls back to reading legacy src/data/discoveries-cache.json when primary path is absent', () => {
    const fakeCwd = path.join(tmpDir, 'release');
    const legacyFile = path.join(fakeCwd, 'src/data/discoveries-cache.json');
    fs.mkdirSync(path.dirname(legacyFile), { recursive: true });
    const legacyData = buildCache(new Date(Date.now() - 1000).toISOString(), 'cmi-legacy');
    fs.writeFileSync(legacyFile, JSON.stringify(legacyData), 'utf8');

    process.env.CACHE_DIRECTORY = path.join(tmpDir, 'systemd-cache');
    vi.spyOn(process, 'cwd').mockReturnValue(fakeCwd);

    expect(readDiscoveryCache()?.discoveries[0].id).toBe('cmi-legacy');
  });
});
