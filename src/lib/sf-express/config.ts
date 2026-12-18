import type { SfEnv } from './types';

export type SfConfig = {
  enabled: boolean;
  env: SfEnv;
  partnerId: string;
  checkWord: string;
  oauthUrl: string;
  apiBaseUrl: string;
  defaultSenderPhoneLast4: string | null;
  warehousePhoneLast4: string | null;
};

const DEFAULT_OAUTH_URLS: Record<SfEnv, string> = {
  sandbox: 'https://sfapi-sbox.sf-express.com/oauth2/accessToken',
  production: 'https://bspgw.sf-express.com/oauth2/accessToken',
};

const DEFAULT_API_URLS: Record<SfEnv, string> = {
  sandbox: 'https://sfapi-sbox.sf-express.com/std/service',
  production: 'https://bspgw.sf-express.com/std/service',
};

export const SF_MAX_BATCH_SIZE = 10;
export const SF_SERVICE_SEARCH_ROUTES = 'EXP_RECE_SEARCH_ROUTES';
export const SF_CUSTOMER_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;
export const SF_ADMIN_REFRESH_COOLDOWN_MS = 60 * 1000;
export const SF_TOKEN_TTL_MS = 95 * 60 * 1000;
export const SF_LOG_RETENTION_DAYS = 30;

export function isSfTrackingEnabled(): boolean {
  return process.env.SF_TRACKING_ENABLED?.trim().toLowerCase() === 'true';
}

export function normalizePhoneLast4(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return digits.slice(-4);
}

export function normalizeWaybillNo(raw: string | null | undefined): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return trimmed.length > 0 ? trimmed : null;
}

export function isSfExpressCarrier(
  carrier: string | null | undefined,
  trackingNumber?: string | null | undefined,
): boolean {
  const normalizedTracking = normalizeWaybillNo(trackingNumber);
  if (!normalizedTracking) return false;
  const normalizedCarrier = typeof carrier === 'string' ? carrier.trim() : '';
  if (normalizedCarrier) {
    if (/顺丰|sf[\s_-]?express|^sf$/i.test(normalizedCarrier)) {
      return true;
    }
    // Explicit non-SF carrier specified (e.g., 京东/圆通/中通/德邦)
    if (/京东|jd|中通|zto|圆通|yto|申通|sto|韵达|yunda|德邦|deppon|ems|邮政|菜鸟|极兔|j&t|跨越|ky|fedex|dhl|ups/i.test(normalizedCarrier)) {
      return false;
    }
  }
  return /^SF\d{10,}$/i.test(normalizedTracking);
}

export function getSfConfig(): SfConfig {
  const rawEnv = process.env.SF_ENV?.trim().toLowerCase();
  const env: SfEnv = rawEnv === 'production' ? 'production' : 'sandbox';
  const partnerId = process.env.SF_PARTNER_ID?.trim() ?? '';
  const checkWord = process.env.SF_CHECK_WORD?.trim() ?? '';
  const oauthUrl = process.env.SF_OAUTH_URL?.trim() || DEFAULT_OAUTH_URLS[env];
  const apiBaseUrl = process.env.SF_API_BASE_URL?.trim() || DEFAULT_API_URLS[env];

  return {
    enabled: isSfTrackingEnabled(),
    env,
    partnerId,
    checkWord,
    oauthUrl,
    apiBaseUrl,
    defaultSenderPhoneLast4: normalizePhoneLast4(process.env.SF_DEFAULT_SENDER_PHONE_LAST4),
    warehousePhoneLast4: normalizePhoneLast4(process.env.SF_WAREHOUSE_PHONE_LAST4),
  };
}

export function hasSfCredentials(config: SfConfig): boolean {
  return Boolean(config.partnerId && config.checkWord);
}
