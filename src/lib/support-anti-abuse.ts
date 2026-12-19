import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';

export const SUPPORT_VERIFIED_COOKIE_NAME = 'libereal_support_verified';
export const SUPPORT_VERIFIED_TTL_SECONDS = 60 * 60 * 24;
export const SUPPORT_COOLDOWN_MS = 2_500;
export const SUPPORT_SESSION_LOCK_TTL_MS = 35_000;
export const SUPPORT_MAX_URLS_PER_MESSAGE = 4;

const MAX_STORE_ENTRIES = 4_096;
const DUPLICATE_WINDOW_MS = 60_000;
const DUPLICATE_THRESHOLD = 2;

const SESSION_RATE_1M = { max: 8, windowMs: 60_000 };
const SESSION_RATE_1H = { max: 40, windowMs: 3_600_000 };
const IP_RATE_1M = { max: 10, windowMs: 60_000 };
const IP_RATE_1H = { max: 60, windowMs: 3_600_000 };
const IP_RATE_24H = { max: 150, windowMs: 86_400_000 };
const GLOBAL_AI_1M = { max: 60, windowMs: 60_000 };
const GLOBAL_AI_1H = { max: 600, windowMs: 3_600_000 };
const HANDOFF_IP_1H = { max: 2, windowMs: 3_600_000 };
const HANDOFF_IP_24H = { max: 5, windowMs: 86_400_000 };
const RESET_IP_10M = { max: 3, windowMs: 600_000 };
const VERIFY_IP_10M = { max: 10, windowMs: 600_000 };

type SupportAntiAbuseState = {
  windows: Map<string, number[]>;
  locks: Map<string, number>;
  lastSentAt: Map<string, number>;
  recentContent: Map<string, Array<{ hash: string; ts: number }>>;
  ephemeralSecret: string;
};

declare global {
  var __liberealSupportAntiAbuse: SupportAntiAbuseState | undefined;
}

function getStore(): SupportAntiAbuseState {
  if (!globalThis.__liberealSupportAntiAbuse) {
    globalThis.__liberealSupportAntiAbuse = {
      windows: new Map(),
      locks: new Map(),
      lastSentAt: new Map(),
      recentContent: new Map(),
      ephemeralSecret: randomBytes(32).toString('hex'),
    };
  }
  return globalThis.__liberealSupportAntiAbuse;
}

function setBounded<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_STORE_ENTRIES) {
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  }
  map.set(key, value);
}

function readSigningSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  return configured || getStore().ephemeralSecret;
}

function signPayload(payload: string): string {
  return createHmac('sha256', readSigningSecret()).update(payload).digest('hex');
}

function digestsEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length || !/^[0-9a-f]+$/i.test(aHex) || !/^[0-9a-f]+$/i.test(bHex)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
}

function readCookieValue(req: Request, cookieName: string): string | null {
  const raw = req.headers.get('cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    if (part.slice(0, eqIdx).trim() === cookieName) {
      return part.slice(eqIdx + 1).trim() || null;
    }
  }
  return null;
}

/** Extracts the client IP from trusted proxy headers without external lookups. */
export function extractSupportClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp ? realIp.slice(0, 64) : 'unknown';
}

/** Turnstile is enforced whenever both real Turnstile keys are configured. */
export function isSupportTurnstileEnforced(): boolean {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() ?? '';
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? '';
  if (!secret || !siteKey) return false;
  if (secret.startsWith('1x0000') || siteKey.startsWith('1x0000')) {
    return false;
  }
  return true;
}

/** Verifies a Cloudflare Turnstile token against Cloudflare's siteverify endpoint. */
export async function verifySupportTurnstileToken(token: string, ip: string): Promise<boolean> {
  const cleanToken = token.trim();
  if (!cleanToken) return false;
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() ?? '';
  if (!secret) return false;
  if (secret.startsWith('1x0000')) {
    return process.env.NODE_ENV !== 'production';
  }
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: cleanToken, remoteip: ip }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

/** Issues an HMAC-signed 24-hour verified cookie bound to the current anonymous visitor token hash. */
export function issueSupportVerifiedCookieHeader(visitorTokenHash: string, req: NextRequest): string {
  const expiresAtMs = Date.now() + SUPPORT_VERIFIED_TTL_SECONDS * 1000;
  const payload = `v1.${visitorTokenHash.slice(0, 16)}.${expiresAtMs}`;
  const sig = signPayload(payload);
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const isSecure = forwardedProto === 'https'
    || req.nextUrl.protocol === 'https:'
    || process.env.NODE_ENV === 'production';
  const attrs = [
    `${SUPPORT_VERIFIED_COOKIE_NAME}=${payload}.${sig}`,
    'Path=/',
    `Max-Age=${SUPPORT_VERIFIED_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (isSecure) attrs.push('Secure');
  return attrs.join('; ');
}

/** Checks whether the request carries a valid, unexpired Turnstile verification cookie for this visitor. */
export function hasValidSupportVerifiedCookie(req: Request, visitorTokenHash: string): boolean {
  const raw = readCookieValue(req, SUPPORT_VERIFIED_COOKIE_NAME);
  if (!raw) return false;
  const parts = raw.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  const [, prefix, expRaw, sig] = parts;
  if (prefix !== visitorTokenHash.slice(0, 16)) return false;
  if (!/^\d{10,16}$/.test(expRaw ?? '')) return false;
  const expMs = Number(expRaw);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
  const expectedSig = signPayload(`v1.${prefix}.${expRaw}`);
  return digestsEqual(sig ?? '', expectedSig);
}

export type TurnstileGateResult =
  | { ok: true; verifiedCookieHeader: string | null }
  | { ok: false; status: 403; code: 'TURNSTILE_REQUIRED' | 'TURNSTILE_INVALID'; error: string };

/** Enforces anonymous visitor Turnstile verification while keeping signed-in users frictionless. */
export async function resolveSupportHumanVerification(params: {
  req: NextRequest;
  visitorTokenHash: string;
  authenticatedUserId: string | null;
  suppliedToken?: string | null;
}): Promise<TurnstileGateResult> {
  if (!isSupportTurnstileEnforced()) {
    return { ok: true, verifiedCookieHeader: null };
  }
  if (params.authenticatedUserId) {
    return { ok: true, verifiedCookieHeader: null };
  }
  if (hasValidSupportVerifiedCookie(params.req, params.visitorTokenHash)) {
    return { ok: true, verifiedCookieHeader: null };
  }
  const token = params.suppliedToken?.trim() ?? '';
  if (!token) {
    return {
      ok: false,
      status: 403,
      code: 'TURNSTILE_REQUIRED',
      error: '请先完成安全验证后再继续对话或转接人工客服。',
    };
  }
  const ip = extractSupportClientIp(params.req);
  const valid = await verifySupportTurnstileToken(token, ip);
  if (!valid) {
    return {
      ok: false,
      status: 403,
      code: 'TURNSTILE_INVALID',
      error: '安全验证未通过，请刷新验证后重试。',
    };
  }
  return {
    ok: true,
    verifiedCookieHeader: issueSupportVerifiedCookieHeader(params.visitorTokenHash, params.req),
  };
}

function consumeWindow(key: string, max: number, windowMs: number, now: number): boolean {
  const store = getStore();
  const cutoff = now - windowMs;
  const current = (store.windows.get(key) ?? []).filter(ts => ts > cutoff);
  if (current.length >= max) {
    setBounded(store.windows, key, current);
    return false;
  }
  current.push(now);
  setBounded(store.windows, key, current);
  return true;
}

/** Acquires a per-session exclusive in-flight lock so concurrent requests cannot queue duplicate AI jobs. */
export function acquireSupportSessionLock(sessionHash: string): boolean {
  const store = getStore();
  const now = Date.now();
  const existingExp = store.locks.get(sessionHash);
  if (existingExp !== undefined && existingExp > now) {
    return false;
  }
  setBounded(store.locks, sessionHash, now + SUPPORT_SESSION_LOCK_TTL_MS);
  return true;
}

/** Releases the per-session in-flight lock. */
export function releaseSupportSessionLock(sessionHash: string): void {
  getStore().locks.delete(sessionHash);
}

/** Prevents rapid automated burst submits from the same visitor session. */
export function checkSupportSessionCooldown(
  sessionHash: string,
  cooldownMs = SUPPORT_COOLDOWN_MS,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const store = getStore();
  const now = Date.now();
  const last = store.lastSentAt.get(sessionHash);
  if (last !== undefined && now - last < cooldownMs) {
    const remainingMs = cooldownMs - (now - last);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }
  setBounded(store.lastSentAt, sessionHash, now);
  return { ok: true };
}

export type SupportRateLimitVerdict =
  | { ok: true }
  | { ok: false; status: 429 | 503; code: 'RATE_LIMITED' | 'SERVICE_BUSY'; error: string; retryAfterSec: number };

/** Multi-tier sliding-window rate limits across session, IP, and global AI capacity. */
export function consumeSupportMessageLimits(
  sessionHash: string,
  ip: string,
  isAiMode: boolean,
): SupportRateLimitVerdict {
  const now = Date.now();
  if (!consumeWindow(`msg:sess:1m:${sessionHash}`, SESSION_RATE_1M.max, SESSION_RATE_1M.windowMs, now)
    || !consumeWindow(`msg:sess:1h:${sessionHash}`, SESSION_RATE_1H.max, SESSION_RATE_1H.windowMs, now)) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      error: '当前会话发送过于频繁，请稍后再试。',
      retryAfterSec: 60,
    };
  }
  if (!consumeWindow(`msg:ip:1m:${ip}`, IP_RATE_1M.max, IP_RATE_1M.windowMs, now)
    || !consumeWindow(`msg:ip:1h:${ip}`, IP_RATE_1H.max, IP_RATE_1H.windowMs, now)
    || !consumeWindow(`msg:ip:24h:${ip}`, IP_RATE_24H.max, IP_RATE_24H.windowMs, now)) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      error: '请求过于频繁，请稍后再试或发送邮件至 support@libereal.cn。',
      retryAfterSec: 60,
    };
  }
  if (isAiMode && (!consumeWindow('msg:global:ai:1m', GLOBAL_AI_1M.max, GLOBAL_AI_1M.windowMs, now)
    || !consumeWindow('msg:global:ai:1h', GLOBAL_AI_1H.max, GLOBAL_AI_1H.windowMs, now))) {
    return {
      ok: false,
      status: 503,
      code: 'SERVICE_BUSY',
      error: '当前咨询人数较多，请稍后再试或点击联系人工 / 发送邮件至 support@libereal.cn。',
      retryAfterSec: 60,
    };
  }
  return { ok: true };
}

/** Strict IP rate limit protecting the manual agent bridge against handoff floods. */
export function consumeSupportHandoffLimits(ip: string): boolean {
  const now = Date.now();
  return consumeWindow(`handoff:ip:1h:${ip}`, HANDOFF_IP_1H.max, HANDOFF_IP_1H.windowMs, now)
    && consumeWindow(`handoff:ip:24h:${ip}`, HANDOFF_IP_24H.max, HANDOFF_IP_24H.windowMs, now);
}

/** Limits conversation resets so scripts cannot loop-reset past the 80-message conversation cap. */
export function consumeSupportResetLimits(ip: string): boolean {
  const now = Date.now();
  return consumeWindow(`reset:ip:10m:${ip}`, RESET_IP_10M.max, RESET_IP_10M.windowMs, now);
}

/** Limits Turnstile verify endpoint calls per IP. */
export function consumeSupportVerifyLimits(ip: string): boolean {
  const now = Date.now();
  return consumeWindow(`verify:ip:10m:${ip}`, VERIFY_IP_10M.max, VERIFY_IP_10M.windowMs, now);
}

export type SupportSpamVerdict =
  | { ok: true }
  | { ok: false; status: 400 | 429; code: 'SPAM_CONTENT' | 'DUPLICATE_MESSAGE'; error: string; retryAfterSec?: number };

function recordRecentHash(bucketKey: string, contentHash: string, now: number): number {
  const store = getStore();
  const cutoff = now - DUPLICATE_WINDOW_MS;
  const entries = (store.recentContent.get(bucketKey) ?? []).filter(item => item.ts > cutoff);
  const sameCount = entries.filter(item => item.hash === contentHash).length;
  entries.push({ hash: contentHash, ts: now });
  setBounded(store.recentContent, bucketKey, entries);
  return sameCount;
}

/** Blocks repeated identical payloads and obvious spam strings (repeated glyphs or link floods). */
export function checkSupportContentSpam(
  sessionHash: string,
  ip: string,
  normalizedContent: string,
): SupportSpamVerdict {
  const compact = normalizedContent.replace(/\s+/g, '');
  if (/(.)\1{29,}/u.test(compact)) {
    return {
      ok: false,
      status: 400,
      code: 'SPAM_CONTENT',
      error: '消息内容异常，请输入正常的产品或订单咨询。',
    };
  }
  const urlMatches = normalizedContent.match(/(?:https?:\/\/|www\.)\S+/gi);
  if ((urlMatches?.length ?? 0) > SUPPORT_MAX_URLS_PER_MESSAGE) {
    return {
      ok: false,
      status: 400,
      code: 'SPAM_CONTENT',
      error: '单条消息包含过多链接，请精简后再发送。',
    };
  }

  const hash = createHash('sha256').update(normalizedContent.toLowerCase()).digest('hex');
  const now = Date.now();
  const sessRepeats = recordRecentHash(`dup:sess:${sessionHash}`, hash, now);
  const ipRepeats = recordRecentHash(`dup:ip:${ip}`, hash, now);
  if (sessRepeats >= DUPLICATE_THRESHOLD || ipRepeats >= DUPLICATE_THRESHOLD) {
    return {
      ok: false,
      status: 429,
      code: 'DUPLICATE_MESSAGE',
      error: '请勿短时间内重复发送相同内容。',
      retryAfterSec: 30,
    };
  }
  return { ok: true };
}

/** Resets all in-memory support anti-abuse buckets between test cases. */
export function resetSupportAntiAbuseForTest(): void {
  delete globalThis.__liberealSupportAntiAbuse;
}
