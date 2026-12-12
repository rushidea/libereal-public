// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';
import { TIERS } from '@/lib/discount';
import { GET as list, POST as create } from '@/app/api/admin/users/route';
import { GET as meta } from '@/app/api/admin/users/meta/route';
import { GET as detail, PATCH as edit } from '@/app/api/admin/users/[id]/route';
import { POST as batch } from '@/app/api/admin/users/batch/route';
import { POST as recalc } from '@/app/api/admin/users/[id]/recalculate-tier/route';
import { PATCH as credit } from '@/app/api/admin/users/[id]/credit/route';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(), requireAdminStepUp: vi.fn(), consume: vi.fn(),
}));
vi.mock('@/lib/session', () => mocks);
vi.mock('@/lib/security/security-step-up', () => ({ consumeSecurityStepUpGrant: mocks.consume }));
vi.mock('@/lib/admin-mfa-settings', () => ({ isAdminMfaScenarioEnabled: async () => true }));

const admin = { id: 'op', email: 'op@example.test', role: 'admin', sessionId: 's' };
const url = 'http://localhost/api/admin/users';
const context = { params: Promise.resolve({ id: 'u' }) };
const req = (data: object, token?: string) => new NextRequest(url, {
  method: 'POST', headers: token ? { 'x-step-up-token': token } : {}, body: JSON.stringify(data),
});
const deny = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });
const readOnly = () => mocks.requireAdmin.mockImplementation(async (key: string) => key === 'customers.read' ? admin : deny());

describe('admin users workbench', () => {
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db, admin.id, admin.email);
    seedUser(db, { id: 'u', email: 'Mixed@Example.test', phone: '5551234', name: 'Alex', institution: 'Central Institute', points: 24 });
    seedUser(db, { id: 'v', email: 'v@example.test' });
    db.exec(`
      INSERT INTO DiscountTemplate(id,name,discountRate,brandDiscounts,description,createdAt,updatedAt)
        VALUES('t','Template A',0.9,'{}','private formula',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
      UPDATE User SET password='secret', brandDiscounts='{"costPrice":1}', sourceTemplateId='t',
        approvalStatus='pending',isNewUser=1,createdAt='2020-01-01T00:00:00Z' WHERE id='u';
      UPDATE User SET approvalStatus='approved',isNewUser=0 WHERE id!='u';
    `);
    vi.resetAllMocks();
    mocks.requireAdmin.mockResolvedValue(admin);
    mocks.requireAdminStepUp.mockResolvedValue(admin);
    mocks.consume.mockResolvedValue(true);
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(closeTestDb);

  it('searches the entire directory before pagination, including phone and structured fields', async () => {
    readOnly();
    const db = getTestDb();
    db.exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<505)
      INSERT INTO User (id,email,updatedAt) SELECT 'extra'||x,'extra'||x||'@example.test',CURRENT_TIMESTAMP FROM n;`);
    for (const q of ['aLeX', 'mixed@EXAMPLE', '55512', 'CENTRAL']) {
      const result = await (await list(new Request(url + '?pageSize=1&q=' + q))).json();
      expect(result).toMatchObject({ total: 1, page: 1, pageSize: 1, users: [{ id: 'u', sourceTemplateName: 'Template A' }] });
      expect(JSON.stringify(result)).not.toMatch(/costPrice|formula|password|secret|brandDiscounts/);
    }
    const second = await (await list(new Request(url + '?page=2&pageSize=10&search=extra'))).json();
    expect(second.total).toBe(505);
    expect(second.users).toHaveLength(10);
    expect(second.stats.total).toBe(508);
    const options = await (await meta()).json();
    expect(options.tiers).toEqual(TIERS);
    expect(options.templates).toEqual([{ id: 't', name: 'Template A' }]);
  });

  it('combines membership, credit and lifecycle filters with global counts and safe detail', async () => {
    readOnly();
    getTestDb().exec(`
      INSERT INTO organizations(id,name,status,owner_user_id) VALUES('o','Lab','active','v');
      INSERT INTO organization_members(id,organization_id,user_id,status) VALUES('m','o','u','active');
      INSERT INTO ResearchGroup(id,name,updatedAt) VALUES('g','Team',CURRENT_TIMESTAMP);
      INSERT INTO ResearchGroupMember(id,groupId,userId) VALUES('gm','g','u');
      UPDATE User SET isFrozen=1, deactivatedAt=CURRENT_TIMESTAMP, tierBelowSince=CURRENT_TIMESTAMP WHERE id='u';
      INSERT INTO CreditAccount(id,userId,baseLimit,usedAmount,status,statusSource,updatedAt)
        VALUES('c','u',50,11,'paused','manual',CURRENT_TIMESTAMP);
      INSERT INTO "Order"(id,email,customerId,subtotal,total,status,paidAt,updatedAt)
        VALUES('order','u@example.test','u',15,11,'completed',datetime('now','-1 day'),CURRENT_TIMESTAMP);
      INSERT INTO AccountReceivable(id,orderId,userId,amount,status,dueAt,confirmedAt,updatedAt)
        VALUES('ar','order','u',11,'open',datetime('now','-2 days'),CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
      INSERT INTO AuditLog(id,action,resource,targetType,targetId,afterData) VALUES('a','edit','customers','User','u','secret');
    `);
    const filters = '?approvalStatus=pending&role=customer&tier=standard&frozen=true&deactivated=deactivated&creditStatus=suspended&overdue=true&sourceTemplateId=t&organizationId=o';
    const json = await (await list(new Request(url + filters))).json();
    expect(json).toMatchObject({
      total: 1, stats: { total: 3, pendingApproval: 1, frozen: 1, deactivated: 1, overdueCredit: 1, inRetention: 1 },
      users: [{ id: 'u', spend24m: 11, pointsBalance: 24, organization: { id: 'o' }, isOrganizationLeader: false,
        group: { name: 'Team' }, creditAccount: { limit: 50, used: 11, overdueBalance: 11, statusSource: 'manual' } }],
    });
    const result = await (await detail(new NextRequest(url), context)).json();
    expect(result.user).toMatchObject({ receivables: [{ id: 'ar' }], auditLogs: [{ action: 'edit' }], sourceTemplateName: 'Template A' });
    expect(JSON.stringify(result)).not.toMatch(/costPrice|formula|password|secret|brandDiscounts/);
    expect((await (await list(new Request(url + '?deactivated=active&creditStatus=normal'))).json()).total).toBe(2);
  });

  it('rejects read-only approval and role escalation, then accepts a permitted promotion with echoed false', async () => {
    readOnly();
    expect((await edit(req({ approvalStatus: 'approved' }), context)).status).toBe(403);
    expect((await batch(req({ action: 'approve', userIds: ['u'] }))).status).toBe(403);
    expect((await recalc(req({}), context)).status).toBe(403);
    mocks.requireAdmin.mockImplementation(async key => key === 'roles.manage' ? deny() : admin);
    const promote = () => edit(req({ role: 'admin', isFrozen: false, approvalStatus: 'approved' }), context);
    expect((await promote()).status).toBe(403);
    expect(getTestDb().prepare("SELECT role, approvalStatus FROM User WHERE id='u'").get()).toEqual({ role: 'customer', approvalStatus: 'pending' });
    mocks.requireAdmin.mockResolvedValue(admin);
    expect(await (await promote()).json()).toMatchObject({ user: { role: 'admin', isFrozen: false, isNewUser: false } });
    expect((await batch(req({ action: 'reject', userIds: ['u', 'v'] }))).status).toBe(403);
  });

  it('synchronizes new-user state on rejection, reopening, and approval', async () => {
    const response = await create(req({ email: 'rejected@example.test', password: 'password123', approvalStatus: 'rejected' }));
    expect(response.status).toBe(201);
    const { user } = await response.json();
    expect(user).toMatchObject({ isNewUser: false, approvalStatus: 'rejected' });
    for (const status of ['pending', 'approved']) {
      const changed = await edit(req({ approvalStatus: status, isNewUser: status !== 'pending' }), { params: Promise.resolve({ id: user.id }) });
      expect(await changed.json()).toMatchObject({ user: { isNewUser: status === 'pending', approvalStatus: status } });
    }
  });

  it('blocks promotion of a restricted customer when the request omits the restriction', async () => {
    getTestDb().exec("UPDATE User SET isBlacklisted=1 WHERE id='u'");
    expect((await edit(req({ role: 'admin' }), context)).status).toBe(403);
  });

  it('requires recent MFA for batch, role changes and forced recalculation, consumes grants only once', async () => {
    vi.stubEnv('MFA_ADMIN_REQUIRED', 'true');
    mocks.requireAdminStepUp.mockResolvedValue(deny());
    const approve = { action: 'approve', userIds: ['u'] };
    expect((await batch(req(approve))).status).toBe(403);
    expect((await recalc(req({}), context)).status).toBe(403);
    expect((await create(req({ role: 'admin', email: 'new@example.test', password: 'password123' }))).status).toBe(403);
    expect((await edit(req({ role: 'admin' }), context)).status).toBe(403);
    mocks.consume.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await batch(req(approve, 'grant'))).status).toBe(200);
    expect(mocks.consume).toHaveBeenCalledWith('grant', { action: 'admin_sensitive', sessionId: 's', userId: 'op' });
    expect((await batch(req({ ...approve, action: 'reject', stepUpToken: 'grant' }))).status).toBe(403);
    expect((await credit(req({ overrideLimit: 20, stepUpToken: 'finance' }), context)).status).toBe(200);
    expect(mocks.requireAdmin).toHaveBeenCalledWith('finance.write', { token: 'finance', action: 'admin_sensitive' });
  });

  it('blocks an active leader atomically and revokes sessions without changing the freeze flag', async () => {
    const db = getTestDb();
    db.exec(`INSERT INTO organizations(id,name,status,owner_user_id) VALUES('o','Lab','active','u');
      INSERT INTO user_sessions(id,user_id,session_id) VALUES('s','u','old');
      UPDATE User SET isFrozen=1 WHERE id='u';`);
    for (const res of [await batch(req({ userIds: ['v','u'], action: 'deactivate' })), await edit(req({ deactivated: true }), context)]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: 'ORGANIZATION_LEADER_DEACTIVATION_BLOCKED' });
    }
    expect(db.prepare('SELECT COUNT(*) FROM User WHERE deactivatedAt IS NOT NULL').pluck().get()).toBe(0);
    expect(db.prepare('SELECT COUNT(*) FROM AuditLog').pluck().get()).toBe(0);
    db.exec("UPDATE organizations SET status='archived'");
    const response = await edit(req({ deactivated: true, deactivatedReason: 'Requested' }), context);
    expect(await response.json()).toMatchObject({ user: { deactivatedAt: expect.any(String), deactivatedReason: 'Requested', isFrozen: true } });
    expect((await batch(req({ userIds: ['u'], action: 'reactivate' }))).status).toBe(200);
    expect(db.prepare("SELECT deactivatedAt,deactivatedReason,isFrozen FROM User WHERE id='u'").get())
      .toEqual({ deactivatedAt: null, deactivatedReason: null, isFrozen: 1 });
    expect(db.prepare("SELECT revoked_at FROM user_sessions WHERE id='s'").pluck().get()).toBeTruthy();
  });

  it('writes one audit and notice per changed user and supports assigning and clearing templates', async () => {
    const db = getTestDb();
    for (const action of ['reject', 'freeze', 'unfreeze', 'assign_template', 'clear_template', 'deactivate', 'reactivate']) {
      const result = await batch(req({ action, userIds: ['u', 'v', 'u'], templateId: 't' }));
      expect(result.status).toBe(200);
      if (action === 'assign_template') expect(db.prepare("SELECT sourceTemplateId,discountRate FROM User WHERE id='v'").get())
        .toEqual({ sourceTemplateId: 't', discountRate: 0.9 });
    }
    expect(db.prepare('SELECT count(*) FROM AuditLog').pluck().get()).toBe(14);
    expect(db.prepare('SELECT count(*) FROM Notification').pluck().get()).toBe(14);
    expect(db.prepare("SELECT sourceTemplateId,discountRate,isNewUser,approvalStatus FROM User WHERE id='u'").get())
      .toEqual({ sourceTemplateId: null, discountRate: null, isNewUser: 0, approvalStatus: 'rejected' });
  });

  it('clears template, resets manual retention and recalculates immediately with a full breakdown', async () => {
    const db = getTestDb();
    db.exec("UPDATE User SET tierBelowSince=CURRENT_TIMESTAMP,tierEvaluatedAt=CURRENT_TIMESTAMP WHERE id='u'");
    const tier = TIERS[1].name;
    expect(await (await edit(req({ sourceTemplateId: null, tier }), context)).json())
      .toMatchObject({ user: { tier, tierBelowSince: null, sourceTemplateId: null } });
    expect(db.prepare("SELECT actorId,fromTier,toTier FROM UserTierHistory WHERE reason='manual_admin'").get())
      .toEqual({ actorId: 'op', fromTier: 'standard', toTier: tier });
    for (let i = 0; i < 2; i++) {
      const result = await recalc(req({}), context);
      expect(await result.json()).toMatchObject({ previousTier: tier, newTier: tier, spend24m: 0,
        qualifiedTier: TIERS[0].name, action: expect.any(String), tierEvaluatedAt: expect.any(String),
        tierBelowSince: expect.any(String), retentionMonthsElapsed: 1, retentionMonthsRemaining: 11 });
    }
    expect(db.prepare("SELECT count(*) FROM AuditLog WHERE action='customer.tier_recalculated'").pluck().get()).toBe(2);
  });
});
