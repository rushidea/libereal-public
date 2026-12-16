// @vitest-environment node

import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { testDatabasePath } from './test-database-path';

const cookieJar = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value ? { name, value } : undefined;
    },
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  })),
  headers: vi.fn(async () => new Headers()),
}));

function createAuthGateSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE User (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password TEXT,
      name TEXT,
      role TEXT NOT NULL DEFAULT 'customer',
      sessionVersion INTEGER NOT NULL DEFAULT 0,
      deactivatedAt TEXT,
      updatedAt TEXT NOT NULL
    );
    CREATE TABLE MfaSetting (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL UNIQUE,
      enabled BOOLEAN NOT NULL DEFAULT 0,
      required BOOLEAN NOT NULL DEFAULT 0,
      method TEXT NOT NULL DEFAULT 'totp',
      encryptedSecret TEXT NOT NULL,
      secretVersion INTEGER NOT NULL DEFAULT 1,
      lastUsedStep INTEGER,
      confirmedAt TEXT,
      lastVerifiedAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
    CREATE TABLE MfaChallenge (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      challengeHash TEXT NOT NULL UNIQUE,
      purpose TEXT NOT NULL,
      provider TEXT NOT NULL,
      expiresAt TEXT NOT NULL,
      attemptCount INTEGER NOT NULL DEFAULT 0,
      consumedAt TEXT,
      createdAt TEXT NOT NULL
    );
  `);
}

describe('real Auth.js credentials MFA gate', () => {
  it('redirects to MFA and sets only the challenge cookie', async () => {
    vi.resetModules();
    const dbPath = testDatabasePath('libereal-auth-mfa');
    const db = new Database(dbPath);
    createAuthGateSchema(db);
    const password = await bcrypt.hash('password-123', 4);
    db.prepare('INSERT INTO User (id, email, password, name, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
      'user-1',
      'mfa@example.com',
      password,
      'MFA User',
      new Date().toISOString(),
    );
    db.prepare(`
      INSERT INTO MfaSetting
        (id, userId, enabled, required, method, encryptedSecret, secretVersion, createdAt, updatedAt)
      VALUES (?, ?, 1, 0, 'totp', 'test-encrypted-secret', 1, ?, ?)
    `).run('setting-1', 'user-1', new Date().toISOString(), new Date().toISOString());
    db.close();

    const previous = {
      databasePath: process.env.DATABASE_PATH,
      phase1: process.env.MFA_PHASE1_ENABLED,
      authSecret: process.env.AUTH_SECRET,
      authUrl: process.env.AUTH_URL,
      trustHost: process.env.AUTH_TRUST_HOST,
      wechatId: process.env.AUTH_WECHAT_ID,
      wechatSecret: process.env.AUTH_WECHAT_SECRET,
    };
    process.env.DATABASE_PATH = dbPath;
    process.env.MFA_PHASE1_ENABLED = 'true';
    process.env.AUTH_SECRET = 'auth-mfa-isolated-test-secret';
    process.env.AUTH_URL = 'http://localhost:3000';
    process.env.AUTH_TRUST_HOST = 'true';
    process.env.AUTH_WECHAT_ID = 'test-wechat-id';
    process.env.AUTH_WECHAT_SECRET = 'test-wechat-secret';

    let resetMfaRateLimits: (() => void) | undefined;
    try {
      const { createMemoryMfaRateLimitStore } = await import('@/lib/security/mfa-rate-limit');
      const { setMfaRateLimitStoreForTests } = await import('@/lib/security/mfa-service');
      setMfaRateLimitStoreForTests(createMemoryMfaRateLimitStore());
      resetMfaRateLimits = () => setMfaRateLimitStoreForTests(null);
      cookieJar.clear();
      const { handlers } = await import('@/lib/auth');
      const csrfResponse = await handlers.GET(new NextRequest('http://localhost:3000/api/auth/csrf'));
      const csrfToken = (await csrfResponse.json() as { csrfToken: string }).csrfToken;
      const csrfCookie = (csrfResponse.headers.get('set-cookie') ?? '').split(';')[0];
      const response = await handlers.POST(new NextRequest('http://localhost:3000/api/auth/callback/credentials', {
        method: 'POST',
        headers: {
          cookie: csrfCookie,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          csrfToken,
          email: 'mfa@example.com',
          password: 'password-123',
          turnstileToken: '',
          callbackUrl: 'http://localhost:3000/account',
          json: 'true',
        }),
      }));

      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toContain('/login/mfa');
      const setCookie = response.headers.get('set-cookie') ?? '';
      expect(setCookie).not.toMatch(/(?:__Secure-)?(?:authjs|next-auth)\.session-token=/i);
      expect([...cookieJar.keys()].some((key) => key.startsWith('libereal-mfa-challenge-'))).toBe(true);
    } finally {
      if (previous.databasePath === undefined) delete process.env.DATABASE_PATH;
      else process.env.DATABASE_PATH = previous.databasePath;
      if (previous.phase1 === undefined) delete process.env.MFA_PHASE1_ENABLED;
      else process.env.MFA_PHASE1_ENABLED = previous.phase1;
      if (previous.authSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previous.authSecret;
      if (previous.authUrl === undefined) delete process.env.AUTH_URL;
      else process.env.AUTH_URL = previous.authUrl;
      if (previous.trustHost === undefined) delete process.env.AUTH_TRUST_HOST;
      else process.env.AUTH_TRUST_HOST = previous.trustHost;
      if (previous.wechatId === undefined) delete process.env.AUTH_WECHAT_ID;
      else process.env.AUTH_WECHAT_ID = previous.wechatId;
      if (previous.wechatSecret === undefined) delete process.env.AUTH_WECHAT_SECRET;
      else process.env.AUTH_WECHAT_SECRET = previous.wechatSecret;
      resetMfaRateLimits?.();
    }
  });

  it('rejects credentials for a deactivated account before issuing a session', async () => {
    vi.resetModules();
    const dbPath = `/tmp/libereal-auth-deactivated-${process.pid}-${randomUUID()}.db`;
    const db = new Database(dbPath);
    createAuthGateSchema(db);
    const password = await bcrypt.hash('password-123', 4);
    db.prepare('INSERT INTO User (id, email, password, name, deactivatedAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)').run(
      'user-deactivated',
      'deactivated@example.com',
      password,
      'Deactivated User',
      new Date(0).toISOString(),
      new Date().toISOString(),
    );
    db.close();

    const previous = {
      databasePath: process.env.DATABASE_PATH,
      authSecret: process.env.AUTH_SECRET,
      authUrl: process.env.AUTH_URL,
      trustHost: process.env.AUTH_TRUST_HOST,
      wechatId: process.env.AUTH_WECHAT_ID,
      wechatSecret: process.env.AUTH_WECHAT_SECRET,
    };
    process.env.DATABASE_PATH = dbPath;
    process.env.AUTH_SECRET = 'auth-deactivated-test-secret';
    process.env.AUTH_URL = 'http://localhost:3000';
    process.env.AUTH_TRUST_HOST = 'true';
    process.env.AUTH_WECHAT_ID = 'test-wechat-id';
    process.env.AUTH_WECHAT_SECRET = 'test-wechat-secret';

    try {
      cookieJar.clear();
      const { handlers } = await import('@/lib/auth');
      const csrfResponse = await handlers.GET(new NextRequest('http://localhost:3000/api/auth/csrf'));
      const csrfToken = (await csrfResponse.json() as { csrfToken: string }).csrfToken;
      const csrfCookie = (csrfResponse.headers.get('set-cookie') ?? '').split(';')[0];
      const response = await handlers.POST(new NextRequest('http://localhost:3000/api/auth/callback/credentials', {
        method: 'POST',
        headers: { cookie: csrfCookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          csrfToken,
          email: 'deactivated@example.com',
          password: 'password-123',
          turnstileToken: '',
          callbackUrl: 'http://localhost:3000/account',
          json: 'true',
        }),
      }));

      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toMatch(/\/login/);
      expect(response.headers.get('set-cookie') ?? '').not.toMatch(/(?:__Secure-)?(?:authjs|next-auth)\.session-token=/i);
    } finally {
      if (previous.databasePath === undefined) delete process.env.DATABASE_PATH;
      else process.env.DATABASE_PATH = previous.databasePath;
      if (previous.authSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previous.authSecret;
      if (previous.authUrl === undefined) delete process.env.AUTH_URL;
      else process.env.AUTH_URL = previous.authUrl;
      if (previous.trustHost === undefined) delete process.env.AUTH_TRUST_HOST;
      else process.env.AUTH_TRUST_HOST = previous.trustHost;
      if (previous.wechatId === undefined) delete process.env.AUTH_WECHAT_ID;
      else process.env.AUTH_WECHAT_ID = previous.wechatId;
      if (previous.wechatSecret === undefined) delete process.env.AUTH_WECHAT_SECRET;
      else process.env.AUTH_WECHAT_SECRET = previous.wechatSecret;
    }
  });
});
