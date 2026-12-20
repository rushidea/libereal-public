#!/usr/bin/env node
/**
 * Guard against voice homogenization across wechat issues.
 *
 * WRITING-GUIDE.md section 10 requires each issue to pick a narrative frame
 * (A-G), a voice register and a hook type; adjacent issues must not repeat
 * any of the three, and a returning author must switch frames. This script
 * reads the append-only ledger content/wechat/VOICE-LOG.md and fails when
 * those rules are broken.
 *
 * Usage:
 *   node scripts/check-wechat-voice.mjs
 *
 * Exit codes: 0 ok, 1 validation failed.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const LOG_PATH = join(ROOT, 'content', 'wechat', 'VOICE-LOG.md');
const VALID_FRAMES = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
const ROW_PATTERN = /^\|\s*(\d{3})\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*$/;

const errors = [];

if (!existsSync(LOG_PATH)) {
  console.error('Error: content/wechat/VOICE-LOG.md not found.');
  process.exit(1);
}

const rows = [];
readFileSync(LOG_PATH, 'utf8')
  .split('\n')
  .forEach((line, index) => {
    const m = line.match(ROW_PATTERN);
    if (!m) return;
    rows.push({
      line: index + 1,
      issue: m[1],
      frame: m[2].trim().charAt(0).toUpperCase(),
      frameRaw: m[2].trim(),
      voice: m[3].trim(),
      hook: m[4].trim(),
      author: m[5].trim(),
    });
  });

if (rows.length === 0) {
  errors.push('台账没有数据行（需要至少一行历史基线）');
}

for (const r of rows) {
  const at = `第 ${r.line} 行（${r.issue}）`;
  if (!VALID_FRAMES.has(r.frame)) errors.push(`${at} 骨架非法: "${r.frameRaw}"，应为 A-G`);
  if (!r.voice) errors.push(`${at} 口吻档为空`);
  if (!r.hook) errors.push(`${at} 钩子类型为空`);
  if (!r.author) errors.push(`${at} 撰稿人为空`);
}

for (let i = 1; i < rows.length; i += 1) {
  const prev = rows[i - 1];
  const cur = rows[i];
  const at = `第 ${cur.line} 行（${cur.issue}）`;
  if (Number(cur.issue) <= Number(prev.issue)) {
    errors.push(`${at} 期号未递增（上一期 ${prev.issue}）`);
  }
  if (cur.frame === prev.frame) errors.push(`${at} 骨架 ${cur.frame} 与上一期相同`);
  if (cur.voice === prev.voice) errors.push(`${at} 口吻档「${cur.voice}」与上一期相同`);
  if (cur.hook === prev.hook) errors.push(`${at} 钩子类型「${cur.hook}」与上一期相同`);
}

const lastByAuthor = new Map();
for (const r of rows) {
  const prev = lastByAuthor.get(r.author);
  if (prev && prev.frame === r.frame) {
    errors.push(`第 ${r.line} 行（${r.issue}）撰稿人「${r.author}」再次出现仍用骨架 ${r.frame}（上次 ${prev.issue}），须换骨架`);
  }
  lastByAuthor.set(r.author, r);
}

if (errors.length > 0) {
  console.error(`Voice check FAILED: ${errors.length} issue(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const last = rows[rows.length - 1];
console.log(`OK: ${rows.length} voice log row(s) valid, last ${last.issue} frame ${last.frame} / ${last.voice} / ${last.hook}.`);
