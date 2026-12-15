import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));
vi.mock('@/lib/security/security-session-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/security/security-session-service')>();
  return {
    ...actual,
    getSecuritySessionState: vi.fn().mockResolvedValue({ known: true, active: true }),
    touchSecuritySession: vi.fn().mockResolvedValue(true),
    hasRecentSecuritySessionMfa: vi.fn().mockResolvedValue(false),
  };
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { prisma } from '@/lib/prisma';
import { POST as adjustPOST } from '@/app/api/admin/points/adjust/route';
import { POST as adjustBatchPOST } from '@/app/api/admin/points/adjust-batch/route';
import { POST as undoPOST } from '@/app/api/admin/points/undo/route';
import { POST as injectPOST } from '@/app/api/admin/points/inject/route';
import { GET as logsGET } from '@/app/api/admin/points/logs/route';
import { GET as searchUsersGET } from '@/app/api/admin/users/search/route';
import { GET as groupsGET } from '@/app/api/admin/research-groups/route';
import { closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

function jsonReq(url: string, body: object): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Admin Dual-Wallet Points Routes (Green Point / Blue Point)', () => {
  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    const db = getTestDb();
    db.exec('DELETE FROM GroupPointsLog');
    db.exec('DELETE FROM ResearchGroupMember');
    db.exec('DELETE FROM ResearchGroup');
    db.exec('DELETE FROM PointsLog');
    db.exec('DELETE FROM AuditLog');
    db.exec('DELETE FROM User');

    seedAdmin(db);
    seedUser(db, { id: 'u1', email: 'u1@test.com', name: 'Alice', points: 777, tier: 'tier-2' });
    seedUser(db, { id: 'u2', email: 'u2@test.com', name: 'Bob', points: 888, tier: 'standard' });
    db.prepare('UPDATE User SET rebate_points = 500, pending_rebate_points = 120, cash_wallet_cents = 1000 WHERE id = ?').run('u1');
    db.prepare('UPDATE User SET rebate_points = 50, cash_wallet_cents = 200 WHERE id = ?').run('u2');

    db.prepare(`
      INSERT INTO ResearchGroup (id, name, points, cash_wallet_cents, rebate_points, status, locked, createdAt, updatedAt)
      VALUES ('grp_active', '生物实验室A组', 333, 2500, 0, 'active', 1, datetime('now'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO ResearchGroup (id, name, points, cash_wallet_cents, rebate_points, status, locked, createdAt, updatedAt)
      VALUES ('grp_pending', '待审课题组', 0, 0, 0, 'pending', 0, datetime('now'), datetime('now'))
    `).run();

    // Seed matching ledger entries for u1/u2/grp_active so global conservation starts balanced.
    db.prepare(`
      INSERT INTO PointsLog (id, userId, delta, type, wallet_type, reason, createdAt)
      VALUES
        ('seed_r1', 'u1', 500, 'order_rebate_settled', 'rebate_points', 'seed', datetime('now')),
        ('seed_c1', 'u1', 1000, 'topup_cash_wallet', 'cash_wallet', 'seed', datetime('now')),
        ('seed_r2', 'u2', 50, 'order_rebate_settled', 'rebate_points', 'seed', datetime('now')),
        ('seed_c2', 'u2', 200, 'topup_cash_wallet', 'cash_wallet', 'seed', datetime('now')),
        ('seed_l1', 'u1', 777, 'admin_adjust', 'legacy', 'legacy seed', datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO GroupPointsLog (id, groupId, delta, type, wallet_type, reason, createdAt)
      VALUES ('seed_gc1', 'grp_active', 2500, 'topup_cash_wallet', 'cash_wallet', 'seed', datetime('now'))
    `).run();
  });

  it('adjusts user Green Point (rebate_points) via add/subtract/set with expiry and leaves legacy points untouched', async () => {
    // add +200
    const addRes = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      delta: 200,
      walletType: 'rebate_points',
      reason: '补偿 Green Point',
    }));
    const addJson = await addRes.json();
    expect(addRes.status).toBe(200);
    expect(addJson).toMatchObject({
      success: true,
      walletType: 'rebate_points',
      oldPoints: 500,
      newPoints: 700,
      delta: 200,
      userEmail: 'u1@test.com',
    });

    const db = getTestDb();
    let userRow = db.prepare('SELECT points, rebate_points, cash_wallet_cents FROM User WHERE id = ?').get('u1') as {
      points: number;
      rebate_points: number;
      cash_wallet_cents: number;
    };
    expect(userRow).toEqual({ points: 777, rebate_points: 700, cash_wallet_cents: 1000 });

    const grantLog = db.prepare(`
      SELECT delta, type, wallet_type, expires_at FROM PointsLog
      WHERE userId = 'u1' AND type = 'admin_adjust' AND wallet_type = 'rebate_points'
    `).get() as { delta: number; type: string; wallet_type: string; expires_at: string | null };
    expect(grantLog.delta).toBe(200);
    expect(grantLog.wallet_type).toBe('rebate_points');
    expect(grantLog.expires_at).not.toBeNull();

    // subtract -150
    const subRes = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      delta: -150,
      walletType: 'rebate_points',
      reason: '扣减 Green Point',
    }));
    expect(subRes.status).toBe(200);
    expect((await subRes.json()).newPoints).toBe(550);

    // set 900
    const setRes = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      setTo: 900,
      walletType: 'rebate_points',
      reason: '重置 Green Point',
    }));
    expect(setRes.status).toBe(200);
    expect((await setRes.json())).toMatchObject({ oldPoints: 550, newPoints: 900, delta: 350 });

    // reject insufficient balance
    const overSubRes = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      delta: -2000,
      walletType: 'rebate_points',
      reason: '超扣',
    }));
    expect(overSubRes.status).toBe(400);

    // reject invalid walletType
    const badWalletRes = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      delta: 10,
      walletType: 'cash_wallet',
    }));
    expect(badWalletRes.status).toBe(400);

    userRow = db.prepare('SELECT points, rebate_points, cash_wallet_cents FROM User WHERE id = ?').get('u1') as {
      points: number;
      rebate_points: number;
      cash_wallet_cents: number;
    };
    expect(userRow).toEqual({ points: 777, rebate_points: 900, cash_wallet_cents: 1000 });
  });

  it('returns 409 on adjust when optimistic lock misses due to concurrent rebatePoints change', async () => {
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb: unknown) => {
      const fn = cb as (tx: unknown) => Promise<unknown>;
      return fn({
        user: {
          findUnique: vi.fn().mockResolvedValue({ id: 'u1', points: 777, rebatePoints: 500, email: 'u1@test.com' }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        pointsLog: { create: vi.fn() },
      });
    });

    const res = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      delta: 100,
      walletType: 'rebate_points',
      reason: '并发冲突测试',
    }));
    expect(res.status).toBe(409);
  });

  it('batch adjusts Green Point with partial failure and leaves legacy points untouched', async () => {
    const res = await adjustBatchPOST(jsonReq('http://localhost/api/admin/points/adjust-batch', {
      emails: ['u1@test.com', 'u2@test.com', 'missing@test.com'],
      mode: 'subtract',
      amount: 100,
      walletType: 'rebate_points',
      reason: '批量扣减测试',
    }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.walletType).toBe('rebate_points');
    expect(json.succeededCount).toBe(1);
    expect(json.failedCount).toBe(2);
    expect(json.succeeded[0]).toMatchObject({ email: 'u1@test.com', oldPoints: 500, newPoints: 400, delta: -100 });

    const db = getTestDb();
    const u1 = db.prepare('SELECT points, rebate_points FROM User WHERE id = ?').get('u1');
    const u2 = db.prepare('SELECT points, rebate_points FROM User WHERE id = ?').get('u2');
    expect(u1).toEqual({ points: 777, rebate_points: 400 });
    expect(u2).toEqual({ points: 888, rebate_points: 50 });
  });

  it('undoes rebate_points admin_adjust cleanly and blocks undo on cash_wallet logs', async () => {
    const adjRes = await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u2',
      delta: -20,
      walletType: 'rebate_points',
      reason: '错扣返利',
    }));
    expect(adjRes.status).toBe(200);

    const db = getTestDb();
    const adjustLog = db.prepare(`
      SELECT id FROM PointsLog
      WHERE userId = 'u2' AND type = 'admin_adjust' AND wallet_type = 'rebate_points'
    `).get() as { id: string };

    const undoRes = await undoPOST(jsonReq('http://localhost/api/admin/points/undo', {
      logId: adjustLog.id,
    }));
    const undoJson = await undoRes.json();
    expect(undoRes.status).toBe(200);
    expect(undoJson).toMatchObject({
      success: true,
      walletType: 'rebate_points',
      oldPoints: 30,
      newPoints: 50,
      delta: 20,
    });

    // Inject Blue Point and confirm undo rejects cash_wallet logs
    const injRes = await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'u2',
      points: 300,
      walletType: 'cash_wallet',
      reason: '蓝色积分测试',
    }));
    expect(injRes.status).toBe(200);
    const cashLog = db.prepare(`
      SELECT id FROM PointsLog WHERE userId = 'u2' AND wallet_type = 'cash_wallet' AND type = 'admin_inject'
    `).get() as { id: string };

    const blockedUndoRes = await undoPOST(jsonReq('http://localhost/api/admin/points/undo', {
      logId: cashLog.id,
    }));
    expect(blockedUndoRes.status).toBe(400);
    expect((await blockedUndoRes.json()).error).toMatch(/蓝色积分/);
  });

  it('injects Blue Point (cash_wallet) into personal and active research groups cleanly', async () => {
    const personalRes = await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'u1',
      points: 1200,
      walletType: 'cash_wallet',
      reason: '个人蓝色积分注入',
    }));
    const personalJson = await personalRes.json();
    expect(personalRes.status).toBe(200);
    expect(personalJson).toMatchObject({
      ok: true,
      targetType: 'personal',
      walletType: 'cash_wallet',
      points: 1200,
      oldBalance: 1000,
      newBalance: 2200,
    });

    const groupRes = await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'group',
      groupId: 'grp_active',
      points: 5000,
      walletType: 'cash_wallet',
      reason: '课题组蓝色积分注入',
    }));
    const groupJson = await groupRes.json();
    expect(groupRes.status).toBe(200);
    expect(groupJson).toMatchObject({
      ok: true,
      targetType: 'group',
      walletType: 'cash_wallet',
      points: 5000,
      oldBalance: 2500,
      newBalance: 7500,
    });

    // Reject inactive group & invalid walletType
    const pendingGroupRes = await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'group',
      groupId: 'grp_pending',
      points: 100,
      walletType: 'cash_wallet',
    }));
    expect(pendingGroupRes.status).toBe(400);

    const badWalletRes = await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'u1',
      points: 100,
      walletType: 'rebate_points',
    }));
    expect(badWalletRes.status).toBe(400);

    const db = getTestDb();
    expect(db.prepare('SELECT points, rebate_points, cash_wallet_cents FROM User WHERE id = ?').get('u1')).toEqual({
      points: 777,
      rebate_points: 500,
      cash_wallet_cents: 2200,
    });
    expect(db.prepare('SELECT points, cash_wallet_cents FROM ResearchGroup WHERE id = ?').get('grp_active')).toEqual({
      points: 333,
      cash_wallet_cents: 7500,
    });

    const pLog = db.prepare(`
      SELECT delta, type, wallet_type, expires_at FROM PointsLog
      WHERE userId = 'u1' AND type = 'admin_inject' AND wallet_type = 'cash_wallet'
    `).get() as { delta: number; type: string; wallet_type: string; expires_at: string | null };
    expect(pLog).toEqual({ delta: 1200, type: 'admin_inject', wallet_type: 'cash_wallet', expires_at: null });

    const gLog = db.prepare(`
      SELECT delta, type, wallet_type, expires_at FROM GroupPointsLog
      WHERE groupId = 'grp_active' AND type = 'admin_inject' AND wallet_type = 'cash_wallet'
    `).get() as { delta: number; type: string; wallet_type: string; expires_at: string | null };
    expect(gLog).toEqual({ delta: 5000, type: 'admin_inject', wallet_type: 'cash_wallet', expires_at: null });
  });

  it('filters logs by walletType, exposes dual-wallet fields on user/group read APIs, and preserves ledger conservation', async () => {
    await adjustPOST(jsonReq('http://localhost/api/admin/points/adjust', {
      userId: 'u1',
      delta: 150,
      walletType: 'rebate_points',
      reason: 'Green 变动',
    }));
    await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'personal',
      userId: 'u1',
      points: 600,
      walletType: 'cash_wallet',
      reason: 'Blue 变动',
    }));
    await injectPOST(jsonReq('http://localhost/api/admin/points/inject', {
      targetType: 'group',
      groupId: 'grp_active',
      points: 1000,
      walletType: 'cash_wallet',
      reason: 'Group Blue 变动',
    }));

    const rebateLogsRes = await logsGET(new NextRequest('http://localhost/api/admin/points/logs?walletType=rebate_points'));
    expect(rebateLogsRes.status).toBe(200);
    const rebateLogsJson = await rebateLogsRes.json();
    expect(rebateLogsJson.logs.length).toBeGreaterThanOrEqual(2);
    expect(rebateLogsJson.logs.every((l: { walletType: string }) => l.walletType === 'rebate_points')).toBe(true);

    const cashLogsRes = await logsGET(new NextRequest('http://localhost/api/admin/points/logs?walletType=cash_wallet'));
    expect(cashLogsRes.status).toBe(200);
    const cashLogsJson = await cashLogsRes.json();
    expect(cashLogsJson.logs.length).toBeGreaterThanOrEqual(3);
    expect(cashLogsJson.logs.every((l: { walletType: string }) => l.walletType === 'cash_wallet')).toBe(true);

    const invalidLogsRes = await logsGET(new NextRequest('http://localhost/api/admin/points/logs?walletType=bogus'));
    expect(invalidLogsRes.status).toBe(400);

    const searchRes = await searchUsersGET(new NextRequest('http://localhost/api/admin/users/search?q=u1@test.com'));
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.users[0]).toMatchObject({
      email: 'u1@test.com',
      points: 777,
      rebatePoints: 650,
      pendingRebatePoints: 120,
      cashWalletCents: 1600,
    });

    const groupsRes = await groupsGET();
    expect(groupsRes.status).toBe(200);
    const groupsJson = await groupsRes.json();
    const activeGroup = groupsJson.groups.find((g: { id: string }) => g.id === 'grp_active');
    expect(activeGroup).toMatchObject({
      id: 'grp_active',
      points: 333,
      cashWalletCents: 3500,
      rebatePoints: 0,
    });

    // Strict ledger vs balance conservation check (0 diff)
    const db = getTestDb();
    const userRebateSum = (db.prepare(`SELECT COALESCE(SUM(rebate_points), 0) AS s FROM User`).get() as { s: number }).s;
    const logRebateSum = (db.prepare(`SELECT COALESCE(SUM(delta), 0) AS s FROM PointsLog WHERE wallet_type = 'rebate_points'`).get() as { s: number }).s;
    expect(userRebateSum - logRebateSum).toBe(0);

    const userCashSum = (db.prepare(`SELECT COALESCE(SUM(cash_wallet_cents), 0) AS s FROM User`).get() as { s: number }).s;
    const logUserCashSum = (db.prepare(`SELECT COALESCE(SUM(delta), 0) AS s FROM PointsLog WHERE wallet_type = 'cash_wallet'`).get() as { s: number }).s;
    expect(userCashSum - logUserCashSum).toBe(0);

    const groupCashSum = (db.prepare(`SELECT COALESCE(SUM(cash_wallet_cents), 0) AS s FROM ResearchGroup`).get() as { s: number }).s;
    const logGroupCashSum = (db.prepare(`SELECT COALESCE(SUM(delta), 0) AS s FROM GroupPointsLog WHERE wallet_type = 'cash_wallet'`).get() as { s: number }).s;
    expect(groupCashSum - logGroupCashSum).toBe(0);
  });
});
