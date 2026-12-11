#!/usr/bin/env node
/**
 * Guard against articles silently disappearing from the site.
 *
 * src/lib/wechat-articles.ts drops any article whose front-matter is missing
 * title/date/cover/summary, and returns an empty list when content/wechat is
 * absent from the build. Both failures are silent: the pages render 404, the
 * archive shows nothing, and the sitemap contains zero article entries — which
 * is exactly what happened on the 2026-11-26 production release.
 *
 * This script fails the build instead. Run it in CI and after deploys.
 *
 * Usage:
 *   node scripts/check-wechat-articles.mjs [--min <count>]
 *
 * Exit codes: 0 ok, 1 validation failed.
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ARTICLES_DIR = join(ROOT, 'content', 'wechat');
const PUBLIC_ARTICLES_DIR = join(ROOT, 'public', 'wechat', 'articles');
/** Must match src/lib/wechat-articles.ts — files outside this pattern are ignored. */
const ARTICLE_FILE_PATTERN = /^\d{3,}-[a-z0-9-]+\.md$/;
const REQUIRED_FIELDS = ['title', 'date', 'cover', 'summary'];

const DEFAULT_MIN_ARTICLES = 20;

function parseArgs(argv) {
  const minIndex = argv.indexOf('--min');
  if (minIndex !== -1) {
    const value = Number(argv[minIndex + 1]);
    if (!Number.isFinite(value) || value < 1) {
      console.error('Error: --min requires a positive number.');
      process.exit(1);
    }
    return { min: value };
  }
  return { min: DEFAULT_MIN_ARTICLES };
}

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

function main() {
  const { min } = parseArgs(process.argv.slice(2));
  const errors = [];
  const warnings = [];

  if (!existsSync(ARTICLES_DIR)) {
    console.error(`FAIL: articles directory missing: ${ARTICLES_DIR}`);
    console.error('The site reads articles from this directory at build time; without it every article page 404s.');
    process.exit(1);
  }

  const files = readdirSync(ARTICLES_DIR).filter((name) => ARTICLE_FILE_PATTERN.test(name));
  if (files.length === 0) {
    console.error(`FAIL: no article files matching ${ARTICLE_FILE_PATTERN} in ${ARTICLES_DIR}`);
    process.exit(1);
  }
  if (files.length < min) {
    errors.push(`expected at least ${min} articles, found ${files.length}`);
  }

  let valid = 0;
  for (const file of files) {
    const slug = file.replace(/\.md$/, '');
    const raw = readFileSync(join(ARTICLES_DIR, file), 'utf8');
    const data = parseFrontMatter(raw);
    if (!data) {
      errors.push(`${file}: missing or malformed front-matter (page would 404)`);
      continue;
    }

    const missing = REQUIRED_FIELDS.filter((field) => !data[field]?.trim());
    if (missing.length) {
      errors.push(`${file}: missing required field(s) ${missing.join(', ')} — toMeta() drops the article silently`);
      continue;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date.trim())) {
      errors.push(`${file}: date "${data.date}" is not YYYY-MM-DD`);
    } else if (data.date.trim() > new Date().toISOString().slice(0, 10)) {
      warnings.push(`${file}: date ${data.date} is in the future — it will sort to the top of the list`);
    }

    // The cover must exist in public/ or the page renders a broken image.
    const coverPath = join(PUBLIC_ARTICLES_DIR, slug, data.cover.trim());
    if (!existsSync(coverPath)) {
      warnings.push(`${file}: cover not synced to public (${coverPath}). Run: node scripts/sync-wechat-images.mjs`);
    }

    valid += 1;
  }

  for (const warning of warnings) console.warn(`WARN: ${warning}`);
  if (errors.length) {
    for (const error of errors) console.error(`FAIL: ${error}`);
    console.error(`\n${errors.length} problem(s) found. Articles would be missing from the site.`);
    process.exit(1);
  }

  console.log(`OK: ${valid} article(s) valid (${files.length} file(s) scanned).`);
}

main();
