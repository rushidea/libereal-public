// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import * as securitySessions from '@/lib/security/security-session-service';
import { getTestDb, clearAllTables, closeTestDb } from './db-helpers';

const sessionMocks = vi.hoisted(() => ({
  config: vi.fn(),
  headers: vi.fn(async () => new Headers()),
  requireActiveSession: vi.fn(),
  consumeSecurityStepUpGrant: vi.fn(),
}));

vi.mock('next-auth', async importOriginal => ({
  ...await importOriginal<typeof import('next-auth')>(),
  default: (config: unknown) => { sessionMocks.config(config); return {}; },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: sessionMocks.headers,
}));
vi.mock('@/lib/security/mfa-service', () => ({ isUserMfaEnabled: () => false }));

vi.mock('@/lib/session', () => ({
  requireActiveSession: sessionMocks.requireActiveSession,
}));

vi.mock('@/lib/security/security-step-up', () => ({
  consumeSecurityStepUpGrant: sessionMocks.consumeSecurityStepUpGrant,
}));

import { POST as resetPasswordPOST } from '@/app/api/auth/reset-password/route';
import { POST as revokeSessionsPOST } from '@/app/api/account/security/sessions/route';

const USER_ID = 'u-revoke-interleaving';
const SESSION_ID = 'jwt-session-in-flight';

function authConfig() {
  return sessionMocks.config.mock.calls[0][0] as {
    providers: { options?: { name: string; authorize(input: object): Promise<object> } }[];
    callbacks: {
      jwt(input: object): Promise<{ sessionId?: string; sessionVersion?: number }>;
      session(input: object): Promise<{ user?: object }>;
    };
  };
}

function resetRequest() {
  return new NextRequest('http://localhost:3000/api/auth/reset-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'reset-token', password: 'newpass123' }),
  });
}

function revokeAllRequest() {
  return new NextRequest('http://localhost:3000/api/account/security/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'revoke-all', stepUpToken: 'step-up-token' }),
  });
}

function seedInterleavingState() {
  const db = getTestDb();
  const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO User (id, name, email, role, password, resetToken, resetTokenExpiry, sessionVersion, createdAt, updatedAt)
    VALUES (?, 'Interleaving User', 'interleaving@test.com', 'customer', 'old-password-hash', 'reset-token', ?, 0, datetime('now'), datetime('now'))
  `).run(USER_ID, expiry);

  db.prepare(`
    INSERT INTO Session (id, sessionToken, userId, expires)
    VALUES ('legacy-session', 'legacy-session-token', ?, datetime('now', '+1 day'))
  `).run(USER_ID);
  db.prepare(`
    INSERT INTO user_sessions (id, user_id, session_id, created_at, last_seen_at, expires_at, revoked_at)
    VALUES ('server-session', ?, ?, datetime('now'), datetime('now'), datetime('now', '+1 day'), NULL)
  `).run(USER_ID, SESSION_ID);
  db.prepare(`
    INSERT INTO MfaChallenge (id, userId, challengeHash, purpose, provider, expiresAt, consumedAt, createdAt)
    VALUES ('login-mfa', ?, 'login-mfa-hash', 'login', 'totp', datetime('now', '+10 minutes'), NULL, datetime('now'))
  `).run(USER_ID);
  db.prepare(`
    INSERT INTO WechatMiniLoginChallenge (id, status, userId, loginToken, expiresAt, createdAt, updatedAt)
    VALUES ('wechat-login', 'linked', ?, 'wechat-login-token', datetime('now', '+10 minutes'), datetime('now'), datetime('now'))
  `).run(USER_ID);
}

function assertAllArtifactsRevoked() {
  const db = getTestDb();
  const user = db.prepare('SELECT sessionVersion FROM User WHERE id = ?').get(USER_ID) as { sessionVersion: number };
  expect(user.sessionVersion).toBe(1);
  expect(db.prepare('SELECT id FROM Session WHERE userId = ?').all(USER_ID)).toHaveLength(0);
  expect(db.prepare('SELECT revoked_at FROM user_sessions WHERE user_id = ?').get(USER_ID)).toEqual(expect.objectContaining({ revoked_at: expect.anything() }));
  expect(db.prepare('SELECT consumedAt FROM MfaChallenge WHERE id = ?').get('login-mfa')).toEqual(expect.objectContaining({ consumedAt: expect.anything() }));
  expect(db.prepare('SELECT status, loginToken FROM WechatMiniLoginChallenge WHERE id = ?').get('wechat-login')).toEqual({ status: 'expired', loginToken: null });
}

describe('account-wide security-session revocation interleavings', () => {
  beforeAll(async () => {
    await import('@/lib/auth');
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    clearAllTables(getTestDb());
    seedInterleavingState();
    sessionMocks.requireActiveSession.mockResolvedValue({
      id: USER_ID,
      email: 'interleaving@test.com',
      role: 'customer',
      sessionId: SESSION_ID,
      authLevel: 'mfa_verified',
    });
    sessionMocks.consumeSecurityStepUpGrant.mockResolvedValue(true);
  });

  it.each(['reset-password', 'revoke-all'])('blocks authorization in progress during %s', async action => {
    const { providers, callbacks } = authConfig();
    const credentials = providers.find(provider => provider.options?.name === 'credentials')!.options!;
    const password = 'test-password';
    const db = getTestDb();
    db.prepare('UPDATE User SET password = ? WHERE id = ?').run(await bcrypt.hash(password, 4), USER_ID);
    const user = await credentials.authorize({ email: 'interleaving@test.com', password });
    expect(user).toMatchObject({ id: USER_ID, sessionVersion: 0 });

    const response = action === 'reset-password'
      ? await resetPasswordPOST(resetRequest())
      : await revokeSessionsPOST(revokeAllRequest());
    expect(response.status).toBe(200);
    if (action === 'revoke-all') expect(await response.json()).toEqual({ revoked: 1 });

    const token = await callbacks.jwt({ token: {}, user, account: { provider: 'credentials' } });
    expect(token.sessionVersion).toBe(0);
    expect(token.sessionId).toBeUndefined();
    const session = await callbacks.session({ token, session: { user: {}, expires: '2099-01-01' } });
    expect(session.user).toBeUndefined();
    expect(db.prepare('SELECT id FROM user_sessions WHERE revoked_at IS NULL').all()).toHaveLength(0);
    assertAllArtifactsRevoked();
  });

  it.each(['reset-password', 'revoke-all'])('rejects login when %s commits during registration metadata lookup', async action => {
    const { callbacks } = authConfig();
    const register = vi.spyOn(securitySessions, 'registerSecuritySession');
    let response: Response | undefined;
    sessionMocks.headers.mockImplementationOnce(async () => {
      response = action === 'reset-password'
        ? await resetPasswordPOST(resetRequest())
        : await revokeSessionsPOST(revokeAllRequest());
      return new Headers();
    });

    try {
      const token = await callbacks.jwt({
        token: {},
        user: { id: USER_ID, sessionVersion: 0 },
        account: { provider: 'credentials' },
      });
      expect(response?.status).toBe(200);
      expect(register).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedSessionVersion: 0 }));
      await expect(register.mock.results[0].value).resolves.toBe(false);
      expect(token.sessionId).toBeUndefined();
      const session = await callbacks.session({ token, session: { user: {}, expires: '2099-01-01' } });
      expect(session.user).toBeUndefined();
      expect(await securitySessions.listSecuritySessions(USER_ID)).toEqual([]);
      const db = getTestDb();
      expect(db.prepare('SELECT id FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL').all(USER_ID)).toHaveLength(0);
      expect(db.prepare('SELECT id FROM user_devices WHERE user_id = ?').all(USER_ID)).toHaveLength(0);
      assertAllArtifactsRevoked();
    } finally {
      register.mockRestore();
    }
  });

  it.each(['reset-password', 'revoke-all'])('rolls back every side effect on a late %s failure', async action => {
    const db = getTestDb();
    db.exec(`
      CREATE TRIGGER user_sessions_revoke_interleaving_fail
      BEFORE UPDATE OF revoked_at ON user_sessions
      FOR EACH ROW
      WHEN NEW.revoked_at IS NOT NULL
      BEGIN
        SELECT RAISE(ABORT, 'revoke failed');
      END;
    `);

    try {
      if (action === 'reset-password') {
        expect((await resetPasswordPOST(resetRequest())).status).toBe(500);
      } else {
        await expect(revokeSessionsPOST(revokeAllRequest())).rejects.toThrow();
      }
      expect(db.prepare('SELECT sessionVersion, password, resetToken FROM User WHERE id = ?').get(USER_ID))
        .toEqual({ sessionVersion: 0, password: 'old-password-hash', resetToken: 'reset-token' });
      expect(db.prepare('SELECT id FROM Session WHERE userId = ?').all(USER_ID)).toHaveLength(1);
      expect(db.prepare('SELECT revoked_at FROM user_sessions WHERE user_id = ?').get(USER_ID)).toEqual({ revoked_at: null });
      expect(db.prepare('SELECT consumedAt FROM MfaChallenge WHERE id = ?').get('login-mfa')).toEqual({ consumedAt: null });
      expect(db.prepare('SELECT status, loginToken FROM WechatMiniLoginChallenge WHERE id = ?').get('wechat-login')).toEqual({ status: 'linked', loginToken: 'wechat-login-token' });
    } finally {
      db.exec('DROP TRIGGER IF EXISTS user_sessions_revoke_interleaving_fail');
    }
  });
});
