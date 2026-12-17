import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CROCKFORD_ALPHABET } from './codec';
import type { PriceTraceKeyRing } from './config';

export const GENESIS_PREV_HASH = 'GENESIS_PRICE_TRACE_LEDGER';
export const GENESIS_ANCHOR_PREV_HASH = 'GENESIS_PRICE_TRACE_ANCHOR';

export function generateMasterCode6(): string {
  const bytes = randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += CROCKFORD_ALPHABET[bytes[i] % 32];
  }
  return out;
}

export function hashUserAgent(userAgent: string | null | undefined): string | null {
  const trimmed = userAgent?.trim();
  if (!trimmed) return null;
  return createHash('sha256').update(trimmed).digest('hex');
}

export function computePriceFingerprint(summary: unknown): string | null {
  if (summary === undefined || summary === null) return null;
  const serialized = typeof summary === 'string' ? summary.trim() : JSON.stringify(summary);
  if (!serialized) return null;
  return createHash('sha256').update(serialized).digest('hex');
}

export interface TraceRecordHashInput {
  seq: number;
  masterCode: string;
  userId: string | null;
  userEmailSnapshot: string | null;
  userNameSnapshot: string | null;
  sessionId: string | null;
  organizationId: string | null;
  isFormalMember: boolean;
  routePath: string;
  resourceType: string;
  resourceId: string | null;
  priceFingerprint: string | null;
  ip: string | null;
  userAgentHash: string | null;
  prevHash: string;
  keyVersion: number;
  createdAt: Date | string;
}

export function canonicalTracePayload(entry: TraceRecordHashInput): string {
  const isoCreatedAt =
    entry.createdAt instanceof Date
      ? entry.createdAt.toISOString()
      : new Date(entry.createdAt).toISOString();

  return JSON.stringify([
    entry.seq,
    entry.masterCode,
    entry.userId ?? null,
    entry.userEmailSnapshot ?? null,
    entry.userNameSnapshot ?? null,
    entry.sessionId ?? null,
    entry.organizationId ?? null,
    Boolean(entry.isFormalMember),
    entry.routePath,
    entry.resourceType,
    entry.resourceId ?? null,
    entry.priceFingerprint ?? null,
    entry.ip ?? null,
    entry.userAgentHash ?? null,
    entry.prevHash,
    entry.keyVersion,
    isoCreatedAt,
  ]);
}

export function computeTraceRecordHash(entry: TraceRecordHashInput, key: Buffer): string {
  return createHmac('sha256', key).update(canonicalTracePayload(entry)).digest('hex');
}

export interface AnchorHashInput {
  anchorDate: string;
  fromSeq: number;
  toSeq: number;
  entryCount: number;
  merkleRoot: string;
  prevAnchorHash: string;
  keyVersion: number;
  createdAt: Date | string;
}

export function computeAnchorHash(anchor: AnchorHashInput, key: Buffer): string {
  const isoCreatedAt =
    anchor.createdAt instanceof Date
      ? anchor.createdAt.toISOString()
      : new Date(anchor.createdAt).toISOString();
  const payload = JSON.stringify([
    anchor.anchorDate,
    anchor.fromSeq,
    anchor.toSeq,
    anchor.entryCount,
    anchor.merkleRoot,
    anchor.prevAnchorHash,
    anchor.keyVersion,
    isoCreatedAt,
  ]);
  return createHmac('sha256', key).update(payload).digest('hex');
}

export function hexEqualsConstantTime(leftHex: string, rightHex: string): boolean {
  if (!leftHex || !rightHex || leftHex.length !== rightHex.length) return false;
  const left = Buffer.from(leftHex, 'utf8');
  const right = Buffer.from(rightHex, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface VerifiableTraceEntry extends TraceRecordHashInput {
  recordHash: string;
}

export interface BrokenTraceBlock {
  seq: number;
  reason: string;
}

export interface TraceChainVerificationResult {
  intact: boolean;
  totalChecked: number;
  firstBrokenSeq: number | null;
  brokenEntries: BrokenTraceBlock[];
}

export function verifyTraceChain(
  entries: readonly VerifiableTraceEntry[],
  keyRing: PriceTraceKeyRing,
  options?: { expectedInitialPrevHash?: string; expectedStartSeq?: number },
): TraceChainVerificationResult {
  if (entries.length === 0) {
    return { intact: true, totalChecked: 0, firstBrokenSeq: null, brokenEntries: [] };
  }

  let expectedSeq = options?.expectedStartSeq ?? 1;
  let expectedPrevHash = options?.expectedInitialPrevHash ?? GENESIS_PREV_HASH;
  const brokenEntries: BrokenTraceBlock[] = [];

  for (const entry of entries) {
    const reasons: string[] = [];
    if (entry.seq !== expectedSeq) {
      reasons.push(`seq_mismatch(expected=${expectedSeq},actual=${entry.seq})`);
    }
    if (!hexEqualsConstantTime(entry.prevHash, expectedPrevHash)) {
      reasons.push('prev_hash_mismatch');
    }
    const key = keyRing.keys.get(entry.keyVersion);
    if (!key) {
      reasons.push(`missing_key_version(v${entry.keyVersion})`);
    } else {
      const expectedHash = computeTraceRecordHash(entry, key);
      if (!hexEqualsConstantTime(entry.recordHash, expectedHash)) {
        reasons.push('record_hash_mismatch');
      }
    }

    if (reasons.length > 0) {
      brokenEntries.push({ seq: entry.seq, reason: reasons.join(',') });
    }

    expectedSeq = entry.seq + 1;
    expectedPrevHash = entry.recordHash;
  }

  return {
    intact: brokenEntries.length === 0,
    totalChecked: entries.length,
    firstBrokenSeq: brokenEntries[0]?.seq ?? null,
    brokenEntries,
  };
}

function sha256Pair(left: string, right: string): string {
  return createHash('sha256').update(`${left}:${right}`).digest('hex');
}

export function buildMerkleRoot(hashes: readonly string[]): string {
  if (hashes.length === 0) return '';
  let level = [...hashes];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = i + 1 < level.length ? level[i + 1] : left;
      next.push(sha256Pair(left, right));
    }
    level = next;
  }
  return level[0];
}

export interface MerkleProofStep {
  position: 'left' | 'right';
  hash: string;
}

export function buildMerkleProof(hashes: readonly string[], targetIndex: number): MerkleProofStep[] {
  if (targetIndex < 0 || targetIndex >= hashes.length) {
    throw new Error('MERKLE_PROOF_INDEX_OUT_OF_RANGE');
  }
  const proof: MerkleProofStep[] = [];
  let idx = targetIndex;
  let level = [...hashes];
  while (level.length > 1) {
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1 < level.length ? idx + 1 : idx;
    proof.push({
      position: isRight ? 'left' : 'right',
      hash: level[siblingIdx],
    });
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = i + 1 < level.length ? level[i + 1] : left;
      next.push(sha256Pair(left, right));
    }
    level = next;
    idx = Math.floor(idx / 2);
  }
  return proof;
}

export function verifyMerkleProof(
  leafHash: string,
  proof: readonly MerkleProofStep[],
  expectedRoot: string,
): boolean {
  if (!leafHash || !expectedRoot) return false;
  let current = leafHash;
  for (const step of proof) {
    current =
      step.position === 'left'
        ? sha256Pair(step.hash, current)
        : sha256Pair(current, step.hash);
  }
  return hexEqualsConstantTime(current, expectedRoot);
}
