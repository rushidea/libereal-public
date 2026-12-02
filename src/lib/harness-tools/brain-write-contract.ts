import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import type { BrainDraftAction } from './brain-actions';
import { findUntrustedAuthField, isCanonicalBase64url, isHarnessDigest, sha256Hex,
  type BrainApprovalPolicy, type BrainWriteScope, type HarnessErrorClass, type MonitorRegion } from './auth';
import { parseBrainDraftInput, type BrainDraftInput } from './brain-drafts';
import { objectFields } from './monitor-workspace-authorization';

type Assertion = {
  challengeId: string;
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
};

export type BrainWriteInput = BrainDraftInput & {
  draftId: string;
  objectVersion: string;
  actionHash: string;
  idempotencyKey: string;
  assertion?: Assertion;
};
export type BrainWriteAuthority = {
  clientId: string;
  region: MonitorRegion;
  scope: BrainWriteScope;
  approval?: BrainApprovalPolicy;
  assertCurrent: () => void;
};

export class BrainWriteError extends Error {
  constructor(readonly status: number, readonly kind: HarnessErrorClass, readonly code: string, message: string) {
    super(message);
  }
}

export function invalidBrainWrite(): never {
  throw new BrainWriteError(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '写入请求字段或格式无效');
}

function parseAssertion(value: unknown): Assertion {
  const fields = ['challengeId', 'credentialId', 'clientDataJSON', 'authenticatorData', 'signature'];
  if (!objectFields(value, fields)) return invalidBrainWrite();
  const { challengeId, credentialId, clientDataJSON, authenticatorData, signature } = value;
  if (!isCanonicalBase64url(challengeId, 43, 43) || !isCanonicalBase64url(credentialId, 2, 1366)
    || !isCanonicalBase64url(clientDataJSON, 4, 2732) || !isCanonicalBase64url(authenticatorData, 50, 2732)
    || !isCanonicalBase64url(signature, 2, 256)) return invalidBrainWrite();
  return { challengeId, credentialId, clientDataJSON, authenticatorData, signature };
}

export function parseBrainWriteInput(raw: unknown, challenge: boolean): BrainWriteInput {
  const required = ['subjectKind', 'subjectId', 'domain', 'actionCode', 'draftId', 'objectVersion', 'actionHash', 'idempotencyKey'];
  const optional = ['afterSaleCaseId', 'params'];
  if (!challenge) optional.push('yubikeyAttestation');
  if (!objectFields(raw, required, optional) || findUntrustedAuthField(raw)) return invalidBrainWrite();
  const { draftId, objectVersion, actionHash, idempotencyKey, yubikeyAttestation, ...draft } = raw;
  if (!isHarnessDigest(draftId) || !isHarnessDigest(objectVersion) || !isHarnessDigest(actionHash)
    || !isHarnessDigest(idempotencyKey)) return invalidBrainWrite();
  return { ...parseBrainDraftInput(draft), draftId, objectVersion, actionHash, idempotencyKey,
    ...(yubikeyAttestation === undefined ? {} : { assertion: parseAssertion(yubikeyAttestation) }) };
}

export function brainWriteScope(action: BrainDraftAction): BrainWriteScope {
  return action.riskTier === 'L3_HUMAN_APPROVAL' ? 'harness.brain.write.l3' : 'harness.brain.write.l2';
}

export function brainRequestBinding(input: BrainWriteInput, identity: BrainWriteAuthority) {
  return sha256Hex(JSON.stringify([identity.clientId, identity.region, identity.scope, input.subjectKind, input.subjectId,
    input.action.domain, input.action.actionCode, input.afterSaleCaseId ?? null, input.draftId,
    input.objectVersion, input.actionHash, input.idempotencyKey, pricingContentHash(input.params)]));
}
