import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function makeJpeg(size = 1280): Buffer {
  const buf = Buffer.alloc(size, 0xaa);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

function makePng(size = 1280): Buffer {
  const buf = Buffer.alloc(size, 0xbb);
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  return buf;
}

describe('GET /api/discoveries/cover/[journalId]', () => {
  let tmpDir: string;
  const origDiscoveriesDir = process.env.DISCOVERIES_CACHE_DIR;
  let GET: typeof import('@/app/api/discoveries/cover/[journalId]/route').GET;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'libereal-cover-proxy-'));
    process.env.DISCOVERIES_CACHE_DIR = tmpDir;
    vi.clearAllMocks();
    vi.resetModules();
    ({ GET } = await import('@/app/api/discoveries/cover/[journalId]/route'));
  });

  afterEach(() => {
    if (origDiscoveriesDir === undefined) delete process.env.DISCOVERIES_CACHE_DIR;
    else process.env.DISCOVERIES_CACHE_DIR = origDiscoveriesDir;
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns 404 for unknown journalId', async () => {
    const res = await GET(
      new Request('https://libereal.cn/api/discoveries/cover/unknown'),
      { params: Promise.resolve({ journalId: 'unknown' }) },
    );
    expect(res.status).toBe(404);
  });

  it('extracts JBR cover dynamically, verifies JPEG magic bytes, and caches to disk', async () => {
    const jpeg = makeJpeg();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'http://www.jbr-pub.org.cn/en/') {
        return new Response(
          '<script>var catalog = {"coverImgSrc":"journal/article/swyxyjzzywb/2026/6/test.jpg"};</script>',
          { status: 200, headers: { 'Content-Type': 'text/html' } },
        );
      }
      if (url === 'http://www.jbr-pub.org.cn/fileSWYXYJZZYWB/journal/article/swyxyjzzywb/2026/6/test.jpg') {
        return new Response(new Uint8Array(jpeg), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
      }
      return new Response('unexpected', { status: 404 });
    });

    const first = await GET(
      new Request('https://libereal.cn/api/discoveries/cover/jbr'),
      { params: Promise.resolve({ journalId: 'jbr' }) },
    );
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('image/jpeg');
    expect(Buffer.from(await first.arrayBuffer())).toEqual(jpeg);
    expect(fs.existsSync(path.join(tmpDir, 'covers', 'jbr.jpg'))).toBe(true);

    const callsAfterFirst = fetchMock.mock.calls.length;
    const second = await GET(
      new Request('https://libereal.cn/api/discoveries/cover/jbr'),
      { params: Promise.resolve({ journalId: 'jbr' }) },
    );
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirst);
  });

  it('proxies external covers and falls back to coverFallbackUrl when primary returns 403', async () => {
    const png = makePng();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('karger.silverchair-cdn.com')) {
        return new Response('forbidden', { status: 403 });
      }
      if (url.includes('academic.oup.com/data/sitebuilderassetsoriginals/live/images/kdd/kdd_ogimage.png')) {
        return new Response(new Uint8Array(png), { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return new Response('unexpected', { status: 404 });
    });

    const res = await GET(
      new Request('https://libereal.cn/api/discoveries/cover/kd'),
      { params: Promise.resolve({ journalId: 'kd' }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(png);
    expect(fs.existsSync(path.join(tmpDir, 'covers', 'kd.png'))).toBe(true);
  });

  it('rejects non-image payloads and returns stale cached cover immediately when upstream fails', async () => {
    const stalePng = makePng(1500);
    const coverPath = path.join(tmpDir, 'covers', 'cjnm.png');
    fs.mkdirSync(path.dirname(coverPath), { recursive: true });
    fs.writeFileSync(coverPath, stalePng);
    const oldTime = new Date(Date.now() - 48 * 60 * 60 * 1000);
    fs.utimesSync(coverPath, oldTime, oldTime);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<html>blocked</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    );

    const res = await GET(
      new Request('https://libereal.cn/api/discoveries/cover/cjnm'),
      { params: Promise.resolve({ journalId: 'cjnm' }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(stalePng);
  });
});
