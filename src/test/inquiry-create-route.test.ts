import { describe, it, expect, beforeAll, beforeEach, afterAll, vi, type Mock } from 'vitest';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(),
}));

import { POST as inquiryPOST } from '@/app/api/inquiry/route';
import { auth } from '@/lib/auth';
import { NextRequest } from 'next/server';
import { getTestDb, closeTestDb, seedUser, clearAllTables } from './db-helpers';

const authMock = auth as unknown as Mock;
const beforeInquiryTransaction = vi.hoisted(() => vi.fn());
const sendAdminOperationalEmailMock = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true, provider: 'console' as const, skipped: true })),
);

vi.mock('@/lib/mail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mail')>();
  return { ...actual, sendAdminOperationalEmail: sendAdminOperationalEmailMock };
});

vi.mock('@/data/inquiry-order-number', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/inquiry-order-number')>();
  const withUniqueInquiryPublicId: typeof actual.withUniqueInquiryPublicId = (db, run, token) => {
    beforeInquiryTransaction();
    return actual.withUniqueInquiryPublicId(db, run, token);
  };
  return { ...actual, withUniqueInquiryPublicId };
});

function seedInquiry(userId: string, id: string) {
  const db = getTestDb();
  db.prepare(`
    INSERT INTO Inquiry (id, userId, name, email, phone, institution, subtotal, status, createdAt, operationLogs)
    VALUES (?, ?, 'Existing', 'existing@test.com', '13800000000', 'Existing Lab', 0, '待人工审核', datetime('now'), '[]')
  `).run(id, userId);
}

function seedProduct() {
  const db = getTestDb();
  db.prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, price, applications, reactivity, inStock, promotion, hazardous, createdAt, updatedAt)
    VALUES ('prod_1', 'CAT-1', 'Server Priced Product', 'SynBio', 123, '[]', '[]', 1, 0, 0, datetime('now'), datetime('now'))
  `).run();
}

function makeReq(body: object, ip: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/inquiry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Buyer',
    email: 'buyer@test.com',
    phone: '13900000000',
    institution: 'Test Lab',
    items: [
      {
        productId: 'CAT-1',
        catalogNumber: 'CAT-1',
        name: 'Server Priced Product',
        price: 0.01,
        quantity: 2,
      },
    ],
    ...overrides,
  };
}

describe('POST /api/inquiry', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    beforeInquiryTransaction.mockReset();
    const db = getTestDb();
    clearAllTables(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS _rate_limits (
        ip TEXT NOT NULL,
        window_start INTEGER NOT NULL,
        request_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (ip, window_start)
      )
    `);
    db.exec('DELETE FROM _rate_limits');
    seedProduct();
  });

  it('refuses an inquiry if the customer was deactivated after pricing', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'real_user', email: 'real@test.com' });
    authMock.mockResolvedValue({ user: { id: 'real_user', email: 'real@test.com', role: 'customer', sessionId: 'test' } });
    beforeInquiryTransaction.mockImplementationOnce(() => db.exec("UPDATE User SET deactivatedAt=CURRENT_TIMESTAMP"));
    const res = await inquiryPOST(makeReq(validBody({}), '10.0.0.1'));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'ACCOUNT_DEACTIVATED' });
    expect(db.prepare('SELECT count(*) FROM Inquiry').pluck().get()).toBe(0);
  });

  it('binds the inquiry to the authenticated user, ignoring client-submitted userId', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'real_user', email: 'real@test.com', role: 'customer' });
    db.prepare("UPDATE User SET discountRate = 0.995 WHERE id = 'real_user'").run();
    seedUser(db, { id: 'spoofed_user', email: 'spoofed@test.com', role: 'customer' });
    seedInquiry('spoofed_user', 'existing_1');
    seedInquiry('spoofed_user', 'existing_2');
    seedInquiry('spoofed_user', 'existing_3');

    authMock.mockResolvedValue({
      user: { id: 'real_user', email: 'real@test.com', name: 'Real User', role: 'customer', sessionId: 'session-1' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });

    const res = await inquiryPOST(makeReq(validBody({ userId: 'spoofed_user' }), '10.0.0.1'));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.id).toMatch(/^INQ-\d{8}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    expect(json.status).toBe('待人工审核');

    const row = db.prepare('SELECT id, userId, status, subtotal FROM Inquiry WHERE email = ? ORDER BY createdAt DESC LIMIT 1')
      .get('buyer@test.com') as { id: string; userId: string; status: string; subtotal: number };
    expect(row.userId).toBe('real_user');
    expect(row.status).toBe('待人工审核');
    expect(row.subtotal).toBe(244.78);

    const item = db.prepare('SELECT unitPrice, quantity, lineTotal, pricingSource FROM InquiryItem WHERE inquiryId = ?')
      .get(row.id) as { unitPrice: number; quantity: number; lineTotal: number; pricingSource: string };
    expect(item).toMatchObject({
      unitPrice: 122.39,
      quantity: 2,
      lineTotal: 244.78,
      pricingSource: 'db',
    });
  });

  it('enforces the new-user limit against the authenticated user', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'real_user', email: 'real@test.com', role: 'customer' });
    seedUser(db, { id: 'spoofed_user', email: 'spoofed@test.com', role: 'customer' });
    seedInquiry('real_user', 'existing_1');
    seedInquiry('real_user', 'existing_2');
    seedInquiry('real_user', 'existing_3');

    authMock.mockResolvedValue({
      user: { id: 'real_user', email: 'real@test.com', name: 'Real User', role: 'customer', sessionId: 'session-1' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });

    const res = await inquiryPOST(makeReq(validBody({ userId: 'spoofed_user' }), '10.0.0.2'));
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error).toMatch(/新用户额度已用完/);
  });

  it('replays a keyed inquiry before pricing and keeps the original result stable', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'replay_user', email: 'replay@test.com', role: 'customer' });
    authMock.mockResolvedValue({
      user: { id: 'replay_user', email: 'replay@test.com', name: 'Replay User', role: 'customer', sessionId: 'replay-session' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });

    const first = await inquiryPOST(makeReq({ ...validBody(), checkoutAttemptId: 'inquiry-replay-1' }, '10.0.0.3'));
    const firstJson = await first.json();
    expect(first.status).toBe(200);
    expect(firstJson.replayed).toBeUndefined();

    db.prepare("DELETE FROM Product WHERE id = 'prod_1'").run();
    const second = await inquiryPOST(makeReq({ ...validBody(), checkoutAttemptId: 'inquiry-replay-1' }, '10.0.0.3'));
    const secondJson = await second.json();
    expect(second.status).toBe(200);
    expect(secondJson).toMatchObject({ id: firstJson.id, replayed: true });
    expect(db.prepare('SELECT COUNT(*) AS count FROM Inquiry').get()).toEqual({ count: 1 });
  });

  it('rejects a keyed inquiry replay with a different actor or intent', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'owner_user', email: 'owner@test.com', role: 'customer' });
    seedUser(db, { id: 'other_user', email: 'other@test.com', role: 'customer' });
    authMock.mockResolvedValue({
      user: { id: 'owner_user', email: 'owner@test.com', name: 'Owner', role: 'customer', sessionId: 'owner-session' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });

    const first = await inquiryPOST(makeReq({ ...validBody(), checkoutAttemptId: 'inquiry-conflict-1' }, '10.0.0.4'));
    expect(first.status).toBe(200);

    authMock.mockResolvedValue({
      user: { id: 'other_user', email: 'other@test.com', name: 'Other', role: 'customer', sessionId: 'other-session' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });
    const actorConflict = await inquiryPOST(makeReq({ ...validBody(), checkoutAttemptId: 'inquiry-conflict-1' }, '10.0.0.5'));
    expect(actorConflict.status).toBe(409);

    authMock.mockResolvedValue({
      user: { id: 'owner_user', email: 'owner@test.com', name: 'Owner', role: 'customer', sessionId: 'owner-session' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });
    const intentConflict = await inquiryPOST(makeReq({ ...validBody({ notes: 'changed intent' }), checkoutAttemptId: 'inquiry-conflict-1' }, '10.0.0.4'));
    expect(intentConflict.status).toBe(409);
  });

  it('requires authentication for anonymous keyed inquiries', async () => {
    authMock.mockResolvedValue(null);
    const response = await inquiryPOST(makeReq({ ...validBody(), checkoutAttemptId: 'anonymous-inquiry-key' }, '10.0.0.6'));
    expect(response.status).toBe(401);
  });

  it('requires advisor name for 学生, 博士研究生 and 硕士研究生', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'real_user', email: 'real@test.com', role: 'customer', name: 'Real User' });
    authMock.mockResolvedValue({
      user: { id: 'real_user', email: 'real@test.com', name: 'Real User', role: 'customer', sessionId: 'session-identity' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });
    const identities = ['学生', '博士研究生', '硕士研究生'] as const;

    for (const [index, identity] of identities.entries()) {
      db.prepare('UPDATE User SET identity = ?, advisorName = NULL, advisorPhone = NULL WHERE id = ?').run(identity, 'real_user');
      const missing = await inquiryPOST(makeReq(validBody(), `10.8.0.${index}`));
      expect(missing.status).toBe(400);
      await expect(missing.json()).resolves.toMatchObject({ error: '请填写导师姓名' });

      const res = await inquiryPOST(makeReq(validBody({
        advisorName: '陈教授',
        advisorPhone: '13600001111',
      }), `10.8.1.${index}`));
      expect(res.status).toBe(200);
      const inquiry = db.prepare(`
        SELECT identity, advisorName, advisorPhone FROM Inquiry WHERE userId = ? ORDER BY createdAt DESC LIMIT 1
      `).get('real_user') as { identity: string; advisorName: string; advisorPhone: string };
      expect(inquiry).toEqual({ identity, advisorName: '陈教授', advisorPhone: '13600001111' });
      const user = db.prepare('SELECT advisorName, advisorPhone FROM User WHERE id = ?').get('real_user') as { advisorName: string | null; advisorPhone: string | null };
      expect(user).toEqual({ advisorName: null, advisorPhone: null });
    }
  });

  it('keeps the profile advisor and does not block internal or other identities', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'real_user', email: 'real@test.com', role: 'customer', name: 'Real User' });
    db.prepare('UPDATE User SET identity = ?, advisorName = ?, advisorPhone = ? WHERE id = ?').run('学生', '原导师', '13700002222', 'real_user');
    authMock.mockResolvedValue({
      user: { id: 'real_user', email: 'real@test.com', name: 'Real User', role: 'customer', sessionId: 'session-identity' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });

    const kept = await inquiryPOST(makeReq(validBody({ advisorName: '新导师', advisorPhone: '13600003333' }), '10.8.2.1'));
    expect(kept.status).toBe(200);
    const keptRow = db.prepare('SELECT advisorName FROM Inquiry WHERE userId = ? ORDER BY createdAt DESC LIMIT 1').get('real_user') as { advisorName: string };
    expect(keptRow.advisorName).toBe('原导师');
    expect((db.prepare('SELECT advisorName FROM User WHERE id = ?').get('real_user') as { advisorName: string }).advisorName).toBe('原导师');

    db.prepare('UPDATE User SET identity = ?, advisorName = NULL, advisorPhone = NULL WHERE id = ?').run('内部员工', 'real_user');
    const internal = await inquiryPOST(makeReq(validBody(), '10.8.2.2'));
    expect(internal.status).toBe(200);
    const internalRow = db.prepare('SELECT identity, advisorName FROM Inquiry WHERE userId = ? ORDER BY createdAt DESC LIMIT 1').get('real_user') as { identity: string; advisorName: string | null };
    expect(internalRow).toEqual({ identity: '内部员工', advisorName: null });

    db.prepare('UPDATE User SET identity = ? WHERE id = ?').run('教授', 'real_user');
    const professor = await inquiryPOST(makeReq(validBody(), '10.8.2.3'));
    expect(professor.status).toBe(200);
    const professorRow = db.prepare('SELECT identity FROM Inquiry WHERE userId = ? ORDER BY createdAt DESC LIMIT 1').get('real_user') as { identity: string };
    expect(professorRow.identity).toBe('教授');
  });

  it('marks inquiry pricing as unresolved and leaves the unit price null', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'priced_user', email: 'buyer@test.com', role: 'customer' });
    authMock.mockResolvedValue({
      user: { id: 'priced_user', email: 'buyer@test.com', name: 'Buyer', role: 'customer', sessionId: 'priced-session' },
      expires: new Date(Date.now() + 86400000).toISOString(),
    });
    db.prepare("UPDATE Product SET pricingMode = 'inquiry' WHERE id = 'prod_1'").run();
    const response = await inquiryPOST(makeReq(validBody(), '10.0.0.7'));
    expect(response.status).toBe(200);

    const row = db.prepare('SELECT has_unresolved_pricing AS hasUnresolvedPricing FROM Inquiry ORDER BY createdAt DESC LIMIT 1')
      .get() as { hasUnresolvedPricing: number };
    expect(row.hasUnresolvedPricing).toBe(1);
    const item = db.prepare('SELECT unitPrice, lineTotal FROM InquiryItem ORDER BY createdAt DESC LIMIT 1')
      .get() as { unitPrice: number | null; lineTotal: number | null };
    expect(item).toEqual({ unitPrice: null, lineTotal: null });
  });

  it.each(['unlisted', 'deleted', 'hazardous', 'inactive-package'])('rejects a catalog inquiry for a %s item', async (state) => {
    const db = getTestDb();
    seedUser(db, { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer' });
    authMock.mockResolvedValue({ user: { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer', sessionId: 'catalog-session' } });
    let body = validBody();
    if (state === 'inactive-package') {
      db.prepare("INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, isActive) VALUES ('inactive', 'prod_1', 'CAT-PACK', '盒', 250, 0)").run();
      body = validBody({ items: [{ productId: 'prod_1', catalogNumber: 'CAT-PACK', variantId: 'inactive', name: '合成规格', price: 0, quantity: 1 }] });
    } else {
      db.prepare('UPDATE Product SET isListed = ?, deletedAt = ?, hazardous = ? WHERE id = ?')
        .run(state === 'unlisted' ? 0 : 1, state === 'deleted' ? new Date().toISOString() : null, state === 'hazardous' ? 1 : 0, 'prod_1');
    }
    const response = await inquiryPOST(makeReq(body, '10.0.15.11'));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('无法提交询价') });
    expect(db.prepare('SELECT COUNT(*) AS count FROM Inquiry').get()).toEqual({ count: 0 });
  });

  it('rejects a catalog inquiry for a hazardous item submitted by a formal member with contact-support message', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'formal_buyer', email: 'formal@test.com', role: 'customer' });
    db.prepare("UPDATE User SET isNewUser = 0, approvalStatus = 'approved', isFrozen = 0, isBlacklisted = 0, registrationStage = 'formal' WHERE id = 'formal_buyer'").run();
    authMock.mockResolvedValue({ user: { id: 'formal_buyer', email: 'formal@test.com', role: 'customer', sessionId: 'formal-session' } });
    db.prepare('UPDATE Product SET isListed = 1, deletedAt = NULL, hazardous = 1 WHERE id = ?').run('prod_1');
    const response = await inquiryPOST(makeReq(validBody(), '10.0.15.12'));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: '该产品无法订购，请联系客服',
      code: 'HAZARDOUS_PRODUCT_UNAVAILABLE',
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM Inquiry').get()).toEqual({ count: 0 });
  });

  it('rechecks a catalog-only inquiry if the product is unlisted after lookup', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer' });
    authMock.mockResolvedValue({ user: { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer', sessionId: 'catalog-session' } });
    db.prepare("UPDATE Product SET pricingMode = 'inquiry' WHERE id = 'prod_1'").run();
    beforeInquiryTransaction.mockImplementationOnce(() => db.prepare('UPDATE Product SET isListed = 0 WHERE id = ?').run('prod_1'));
    const response = await inquiryPOST(makeReq(validBody({ items: [{ catalogNumber: 'CAT-1', brand: 'SynBio', name: '目录询价', price: 0, quantity: 1 }] }), '10.0.15.12'));
    expect(beforeInquiryTransaction).toHaveBeenCalledOnce();
    expect(response.status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS count FROM Inquiry').get()).toEqual({ count: 0 });
  });

  it('keeps genuinely free-text inquiry lines unpriced and unlinked', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer' });
    authMock.mockResolvedValue({ user: { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer', sessionId: 'catalog-session' } });
    const response = await inquiryPOST(makeReq(validBody({ items: [{ productId: 'legacy-text-reference', catalogNumber: 'CUSTOM-X', name: '自由询价', price: 0, quantity: 1 }] }), '10.0.15.13'));
    expect(response.status).toBe(200);
    expect(db.prepare('SELECT productId, catalogNumber, unitPrice FROM InquiryItem').get()).toEqual({ productId: null, catalogNumber: 'CUSTOM-X', unitPrice: null });
  });

  it('retains the canonical product and variant IDs for a quote-required catalog package', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer' });
    authMock.mockResolvedValue({ user: { id: 'catalog_buyer', email: 'buyer@test.com', role: 'customer', sessionId: 'catalog-session' } });
    db.prepare("UPDATE Product SET pricingMode = 'inquiry' WHERE id = 'prod_1'").run();
    db.prepare("INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES ('priced-pack', 'prod_1', 'CAT-1', '盒', 250)").run();
    const body = validBody({ items: [{ productId: 'prod_1', variantId: 'priced-pack', catalogNumber: 'CAT-1', brand: 'SynBio', name: '规格询价', price: 0, quantity: 1 }] });
    expect((await inquiryPOST(makeReq(body, '10.0.15.14'))).status).toBe(200);
    const row = db.prepare('SELECT productId, unitPrice, metadata FROM InquiryItem').get() as { metadata: string };
    expect(row).toMatchObject({ productId: 'prod_1', unitPrice: null });
    expect(JSON.parse(row.metadata)).toMatchObject({ variantId: 'priced-pack' });
  });

  it('does not log or email plaintext customer PII on inquiry creation', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'pii_check_user', email: 'buyer@test.com', role: 'customer' });
    authMock.mockResolvedValue({
      user: { id: 'pii_check_user', email: 'buyer@test.com', name: 'PII User', role: 'customer', sessionId: 'pii-session' },
    });
    sendAdminOperationalEmailMock.mockClear();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      const response = await inquiryPOST(
        makeReq(
          validBody({
            name: '王五测试客户',
            email: 'wangwu-secret@lab.example',
            phone: '13912349876',
            institution: '保密生物实验室',
          }),
          '10.0.15.99',
        ),
      );
      expect(response.status).toBe(200);

      expect(sendAdminOperationalEmailMock).toHaveBeenCalledTimes(1);
      const emailPayload = JSON.stringify(sendAdminOperationalEmailMock.mock.calls);
      expect(emailPayload).not.toContain('王五测试客户');
      expect(emailPayload).not.toContain('wangwu-secret@lab.example');
      expect(emailPayload).not.toContain('13912349876');
      expect(emailPayload).not.toContain('保密生物实验室');

      const logOutput = logSpy.mock.calls.flat().join('\n');
      expect(logOutput).not.toContain('王五测试客户');
      expect(logOutput).not.toContain('wangwu-secret@lab.example');
      expect(logOutput).not.toContain('13912349876');
      expect(logOutput).not.toContain('保密生物实验室');
      expect(logOutput).toContain('inquiry_created');
    } finally {
      logSpy.mockRestore();
    }
  });
});
