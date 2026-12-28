import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { GET, POST } from '@/app/api/admin/research-groups/route';
import { PATCH } from '@/app/api/admin/research-groups/[id]/route';
import { closeTestDb, getTestDb, seedUser } from './db-helpers';

const security = vi.hoisted(() => ({ requireAdmin: vi.fn(), consumeGrant: vi.fn() }));
vi.mock('@/lib/session', () => ({ requireAdmin: security.requireAdmin }));
vi.mock('@/lib/security/security-step-up', () => ({ consumeSecurityStepUpGrant: security.consumeGrant }));

const admin = { id: 'admin', email: 'admin@example.test', sessionId: 'session' };

function request(method: string, body: object, grant?: string) {
  return new NextRequest('http://localhost/api/admin/research-groups', {
    method,
    headers: { 'Content-Type': 'application/json', ...(grant ? { 'x-step-up-token': grant } : {}) },
    body: JSON.stringify(body),
  });
}

function patch(body: object, id = 'g1', grant?: string) {
  return PATCH(request('PATCH', body, grant), { params: Promise.resolve({ id }) });
}

function seedGroup(status = 'pending', locked = 0, id = 'g1') {
  getTestDb().prepare('INSERT INTO ResearchGroup (id, name, status, locked, updatedAt) VALUES (?, ?, ?, ?, datetime(\'now\'))')
    .run(id, '示例课题组', status, locked);
}

function requireGrant() {
  security.requireAdmin.mockImplementation(async (permission, options) => (
    permission === 'points.write' && !options?.skipStepUp && options?.token !== 'grant'
      ? NextResponse.json({ error: 'Recent MFA verification required' }, { status: 403 })
      : admin
  ));
}

beforeEach(() => {
  const db = getTestDb();
  db.exec('DELETE FROM ResearchGroupMember; DELETE FROM GroupPointsLog; DELETE FROM ResearchGroup; DELETE FROM User');
  seedUser(db, { id: 'owner', name: '示例负责人', email: 'owner@example.test' });
  seedUser(db, { id: 'member', name: '示例成员', email: 'member@example.test' });
  security.requireAdmin.mockReset().mockResolvedValue(admin);
  security.consumeGrant.mockReset().mockResolvedValue(true);
});
afterAll(closeTestDb);

describe('admin research groups', () => {
  it('requires points.read and returns members and the ledger count', async () => {
    seedGroup();
    getTestDb().exec(`
      INSERT INTO ResearchGroupMember (id, groupId, userId, role) VALUES ('m1', 'g1', 'owner', 'owner');
      INSERT INTO GroupPointsLog (id, groupId, delta, type) VALUES ('l1', 'g1', 2, 'admin_inject');
    `);
    const response = await GET();
    expect(security.requireAdmin).toHaveBeenCalledWith('points.read');
    expect(await response.json()).toMatchObject({
      groups: [{ id: 'g1', memberCount: 1, logCount: 1, members: [{ role: 'owner', user: { email: 'owner@example.test' } }] }],
    });
    const denied = NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    security.requireAdmin.mockResolvedValueOnce(denied);
    expect(await GET()).toBe(denied);
  });

  it('blocks POST and PATCH for points.read-only admins before processing a grant', async () => {
    seedGroup();
    const denied = NextResponse.json({ error: 'Forbidden', requiredPermission: 'points.write' }, { status: 403 });
    security.requireAdmin.mockResolvedValue(denied);
    expect(await POST(request('POST', { name: '示例', ownerUserId: 'owner', stepUpToken: 'grant' }))).toBe(denied);
    expect(await patch({ action: 'reject' }, 'g1', 'grant')).toBe(denied);
    expect(security.consumeGrant).not.toHaveBeenCalled();
    expect(getTestDb().prepare('SELECT id FROM ResearchGroup').all()).toEqual([{ id: 'g1' }]);
  });

  it('creates an active, locked group with an owner after MFA', async () => {
    requireGrant();
    const body = { name: ' 示例新组 ', ownerEmail: 'OWNER@example.test' };
    expect((await POST(request('POST', body))).status).toBe(403);
    security.consumeGrant.mockResolvedValueOnce(false);
    expect((await POST(request('POST', { ...body, stepUpToken: 'grant' }))).status).toBe(403);
    expect(getTestDb().prepare('SELECT id FROM ResearchGroup').all()).toEqual([]);
    const result = await POST(request('POST', { ...body, stepUpToken: 'grant' }));
    expect(result.status).toBe(201);
    const group = await result.json();
    expect(group).toMatchObject({ name: '示例新组', status: 'active', locked: true });
    expect(getTestDb().prepare('SELECT userId, role FROM ResearchGroupMember WHERE groupId=?').get(group.id))
      .toEqual({ userId: 'owner', role: 'owner' });
    expect((await POST(request('POST', body, 'grant'))).status).toBe(409);
  });

  it('requires MFA for PATCH and approves only pending groups', async () => {
    seedGroup();
    requireGrant();
    expect((await patch({ action: 'approve' })).status).toBe(403);
    const response = await patch({ action: 'approve' }, 'g1', 'grant');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'active', locked: true, reviewedByEmail: admin.email });
    expect(security.requireAdmin).toHaveBeenCalledWith('points.write', { token: 'grant', action: 'admin_sensitive' });
    expect(security.consumeGrant).toHaveBeenCalledWith('grant', { userId: 'admin', sessionId: 'session', action: 'admin_sensitive' });
    expect((await patch({ action: 'approve', stepUpToken: 'grant' })).status).toBe(409);
    expect((await patch({ action: 'reject', stepUpToken: 'grant' })).status).toBe(409);
  });

  it('deletes a rejected pending group only after successful step-up', async () => {
    seedGroup();
    security.consumeGrant.mockResolvedValueOnce(false);
    expect((await patch({ action: 'reject', stepUpToken: 'grant' })).status).toBe(403);
    expect(getTestDb().prepare('SELECT status FROM ResearchGroup').get()).toEqual({ status: 'pending' });
    expect(await (await patch({ action: 'reject', stepUpToken: 'grant' })).json()).toEqual({ ok: true, discarded: true });
    expect((await patch({ action: 'reject' })).status).toBe(404);
  });

  it('renames unlocked groups, rejects invalid names, and preserves locked names', async () => {
    seedGroup();
    expect((await patch({ action: 'rename', name: ' ' })).status).toBe(400);
    expect(await (await patch({ action: 'rename', name: '新名称' })).json()).toMatchObject({ name: '新名称' });
    await patch({ action: 'approve' });
    expect((await patch({ action: 'rename', name: '不可保存' })).status).toBe(409);
    expect(getTestDb().prepare('SELECT name FROM ResearchGroup').get()).toEqual({ name: '新名称' });
  });

  it('archives and restores active groups, blocking pending groups and archived membership adds', async () => {
    seedGroup();
    expect((await patch({ action: 'set_status', status: 'archived' })).status).toBe(409);
    await patch({ action: 'approve' });
    expect(await (await patch({ action: 'set_status', status: 'archived' })).json()).toMatchObject({ status: 'archived', locked: true });
    expect((await patch({ action: 'add_member', userId: 'member' })).status).toBe(409);
    expect(await (await patch({ action: 'set_status', status: 'active' })).json()).toMatchObject({ status: 'active', locked: true });
  });

  it('adds and removes a member, rejects duplicates and protects the owner', async () => {
    seedGroup();
    expect((await patch({ action: 'add_member', userId: 'member' })).status).toBe(409);
    await patch({ action: 'approve' });
    getTestDb().exec("INSERT INTO ResearchGroupMember (id, groupId, userId, role) VALUES ('m1', 'g1', 'owner', 'owner')");
    expect(await (await patch({ action: 'add_member', email: 'member@example.test' })).json())
      .toMatchObject({ role: 'member', user: { id: 'member' } });
    expect((await patch({ action: 'add_member', userId: 'member' })).status).toBe(409);
    expect((await patch({ action: 'remove_member', userId: 'owner' })).status).toBe(400);
    expect(await (await patch({ action: 'remove_member', email: 'member@example.test' })).json()).toEqual({ ok: true });
    expect((await patch({ action: 'remove_member', userId: 'member' })).status).toBe(404);
    expect((await patch({ action: 'unknown' })).status).toBe(400);
    expect(getTestDb().prepare('SELECT userId FROM ResearchGroupMember').all()).toEqual([{ userId: 'owner' }]);
  });

  it('blocks removing a member or archiving a group while group blue points collateral is locked', async () => {
    const db = getTestDb();
    seedGroup('active', 1);
    db.exec(`
      UPDATE ResearchGroup SET cash_wallet_cents = 1000000 WHERE id = 'g1';
      INSERT INTO ResearchGroupMember (id, groupId, userId, role) VALUES ('m1', 'g1', 'owner', 'owner');
      INSERT INTO ResearchGroupMember (id, groupId, userId, role) VALUES ('m2', 'g1', 'member', 'member');
      INSERT INTO CreditAccount (id, userId, baseLimit, usedAmount, status, updatedAt) VALUES ('ca-m', 'member', 5000, 12000, 'active', datetime('now'));
    `);

    const removeRes = await patch({ action: 'remove_member', userId: 'member' });
    expect(removeRes.status).toBe(409);
    await expect(removeRes.json()).resolves.toMatchObject({ error: expect.stringContaining('¥7,000.00') });

    const archiveRes = await patch({ action: 'set_status', status: 'archived' });
    expect(archiveRes.status).toBe(409);
    await expect(archiveRes.json()).resolves.toMatchObject({ error: expect.stringContaining('¥7,000.00') });

    // Once usedAmount drops within permanent limit, both actions succeed
    db.exec(`UPDATE CreditAccount SET usedAmount = 5000 WHERE id = 'ca-m'`);
    expect((await patch({ action: 'remove_member', userId: 'member' })).status).toBe(200);
    expect((await patch({ action: 'set_status', status: 'archived' })).status).toBe(200);
  });
});
