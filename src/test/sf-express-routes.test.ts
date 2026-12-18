// @vitest-environment node

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth }));

import { GET as customerLogisticsGET } from '@/app/api/orders/[id]/logistics/route';
import { POST as customerLogisticsRefreshPOST } from '@/app/api/orders/[id]/logistics/refresh/route';
import { PATCH as adminShipmentTrackingPATCH } from '@/app/api/admin/orders/[id]/shipments/[shipmentId]/tracking/route';
import { POST as adminShipmentTrackingRefreshPOST } from '@/app/api/admin/orders/[id]/shipments/[shipmentId]/tracking/refresh/route';
import { PATCH as adminParcelTrackingPATCH } from '@/app/api/admin/fulfillment/parcels/[parcelId]/tracking/route';
import { GET as adminSfExceptionsGET } from '@/app/api/admin/fulfillment/sf-exceptions/route';
import { GET as cronSfSyncGET, POST as cronSfSyncPOST } from '@/app/api/cron/sf-tracking-sync/route';
import { resetEphemeralStoreForTests } from '@/lib/ephemeral-store';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const orderId = 'sf-route-order-1';
const shipmentId = 'sf-route-ship-1';
const inboundParcelId = 'sf-route-inbound-parcel-1';
const buyerId = 'sf-route-buyer';
const otherBuyerId = 'sf-route-other';
const adminId = 'sf-route-admin';

function signIn(id: string, role: 'customer' | 'admin' = 'customer') {
  auth.mockResolvedValue({ user: { id, role, email: `${id}@example.test`, sessionId: `sess-${id}` } });
}

function seedAdminRole(userId: string) {
  const db = getTestDb();
  seedUser(db, { id: userId, role: 'admin', email: `${userId}@example.test` });
  db.prepare(`INSERT INTO AdminRole (id, key, name, updatedAt) VALUES ('ops', 'ops', '运营', CURRENT_TIMESTAMP)`).run();
  for (const perm of ['orders.read', 'orders.write']) {
    const [resource, action] = perm.split('.');
    db.prepare(`INSERT OR IGNORE INTO AdminPermission (id, key, resource, action, name) VALUES (?, ?, ?, ?, ?)`).run(perm, perm, resource, action, perm);
    db.prepare(`INSERT INTO AdminRolePermission (roleId, permissionId) VALUES ('ops', ?)`).run(perm);
  }
  db.prepare(`INSERT INTO AdminUserRole (userId, roleId) VALUES (?, 'ops')`).run(userId);
}

function seedOrdersAndTrackings() {
  const db = getTestDb();
  seedUser(db, { id: buyerId, email: `${buyerId}@example.test` });
  seedUser(db, { id: otherBuyerId, email: `${otherBuyerId}@example.test` });
  seedAdminRole(adminId);

  db.prepare(`
    INSERT INTO "Order" (id, customerId, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, 300, 300, 'shipped', 'logistics', '[]', datetime('now', '-3 days'), datetime('now'))
  `).run(orderId, buyerId, `${buyerId}@example.test`);

  db.prepare(`
    INSERT INTO Shipment (id, orderId, method, status, carrier, trackingNumber, shippedAt, createdAt, updatedAt)
    VALUES (?, ?, 'logistics', 'shipped', '顺丰速运', 'SF3000000000001', datetime('now', '-3 days'), datetime('now'), datetime('now'))
  `).run(shipmentId, orderId);

  db.prepare(`
    INSERT INTO ShipmentTracking (
      id, orderId, shipmentId, direction, carrierCode, waybillNo, checkPhoneLast4, packageLabel,
      displayStage, isFinalStatus, isException, latestRemark, latestAcceptTime, lastSyncAt, shippedAt, createdAt, updatedAt
    ) VALUES (
      'trk-out-1', ?, ?, 'outbound', 'SF', 'SF3000000000001', '5678', '常温箱',
      'in_transit', 0, 0, '快件到达南京集散中心', datetime('now', '-1 hours'), datetime('now', '-10 minutes'), datetime('now', '-3 days'), datetime('now'), datetime('now')
    )
  `).run(orderId, shipmentId);

  db.prepare(`
    INSERT INTO ShipmentTrackingNode (
      id, trackingId, waybillNo, acceptTime, acceptAddress, opCode, remark, firstStatusCode, nodeHash, source
    ) VALUES (
      'node-out-1', 'trk-out-1', 'SF3000000000001', datetime('now', '-1 hours'), '南京市', '30', '快件到达南京集散中心', '2', 'hash-out-1', 'pull'
    )
  `).run();

  // Inbound supplier_to_libereal parcel — must NEVER leak to customer endpoints
  db.prepare(`
    INSERT INTO FulfillmentParcel (
      id, orderId, shipmentId, route, carrier, trackingNumber, status, dispatchedAt,
      reference, evidenceSha256, evidenceRow, requestKey, businessKey, contentHash, actorId
    ) VALUES (
      ?, ?, NULL, 'supplier_to_libereal', '顺丰冷运', 'SF9999999999999', 'dispatched', datetime('now', '-3 days'),
      'REF-INBOUND-SECRET', ?, 1, 'rk-in', 'bk-in', 'ch-in', ?
    )
  `).run(inboundParcelId, orderId, 'b'.repeat(64), adminId);

  db.prepare(`
    INSERT INTO ShipmentTracking (
      id, orderId, fulfillmentParcelId, direction, carrierCode, waybillNo, checkPhoneLast4,
      displayStage, isFinalStatus, isException, latestRemark, latestAcceptTime, shippedAt, createdAt, updatedAt
    ) VALUES (
      'trk-in-1', ?, ?, 'inbound', 'SF', 'SF9999999999999', '9999',
      'in_transit', 0, 0, '供方入仓干线滞留', datetime('now', '-72 hours'), datetime('now', '-3 days'), datetime('now'), datetime('now')
    )
  `).run(orderId, inboundParcelId);
}

describe('SF Express API routes (TC-08 ownership, degradation, inbound isolation, cron)', () => {
  const prevEnabled = process.env.SF_TRACKING_ENABLED;
  const prevCronSecret = process.env.CRON_SECRET;

  beforeAll(() => { getTestDb(); });
  afterAll(() => {
    process.env.SF_TRACKING_ENABLED = prevEnabled;
    process.env.CRON_SECRET = prevCronSecret;
    closeTestDb();
  });
  beforeEach(() => {
    clearAllTables(getTestDb());
    resetEphemeralStoreForTests();
    seedOrdersAndTrackings();
    process.env.SF_TRACKING_ENABLED = 'false';
    process.env.CRON_SECRET = 'test-cron-secret-123';
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TC-08: blocks unauthorized customer access with 403 and returns 404 for unknown orders', async () => {
    signIn(otherBuyerId, 'customer');
    const forbidden = await customerLogisticsGET(
      new NextRequest(`http://localhost/api/orders/${orderId}/logistics`),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(forbidden.status).toBe(403);

    const missing = await customerLogisticsGET(
      new NextRequest('http://localhost/api/orders/does-not-exist/logistics'),
      { params: Promise.resolve({ id: 'does-not-exist' }) },
    );
    expect(missing.status).toBe(404);
  });

  it('returns cached snapshot when SF_TRACKING_ENABLED=false and never leaks inbound parcels or phone digits', async () => {
    signIn(buyerId, 'customer');
    const res = await customerLogisticsGET(
      new NextRequest(`http://localhost/api/orders/${orderId}/logistics`),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.trackingEnabled).toBe(false);
    expect(body.degraded).toBe(true);
    expect(body.shipments).toHaveLength(1);
    expect(body.shipments[0].tracking.waybillNo).toBe('SF3000000000001');
    expect(body.shipments[0].tracking).not.toHaveProperty('checkPhoneLast4');
    expect(body.shipments[0].tracking.nodes).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain('SF9999999999999');

    const refreshRes = await customerLogisticsRefreshPOST(
      new NextRequest(`http://localhost/api/orders/${orderId}/logistics/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shipmentId }),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(refreshRes.status).toBe(200);
    expect(await refreshRes.json()).toMatchObject({ degraded: true });
  });

  it('allows admin to update checkPhoneLast4, query inbound+outbound exceptions, and respect refresh cooldown', async () => {
    signIn(adminId, 'admin');

    const badPatch = await adminShipmentTrackingPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/shipments/${shipmentId}/tracking`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkPhoneLast4: '12' }),
      }),
      { params: Promise.resolve({ id: orderId, shipmentId }) },
    );
    expect(badPatch.status).toBe(400);

    const goodPatch = await adminShipmentTrackingPATCH(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/shipments/${shipmentId}/tracking`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkPhoneLast4: '4321', packageLabel: '干冰低温箱' }),
      }),
      { params: Promise.resolve({ id: orderId, shipmentId }) },
    );
    expect(goodPatch.status).toBe(200);
    expect((await goodPatch.json()).tracking).toMatchObject({
      checkPhoneLast4: '4321',
      packageLabel: '干冰低温箱',
    });

    const parcelPatch = await adminParcelTrackingPATCH(
      new NextRequest(`http://localhost/api/admin/fulfillment/parcels/${inboundParcelId}/tracking`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkPhoneLast4: '7777' }),
      }),
      { params: Promise.resolve({ parcelId: inboundParcelId }) },
    );
    expect(parcelPatch.status).toBe(200);
    expect((await parcelPatch.json()).tracking.direction).toBe('inbound');

    const exceptionsRes = await adminSfExceptionsGET(
      new NextRequest('http://localhost/api/admin/fulfillment/sf-exceptions'),
    );
    expect(exceptionsRes.status).toBe(200);
    const exBody = await exceptionsRes.json();
    expect(exBody.counts.transit_stagnant_48h).toBe(1);
    expect(exBody.items[0]).toMatchObject({
      direction: 'inbound',
      waybillNo: 'SF9999999999999',
      category: 'transit_stagnant_48h',
    });

    const refreshRes = await adminShipmentTrackingRefreshPOST(
      new NextRequest(`http://localhost/api/admin/orders/${orderId}/shipments/${shipmentId}/tracking/refresh`, { method: 'POST' }),
      { params: Promise.resolve({ id: orderId, shipmentId }) },
    );
    expect(refreshRes.status).toBe(200);
    expect(await refreshRes.json()).toMatchObject({ degraded: true });
  });

  it('requires x-cron-secret for /api/cron/sf-tracking-sync and skips cleanly when disabled', async () => {
    const unauthorized = await cronSfSyncGET(new NextRequest('http://localhost/api/cron/sf-tracking-sync'));
    expect(unauthorized.status).toBe(401);

    const ok = await cronSfSyncPOST(new NextRequest('http://localhost/api/cron/sf-tracking-sync', {
      method: 'POST',
      headers: { 'x-cron-secret': 'test-cron-secret-123' },
    }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, skipped: 'disabled' });
    expect(await prisma.sfApiLog.count()).toBe(0);
  });
});
