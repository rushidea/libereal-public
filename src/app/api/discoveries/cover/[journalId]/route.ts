import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { DISCOVERY_JOURNALS, type DiscoveryJournal, type DiscoveryJournalId } from '@/data/discoveries';
import { extractJbrCoverUrl } from '@/lib/discoveries';
import { getJournalCoversCacheDir, getLegacyJournalCoversCacheDir } from '@/lib/discoveries-cache';

export const dynamic = 'force-dynamic';

const ALLOWED_JBR_HOSTS = new Set(['www.jbr-pub.org.cn', 'jbr-pub.org.cn']);
const ALLOWED_EXTERNAL_COVER_HOSTS = new Set([
  'ars.els-cdn.com',
  'karger.silverchair-cdn.com',
  'oup.silverchair-cdn.com',
  'academic.oup.com',
  'media.wiley.com',
  'media.springernature.com',
  'image.innovationforever.com',
]);

const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const BACKGROUND_REFRESH_COOLDOWN_MS = 10 * 60 * 1000;
const MIN_COVER_BYTES = 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;

type ImageContentType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

type CachedCover = {
  bytes: Buffer;
  contentType: ImageContentType;
  mtimeMs: number;
};

const EXT_TO_CONTENT_TYPE: ReadonlyArray<[string, ImageContentType]> = [
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
];

const CONTENT_TYPE_TO_EXT: Record<ImageContentType, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const memoryCovers = new Map<DiscoveryJournalId, CachedCover>();
const inflightCovers = new Map<DiscoveryJournalId, Promise<CachedCover>>();
const lastBackgroundAttemptAt = new Map<DiscoveryJournalId, number>();

function imageHeaders(contentType: ImageContentType): HeadersInit {
  return {
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=21600, stale-while-revalidate=86400',
  };
}

function detectImageContentType(buffer: Buffer): ImageContentType | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return 'image/gif';
  }
  return null;
}

function isFreshEntry(entry: CachedCover): boolean {
  const age = Date.now() - entry.mtimeMs;
  return age >= 0 && age <= CACHE_MAX_AGE_MS;
}

function readCoverFromDir(dir: string, journalId: DiscoveryJournalId): CachedCover | null {
  for (const [ext] of EXT_TO_CONTENT_TYPE) {
    const filePath = path.join(dir, `${journalId}${ext}`);
    try {
      if (!fs.existsSync(filePath)) continue;
      const stat = fs.statSync(filePath);
      if (stat.size < MIN_COVER_BYTES || stat.size > MAX_COVER_BYTES) continue;
      const bytes = fs.readFileSync(filePath);
      const detected = detectImageContentType(bytes);
      if (!detected) continue;
      return { bytes, contentType: detected, mtimeMs: stat.mtimeMs };
    } catch {
      continue;
    }
  }
  return null;
}

function readCachedCover(journalId: DiscoveryJournalId, allowStale: boolean): CachedCover | null {
  const mem = memoryCovers.get(journalId);
  if (mem && (allowStale || isFreshEntry(mem))) {
    return mem;
  }

  const primaryDir = getJournalCoversCacheDir();
  let disk = readCoverFromDir(primaryDir, journalId);

  if (!disk && journalId === 'jbr') {
    const legacyDir = getLegacyJournalCoversCacheDir();
    if (path.resolve(legacyDir) !== path.resolve(primaryDir)) {
      disk = readCoverFromDir(legacyDir, journalId);
    }
  }

  if (!disk) return null;

  const candidate = mem && mem.mtimeMs >= disk.mtimeMs ? mem : disk;
  if (candidate === disk) {
    memoryCovers.set(journalId, disk);
  }

  if (!allowStale && !isFreshEntry(candidate)) return null;
  return candidate;
}

function writeCachedCover(journalId: DiscoveryJournalId, cover: CachedCover): void {
  memoryCovers.set(journalId, cover);
  const dir = getJournalCoversCacheDir();
  const targetExt = CONTENT_TYPE_TO_EXT[cover.contentType];
  const targetPath = path.join(dir, `${journalId}${targetExt}`);
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmpPath, cover.bytes);
    try {
      fs.chmodSync(tmpPath, 0o644);
    } catch {
      // Ignore chmod failures on filesystems that disallow permission changes.
    }
    fs.renameSync(tmpPath, targetPath);

    for (const [ext] of EXT_TO_CONTENT_TYPE) {
      if (ext === targetExt) continue;
      const oldPath = path.join(dir, `${journalId}${ext}`);
      try {
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch {
        // Ignore cleanup failures.
      }
    }
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failures.
    }
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  accept = 'image/webp,image/png,image/jpeg,*/*;q=0.8',
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LIBEREAL-CoverProxy/1.0; +https://libereal.cn)',
        Accept: accept,
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchValidatedImage(url: string, timeoutMs = 10000): Promise<CachedCover> {
  const imgRes = await fetchWithTimeout(url, timeoutMs);
  if (!imgRes.ok) {
    throw new Error(`Cover image returned ${imgRes.status}`);
  }
  const bytes = Buffer.from(await imgRes.arrayBuffer());
  if (bytes.length < MIN_COVER_BYTES || bytes.length > MAX_COVER_BYTES) {
    throw new Error(`Unexpected cover image size: ${bytes.length}`);
  }
  const contentType = detectImageContentType(bytes);
  if (!contentType) {
    throw new Error('Upstream response is not a supported image format');
  }
  return { bytes, contentType, mtimeMs: Date.now() };
}

async function fetchJournalCover(journal: DiscoveryJournal): Promise<CachedCover> {
  if (journal.id === 'jbr') {
    const pageRes = await fetchWithTimeout('http://www.jbr-pub.org.cn/en/', 8000, 'text/html,*/*;q=0.8');
    if (!pageRes.ok) throw new Error(`JBR page returned ${pageRes.status}`);
    const html = await pageRes.text();
    const coverUrl = extractJbrCoverUrl(html);
    if (!coverUrl) throw new Error('JBR cover URL not found');

    const parsed = new URL(coverUrl);
    if (!ALLOWED_JBR_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(`Unexpected JBR cover host: ${parsed.hostname}`);
    }
    return fetchValidatedImage(parsed.toString(), 10000);
  }

  const candidates = [journal.coverUrl, journal.coverFallbackUrl].filter(
    (value): value is string => Boolean(value),
  );
  let lastError: unknown = new Error(`No allowed cover URL configured for ${journal.id}`);

  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_COVER_HOSTS.has(parsed.hostname.toLowerCase())) {
        throw new Error(`Disallowed cover URL host: ${parsed.hostname}`);
      }
      return await fetchValidatedImage(parsed.toString(), 10000);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

function runDeduplicatedCoverRefresh(journal: DiscoveryJournal): Promise<CachedCover> {
  const existing = inflightCovers.get(journal.id);
  if (existing) return existing;

  const task = fetchJournalCover(journal)
    .then((cover) => {
      writeCachedCover(journal.id, cover);
      return cover;
    })
    .finally(() => {
      inflightCovers.delete(journal.id);
    });

  inflightCovers.set(journal.id, task);
  return task;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ journalId: string }> },
) {
  const { journalId } = await context.params;
  const journal = DISCOVERY_JOURNALS.find((entry) => entry.id === journalId);
  if (!journal) {
    return new NextResponse('Not Found', { status: 404 });
  }

  const fresh = readCachedCover(journal.id, false);
  if (fresh) {
    return new NextResponse(new Uint8Array(fresh.bytes), {
      status: 200,
      headers: imageHeaders(fresh.contentType),
    });
  }

  const stale = readCachedCover(journal.id, true);
  if (stale) {
    const now = Date.now();
    const lastAttempt = lastBackgroundAttemptAt.get(journal.id) ?? 0;
    if (!inflightCovers.has(journal.id) && now - lastAttempt >= BACKGROUND_REFRESH_COOLDOWN_MS) {
      lastBackgroundAttemptAt.set(journal.id, now);
      void runDeduplicatedCoverRefresh(journal).catch(() => {
        // Keep serving stale cover on background refresh failures.
      });
    }
    return new NextResponse(new Uint8Array(stale.bytes), {
      status: 200,
      headers: imageHeaders(stale.contentType),
    });
  }

  try {
    const fetched = await runDeduplicatedCoverRefresh(journal);
    return new NextResponse(new Uint8Array(fetched.bytes), {
      status: 200,
      headers: imageHeaders(fetched.contentType),
    });
  } catch {
    return new NextResponse('Cover unavailable', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
