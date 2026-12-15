import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';
import {
  consumeAdminMfaAdjustmentGrant,
  issueAdminMfaAdjustmentGrant,
} from '@/lib/security/admin-mfa-adjustment-grant';
import {
  completeSecurityStepUp,
  consumeSecurityStepUpGrant,
  startSecurityStepUp,
} from '@/lib/security/security-step-up';

const mfaMocks = vi.hoisted(() => ({
  sendMail: vi.fn(),
  sendAliyunSmsCode: vi.fn(),
}));

vi.mock('@/lib/mail', () => ({ sendMail: mfaMocks.sendMail }));
vi.mock('@/lib/aliyun-sms', () => ({ sendAliyunSmsCode: mfaMocks.sendAliyunSmsCode }));

function ensureMfaTables() {
  getTestDb().exec(`
    CREATE TABLE IF NOT EXISTS user_authenticators (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1
    );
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
}

function clearAuthenticators() {
  getTestDb().exec('DELETE FROM user_authenticators; DELETE FROM SecurityEvent;');
}

function bindAuthenticators(types: readonly string[]) {
  const insert = getTestDb().prepare('INSERT INTO user_authenticators (id, user_id, type, enabled) VALUES (?, ?, ?, 1)');
  types.forEach((type, index) => insert.run(`auth-${index}`, 'admin-1', type));
}

async function issuePolicyGrant(method: 'sms' | 'email') {
  const proof = { userId: 'admin-1', sessionId: `session-${method}`, action: 'admin_mfa_policy' as const, method };
  const challenge = await startSecurityStepUp(proof);
  const code = method === 'sms'
    ? String(mfaMocks.sendAliyunSmsCode.mock.lastCall?.[1])
    : String(mfaMocks.sendMail.mock.lastCall?.[0]?.text).match(/[0-9]{6}/)?.[0] ?? '';
  const result = await completeSecurityStepUp({ ...proof, challengeId: challenge.challengeId, code });
  if ('error' in result) throw new Error(result.error);
  return { token: result.grantToken, input: { userId: proof.userId, sessionId: proof.sessionId, action: proof.action } };
}

describe('admin MFA adjustment grant', () => {
  beforeAll(() => {
    getTestDb();
    ensureMfaTables();
  });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    clearAuthenticators();
    clearAllTables(getTestDb());
    mfaMocks.sendMail.mockReset().mockResolvedValue({ ok: true, provider: 'test' });
    mfaMocks.sendAliyunSmsCode.mockReset().mockResolvedValue(undefined);
  });

  it('consumes a grant exactly once for the matching user and session', async () => {
    const token = await issueAdminMfaAdjustmentGrant({ userId: 'admin-1', sessionId: 'session-1' });

    expect(token.length).toBeGreaterThan(32);
    await expect(consumeAdminMfaAdjustmentGrant(token, { userId: 'admin-1', sessionId: 'session-1' })).resolves.toBe(true);
    await expect(consumeAdminMfaAdjustmentGrant(token, { userId: 'admin-1', sessionId: 'session-1' })).resolves.toBe(false);
  });

  it('keeps a grant intact when presented with a different user or session', async () => {
    const token = await issueAdminMfaAdjustmentGrant({ userId: 'admin-1', sessionId: 'session-1' });

    await expect(consumeAdminMfaAdjustmentGrant(token, { userId: 'admin-2', sessionId: 'session-1' })).resolves.toBe(false);
    await expect(consumeAdminMfaAdjustmentGrant(token, { userId: 'admin-1', sessionId: 'session-2' })).resolves.toBe(false);
    await expect(consumeAdminMfaAdjustmentGrant(token, { userId: 'admin-1', sessionId: 'session-1' })).resolves.toBe(true);
  });

  it('rejects empty and oversized tokens without touching the store', async () => {
    await expect(consumeAdminMfaAdjustmentGrant('', { userId: 'admin-1', sessionId: 'session-1' })).resolves.toBe(false);
    await expect(consumeAdminMfaAdjustmentGrant('x'.repeat(257), { userId: 'admin-1', sessionId: 'session-1' })).resolves.toBe(false);
  });

  it('rejects an expired grant', async () => {
    const token = await issueAdminMfaAdjustmentGrant({ userId: 'admin-1', sessionId: 'session-1' });
    getTestDb().prepare('UPDATE TransientEntry SET expiresAt = ? WHERE key LIKE ?')
      .run(new Date(Date.now() - 1000).toISOString(), 'admin-mfa-adjustment:%');

    await expect(consumeAdminMfaAdjustmentGrant(token, { userId: 'admin-1', sessionId: 'session-1' })).resolves.toBe(false);
  });

  it.each([
    { label: 'admin', role: 'admin' as const, bind: ['totp'] as const },
    { label: 'super-admin', role: 'super-admin' as const, bind: ['totp', 'passkey'] as const },
  ])('requires real authenticator binding for $label SMS and email policy grants when admin MFA is disabled', async ({ role, bind }) => {
    const db = getTestDb();
    const email = role === 'super-admin' ? 'super@example.test' : 'operator@example.test';
    const previousPhase = process.env.MFA_PHASE1_ENABLED;
    const previousRequired = process.env.MFA_ADMIN_REQUIRED;
    process.env.MFA_PHASE1_ENABLED = 'true';
    process.env.MFA_ADMIN_REQUIRED = 'false';
    try {
      db.prepare("INSERT INTO User (id, name, email, role, phone, phoneVerifiedAt, emailVerified, createdAt, updatedAt) VALUES (?, 'Admin', ?, 'admin', '13800000000', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)")
        .run('admin-1', email);
      db.prepare("INSERT INTO AdminRole (id, key, name, updatedAt) VALUES ('role_super_admin', 'super_admin', '超级管理员', CURRENT_TIMESTAMP)").run();
      db.prepare("INSERT INTO AdminUserRole (userId, roleId) VALUES ('admin-1', 'role_super_admin')").run();
      if (role === 'admin') db.prepare("UPDATE AdminRole SET key='operator' WHERE id='role_super_admin'").run();

      for (const method of ['sms', 'email'] as const) {
        const grant = await issuePolicyGrant(method);
        await expect(consumeSecurityStepUpGrant(grant.token, grant.input)).resolves.toBe(false);

        bindAuthenticators(bind);
        await expect(consumeSecurityStepUpGrant(grant.token, grant.input)).resolves.toBe(true);
        clearAuthenticators();
      }
    } finally {
      if (previousPhase === undefined) delete process.env.MFA_PHASE1_ENABLED;
      else process.env.MFA_PHASE1_ENABLED = previousPhase;
      if (previousRequired === undefined) delete process.env.MFA_ADMIN_REQUIRED;
      else process.env.MFA_ADMIN_REQUIRED = previousRequired;
    }
  });
});
