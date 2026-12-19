import { createHmac, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

export const SUPERVISOR_STAGING_ORIGIN = 'https://staging.libereal.cn';
export const SUPERVISOR_PRODUCTION_ORIGIN = 'https://libereal.cn';
export const SUPERVISOR_MONITOR_URL = 'https://127.0.0.1:4321/';
export const LOCALHOST_MONITOR_URL = 'https://localhost:4321/';
export type MonitorAudience = typeof SUPERVISOR_MONITOR_URL | typeof LOCALHOST_MONITOR_URL;

export function monitorAudience(value: string | null, fallback: MonitorAudience): MonitorAudience | null {
  if (value === null) return fallback;
  for (const allowed of [LOCALHOST_MONITOR_URL, SUPERVISOR_MONITOR_URL] as const) {
    if (value === allowed || value === allowed.slice(0, -1)) return allowed;
  }
  return null;
}
export const SUPERVISOR_PAIRING_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

const KEY_CONTEXT = 'libereal/staging/supervisor-browser-grant/v1';
const ED25519_PRIVATE_KEY_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

function signer(context = KEY_CONTEXT) {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error('Missing website signing configuration');
  const seed = createHmac('sha256', secret).update(context).digest();
  return createPrivateKey({
    key: Buffer.concat([ED25519_PRIVATE_KEY_PREFIX, seed]), format: 'der', type: 'pkcs8',
  });
}

export function supervisorGrantPublicKey(context = KEY_CONTEXT) {
  return createPublicKey(signer(context)).export({ format: 'der', type: 'spki' }).toString('base64url');
}

export function signMonitorBytes(context: string, prefix: string, bytes: Buffer) {
  const message = prefix + '.' + bytes.toString('base64url');
  return message + '.' + sign(null, Buffer.from(message), signer(context)).toString('base64url');
}

export function verifyMonitorBytes(context: string, prefix: string, token: unknown, limit: number): Buffer | null {
  if (typeof token !== 'string' || token.length > limit) return null;
  const [kind, data, signature, extra] = token.split('.');
  if (kind !== prefix || extra !== undefined || !data || !/^[A-Za-z0-9_-]+$/.test(data)
    || !signature || !/^[A-Za-z0-9_-]{86}$/.test(signature)) return null;
  const bytes = Buffer.from(data, 'base64url');
  const sig = Buffer.from(signature, 'base64url');
  if (bytes.toString('base64url') !== data || sig.toString('base64url') !== signature) return null;
  return verify(null, Buffer.from(kind + '.' + data), createPublicKey(signer(context)), sig) ? bytes : null;
}

export function signSupervisorGrant(grant: {
  actorId: string; inquiryId: string; clientId: string; challenge: string; expiresAt: number;
}, audience: MonitorAudience = SUPERVISOR_MONITOR_URL) {
  const payload = Buffer.from(JSON.stringify({
    ...grant, audience, issuer: SUPERVISOR_STAGING_ORIGIN, issuedAt: Date.now(),
  })).toString('base64url');
  const message = 'v1.' + payload;
  return message + '.' + sign(null, Buffer.from(message), signer()).toString('base64url');
}
