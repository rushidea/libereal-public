import type Database from 'better-sqlite3';

export function isUserDeactivated(db: Database.Database, userId: string): boolean {
  const row = db.prepare('SELECT deactivatedAt FROM User WHERE id = ?').get(userId) as { deactivatedAt: string | null } | undefined;
  return row?.deactivatedAt != null;
}
