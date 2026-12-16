// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as confirmPOST } from '@/app/api/auth/wechat-mini/confirm/route';
import * as authHelpers from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { revokeAllSecuritySessions } from '@/lib/security/security-session-service';
import {
  authorizeWechatMiniCompletion,
  consumeWechatMiniLoginToken,
  createWechatMiniBrowserSecret,
  createWechatMiniLoginChallenge,
  hashWechatMiniBrowserSecret,
} from '@/lib/wechat-mini-auth';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

describe('WeChat mini confirmation and login version', () => {
  const userId = 'mini-user';
  let challengeId: string;
  let secret: string;

  beforeEach(async () => {
    const db = getTestDb();
    clearAllTables(db);
    seedUser(db, { id: userId, email: 'mini@example.test', name: 'original' });
    db.prepare('UPDATE User SET sessionVersion = 3 WHERE id = ?').run(userId);
    db.prepare("INSERT INTO Account(id,userId,type,provider,providerAccountId) VALUES ('wx',?,'oauth','wechat','union')")
      .run(userId);
    vi.stubEnv('WECHAT_MINI_APP_ID', 'test-app');
    vi.stubEnv('WECHAT_MINI_APP_SECRET', 'test-secret');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ openid: 'open', unionid: 'union' })));
    secret = createWechatMiniBrowserSecret();
    challengeId = (await createWechatMiniLoginChallenge(hashWechatMiniBrowserSecret(secret))).id;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  afterAll(closeTestDb);

  function post() {
    return confirmPOST(new NextRequest('http://localhost/api/auth/wechat-mini/confirm', {
      method: 'POST', body: JSON.stringify({ challengeId, code: 'test', nickName: 'new name' }),
    }));
  }

  async function claimToken() {
    expect((await post()).status).toBe(200);
    const decision = await authorizeWechatMiniCompletion(challengeId, secret);
    if (!decision.ok || decision.kind !== 'linked' || !decision.challenge.loginToken) {
      throw new Error('Expected linked login token');
    }
    return decision.challenge.loginToken;
  }

  it('does not publish a token or change the profile if revoked between user read and confirmation', async () => {
    const profileUpdates = authHelpers.wechatProfileUpdates;
    vi.spyOn(authHelpers, 'wechatProfileUpdates').mockImplementationOnce((...args) => {
      getTestDb().prepare('UPDATE User SET sessionVersion = sessionVersion + 1 WHERE id = ?').run(userId);
      return profileUpdates(...args);
    });
    expect((await post()).status).toBe(409);
    expect(await prisma.wechatMiniLoginChallenge.findUnique({ where: { id: challengeId } }))
      .toMatchObject({ status: 'pending', loginToken: null });
    expect(getTestDb().prepare('SELECT name FROM User WHERE id = ?').pluck().get(userId)).toBe('original');
  });

  it('rejects a claimed login token after account-wide revocation', async () => {
    const token = await claimToken();
    await revokeAllSecuritySessions(userId);
    expect(await consumeWechatMiniLoginToken(token)).toBeNull();
    expect(await prisma.wechatMiniLoginChallenge.findUnique({ where: { id: challengeId } }))
      .toMatchObject({ status: 'expired', loginToken: null });
  });

  it('refuses a still-linked token from an earlier session version', async () => {
    const token = await claimToken();
    getTestDb().prepare('UPDATE User SET sessionVersion = sessionVersion + 1 WHERE id = ?').run(userId);
    expect(await consumeWechatMiniLoginToken(token)).toBeNull();
  });

  it('redeems the version captured at confirmation exactly once', async () => {
    const token = await claimToken();
    expect(await consumeWechatMiniLoginToken(token)).toMatchObject({ id: userId, sessionVersion: 3 });
    expect(await consumeWechatMiniLoginToken(token)).toBeNull();
  });
});
