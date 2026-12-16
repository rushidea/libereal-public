import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  requireActiveSession: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/session', () => ({ requireActiveSession: mocks.requireActiveSession }));
vi.mock('@/lib/rateLimit', () => ({
  rateLimitAsync: vi.fn(async () => ({ allowed: true, remaining: 10, resetIn: 60000 })),
  rateLimitAsyncWithWindow: vi.fn(async () => ({ allowed: true, remaining: 10, resetIn: 60000 })),
}));

import {
  assertFormalRegistration,
  isRegistrationFormal,
  isRouteAllowedForIncompleteUser,
} from '@/lib/registration-stage';
import { isFormalMemberUser } from '@/lib/product-pricing';
import { POST as ordersPOST } from '@/app/api/orders/route';
import { POST as inquiryPOST } from '@/app/api/inquiry/route';
import { GET as couponsGET } from '@/app/api/coupons/route';
import { PUT as profilePUT } from '@/app/api/profile/route';
import { GET as discountGET } from '@/app/api/profile/discount/route';

describe('registration stage gates and eligibility', () => {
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
    const db = getTestDb();
    clearAllTables(db);
    seedUser(db, { id: 'usr_incomplete', email: 'incomplete@test.com', name: '未完善用户', role: 'customer' });
    db.prepare('UPDATE User SET registrationStage = ?, isNewUser = 0, approvalStatus = ?, discountRate = 0.7 WHERE id = ?')
      .run('email_verified', 'approved', 'usr_incomplete');

    seedUser(db, { id: 'usr_formal', email: 'formal@test.com', name: '正式用户', role: 'customer' });
    db.prepare('UPDATE User SET registrationStage = ?, isNewUser = 0, approvalStatus = ?, discountRate = 0.7 WHERE id = ?')
      .run('formal', 'approved', 'usr_formal');

    seedUser(db, { id: 'usr_admin', email: 'admin@test.com', name: '管理员', role: 'admin' });
    db.prepare('UPDATE User SET registrationStage = ? WHERE id = ?')
      .run('email_verified', 'usr_admin');
  });

  it('evaluates allowed routes strictly in forced interception mode', () => {
    expect(isRouteAllowedForIncompleteUser('/register/complete')).toBe(true);
    expect(isRouteAllowedForIncompleteUser('/privacy')).toBe(true);
    expect(isRouteAllowedForIncompleteUser('/terms')).toBe(true);
    expect(isRouteAllowedForIncompleteUser('/legal')).toBe(true);
    expect(isRouteAllowedForIncompleteUser('/legal/sales-terms')).toBe(true);
    expect(isRouteAllowedForIncompleteUser('/support')).toBe(true);

    expect(isRouteAllowedForIncompleteUser('/')).toBe(false);
    expect(isRouteAllowedForIncompleteUser('/account')).toBe(false);
    expect(isRouteAllowedForIncompleteUser('/account/orders')).toBe(false);
    expect(isRouteAllowedForIncompleteUser('/order')).toBe(false);
    expect(isRouteAllowedForIncompleteUser('/inquiry')).toBe(false);
    expect(isRouteAllowedForIncompleteUser('/products')).toBe(false);
    expect(isRouteAllowedForIncompleteUser('/register/link')).toBe(false);
  });

  it('evaluates isFormalMemberUser and isRegistrationFormal properly', () => {
    expect(isRegistrationFormal({ role: 'customer', registrationStage: 'email_verified' })).toBe(false);
    expect(isRegistrationFormal({ role: 'customer', registrationStage: 'formal' })).toBe(true);
    expect(isRegistrationFormal({ role: 'admin', registrationStage: 'email_verified' })).toBe(true);

    expect(isFormalMemberUser({
      approvalStatus: 'approved',
      isNewUser: false,
      isFrozen: false,
      isBlacklisted: false,
      registrationStage: 'email_verified',
    })).toBe(false);
    expect(isFormalMemberUser({
      approvalStatus: 'approved',
      isNewUser: false,
      isFrozen: false,
      isBlacklisted: false,
      registrationStage: 'formal',
    })).toBe(true);
  });

  it('assertFormalRegistration blocks incomplete customers and permits formal users & admins', async () => {
    const blocked = await assertFormalRegistration('usr_incomplete');
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toMatchObject({ code: 'PROFILE_INCOMPLETE', redirect: '/register/complete' });

    expect(await assertFormalRegistration('usr_formal')).toBeNull();
    expect(await assertFormalRegistration('usr_admin')).toBeNull();
  });

  it('blocks orders, inquiries, coupons, profile updates and discounts for email_verified users', async () => {
    const incompleteSessionUser = {
      id: 'usr_incomplete',
      email: 'incomplete@test.com',
      role: 'customer',
      registrationStage: 'email_verified' as const,
      sessionId: 'sess-1',
    };
    mocks.auth.mockResolvedValue({ user: incompleteSessionUser });
    mocks.requireActiveSession.mockResolvedValue(incompleteSessionUser);

    const orderRes = await ordersPOST(new NextRequest('http://localhost:3000/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'p1', quantity: 1 }],
        paymentMethod: 'bank_transfer',
        acceptedLegalIds: ['site-sales-terms'],
      }),
    }));
    expect(orderRes.status).toBe(403);
    expect(await orderRes.json()).toMatchObject({ code: 'PROFILE_INCOMPLETE' });

    const inquiryRes = await inquiryPOST(new NextRequest('http://localhost:3000/api/inquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '未完善用户',
        email: 'incomplete@test.com',
        phone: '13800000000',
        institution: '测试',
        items: [{ productId: 'p1', quantity: 1 }],
      }),
    }));
    expect(inquiryRes.status).toBe(403);
    expect(await inquiryRes.json()).toMatchObject({ code: 'PROFILE_INCOMPLETE' });

    const couponsRes = await couponsGET();
    expect(couponsRes.status).toBe(403);
    expect(await couponsRes.json()).toMatchObject({ code: 'PROFILE_INCOMPLETE' });

    const profilePutRes = await profilePUT(new NextRequest('http://localhost:3000/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '绕过修改' }),
    }));
    expect(profilePutRes.status).toBe(403);
    expect(await profilePutRes.json()).toMatchObject({ code: 'PROFILE_INCOMPLETE' });

    const discountRes = await discountGET();
    expect(discountRes.status).toBe(200);
    expect(await discountRes.json()).toMatchObject({
      displayRate: 1,
      tierRate: 1,
      discountRate: null,
      hasPersonalDiscount: false,
      incompleteProfile: true,
    });
  });

  it('allows formal user to read discounts and coupons normally', async () => {
    const formalSessionUser = {
      id: 'usr_formal',
      email: 'formal@test.com',
      role: 'customer',
      registrationStage: 'formal' as const,
      sessionId: 'sess-2',
    };
    mocks.auth.mockResolvedValue({ user: formalSessionUser });
    mocks.requireActiveSession.mockResolvedValue(formalSessionUser);

    const discountRes = await discountGET();
    expect(discountRes.status).toBe(200);
    expect(await discountRes.json()).toMatchObject({
      discountRate: 0.7,
      displayRate: 0.7,
      incompleteProfile: false,
    });

    const couponsRes = await couponsGET();
    expect(couponsRes.status).toBe(200);
  });
});
