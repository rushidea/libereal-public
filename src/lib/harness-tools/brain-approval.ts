import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { cose, decodeClientDataJSON, decodeCredentialPublicKey } from '@simplewebauthn/server/helpers';
import { isCanonicalBase64url, isHarnessDigest, sha256Hex, yubikeyAssertionSchema, type BrainApprovalPolicy, type YubikeyAssertion } from './auth';
import { BrainV2Error, type BrainV2Identity } from './brain-v2-route';
import { brainRequestBinding, BrainWriteError, type BrainWriteAuthority, type BrainWriteInput } from './brain-write-contract';

export { yubikeyAssertionSchema };

const CHALLENGE_TTL_MS = 120_000;
const CHALLENGE_NAMESPACE = 'harness-brain-approval:';
const V2_CHALLENGE_NAMESPACE = 'harness-brain-v2-approval:';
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

function v2ChallengeRejected(): never {
  throw new BrainV2Error(409, 'BRAIN_V2_CHALLENGE_INVALID_OR_REPLAYED');
}
function v2CredentialRejected(): never {
  throw new BrainV2Error(403, 'BRAIN_V2_YUBIKEY_FORBIDDEN');
}
function v2AssertionRejected(): never {
  throw new BrainV2Error(403, 'BRAIN_V2_YUBIKEY_INVALID');
}

function parseCredentialData(raw: string | null, onInvalid: () => never) {
  if (!raw) return onInvalid();
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const { publicKey, counter, deviceType, backedUp } = data;
    if (!isCanonicalBase64url(publicKey, 4, 2732) || typeof counter !== 'number' || !Number.isSafeInteger(counter)
      || counter < 0 || counter > 0xffff_ffff || deviceType !== 'singleDevice' || backedUp !== false) return onInvalid();
    const bytes = Uint8Array.from(Buffer.from(publicKey, 'base64url'));
    const algorithm = decodeCredentialPublicKey(bytes).get(cose.COSEKEYS.alg);
    if (algorithm !== cose.COSEALG.ES256 && algorithm !== cose.COSEALG.EdDSA) return onInvalid();
    return { data, bytes, counter };
  } catch {
    return onInvalid();
  }
}

async function resolveApprovedAuthenticator(
  db: Prisma.TransactionClient,
  policy: BrainApprovalPolicy,
  assertCurrent: () => void,
  options: { requireActiveOwner?: boolean; onInvalid: () => never },
) {
  const row = await db.userAuthenticator.findUnique({ where: { credentialId: policy.credentialId }, select: {
    id: true, userId: true, type: true, enabled: true, credentialData: true,
    user: { select: { id: true, role: true, email: true, approvalStatus: true, isBlacklisted: true, isFrozen: true } },
  } });
  assertCurrent();
  if (!row?.enabled || row.type !== 'passkey' || row.userId !== policy.ownerId || row.user.role !== 'admin'
    || row.user.approvalStatus !== 'approved' || row.user.isBlacklisted
    || (options.requireActiveOwner && row.user.isFrozen)) {
    return options.onInvalid();
  }
  const key = parseCredentialData(row.credentialData, options.onInvalid);
  const fingerprint = createHash('sha256').update(key.bytes).digest('hex');
  if (fingerprint !== policy.publicKeySha256) return options.onInvalid();
  return { row, key, policy, rpId: new URL(policy.origin).hostname };
}

type ResolvedAuthenticator = Awaited<ReturnType<typeof resolveApprovedAuthenticator>>;

async function issueChallengeRecord(
  db: Prisma.TransactionClient,
  params: {
    namespace: string;
    clientId: string;
    credential: ResolvedAuthenticator;
    computeBinding: (challengeId: string, expiresAt: Date) => string;
    assertCurrent: () => void;
    onLimit: () => never;
  },
) {
  const challengeId = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
  const binding = params.computeBinding(challengeId, expiresAt);
  const challenge = createHash('sha256').update(binding).update(randomBytes(32)).digest('base64url');
  const prefix = params.namespace + sha256Hex(params.clientId) + ':';
  params.assertCurrent();
  await db.transientEntry.deleteMany({ where: { key: { startsWith: params.namespace }, expiresAt: { lte: now } } });
  const outstanding = await db.transientEntry.count({ where: { key: { startsWith: prefix }, expiresAt: { gt: now } } });
  if (outstanding >= MAX_ACTIVE_CHALLENGES) params.onLimit();
  params.assertCurrent();
  await db.transientEntry.create({ data: {
    key: prefix + sha256Hex(challengeId), value: binding + ':' + sha256Hex(challenge), expiresAt,
  } });
  params.assertCurrent();
  return {
    challengeId,
    challenge,
    rpId: params.credential.rpId,
    origin: params.credential.policy.origin,
    allowedCredentialIds: [params.credential.policy.credentialId],
    expiresAt: expiresAt.toISOString(),
  };
}

async function consumeChallengeRecord(
  db: Prisma.TransactionClient,
  params: {
    namespace: string;
    clientId: string;
    assertion: YubikeyAssertion;
    credential: ResolvedAuthenticator;
    computeBinding: (challengeId: string, expiresAt: Date) => string;
    assertCurrent: () => void;
    onChallengeRejected: () => never;
    onAssertionRejected: () => never;
  },
) {
  const { assertion, credential } = params;
  const key = params.namespace + sha256Hex(params.clientId) + ':' + sha256Hex(assertion.challengeId);
  const row = await db.transientEntry.findUnique({ where: { key } });
  params.assertCurrent();
  if (!row || row.expiresAt <= new Date()) return params.onChallengeRejected();
  const binding = params.computeBinding(assertion.challengeId, row.expiresAt);
  const [savedBinding, challengeHash] = row.value.split(':');
  if (savedBinding !== binding || !isHarnessDigest(challengeHash)) return params.onChallengeRejected();
  if (assertion.credentialId !== credential.policy.credentialId) return params.onAssertionRejected();

  let counter: number;
  try {
    const data = decodeClientDataJSON(assertion.clientDataJSON);
    if ((data.crossOrigin !== undefined && data.crossOrigin !== false) || Object.hasOwn(data, 'topOrigin')) {
      return params.onAssertionRejected();
    }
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
      || info.newCounter <= credential.key.counter) return params.onAssertionRejected();
    counter = info.newCounter;
  } catch { return params.onAssertionRejected(); }

  params.assertCurrent();
  const now = new Date();
  const consumed = await db.transientEntry.deleteMany({ where: { key, value: row.value, expiresAt: { gt: now } } });
  if (consumed.count !== 1) return params.onChallengeRejected();
  params.assertCurrent();
  const advanced = await db.userAuthenticator.updateMany({
    where: { id: credential.row.id, userId: credential.policy.ownerId, type: 'passkey', enabled: true,
      credentialId: credential.policy.credentialId, credentialData: credential.row.credentialData },
    data: { credentialData: JSON.stringify({ ...credential.key.data, counter }), lastUsedAt: now },
  });
  if (advanced.count !== 1) return params.onChallengeRejected();
  params.assertCurrent();
  return { credentialReference: credential.row.id };
}

export async function approvedBrainCredential(db: Prisma.TransactionClient, identity: BrainWriteAuthority) {
  const policy = identity.approval;
  if (!policy) throw new BrainWriteError(503, 'disabled', 'BRAIN_YUBIKEY_UNAVAILABLE', '网站尚未配置本区域的 YubiKey 签批凭证。');
  return resolveApprovedAuthenticator(db, policy, identity.assertCurrent, { onInvalid: credentialRejected });
}

type Credential = Awaited<ReturnType<typeof approvedBrainCredential>>;
function challengeBinding(input: BrainWriteInput, identity: BrainWriteAuthority, credential: Credential,
  challengeId: string, expiresAt: Date) {
  const { row, policy } = credential;
  return sha256Hex(JSON.stringify([brainRequestBinding(input, identity), challengeId, expiresAt.toISOString(),
    row.id, policy.ownerId, policy.credentialId, policy.publicKeySha256, policy.origin, credential.rpId]));
}

export async function issueBrainApproval(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority,
  credential: Credential) {
  const { challengeId, challenge, rpId, allowedCredentialIds, expiresAt } = await issueChallengeRecord(db, {
    namespace: CHALLENGE_NAMESPACE,
    clientId: identity.clientId,
    credential,
    computeBinding: (id, exp) => challengeBinding(input, identity, credential, id, exp),
    assertCurrent: identity.assertCurrent,
    onLimit: () => {
      throw new BrainWriteError(429, 'awaiting_human', 'BRAIN_CHALLENGE_LIMIT', '尚有过多签批在等待，请稍候重新发起签批。');
    },
  });
  return { challengeId, challenge, rpId, allowedCredentialIds, expiresAt };
}

export async function consumeBrainApproval(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority,
  credential: Credential) {
  const { assertion } = input;
  if (!assertion) throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_REQUIRED', '请使用 YubiKey 核对此项操作并触碰确认。');
  return consumeChallengeRecord(db, {
    namespace: CHALLENGE_NAMESPACE,
    clientId: identity.clientId,
    assertion,
    credential,
    computeBinding: (id, exp) => challengeBinding(input, identity, credential, id, exp),
    assertCurrent: identity.assertCurrent,
    onChallengeRejected: challengeRejected,
    onAssertionRejected: assertionRejected,
  });
}

export async function approvedBrainV2Credential(db: Prisma.TransactionClient, identity: BrainV2Identity) {
  const policy = identity.client.brainV2?.approval;
  if (!policy) throw new BrainV2Error(503, 'BRAIN_V2_YUBIKEY_UNAVAILABLE');
  if (policy.ownerId !== identity.client.brainV2?.actorId) return v2CredentialRejected();
  return resolveApprovedAuthenticator(db, policy, identity.assertCurrent, {
    requireActiveOwner: true,
    onInvalid: v2CredentialRejected,
  });
}

type V2Credential = Awaited<ReturnType<typeof approvedBrainV2Credential>>;

function v2ChallengeBinding(actionBinding: string, credential: V2Credential, challengeId: string, expiresAt: Date) {
  const { row, policy } = credential;
  return sha256Hex(JSON.stringify([
    'brain_v2_tier3',
    actionBinding,
    challengeId,
    expiresAt.toISOString(),
    row.id,
    policy.ownerId,
    policy.credentialId,
    policy.publicKeySha256,
    policy.origin,
    credential.rpId,
  ]));
}

export function issueBrainV2Approval(
  db: Prisma.TransactionClient,
  actionBinding: string,
  identity: BrainV2Identity,
  credential: V2Credential,
) {
  return issueChallengeRecord(db, {
    namespace: V2_CHALLENGE_NAMESPACE,
    clientId: identity.client.clientId,
    credential,
    computeBinding: (id, exp) => v2ChallengeBinding(actionBinding, credential, id, exp),
    assertCurrent: identity.assertCurrent,
    onLimit: () => {
      throw new BrainV2Error(429, 'BRAIN_V2_CHALLENGE_LIMIT');
    },
  });
}

export async function consumeBrainV2Approval(
  db: Prisma.TransactionClient,
  actionBinding: string,
  assertion: YubikeyAssertion,
  identity: BrainV2Identity,
  credential: V2Credential,
) {
  const { credentialReference } = await consumeChallengeRecord(db, {
    namespace: V2_CHALLENGE_NAMESPACE,
    clientId: identity.client.clientId,
    assertion,
    credential,
    computeBinding: (id, exp) => v2ChallengeBinding(actionBinding, credential, id, exp),
    assertCurrent: identity.assertCurrent,
    onChallengeRejected: v2ChallengeRejected,
    onAssertionRejected: v2AssertionRejected,
  });
  return { yubikeyAuthenticatorId: credentialReference };
}
