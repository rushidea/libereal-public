import fs from 'node:fs';
import path from 'node:path';
import type { DiscoveryCacheData } from '@/data/discoveries';

export const DISCOVERIES_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

let memoryCache: DiscoveryCacheData | null = null;

function isValidCacheData(value: unknown): value is DiscoveryCacheData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<DiscoveryCacheData>;
  return Array.isArray(data.discoveries) && typeof data.updatedAt === 'string' && Boolean(data.updatedAt) && Boolean(data.sources) && typeof data.sources === 'object';
}

function getCacheTimestamp(data: DiscoveryCacheData): number {
  const ts = Date.parse(data.updatedAt);
  return Number.isFinite(ts) ? ts : Number.NaN;
}

function isFreshCache(data: DiscoveryCacheData, maxAgeMs = DISCOVERIES_CACHE_MAX_AGE_MS): boolean {
  const ts = getCacheTimestamp(data);
  if (!Number.isFinite(ts)) return false;
  const age = Date.now() - ts;
  return age >= 0 && age <= maxAgeMs;
}

function isUsingLegacyCacheDir(): boolean {
  return !process.env.DISCOVERIES_CACHE_DIR?.trim() && !process.env.CACHE_DIRECTORY?.trim();
}

export function getDiscoveriesCacheDir(): string {
  const explicitDir = process.env.DISCOVERIES_CACHE_DIR?.trim();
  if (explicitDir) return path.resolve(explicitDir);

  const systemdCacheDir = process.env.CACHE_DIRECTORY?.trim();
  if (systemdCacheDir) return path.join(path.resolve(systemdCacheDir), 'discoveries');

  return path.join(process.cwd(), 'src/data');
}

export function getDiscoveriesCacheFilePath(): string {
  return path.join(getDiscoveriesCacheDir(), 'discoveries-cache.json');
}

export function getLegacyDiscoveriesCacheFilePath(): string {
  return path.join(process.cwd(), 'src/data/discoveries-cache.json');
}

export function getJournalCoversCacheDir(): string {
  if (isUsingLegacyCacheDir()) {
    return path.join(process.cwd(), 'src/data/journal-covers');
  }
  return path.join(getDiscoveriesCacheDir(), 'covers');
}

export function getLegacyJournalCoversCacheDir(): string {
  return path.join(process.cwd(), 'src/data/journal-covers');
}

export function resetDiscoveryMemoryCacheForTest(): void {
  memoryCache = null;
}

function readCacheFile(filePath: string): DiscoveryCacheData | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    return isValidCacheData(raw) ? raw : null;
  } catch (error) {
    console.error('[Discoveries cache] Read failed:', error);
    return null;
  }
}

export function readDiscoveryCache(options?: { allowStale?: boolean }): DiscoveryCacheData | null {
  const allowStale = Boolean(options?.allowStale);

  if (memoryCache && isValidCacheData(memoryCache)) {
    if (allowStale || isFreshCache(memoryCache)) {
      return memoryCache;
    }
  }

  const primaryPath = getDiscoveriesCacheFilePath();
  let diskData = readCacheFile(primaryPath);

  if (!diskData) {
    const legacyPath = getLegacyDiscoveriesCacheFilePath();
    if (path.resolve(legacyPath) !== path.resolve(primaryPath)) {
      diskData = readCacheFile(legacyPath);
    }
  }

  if (!diskData) return null;

  const memTs = memoryCache ? getCacheTimestamp(memoryCache) : Number.NaN;
  const diskTs = getCacheTimestamp(diskData);
  const candidate =
    memoryCache && Number.isFinite(memTs) && (!Number.isFinite(diskTs) || memTs >= diskTs)
      ? memoryCache
      : diskData;

  if (candidate === diskData) {
    memoryCache = diskData;
  }

  if (!allowStale && !isFreshCache(candidate)) return null;
  return candidate;
}

export function writeDiscoveryCache(data: DiscoveryCacheData): void {
  memoryCache = data;
  const targetPath = getDiscoveriesCacheFilePath();
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    try {
      fs.chmodSync(tmpPath, 0o644);
    } catch {
      // Ignore chmod failures on filesystems that disallow permission changes.
    }
    fs.renameSync(tmpPath, targetPath);
  } catch (error) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failures.
    }
    console.error('[Discoveries cache] Write failed:', error);
  }
}
