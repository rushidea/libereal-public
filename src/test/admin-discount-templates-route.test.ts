import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  consumeSecurityStepUpGrant: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));

vi.mock('@/lib/admin-mfa-settings', () => ({
  isAdminMfaScenarioEnabled: vi.fn(async () => false),
  requiresAdminMfaForPermission: vi.fn(async () => false),
}));

import { GET, POST } from '@/app/api/admin/discount-templates/route';
import { DELETE, PUT } from '@/app/api/admin/discount-templates/[id]/route';
import { POST as couponsPOST } from '@/app/api/admin/coupons/route';
import * as sessionModule from '@/lib/session';
import * as stepUpModule from '@/lib/security/security-step-up';

describe('Wave 3A discount-templates & coupons API routes', () => {
  beforeAll(() => {
    getTestDb();
  });
  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, createdAt, updatedAt)
      VALUES ('p-abcam', 'AB-001', '抗体样本', 'Abcam', 200, datetime('now'), datetime('now'))
    `).run();
    vi.restoreAllMocks();
  });

  it('creates, updates with blank discountRate defaulting to 1.0, validates bounds, and deletes template', async () => {
    const createRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'VIP 实验组',
        discountRate: 0.85,
        brandDiscounts: JSON.stringify({ Abcam: 0.75 }),
        description: '核心客户',
      }),
    }));
    expect(createRes.status).toBe(200);
    const createdJson = await createRes.json();
    expect(createdJson.success).toBe(true);
    expect(typeof createdJson.id).toBe('string');

    const badRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '错误倍率', discountRate: 2.5 }),
    }));
    expect(badRes.status).toBe(400);

    // PUT clearing discountRate must default to 1.0 rather than crashing Prisma non-null Float column
    const putRes = await PUT(
      new NextRequest(`http://localhost/api/admin/discount-templates/${createdJson.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: createdJson.id,
          name: 'VIP 实验组（仅品牌折扣）',
          discountRate: null,
          brandDiscounts: JSON.stringify({ Abcam: 0.7 }),
          description: '清空统一折扣',
        }),
      }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(putRes.status).toBe(200);

    const row = await prisma.discountTemplate.findUnique({ where: { id: createdJson.id } });
    expect(row?.name).toBe('VIP 实验组（仅品牌折扣）');
    expect(row?.discountRate).toBe(1);
    expect(row?.brandDiscounts).toBe('{"Abcam":0.7}');

    const badPut = await PUT(
      new NextRequest(`http://localhost/api/admin/discount-templates/${createdJson.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '负折扣', discountRate: 0 }),
      }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(badPut.status).toBe(400);

    const listRes = await GET();
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list).toHaveLength(1);

    const delRes = await DELETE(
      new NextRequest(`http://localhost/api/admin/discount-templates/${createdJson.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(delRes.status).toBe(200);
    expect(await prisma.discountTemplate.count()).toBe(0);
  });

  it('issues coupon instances without double-reading request.json()', async () => {
    const coupon = await prisma.coupon.create({
      data: {
        name: '满 200 减 30',
        type: 'threshold',
        threshold: 200,
        discount: 30,
        stackable: false,
        requiresApproval: false,
        approvalStatus: 'auto',
        maxUses: 5,
        scopeType: 'all',
        scopeTargets: '[]',
      },
    });

    const res = await couponsPOST(new NextRequest('http://localhost/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'issue', couponId: coupon.id, count: 2 }),
    }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.issued).toBe(2);
    expect(json.codes).toHaveLength(2);

    const overRes = await couponsPOST(new NextRequest('http://localhost/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'issue', couponId: coupon.id, count: 4 }),
    }));
    expect(overRes.status).toBe(400);
  });

  it('consumes X-Step-Up-Token on DELETE template when grant token is supplied', async () => {
    const created = await prisma.discountTemplate.create({
      data: { name: '待删模板', discountRate: 0.9, brandDiscounts: '{}' },
    });
    const reqSpy = vi.spyOn(sessionModule, 'requireAdmin').mockResolvedValue({
      id: 'admin_test_id',
      email: 'admin@test.com',
      role: 'admin',
      sessionId: 'session-1',
    });
    const grantSpy = vi.spyOn(stepUpModule, 'consumeSecurityStepUpGrant').mockResolvedValue(true);

    const res = await DELETE(
      new NextRequest(`http://localhost/api/admin/discount-templates/${created.id}`, {
        method: 'DELETE',
        headers: { 'X-Step-Up-Token': 'grant-xyz' },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );

    expect(res.status).toBe(200);
    expect(reqSpy).toHaveBeenCalledWith('pricing.write', { token: 'grant-xyz', action: 'admin_sensitive' });
    expect(grantSpy).toHaveBeenCalledWith('grant-xyz', {
      userId: 'admin_test_id',
      sessionId: 'session-1',
      action: 'admin_sensitive',
    });
    void mocks;
  });
});
