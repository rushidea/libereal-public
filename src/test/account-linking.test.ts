// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import Database from 'better-sqlite3';
import * as ids from '@/lib/id';
import { encode } from 'next-auth/jwt';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';
import {
  isPlaceholderOAuthEmail,
  isBcryptHash,
  userHasPassword,
  WECHAT_EMAIL_DOMAIN,
  normalizeWeChatSex,
  wechatProfileUpdates,
} from '@/lib/auth-helpers';
import {
  createAccountLinkIntent,
  setAccountLinkIntentCookie,
  createPendingOAuthLink,
  linkSuccessParam,
  linkConflictParam,
  upgradePendingOAuthToMerge,
} from '@/lib/account-linking';

describe('account linking helpers', () => {
  it('detects WeChat placeholder emails', () => {
    expect(isPlaceholderOAuthEmail(`wechat_abc123@${WECHAT_EMAIL_DOMAIN}`)).toBe(true);
    expect(isPlaceholderOAuthEmail('user@example.com')).toBe(false);
    expect(isPlaceholderOAuthEmail(null)).toBe(false);
  });

  it('userHasPassword requires bcrypt hash format', () => {
    expect(isBcryptHash('$2a$12$abcdefghijklmnopqrstuv')).toBe(true);
    expect(userHasPassword('$2a$12$abcdefghijklmnopqrstuv')).toBe(true);
    expect(userHasPassword('plaintext')).toBe(false);
    expect(userHasPassword('')).toBe(false);
    expect(userHasPassword(null)).toBe(false);
  });

  it('builds provider-specific callback params', () => {
    expect(linkSuccessParam('google')).toBe('oauthLink=success');
    expect(linkSuccessParam('wechat')).toBe('wechatLink=success');
    expect(linkConflictParam('google')).toBe('oauthLink=conflict');
    expect(linkConflictParam('wechat')).toBe('wechatLink=conflict');
  });

  it('upgrades register pending oauth to merge mode', () => {
    const pending = createPendingOAuthLink(
      { provider: 'wechat', providerAccountId: 'wx123' },
      'wechat',
      { mode: 'register' },
    );
    const upgraded = upgradePendingOAuthToMerge(pending, 'usr_existing');
    expect(upgraded.mode).toBe('merge');
    expect(upgraded.targetUserId).toBe('usr_existing');
    expect(upgraded.provider).toBe('wechat');
    expect(upgraded.providerAccountId).toBe('wx123');
    expect(upgraded.exp).toBeGreaterThan(Date.now());
  });

  it('stores WeChat profile in pending oauth link', () => {
    const pending = createPendingOAuthLink(
      { provider: 'wechat', providerAccountId: 'wx123' },
      'wechat',
      {
        mode: 'register',
        oauthName: '微信用户',
        oauthImage: 'https://thirdwx.qlogo.cn/mmopen/example/0',
        oauthSex: 1,
      },
    );
    expect(pending.oauthName).toBe('微信用户');
    expect(pending.oauthImage).toContain('qlogo.cn');
    expect(pending.oauthSex).toBe(1);
  });

  it('normalizes WeChat sex values', () => {
    expect(normalizeWeChatSex(0)).toBe(0);
    expect(normalizeWeChatSex(1)).toBe(1);
    expect(normalizeWeChatSex(2)).toBe(2);
    expect(normalizeWeChatSex(3)).toBeUndefined();
    expect(normalizeWeChatSex('1')).toBeUndefined();
    expect(normalizeWeChatSex(null)).toBeUndefined();
  });

  it('builds WeChat profile updates without overwriting custom community fields', () => {
    const empty = wechatProfileUpdates(
      { name: null, wechatNickname: null, displayAvatarUrl: null, sex: null },
      { name: 'Alice', image: 'https://thirdwx.qlogo.cn/a/0', sex: 2 },
    );
    expect(empty).toEqual({
      avatar: 'https://thirdwx.qlogo.cn/a/0',
      name: 'Alice',
      wechatNickname: 'Alice',
      displayAvatarUrl: 'https://thirdwx.qlogo.cn/a/0',
      sex: 2,
    });

    const custom = wechatProfileUpdates(
      {
        name: 'Bob',
        wechatNickname: 'Custom Nick',
        displayAvatarUrl: 'https://example.com/me.png',
        sex: 1,
      },
      { name: 'Alice', image: 'https://thirdwx.qlogo.cn/a/0', sex: 2 },
    );
    expect(custom).toEqual({
      avatar: 'https://thirdwx.qlogo.cn/a/0',
    });

    const blankName = wechatProfileUpdates(
      {
        name: '   ',
        wechatNickname: null,
        displayAvatarUrl: null,
        sex: null,
      },
      { name: 'Alice', image: null, sex: null },
    );
    expect(blankName).toEqual({
      name: 'Alice',
      wechatNickname: 'Alice',
    });
  });
});

const state = vi.hoisted(() => {
  process.env.AUTH_SECRET = 'account-linking-test-secret';
  return { cookies: new Map<string, string>(), config: vi.fn() };
});

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: state.cookies.get(name) }),
    set: (name: string, value: string) => state.cookies.set(name, value),
    delete: (name: string) => state.cookies.delete(name),
  }),
  headers: async () => new Headers(),
}));

vi.mock('next-auth', async importOriginal => ({
  ...await importOriginal<typeof import('next-auth')>(),
  default: (config: unknown) => { state.config(config); return {}; },
}));

type Login = {
  user: { id: string; email: string; sessionVersion?: number };
  account: { provider: 'google' | 'wechat'; providerAccountId: string };
  profile: { email_verified: boolean };
};

describe.each(['google', 'wechat'] as const)('%s OAuth session versions', provider => {
  let callbacks: {
    signIn(input: Login): Promise<boolean | string>;
    jwt(input: Login & { token: object }): Promise<{ id?: string; sessionVersion?: number; sessionId?: string }>;
  };
  const id = 'oauth-user';
  const sessionId = 'oauth-session';

  beforeAll(async () => {
    await import('@/lib/auth');
    callbacks = state.config.mock.calls[0][0].callbacks;
  });
  afterAll(closeTestDb);
  beforeEach(() => {
    state.cookies.clear();
    const db = getTestDb();
    clearAllTables(db);
    seedUser(db, { id, email: 'user@example.test' });
    db.prepare('UPDATE User SET sessionVersion = 2 WHERE id = ?').run(id);
    db.prepare('INSERT INTO user_sessions(id,user_id,session_id) VALUES (?,?,?)').run('row', id, sessionId);
  });

  function login(): Login {
    return {
      user: { id: 'subject', email: 'provider@example.test' },
      account: { provider, providerAccountId: 'subject' },
      profile: { email_verified: true },
    };
  }

  async function startLink(sessionVersion?: number) {
    const salt = 'authjs.session-token';
    state.cookies.set(salt, await encode({
      secret: process.env.AUTH_SECRET!, salt, token: { id, sessionId, sessionVersion },
    }));
    await setAccountLinkIntentCookie(createAccountLinkIntent(id, provider, sessionId));
  }

  it.each([undefined, 1])('refuses linking from version %s despite an active server session', async version => {
    await startLink(version);
    expect(await callbacks.signIn(login())).toBe(false);
    expect(getTestDb().prepare('SELECT id FROM Account').all()).toHaveLength(0);
    expect(getTestDb().prepare('SELECT googleEmail FROM User').pluck().get()).toBeNull();
  });

  it('holds the write lock between the final version check and the account insert', async () => {
    await startLink(2);
    const other = new Database(process.env.DATABASE_PATH!, { timeout: 0 });
    const generateId = ids.generateId;
    const insert = vi.spyOn(ids, 'generateId').mockImplementationOnce(prefix => {
      expect(prefix).toBe('acc');
      expect(() => other.prepare('UPDATE User SET sessionVersion = sessionVersion + 1 WHERE id = ?').run(id))
        .toThrow(/database is locked/);
      return generateId(prefix);
    });
    try {
      expect(await callbacks.signIn(login())).toBe(true);
      expect(insert).toHaveBeenCalledWith('acc');
      expect(other.prepare('SELECT userId FROM Account').pluck().get()).toBe(id);
    } finally {
      insert.mockRestore();
      other.close();
    }
  });

  it.each(['existing', 'new'])('keeps the authorized version for a %s link across revocation', async mode => {
    const db = getTestDb();
    if (mode === 'existing') {
      db.prepare("INSERT INTO Account(id,userId,type,provider,providerAccountId) VALUES ('account',?,'oauth',?,'subject')")
        .run(id, provider);
    } else {
      await startLink(2);
    }
    const input = login();
    expect(await callbacks.signIn(input)).toBe(true);
    expect(input.user).toMatchObject({ id, sessionVersion: 2 });
    db.prepare('UPDATE User SET sessionVersion = sessionVersion + 1 WHERE id = ?').run(id);
    const token = await callbacks.jwt({ ...input, token: {} });
    expect(token).toMatchObject({ id, sessionVersion: 2 });
    expect(token.sessionId).toBeUndefined();
    expect(db.prepare('SELECT session_id FROM user_sessions').pluck().all()).toEqual([sessionId]);
  });
});
