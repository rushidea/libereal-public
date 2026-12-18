import { getEphemeralStore } from '@/lib/ephemeral-store';
import { getSfConfig, hasSfCredentials, SF_TOKEN_TTL_MS, type SfConfig } from './config';

const LOCK_TTL_MS = 15_000;
const LOCK_WAIT_RETRY_MS = 150;
const LOCK_WAIT_MAX_ATTEMPTS = 20;

export class SfAuthError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'SF_AUTH_ERROR',
    public readonly apiResultCode?: string,
  ) {
    super(message);
    this.name = 'SfAuthError';
  }
}

function tokenCacheKey(config: SfConfig): string {
  return `sf:oauth:token:${config.env}:${config.partnerId}`;
}

function tokenLockKey(config: SfConfig): string {
  return `sf:oauth:lock:${config.env}:${config.partnerId}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseOAuthResponse(raw: unknown): { accessToken: string; ttlMs: number } {
  if (!raw || typeof raw !== 'object') {
    throw new SfAuthError('顺丰 OAuth2 响应格式无效', 'SF_AUTH_INVALID_RESPONSE');
  }
  const obj = raw as Record<string, unknown>;
  const apiResultCode = typeof obj.apiResultCode === 'string' ? obj.apiResultCode : undefined;

  if (apiResultCode && apiResultCode !== 'A1000') {
    const msg = typeof obj.apiErrorMsg === 'string' ? obj.apiErrorMsg : '获取顺丰令牌失败';
    throw new SfAuthError(msg, 'SF_AUTH_REJECTED', apiResultCode);
  }

  let payload: Record<string, unknown> = obj;
  if (obj.apiResultData !== undefined) {
    if (typeof obj.apiResultData === 'string') {
      try {
        payload = JSON.parse(obj.apiResultData) as Record<string, unknown>;
      } catch {
        throw new SfAuthError('顺丰 OAuth2 apiResultData 解析失败', 'SF_AUTH_INVALID_JSON', apiResultCode);
      }
    } else if (obj.apiResultData && typeof obj.apiResultData === 'object') {
      payload = obj.apiResultData as Record<string, unknown>;
    }
  }

  const accessToken = typeof payload.accessToken === 'string'
    ? payload.accessToken.trim()
    : typeof payload.access_token === 'string'
      ? payload.access_token.trim()
      : '';

  if (!accessToken) {
    const errMsg = typeof payload.errorMsg === 'string'
      ? payload.errorMsg
      : typeof obj.apiErrorMsg === 'string'
        ? obj.apiErrorMsg
        : '顺丰 OAuth2 未返回 accessToken';
    throw new SfAuthError(errMsg, 'SF_AUTH_MISSING_TOKEN', apiResultCode);
  }

  const expiresInSec = typeof payload.expiresIn === 'number'
    ? payload.expiresIn
    : typeof payload.expires_in === 'number'
      ? payload.expires_in
      : 7200;

  // Refresh 20 minutes before expiry, bounded between 5 minutes and 100 minutes.
  const computedMs = Math.max(5 * 60 * 1000, Math.min(SF_TOKEN_TTL_MS, (expiresInSec - 1200) * 1000));
  return { accessToken, ttlMs: computedMs };
}

async function fetchNewSfAccessToken(
  config: SfConfig,
  fetchImpl: typeof fetch,
): Promise<{ accessToken: string; ttlMs: number }> {
  const form = new URLSearchParams();
  form.set('partnerID', config.partnerId);
  form.set('secret', config.checkWord);
  form.set('grantType', 'password');

  const response = await fetchImpl(config.oauthUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
    },
    body: form.toString(),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new SfAuthError(`顺丰 OAuth2 HTTP ${response.status}`, 'SF_AUTH_HTTP_ERROR');
  }

  const json = await response.json().catch(() => null);
  return parseOAuthResponse(json);
}

export async function getSfAccessToken(options: {
  config?: SfConfig;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
} = {}): Promise<string> {
  const config = options.config ?? getSfConfig();
  if (!hasSfCredentials(config)) {
    throw new SfAuthError('顺丰开放平台凭据未配置', 'SF_CREDENTIALS_MISSING');
  }

  const store = getEphemeralStore();
  const cacheKey = tokenCacheKey(config);
  const lockKey = tokenLockKey(config);
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!options.forceRefresh) {
    const cached = await store.get(cacheKey);
    if (cached) return cached;
  }

  const lockToken = await store.acquireLock(lockKey, LOCK_TTL_MS);
  if (lockToken) {
    try {
      if (!options.forceRefresh) {
        const doubleChecked = await store.get(cacheKey);
        if (doubleChecked) return doubleChecked;
      }
      const { accessToken, ttlMs } = await fetchNewSfAccessToken(config, fetchImpl);
      await store.set(cacheKey, accessToken, ttlMs);
      return accessToken;
    } finally {
      await store.releaseLock(lockKey, lockToken).catch(() => {});
    }
  }

  // Another worker holds the refresh lock; wait briefly for cached token.
  for (let i = 0; i < LOCK_WAIT_MAX_ATTEMPTS; i++) {
    await sleep(LOCK_WAIT_RETRY_MS);
    const cached = await store.get(cacheKey);
    if (cached) return cached;
  }

  // Fallback direct fetch if lock holder timed out without writing.
  const { accessToken, ttlMs } = await fetchNewSfAccessToken(config, fetchImpl);
  await store.set(cacheKey, accessToken, ttlMs);
  return accessToken;
}

export async function invalidateSfAccessToken(config = getSfConfig()): Promise<void> {
  if (!hasSfCredentials(config)) return;
  await getEphemeralStore().delete(tokenCacheKey(config));
}
