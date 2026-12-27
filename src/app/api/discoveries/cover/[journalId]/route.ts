import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { extractJbrCoverUrl } from '@/lib/discoveries';

export const dynamic = 'force-dynamic';

const ALLOWED_JBR_HOSTS = new Set(['www.jbr-pub.org.cn', 'jbr-pub.org.cn']);
const CACHE_DIR = path.join(process.cwd(), 'src/data/journal-covers');
const CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const MIN_COVER_BYTES = 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const IMAGE_HEADERS = {
  'Content-Type': 'image/jpeg',
  'Cache-Control': 'public, max-age=21600, stale-while-revalidate=86400',
};

function readCachedCover(cacheFile: string, allowStale = false): Buffer | null {
  try {
    if (!fs.existsSync(cacheFile)) return null;
    const stat = fs.statSync(cacheFile);
    if (stat.size < MIN_COVER_BYTES || stat.size > MAX_COVER_BYTES) return null;
    if (!allowStale && Date.now() - stat.mtimeMs > CACHE_MAX_AGE_MS) return null;
    return fs.readFileSync(cacheFile);
  } catch {
    return null;
  }
}

function writeCachedCover(cacheFile: string, buffer: Buffer): void {
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const tmp = `${cacheFile}.tmp`;
    fs.writeFileSync(tmp, buffer);
    fs.chmodSync(tmp, 0o644);
    fs.renameSync(tmp, cacheFile);
  } catch {
    // Ignore read-only filesystem errors.
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LIBEREAL-CoverProxy/1.0; +https://libereal.cn)',
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ journalId: string }> },
) {
  const { journalId } = await context.params;
  if (journalId !== 'jbr') {
    return new NextResponse('Not Found', { status: 404 });
  }

  const cacheFile = path.join(CACHE_DIR, 'jbr.jpg');
  const fresh = readCachedCover(cacheFile, false);
  if (fresh) {
    return new NextResponse(new Uint8Array(fresh), { status: 200, headers: IMAGE_HEADERS });
  }

  try {
    const pageRes = await fetchWithTimeout('http://www.jbr-pub.org.cn/en/', 8000);
    if (!pageRes.ok) throw new Error(`JBR page returned ${pageRes.status}`);
    const html = await pageRes.text();
    const coverUrl = extractJbrCoverUrl(html);
    if (!coverUrl) throw new Error('JBR cover URL not found');

    const parsed = new URL(coverUrl);
    if (!ALLOWED_JBR_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(`Unexpected JBR cover host: ${parsed.hostname}`);
    }

    const imgRes = await fetchWithTimeout(parsed.toString(), 10000);
    if (!imgRes.ok) throw new Error(`JBR cover image returned ${imgRes.status}`);
    const contentType = (imgRes.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      throw new Error(`Unexpected JBR cover content-type: ${contentType}`);
    }

    const bytes = Buffer.from(await imgRes.arrayBuffer());
    if (bytes.length < MIN_COVER_BYTES || bytes.length > MAX_COVER_BYTES) {
      throw new Error(`Unexpected JBR cover size: ${bytes.length}`);
    }

    writeCachedCover(cacheFile, bytes);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...IMAGE_HEADERS,
        'Content-Type': contentType.split(';')[0] || 'image/jpeg',
      },
    });
  } catch {
    const stale = readCachedCover(cacheFile, true);
    if (stale) {
      return new NextResponse(new Uint8Array(stale), { status: 200, headers: IMAGE_HEADERS });
    }
    return new NextResponse('Cover unavailable', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}
