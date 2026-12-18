import { Prisma, type PriceTraceAnchor, type PriceTraceEntry, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '@/lib/prisma';
import { isFormalMemberUser } from '@/lib/product-pricing';
import {
  CROCKFORD_ALPHABET,
  classifyPriceTraceRoute,
  decodeCardCode8,
  encodeCardCode8FromSalt,
  isValidMasterCode6,
  matchFuzzyCandidates,
  normalizeCrockfordInput,
} from './codec';
import {
  getPriceTraceAnchorMode,
  getPriceTraceBlueDeltaB,
  getPriceTraceLatticeConfig,
  getPriceTraceReuseWindowMs,
  isPriceTraceEnabled,
  loadPriceTraceKeyRing,
  shouldIncludeAdminPriceTrace,
  type PriceTraceLatticeConfig,
} from './config';
import {
  buildMerkleProof,
  buildMerkleRoot,
  computeAnchorHash,
  computePriceFingerprint,
  computeTraceRecordHash,
  GENESIS_ANCHOR_PREV_HASH,
  GENESIS_PREV_HASH,
  generateMasterCode6,
  hashUserAgent,
  hexEqualsConstantTime,
  verifyMerkleProof,
  verifyTraceChain,
  type MerkleProofStep,
  type TraceChainVerificationResult,
} from './crypto';

export interface PriceTraceServiceDeps {
  prisma?: PrismaClient;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

export interface IssuePriceTraceInput {
  pathname: string;
  user: {
    id: string;
    email?: string | null;
    name?: string | null;
    sessionId?: string | null;
  } | null;
  ip?: string | null;
  userAgent?: string | null;
  priceSummary?: unknown;
}

export interface IssuePriceTraceResult {
  enabled: boolean;
  masterCode?: string;
  blueDeltaB?: number;
  lattice?: PriceTraceLatticeConfig;
  seq?: number;
  reused?: boolean;
  expiresAt?: string;
  resourceType?: string;
  resourceId?: string | null;
}

const MAX_ISSUE_RETRIES = 5;

function getDeps(deps?: PriceTraceServiceDeps) {
  return {
    db: deps?.prisma ?? defaultPrisma,
    env: deps?.env ?? process.env,
    now: deps?.now ? deps.now() : new Date(),
  };
}

/** Format a Date as YYYY-MM-DD in Asia/Shanghai (UTC+8). */
export function formatUtc8Date(date: Date): string {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** End of the UTC+8 date (`YYYY-MM-DD 23:59:59.999+08:00`) as a UTC Date. */
function utc8DateEnd(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999+08:00`);
}

export async function issuePriceTrace(
  input: IssuePriceTraceInput,
  deps?: PriceTraceServiceDeps,
): Promise<IssuePriceTraceResult> {
  const { db, env, now } = getDeps(deps);
  if (!isPriceTraceEnabled(env)) {
    return { enabled: false };
  }

  // Anonymous visitors cannot see member prices; zero watermark, zero DB write.
  if (!input.user?.id) {
    return { enabled: false };
  }

  const route = classifyPriceTraceRoute(input.pathname, {
    includeAdmin: shouldIncludeAdminPriceTrace(env),
  });
  if (!route) {
    return { enabled: false };
  }

  const keyRing = loadPriceTraceKeyRing(env);
  if (!keyRing) {
    return { enabled: false };
  }
  const activeKey = keyRing.keys.get(keyRing.currentVersion);
  if (!activeKey) {
    return { enabled: false };
  }

  const blueDeltaB = getPriceTraceBlueDeltaB(env);
  const lattice = getPriceTraceLatticeConfig(env);
  const userRecord = await db.user.findUnique({
    where: { id: input.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      approvalStatus: true,
      isNewUser: true,
      isFrozen: true,
      isBlacklisted: true,
      organizationMemberships: {
        where: { status: 'active' },
        select: { organizationId: true },
        orderBy: { createdAt: 'asc' },
        take: 1,
      },
      ownedOrganizations: {
        where: { status: 'active' },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: 1,
      },
    },
  });
  if (!userRecord) {
    return { enabled: false };
  }

  const isFormalMember = isFormalMemberUser(userRecord);
  const sessionId = input.user.sessionId?.trim() || null;
  const organizationId =
    userRecord.organizationMemberships[0]?.organizationId ??
    userRecord.ownedOrganizations[0]?.id ??
    null;

  const existing = await db.priceTraceEntry.findFirst({
    where: {
      userId: userRecord.id,
      sessionId,
      isFormalMember,
      resourceType: route.resourceType,
      resourceId: route.resourceId,
      expiresAt: { gt: now },
    },
    orderBy: { seq: 'desc' },
    select: {
      seq: true,
      masterCode: true,
      expiresAt: true,
    },
  });

  if (existing) {
    return {
      enabled: true,
      masterCode: existing.masterCode,
      blueDeltaB,
      lattice,
      seq: existing.seq,
      reused: true,
      expiresAt: existing.expiresAt.toISOString(),
      resourceType: route.resourceType,
      resourceId: route.resourceId,
    };
  }

  const expiresAt = new Date(now.getTime() + getPriceTraceReuseWindowMs(env));
  const cleanRoutePath = input.pathname.split('?')[0].slice(0, 240) || '/';
  const priceFingerprint = computePriceFingerprint(input.priceSummary);
  const uaHash = hashUserAgent(input.userAgent);
  const cleanIp = input.ip?.trim().slice(0, 128) || null;
  const emailSnapshot = userRecord.email || input.user.email || null;
  const nameSnapshot = userRecord.name || input.user.name || null;

  for (let attempt = 0; attempt < MAX_ISSUE_RETRIES; attempt += 1) {
    try {
      const created = await db.$transaction(async (tx) => {
        const last = await tx.priceTraceEntry.findFirst({
          orderBy: { seq: 'desc' },
          select: { seq: true, recordHash: true },
        });
        const seq = (last?.seq ?? 0) + 1;
        const prevHash = last?.recordHash ?? GENESIS_PREV_HASH;
        const masterCode = generateMasterCode6();
        const recordHash = computeTraceRecordHash(
          {
            seq,
            masterCode,
            userId: userRecord.id,
            userEmailSnapshot: emailSnapshot,
            userNameSnapshot: nameSnapshot,
            sessionId,
            organizationId,
            isFormalMember,
            routePath: cleanRoutePath,
            resourceType: route.resourceType,
            resourceId: route.resourceId,
            priceFingerprint,
            ip: cleanIp,
            userAgentHash: uaHash,
            prevHash,
            keyVersion: keyRing.currentVersion,
            createdAt: now,
          },
          activeKey,
        );

        return tx.priceTraceEntry.create({
          data: {
            seq,
            masterCode,
            userId: userRecord.id,
            userEmailSnapshot: emailSnapshot,
            userNameSnapshot: nameSnapshot,
            sessionId,
            organizationId,
            isFormalMember,
            routePath: cleanRoutePath,
            resourceType: route.resourceType,
            resourceId: route.resourceId,
            priceFingerprint,
            ip: cleanIp,
            userAgentHash: uaHash,
            prevHash,
            recordHash,
            keyVersion: keyRing.currentVersion,
            expiresAt,
            createdAt: now,
          },
          select: {
            seq: true,
            masterCode: true,
            expiresAt: true,
          },
        });
      });

      return {
        enabled: true,
        masterCode: created.masterCode,
        blueDeltaB,
        lattice,
        seq: created.seq,
        reused: false,
        expiresAt: created.expiresAt.toISOString(),
        resourceType: route.resourceType,
        resourceId: route.resourceId,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        attempt < MAX_ISSUE_RETRIES - 1
      ) {
        continue;
      }
      throw error;
    }
  }

  throw new Error('PRICE_TRACE_ISSUE_CONFLICT');
}

export interface LookupTraceMatch {
  matchedCode8: string;
  matchedSalt: string;
  distance: number;
  entry: {
    id: string;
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
    prevHash: string;
    recordHash: string;
    keyVersion: number;
    createdAt: string;
    expiresAt: string;
  };
  currentUser: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
    institution: string | null;
    tier: string;
    approvalStatus: string;
    isFrozen: boolean;
    isBlacklisted: boolean;
  } | null;
  blockValid: boolean;
  blockErrors: string[];
  merkleEvidence: {
    anchorDate: string;
    merkleRoot: string;
    anchorHash: string;
    externalProofType: string;
    proof: MerkleProofStep[];
    proofValid: boolean;
  } | null;
}

export interface LookupTraceResponse {
  mode: 'exact' | 'crc_fallback' | 'fuzzy' | 'invalid';
  normalizedQuery: string;
  validCrc: boolean | null;
  keyRingConfigured: boolean;
  matches: LookupTraceMatch[];
}

async function verifySingleEntryWithPrev(
  db: PrismaClient,
  entry: PriceTraceEntry,
  keyRing: ReturnType<typeof loadPriceTraceKeyRing>,
): Promise<{ valid: boolean; errors: string[] }> {
  const errors: string[] = [];
  if (!keyRing) {
    return { valid: false, errors: ['hmac_key_ring_unconfigured'] };
  }
  const key = keyRing.keys.get(entry.keyVersion);
  if (!key) {
    errors.push(`missing_key_version(v${entry.keyVersion})`);
  } else {
    const recomputed = computeTraceRecordHash(entry, key);
    if (!hexEqualsConstantTime(entry.recordHash, recomputed)) {
      errors.push('record_hash_mismatch');
    }
  }

  if (entry.seq === 1) {
    if (!hexEqualsConstantTime(entry.prevHash, GENESIS_PREV_HASH)) {
      errors.push('prev_hash_mismatch_genesis');
    }
  } else {
    const prev = await db.priceTraceEntry.findUnique({
      where: { seq: entry.seq - 1 },
      select: { recordHash: true },
    });
    if (!prev) {
      errors.push(`missing_previous_block(seq=${entry.seq - 1})`);
    } else if (!hexEqualsConstantTime(entry.prevHash, prev.recordHash)) {
      errors.push('prev_hash_mismatch');
    }
  }

  return { valid: errors.length === 0, errors };
}

export async function lookupPriceTrace(
  query: string,
  deps?: PriceTraceServiceDeps,
): Promise<LookupTraceResponse> {
  const { db, env } = getDeps(deps);
  const keyRing = loadPriceTraceKeyRing(env);
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      mode: 'invalid',
      normalizedQuery: '',
      validCrc: null,
      keyRingConfigured: Boolean(keyRing),
      matches: [],
    };
  }

  const normalized = normalizeCrockfordInput(trimmed);
  let matched: ReturnType<typeof matchFuzzyCandidates<PriceTraceEntry>> | null = null;

  if (isValidMasterCode6(normalized)) {
    const directRow = await db.priceTraceEntry.findUnique({
      where: { masterCode: normalized },
    });
    if (directRow) {
      const saltChar = CROCKFORD_ALPHABET[0];
      matched = {
        mode: 'exact',
        normalized,
        validCrc: null,
        candidates: [
          {
            entry: directRow,
            matchedCode8: encodeCardCode8FromSalt(directRow.masterCode, saltChar),
            matchedSalt: saltChar,
            distance: 0,
          },
        ],
      };
    }
  }

  if (!matched) {
    // First try exact O(1) decode path without scanning ledger
    const fastCheck = matchFuzzyCandidates(trimmed, []);
    let candidatePool: PriceTraceEntry[] = [];
    if (fastCheck.mode === 'exact') {
      const decoded = decodeCardCode8(trimmed);
      if (decoded) {
        const exactRow = await db.priceTraceEntry.findUnique({
          where: { masterCode: decoded.master6 },
        });
        if (exactRow) candidatePool = [exactRow];
      }
    } else {
      candidatePool = await db.priceTraceEntry.findMany({
        orderBy: { seq: 'desc' },
        take: 5000,
      });
    }

    matched = matchFuzzyCandidates(trimmed, candidatePool, 20);
  }

  if (matched.candidates.length === 0) {
    return {
      mode: matched.mode,
      normalizedQuery: matched.normalized,
      validCrc: matched.validCrc,
      keyRingConfigured: Boolean(keyRing),
      matches: [],
    };
  }

  const matches = await hydrateMatchedEntries(db, matched.candidates, keyRing);

  return {
    mode: matched.mode,
    normalizedQuery: matched.normalized,
    validCrc: matched.validCrc,
    keyRingConfigured: Boolean(keyRing),
    matches,
  };
}

interface LookupCandidateEntry {
  entry: PriceTraceEntry;
  matchedCode8: string;
  matchedSalt: string;
  distance: number;
}

async function hydrateMatchedEntries(
  db: PrismaClient,
  candidates: ReadonlyArray<LookupCandidateEntry>,
  keyRing: ReturnType<typeof loadPriceTraceKeyRing>,
): Promise<LookupTraceMatch[]> {
  if (candidates.length === 0) return [];

  const userIds = Array.from(
    new Set(candidates.map((c) => c.entry.userId).filter((v): v is string => Boolean(v))),
  );
  const anchorIds = Array.from(
    new Set(candidates.map((c) => c.entry.anchorId).filter((v): v is string => Boolean(v))),
  );

  const [users, anchors] = await Promise.all([
    userIds.length > 0
      ? db.user.findMany({
          where: { id: { in: userIds } },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            institution: true,
            tier: true,
            approvalStatus: true,
            isFrozen: true,
            isBlacklisted: true,
          },
        })
      : Promise.resolve([]),
    anchorIds.length > 0
      ? db.priceTraceAnchor.findMany({
          where: { id: { in: anchorIds } },
        })
      : Promise.resolve([]),
  ]);

  const userMap = new Map(users.map((u) => [u.id, u]));
  const anchorMap = new Map(anchors.map((a) => [a.id, a]));
  const anchorHashesCache = new Map<string, string[]>();

  const matches: LookupTraceMatch[] = [];
  for (const item of candidates) {
    const entry = item.entry;
    const verification = await verifySingleEntryWithPrev(db, entry, keyRing);

    let merkleEvidence: LookupTraceMatch['merkleEvidence'] = null;
    if (entry.anchorId && anchorMap.has(entry.anchorId)) {
      const anchor = anchorMap.get(entry.anchorId)!;
      let hashes = anchorHashesCache.get(anchor.id);
      if (!hashes) {
        const anchorEntries = await db.priceTraceEntry.findMany({
          where: { anchorId: anchor.id },
          orderBy: { seq: 'asc' },
          select: { recordHash: true },
        });
        hashes = anchorEntries.map((row) => row.recordHash);
        anchorHashesCache.set(anchor.id, hashes);
      }
      const targetIndex = hashes.indexOf(entry.recordHash);
      if (targetIndex >= 0) {
        const proof = buildMerkleProof(hashes, targetIndex);
        const proofValid = verifyMerkleProof(entry.recordHash, proof, anchor.merkleRoot);
        merkleEvidence = {
          anchorDate: anchor.anchorDate,
          merkleRoot: anchor.merkleRoot,
          anchorHash: anchor.anchorHash,
          externalProofType: anchor.externalProofType,
          proof,
          proofValid,
        };
      }
    }

    matches.push({
      matchedCode8: item.matchedCode8,
      matchedSalt: item.matchedSalt,
      distance: item.distance,
      entry: {
        id: entry.id,
        seq: entry.seq,
        masterCode: entry.masterCode,
        userId: entry.userId,
        userEmailSnapshot: entry.userEmailSnapshot,
        userNameSnapshot: entry.userNameSnapshot,
        sessionId: entry.sessionId,
        organizationId: entry.organizationId,
        isFormalMember: entry.isFormalMember,
        routePath: entry.routePath,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        priceFingerprint: entry.priceFingerprint,
        ip: entry.ip,
        prevHash: entry.prevHash,
        recordHash: entry.recordHash,
        keyVersion: entry.keyVersion,
        createdAt: entry.createdAt.toISOString(),
        expiresAt: entry.expiresAt.toISOString(),
      },
      currentUser: entry.userId ? userMap.get(entry.userId) ?? null : null,
      blockValid: verification.valid,
      blockErrors: verification.errors,
      merkleEvidence,
    });
  }

  return matches;
}

export interface BatchLookupTraceResponse {
  queriedCodes: string[];
  keyRingConfigured: boolean;
  matches: LookupTraceMatch[];
}

export async function batchLookupPriceTrace(
  rawCodes: readonly string[],
  deps?: PriceTraceServiceDeps,
): Promise<BatchLookupTraceResponse> {
  const { db, env } = getDeps(deps);
  const keyRing = loadPriceTraceKeyRing(env);

  const queriedCodes: string[] = [];
  const seenNormalized = new Set<string>();
  const targetByMaster = new Map<
    string,
    { masterCode: string; matchedCode8: string; matchedSalt: string }
  >();

  for (const raw of rawCodes) {
    if (queriedCodes.length >= 20) break;
    const normalized = normalizeCrockfordInput(raw);
    if (!normalized || seenNormalized.has(normalized)) continue;
    seenNormalized.add(normalized);
    queriedCodes.push(normalized);

    if (isValidMasterCode6(normalized)) {
      if (!targetByMaster.has(normalized)) {
        const matchedSalt = CROCKFORD_ALPHABET[0];
        targetByMaster.set(normalized, {
          masterCode: normalized,
          matchedCode8: encodeCardCode8FromSalt(normalized, matchedSalt),
          matchedSalt,
        });
      }
      continue;
    }

    if (normalized.length === 8) {
      const decoded = decodeCardCode8(normalized);
      if (decoded?.validCrc && !targetByMaster.has(decoded.master6)) {
        targetByMaster.set(decoded.master6, {
          masterCode: decoded.master6,
          matchedCode8: normalized,
          matchedSalt: decoded.saltChar,
        });
      }
    }
  }

  const masterCodes = Array.from(targetByMaster.keys());
  if (masterCodes.length === 0) {
    return {
      queriedCodes,
      keyRingConfigured: Boolean(keyRing),
      matches: [],
    };
  }

  const rows = await db.priceTraceEntry.findMany({
    where: { masterCode: { in: masterCodes } },
    orderBy: { seq: 'desc' },
  });
  const rowByMaster = new Map(rows.map((row) => [row.masterCode, row]));

  const candidates: LookupCandidateEntry[] = [];
  for (const target of targetByMaster.values()) {
    const entry = rowByMaster.get(target.masterCode);
    if (!entry) continue;
    candidates.push({
      entry,
      matchedCode8: target.matchedCode8,
      matchedSalt: target.matchedSalt,
      distance: 0,
    });
  }

  const matches = await hydrateMatchedEntries(db, candidates, keyRing);
  return {
    queriedCodes,
    keyRingConfigured: Boolean(keyRing),
    matches,
  };
}

export interface LedgerIntegrityReport {
  intact: boolean;
  keyRingConfigured: boolean;
  chain: TraceChainVerificationResult;
  anchorsChecked: number;
  brokenAnchors: Array<{ anchorDate: string; reason: string }>;
  latestSeq: number;
  unanchoredCount: number;
}

export async function verifyLedgerIntegrity(
  options?: { limit?: number },
  deps?: PriceTraceServiceDeps,
): Promise<LedgerIntegrityReport> {
  const { db, env } = getDeps(deps);
  const keyRing = loadPriceTraceKeyRing(env);
  if (!keyRing) {
    const count = await db.priceTraceEntry.count();
    return {
      intact: false,
      keyRingConfigured: false,
      chain: { intact: false, totalChecked: 0, firstBrokenSeq: count > 0 ? 1 : null, brokenEntries: [] },
      anchorsChecked: 0,
      brokenAnchors: [],
      latestSeq: count,
      unanchoredCount: 0,
    };
  }

  const batchSize = Math.min(5000, Math.max(100, options?.limit ?? 2000));
  let expectedSeq = 1;
  let expectedPrevHash = GENESIS_PREV_HASH;
  let totalChecked = 0;
  let latestSeq = 0;
  const brokenEntries: TraceChainVerificationResult['brokenEntries'] = [];

  while (true) {
    const batch = await db.priceTraceEntry.findMany({
      where: { seq: { gte: expectedSeq } },
      orderBy: { seq: 'asc' },
      take: batchSize,
    });
    if (batch.length === 0) break;
    const batchResult = verifyTraceChain(batch, keyRing, {
      expectedStartSeq: expectedSeq,
      expectedInitialPrevHash: expectedPrevHash,
    });
    totalChecked += batchResult.totalChecked;
    brokenEntries.push(...batchResult.brokenEntries);
    const last = batch[batch.length - 1];
    latestSeq = last.seq;
    expectedSeq = last.seq + 1;
    expectedPrevHash = last.recordHash;
    if (batch.length < batchSize) break;
  }

  const chain: TraceChainVerificationResult = {
    intact: brokenEntries.length === 0,
    totalChecked,
    firstBrokenSeq: brokenEntries[0]?.seq ?? null,
    brokenEntries,
  };
  const anchors = await db.priceTraceAnchor.findMany({
    orderBy: { fromSeq: 'asc' },
  });

  const brokenAnchors: Array<{ anchorDate: string; reason: string }> = [];
  let expectedPrevAnchor = GENESIS_ANCHOR_PREV_HASH;
  let expectedFromSeq = 1;

  for (const anchor of anchors) {
    const reasons: string[] = [];
    if (anchor.fromSeq !== expectedFromSeq) {
      reasons.push(`fromSeq_mismatch(expected=${expectedFromSeq},actual=${anchor.fromSeq})`);
    }
    if (!hexEqualsConstantTime(anchor.prevAnchorHash, expectedPrevAnchor)) {
      reasons.push('prev_anchor_hash_mismatch');
    }
    const key = keyRing.keys.get(anchor.keyVersion);
    if (!key) {
      reasons.push(`missing_key_version(v${anchor.keyVersion})`);
    } else {
      const expectedHash = computeAnchorHash(anchor, key);
      if (!hexEqualsConstantTime(anchor.anchorHash, expectedHash)) {
        reasons.push('anchor_hash_mismatch');
      }
    }

    const anchorEntries = await db.priceTraceEntry.findMany({
      where: { seq: { gte: anchor.fromSeq, lte: anchor.toSeq } },
      orderBy: { seq: 'asc' },
      select: { recordHash: true, anchorId: true },
    });
    if (anchorEntries.length !== anchor.entryCount) {
      reasons.push(`entry_count_mismatch(expected=${anchor.entryCount},actual=${anchorEntries.length})`);
    } else {
      const recomputedRoot = buildMerkleRoot(anchorEntries.map((row) => row.recordHash));
      if (!hexEqualsConstantTime(recomputedRoot, anchor.merkleRoot)) {
        reasons.push('merkle_root_mismatch');
      }
      if (anchorEntries.some((row) => row.anchorId !== anchor.id)) {
        reasons.push('entry_anchor_binding_mismatch');
      }
    }

    if (reasons.length > 0) {
      brokenAnchors.push({ anchorDate: anchor.anchorDate, reason: reasons.join(',') });
    }
    expectedFromSeq = anchor.toSeq + 1;
    expectedPrevAnchor = anchor.anchorHash;
  }

  const unanchoredCount = await db.priceTraceEntry.count({
    where: { anchorId: null },
  });

  return {
    intact: chain.intact && brokenAnchors.length === 0,
    keyRingConfigured: true,
    chain,
    anchorsChecked: anchors.length,
    brokenAnchors,
    latestSeq,
    unanchoredCount,
  };
}

export interface SealAnchorResult {
  sealed: boolean;
  reason?: 'disabled' | 'no_key_ring' | 'already_sealed' | 'no_entries';
  anchor?: PriceTraceAnchor;
}

export async function sealDailyPriceTraceAnchor(
  targetDate?: string,
  deps?: PriceTraceServiceDeps,
): Promise<SealAnchorResult> {
  const { db, env, now } = getDeps(deps);
  if (!isPriceTraceEnabled(env)) {
    return { sealed: false, reason: 'disabled' };
  }
  const keyRing = loadPriceTraceKeyRing(env);
  const activeKey = keyRing?.keys.get(keyRing.currentVersion);
  if (!keyRing || !activeKey) {
    return { sealed: false, reason: 'no_key_ring' };
  }

  const anchorDate = targetDate?.trim() || formatUtc8Date(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorDate)) {
    throw new Error('INVALID_ANCHOR_DATE');
  }
  const cutoff = utc8DateEnd(anchorDate);
  const externalProofType = getPriceTraceAnchorMode(env);

  return db.$transaction(async (tx) => {
    const existing = await tx.priceTraceAnchor.findUnique({
      where: { anchorDate },
    });
    if (existing) {
      return { sealed: false, reason: 'already_sealed', anchor: existing };
    }

    const lastAnchor = await tx.priceTraceAnchor.findFirst({
      orderBy: { toSeq: 'desc' },
    });
    const minSeq = (lastAnchor?.toSeq ?? 0) + 1;
    const prevAnchorHash = lastAnchor?.anchorHash ?? GENESIS_ANCHOR_PREV_HASH;

    const entries = await tx.priceTraceEntry.findMany({
      where: {
        seq: { gte: minSeq },
        anchorId: null,
        createdAt: { lte: cutoff },
      },
      orderBy: { seq: 'asc' },
    });
    if (entries.length === 0) {
      return { sealed: false, reason: 'no_entries' };
    }

    // Verify contiguity before sealing
    let expectedSeq = minSeq;
    for (const entry of entries) {
      if (entry.seq !== expectedSeq) {
        throw new Error(`NON_CONTIGUOUS_TRACE_SEQ(expected=${expectedSeq},actual=${entry.seq})`);
      }
      expectedSeq += 1;
    }

    const fromSeq = entries[0].seq;
    const toSeq = entries[entries.length - 1].seq;
    const merkleRoot = buildMerkleRoot(entries.map((entry) => entry.recordHash));
    const anchorHash = computeAnchorHash(
      {
        anchorDate,
        fromSeq,
        toSeq,
        entryCount: entries.length,
        merkleRoot,
        prevAnchorHash,
        keyVersion: keyRing.currentVersion,
        createdAt: now,
      },
      activeKey,
    );

    const anchor = await tx.priceTraceAnchor.create({
      data: {
        anchorDate,
        fromSeq,
        toSeq,
        entryCount: entries.length,
        merkleRoot,
        prevAnchorHash,
        anchorHash,
        keyVersion: keyRing.currentVersion,
        externalProofType,
        status: 'sealed',
        createdAt: now,
      },
    });

    await tx.priceTraceEntry.updateMany({
      where: {
        id: { in: entries.map((entry) => entry.id) },
        anchorId: null,
      },
      data: { anchorId: anchor.id },
    });

    return { sealed: true, anchor };
  });
}
