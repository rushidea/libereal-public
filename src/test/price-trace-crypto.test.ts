// @vitest-environment node

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { PriceTraceKeyRing } from '@/lib/price-trace/config';
import {
  GENESIS_PREV_HASH,
  buildMerkleProof,
  buildMerkleRoot,
  computeTraceRecordHash,
  verifyMerkleProof,
  verifyTraceChain,
  type TraceRecordHashInput,
  type VerifiableTraceEntry,
} from '@/lib/price-trace/crypto';

const TEST_KEY_V1 = Buffer.from('synthetic-hmac-key-v1-for-unit-tests-only', 'utf8');
const TEST_KEY_V2 = Buffer.from('synthetic-hmac-key-v2-for-unit-tests-only', 'utf8');

const KEY_RING: PriceTraceKeyRing = {
  currentVersion: 2,
  keys: new Map([
    [1, TEST_KEY_V1],
    [2, TEST_KEY_V2],
  ]),
};

function buildSignedChain(count: number): VerifiableTraceEntry[] {
  const chain: VerifiableTraceEntry[] = [];
  let prevHash = GENESIS_PREV_HASH;

  for (let seq = 1; seq <= count; seq += 1) {
    const keyVersion = seq <= 2 ? 1 : 2;
    const key = KEY_RING.keys.get(keyVersion)!;
    const base: TraceRecordHashInput = {
      seq,
      masterCode: `9K2M4${'ABCDEFGHJKMNPQRSTVWXYZ'[seq] ?? 'T'}`,
      userId: `user-${seq}`,
      userEmailSnapshot: `member${seq}@example.test`,
      userNameSnapshot: `Member ${seq}`,
      sessionId: `sess-${seq}`,
      organizationId: `org-${seq}`,
      isFormalMember: seq % 2 === 1,
      routePath: `/products/SYN-${seq}`,
      resourceType: 'product',
      resourceId: `SYN-${seq}`,
      priceFingerprint: 'fp-test',
      ip: `192.0.2.${seq}`,
      userAgentHash: 'ua-hash-test',
      prevHash,
      keyVersion,
      createdAt: new Date(Date.UTC(2026, 11, 17, 2, seq, 0, seq * 17)),
    };
    const recordHash = computeTraceRecordHash(base, key);
    chain.push({ ...base, recordHash });
    prevHash = recordHash;
  }

  return chain;
}

describe('price-trace HMAC chain & Merkle proofs', () => {
  it('verifies intact multi-block chain across rotated HMAC key versions', () => {
    const chain = buildSignedChain(4);
    const report = verifyTraceChain(chain, KEY_RING);
    expect(report).toEqual({
      intact: true,
      totalChecked: 4,
      firstBrokenSeq: null,
      brokenEntries: [],
    });
  });

  it('detects single-field tampering on any stored ledger field', () => {
    const chain = buildSignedChain(4);
    chain[2] = { ...chain[2], ip: '198.51.100.99' };

    const report = verifyTraceChain(chain, KEY_RING);
    expect(report.intact).toBe(false);
    expect(report.firstBrokenSeq).toBe(3);
    expect(report.brokenEntries[0]?.reason).toContain('record_hash_mismatch');
  });

  it('detects deletion of a middle block (seq gap + prevHash mismatch)', () => {
    const chain = buildSignedChain(4);
    const withMissingMiddle = [chain[0], chain[2], chain[3]];

    const report = verifyTraceChain(withMissingMiddle, KEY_RING);
    expect(report.intact).toBe(false);
    expect(report.firstBrokenSeq).toBe(3);
    expect(report.brokenEntries[0]?.reason).toContain('seq_mismatch');
    expect(report.brokenEntries[0]?.reason).toContain('prev_hash_mismatch');
  });

  it('reports missing key versions fail-closed', () => {
    const chain = buildSignedChain(3);
    const incompleteRing: PriceTraceKeyRing = {
      currentVersion: 1,
      keys: new Map([[1, TEST_KEY_V1]]),
    };

    const report = verifyTraceChain(chain, incompleteRing);
    expect(report.intact).toBe(false);
    expect(report.firstBrokenSeq).toBe(3);
    expect(report.brokenEntries[0]?.reason).toContain('missing_key_version(v2)');
  });

  it('computes Merkle root and verifies proofs for 1, 2, 3, 5, and 8 leaves', () => {
    for (const count of [1, 2, 3, 5, 8]) {
      const leaves = Array.from({ length: count }, (_, idx) =>
        createHash('sha256').update(`leaf-${count}-${idx}`).digest('hex'),
      );
      const root = buildMerkleRoot(leaves);
      expect(root).toHaveLength(64);

      for (let i = 0; i < count; i += 1) {
        const proof = buildMerkleProof(leaves, i);
        expect(verifyMerkleProof(leaves[i], proof, root)).toBe(true);
        expect(verifyMerkleProof('0'.repeat(64), proof, root)).toBe(false);
        expect(verifyMerkleProof(leaves[i], proof, 'f'.repeat(64))).toBe(false);
        if (proof.length > 0) {
          const corruptedProof = proof.map((step, stepIdx) =>
            stepIdx === 0 ? { ...step, hash: 'a'.repeat(64) } : step,
          );
          expect(verifyMerkleProof(leaves[i], corruptedProof, root)).toBe(false);
        }
      }
    }
  });
});
