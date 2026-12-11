#!/usr/bin/env node
/**
 * Push WeChat article URLs to IndexNow + Baidu and ping the Bing sitemap.
 *
 * The production crontab (scripts/cron-indexnow.py) only submits product URLs,
 * so article pages never get an active push. Articles are build-time artefacts
 * whose file mtimes reset on deploy, which makes a "last 26 hours" window
 * unreliable — so this script is meant to be run explicitly after a deploy.
 *
 * Usage:
 *   node scripts/push-article-urls.mjs --all
 *   node scripts/push-article-urls.mjs --since 2026-12-01
 *   node scripts/push-article-urls.mjs --slug 018-nuclear-stain-choice
 *   node scripts/push-article-urls.mjs --all --dry-run
 *   node scripts/push-article-urls.mjs --all --limit 8
 *
 * Credentials come from ./.env or runtime.json (see scripts/wechat-env.mjs):
 *   INDEXNOW_KEY, BAIDU_PUSH_TOKEN, BAIDU_PUSH_SITE, NEXT_PUBLIC_SITE_URL
 *
 * Pacing: Baidu enforces a daily quota and treats sudden bulk pushes as
 * abnormal. Prefer --limit 5..8 per day over --all for the initial backfill.
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ARTICLES_DIR = join(ROOT, 'content', 'wechat');
const ARTICLE_FILE_PATTERN = /^\d{3,}-[a-z0-9-]+\.md$/;

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const BAIDU_ENDPOINT = 'http://data.zz.baidu.com/urls';
const BING_PING = 'https://www.bing.com/ping';
const DEFAULT_ORIGIN = 'https://libereal.cn';
const BAIDU_BATCH = 2000;

function parseArgs(argv) {
  const opts = { dryRun: false, all: false, since: null, slug: null, limit: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--all') opts.all = true;
    else if (arg === '--since') opts.since = argv[++i] ?? null;
    else if (arg === '--slug') opts.slug = argv[++i] ?? null;
    else if (arg === '--limit') opts.limit = Number(argv[++i]);
    else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  if (!opts.all && !opts.since && !opts.slug) {
    console.error('Error: specify one of --all, --since <YYYY-MM-DD>, --slug <slug>.');
    process.exit(1);
  }
  return opts;
}

/** Minimal front-matter reader: single-line `key: value` only, matching src/lib/wechat-articles.ts. */
function parseFrontMatter(raw) {
  const normalized = raw.replace(/^\uFEFF/, '');
  if (!normalized.startsWith('---')) return null;
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return null;
  const data = {};
  for (const line of normalized.slice(3, end).trim().split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon === -1) continue;
    const key = trimmed.slice(0, colon).trim();
    let value = trimmed.slice(colon + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) data[key] = value;
  }
  return data;
}

function loadEnv() {
  const candidates = [
    process.env.LIBEREAL_RUNTIME_JSON,
    join(process.cwd(), '.env'),
    '/etc/libereal/production/runtime.json',
    '/etc/libereal/staging/runtime.json',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const raw = readFileSync(candidate, 'utf8');
      const entries = candidate.endsWith('.json')
        ? Object.entries(JSON.parse(raw)).filter(([, v]) => typeof v === 'string')
        : raw
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith('#'))
            .map((line) => {
              const eq = line.indexOf('=');
              return eq === -1 ? null : [line.slice(0, eq).trim(), line.slice(eq + 1).trim()];
            })
            .filter(Boolean);
      for (const [key, value] of entries) {
        if (!process.env[key]) process.env[key] = String(value);
      }
      console.error(`[push-article-urls] credentials from ${candidate}`);
      return;
    } catch (err) {
      console.error(`[push-article-urls] failed to read ${candidate}: ${err.message}`);
    }
  }
  console.error('[push-article-urls] no credential source found; continuing without push keys');
}

function collectArticles() {
  if (!existsSync(ARTICLES_DIR)) {
    console.error(`Error: articles directory not found: ${ARTICLES_DIR}`);
    process.exit(1);
  }
  const articles = [];
  for (const file of readdirSync(ARTICLES_DIR).filter((name) => ARTICLE_FILE_PATTERN.test(name))) {
    const slug = file.replace(/\.md$/, '');
    const data = parseFrontMatter(readFileSync(join(ARTICLES_DIR, file), 'utf8'));
    if (!data) continue;
    // Mirror toMeta(): an article missing any required field never gets a page.
    if (!data.title || !data.date || !data.cover || !data.summary) continue;
    const lastModified = data.dateModified || data.updatedDate || data.publishedDate || data.date;
    articles.push({ slug, lastModified });
  }
  return articles.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
}

async function submitIndexNow(origin, key, urls) {
  if (!key) return { submitted: 0, skipped: 'indexnow_unconfigured' };
  if (!urls.length) return { submitted: 0 };
  const response = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: new URL(origin).host,
      key,
      keyLocation: `${origin}/${key}.txt`,
      urlList: urls,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text().catch(() => '');
  if (response.status !== 200 && response.status !== 202) {
    return { submitted: 0, error: `indexnow_http_${response.status}:${text.slice(0, 200)}` };
  }
  return { submitted: urls.length };
}

async function submitBaidu(origin, token, site, urls) {
  if (!token) return { submitted: 0, skipped: 'baidu_push_unconfigured' };
  if (!urls.length) return { submitted: 0 };
  const endpoint = `${BAIDU_ENDPOINT}?site=${encodeURIComponent(site)}&token=${encodeURIComponent(token)}`;
  let submitted = 0;
  let success = 0;
  let remain;
  for (let offset = 0; offset < urls.length; offset += BAIDU_BATCH) {
    const batch = urls.slice(offset, offset + BAIDU_BATCH);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: batch.join('\n'),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text().catch(() => '');
    if (response.status !== 200) {
      return { submitted, error: `baidu_push_http_${response.status}:${text.slice(0, 200)}` };
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { submitted, error: `baidu_push_invalid_json:${text.slice(0, 200)}` };
    }
    success += Number(parsed.success ?? 0);
    if (typeof parsed.remain === 'number') remain = parsed.remain;
    submitted += batch.length;
  }
  return { submitted, success, ...(remain !== undefined ? { remain } : {}) };
}

async function pingBingSitemap(origin) {
  const url = `${BING_PING}?sitemap=${encodeURIComponent(`${origin}/sitemap.xml`)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (response.status === 410) return { ok: true, skipped: 'bing_sitemap_ping_retired' };
  if (response.status !== 200) return { ok: false, error: `bing_sitemap_ping_${response.status}` };
  return { ok: true };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  loadEnv();

  const origin = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || DEFAULT_ORIGIN).replace(/\/$/, '');
  const indexNowKey = process.env.INDEXNOW_KEY?.trim() ?? '';
  const baiduToken = process.env.BAIDU_PUSH_TOKEN?.trim() ?? '';
  const baiduSite = (process.env.BAIDU_PUSH_SITE?.trim() || new URL(origin).host).replace(/^https?:\/\//, '');

  let selected = collectArticles();
  if (opts.slug) {
    selected = selected.filter((a) => a.slug === opts.slug);
    if (!selected.length) {
      console.error(`Error: no article found with slug ${opts.slug}`);
      process.exit(1);
    }
  } else if (opts.since) {
    selected = selected.filter((a) => a.lastModified >= opts.since);
  }
  if (Number.isFinite(opts.limit) && opts.limit > 0) selected = selected.slice(0, opts.limit);

  const urls = selected.map((a) => `${origin}/discoveries/${a.slug}`);
  if (!urls.length) {
    console.log('No articles matched the selection.');
    return;
  }

  console.log(`Selected ${urls.length} article(s):`);
  for (const article of selected) console.log(`  ${article.lastModified}  /discoveries/${article.slug}`);

  if (opts.dryRun) {
    console.log('\nDry run: nothing submitted.');
    return;
  }

  const [indexNow, baidu, bing] = await Promise.all([
    submitIndexNow(origin, indexNowKey, urls),
    submitBaidu(origin, baiduToken, baiduSite, urls),
    pingBingSitemap(origin),
  ]);
  console.log(`\nIndexNow: ${JSON.stringify(indexNow)}`);
  console.log(`Baidu:    ${JSON.stringify(baidu)}`);
  console.log(`Bing:     ${JSON.stringify(bing)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
