import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  verifySmsCode: vi.fn(),
  rateLimitAsync: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/sms-verification', async () => {
  const actual = await vi.importActual<typeof import('@/lib/sms-verification')>('@/lib/sms-verification');
  return {
    ...actual,
    verifySmsCode: mocks.verifySmsCode,
  };
});
vi.mock('@/lib/rateLimit', () => ({
  rateLimitAsync: mocks.rateLimitAsync,
}));

import { POST as completePOST } from '@/app/api/auth/register/complete/route';

function makeCompleteReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost:3000/api/auth/register/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    phone: '13800001111',
    smsCode: '123456',
    institutionType: '高校',
    institutionName: '清华大学',
    institutionUnit: '生命科学学院',
    institutionDepartment: '生物系',
    institutionFacility: '医学楼A座',
    piLab: '张教授实验室',
    affiliatedLab: '成像平台',
    ...overrides,
  };
}

describe('POST /api/auth/register/complete', () => {
  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  beforeEach(() => {
    clearAllTables(getTestDb());
    seedUser(getTestDb(), {
      id: 'usr_stage1',
      email: 'stage1@test.com',
      name: '阶段一用户',
    });
    getTestDb()
      .prepare('UPDATE User SET registrationStage = ?, profileCompletedAt = NULL, kycStatus = ? WHERE id = ?')
      .run('email_verified', 'pending', 'usr_stage1');

    mocks.auth.mockResolvedValue({
      user: { id: 'usr_stage1', email: 'stage1@test.com', role: 'customer', registrationStage: 'email_verified' },
    });
    mocks.verifySmsCode.mockResolvedValue(true);
    mocks.rateLimitAsync.mockResolvedValue({ allowed: true, remaining: 5, resetIn: 60000 });
  });

  it('rejects unauthenticated requests with 401', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    const res = await completePOST(makeCompleteReq(validBody()));
    expect(res.status).toBe(401);
  });

  it('rejects missing institution fields without consuming SMS code', async () => {
    const res = await completePOST(makeCompleteReq(validBody({ piLab: '' })));
    expect(res.status).toBe(400);
    expect(mocks.verifySmsCode).not.toHaveBeenCalled();
  });

  it('rejects invalid SMS code with 400', async () => {
    mocks.verifySmsCode.mockResolvedValueOnce(false);
    const res = await completePOST(makeCompleteReq(validBody()));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/短信验证码/);
  });

  it('completes profile, transitions registrationStage to formal, locks fields, and notifies admin', async () => {
    const res = await completePOST(makeCompleteReq(validBody()));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ ok: true, registrationStage: 'formal' });

    const user = getTestDb().prepare(`
      SELECT phone, phoneVerifiedAt, institution, institutionType, institutionName, institutionUnit,
             department, institutionFacility, school, college, major, building, piLab, affiliatedLab,
             registrationStage, profileCompletedAt
      FROM User WHERE id = ?
    `).get('usr_stage1') as Record<string, string | null>;

    expect(user).toMatchObject({
      phone: '13800001111',
      institution: '清华大学-生命科学学院-生物系-医学楼A座-张教授实验室',
      institutionType: '高校',
      institutionName: '清华大学',
      institutionUnit: '生命科学学院',
      department: '生物系',
      institutionFacility: '医学楼A座',
      school: '清华大学',
      college: '生命科学学院',
      major: '生物系',
      building: '医学楼A座',
      piLab: '张教授实验室',
      affiliatedLab: '成像平台',
      registrationStage: 'formal',
    });
    expect(user.phoneVerifiedAt).toBeTruthy();
    expect(user.profileCompletedAt).toBeTruthy();

    const notifs = getTestDb()
      .prepare("SELECT title, content, linkUrl FROM Notification WHERE email = 'admin'")
      .all() as Array<{ title: string; content: string; linkUrl: string }>;
    expect(notifs).toHaveLength(1);
    expect(notifs[0].title).toBe('新用户注册');
    expect(notifs[0].content).toContain('13800001111');
    expect(notifs[0].linkUrl).toBe('/admin/users?reviewQueue=pending&userId=usr_stage1');
  });

  it('blocks self-registered user without KYC from completing stage-2 registration (400)', async () => {
    getTestDb().prepare('UPDATE User SET kycStatus = ? WHERE id = ?').run('none', 'usr_stage1');
    const res = await completePOST(makeCompleteReq(validBody()));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'KYC_REQUIRED_FOR_REGISTRATION' });
    expect(mocks.verifySmsCode).not.toHaveBeenCalled();
  });

  it('exempts invited users from KYC during stage-2 registration', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'usr_inviter', email: 'inviter@test.com', name: '邀请人' });
    db.prepare('UPDATE User SET kycStatus = ? WHERE id = ?').run('none', 'usr_stage1');
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 86400000 * 30).toISOString();
    db.prepare(`
      INSERT INTO UserInvitation (id, inviterId, token, inviteeName, status, rewardPoints, acceptedByUserId, acceptedAt, expiresAt, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, 'registered', 2000, ?, ?, ?, ?, ?)
    `).run('inv_1', 'usr_inviter', 'tok_test_exempt', '受邀用户', 'usr_stage1', nowIso, expIso, nowIso, nowIso);

    const res = await completePOST(makeCompleteReq(validBody()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, registrationStage: 'formal' });

    const notifs = db
      .prepare("SELECT content, linkUrl FROM Notification WHERE email = 'admin'")
      .all() as Array<{ content: string; linkUrl: string }>;
    expect(notifs[0].content).toContain('邀请注册');
    expect(notifs[0].linkUrl).toBe('/admin/users?reviewQueue=pending&userId=usr_stage1');
  });

  it('allows enterprise registration with only core required fields (name, department, team/lab)', async () => {
    const res = await completePOST(makeCompleteReq({
      phone: '13800002222',
      smsCode: '123456',
      institutionType: '企业',
      institutionName: '示例生物科技有限公司',
      institutionUnit: '',
      department: '抗体研发部',
      institutionFacility: '',
      piLab: '抗体发现一组',
    }));
    expect(res.status).toBe(200);
    const user = getTestDb().prepare(`
      SELECT institution, institutionType, institutionName, institutionUnit, department, institutionFacility, piLab, registrationStage
      FROM User WHERE id = ?
    `).get('usr_stage1') as Record<string, string | null>;
    expect(user).toMatchObject({
      institution: '示例生物科技有限公司-抗体研发部-抗体发现一组',
      institutionType: '企业',
      institutionName: '示例生物科技有限公司',
      institutionUnit: null,
      department: '抗体研发部',
      institutionFacility: null,
      piLab: '抗体发现一组',
      registrationStage: 'formal',
    });
  });

  it('allows university registration omitting optional department and facility fields', async () => {
    const res = await completePOST(makeCompleteReq({
      phone: '13800003333',
      smsCode: '123456',
      institutionType: '高校',
      institutionName: '复旦大学',
      institutionUnit: '生命科学学院',
      department: '',
      institutionFacility: '',
      piLab: '陈教授实验室',
    }));
    expect(res.status).toBe(200);
    const user = getTestDb().prepare(`
      SELECT school, college, major, building, department, institutionFacility
      FROM User WHERE id = ?
    `).get('usr_stage1') as Record<string, string | null>;
    expect(user).toMatchObject({
      school: '复旦大学',
      college: '生命科学学院',
      major: null,
      building: null,
      department: null,
      institutionFacility: null,
    });
  });

  it('rejects repeat submission once user is already formal (409)', async () => {
    const first = await completePOST(makeCompleteReq(validBody()));
    expect(first.status).toBe(200);

    const second = await completePOST(makeCompleteReq(validBody({ piLab: '篡改实验室' })));
    expect(second.status).toBe(409);
  });
});
