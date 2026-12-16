import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';

const presence = vi.hoisted(() => vi.fn());
vi.mock('@/lib/security/mfa-service', () => ({ getMfaAuthenticatorPresence: presence }));

const grants = vi.hoisted(() => ({
  hasSecurityStepUpGrant: vi.fn(),
  consumeSecurityStepUpGrant: vi.fn(),
  hasRecentStagingTestAdminStepUp: vi.fn(async () => false),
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
vi.mock('@/lib/security/security-step-up', () => grants);

import { POST as shipmentPOST } from '@/app/api/admin/orders/[id]/shipments/route';
import { requiresAdminMfaForPermission } from '@/lib/admin-mfa-settings';
import { prisma } from '@/lib/prisma';
import { NextRequest } from 'next/server';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

function seedOrder() {
  const db = getTestDb();
  db.prepare(`
    INSERT INTO "Order" (id, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES ('shipment-order-1', 'buyer@test.com', 200, 200, 'confirmed', 'logistics', '[]', datetime('now'), datetime('now'))
  `).run();
  db.prepare(`
    INSERT INTO OrderItem (id, orderId, position, productId, name, unitPrice, quantity, shippedQty, status, createdAt, updatedAt)
    VALUES ('shipment-item-1', 'shipment-order-1', 0, NULL, '厂家直发试剂', 100, 2, 0, 'pending', datetime('now'), datetime('now'))
  `).run();
}

function request(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:3000/api/admin/orders/shipment-order-1/shipments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    method: 'logistics', carrier: '顺丰', trackingNumber: 'SF-001',
    items: [{ orderItemId: 'shipment-item-1', quantity: 1 }],
    idempotencyKey: 'shipment-key-1',
    ...overrides,
  };
}

describe('POST /api/admin/orders/[id]/shipments', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    clearAllTables(getTestDb());
    seedAdmin(getTestDb());
    seedOrder();
    presence.mockReset().mockReturnValue({ hasTotp: true, hasPasskey: true });
    grants.hasSecurityStepUpGrant.mockReset().mockResolvedValue(true);
    grants.consumeSecurityStepUpGrant.mockReset().mockResolvedValue(true);
    vi.mocked(requiresAdminMfaForPermission).mockResolvedValue(false);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('blocks shipment when an unlinked line matches more than one catalog product', async () => {
    getTestDb().exec(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, updatedAt) VALUES
        ('a', 'DUP', '产品', 'First', 100, 2, CURRENT_TIMESTAMP),
        ('b', 'DUP', '产品', 'Second', 100, 2, CURRENT_TIMESTAMP);
      UPDATE OrderItem SET catalogNumber = 'DUP', inventoryExempt = 0;
    `);
    const response = await shipmentPOST(request(payload()), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    expect(response.status).toBe(409);
    expect(await prisma.shipment.count()).toBe(0);
    expect(await prisma.orderItem.findFirst()).toMatchObject({ shippedQty: 0, inventoryExempt: false });
  });

  it('replays a committed shipment before checking the now-partially-shipped order', async () => {
    getTestDb().exec(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, stockQuantity, updatedAt)
      VALUES ('p', 'p', '产品', 'Mock', 100, 2, CURRENT_TIMESTAMP);
      UPDATE OrderItem SET productId = 'p';
    `);
    const first = await shipmentPOST(request(payload()), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    expect(first.status).toBe(201);
    expect(getTestDb().prepare('SELECT shippedQty FROM OrderItem WHERE id = ?').get('shipment-item-1')).toEqual({ shippedQty: 1 });

    expect((await first.json()).shipment).not.toHaveProperty('idempotencyFingerprint');
    const replay = await shipmentPOST(request(payload({ idempotencyKey: undefined }), { 'Idempotency-Key': 'shipment-key-1' }), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    expect(replay.status).toBe(201);
    expect(await prisma.inventoryAccount.findFirst()).toMatchObject({ actualQuantity: 1, reservedQuantity: 1, shippedQuantity: 1 });
    expect(await prisma.inventoryTransaction.count({ where: { type: 'ship' } })).toBe(1);
    await expect(replay.json()).resolves.toMatchObject({ replayed: true, orderStatus: 'partially_shipped' });
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM Shipment').get()).toEqual({ count: 1 });
    expect(getTestDb().prepare('SELECT shippedQty FROM OrderItem WHERE id = ?').get('shipment-item-1')).toEqual({ shippedQty: 1 });
  });

  it('rejects a conflicting payload for a committed idempotency key', async () => {
    const first = await shipmentPOST(request(payload()), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    expect(first.status).toBe(201);
    const conflict = await shipmentPOST(request(payload({ trackingNumber: 'SF-DIFFERENT' })), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    expect(conflict.status).toBe(409);
    await expect(conflict.json()).resolves.toMatchObject({ code: 'IDEMPOTENCY_KEY_CONFLICT' });
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM Shipment').get()).toEqual({ count: 1 });
  });

  it('requires admin step-up for the sensitive orders.write scenario', async () => {
    const previous = process.env.MFA_ADMIN_REQUIRED;
    process.env.MFA_ADMIN_REQUIRED = 'true';
    vi.mocked(requiresAdminMfaForPermission).mockResolvedValue(true);
    try {
      const response = await shipmentPOST(request(payload()), { params: Promise.resolve({ id: 'shipment-order-1' }) });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: 'Admin MFA required' });
      expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM Shipment').get()).toEqual({ count: 0 });
    } finally {
      if (previous === undefined) delete process.env.MFA_ADMIN_REQUIRED;
      else process.env.MFA_ADMIN_REQUIRED = previous;
    }
  });

  it.each(['header', 'body'])('verifies and consumes a %s grant before shipping', async channel => {
    vi.mocked(requiresAdminMfaForPermission).mockResolvedValue(true);
    const send = () => shipmentPOST(channel === 'body'
      ? request(payload({ stepUpToken: 'grant' }))
      : request(payload(), { 'x-step-up-token': 'grant' }), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    presence.mockReturnValueOnce({ hasTotp: true, hasPasskey: false });
    const unbound = await send();
    expect(unbound.status).toBe(403);
    expect(await unbound.json()).toMatchObject({ error: 'Admin authenticator policy required' });
    expect(grants.consumeSecurityStepUpGrant).not.toHaveBeenCalled();
    grants.consumeSecurityStepUpGrant.mockResolvedValueOnce(false);
    expect((await send()).status).toBe(403);
    expect(await prisma.shipment.count()).toBe(0);
    expect((await send()).status).toBe(201);
    const action = { userId: 'admin_test_id', sessionId: 'session-1', action: 'admin_sensitive' };
    expect(grants.hasSecurityStepUpGrant).toHaveBeenCalledWith('grant', action);
    expect(grants.consumeSecurityStepUpGrant).toHaveBeenCalledWith('grant', action);
  });

  it('returns success when customer notification fails after the shipment commits', async () => {
    const notification = vi.spyOn(prisma.notification, 'create').mockRejectedValueOnce(new Error('notification unavailable'));
    const response = await shipmentPOST(request(payload({ idempotencyKey: 'notification-key-1' })), { params: Promise.resolve({ id: 'shipment-order-1' }) });
    expect(response.status).toBe(201);
    expect(notification).toHaveBeenCalledTimes(1);
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM Shipment').get()).toEqual({ count: 1 });
    expect(getTestDb().prepare('SELECT shippedQty FROM OrderItem WHERE id = ?').get('shipment-item-1')).toEqual({ shippedQty: 1 });
  });
});
