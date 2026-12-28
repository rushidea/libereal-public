// @vitest-environment node

import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEphemeralStoreForTests } from '@/lib/ephemeral-store';
import { isApiTrackingSupported } from '@/lib/logistics/adapters';
import {
  classifyKyeNode,
  computeKyeMd5Sign,
  createKyeCarrierAdapter,
  getKyeAccessToken,
  KYE_METHOD_CUSTOMER_ROUTE,
  KYE_METHOD_PHONE_ROUTE,
  type KyeConfig,
} from '@/lib/logistics/adapters/kye.adapter';
import {
  ensureShipmentTracking,
  syncTrackingRecords,
} from '@/lib/logistics/sync-service';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const TEST_KYE_PHONE_CONFIG: KyeConfig = {
  enabled: true,
  env: 'sandbox',
  appKey: '86651',
  appSecret: 'test_kye_secret',
  platformFlag: 'test_platform_flag',
  customerCode: null,
  signMode: 'md5',
  apiBaseUrl: 'https://open.ky-express.com/sandbox/router/rest',
  tokenUrl: 'https://open.ky-express.com/security/sandbox/accessToken',
  defaultSenderPhoneLast4: '8888',
  warehousePhoneLast4: '9999',
};

function seedOrderAndShipment(options: {
  orderId?: string;
  shipmentId?: string;
  waybillNo?: string;
  phone?: string;
} = {}) {
  const db = getTestDb();
  const orderId = options.orderId ?? 'kye-order-1';
  const shipmentId = options.shipmentId ?? 'kye-ship-1';
  const waybillNo = options.waybillNo ?? 'KY100059800035';
  const phone = options.phone ?? '13800136789';
  const nowIso = new Date('2026-12-18T08:00:00.000Z').toISOString();

  seedUser(db, { id: `buyer-${orderId}`, email: `${orderId}@example.test` });
  db.prepare(`
    INSERT INTO "Order" (id, customerId, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, 800, 800, 'shipped', 'logistics', '[]', ?, ?)
  `).run(orderId, `buyer-${orderId}`, `${orderId}@example.test`, nowIso, nowIso);

  db.prepare(`
    INSERT INTO OrderAddressSnapshot (id, orderId, name, phone, address)
    VALUES (?, ?, '测试收件人', ?, '南京市雨花台区西善桥南路108号')
  `).run(`addr-${orderId}`, orderId, phone);

  db.prepare(`
    INSERT INTO Shipment (id, orderId, method, status, carrier, trackingNumber, shippedAt, createdAt, updatedAt)
    VALUES (?, ?, 'logistics', 'shipped', '跨越速运', ?, ?, ?, ?)
  `).run(shipmentId, orderId, waybillNo, nowIso, nowIso, nowIso);

  return { orderId, shipmentId, waybillNo };
}

describe('Kuayue Express (KYE) adapter', () => {
  beforeAll(() => {
    getTestDb();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    clearAllTables(getTestDb());
    resetEphemeralStoreForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes 32-char uppercase MD5 sign, refreshes expired token once, and queries phone-verified route', async () => {
    expect(isApiTrackingSupported('跨越速运', 'KY100059800035')).toBe(true);
    const adapter = createKyeCarrierAdapter(TEST_KYE_PHONE_CONFIG);
    expect(adapter.maxBatchSize).toBe(1);
    expect(adapter.requiresPhoneLast4).toBe(true);

    let tokenCalls = 0;
    let routeCalls = 0;
    let capturedHeaders: Headers | null = null;
    let capturedBody = '';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/accessToken')) {
        tokenCalls += 1;
        expect(new Headers(init?.headers).get('X-from')).toBe('openapi_app');
        return Response.json({
          code: 0,
          msg: 'OK',
          success: true,
          data: { token: `kye-tok-${tokenCalls}`, expire_time: 7200 },
        });
      }

      routeCalls += 1;
      capturedHeaders = new Headers(init?.headers);
      capturedBody = String(init?.body ?? '');

      if (routeCalls === 1) {
        return Response.json({ code: 6001, msg: 'token expired', success: false });
      }

      return Response.json({
        code: 10000,
        msg: '请求成功',
        success: true,
        data: {
          resultCount: 1,
          esWaybill: [
            {
              waybillNumber: 'KY100059800035',
              exteriorRouteList: [
                {
                  id: 3,
                  routeStep: '揽件完毕',
                  routeDescription: '跨越取派员已完成揽件',
                  uploadDate: '2026-12-18 18:00:00',
                  city: '苏州市',
                },
              ],
            },
          ],
        },
      });
    }) as unknown as typeof fetch;

    const initialToken = await getKyeAccessToken({ config: TEST_KYE_PHONE_CONFIG, fetchImpl: fetchMock });
    expect(initialToken).toBe('kye-tok-1');

    const res = await adapter.queryRoutes(
      [{ waybillNo: 'KY100059800035', checkPhoneLast4: '6789' }],
      { fetchImpl: fetchMock },
    );

    expect(tokenCalls).toBe(2);
    expect(routeCalls).toBe(2);
    expect(capturedHeaders!.get('method')).toBe(KYE_METHOD_PHONE_ROUTE);
    expect(capturedHeaders!.get('token')).toBe('kye-tok-2');
    const ts = capturedHeaders!.get('timestamp')!;
    const expectedSign = createHash('md5')
      .update(`${TEST_KYE_PHONE_CONFIG.appSecret}${ts}${capturedBody}`, 'utf8')
      .digest('hex')
      .toUpperCase();
    expect(capturedHeaders!.get('sign')).toBe(expectedSign);
    expect(computeKyeMd5Sign(TEST_KYE_PHONE_CONFIG.appSecret, ts, capturedBody)).toBe(expectedSign);

    const nodes = res.routesByWaybill.get('KY100059800035')!;
    expect(nodes).toHaveLength(1);
    // 18:00:00 CST (+08:00) converts deterministically to 10:00:00Z
    expect(nodes[0]!.acceptTime).toBe('2026-12-18T10:00:00.000Z');
  });

  it('tracks KYE lifecycle to signed (id=100), supports customerCode batch mode, and logs carrierCode=KYE', async () => {
    const { orderId, shipmentId, waybillNo } = seedOrderAndShipment();
    const adapter = createKyeCarrierAdapter(TEST_KYE_PHONE_CONFIG);

    const tracking = await ensureShipmentTracking(
      prisma,
      {
        orderId,
        shipmentId,
        carrier: '跨越速运',
        trackingNumber: waybillNo,
      },
      { adapter },
    );

    expect(tracking!.carrierCode).toBe('KYE');
    expect(tracking!.checkPhoneLast4).toBe('6789');

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/accessToken')) {
        return Response.json({
          code: 0,
          msg: 'OK',
          success: true,
          data: { token: 'kye-tok-live', expire_time: 7200 },
        });
      }
      return Response.json({
        code: 10000,
        msg: '请求成功',
        success: true,
        data: {
          resultCount: 1,
          esWaybill: [
            {
              waybillNumber: waybillNo,
              exteriorRouteList: [
                { id: 220, routeStep: '取货调度', routeDescription: '已调度司机', uploadDate: '2026-12-18 09:00:00', city: '苏州市' },
                { id: 3, routeStep: '揽件完毕', routeDescription: '已揽件', uploadDate: '2026-12-18 10:00:00', city: '苏州市' },
                { id: 35, routeStep: '干线到达', routeDescription: '到达南京分拨中心', uploadDate: '2026-12-18 14:00:00', city: '南京市' },
                { id: 12, routeStep: '准备派送', routeDescription: '正在派送中', uploadDate: '2026-12-18 16:00:00', city: '南京市' },
                { id: 100, routeStep: '签收完毕', routeDescription: '已签收，签收人：王松', uploadDate: '2026-12-18 17:30:00', city: '南京市' },
              ],
            },
          ],
        },
      });
    }) as unknown as typeof fetch;

    const syncRes = await syncTrackingRecords([tracking!.id], {
      adapters: new Map([['KYE', adapter]]),
      fetchImpl: fetchMock,
    });
    expect(syncRes).toEqual({ processed: 1, updated: 1, failed: 0, skippedDisabled: false });

    const updated = await prisma.shipmentTracking.findUniqueOrThrow({
      where: { id: tracking!.id },
      include: { nodes: true },
    });
    expect(updated.displayStage).toBe('signed');
    expect(updated.isFinalStatus).toBe(true);
    expect(updated.nextSyncAt).toBeNull();
    expect(updated.nodes).toHaveLength(5);

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    expect(order.status).toBe('shipped');
    expect(shipment.status).toBe('delivered');
    expect(shipment.deliveredAt).not.toBeNull();

    const logs = await prisma.sfApiLog.findMany({ where: { carrierCode: 'KYE' } });
    expect(logs.some((l) => l.serviceCode === KYE_METHOD_PHONE_ROUTE && l.isSuccess)).toBe(true);

    // Batch mode when customerCode is present
    const batchAdapter = createKyeCarrierAdapter({
      ...TEST_KYE_PHONE_CONFIG,
      customerCode: '075525131031',
    });
    expect(batchAdapter.maxBatchSize).toBe(20);

    let batchMethod = '';
    const batchFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/accessToken')) {
        return Response.json({ code: 0, success: true, data: { token: 'tok-b', expire_time: 7200 } });
      }
      batchMethod = new Headers(init?.headers).get('method') ?? '';
      return Response.json({
        code: 10000,
        success: true,
        data: { resultCount: 2, esWaybill: [] },
      });
    }) as unknown as typeof fetch;

    await batchAdapter.queryRoutes(
      [{ waybillNo: 'KY100000000001' }, { waybillNo: 'KY100000000002' }],
      { fetchImpl: batchFetch },
    );
    expect(batchMethod).toBe(KYE_METHOD_CUSTOMER_ROUTE);
  });

  it('classifies KYE delivery exception (13) and returnFlag=10 voided state', () => {
    expect(classifyKyeNode({ opCode: '13', remark: '派送异常，客户电话关机' })).toEqual({
      stage: 'exception',
      isFinalStatus: false,
      isException: true,
    });
    expect(classifyKyeNode({ opCode: '35', firstStatusCode: 'RF_10', remark: '干线到达' })).toEqual({
      stage: 'voided',
      isFinalStatus: true,
      isException: false,
    });
  });
});
