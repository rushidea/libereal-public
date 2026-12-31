// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';
import { PUT as saveProfile } from '@/app/api/profile/route';
import { PUT } from '@/app/api/admin/users/update/route';
import { PATCH } from '@/app/api/admin/users/[id]/route';
import { POST as access } from '@/app/api/admin/access/route';
import { POST as forgot } from '@/app/api/auth/forgot-password/route';
import { POST as reset } from '@/app/api/auth/reset-password/route';
import { POST as sendSms } from '@/app/api/auth/sms/send/route';
import { consumeWechatMiniLoginToken } from '@/lib/wechat-mini-auth';
import { requireAdmin } from '@/lib/session';
import { verifyMutation } from '@/lib/admin-user-mutations';
import { completeSecurityStepUp, getSecurityStepUpAvailability, startSecurityStepUp } from '@/lib/security/security-step-up';
import { getSecuritySessionState } from '@/lib/security/security-session-service';
import { prisma } from '@/lib/prisma';

const mocks = vi.hoisted(() => ({
  admin: { id: 'actor', role: 'admin', email: 'actor@example.test', sessionId: 'actor-session' },
  auth: vi.fn(), captureConfig: vi.fn(), presence: vi.fn(), mail: vi.fn(), sms: vi.fn(), reset: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('next-auth', async importOriginal => ({
  ...await importOriginal<typeof import('next-auth')>(),
  default: (config: unknown) => { mocks.captureConfig(config); return {}; },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('@/lib/security/mfa-service', () => ({ getMfaAuthenticatorPresence: mocks.presence, isUserMfaEnabled: () => false }));
vi.mock('@/lib/mail', () => ({ sendMail: mocks.mail, sendPasswordResetEmail: mocks.reset }));
vi.mock('@/lib/aliyun-sms', () => ({ sendAliyunSmsCode: mocks.sms }));
vi.mock('@/lib/password-reset-rate-limit', () => ({ admitPasswordResetEmail: async () => true }));
vi.mock('@/lib/rateLimit', () => ({ rateLimitAsync: async () => ({ allowed: true }) }));
vi.mock('@/lib/sms-daily-limit', () => ({ smsDailyLimitAsync: async () => ({ allowed: true }) }));

function request(path: string, body: object, method = 'POST') {
  return new NextRequest('http://localhost/api/' + path, { method, body: JSON.stringify(body) });
}

function update(body: object) {
  return PUT(request('admin/users/update', { userId: 'target', ...body }, 'PUT'));
}

const proof = { userId: 'actor', sessionId: 'actor-session', action: 'admin_sensitive' } as const;
async function grant(method: 'sms' | 'email') {
  const { challengeId } = await startSecurityStepUp({ ...proof, method });
  const code = method === 'sms' ? mocks.sms.mock.lastCall?.[1] : mocks.mail.mock.lastCall?.[0].text.match(/\d{6}/)[0];
  const result = await completeSecurityStepUp({ ...proof, method, challengeId, code });
  if ('error' in result) throw new Error(result.error);
  return result.grantToken;
}

function profile(body: object) {
  mocks.auth.mockResolvedValueOnce({ user: { id: 'target' } });
  return saveProfile(request('profile', body, 'PUT'));
}

async function phoneCode(phone: string) {
  expect((await sendSms(request('auth/sms/send', { purpose: 'phone-change', phone }))).status).toBe(200);
  const code = mocks.sms.mock.lastCall?.[1];
  expect(code).toMatch(/^\d{6}$/);
  return code as string;
}

function targetState() {
  const db = getTestDb();
  return db.prepare(`SELECT email, phone, phoneVerifiedAt, phoneLastChangedAt, emailVerified, resetToken,
    resetTokenExpiry, role, deactivatedAt, sessionVersion,
    (SELECT count(*) FROM Session WHERE userId = 'target') AS legacySessions,
    (SELECT count(*) FROM user_sessions WHERE user_id = 'target' AND revoked_at IS NULL) AS sessions,
    (SELECT count(*) FROM recovery_codes WHERE user_id = 'target' AND used_at IS NULL) AS codes,
    (SELECT count(*) FROM MfaRecoveryCode WHERE userId = 'target' AND usedAt IS NULL) AS legacyCodes
    FROM User WHERE id='target'`).get() as Record<string, unknown>;
}

describe('admin account security across mutation routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: mocks.admin });
    vi.stubEnv('MFA_ADMIN_REQUIRED', 'true');
    mocks.presence.mockReturnValue({ hasTotp: true, hasPasskey: true });
    mocks.mail.mockResolvedValue({ ok: true });
    mocks.reset.mockResolvedValue({ ok: true });
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db, 'actor', mocks.admin.email);
    seedUser(db, { id: 'target', email: 'old@example.test', phone: '13800000000', phoneVerifiedAt: new Date().toISOString() });
    db.exec(`
      CREATE TABLE IF NOT EXISTS SecurityEvent (
        id TEXT PRIMARY KEY, userId TEXT, eventType TEXT NOT NULL, ip TEXT, userAgent TEXT, metadata TEXT,
        createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      UPDATE User SET phone='13900000000', phoneVerifiedAt=CURRENT_TIMESTAMP WHERE id='actor';
      UPDATE User SET resetToken='old-token', resetTokenExpiry=datetime('now','+1 day') WHERE id='target';
      INSERT INTO user_sessions(id,user_id,session_id) VALUES ('a','actor','actor-session'), ('t','target','target-session');
      INSERT INTO Session(id,sessionToken,userId,expires) VALUES ('l','legacy','target',datetime('now','+1 day'));
      INSERT INTO recovery_codes(id,user_id,code_hash) VALUES ('c','target','hash');
      INSERT INTO MfaRecoveryCode(id,userId,codeHash) VALUES ('m','target','legacy-hash');
    `);
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(closeTestDb);

  it('requires fresh proof on legacy PUT in both directions and rejects replay', async () => {
    for (const deactivated of [true, false]) {
      expect((await update({ deactivated })).status).toBe(403);
      expect(Boolean(targetState().deactivatedAt)).toBe(!deactivated);
      const stepUpToken = await grant('email');
      expect((await update({ deactivated, stepUpToken })).status).toBe(200);
      expect((await update({ deactivated: !deactivated, stepUpToken })).status).toBe(403);
      expect(Boolean(targetState().deactivatedAt)).toBe(deactivated);
    }
  });

  it.each([
    { superAdmin: false, method: 'sms', hasTotp: false, hasPasskey: false },
    { superAdmin: true, method: 'email', hasTotp: true, hasPasskey: false },
    { superAdmin: true, method: 'sms', hasTotp: false, hasPasskey: true },
  ] as const)('checks binding at permission check and direct consumption for $method, super=$superAdmin', async ({
    superAdmin, method, hasTotp, hasPasskey,
  }) => {
    if (!superAdmin) getTestDb().exec("UPDATE AdminRole SET key='operator' WHERE key='super_admin'");
    const token = await grant(method);
    mocks.presence.mockReturnValue({ hasTotp, hasPasskey });
    const denied = await requireAdmin('roles.manage', { token, action: 'admin_sensitive' });
    expect(denied).toHaveProperty('status', 403);
    expect(await (denied as Response).json()).toMatchObject({ error: 'Admin authenticator policy required' });
    expect(await verifyMutation(mocks.admin, token, true)).toHaveProperty('status', 403);
    expect((await update({ deactivated: true, stepUpToken: token })).status).toBe(403);
    expect(targetState().deactivatedAt).toBeNull();
    mocks.presence.mockReturnValue({ hasTotp: superAdmin, hasPasskey: true });
    const fresh = await grant(method);
    expect(await requireAdmin('roles.manage', { token: fresh, action: 'admin_sensitive' })).toEqual(mocks.admin);
    expect((await update({ deactivated: true, stepUpToken: fresh })).status).toBe(200);
  });

  it.each(['phone', 'email'] as const)('invalidates only the changed %s and all recovery credentials', async field => {
    const phone = '13700000000';
    const email = 'new@example.test';
    const method = field === 'phone' ? 'sms' : 'email';
    const intent = { userId: 'target', sessionId: 'target-session', action: 'password_change', method } as const;
    const { challengeId } = await startSecurityStepUp(intent);
    const code = method === 'sms' ? mocks.sms.mock.lastCall?.[1] : mocks.mail.mock.lastCall?.[0].text.match(/\d{6}/)[0];
    expect((await update(field === 'phone' ? { phone } : { email })).status).toBe(200);
    expect(targetState()).toMatchObject({
      resetToken: null, resetTokenExpiry: null, sessions: 0, legacySessions: 0, codes: 0, legacyCodes: 0,
      ...(field === 'phone'
        ? { phone, phoneVerifiedAt: null, phoneLastChangedAt: null, emailVerified: expect.any(String) }
        : { email, emailVerified: null, phoneVerifiedAt: expect.any(String), phoneLastChangedAt: null }),
    });
    const expired = await reset(request('auth/reset-password', { token: 'old-token', password: 'example-password' }));
    expect(expired.status).toBe(400);
    expect(await expired.json()).toMatchObject({ error: expect.stringContaining('重置链接已失效') });
    expect(await getSecuritySessionState('target', 'target-session')).toEqual({ known: true, active: false });
    expect((await getSecurityStepUpAvailability('target')).methods).not.toContain(method);
    await expect(startSecurityStepUp(intent)).rejects.toThrow('SECURITY_STEP_UP_METHOD_UNAVAILABLE');
    expect(await completeSecurityStepUp({ ...intent, challengeId, code })).toEqual({ error: 'expired' });
    const recover = () => forgot(request('auth/forgot-password', { method: field, email, phone, smsCode: '123456' }));
    expect((await recover()).status).toBe(field === 'email' ? 200 : 400);
    expect(mocks.reset).not.toHaveBeenCalled();
    expect(targetState().resetToken).toBeNull();
    if (field === 'email') {
      getTestDb().exec("UPDATE User SET emailVerified=CURRENT_TIMESTAMP WHERE id='target'");
      expect((await recover()).status).toBe(200);
      expect(mocks.reset).toHaveBeenCalledWith(email, expect.any(String), { targetType: 'User', targetId: 'target' });
    } else {
      expect((await profile({ name: 'Edited' })).status).toBe(200);
      expect(targetState()).toMatchObject({ phone, phoneVerifiedAt: null, phoneLastChangedAt: null });
      const verifiedCode = await phoneCode(phone);
      const bad = await profile({ phone, smsCode: '000000' });
      expect(bad.status).toBe(400);
      expect(await bad.json()).toEqual({ error: '请先完成手机号短信验证' });
      expect(targetState().phoneVerifiedAt).toBeNull();
      expect((await profile({ phone, smsCode: verifiedCode })).status).toBe(200);
      expect(targetState()).toMatchObject({ phone, phoneVerifiedAt: expect.any(String), phoneLastChangedAt: null });
      expect((await sendSms(request('auth/sms/send', { purpose: 'reset-password', phone }))).status).toBe(200);
      expect(getTestDb().prepare("SELECT name FROM User WHERE id='target'").pluck().get()).toBe('Edited');
      const smsCode = mocks.sms.mock.lastCall?.[1];
      expect((await forgot(request('auth/forgot-password', { method: field, phone, smsCode }))).status).toBe(200);
    }
    expect(targetState().resetToken).toHaveLength(64);
  });

  it('preserves a customer change cooldown across admin edits and same-number verification', async () => {
    const first = '13600000000';
    const edited = '13700000000';
    expect((await profile({ phone: first, smsCode: await phoneCode(first) })).status).toBe(200);
    const changedAt = targetState().phoneLastChangedAt;
    expect(changedAt).toEqual(expect.any(String));
    expect((await update({ phone: `+86 ${edited}` })).status).toBe(200);
    expect(targetState()).toMatchObject({ phoneVerifiedAt: null, phoneLastChangedAt: changedAt });
    expect((await profile({ phone: edited, smsCode: await phoneCode(edited) })).status).toBe(200);
    const blocked = await profile({ phone: first, smsCode: await phoneCode(first) });
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ error: '手机号一年内只能更改一次' });
    expect(targetState()).toMatchObject({ phone: edited, phoneVerifiedAt: expect.any(String), phoneLastChangedAt: changedAt });
  });

  it('allows only one of two concurrent phone changes and preserves its cooldown', async () => {
    const first = '13600000000';
    const second = '13700000000';
    const firstCode = await phoneCode(first);
    const secondCode = await phoneCode(second);
    const writes = vi.spyOn(prisma.user, 'updateMany');
    try {
      const [firstResult, secondResult] = await Promise.all([
        profile({ phone: first, smsCode: firstCode }),
        profile({ phone: second, smsCode: secondCode }),
      ]);
      expect([firstResult.status, secondResult.status].sort()).toEqual([200, 409]);
      const winner = firstResult.status === 200 ? first : second;
      expect(writes).toHaveBeenCalledTimes(2);
      const winningWrite = writes.mock.calls.find(([args]) => args.data.phone === winner);
      const changedAt = winningWrite?.[0].data.phoneLastChangedAt;
      expect(changedAt).toBeInstanceOf(Date);
      expect(await prisma.user.findUnique({
        where: { id: 'target' }, select: { phone: true, phoneVerifiedAt: true, phoneLastChangedAt: true },
      })).toEqual({ phone: winner, phoneVerifiedAt: expect.any(Date), phoneLastChangedAt: changedAt });
      expect(await (firstResult.status === 409 ? firstResult.json() : secondResult.json()))
        .toEqual({ error: '手机号状态已变更，请刷新后重试' });
    } finally {
      writes.mockRestore();
    }
  });

  it('returns a conflict for stale reverification after the current phone is verified elsewhere', async () => {
    const phone = '13800000000';
    const db = getTestDb();
    db.exec("UPDATE User SET phoneVerifiedAt=NULL WHERE id='target'");
    const code = await phoneCode(phone);
    const stale = {
      phone,
      phoneVerifiedAt: null,
      phoneLastChangedAt: null,
    };
    const findUnique = vi.spyOn(prisma.user, 'findUnique')
      .mockResolvedValueOnce({ role: 'customer', registrationStage: 'formal' } as never)
      .mockResolvedValueOnce(stale as never);
    db.exec("UPDATE User SET phoneVerifiedAt=CURRENT_TIMESTAMP WHERE id='target'");
    try {
      const result = await profile({ phone, smsCode: code });
      expect(result.status).toBe(409);
      expect(await result.json()).toEqual({ error: '手机号状态已变更，请刷新后重试' });
      expect(targetState().phoneVerifiedAt).toEqual(expect.any(String));
    } finally {
      findUnique.mockRestore();
    }
  });

  it('rejects stale sessions and a credentials login authorized before concurrent revocation', async () => {
    // Capture Auth.js configuration so the real callbacks can be interleaved deterministically.
    await vi.importActual('@/lib/auth');
    type Token = { sessionId?: string; sessionVersion?: number };
    const { providers, callbacks } = mocks.captureConfig.mock.calls[0][0] as {
      providers: { options?: { name: string; authorize(input: object): Promise<object> } }[];
      callbacks: {
        jwt(input: object): Promise<Token>;
        session(input: object): Promise<{ user?: { id: string } }>;
      };
    };
    const credentials = providers.find(provider => provider.options?.name === 'credentials')!.options!;
    const db = getTestDb();
    const password = 'synthetic-password';
    db.prepare("UPDATE User SET password=? WHERE id='target'").run(await bcrypt.hash(password, 4));
    const authorize = (email: string) => credentials.authorize({ email, password });
    const issue = (user: object) => callbacks.jwt({ token: {}, user, account: { provider: 'credentials' } });
    const resolve = (token: Token) => callbacks.session({ token, session: { user: {}, expires: '2099-01-01' } });
    const authorized = await authorize('old@example.test');
    expect(authorized).toMatchObject({ id: 'target', sessionVersion: 0 });
    const stale = await issue(authorized);
    expect(stale.sessionVersion).toBe(0);
    expect((await resolve(stale)).user?.id).toBe('target');

    expect((await update({ email: 'new@example.test' })).status).toBe(200);
    expect(targetState()).toMatchObject({ sessionVersion: 1, sessions: 0 });
    const raced = await issue(authorized);
    expect(raced.sessionId).toBeUndefined();
    expect((await resolve(raced)).user).toBeUndefined();
    expect(targetState().sessions).toBe(0);

    // A server record registered late, after the revoke, cannot revive the old JWT.
    db.prepare('UPDATE user_sessions SET revoked_at=NULL WHERE session_id=?').run(stale.sessionId);
    expect(await getSecuritySessionState('target', stale.sessionId!)).toMatchObject({ active: true });
    expect((await resolve(stale)).user).toBeUndefined();
    const fresh = await issue(await authorize('new@example.test'));
    expect(fresh.sessionVersion).toBe(1);
    expect((await resolve(fresh)).user?.id).toBe('target');
  });

  it('invalidates pending MFA and linked mini-program logins in the same revocation', async () => {
    const db = getTestDb();
    db.exec(`
      INSERT INTO MfaChallenge(id,userId,challengeHash,purpose,provider,expiresAt)
        VALUES('pending','target','hash','login','credentials',datetime('now','+5 minutes'));
      INSERT INTO WechatMiniLoginChallenge(id,userId,status,loginToken,expiresAt,updatedAt)
        VALUES('linked','target','linked','old-login',datetime('now','+5 minutes'),CURRENT_TIMESTAMP);
    `);
    expect((await update({ email: 'new@example.test' })).status).toBe(200);
    expect(db.prepare("SELECT consumedAt FROM MfaChallenge WHERE id='pending'").pluck().get()).toBeTruthy();
    expect(db.prepare("SELECT status, loginToken FROM WechatMiniLoginChallenge WHERE id='linked'").get())
      .toEqual({ status: 'expired', loginToken: null });
    expect(await consumeWechatMiniLoginToken('old-login')).toBeNull();
  });

  it('rejects an outstanding phone reset code after the email changes', async () => {
    const phone = '13800000000';
    await sendSms(request('auth/sms/send', { purpose: 'reset-password', phone }));
    const smsCode = mocks.sms.mock.lastCall?.[1];
    expect(smsCode).toMatch(/^\d{6}$/);
    expect((await update({ email: 'new@example.test' })).status).toBe(200);
    expect((await forgot(request('auth/forgot-password', { method: 'phone', phone, smsCode }))).status).toBe(400);
    expect(targetState().resetToken).toBeNull();
  });

  it('rolls contact, session and recovery changes back together if the audit write fails', async () => {
    const db = getTestDb();
    const before = targetState();
    db.exec(`CREATE TRIGGER reject_audit BEFORE INSERT ON AuditLog
      BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END;`);
    try {
      expect((await update({ email: 'new@example.test', phone: '13700000000' })).status).toBe(500);
      expect(targetState()).toEqual(before);
    } finally {
      db.exec('DROP TRIGGER reject_audit');
    }
  });

  it('preserves verified contacts, sessions and recovery credentials on a normalized no-op', async () => {
    const before = targetState();
    expect((await update({ name: 'Edited', phone: ' 13800000000 ', email: ' OLD@example.test ' })).status).toBe(200);
    expect(targetState()).toEqual(before);
  });

  it('revokes sessions on a changed role assignment but leaves identical assignments alone', async () => {
    vi.stubEnv('MFA_ADMIN_REQUIRED', 'false');
    getTestDb().exec(`
      UPDATE User SET role='admin' WHERE id='target';
      INSERT INTO AdminRole(id,key,name,updatedAt) VALUES ('one','one','One',CURRENT_TIMESTAMP),('two','two','Two',CURRENT_TIMESTAMP);
      INSERT INTO AdminUserRole(userId,roleId) VALUES ('target','one');
    `);
    const assign = (roleId: string) => access(request('admin/access', { userId: 'target', roleIds: [roleId] }));
    expect((await assign('one')).status).toBe(200);
    expect(targetState().sessions).toBe(1);
    expect((await assign('two')).status).toBe(200);
    expect(targetState()).toMatchObject({ role: 'admin', sessions: 0, legacySessions: 0 });
  });

  it.each(['isFrozen=1', 'isBlacklisted=1', 'deactivatedAt=CURRENT_TIMESTAMP', 'isFrozen=0'])(
    'enforces the same promotion and revocation policy on both routes for %s', async status => {
      vi.stubEnv('MFA_ADMIN_REQUIRED', 'false');
      const db = getTestDb();
      const allowed = status === 'isFrozen=0';
      db.exec(`UPDATE User SET ${status} WHERE id='target';
        INSERT INTO AdminRole(id,key,name,updatedAt) VALUES('ops','ops','Operations',CURRENT_TIMESTAMP);`);
      const res = await access(request('admin/access', { userId: 'target', roleIds: ['ops'] }));
      expect(res.status).toBe(allowed ? 200 : 403);
      expect(targetState()).toMatchObject({ role: allowed ? 'admin' : 'customer', sessions: allowed ? 0 : 1 });
      expect(db.prepare("SELECT count(*) FROM AdminUserRole WHERE userId='target'").pluck().get()).toBe(allowed ? 1 : 0);
      if (allowed) {
        const remove = await access(request('admin/access', { userId: 'target', roleIds: [] }));
        expect(remove.status).toBe(200);
        db.exec("INSERT INTO user_sessions(id,user_id,session_id) VALUES ('t2','target','another-session')");
      }
      const patch = await PATCH(request('admin/users/target', { role: 'admin' }, 'PATCH'), { params: Promise.resolve({ id: 'target' }) });
      expect(patch.status).toBe(res.status);
      expect(targetState()).toMatchObject({ role: allowed ? 'admin' : 'customer', sessions: allowed ? 0 : 1 });
    });
});
