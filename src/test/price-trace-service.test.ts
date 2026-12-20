// @vitest-environment node

import Database from 'better-sqlite3';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '@prisma/client';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deriveCardCode8 } from '@/lib/price-trace/codec';
import {
  batchLookupPriceTrace,
  formatUtc8Date,
  issuePriceTrace,
  lookupPriceTrace,
  sealDailyPriceTraceAnchor,
  verifyLedgerIntegrity,
} from '@/lib/price-trace/service';

const MIGRATION_SQL = readFileSync(
  resolve(process.cwd(), 'prisma/migrations/20261217000000_add_price_trace_ledger/migration.sql'),
  'utf8',
);

const ENABLED_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  PRICE_TRACE_ENABLED: 'true',
  PRICE_TRACE_INCLUDE_ADMIN: 'false',
  PRICE_TRACE_REUSE_WINDOW_MINUTES: '60',
  PRICE_TRACE_BLUE_DELTA_B: '8',
  PRICE_TRACE_ANCHOR_MODE: 'local',
  PRICE_TRACE_HMAC_KEY_CURRENT: '1',
  PRICE_TRACE_HMAC_KEY_V1: 'synthetic-service-test-hmac-secret-key-0001',
};

let tempDir = '';
let dbPath = '';
let rawDb: Database.Database;
let testPrisma: PrismaClient;

describe('price-trace DB service & hash-chain ledger integration', () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'price-trace-service-test-'));
    dbPath = join(tempDir, 'price-trace-test.db');
    rawDb = new Database(dbPath);
    rawDb.pragma('foreign_keys = ON');

    rawDb.exec(`
      CREATE TABLE "User" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "name" TEXT,
        "email" TEXT NOT NULL UNIQUE,
        "phone" TEXT,
        "institution" TEXT,
        "tier" TEXT NOT NULL DEFAULT 'standard',
        "approvalStatus" TEXT NOT NULL DEFAULT 'approved',
        "isNewUser" BOOLEAN NOT NULL DEFAULT 1,
        "isFrozen" BOOLEAN NOT NULL DEFAULT 0,
        "isBlacklisted" BOOLEAN NOT NULL DEFAULT 0,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE "organizations" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "name" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'active',
        "owner_user_id" TEXT NOT NULL,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE "organization_members" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "organization_id" TEXT NOT NULL,
        "user_id" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'active',
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE "SecurityEvent" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT,
        "eventType" TEXT NOT NULL,
        "ip" TEXT,
        "userAgent" TEXT,
        "metadata" TEXT,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    rawDb.exec(MIGRATION_SQL);

    rawDb.prepare(`
      INSERT INTO "User" ("id", "name", "email", "phone", "institution", "tier", "approvalStatus", "isNewUser", "isFrozen", "isBlacklisted", "createdAt", "updatedAt")
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'syn-user-1',
      'Dr. Test Synthetic',
      'synthetic-member@example.test',
      '13800000001',
      'Synthetic Research Lab',
      'gold',
      'approved',
      0,
      0,
      0,
      '2026-12-17T00:00:00.000Z',
      '2026-12-17T00:00:00.000Z',
    );
    rawDb.prepare(`
      INSERT INTO "organizations" ("id", "name", "status", "owner_user_id", "created_at", "updated_at")
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('syn-org-1', 'Synthetic Org', 'active', 'syn-user-1', '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z');

    const adapter = new PrismaBetterSqlite3({ url: `file:${dbPath}` });
    testPrisma = new PrismaClient({ adapter });
  });

  beforeEach(() => {
    rawDb.exec('DELETE FROM "PriceTraceEntry"; DELETE FROM "PriceTraceAnchor";');
  });

  afterAll(async () => {
    await testPrisma?.$disconnect();
    rawDb?.close();
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('writes zero rows when disabled, anonymous, or missing HMAC keys (fail-closed)', async () => {
    const fixedNow = () => new Date('2026-12-17T02:15:30.456Z');
    const authUser = {
      id: 'syn-user-1',
      email: 'synthetic-member@example.test',
      name: 'Dr. Test Synthetic',
      sessionId: 'sess-alpha',
    };

    const disabledRes = await issuePriceTrace(
      { pathname: '/products/SKU-001', user: authUser, ip: '192.0.2.10' },
      { prisma: testPrisma, env: { ...ENABLED_ENV, PRICE_TRACE_ENABLED: 'false' }, now: fixedNow },
    );
    expect(disabledRes).toEqual({ enabled: false });

    const anonRes = await issuePriceTrace(
      { pathname: '/products/SKU-001', user: null, ip: '192.0.2.10' },
      { prisma: testPrisma, env: ENABLED_ENV, now: fixedNow },
    );
    expect(anonRes).toEqual({ enabled: false });

    const envNoKey = { ...ENABLED_ENV };
    delete envNoKey.PRICE_TRACE_HMAC_KEY_V1;
    const noKeyRes = await issuePriceTrace(
      { pathname: '/products/SKU-001', user: authUser, ip: '192.0.2.10' },
      { prisma: testPrisma, env: envNoKey, now: fixedNow },
    );
    expect(noKeyRes).toEqual({ enabled: false });

    const nonPriceRes = await issuePriceTrace(
      { pathname: '/protocols', user: authUser, ip: '192.0.2.10' },
      { prisma: testPrisma, env: ENABLED_ENV, now: fixedNow },
    );
    expect(nonPriceRes).toEqual({ enabled: false });

    expect(await testPrisma.priceTraceEntry.count()).toBe(0);
  });

  it('issues chained blocks, reuses within 60m window, and preserves millisecond SQLite round-trip integrity', async () => {
    let clock = new Date('2026-12-17T02:15:30.456Z');
    const user = {
      id: 'syn-user-1',
      email: 'synthetic-member@example.test',
      name: 'Dr. Test Synthetic',
      sessionId: 'sess-alpha',
    };

    const first = await issuePriceTrace(
      { pathname: '/products/SKU-001', user, ip: '192.0.2.11', userAgent: 'SynBrowser/1.0' },
      { prisma: testPrisma, env: ENABLED_ENV, now: () => clock },
    );
    expect(first.enabled).toBe(true);
    expect(first.seq).toBe(1);
    expect(first.reused).toBe(false);
    expect(first.masterCode).toHaveLength(6);

    // Same user/session/resource within 60 minutes -> reuses seq 1
    clock = new Date('2026-12-17T02:45:30.789Z');
    const reused = await issuePriceTrace(
      { pathname: '/products/SKU-001', user, ip: '192.0.2.11', userAgent: 'SynBrowser/1.0' },
      { prisma: testPrisma, env: ENABLED_ENV, now: () => clock },
    );
    expect(reused.enabled).toBe(true);
    expect(reused.seq).toBe(1);
    expect(reused.masterCode).toBe(first.masterCode);
    expect(reused.reused).toBe(true);

    // Different resource -> appends seq 2 linked to seq 1's recordHash
    clock = new Date('2026-12-17T02:46:10.123Z');
    const second = await issuePriceTrace(
      { pathname: '/products/SKU-002', user, ip: '192.0.2.11', userAgent: 'SynBrowser/1.0' },
      { prisma: testPrisma, env: ENABLED_ENV, now: () => clock },
    );
    expect(second.enabled).toBe(true);
    expect(second.seq).toBe(2);
    expect(second.reused).toBe(false);

    const integrity = await verifyLedgerIntegrity(undefined, { prisma: testPrisma, env: ENABLED_ENV });
    expect(integrity.intact).toBe(true);
    expect(integrity.chain.totalChecked).toBe(2);
    expect(integrity.unanchoredCount).toBe(2);
  });

  it('supports exact 8-char decode, O/I/L & 1-char typo recovery, 6-char masterCode lookup, Merkle sealing, and SQL tamper detection', async () => {
    const fixedClock = () => new Date('2026-12-17T04:00:00.250Z');
    const user = {
      id: 'syn-user-1',
      email: 'synthetic-member@example.test',
      name: 'Dr. Test Synthetic',
      sessionId: 'sess-beta',
    };

    const issued1 = await issuePriceTrace(
      { pathname: '/products/SKU-001', user, ip: '192.0.2.21' },
      { prisma: testPrisma, env: ENABLED_ENV, now: fixedClock },
    );
    const issued2 = await issuePriceTrace(
      { pathname: '/cart', user, ip: '192.0.2.21' },
      { prisma: testPrisma, env: ENABLED_ENV, now: fixedClock },
    );
    expect(issued1.masterCode).toBeTruthy();
    expect(issued2.masterCode).toBeTruthy();

    const code8 = deriveCardCode8(issued1.masterCode!, 'card:SKU-001');

    // 1. Exact O(1) lookup via derived 8-char code
    const exactLookup = await lookupPriceTrace(code8, { prisma: testPrisma, env: ENABLED_ENV });
    expect(exactLookup.mode).toBe('exact');
    expect(exactLookup.validCrc).toBe(true);
    expect(exactLookup.matches).toHaveLength(1);
    expect(exactLookup.matches[0]?.blockValid).toBe(true);
    expect(exactLookup.matches[0]?.entry.seq).toBe(1);
    expect(exactLookup.matches[0]?.currentUser?.email).toBe('synthetic-member@example.test');
    expect(exactLookup.matches[0]?.merkleEvidence).toBeNull();

    // 2. Typo at position 0 + lowercase + O/I/L confusion recovery
    const altChar = code8[0] === '9' ? '8' : '9';
    const typoCode = `${altChar}${code8.slice(1).toLowerCase()}`.replace(/0/g, 'o').replace(/1/g, 'i');
    const typoLookup = await lookupPriceTrace(typoCode, { prisma: testPrisma, env: ENABLED_ENV });
    expect(typoLookup.mode).toBe('crc_fallback');
    expect(typoLookup.validCrc).toBe(false);
    expect(typoLookup.matches.some((m) => m.entry.seq === 1 && m.distance === 1)).toBe(true);

    // 3. Direct 6-char masterCode lookup
    const masterLookup = await lookupPriceTrace(issued2.masterCode!, { prisma: testPrisma, env: ENABLED_ENV });
    expect(masterLookup.mode).toBe('exact');
    expect(masterLookup.matches).toHaveLength(1);
    expect(masterLookup.matches[0]?.entry.seq).toBe(2);
    expect(issued1.lattice).toEqual({
      mode: 'camera-robust',
      deltaB: 12,
      deltaY: 2,
      cellPx: 12,
      dayTone: 'cool-mint',
      dayDeltaR: 6,
      dayDeltaG: 2,
      dayDeltaB: 0,
    });

    // 3b. Batch lookup supports mixed 6-char masterCode + 8-char Crockford code & ignores invalid tokens
    const code8For2 = deriveCardCode8(issued2.masterCode!, 'card:SKU-002');
    const batch = await batchLookupPriceTrace(
      ['BAD!!', 'ZZZZZZ', code8For2, issued1.masterCode!, issued1.masterCode!],
      { prisma: testPrisma, env: ENABLED_ENV },
    );
    expect(batch.keyRingConfigured).toBe(true);
    expect(batch.queriedCodes).toEqual(['BAD!!', 'ZZZZZZ', code8For2, issued1.masterCode!]);
    expect(batch.matches.map((m) => m.entry.seq)).toEqual([2, 1]);
    expect(batch.matches.every((m) => m.blockValid)).toBe(true);

    // 4. Seal daily UTC+8 anchor and verify Merkle proof
    const utc8Date = formatUtc8Date(fixedClock());
    const sealed = await sealDailyPriceTraceAnchor(utc8Date, {
      prisma: testPrisma,
      env: ENABLED_ENV,
      now: fixedClock,
    });
    expect(sealed.sealed).toBe(true);
    expect(sealed.anchor?.anchorDate).toBe(utc8Date);
    expect(sealed.anchor?.fromSeq).toBe(1);
    expect(sealed.anchor?.toSeq).toBe(2);
    expect(sealed.anchor?.entryCount).toBe(2);

    const idempotentSeal = await sealDailyPriceTraceAnchor(utc8Date, {
      prisma: testPrisma,
      env: ENABLED_ENV,
      now: fixedClock,
    });
    expect(idempotentSeal.sealed).toBe(false);
    expect(idempotentSeal.reason).toBe('already_sealed');

    const postSealLookup = await lookupPriceTrace(code8, { prisma: testPrisma, env: ENABLED_ENV });
    expect(postSealLookup.matches[0]?.merkleEvidence).not.toBeNull();
    expect(postSealLookup.matches[0]?.merkleEvidence?.proofValid).toBe(true);

    const cleanReport = await verifyLedgerIntegrity(undefined, { prisma: testPrisma, env: ENABLED_ENV });
    expect(cleanReport.intact).toBe(true);
    expect(cleanReport.anchorsChecked).toBe(1);
    expect(cleanReport.brokenAnchors).toEqual([]);
    expect(cleanReport.unanchoredCount).toBe(0);

    // 5. Simulate direct SQL DB tampering -> detected by both hash chain and anchor integrity check
    rawDb.prepare('UPDATE "PriceTraceEntry" SET ip = ? WHERE seq = 1').run('203.0.113.99');
    const tamperedReport = await verifyLedgerIntegrity(undefined, { prisma: testPrisma, env: ENABLED_ENV });
    expect(tamperedReport.intact).toBe(false);
    expect(tamperedReport.chain.intact).toBe(false);
    expect(tamperedReport.chain.firstBrokenSeq).toBe(1);
    expect(tamperedReport.chain.brokenEntries[0]?.reason).toContain('record_hash_mismatch');
  });
});
