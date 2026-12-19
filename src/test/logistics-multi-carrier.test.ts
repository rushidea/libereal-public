// @vitest-environment node

import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth }));

import { GET as adminLogisticsExceptionsGET } from '@/app/api/admin/fulfillment/logistics-exceptions/route';
import { GET as cronLogisticsSyncGET, POST as cronLogisticsSyncPOST } from '@/app/api/cron/logistics-tracking-sync/route';
import { resetEphemeralStoreForTests } from '@/lib/ephemeral-store';
import {
  isApiTrackingSupported,
  registerCarrierAdapter,
  resolveCarrierTrackingMode,
  unregisterCarrierAdapter,
} from '@/lib/logistics/adapters';
import { recordCarrierApiLog } from '@/lib/logistics/api-log';
import {
  buildManualQueryUrl,
  detectCarrierCode,
  guessCarrierFromWaybill,
  isCarrierEnvEnabled,
} from '@/lib/logistics/carrier-registry';
import { defaultClassifyRouteNode } from '@/lib/logistics/status-dictionary';
import {
  computeTrackingNodeHash,
  ensureShipmentTracking,
  syncTrackingRecords,
} from '@/lib/logistics/sync-service';
import type { CarrierAdapter } from '@/lib/logistics/types';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const adminId = 'mc-admin-1';

function seedAdminRole(userId: string) {
  const db = getTestDb();
  seedUser(db, { id: userId, role: 'admin', email: `${userId}@example.test` });
  db.prepare(`INSERT OR IGNORE INTO AdminRole (id, key, name, updatedAt) VALUES ('ops', 'ops', '运营', CURRENT_TIMESTAMP)`).run();
  for (const perm of ['orders.read', 'orders.write']) {
    const [resource, action] = perm.split('.');
    db.prepare(`INSERT OR IGNORE INTO AdminPermission (id, key, resource, action, name) VALUES (?, ?, ?, ?, ?)`).run(perm, perm, resource, action, perm);
    db.prepare(`INSERT OR IGNORE INTO AdminRolePermission (roleId, permissionId) VALUES ('ops', ?)`).run(perm);
  }
  db.prepare(`INSERT OR IGNORE INTO AdminUserRole (userId, roleId) VALUES (?, 'ops')`).run(userId);
}

function seedOrderAndShipment(options: {
  orderId: string;
  shipmentId: string;
  carrier: string;
  waybillNo: string;
}) {
  const db = getTestDb();
  const buyerId = `buyer-${options.orderId}`;
  seedUser(db, { id: buyerId, email: `${buyerId}@example.test` });
  db.prepare(`
    INSERT INTO "Order" (id, customerId, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, 200, 200, 'shipped', 'logistics', '[]', datetime('now', '-2 days'), datetime('now'))
  `).run(options.orderId, buyerId, `${buyerId}@example.test`);

  db.prepare(`
    INSERT INTO Shipment (id, orderId, method, status, carrier, trackingNumber, shippedAt, createdAt, updatedAt)
    VALUES (?, ?, 'logistics', 'shipped', ?, ?, datetime('now', '-2 days'), datetime('now'), datetime('now'))
  `).run(options.shipmentId, options.orderId, options.carrier, options.waybillNo);
}

describe('Multi-carrier logistics foundation', () => {
  const prevCronSecret = process.env.CRON_SECRET;
  const prevSfEnabled = process.env.SF_TRACKING_ENABLED;
  const prevLogisticsSf = process.env.LOGISTICS_ENABLED_SF;

  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    process.env.CRON_SECRET = prevCronSecret;
    process.env.SF_TRACKING_ENABLED = prevSfEnabled;
    process.env.LOGISTICS_ENABLED_SF = prevLogisticsSf;
    closeTestDb();
  });

  beforeEach(() => {
    clearAllTables(getTestDb());
    resetEphemeralStoreForTests();
    process.env.CRON_SECRET = 'mc-cron-secret';
    process.env.SF_TRACKING_ENABLED = 'false';
    delete process.env.LOGISTICS_ENABLED_SF;
  });

  afterEach(() => {
    unregisterCarrierAdapter('JD');
    vi.restoreAllMocks();
  });

  it('detects carriers, guesses waybill prefixes, builds manual URLs, and isolates node hashes', () => {
    expect(guessCarrierFromWaybill('SF1234567890123')).toBe('SF');
    expect(guessCarrierFromWaybill('JDVA1234567890')).toBe('JD');
    expect(guessCarrierFromWaybill('75123456789012')).toBe('ZTO');
    expect(guessCarrierFromWaybill('KY1234567890')).toBe('KYE');
    expect(guessCarrierFromWaybill('YT1234567890123')).toBe('YTO');
    expect(guessCarrierFromWaybill('DPK12345678901')).toBe('DBL');
    expect(guessCarrierFromWaybill('EA123456789CN')).toBe('EMS');

    expect(detectCarrierCode('京东物流', 'JDVA0001')).toBe('JD');
    expect(detectCarrierCode('极兔速递', 'JT123456')).toBe('OTHER');
    expect(detectCarrierCode('', 'SF1234567890123')).toBe('SF');

    expect(resolveCarrierTrackingMode('SF')).toBe('api');
    expect(resolveCarrierTrackingMode('STO')).toBe('manual_link');
    expect(isApiTrackingSupported('顺丰速运', 'SF1234567890123')).toBe(true);
    expect(isApiTrackingSupported('申通快递', '771234567890123')).toBe(false);

    expect(buildManualQueryUrl('JD', 'JDVA123')).toBe('https://www.jdl.com/orderSearch?waybillCode=JDVA123');
    expect(buildManualQueryUrl('OTHER', 'ABC123')).toBeNull();

    // SF preserves legacy hash; non-SF includes carrierCode prefix so identical waybills never collide
    const node = { acceptTime: '2026-12-18T10:00:00.000Z', opCode: '30', remark: '到达分拨中心' };
    const sfHash = computeTrackingNodeHash('SAME1234567890', node, 'SF');
    const jdHash = computeTrackingNodeHash('SAME1234567890', node, 'JD');
    const ztoHash = computeTrackingNodeHash('SAME1234567890', node, 'ZTO');
    expect(sfHash).not.toBe(jdHash);
    expect(jdHash).not.toBe(ztoHash);

    process.env.LOGISTICS_ENABLED_SF = 'true';
    expect(isCarrierEnvEnabled('SF')).toBe(true);
  });

  it('syncs multiple carriers in one pass and isolates disabled or failing carriers', async () => {
    seedOrderAndShipment({
      orderId: 'mc-ord-sf',
      shipmentId: 'mc-ship-sf',
      carrier: '顺丰速运',
      waybillNo: 'SF5000000000001',
    });
    seedOrderAndShipment({
      orderId: 'mc-ord-jd',
      shipmentId: 'mc-ship-jd',
      carrier: '京东物流',
      waybillNo: 'JDVA5000000001',
    });

    const jdAdapter: CarrierAdapter = {
      code: 'JD',
      maxBatchSize: 10,
      requiresPhoneLast4: false,
      isEnabled: () => true,
      hasCredentials: () => true,
      classifyNode: defaultClassifyRouteNode,
      async queryRoutes(items) {
        const routesByWaybill = new Map();
        for (const item of items) {
          routesByWaybill.set(item.waybillNo, [
            {
              acceptTime: '2026-12-18T12:00:00.000Z',
              acceptAddress: '南京亚洲一号',
              opCode: 'DELIVERED',
              remark: '货物已由前台签收',
            },
          ]);
        }
        return {
          routesByWaybill,
          emptyReasonByWaybill: new Map(),
          apiResultCode: '0',
          errorCode: null,
          errorMessage: null,
          rateLimited: false,
          permissionIssue: false,
        };
      },
    };
    registerCarrierAdapter(jdAdapter);

    const sfTracking = await ensureShipmentTracking(prisma, {
      orderId: 'mc-ord-sf',
      shipmentId: 'mc-ship-sf',
      carrier: '顺丰速运',
      trackingNumber: 'SF5000000000001',
    });
    const jdTracking = await ensureShipmentTracking(prisma, {
      orderId: 'mc-ord-jd',
      shipmentId: 'mc-ship-jd',
      carrier: '京东物流',
      trackingNumber: 'JDVA5000000001',
    });

    expect(sfTracking?.carrierCode).toBe('SF');
    expect(jdTracking?.carrierCode).toBe('JD');
    expect(jdTracking?.checkPhoneLast4).toBeNull();

    // Failing SF adapter must not stop JD from syncing cleanly
    const failingSfAdapter: CarrierAdapter = {
      code: 'SF',
      maxBatchSize: 10,
      requiresPhoneLast4: true,
      isEnabled: () => true,
      hasCredentials: () => true,
      classifyNode: defaultClassifyRouteNode,
      async queryRoutes() {
        throw new Error('SF timeout');
      },
    };

    const res = await syncTrackingRecords([sfTracking!.id, jdTracking!.id], {
      adapters: new Map([
        ['SF', failingSfAdapter],
        ['JD', jdAdapter],
      ]),
    });

    expect(res).toEqual({
      processed: 2,
      updated: 1,
      failed: 1,
      skippedDisabled: false,
    });

    const refreshedJd = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: jdTracking!.id } });
    const refreshedSf = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: sfTracking!.id } });
    expect(refreshedJd.displayStage).toBe('signed');
    expect(refreshedJd.isFinalStatus).toBe(true);
    expect(refreshedSf.syncFailCount).toBe(1);
    expect(refreshedSf.syncFailReason).toContain('SF timeout');
  });

  it('records carrierCode on SfApiLog and filters logistics exceptions by carrier', async () => {
    seedAdminRole(adminId);
    auth.mockResolvedValue({ user: { id: adminId, role: 'admin', email: `${adminId}@example.test`, sessionId: `sess-${adminId}` } });

    await recordCarrierApiLog({
      carrierCode: 'JD',
      requestId: 'req-jd-1',
      serviceCode: 'JD_TRACE',
      batchSize: 1,
      apiResultCode: '0',
      errorCode: null,
      latencyMs: 42,
      isSuccess: true,
    });
    const logs = await prisma.sfApiLog.findMany({ where: { carrierCode: 'JD' } });
    expect(logs).toHaveLength(1);

    seedOrderAndShipment({
      orderId: 'mc-ex-sf-ord',
      shipmentId: 'mc-ex-sf-ship',
      carrier: '顺丰速运',
      waybillNo: 'SF6000000000001',
    });
    seedOrderAndShipment({
      orderId: 'mc-ex-jd-ord',
      shipmentId: 'mc-ex-jd-ship',
      carrier: '京东物流',
      waybillNo: 'JDVA6000000001',
    });

    const db = getTestDb();
    db.prepare(`
      INSERT INTO ShipmentTracking (
        id, orderId, shipmentId, direction, carrierCode, waybillNo,
        displayStage, isFinalStatus, isException, latestRemark, shippedAt, createdAt, updatedAt
      ) VALUES
        ('mc-trk-sf', 'mc-ex-sf-ord', 'mc-ex-sf-ship', 'outbound', 'SF', 'SF6000000000001', 'exception', 0, 1, '顺丰异常滞留', datetime('now', '-2 days'), datetime('now'), datetime('now')),
        ('mc-trk-jd', 'mc-ex-jd-ord', 'mc-ex-jd-ship', 'outbound', 'JD', 'JDVA6000000001', 'exception', 0, 1, '京东异常滞留', datetime('now', '-2 days'), datetime('now'), datetime('now'))
    `).run();

    const jdOnlyRes = await adminLogisticsExceptionsGET(
      new NextRequest('http://localhost/api/admin/fulfillment/logistics-exceptions?carrier=JD'),
    );
    expect(jdOnlyRes.status).toBe(200);
    const jdBody = await jdOnlyRes.json();
    expect(jdBody.carrierCounts).toEqual({ SF: 1, JD: 1 });
    expect(jdBody.counts.total).toBe(1);
    expect(jdBody.items).toHaveLength(1);
    expect(jdBody.items[0]).toMatchObject({
      carrierCode: 'JD',
      carrierLabel: '京东物流',
      waybillNo: 'JDVA6000000001',
    });
  });

  it('requires x-cron-secret for /api/cron/logistics-tracking-sync and skips cleanly when all carriers disabled', async () => {
    const unauthorized = await cronLogisticsSyncGET(
      new NextRequest('http://localhost/api/cron/logistics-tracking-sync'),
    );
    expect(unauthorized.status).toBe(401);

    const ok = await cronLogisticsSyncPOST(
      new NextRequest('http://localhost/api/cron/logistics-tracking-sync', {
        method: 'POST',
        headers: { 'x-cron-secret': 'mc-cron-secret' },
      }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, skipped: 'disabled' });
  });
});
