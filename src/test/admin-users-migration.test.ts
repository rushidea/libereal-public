// @vitest-environment node
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';

it('adds nullable lifecycle and retention fields without deactivating frozen customers', () => {
  const db = new Database(':memory:');
  try {
    // The local drill supplies the full 7856556 schema. Shallow CI needs no Git history.
    db.exec(process.env.USERS_BASELINE_SQL ? readFileSync(process.env.USERS_BASELINE_SQL, 'utf8') : `
      CREATE TABLE User(id TEXT PRIMARY KEY, email TEXT, role TEXT, isFrozen BOOLEAN, tier TEXT,
        approvalStatus TEXT, sourceTemplateId TEXT, createdAt DATETIME, updatedAt DATETIME);
      CREATE TABLE UserTierHistory(id TEXT PRIMARY KEY);
      CREATE TABLE "Order"(customerId TEXT, status TEXT, paidAt DATETIME);
    `);
    db.exec("INSERT INTO User(id,email,isFrozen,updatedAt) VALUES('old','old@example.test',1,CURRENT_TIMESTAMP)");
    db.exec(readFileSync('prisma/migrations/20261212150000_add_user_deactivation_and_tier_retention/migration.sql', 'utf8'));
    expect(db.prepare('SELECT isFrozen, deactivatedAt, deactivatedReason, tierEvaluatedAt, tierBelowSince FROM User').get())
      .toEqual({ isFrozen: 1, deactivatedAt: null, deactivatedReason: null, tierEvaluatedAt: null, tierBelowSince: null });
    expect(db.prepare('SELECT actorId FROM UserTierHistory').all()).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  } finally {
    db.close();
  }
});
