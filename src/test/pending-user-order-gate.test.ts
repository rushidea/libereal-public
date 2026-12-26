import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const mocks = vi.hoisted(() => ({
  requireActiveSession: vi.fn(),
  requireAdmin: vi.fn(),
  assertNoPendingForcedAck: vi.fn(),
}));

vi.mock('@/lib/session', () => ({
  requireActiveSession: mocks.requireActiveSession,
  requireAdmin: mocks.requireAdmin,
}));

vi.mock('@/lib/forced-ack', () => ({
  assertNoPendingForcedAck: mocks.assertNoPendingForcedAck,
}));

import { POST as ordersPOST } from '@/app/api/orders/route';
import { POST as reorderPOST } from '@/app/api/orders/[id]/reorder/route';
import { POST as confirmItemsPOST } from '@/app/api/orders/[id]/confirm-items/route';
import { POST as inquiryPOST } from '@/app/api/inquiry/route';
import { verifyAndPriceItems } from '@/lib/pricing';

const PENDING_USER_ID = 'usr_pending_buyer';
const PENDING_EMAIL = 'pending@buyer.test';

function jsonPost(url: string, body: Record<string, unknown>) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Option A: pending new user order gates vs inquiry access', () => {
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
    seedUser(db, {
      id: PENDING_USER_ID,
      email: PENDING_EMAIL,
      name: '待审新用户',
      role: 'customer',
    });
    db.prepare(`
      UPDATE User
      SET approvalStatus = 'pending',
          isNewUser = 1,
          registrationStage = 'formal',
          phone = '13800138000',
          phoneVerifiedAt = CURRENT_TIMESTAMP,
          discountRate = 0.8,
          profileCompletedAt = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(PENDING_USER_ID);

    db.prepare(`
      INSERT INTO Product (id, brand, catalogNumber, name, price, inStock, stockQuantity, updatedAt)
      VALUES ('prod_pending_test', 'TestBrand', 'TB-001', '测试试剂', 100, 1, 10, CURRENT_TIMESTAMP)
    `).run();

    db.prepare(`
      INSERT INTO "Order" (
        id, customerId, email, addressName, addressPhone, addressInstitution, addressText,
        subtotal, total, status, owner_scope, updatedAt
      ) VALUES (
        'ord_cancelled_pending', ?, ?, '待审新用户', '13800138000', '测试机构', '测试地址',
        100, 100, 'cancelled', 'personal', CURRENT_TIMESTAMP
      )
    `).run(PENDING_USER_ID, PENDING_EMAIL);

    db.prepare(`
      INSERT INTO OrderItem (id, orderId, position, productId, catalogNumber, name, unitPrice, quantity, updatedAt)
      VALUES ('oi_pending_1', 'ord_cancelled_pending', 0, 'prod_pending_test', 'TB-001', '测试试剂', 100, 1, CURRENT_TIMESTAMP)
    `).run();

    mocks.requireActiveSession.mockResolvedValue({
      id: PENDING_USER_ID,
      email: PENDING_EMAIL,
      role: 'customer',
      name: '待审新用户',
    });
    mocks.requireAdmin.mockResolvedValue(null);
    mocks.assertNoPendingForcedAck.mockResolvedValue(null);
  });

  it('rejects POST /api/orders for approvalStatus=pending non-admin user with 403', async () => {
    const res = await ordersPOST(jsonPost('http://localhost/api/orders', {
      name: '待审新用户',
      email: PENDING_EMAIL,
      phone: '13800138000',
      address: '测试地址',
      paymentMethod: 'alipay',
      invoiceTitle: '测试单位',
      invoiceTaxId: '91320100MA12345678',
      acceptedLegalIds: ['site-sales-terms'],
      items: [{ productId: 'prod_pending_test', catalogNumber: 'TB-001', name: '测试试剂', price: 100, quantity: 1 }],
    }));

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe('ACCOUNT_APPROVAL_PENDING');
    expect(json.error).toMatch(/等待管理员审核/);
  });

  it('rejects POST /api/orders/[id]/reorder for approvalStatus=pending non-admin user with 403', async () => {
    const res = await reorderPOST(
      jsonPost('http://localhost/api/orders/ord_cancelled_pending/reorder', {}),
      { params: Promise.resolve({ id: 'ord_cancelled_pending' }) },
    );

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe('ACCOUNT_APPROVAL_PENDING');
    expect(json.error).toMatch(/等待管理员审核/);
  });

  it('rejects POST /api/orders/[id]/confirm-items for approvalStatus=pending non-admin user with 403', async () => {
    const res = await confirmItemsPOST(
      jsonPost('http://localhost/api/orders/inq_pending_quote/confirm-items', {
        itemIndices: [0],
        paymentMethod: 'alipay',
        invoiceTitle: '测试单位',
        invoiceTaxId: '91320100MA12345678',
      }),
      { params: Promise.resolve({ id: 'inq_pending_quote' }) },
    );

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe('ACCOUNT_APPROVAL_PENDING');
    expect(json.error).toMatch(/等待管理员审核/);
  });

  it('still allows POST /api/inquiry for approvalStatus=pending new users marked 待人工审核', async () => {
    const res = await inquiryPOST(jsonPost('http://localhost/api/inquiry', {
      name: '待审新用户',
      email: PENDING_EMAIL,
      phone: '13800138000',
      institution: '测试大学',
      items: [{ productId: 'prod_pending_test', catalogNumber: 'TB-001', name: '测试试剂', price: 100, quantity: 1 }],
    }));

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.status).toBe('待人工审核');
  });

  it('does not apply member discount in verifyAndPriceItems for approvalStatus=pending users', async () => {
    const priced = await verifyAndPriceItems(
      [{ productId: 'prod_pending_test', catalogNumber: 'TB-001', name: '测试试剂', price: 100, quantity: 1 }],
      { userId: PENDING_USER_ID, allowClientFallback: false, strictQuantity: true },
    );

    expect(priced.verifiedItems).toHaveLength(1);
    expect(priced.verifiedItems[0].unitPrice).toBe(100);
    expect(priced.verifiedSubtotal).toBe(100);
  });
});
