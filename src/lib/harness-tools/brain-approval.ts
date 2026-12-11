import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { cose, decodeClientDataJSON, decodeCredentialPublicKey } from '@simplewebauthn/server/helpers';
import { isCanonicalBase64url, isHarnessDigest, sha256Hex } from './auth';
import { brainRequestBinding, BrainWriteError, type BrainWriteAuthority, type BrainWriteInput } from './brain-write-contract';

const CHALLENGE_TTL_MS = 120_000;
const CHALLENGE_NAMESPACE = 'harness-brain-approval:';
const MAX_ACTIVE_CHALLENGES = 64;

function challengeRejected(): never {
  throw new BrainWriteError(409, 'version_conflict', 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED',
    '签批挑战已过期、已使用或与本次草案不一致，请重新发起签批。');
}
function credentialRejected(): never {
  throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_FORBIDDEN', '网站当前未授权使用这把 YubiKey 签批。');
}
function assertionRejected(): never {
  throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_INVALID', '网站未能核实 YubiKey 签名，请重新发起签批。');
}

function credentialData(raw: string | null) {
  if (!raw) return credentialRejected();
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const { publicKey, counter, deviceType, backedUp } = data;
    if (!isCanonicalBase64url(publicKey, 4, 2732) || typeof counter !== 'number' || !Number.isSafeInteger(counter)
      || counter < 0 || counter > 0xffff_ffff || deviceType !== 'singleDevice' || backedUp !== false) return credentialRejected();
    const bytes = Uint8Array.from(Buffer.from(publicKey, 'base64url'));
    const algorithm = decodeCredentialPublicKey(bytes).get(cose.COSEKEYS.alg);
    if (algorithm !== cose.COSEALG.ES256 && algorithm !== cose.COSEALG.EdDSA) return credentialRejected();
    return { data, bytes, counter };
  } catch {
    return credentialRejected();
  }
}

export async function approvedBrainCredential(db: Prisma.TransactionClient, identity: BrainWriteAuthority) {
  const policy = identity.approval;
  if (!policy) throw new BrainWriteError(503, 'disabled', 'BRAIN_YUBIKEY_UNAVAILABLE', '网站尚未配置本区域的 YubiKey 签批凭证。');
  const row = await db.userAuthenticator.findUnique({ where: { credentialId: policy.credentialId }, select: {
    id: true, userId: true, type: true, enabled: true, credentialData: true,
    user: { select: { id: true, role: true, email: true, approvalStatus: true, isBlacklisted: true } },
  } });
  identity.assertCurrent();
  if (!row?.enabled || row.type !== 'passkey' || row.userId !== policy.ownerId || row.user.role !== 'admin'
    || row.user.approvalStatus !== 'approved' || row.user.isBlacklisted) return credentialRejected();
  const key = credentialData(row.credentialData);
  const fingerprint = createHash('sha256').update(key.bytes).digest('hex');
  if (fingerprint !== policy.publicKeySha256) return credentialRejected();
  return { row, key, policy, rpId: new URL(policy.origin).hostname };
}

type Credential = Awaited<ReturnType<typeof approvedBrainCredential>>;
function challengeBinding(input: BrainWriteInput, identity: BrainWriteAuthority, credential: Credential,
  challengeId: string, expiresAt: Date) {
  const { row, policy } = credential;
  return sha256Hex(JSON.stringify([brainRequestBinding(input, identity), challengeId, expiresAt.toISOString(),
    row.id, policy.ownerId, policy.credentialId, policy.publicKeySha256, policy.origin, credential.rpId]));
}

function challengePrefix(identity: BrainWriteAuthority) {
  return CHALLENGE_NAMESPACE + sha256Hex(identity.clientId) + ':';
}

export async function issueBrainApproval(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority,
  credential: Credential) {
  const challengeId = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
  const binding = challengeBinding(input, identity, credential, challengeId, expiresAt);
  const challenge = createHash('sha256').update(binding).update(randomBytes(32)).digest('base64url');
  const prefix = challengePrefix(identity);
  identity.assertCurrent();
  await db.transientEntry.deleteMany({ where: { key: { startsWith: CHALLENGE_NAMESPACE }, expiresAt: { lte: now } } });
  const outstanding = await db.transientEntry.count({ where: { key: { startsWith: prefix }, expiresAt: { gt: now } } });
  if (outstanding >= MAX_ACTIVE_CHALLENGES) {
    throw new BrainWriteError(429, 'awaiting_human', 'BRAIN_CHALLENGE_LIMIT', '尚有过多签批在等待，请稍候重新发起签批。');
  }
  identity.assertCurrent();
  await db.transientEntry.create({ data: {
    key: prefix + sha256Hex(challengeId), value: binding + ':' + sha256Hex(challenge), expiresAt,
  } });
  identity.assertCurrent();
  return { challengeId, challenge, rpId: credential.rpId, allowedCredentialIds: [credential.policy.credentialId],
    expiresAt: expiresAt.toISOString() };
}

export async function consumeBrainApproval(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority,
  credential: Credential) {
  const { assertion } = input;
  if (!assertion) throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_REQUIRED', '请使用 YubiKey 核对此项操作并触碰确认。');
  const key = challengePrefix(identity) + sha256Hex(assertion.challengeId);
  const row = await db.transientEntry.findUnique({ where: { key } });
  identity.assertCurrent();
  if (!row || row.expiresAt <= new Date()) return challengeRejected();
  const binding = challengeBinding(input, identity, credential, assertion.challengeId, row.expiresAt);
  const [savedBinding, challengeHash] = row.value.split(':');
  if (savedBinding !== binding || !isHarnessDigest(challengeHash)) return challengeRejected();
  if (assertion.credentialId !== credential.policy.credentialId) return assertionRejected();

  let counter: number;
  try {
    const data = decodeClientDataJSON(assertion.clientDataJSON);
    if ((data.crossOrigin !== undefined && data.crossOrigin !== false) || Object.hasOwn(data, 'topOrigin')) return assertionRejected();
    const check = await verifyAuthenticationResponse({
      response: {
        id: assertion.credentialId, rawId: assertion.credentialId, type: 'public-key',
        response: { clientDataJSON: assertion.clientDataJSON, authenticatorData: assertion.authenticatorData, signature: assertion.signature },
        clientExtensionResults: {},
      },
      expectedChallenge: value => isCanonicalBase64url(value, 43, 43) && sha256Hex(value) === challengeHash,
      expectedOrigin: credential.policy.origin, expectedRPID: credential.rpId,
      credential: { id: credential.policy.credentialId, publicKey: credential.key.bytes, counter: credential.key.counter },
      // A user must touch the enrolled hardware. Clients may additionally request PIN verification.
      requireUserVerification: false,
    });
    const info = check.authenticationInfo;
    if (!check.verified || info.credentialDeviceType !== 'singleDevice' || info.credentialBackedUp
      || info.newCounter <= credential.key.counter) return assertionRejected();
    counter = info.newCounter;
  } catch { return assertionRejected(); }

  identity.assertCurrent();
  const now = new Date();
  const consumed = await db.transientEntry.deleteMany({ where: { key, value: row.value, expiresAt: { gt: now } } });
  if (consumed.count !== 1) return challengeRejected();
  identity.assertCurrent();
  const advanced = await db.userAuthenticator.updateMany({
    where: { id: credential.row.id, userId: credential.policy.ownerId, type: 'passkey', enabled: true,
      credentialId: credential.policy.credentialId, credentialData: credential.row.credentialData },
    data: { credentialData: JSON.stringify({ ...credential.key.data, counter }), lastUsedAt: now },
  });
  if (advanced.count !== 1) return challengeRejected();
  identity.assertCurrent();
  return { credentialReference: credential.row.id };
}
