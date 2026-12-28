// @vitest-environment node

import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEphemeralStoreForTests } from '@/lib/ephemeral-store';
import { isApiTrackingSupported } from '@/lib/logistics/adapters';
import {
  classifyZtoNode,
  computeZtoDataDigest,
  createZtoCarrierAdapter,
  ZTO_SERVICE_TRACK_QUERY,
  type ZtoConfig,
} from '@/lib/logistics/adapters/zto.adapter';
import {
  ensureShipmentTracking,
  syncTrackingRecords,
} from '@/lib/logistics/sync-service';
import type { CarrierAdapter } from '@/lib/logistics/types';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const TEST_ZTO_CONFIG: ZtoConfig = {
  enabled: true,
  env: 'sandbox',
  appKey: 'test_zto_app_key',
  appSecret: 'test_zto_app_secret',
  apiBaseUrl: `https://japi-test.zto.com/${ZTO_SERVICE_TRACK_QUERY}`,
  defaultSenderPhoneLast4: '8888',
  warehousePhoneLast4: '9999',
};

function seedOrderAndShipment(options: {
  orderId?: string;
  shipmentId?: string;
  carrier?: string;
  waybillNo?: string;
  phone?: string;
} = {}) {
  const db = getTestDb();
  const orderId = options.orderId ?? 'zto-order-1';
  const shipmentId = options.shipmentId ?? 'zto-ship-1';
  const carrier = options.carrier ?? '中通快递';
  const waybillNo = options.waybillNo ?? '75100059800035';
  const phone = options.phone ?? '13900134567';
  const nowIso = new Date('2026-12-18T08:00:00.000Z').toISOString();

  seedUser(db, { id: `buyer-${orderId}`, email: `${orderId}@example.test` });
  db.prepare(`
    INSERT INTO "Order" (id, customerId, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, 300, 300, 'shipped', 'logistics', '[]', ?, ?)
  `).run(orderId, `buyer-${orderId}`, `${orderId}@example.test`, nowIso, nowIso);

  db.prepare(`
    INSERT INTO OrderAddressSnapshot (id, orderId, name, phone, address)
    VALUES (?, ?, '测试收件人', ?, '南京市雨花台区西善桥南路108号')
  `).run(`addr-${orderId}`, orderId, phone);

  db.prepare(`
    INSERT INTO Shipment (id, orderId, method, status, carrier, trackingNumber, shippedAt, createdAt, updatedAt)
    VALUES (?, ?, 'logistics', 'shipped', ?, ?, ?, ?, ?)
  `).run(shipmentId, orderId, carrier, waybillNo, nowIso, nowIso, nowIso);

  return { orderId, shipmentId, waybillNo };
}

describe('ZTO Express adapter (zto.merchant.waybill.track.query)', () => {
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

  it('computes Base64(MD5(body + appSecret)) signature and sends x-appKey/x-dataDigest headers', async () => {
    const adapter = createZtoCarrierAdapter(TEST_ZTO_CONFIG);
    expect(isApiTrackingSupported('中通快递', '75100059800035')).toBe(true);
    expect(adapter.maxBatchSize).toBe(1);
    expect(adapter.requiresPhoneLast4).toBe(true);

    let capturedHeaders: Headers | null = null;
    let capturedBody = '';
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      capturedBody = String(init?.body ?? '');
      return Response.json({
        status: true,
        message: '成功',
        statusCode: 'SYS000',
        result: [],
      });
    }) as unknown as typeof fetch;

    await adapter.queryRoutes(
      [{ waybillNo: '75100059800035', checkPhoneLast4: '4567' }],
      { fetchImpl: fetchMock },
    );

    const expectedBody = JSON.stringify({ billCode: '75100059800035', mobilePhone: '4567' });
    const expectedDigest = createHash('md5')
      .update(`${expectedBody}${TEST_ZTO_CONFIG.appSecret}`, 'utf8')
      .digest('base64');

    expect(capturedBody).toBe(expectedBody);
    expect(computeZtoDataDigest(expectedBody, TEST_ZTO_CONFIG.appSecret)).toBe(expectedDigest);
    expect(capturedHeaders!.get('x-appKey')).toBe(TEST_ZTO_CONFIG.appKey);
    expect(capturedHeaders!.get('x-dataDigest')).toBe(expectedDigest);
  });

  it('tracks ZTO full lifecycle to SIGNED, stops polling, and logs carrierCode=ZTO', async () => {
    const { orderId, shipmentId, waybillNo } = seedOrderAndShipment();
    const adapter = createZtoCarrierAdapter(TEST_ZTO_CONFIG);

    const tracking = await ensureShipmentTracking(
      prisma,
      {
        orderId,
        shipmentId,
        carrier: '中通快递',
        trackingNumber: waybillNo,
      },
      { adapter },
    );

    expect(tracking).not.toBeNull();
    expect(tracking!.carrierCode).toBe('ZTO');
    expect(tracking!.checkPhoneLast4).toBe('4567');

    const fetchMock = vi.fn(async () =>
      Response.json({
        status: true,
        message: '成功',
        statusCode: 'SYS000',
        result: [
          {
            billCode: waybillNo,
            scanType: '收件',
            scanDate: Date.parse('2026-12-18T09:00:00.000Z'),
            desc: '【上海市】已收件',
            scanSite: { name: '上海网点', prov: '上海市', city: '上海市' },
          },
          {
            billCode: waybillNo,
            scanType: '到件',
            scanDate: Date.parse('2026-12-18T11:00:00.000Z'),
            desc: '快件已到达【南京转运中心】',
            scanSite: { name: '南京转运中心', prov: '江苏省', city: '南京市' },
          },
          {
            billCode: waybillNo,
            scanType: 'ARRIVAL',
            scanDate: Date.parse('2026-12-18T13:00:00.000Z'),
            desc: '快件已存入丰巢柜',
            scanSite: { name: '雨花台网点', prov: '江苏省', city: '南京市' },
          },
          {
            billCode: waybillNo,
            scanType: 'SIGNED',
            scanDate: Date.parse('2026-12-18T15:00:00.000Z'),
            desc: '客户已从自提柜取出签收',
            scanSite: { name: '雨花台网点', prov: '江苏省', city: '南京市' },
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const res = await syncTrackingRecords([tracking!.id], {
      adapters: new Map([['ZTO', adapter]]),
      fetchImpl: fetchMock,
    });

    expect(res).toEqual({ processed: 1, updated: 1, failed: 0, skippedDisabled: false });

    const updated = await prisma.shipmentTracking.findUniqueOrThrow({
      where: { id: tracking!.id },
      include: { nodes: true },
    });
    expect(updated.displayStage).toBe('signed');
    expect(updated.isFinalStatus).toBe(true);
    expect(updated.nextSyncAt).toBeNull();
    expect(updated.nodes).toHaveLength(4);

    // Outbound signed tracking confirms Shipment delivery automatically; Order without items stays shipped
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    expect(order.status).toBe('shipped');
    expect(shipment.status).toBe('delivered');
    expect(shipment.deliveredAt).not.toBeNull();

    const apiLogs = await prisma.sfApiLog.findMany({ where: { carrierCode: 'ZTO' } });
    expect(apiLogs).toHaveLength(1);
    expect(apiLogs[0]).toMatchObject({
      carrierCode: 'ZTO',
      serviceCode: ZTO_SERVICE_TRACK_QUERY,
      isSuccess: true,
    });
  });

  it('classifies ZTO scanTypes, returnUpdateType, and eventTypes accurately', () => {
    expect(classifyZtoNode({ opCode: '问题件', remark: '电话无人接听' })).toEqual({
      stage: 'exception',
      isFinalStatus: false,
      isException: true,
    });
    expect(classifyZtoNode({ opCode: 'DEPARTURE', remark: '派件异常出站' })).toEqual({
      stage: 'exception',
      isFinalStatus: false,
      isException: true,
    });
    expect(classifyZtoNode({ opCode: '事件', reasonCode: 'EL2', remark: '包裹破损通知' })).toEqual({
      stage: 'exception',
      isFinalStatus: false,
      isException: true,
    });
    // Non-exception long-haul reminder EW1 stays in_transit
    expect(classifyZtoNode({ opCode: '事件', reasonCode: 'EW1', remark: '长线路运输提醒' })).toEqual({
      stage: 'in_transit',
      isFinalStatus: false,
      isException: false,
    });
    // returnUpdateType R-* is voided/returned terminal state
    expect(
      classifyZtoNode({ opCode: '到件', firstStatusCode: 'R-1-1-1', remark: '已发起退回' }),
    ).toEqual({
      stage: 'voided',
      isFinalStatus: true,
      isException: false,
    });
    expect(classifyZtoNode({ opCode: 'ARRIVAL', remark: '已放入驿站' })).toEqual({
      stage: 'delivering',
      isFinalStatus: false,
      isException: false,
    });
  });

  it('handles ZTO E409 phone mismatch, S221 rate limiting, and independent SF/ZTO toggle isolation', async () => {
    const zto = seedOrderAndShipment({
      orderId: 'zto-perm-ord',
      shipmentId: 'zto-perm-ship',
      waybillNo: '75100059800099',
    });
    const ztoAdapter = createZtoCarrierAdapter(TEST_ZTO_CONFIG);
    const ztoTracking = await ensureShipmentTracking(
      prisma,
      {
        orderId: zto.orderId,
        shipmentId: zto.shipmentId,
        carrier: '中通快递',
        trackingNumber: zto.waybillNo,
      },
      { adapter: ztoAdapter },
    );

    const permFetch = vi.fn(async () =>
      Response.json({
        status: false,
        statusCode: 'E409',
        message: '电话号码校验不一致',
      }),
    ) as unknown as typeof fetch;

    const permRes = await syncTrackingRecords([ztoTracking!.id], {
      adapters: new Map([['ZTO', ztoAdapter]]),
      fetchImpl: permFetch,
    });
    expect(permRes.updated).toBe(1);
    const savedPerm = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: ztoTracking!.id } });
    expect(savedPerm.emptyReason).toBe('phone_mismatch_or_no_permission');
    expect(savedPerm.isFinalStatus).toBe(false);

    // S221 rate limit records sync failure with backoff
    const rateFetch = vi.fn(async () =>
      Response.json({
        status: false,
        statusCode: 'S221',
        message: 'QPS流控限制',
      }),
    ) as unknown as typeof fetch;
    const rateRes = await syncTrackingRecords([ztoTracking!.id], {
      adapters: new Map([['ZTO', ztoAdapter]]),
      fetchImpl: rateFetch,
    });
    expect(rateRes.failed).toBe(1);
    const savedRate = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: ztoTracking!.id } });
    expect(savedRate.syncFailCount).toBe(1);
    expect(savedRate.syncFailReason).toContain('S221');

    // Disabled SF must not prevent enabled ZTO from syncing
    const sf = seedOrderAndShipment({
      orderId: 'sf-disabled-ord',
      shipmentId: 'sf-disabled-ship',
      carrier: '顺丰速运',
      waybillNo: 'SF7000000000001',
    });
    const disabledSfAdapter: CarrierAdapter = {
      code: 'SF',
      maxBatchSize: 10,
      requiresPhoneLast4: true,
      isEnabled: () => false,
      hasCredentials: () => true,
      classifyNode: ztoAdapter.classifyNode,
      queryRoutes: vi.fn(),
    };
    const sfTracking = await ensureShipmentTracking(
      prisma,
      {
        orderId: sf.orderId,
        shipmentId: sf.shipmentId,
        carrier: '顺丰速运',
        trackingNumber: sf.waybillNo,
      },
      { adapter: disabledSfAdapter },
    );

    const okFetch = vi.fn(async () =>
      Response.json({
        status: true,
        statusCode: 'SYS000',
        message: '成功',
        result: [
          {
            billCode: zto.waybillNo,
            scanType: '发件',
            scanDate: Date.parse('2026-12-18T16:00:00.000Z'),
            desc: '快件已发往南京',
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const mixedRes = await syncTrackingRecords([sfTracking!.id, ztoTracking!.id], {
      adapters: new Map([
        ['SF', disabledSfAdapter],
        ['ZTO', ztoAdapter],
      ]),
      fetchImpl: okFetch,
    });

    expect(mixedRes).toEqual({
      processed: 1,
      updated: 1,
      failed: 0,
      skippedDisabled: false,
    });
    expect(disabledSfAdapter.queryRoutes).not.toHaveBeenCalled();
  });
});
