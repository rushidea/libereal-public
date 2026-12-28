// @vitest-environment node

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEphemeralStoreForTests } from '@/lib/ephemeral-store';
import { prisma } from '@/lib/prisma';
import { getSfAccessToken } from '@/lib/sf-express/auth';
import { querySfRoutes } from '@/lib/sf-express/client';
import { isSfExpressCarrier, normalizePhoneLast4, type SfConfig } from '@/lib/sf-express/config';
import {
  aggregateOrderLogisticsStage,
  computeStagnationCategory,
  resolveTrackingSummary,
} from '@/lib/sf-express/status-dictionary';
import {
  applySfRouteNodes,
  ensureShipmentTracking,
  syncDueSfTrackings,
  syncTrackingRecords,
  tryAcquireAdminRefreshCooldown,
  tryAcquireCustomerRefreshCooldown,
} from '@/lib/sf-express/sync-service';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const TEST_CONFIG: SfConfig = {
  enabled: true,
  env: 'sandbox',
  partnerId: 'TEST_PARTNER_ID',
  checkWord: 'TEST_CHECK_WORD',
  oauthUrl: 'https://sfapi-sbox.sf-express.com/oauth2/accessToken',
  apiBaseUrl: 'https://sfapi-sbox.sf-express.com/std/service',
  defaultSenderPhoneLast4: '8888',
  warehousePhoneLast4: '9999',
};

function seedOrderAndShipment(options: {
  orderId?: string;
  shipmentId?: string;
  waybillNo?: string;
  carrier?: string;
  phone?: string;
  shippedAt?: Date;
} = {}) {
  const db = getTestDb();
  const orderId = options.orderId ?? 'sf-order-1';
  const shipmentId = options.shipmentId ?? 'sf-ship-1';
  const waybillNo = options.waybillNo ?? 'SF1000000000001';
  const carrier = options.carrier ?? '顺丰速运';
  const phone = options.phone ?? '13800131234';
  const shippedAt = (options.shippedAt ?? new Date('2026-12-17T08:00:00.000Z')).toISOString();

  seedUser(db, { id: `buyer-${orderId}`, email: `${orderId}@example.test` });
  db.prepare(`
    INSERT INTO "Order" (id, customerId, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, 500, 500, 'shipped', 'logistics', '[]', ?, ?)
  `).run(orderId, `buyer-${orderId}`, `${orderId}@example.test`, shippedAt, shippedAt);

  db.prepare(`
    INSERT INTO OrderAddressSnapshot (id, orderId, name, phone, address)
    VALUES (?, ?, '测试收件人', ?, '南京市栖霞区测试路1号')
  `).run(`addr-${orderId}`, orderId, phone);

  db.prepare(`
    INSERT INTO Shipment (id, orderId, method, status, carrier, trackingNumber, shippedAt, createdAt, updatedAt)
    VALUES (?, ?, 'logistics', 'shipped', ?, ?, ?, ?, ?)
  `).run(shipmentId, orderId, carrier, waybillNo, shippedAt, shippedAt, shippedAt);

  return { orderId, shipmentId, waybillNo };
}

function makeSfFetchMock(routeMap: Record<string, unknown[]>, options: {
  failFirstCallWithExpiredToken?: boolean;
  permissionIssue?: boolean;
} = {}) {
  let tokenCounter = 0;
  let serviceCalls = 0;
  let expiredOnce = false;

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/oauth2/accessToken')) {
      tokenCounter += 1;
      return Response.json({
        apiResultCode: 'A1000',
        apiResultData: JSON.stringify({ accessToken: `tok-${tokenCounter}`, expiresIn: 7200 }),
      });
    }

    serviceCalls += 1;
    if (options.failFirstCallWithExpiredToken && !expiredOnce) {
      expiredOnce = true;
      return Response.json({
        apiResultCode: 'A1001',
        apiErrorMsg: 'accessToken invalid or expired',
      });
    }

    if (options.permissionIssue) {
      return Response.json({
        apiResultCode: 'A1000',
        apiResultData: JSON.stringify({
          success: false,
          errorCode: 'S0002',
          errorMsg: '手机尾号校验未通过',
        }),
      });
    }

    const routeResps = Object.entries(routeMap).map(([mailNo, routes]) => ({ mailNo, routes }));
    return Response.json({
      apiResultCode: 'A1000',
      apiResultData: JSON.stringify({
        success: 'true',
        errorCode: 'S0000',
        msgData: { routeResps },
      }),
    });
  });

  return {
    fetchMock: fetchMock as unknown as typeof fetch,
    getCounts: () => ({ tokenCounter, serviceCalls }),
  };
}

describe('SF Express core service (TC-01..TC-07 + inbound)', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    clearAllTables(getTestDb());
    resetEphemeralStoreForTests();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('recognizes SF carriers/waybills and extracts phone last 4 digits safely', () => {
    expect(isSfExpressCarrier('顺丰速运', 'SF1234567890123')).toBe(true);
    expect(isSfExpressCarrier('顺丰', '123456')).toBe(true);
    expect(isSfExpressCarrier('圆通速递', 'YT1234567890123')).toBe(false);
    expect(isSfExpressCarrier('', 'SF1234567890123')).toBe(true);
    expect(normalizePhoneLast4('+86 138-0013-9876')).toBe('9876');
    expect(normalizePhoneLast4('123')).toBeNull();
  });

  it('TC-01: tracks full lifecycle up to signed and stops polling without mutating Order.status', async () => {
    const { orderId, shipmentId, waybillNo } = seedOrderAndShipment();
    const tracking = await ensureShipmentTracking(prisma, {
      orderId,
      shipmentId,
      direction: 'outbound',
      carrier: '顺丰速运',
      trackingNumber: waybillNo,
    }, TEST_CONFIG);

    expect(tracking).not.toBeNull();
    expect(tracking!.checkPhoneLast4).toBe('1234');

    const { fetchMock } = makeSfFetchMock({
      [waybillNo]: [
        { acceptTime: '2026-12-17 09:00:00', acceptAddress: '南京市', opCode: '50', firstStatusCode: '1', remark: '顺丰速运 已收取快件' },
        { acceptTime: '2026-12-17 18:00:00', acceptAddress: '无锡中转场', opCode: '30', firstStatusCode: '2', remark: '快件已发车' },
        { acceptTime: '2026-12-18 08:30:00', acceptAddress: '北京市', opCode: '44', firstStatusCode: '3', remark: '正在派送中' },
        { acceptTime: '2026-12-18 11:15:00', acceptAddress: '北京市海淀区', opCode: '80', firstStatusCode: '4', remark: '已签收，签收人：前台' },
      ],
    });

    const res = await syncTrackingRecords([tracking!.id], { config: TEST_CONFIG, fetchImpl: fetchMock });
    expect(res).toEqual({ processed: 1, updated: 1, failed: 0, skippedDisabled: false });

    const updatedTracking = await prisma.shipmentTracking.findUniqueOrThrow({
      where: { id: tracking!.id },
      include: { nodes: true },
    });
    expect(updatedTracking.displayStage).toBe('signed');
    expect(updatedTracking.isFinalStatus).toBe(true);
    expect(updatedTracking.nextSyncAt).toBeNull();
    expect(updatedTracking.nodes).toHaveLength(4);

    // Outbound signed tracking now confirms Shipment delivery automatically; Order without items stays shipped
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    expect(order.status).toBe('shipped');
    expect(shipment.status).toBe('delivered');
    expect(shipment.deliveredAt).not.toBeNull();
  });

  it('TC-02: aggregates multi-package status prioritizing exception then slowest stage', () => {
    expect(aggregateOrderLogisticsStage([
      { displayStage: 'signed', isException: false },
      { displayStage: 'in_transit', isException: false },
      { displayStage: 'exception', isException: true },
    ])).toBe('exception');

    expect(aggregateOrderLogisticsStage([
      { displayStage: 'signed', isException: false },
      { displayStage: 'delivering', isException: false },
      { displayStage: 'collected', isException: false },
    ])).toBe('collected');
  });

  it('TC-03 & TC-04: distinguishes bad phone permission vs over-90-day empty routes cleanly', async () => {
    const oldDate = new Date(Date.now() - 95 * 24 * 60 * 60 * 1000);
    const oldOrder = seedOrderAndShipment({
      orderId: 'sf-old-order',
      shipmentId: 'sf-old-ship',
      waybillNo: 'SF1000000000090',
      shippedAt: oldDate,
    });
    const oldTracking = await ensureShipmentTracking(prisma, {
      orderId: oldOrder.orderId,
      shipmentId: oldOrder.shipmentId,
      carrier: '顺丰',
      trackingNumber: oldOrder.waybillNo,
      shippedAt: oldDate,
    }, TEST_CONFIG);

    const emptyRes = await syncTrackingRecords([oldTracking!.id], {
      config: TEST_CONFIG,
      fetchImpl: makeSfFetchMock({ [oldOrder.waybillNo]: [] }).fetchMock,
    });
    expect(emptyRes.updated).toBe(1);
    const savedOld = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: oldTracking!.id } });
    expect(savedOld.emptyReason).toBe('expired_over_90d');
    expect(savedOld.isFinalStatus).toBe(true);

    // TC-03: Phone mismatch / permission error
    const recentOrder = seedOrderAndShipment({
      orderId: 'sf-perm-order',
      shipmentId: 'sf-perm-ship',
      waybillNo: 'SF1000000000091',
      shippedAt: new Date(),
    });
    const permTracking = await ensureShipmentTracking(prisma, {
      orderId: recentOrder.orderId,
      shipmentId: recentOrder.shipmentId,
      carrier: '顺丰',
      trackingNumber: recentOrder.waybillNo,
      shippedAt: new Date(),
    }, TEST_CONFIG);
    await syncTrackingRecords([permTracking!.id], {
      config: TEST_CONFIG,
      fetchImpl: makeSfFetchMock({}, { permissionIssue: true }).fetchMock,
    });
    const savedPerm = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: permTracking!.id } });
    expect(savedPerm.emptyReason).toBe('phone_mismatch_or_no_permission');
    expect(savedPerm.isFinalStatus).toBe(false);
  });

  it('TC-05: enforces customer 5m and admin 60s refresh cooldowns', async () => {
    expect(await tryAcquireCustomerRefreshCooldown('trk-1')).toBe(true);
    expect(await tryAcquireCustomerRefreshCooldown('trk-1')).toBe(false);

    expect(await tryAcquireAdminRefreshCooldown('trk-1')).toBe(true);
    expect(await tryAcquireAdminRefreshCooldown('trk-1')).toBe(false);
  });

  it('TC-06: flags carrier exception nodes, voided/locker codes, and 24h/48h stagnation alerts', () => {
    const exceptionSummary = resolveTrackingSummary([
      {
        acceptTime: '2026-12-18 10:00:00',
        acceptAddress: '南京市',
        opCode: '33',
        firstStatusCode: '13',
        reasonCode: '12',
        remark: '快件滞留网点，收件人电话无人接听',
      },
    ]);
    expect(exceptionSummary.displayStage).toBe('exception');
    expect(exceptionSummary.isException).toBe(true);
    expect(exceptionSummary.exceptionReasonCode).toBe('12');

    // SF firstStatusCode=5 is 已作废 (voided), 11 is 待取件 (delivering), 8000+reason=6 is exception
    expect(resolveTrackingSummary([
      { acceptTime: '2026-12-18 10:00:00', opCode: '33', firstStatusCode: '5', secondaryStatusCode: '501', reasonCode: '79', remark: '网点作废' },
    ]).displayStage).toBe('voided');
    expect(resolveTrackingSummary([
      { acceptTime: '2026-12-18 10:00:00', opCode: '125', firstStatusCode: '11', secondaryStatusCode: '1101', remark: '快递员已投递至丰巢柜' },
    ]).displayStage).toBe('delivering');
    expect(resolveTrackingSummary([
      { acceptTime: '2026-12-18 10:00:00', opCode: '8000', firstStatusCode: '4', secondaryStatusCode: '401', reasonCode: '6', remark: '快件遗失' },
    ]).displayStage).toBe('exception');

    const now = new Date('2026-12-18T12:00:00.000Z');
    expect(computeStagnationCategory({
      displayStage: 'pending_pickup',
      isFinalStatus: false,
      isException: false,
      syncFailCount: 0,
      latestAcceptTime: null,
      shippedAt: new Date('2026-12-17T10:00:00.000Z'),
    }, now)).toBe('pickup_overdue_24h');

    expect(computeStagnationCategory({
      displayStage: 'in_transit',
      isFinalStatus: false,
      isException: false,
      syncFailCount: 0,
      latestAcceptTime: new Date('2026-12-16T08:00:00.000Z'),
      shippedAt: new Date('2026-12-15T08:00:00.000Z'),
    }, now)).toBe('transit_stagnant_48h');
  });

  it('TC-07: refreshes expired OAuth2 token once automatically and deduplicates route nodes idempotently', async () => {
    const { orderId, shipmentId, waybillNo } = seedOrderAndShipment();
    const tracking = await ensureShipmentTracking(prisma, {
      orderId,
      shipmentId,
      carrier: '顺丰',
      trackingNumber: waybillNo,
    }, TEST_CONFIG);

    const { fetchMock, getCounts } = makeSfFetchMock(
      {
        [waybillNo]: [
          { acceptTime: '2026-12-18 09:00:00', acceptAddress: '南京', opCode: '50', firstStatusCode: '1', remark: '已揽收' },
        ],
      },
      { failFirstCallWithExpiredToken: true },
    );

    // Pre-populate cached token, then watch querySfRoutes retry once after A1001
    const firstToken = await getSfAccessToken({ config: TEST_CONFIG, fetchImpl: fetchMock });
    expect(firstToken).toBe('tok-1');

    const res = await querySfRoutes([{ waybillNo, checkPhoneLast4: '1234' }], {
      config: TEST_CONFIG,
      fetchImpl: fetchMock,
    });
    expect(res.routesByWaybill.get(waybillNo)).toHaveLength(1);
    expect(getCounts().tokenCounter).toBe(2);
    expect(getCounts().serviceCalls).toBe(2);

    // Audit log recorded sanitized entries (both failure and retry success)
    expect(await prisma.sfApiLog.count()).toBe(2);

    // Re-ingesting same nodes multiple times (pull + push) produces zero duplicates
    await applySfRouteNodes(prisma, tracking!.id, waybillNo, res.routesByWaybill.get(waybillNo)!, { source: 'pull' });
    await applySfRouteNodes(prisma, tracking!.id, waybillNo, res.routesByWaybill.get(waybillNo)!, { source: 'push' });
    expect(await prisma.shipmentTrackingNode.count({ where: { trackingId: tracking!.id } })).toBe(1);
  });

  it('tracks supplier_to_libereal inbound parcels and runs due cron sync', async () => {
    const { orderId } = seedOrderAndShipment();
    const db = getTestDb();
    db.prepare(`
      INSERT INTO FulfillmentParcel (
        id, orderId, shipmentId, route, carrier, trackingNumber, status, dispatchedAt,
        reference, evidenceSha256, evidenceRow, requestKey, businessKey, contentHash, actorId
      ) VALUES (
        'inbound-parcel-1', ?, NULL, 'supplier_to_libereal', '顺丰冷运', 'SF2000000000001', 'dispatched', datetime('now'),
        'REF-IN-1', ?, 1, 'rk-1', 'bk-1', 'ch-1', 'admin-1'
      )
    `).run(orderId, 'a'.repeat(64));

    const inboundTracking = await ensureShipmentTracking(prisma, {
      orderId,
      fulfillmentParcelId: 'inbound-parcel-1',
      direction: 'inbound',
      carrier: '顺丰冷运',
      trackingNumber: 'SF2000000000001',
    }, TEST_CONFIG);

    expect(inboundTracking!.direction).toBe('inbound');
    expect(inboundTracking!.shipmentId).toBeNull();
    expect(inboundTracking!.checkPhoneLast4).toBe('9999');

    const { fetchMock } = makeSfFetchMock({
      SF1000000000001: [],
      SF2000000000001: [
        { acceptTime: '2026-12-18 10:00:00', acceptAddress: '苏州', opCode: '30', firstStatusCode: '2', remark: '冷运干线运输中' },
      ],
    });

    const cronRes = await syncDueSfTrackings(100, { config: TEST_CONFIG, fetchImpl: fetchMock });
    expect(cronRes.ok).toBe(true);
    expect(cronRes.updated).toBe(1);

    const savedInbound = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: inboundTracking!.id } });
    expect(savedInbound.displayStage).toBe('in_transit');
  });
});
