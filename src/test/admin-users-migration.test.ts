// @vitest-environment node
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { listAdminUsers } from '@/lib/admin-user-query';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

function baseline(db: Database.Database) {
  // The local drill supplies the full 7856556 schema. Shallow CI needs no Git history.
  db.exec(process.env.USERS_BASELINE_SQL ? readFileSync(process.env.USERS_BASELINE_SQL, 'utf8') : `
      CREATE TABLE User(id TEXT PRIMARY KEY, email TEXT, role TEXT, isFrozen BOOLEAN,
        isNewUser BOOLEAN NOT NULL DEFAULT 1, tier TEXT, approvalStatus TEXT,
        sourceTemplateId TEXT, createdAt DATETIME, updatedAt DATETIME);
      CREATE TABLE WechatMiniLoginChallenge(id TEXT PRIMARY KEY);
      CREATE TABLE UserTierHistory(id TEXT PRIMARY KEY);
      CREATE TABLE "Order"(customerId TEXT, status TEXT, paidAt DATETIME);
    `);
}

it('adds nullable lifecycle and retention fields without deactivating frozen customers', () => {
  const db = new Database(':memory:');
  try {
    baseline(db);
    db.exec("INSERT INTO User(id,email,isFrozen,updatedAt) VALUES('old','old@example.test',1,CURRENT_TIMESTAMP)");
    db.exec(readFileSync('prisma/migrations/20261212150000_add_user_deactivation_and_tier_retention/migration.sql', 'utf8'));
    expect(db.prepare('SELECT isFrozen, sessionVersion, deactivatedAt, deactivatedReason, tierEvaluatedAt, tierBelowSince FROM User').get())
      .toEqual({ isFrozen: 1, sessionVersion: 0, deactivatedAt: null, deactivatedReason: null, tierEvaluatedAt: null, tierBelowSince: null });
    expect(db.prepare('SELECT actorId FROM UserTierHistory').all()).toEqual([]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  } finally {
    db.close();
  }
});

it('moves only historical non-admin approved new users into the pending queue', async () => {
  const db = new Database(':memory:');
  try {
    baseline(db);
    db.exec(`
      INSERT INTO User(id,email,role,isNewUser,approvalStatus,updatedAt) VALUES
        ('legacy-pending','legacy-pending@example.test','customer',1,'approved',CURRENT_TIMESTAMP),
        ('legacy-approved','legacy-approved@example.test','customer',0,'approved',CURRENT_TIMESTAMP),
        ('legacy-rejected','legacy-rejected@example.test','customer',1,'rejected',CURRENT_TIMESTAMP),
        ('admin-approved','admin-approved@example.test','admin',1,'approved',CURRENT_TIMESTAMP),
        ('admin-rejected','admin-rejected@example.test','admin',1,'rejected',CURRENT_TIMESTAMP);
    `);

    db.exec(readFileSync('prisma/migrations/20261212150000_add_user_deactivation_and_tier_retention/migration.sql', 'utf8'));

    expect(db.prepare('SELECT id, approvalStatus FROM User ORDER BY id').all()).toEqual([
      { id: 'admin-approved', approvalStatus: 'approved' },
      { id: 'admin-rejected', approvalStatus: 'rejected' },
      { id: 'legacy-approved', approvalStatus: 'approved' },
      { id: 'legacy-pending', approvalStatus: 'pending' },
      { id: 'legacy-rejected', approvalStatus: 'rejected' },
    ]);

    // Feed the migrated rows to the actual directory query, including its unfiltered counts.
    const directory = getTestDb();
    clearAllTables(directory);
    const insert = directory.prepare(`INSERT INTO User(id,email,role,isNewUser,approvalStatus,updatedAt)
      VALUES (@id,@email,@role,@isNewUser,@approvalStatus,CURRENT_TIMESTAMP)`);
    for (const row of db.prepare('SELECT id,email,role,isNewUser,approvalStatus FROM User').all()) insert.run(row);
    const pending = await listAdminUsers(new URLSearchParams('approvalStatus=pending'));
    expect(pending.users.map(user => user.id)).toEqual(['legacy-pending']);
    expect(pending.total).toBe(1);
    expect(pending.stats).toMatchObject({ total: 5, pendingApproval: 1 });
  } finally {
    closeTestDb();
    db.close();
  }
});
