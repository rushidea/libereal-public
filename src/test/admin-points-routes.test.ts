import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { GET as logs } from '@/app/api/admin/points/logs/route';
import { GET as redemptions } from '@/app/api/admin/points/redemptions/route';
import { PATCH as patchRedemption } from '@/app/api/admin/points/redemptions/[id]/route';
import { GET as products, POST as createProduct } from '@/app/api/admin/points/products/route';
import { PATCH as patchProduct, DELETE as deleteProduct } from '@/app/api/admin/points/products/[id]/route';
import { POST as adjust } from '@/app/api/admin/points/adjust/route';
import { POST as inject } from '@/app/api/admin/points/inject/route';
import { closeTestDb, getTestDb, seedUser } from './db-helpers';

const auth = vi.hoisted(() => ({ requireAdmin: vi.fn(), consumeGrant: vi.fn() }));
vi.mock('@/lib/session', () => ({ requireAdmin: auth.requireAdmin }));
vi.mock('@/lib/security/security-step-up', () => ({ consumeSecurityStepUpGrant: auth.consumeGrant }));

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const product = { name: '示例礼遇', category: 'tool', pointsCost: 20, stock: 4 };
const admin = { id: 'admin', email: 'admin@example.test', sessionId: 'session' };

function request(path: string, method = 'GET', body?: object, token?: string) {
  return new NextRequest(`http://localhost/api/admin/points/${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'x-step-up-token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function seedProduct(id = 'p1', isActive = 1) {
  getTestDb().prepare(`
    INSERT INTO PointsProduct (id, name, category, pointsCost, stock, isActive, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(id, product.name, product.category, product.pointsCost, product.stock, isActive);
}

function seedRedemption(id: string, status: string, productName = product.name, trackingNumber = 'TEST-17') {
  getTestDb().prepare(`
    INSERT INTO PointsRedemption (id, userId, productId, productName, pointsCost, status, trackingNumber, createdAt, updatedAt)
    VALUES (?, 'user-1', 'p1', ?, 20, ?, ?, datetime('now'), datetime('now'))
  `).run(id, productName, status, trackingNumber);
}

function requireGrant() {
  auth.requireAdmin.mockImplementation(async (permission, options) => (
    permission === 'points.write' && !options?.skipStepUp && options?.token !== 'grant'
      ? NextResponse.json({ error: 'Recent MFA verification required' }, { status: 403 })
      : admin
  ));
}

beforeAll(() => {
  // The shared legacy fixture predates removal of this required column from PointsProduct.
  getTestDb().exec('ALTER TABLE PointsProduct DROP COLUMN updatedAt');
});

beforeEach(() => {
  const db = getTestDb();
  db.exec(`
    DELETE FROM PointsRedemption; DELETE FROM PointsProduct; DELETE FROM PointsLog;
    DELETE FROM GroupPointsLog; DELETE FROM ResearchGroup; DELETE FROM AuditLog; DELETE FROM User;
  `);
  seedUser(db, { id: 'user-1', email: 'buyer@example.test', name: '合成用户', points: 100 });
  auth.requireAdmin.mockReset().mockResolvedValue(admin);
  auth.consumeGrant.mockReset().mockResolvedValue(true);
});
afterAll(closeTestDb);

describe('admin points read routes', () => {
  it('combines log text/type filters and pagination, preserving current and legacy undo links', async () => {
    const db = getTestDb();
    db.exec(`
      INSERT INTO PointsLog (id, userId, delta, type, reason, createdAt) VALUES
        ('first', 'user-1', 2, 'admin_adjust', '合成校正', '2026-01-01'),
        ('second', 'user-1', 3, 'admin_adjust', '合成校正', '2026-01-02'),
        ('earn', 'user-1', 4, 'order_credit', '合成校正', '2026-01-03');
      INSERT INTO PointsLog (id, userId, delta, type, relatedId, undoOfId, createdAt) VALUES
        ('undo-old', 'user-1', -2, 'admin_undo', 'first', NULL, '2026-01-04'),
        ('undo-new', 'user-1', -3, 'admin_undo', NULL, 'second', '2026-01-05');
    `);
    const response = await logs(request('logs?q=合成校正&type=admin_adjust&page=2&pageSize=1'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      total: 2, page: 2, pageSize: 1, logs: [{ id: 'first', isUndone: true, userEmail: 'buyer@example.test' }],
    });
    for (const query of ['buyer@example.test', '合成用户', 'user-1']) {
      const result = await logs(request(`logs?q=${query}&type=admin_adjust&limit=1`));
      expect(await result.json()).toMatchObject({ pageSize: 1, logs: [{ id: 'second', isUndone: true }] });
    }
    expect(await (await logs(request('logs?userId=missing'))).json()).toMatchObject({ total: 0, logs: [] });
    expect(await (await logs(request('logs?type=earn'))).json()).toMatchObject({ total: 1, logs: [{ id: 'earn', isUndone: false }] });
    expect(auth.requireAdmin).toHaveBeenCalledWith('points.read');
  });

  it('queries the group ledger for the group filter and returns actor context', async () => {
    getTestDb().exec(`
      INSERT INTO ResearchGroup (id, name, updatedAt) VALUES ('g1', '示例课题组', datetime('now'));
      INSERT INTO GroupPointsLog (id, groupId, delta, type, reason, actorUserId)
      VALUES ('group-log', 'g1', 3, 'admin_inject', '专用流水', 'user-1');
    `);
    const result = await logs(request('logs?type=group&q=专用'));
    expect(await result.json()).toMatchObject({
      total: 1, logs: [{ id: 'group-log', groupName: '示例课题组', type: 'group_admin_inject', userName: '合成用户', isUndone: false }],
    });
  });

  it('merges personal and research group logs for all types, walletType=cash_wallet, pagination, and group name search', async () => {
    getTestDb().exec(`
      INSERT INTO ResearchGroup (id, name, updatedAt) VALUES ('g1', '黄茂pi课题组', datetime('now'));
      INSERT INTO PointsLog (id, userId, delta, type, wallet_type, reason, createdAt) VALUES
        ('u-green', 'user-1', 100, 'admin_adjust', 'rebate_points', '个人绿分', '2026-12-15 23:34:53'),
        ('u-blue', 'user-1', 500, 'admin_inject', 'cash_wallet', '个人蓝分', '2026-12-15 23:40:00');
      INSERT INTO GroupPointsLog (id, groupId, delta, type, wallet_type, reason, actorUserId, createdAt) VALUES
        ('g-legacy', 'g1', 100, 'admin_inject', 'legacy', '历史课题组注入', NULL, '2026-08-15 13:10:11'),
        ('g-blue', 'g1', 1000, 'admin_inject', 'cash_wallet', '课题组测试注入', 'user-1', '2026-12-15 23:59:30'),
        ('g-blue-rev', 'g1', -200, 'admin_inject_reverse', 'cash_wallet', '课题组冲红', 'user-1', '2026-12-16 00:01:00');
    `);

    const page1 = await (await logs(request('logs?page=1&pageSize=2'))).json();
    expect(page1).toMatchObject({ total: 5, page: 1, pageSize: 2 });
    expect(page1.logs.map((l: { id: string; type: string }) => [l.id, l.type])).toEqual([
      ['g-blue-rev', 'group_admin_inject_reverse'],
      ['g-blue', 'group_admin_inject'],
    ]);

    const page2 = await (await logs(request('logs?page=2&pageSize=2'))).json();
    expect(page2).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(page2.logs.map((l: { id: string; type: string }) => [l.id, l.type])).toEqual([
      ['u-blue', 'admin_inject'],
      ['u-green', 'admin_adjust'],
    ]);

    const page3 = await (await logs(request('logs?page=3&pageSize=2'))).json();
    expect(page3).toMatchObject({ total: 5, page: 3, pageSize: 2 });
    expect(page3.logs.map((l: { id: string; type: string }) => [l.id, l.type])).toEqual([
      ['g-legacy', 'group_admin_inject'],
    ]);

    const cashAll = await (await logs(request('logs?walletType=cash_wallet'))).json();
    expect(cashAll.total).toBe(3);
    expect(cashAll.logs.map((l: { id: string }) => l.id)).toEqual(['g-blue-rev', 'g-blue', 'u-blue']);

    const byGroupName = await (await logs(request('logs?q=黄茂pi'))).json();
    expect(byGroupName.total).toBe(3);
    expect(byGroupName.logs.every((l: { groupName?: string }) => l.groupName === '黄茂pi课题组')).toBe(true);

    const groupOnly = await (await logs(request('logs?type=group'))).json();
    expect(groupOnly.total).toBe(3);
    expect(groupOnly.logs.map((l: { id: string }) => l.id)).toEqual(['g-blue-rev', 'g-blue', 'g-legacy']);
  });

  it('paginates searched redemptions and counts all statuses within the search', async () => {
    seedProduct();
    seedRedemption('r1', 'pending');
    seedRedemption('r2', 'pending');
    seedRedemption('r3', 'processing');
    seedRedemption('r4', 'cancelled', '其他礼遇', 'OTHER');
    const response = await redemptions(request('redemptions?q=TEST-17&status=pending&page=2&pageSize=1'));
    expect(await response.json()).toMatchObject({
      total: 2, page: 2, pageSize: 1,
      counts: { all: 3, pending: 2, processing: 1, shipped: 0, completed: 0, cancelled: 0 },
      redemptions: [{ id: 'r1', userName: '合成用户' }],
    });
    for (const q of ['buyer@example.test', '合成用户', '示例礼遇']) {
      const result = await redemptions(request(`redemptions?q=${q}&limit=1`));
      const data = await result.json();
      expect(data.redemptions).toHaveLength(1);
      expect(data.total).toBe(q === '示例礼遇' ? 3 : 4);
    }
  });

  it('returns read permission failures unchanged on all three lists', async () => {
    const forbidden = NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    auth.requireAdmin.mockResolvedValue(forbidden);
    for (const read of [logs, redemptions, products]) expect(await read(request('read'))).toBe(forbidden);
  });
});

describe('redemption changes', () => {
  it('requires MFA and saves adminNote and processing status only after a consumed header grant', async () => {
    seedProduct();
    seedRedemption('r1', 'pending');
    requireGrant();
    const body = { adminNote: '合成处理备注', status: 'processing', trackingNumber: '' };
    const denied = await patchRedemption(request('redemptions/r1', 'PATCH', body), params('r1'));
    expect(denied.status).toBe(403);
    expect(getTestDb().prepare('SELECT adminNote, status FROM PointsRedemption WHERE id=?').get('r1'))
      .toEqual({ adminNote: null, status: 'pending' });
    const result = await patchRedemption(request('redemptions/r1', 'PATCH', body, 'grant'), params('r1'));
    expect(result.status).toBe(200);
    expect(auth.consumeGrant).toHaveBeenCalledWith('grant', { userId: 'admin', sessionId: 'session', action: 'admin_sensitive' });
    expect(getTestDb().prepare('SELECT adminNote, status, trackingNumber FROM PointsRedemption WHERE id=?').get('r1'))
      .toEqual({ adminNote: '合成处理备注', status: 'processing', trackingNumber: null });
  });

  it('blocks a status reversal after refund while allowing a note update', async () => {
    seedProduct();
    seedRedemption('r1', 'cancelled');
    getTestDb().exec('UPDATE PointsRedemption SET pointsReturned=1');
    const revert = await patchRedemption(request('redemptions/r1', 'PATCH', { status: 'processing' }), params('r1'));
    expect(revert.status).toBe(409);
    const note = await patchRedemption(request('redemptions/r1', 'PATCH', { adminNote: '已核对' }), params('r1'));
    expect(note.status).toBe(200);
    expect(getTestDb().prepare('SELECT adminNote, status FROM PointsRedemption').get()).toEqual({ adminNote: '已核对', status: 'cancelled' });
  });
});

describe('points product management', () => {
  it('lists active products by default and includes inactive products when requested', async () => {
    seedProduct('p1');
    seedProduct('p2', 0);
    expect(await (await products(request('products'))).json()).toMatchObject({ products: [{ id: 'p1', isActive: true }] });
    const result = await products(request('products?includeInactive=true'));
    expect((await result.json()).products).toHaveLength(2);
  });

  it.each([{ name: ' ' }, { category: 'unknown' }, { pointsCost: 4.5 }, { pointsCost: '12test' }, { stock: -2 }, { stock: 0.5 }])(
    'rejects invalid create fields %j',
    async (overrides) => {
      expect((await createProduct(request('products', 'POST', { ...product, ...overrides }))).status).toBe(400);
      expect(getTestDb().prepare('SELECT count(*) AS count FROM PointsProduct').get()).toEqual({ count: 0 });
    },
  );

  it('authenticates before parsing malformed JSON and reports bad JSON to authorized admins', async () => {
    const invalid = () => new NextRequest('http://localhost/api/admin/points/products', { method: 'POST', body: '{' });
    auth.requireAdmin.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
    expect((await createProduct(invalid())).status).toBe(401);
    expect((await createProduct(invalid())).status).toBe(400);
  });

  it('uses body grants for create and update, and header grants for delete', async () => {
    requireGrant();
    expect((await createProduct(request('products', 'POST', product))).status).toBe(403);
    const created = await createProduct(request('products', 'POST', { ...product, stepUpToken: ' grant ' }));
    expect(created.status).toBe(200);
    const { id } = await created.json();
    expect((await patchProduct(request('products/id', 'PATCH', { stock: 0 }), params(id))).status).toBe(403);
    expect((await patchProduct(request('products/id', 'PATCH', { stock: -2, stepUpToken: 'grant' }), params(id))).status).toBe(400);
    const patch = await patchProduct(request('products/id', 'PATCH', { stock: '0', isActive: 0, metadata: { example: true }, stepUpToken: 'grant' }), params(id));
    expect(patch.status).toBe(200);
    expect(getTestDb().prepare('SELECT stock, metadata, isActive FROM PointsProduct WHERE id=?').get(id))
      .toEqual({ stock: 0, metadata: '{"example":true}', isActive: 0 });
    expect((await deleteProduct(request('products/id', 'DELETE'), params(id))).status).toBe(403);
    auth.consumeGrant.mockResolvedValueOnce(false);
    expect((await deleteProduct(request('products/id', 'DELETE', undefined, 'grant'), params(id))).status).toBe(403);
    expect((await deleteProduct(request('products/id', 'DELETE', undefined, 'grant'), params(id))).status).toBe(200);
    expect(getTestDb().prepare('SELECT id FROM PointsProduct WHERE id=?').get(id)).toBeUndefined();
  });

  it.each(['pending', 'processing', 'shipped'])('blocks deletion with a %s redemption', async (status) => {
    seedProduct();
    seedRedemption('r1', status);
    const response = await deleteProduct(request('products/p1', 'DELETE'), params('p1'));
    expect(response.status).toBe(400);
    expect(getTestDb().prepare('SELECT id FROM PointsProduct WHERE id=?').get('p1')).toEqual({ id: 'p1' });
  });

  it.each([
    '{',
    [],
    { variants: 'bad' },
    { variants: [{ name: '', cost: 100 }] },
    { variants: [{ name: 'A', cost: 0 }] },
    { variants: [{ name: 'A', cost: -5 }] },
    { variants: [{ name: 'A', cost: 1.5 }] },
    { variants: [{ name: 'A', cost: 1 }, { name: 'B', cost: 2 }, { name: 'C', cost: 3 }, { name: 'D', cost: 4 }] },
  ])('rejects invalid metadata on create and patch: %j', async (metadata) => {
    expect((await createProduct(request('products', 'POST', { ...product, metadata }))).status).toBe(400);
    seedProduct('p-meta');
    expect((await patchProduct(request('products/p-meta', 'PATCH', { metadata }), params('p-meta'))).status).toBe(400);
  });

  it('normalizes valid metadata variants while preserving unknown keys', async () => {
    const created = await createProduct(request('products', 'POST', {
      ...product,
      metadata: { subcategory: '工具', variants: [{ name: ' 标准 ', cost: '3000' }] },
    }));
    expect(created.status).toBe(200);
    const { id } = await created.json();
    const row = getTestDb().prepare('SELECT metadata FROM PointsProduct WHERE id=?').get(id) as { metadata: string };
    expect(JSON.parse(row.metadata)).toEqual({
      subcategory: '工具',
      variants: [{ name: '标准', cost: 3000 }],
    });
  });
});

it('permits an exact email target with points.write, without a customer search request', async () => {
  const adjustment = await adjust(request('adjust', 'POST', { email: 'buyer@example.test', delta: 3 }));
  expect(adjustment.status).toBe(200);
  const injection = await inject(request('inject', 'POST', { email: 'BUYER@example.test', targetType: 'personal', points: 2 }));
  expect(injection.status).toBe(200);
  expect(getTestDb().prepare('SELECT points, rebate_points AS rebatePoints, cash_wallet_cents AS cashWalletCents FROM User WHERE id=?').get('user-1')).toEqual({
    points: 100,
    rebatePoints: 3,
    cashWalletCents: 2,
  });
  expect(auth.requireAdmin.mock.calls.every(([permission]) => permission === 'points.write')).toBe(true);
});
