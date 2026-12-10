#!/usr/bin/env node
/**
 * Shared credential loader for scripts/wechat-*.mjs.
 *
 * Resolution order (first hit wins — an already-set process.env value is never
 * overwritten):
 *   1. process.env
 *   2. ./.env                      (process.cwd(), dev / legacy layout)
 *   3. runtime.json                ($LIBEREAL_RUNTIME_JSON, then
 *                                   /etc/libereal/production/runtime.json, then
 *                                   /etc/libereal/staging/runtime.json)
 *
 * Why this exists: after the 2026-11 migration from Aliyun to Tencent Cloud the
 * server no longer ships a project `.env`; WeChat credentials moved into the
 * systemd runtime.json. The old scripts hard-failed with ".env not found", which
 * silently blocked draft uploads for days (2026-11-28 → 2026-12-11).
 *
 * Only key names are ever logged — never values.
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const WECHAT_KEYS = ['AUTH_WECHAT_MP_ID', 'AUTH_WECHAT_MP_SECRET'];

function runtimeJsonCandidates() {
  return [
    process.env.LIBEREAL_RUNTIME_JSON,
    '/etc/libereal/production/runtime.json',
    '/etc/libereal/staging/runtime.json',
  ].filter((p) => typeof p === 'string' && p.length > 0);
}

function parseEnvText(content) {
  const out = {};
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

function flattenRuntimeJson(data) {
  const out = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') out[key] = value;
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = String(value);
    // objects / arrays are skipped on purpose: this loader only feeds flat env keys
  }
  return out;
}

function applyToProcessEnv(entries) {
  for (const [key, value] of Object.entries(entries)) {
    if (!process.env[key]) process.env[key] = value;
  }
}

/**
 * Load credentials into process.env.
 * Exits with code 1 only when no source at all could be read.
 * @returns {Promise<string[]>} human-readable list of sources that were applied
 */
export async function loadEnv() {
  const sources = [];

  const envPath = join(process.cwd(), '.env');
  if (existsSync(envPath)) {
    try {
      applyToProcessEnv(parseEnvText(await readFile(envPath, 'utf-8')));
      sources.push(envPath);
    } catch (err) {
      console.error(`[wechat-env] failed to read ${envPath}: ${err.message}`);
    }
  }

  for (const candidate of runtimeJsonCandidates()) {
    if (!existsSync(candidate)) continue;
    try {
      applyToProcessEnv(flattenRuntimeJson(JSON.parse(await readFile(candidate, 'utf-8'))));
      sources.push(candidate);
    } catch (err) {
      console.error(`[wechat-env] failed to parse ${candidate}: ${err.message}`);
    }
  }

  if (sources.length === 0) {
    console.error('Error: no credential source found. Tried:');
    console.error(`  - ${envPath}`);
    for (const candidate of runtimeJsonCandidates()) console.error(`  - ${candidate}`);
    console.error('Provide ./.env, or set LIBEREAL_RUNTIME_JSON to a runtime.json path.');
    process.exit(1);
  }

  const missing = WECHAT_KEYS.filter((k) => !process.env[k]);
  console.error(
    `[wechat-env] sources: ${sources.join(', ')}` +
      (missing.length ? ` | MISSING: ${missing.join(', ')}` : ' | wechat credentials OK')
  );

  return sources;
}
