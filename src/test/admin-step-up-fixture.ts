import { vi } from 'vitest';
import { sendMail } from '@/lib/mail';
import { completeSecurityStepUp, startSecurityStepUp } from '@/lib/security/security-step-up';
import { getTestDb } from './db-helpers';

// Exercise the real challenge limiter, issuance and ephemeral store without sending email.
export async function issueAdminGrant() {
  if (!vi.isMockFunction(sendMail)) throw new Error('A mock mail transport is required');
  getTestDb().exec(`
    CREATE TABLE IF NOT EXISTS SecurityEvent (
      id TEXT PRIMARY KEY,
      userId TEXT,
      eventType TEXT NOT NULL,
      ip TEXT,
      userAgent TEXT,
      metadata TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const proof = { userId: 'admin_test_id', sessionId: 'session-1', action: 'admin_sensitive' as const, method: 'email' as const };
  const challenge = await startSecurityStepUp(proof);
  const text = String(vi.mocked(sendMail).mock.lastCall?.[0]?.text);
  const code = text.match(/[0-9]{6}/)?.[0] ?? '';
  const result = await completeSecurityStepUp({ ...proof, challengeId: challenge.challengeId, code });
  if ('error' in result) throw new Error(result.error);
  return result.grantToken;
}
