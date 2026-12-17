// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';
import { ADMIN_ROLE_DEFINITIONS } from '@/lib/admin-permissions';
import { TIERS } from '@/lib/discount';
import { GET as list, POST as create } from '@/app/api/admin/users/route';
import { GET as meta } from '@/app/api/admin/users/meta/route';
import { GET as detail, PATCH as edit } from '@/app/api/admin/users/[id]/route';
import { POST as batch } from '@/app/api/admin/users/batch/route';
import { POST as recalc } from '@/app/api/admin/users/[id]/recalculate-tier/route';
import { PATCH as credit } from '@/app/api/admin/users/[id]/credit/route';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(), getAdminPermissions: vi.fn(), requireAdminStepUp: vi.fn(), consume: vi.fn(),
  hasGrant: vi.fn(),
}));
vi.mock('@/lib/session', () => mocks);
vi.mock('@/lib/security/security-step-up', () => ({
  consumeSecurityStepUpGrant: mocks.consume,
  hasSecurityStepUpGrant: mocks.hasGrant,
}));
vi.mock('@/lib/admin-mfa-settings', () => ({ isAdminMfaScenarioEnabled: async () => true }));

const admin = { id: 'op', email: 'op@example.test', role: 'admin', sessionId: 's' };
const url = 'http://localhost/api/admin/users';
const context = { params: Promise.resolve({ id: 'u' }) };
const req = (data: object, token?: string) => new NextRequest(url, {
  method: 'POST', headers: token ? { 'x-step-up-token': token } : {}, body: JSON.stringify(data),
});
const deny = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });
const scoped = (permissions: string[]) => {
  mocks.requireAdmin.mockImplementation(async (key?: string) => !key || permissions.includes(key) ? admin : deny());
  mocks.getAdminPermissions.mockResolvedValue(permissions);
};
const readOnly = () => scoped(['customers.read']);
const financeRead = () => scoped(['customers.read', 'finance.read']);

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
    mocks.getAdminPermissions.mockResolvedValue(['customers.read', 'pricing.read', 'finance.read']);
    mocks.requireAdminStepUp.mockResolvedValue(admin);
    mocks.hasGrant.mockResolvedValue(true);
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
    expect(options.tiers).toEqual(TIERS.map(({ level, name }) => ({ level, name })));
    expect(options.templates).toEqual([{ id: 't', name: 'Template A' }]);
  });

  it('combines membership, credit and lifecycle filters with global counts and safe detail', async () => {
    financeRead();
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

  it('redacts finance and spend fields and ignores finance filters without finance.read', async () => {
    readOnly();
    const db = getTestDb();
    db.exec(`
      INSERT INTO CreditAccount(id,userId,baseLimit,usedAmount,status,statusSource,updatedAt)
        VALUES('c','u',50,11,'paused','manual',CURRENT_TIMESTAMP);
      INSERT INTO "Order"(id,email,customerId,subtotal,total,status,paidAt,updatedAt)
        VALUES('order-finance','u@example.test','u',15,11,'completed',datetime('now','-1 day'),CURRENT_TIMESTAMP);
      INSERT INTO AccountReceivable(id,orderId,userId,amount,status,dueAt,confirmedAt,updatedAt)
        VALUES('ar-finance','order-finance','u',11,'open',datetime('now','-2 days'),CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
      INSERT INTO UserTierHistory(id,userId,fromTier,toTier,rollingSpend,calculationFrom,calculationTo,reason)
        VALUES('tier-history','u','standard','plus',800,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'monthly_upgrade');
      INSERT INTO AuditLog(id,action,resource,targetType,targetId,afterData)
        VALUES('credit-audit','edit','finance','CreditAccount','c','credit secret');
    `);
    const filtered = await (await list(new Request(url + '?creditStatus=normal&overdue=true'))).json();
    expect(filtered.total).toBe(3);
    expect(filtered.stats.overdueCredit).toBeNull();
    expect(filtered.users.find(({ id }: { id: string }) => id === 'u')).toMatchObject({
      sourceTemplateName: 'Template A', spend24m: null, overdueBalance: null, creditAccount: null,
    });
    const result = await (await detail(new NextRequest(url), context)).json();
    expect(result.user).toMatchObject({ receivables: [], tierHistory: [{ rollingSpend: null }] });
    expect(result.user.auditLogs).toEqual([]);
  });

  it.each(['orders.read', 'pricing.read'])('allows spend but no credit data with %s', async permission => {
    scoped(['customers.read', permission]);
    const result = await (await detail(new NextRequest(url), context)).json();
    expect(result.user).toMatchObject({ spend24m: 0, creditAccount: null, overdueBalance: null, receivables: [] });
  });

  it('keeps spend redacted even when a customer manager recalculates a tier', async () => {
    scoped(['customers.read', 'customers.write']);
    const response = await recalc(req({}), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ spend24m: null, newTier: expect.any(String) });
  });

  it('searches active organizations by name and filters retention before paginating', async () => {
    readOnly();
    getTestDb().exec(`
      INSERT INTO organizations(id,name,status,owner_user_id) VALUES
        ('member-org','Blue Lab','active','v'),
        ('owned-org','Green Lab','active','u'),
        ('pending-org','Pending Lab','active','v');
      INSERT INTO organization_members(id,organization_id,user_id,status) VALUES
        ('member','member-org','u','active'),
        ('owner-member','owned-org','u','active'),
        ('pending','pending-org','u','pending');
      UPDATE User SET tierBelowSince=CURRENT_TIMESTAMP WHERE id='u';
    `);
    const matching = await (await list(new Request(url + '?q=lab&inRetention=true&pageSize=1'))).json();
    expect(matching).toMatchObject({ total: 1, users: [{ id: 'u' }], stats: { total: 3, inRetention: 1 } });
    const both = await (await list(new Request(url + '?q=Blue'))).json();
    expect(both.users.map(({ id }: { id: string }) => id).sort()).toEqual(['u', 'v']);
    const pending = await (await list(new Request(url + '?q=Pending'))).json();
    expect(pending.users.map(({ id }: { id: string }) => id)).toEqual(['v']);
    const { user } = await (await detail(new NextRequest(url), context)).json();
    expect(user.organizations).toEqual([
      { id: 'owned-org', name: 'Green Lab', status: 'active', isLeader: true },
      { id: 'member-org', name: 'Blue Lab', status: 'active', isLeader: false },
    ]);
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

  it('requires step-up for single-user deactivation and reactivation when admin MFA is enabled', async () => {
    vi.stubEnv('MFA_ADMIN_REQUIRED', 'true');
    mocks.requireAdminStepUp.mockImplementation(async () => NextResponse.json({ error: 'Admin MFA required' }, { status: 403 }));

    for (const deactivated of [true, false]) {
      const payload = { deactivated, deactivatedReason: 'Requested' };
      const response = await edit(req(payload), context);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Admin MFA required' });
      const verified = await edit(req({ ...payload, stepUpToken: 'lifecycle-grant' }), context);
      expect(verified.status).toBe(200);
      expect(await verified.json()).toMatchObject({ user: { deactivatedAt: deactivated ? expect.any(String) : null } });
    }
    expect(mocks.consume).toHaveBeenCalledTimes(2);
  });

  it('allows finance staff pricing-only batch and patch changes without customers.write', async () => {
    scoped(['customers.read', 'pricing.read', 'pricing.write', 'finance.read', 'finance.write']);
    const db = getTestDb();
    db.exec("UPDATE User SET sourceTemplateId=NULL WHERE id='u'");
    expect((await batch(req({ action: 'assign_template', userIds: ['u'], templateId: 't' }, 'grant'))).status).toBe(200);
    expect(mocks.requireAdmin).toHaveBeenCalledWith('pricing.write', { token: 'grant', action: 'admin_sensitive' });
    expect(db.prepare("SELECT sourceTemplateId FROM User WHERE id='u'").pluck().get()).toBe('t');
    expect((await batch(req({ action: 'setTier', userIds: ['u'], tier: TIERS[1].name }))).status).toBe(200);
    expect((await edit(req({ sourceTemplateId: null }), context)).status).toBe(200);
    expect((await edit(req({ sourceTemplateId: 't' }), context)).status).toBe(200);
    expect((await edit(req({ tier: TIERS[0].name }), context)).status).toBe(200);
    const repeated = await edit(req({ tier: TIERS[0].name }), context);
    expect(repeated.status).toBe(200);
    expect(mocks.requireAdmin).toHaveBeenLastCalledWith('customers.read');
    expect(db.prepare("SELECT sourceTemplateId,tier FROM User WHERE id='u'").get())
      .toEqual({ sourceTemplateId: 't', tier: TIERS[0].name });
    expect((await edit(req({ discountRate: 0.8, brandDiscounts: '{}' }, 'pricing-grant'), context)).status).toBe(200);
    expect(mocks.requireAdmin).toHaveBeenCalledWith('pricing.write', { token: 'pricing-grant', action: 'admin_sensitive' });
    expect(mocks.consume).toHaveBeenCalledWith('pricing-grant', { userId: admin.id, sessionId: 's', action: 'admin_sensitive' });
    expect((await edit(req({ tier: TIERS[1].name, isFrozen: true }), context)).status).toBe(403);
    expect((await edit(req({ password: 'synthetic-password' }), context)).status).toBe(403);
    expect((await edit(req({ sourceTemplateId: 't' }), { params: Promise.resolve({ id: admin.id }) })).status).toBe(403);
    expect((await batch(req({ action: 'approve', userIds: ['u'] }))).status).toBe(403);
    expect((await edit(req({ name: 'Finance staff must not edit profile' }), context)).status).toBe(403);
  });

  it('allows repeated product_admin tier patches and template updates without exposing customer PII', async () => {
    const permissions = [...ADMIN_ROLE_DEFINITIONS.product_admin.permissions];
    expect(permissions).toEqual(expect.arrayContaining(['pricing.read', 'pricing.write']));
    expect(permissions).not.toContain('customers.read');
    scoped(permissions);
    const patch = (body: object) => edit(new NextRequest(url + '/u', {
      method: 'PATCH', body: JSON.stringify(body),
    }), context);
    getTestDb().exec("UPDATE User SET sourceTemplateId = NULL WHERE id = 'u'");
    const allowed = ['id', 'tier', 'sourceTemplateId', 'tierBelowSince', 'tierEvaluatedAt', 'updatedAt'].sort();
    for (let i = 0; i < 2; i++) {
      const tierResponse = await patch({ tier: TIERS[1].name });
      expect(tierResponse.status).toBe(200);
      const tierUser = (await tierResponse.json()).user;
      expect(Object.keys(tierUser).sort()).toEqual(allowed);
      expect(tierUser).toMatchObject({ id: 'u', tier: TIERS[1].name, sourceTemplateId: null });
    }

    expect((await patch({ tier: TIERS[1].name, name: 'Alex' })).status).toBe(403);

    const templateResponse = await patch({ sourceTemplateId: 't' });
    expect(templateResponse.status).toBe(200);
    const templateUser = (await templateResponse.json()).user;
    expect(Object.keys(templateUser).sort()).toEqual(allowed);
    expect(templateUser).toMatchObject({ id: 'u', tier: TIERS[1].name, sourceTemplateId: 't' });

    getTestDb().exec("UPDATE User SET tier = 'not-a-tier' WHERE id = 'u'");
    expect((await patch({ tier: 'not-a-tier' })).status).toBe(400);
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

  it('tracks readyForReview vs pendingProfile stats, filters by registrationStage, exposes org grant and group role, and blocks incomplete approval', async () => {
    const db = getTestDb();
    db.exec(`
      UPDATE User SET registrationStage='email_verified', approvalStatus='pending', isNewUser=1 WHERE id='v';
      UPDATE User SET emailVerified='2026-12-01T00:00:00Z', phoneVerifiedAt='2026-12-01T01:00:00Z', legalAcceptedAt='2026-12-01T00:00:00Z' WHERE id='u';
      INSERT INTO ResearchGroup(id,name,status,updatedAt) VALUES('rg-pending','Pending Lab','pending',CURRENT_TIMESTAMP);
      INSERT INTO ResearchGroupMember(id,groupId,userId,role) VALUES('rgm-u','rg-pending','u','owner');
      INSERT INTO organization_creation_grants(id,user_id,granted_by_user_id,updated_at) VALUES('ocg-u','u','op',CURRENT_TIMESTAMP);
    `);

    scoped(['customers.read', 'organizations.read']);
    const formalOnly = await (await list(new Request(`${url}?approvalStatus=pending&registrationStage=formal`))).json();
    expect(formalOnly.stats).toMatchObject({ pendingApproval: 2, readyForReview: 1, pendingProfile: 1 });
    expect(formalOnly.users.map((item: { id: string }) => item.id)).toEqual(['u']);
    expect(formalOnly.users[0]).toMatchObject({
      emailVerified: expect.any(String),
      phoneVerifiedAt: expect.any(String),
      legalAcceptedAt: expect.any(String),
      group: { id: 'rg-pending', name: 'Pending Lab', status: 'pending' },
      groupRole: 'owner',
    });

    const stage1Only = await (await list(new Request(`${url}?approvalStatus=pending&registrationStage=email_verified`))).json();
    expect(stage1Only.users.map((item: { id: string }) => item.id)).toEqual(['v']);

    const uDetail = await (await detail(new NextRequest(url), context)).json();
    expect(uDetail.user.organizationCreationGrant).toMatchObject({
      grantedAt: expect.any(String),
      grantedBy: { id: 'op', email: 'op@example.test' },
    });

    readOnly();
    const uRedactedOrgDetail = await (await detail(new NextRequest(url), context)).json();
    expect(uRedactedOrgDetail.user.organizationCreationGrant).toBeNull();

    scoped(['customers.read', 'customers.write']);
    const blockedApprove = await edit(req({ approvalStatus: 'approved' }), { params: Promise.resolve({ id: 'v' }) });
    expect(blockedApprove.status).toBe(409);
    expect(await blockedApprove.json()).toMatchObject({ code: 'PROFILE_INCOMPLETE_APPROVAL_BLOCKED' });

    const allowedReject = await edit(req({ approvalStatus: 'rejected' }), { params: Promise.resolve({ id: 'v' }) });
    expect(allowedReject.status).toBe(200);
    expect(db.prepare("SELECT approvalStatus FROM User WHERE id='v'").pluck().get()).toBe('rejected');
  });
});
