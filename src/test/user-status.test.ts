// @vitest-environment node

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { isUserDeactivated } from '@/lib/user-status';

describe('user authentication status', () => {
  let db: Database.Database | undefined;

  afterEach(() => db?.close());

  it('treats only a non-null deactivation timestamp as deactivated', () => {
    db = new Database(':memory:');
    db.exec('CREATE TABLE User (id TEXT PRIMARY KEY, deactivatedAt TEXT)');
    db.prepare('INSERT INTO User (id, deactivatedAt) VALUES (?, ?)').run('active', null);
    db.prepare('INSERT INTO User (id, deactivatedAt) VALUES (?, ?)').run('deactivated', new Date(0).toISOString());

    expect(isUserDeactivated(db, 'active')).toBe(false);
    expect(isUserDeactivated(db, 'deactivated')).toBe(true);
    expect(isUserDeactivated(db, 'missing')).toBe(false);
  });
});
