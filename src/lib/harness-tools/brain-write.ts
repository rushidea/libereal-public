import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isHarnessDigest, sha256Hex, type BrainApprovalPolicy } from './auth';
import {
  approvedBrainCredential,
  consumeBrainApproval,
  issueBrainApproval,
  type ResolvedApprovedCredential,
} from './brain-approval';
import { previewBrainDraftInTransaction } from './brain-drafts';
import { assertBrainReviewPermission } from './brain-review';
import { brainRequestBinding, BrainWriteError, type BrainWriteAuthority, type BrainWriteInput } from './brain-write-contract';
import { brainEffect, type BrainEffectSummary } from './brain-write-effects';

const AUDIT_ACTION = 'harness.brain.action_committed';
const TRANSACTION_OPTIONS = { isolationLevel: 'Serializable', timeout: 15_000, maxWait: 5_000 } as const;

function approvalRequired(): never {
  throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_REQUIRED', '请使用 YubiKey 核对此项操作并触碰确认。');
}
async function currentSigningAuthority(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority) {
  const authority = await approvedBrainCredential(db, identity);
  await assertBrainReviewPermission(db, input, authority.owner);
  identity.assertCurrent();
  return authority;
}
type SigningAuthority = Awaited<ReturnType<typeof currentSigningAuthority>>;

function signingAuthorityFingerprint(credential: ResolvedApprovedCredential, policy: BrainApprovalPolicy) {
  return sha256Hex(JSON.stringify([credential.row.id, policy.ownerId, credential.credentialId, credential.publicKeySha256, policy.origin]));
}
function checkedDraft(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority) {
  identity.assertCurrent();
  return previewBrainDraftInTransaction(db, input).then(draft => {
    identity.assertCurrent();
    if (input.objectVersion !== draft.objectVersion) {
      throw new BrainWriteError(409, 'version_conflict', 'BRAIN_OBJECT_VERSION_CONFLICT', '单据已更新，请重新预览确认。');
    }
    if (input.actionHash !== draft.actionHash || input.draftId !== draft.draftId) {
      throw new BrainWriteError(409, 'version_conflict', 'BRAIN_ACTION_HASH_MISMATCH', '草案与网站核算结果不一致，请重新预览。');
    }
    if (!draft.allowed) {
      throw new BrainWriteError(409, 'awaiting_human', 'BRAIN_ACTION_BLOCKED', draft.blockers[0] ?? '请到网站核对业务依据。');
    }
    return draft;
  });
}

export function requestBrainApproval(input: BrainWriteInput, identity: BrainWriteAuthority) {
  return prisma.$transaction(async db => {
    const draft = await checkedDraft(db, input, identity);
    const effect = brainEffect(input);
    if (!effect.approvalSummary) throw new BrainWriteError(409, 'awaiting_human', 'BRAIN_ACTION_NOT_ADMITTED', '请到网站核对原单据并办理。');
    const credential = await currentSigningAuthority(db, input, identity);
    const challenge = await issueBrainApproval(db, input, identity, credential);
    identity.assertCurrent();
    return { ok: true as const, ...challenge, humanSummary: { ...effect.approvalSummary, actionHashShort: draft.actionHash.slice(0, 12), facts: draft.facts } };
  }, TRANSACTION_OPTIONS);
}

type ReceiptRow = { id: string; createdAt: Date; metadata: string | null };
type ReceiptData = BrainEffectSummary & { receiptId: string; newObjectVersion: string };

function receiptEnvelope(input: BrainWriteInput, audit: Pick<ReceiptRow, 'id' | 'createdAt'>, data: ReceiptData, idempotentReplay: boolean) {
  return { ok: true as const, receiptId: data.receiptId, idempotentReplay, riskTier: input.action.riskTier,
    status: 'committed' as const, headline: data.headline, reason: data.reason, nextStep: data.nextStep,
    newObjectVersion: data.newObjectVersion, auditLogId: audit.id, executedAt: audit.createdAt.toISOString() };
}

function assertionFingerprint({ assertion }: BrainWriteInput) {
  return assertion && sha256Hex(JSON.stringify([assertion.challengeId, assertion.credentialId,
    assertion.clientDataJSON, assertion.authenticatorData, assertion.signature]));
}

function idempotencyConflict(): never {
  throw new BrainWriteError(409, 'idempotency_conflict', 'BRAIN_IDEMPOTENCY_CONFLICT', '这一个操作编号已用于其他内容，请核对原回执。');
}

async function readReceipt(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority,
  auditLogId: string, authority: SigningAuthority | null) {
  identity.assertCurrent();
  const record = await db.auditLog.findUnique({ where: { id: auditLogId }, select: { id: true, createdAt: true, metadata: true, action: true } });
  identity.assertCurrent();
  if (!record) return null;
  if (record.action !== AUDIT_ACTION || !record.metadata) return idempotencyConflict();
  const saved = JSON.parse(record.metadata) as Record<string, unknown>;
  if (saved.actorType !== 'harness_brain' || saved.actionHash !== input.actionHash
    || saved.binding !== brainRequestBinding(input, identity)) return idempotencyConflict();
  if (authority) {
    const matched = input.assertion
      ? authority.credentials.find(c => c.credentialId === input.assertion!.credentialId)
      : undefined;
    if (!matched
      || saved.yubikeyCredentialId !== matched.row.id
      || saved.signingAuthorityFingerprint !== signingAuthorityFingerprint(matched, authority.policy)) {
      throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_FORBIDDEN', '原签批使用的 YubiKey 已变更，请到网站核对原回执。');
    }
  }
  if (input.assertion && saved.assertionFingerprint !== assertionFingerprint(input)) {
    throw new BrainWriteError(409, 'version_conflict', 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED', '签批挑战与原回执不一致。');
  }
  // Only a server-generated receipt from this specific action is eligible for replay.
  const { receiptId, newObjectVersion, headline, reason, nextStep } = saved;
  if (typeof receiptId !== 'string' || !/^[0-9a-f-]{36}$/.test(receiptId) || !isHarnessDigest(newObjectVersion)
    || typeof headline !== 'string' || typeof reason !== 'string' || typeof nextStep !== 'string') return idempotencyConflict();
  identity.assertCurrent();
  return receiptEnvelope(input, record, { receiptId, newObjectVersion, headline, reason, nextStep }, true);
}

function mayHaveConcurrentReceipt(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code === 'P1008' || code === 'P2002' || code === 'P2028' || code === 'P2034';
}

export async function commitBrainAction(input: BrainWriteInput, identity: BrainWriteAuthority) {
  const signing = identity.scope === 'harness.brain.write.l3';
  if (signing && !input.assertion) return approvalRequired();
  if (!signing && input.assertion) {
    throw new BrainWriteError(400, 'validation_error', 'INVALID_BRAIN_REQUEST', 'L2 内部准备请求无需提交签批断言。');
  }
  const auditLogId = 'hbrain_' + sha256Hex(JSON.stringify([identity.clientId, input.idempotencyKey]));
  try {
    return await prisma.$transaction(async db => {
      const authority = signing ? await currentSigningAuthority(db, input, identity) : null;
      const existing = await readReceipt(db, input, identity, auditLogId, authority);
      if (existing) return existing;

      const draft = await checkedDraft(db, input, identity);
      const effect = brainEffect(input);
      const approval = authority
        ? await consumeBrainApproval(db, input, identity, authority)
        : null;
      identity.assertCurrent();
      const reviewTaskId = await effect.apply?.(db, input, identity, draft);
      const data = { ...effect.summary, receiptId: randomUUID(), newObjectVersion: draft.objectVersion };
      identity.assertCurrent();
      const audit = await db.auditLog.create({ data: {
        id: auditLogId, actorId: 'harness:' + identity.clientId, action: AUDIT_ACTION,
        resource: 'harness_brain', targetType: input.subjectKind, targetId: input.subjectId, createdAt: new Date(),
        ...(effect.isMemo && { afterData: JSON.stringify(draft.facts) }),
        metadata: JSON.stringify({
          ...data, actorType: 'harness_brain', machineIdentityId: identity.clientId, region: identity.region, riskTier: input.action.riskTier,
          ...(approval && authority && {
            yubikeyCredentialId: approval.credentialReference, assertionFingerprint: assertionFingerprint(input),
            signingAuthorityFingerprint: signingAuthorityFingerprint(approval.credential, authority.policy),
          }),
          ...(reviewTaskId && { reviewTaskId }),
          actionCode: input.action.actionCode, actionHash: input.actionHash, objectVersion: input.objectVersion,
          idempotencyKey: input.idempotencyKey, binding: brainRequestBinding(input, identity),
        }),
      }, select: { id: true, createdAt: true } });
      identity.assertCurrent();
      return receiptEnvelope(input, audit, data, false);
    }, TRANSACTION_OPTIONS);
  } catch (error) {
    if (!mayHaveConcurrentReceipt(error)) throw error;
    // Another process may have won after our snapshot. Recover only the matching receipt.
    const replay = await prisma.$transaction(async db => {
      const credential = signing ? await currentSigningAuthority(db, input, identity) : null;
      return readReceipt(db, input, identity, auditLogId, credential);
    }, TRANSACTION_OPTIONS);
    if (replay) return replay;
    throw new BrainWriteError(409, 'version_conflict', 'BRAIN_WRITE_CONFLICT', '网站正在更新这张单据，请先核对回执，再重试同一操作。');
  }
}
