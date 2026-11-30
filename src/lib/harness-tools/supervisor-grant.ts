import { createHmac, createPrivateKey, createPublicKey, sign } from 'node:crypto';

export const SUPERVISOR_STAGING_ORIGIN = 'https://staging.libereal.cn';
export const SUPERVISOR_MONITOR_URL = 'https://127.0.0.1:4321/';
export const SUPERVISOR_PAIRING_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

const KEY_CONTEXT = 'libereal/staging/supervisor-browser-grant/v1';
const ED25519_PRIVATE_KEY_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

function signer() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error('Missing website signing configuration');
  const seed = createHmac('sha256', secret).update(KEY_CONTEXT).digest();
  return createPrivateKey({
    key: Buffer.concat([ED25519_PRIVATE_KEY_PREFIX, seed]), format: 'der', type: 'pkcs8',
  });
}

export function supervisorGrantPublicKey() {
  return createPublicKey(signer()).export({ format: 'der', type: 'spki' }).toString('base64url');
}

export function signSupervisorGrant(grant: {
  actorId: string; inquiryId: string; clientId: string; challenge: string; expiresAt: number;
}) {
  const payload = Buffer.from(JSON.stringify({
    ...grant, audience: SUPERVISOR_MONITOR_URL, issuer: SUPERVISOR_STAGING_ORIGIN, issuedAt: Date.now(),
  })).toString('base64url');
  const message = 'v1.' + payload;
  return message + '.' + sign(null, Buffer.from(message), signer()).toString('base64url');
}
