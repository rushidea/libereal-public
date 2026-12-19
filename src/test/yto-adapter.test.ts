// @vitest-environment node

import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEphemeralStoreForTests } from '@/lib/ephemeral-store';
import { isApiTrackingSupported } from '@/lib/logistics/adapters';
import {
  classifyYtoNode,
  computeYtoSign,
  createYtoCarrierAdapter,
  type YtoConfig,
} from '@/lib/logistics/adapters/yto.adapter';
import {
  ensureShipmentTracking,
  syncTrackingRecords,
} from '@/lib/logistics/sync-service';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';

const TEST_YTO_CONFIG: YtoConfig = {
  enabled: true,
  env: 'sandbox',
  apiUrl: 'https://open-test.yto.net.cn/service/waybill_query/v1/test',
  method: 'yto.Marketing.WaybillTrace',
  version: '1.0',
  clientId: 'test_client_id',
  secret: 'test_yto_secret',
};

function seedOrderAndShipment(options: {
  orderId?: string;
  shipmentId?: string;
  waybillNo?: string;
} = {}) {
  const db = getTestDb();
  const orderId = options.orderId ?? 'yto-order-1';
  const shipmentId = options.shipmentId ?? 'yto-ship-1';
  const waybillNo = options.waybillNo ?? 'YT2600216627986';
  const nowIso = new Date('2026-12-18T08:00:00.000Z').toISOString();

  seedUser(db, { id: `buyer-${orderId}`, email: `${orderId}@example.test` });
  db.prepare(`
    INSERT INTO "Order" (id, customerId, email, subtotal, total, status, shippingMethod, operationLogs, createdAt, updatedAt)
    VALUES (?, ?, ?, 260, 260, 'shipped', 'logistics', '[]', ?, ?)
  `).run(orderId, `buyer-${orderId}`, `${orderId}@example.test`, nowIso, nowIso);

  db.prepare(`
    INSERT INTO Shipment (id, orderId, method, status, carrier, trackingNumber, shippedAt, createdAt, updatedAt)
    VALUES (?, ?, 'logistics', 'shipped', '圆通速递', ?, ?, ?, ?)
  `).run(shipmentId, orderId, waybillNo, nowIso, nowIso, nowIso);

  return { orderId, shipmentId, waybillNo };
}

describe('YTO Express adapter', () => {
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

  it('computes Base64(MD5(param + method + v + secret)) sign and sends form-urlencoded payload', async () => {
    expect(isApiTrackingSupported('圆通速递', 'YT2600216627986')).toBe(true);
    const adapter = createYtoCarrierAdapter(TEST_YTO_CONFIG);
    expect(adapter.maxBatchSize).toBe(1);
    expect(adapter.requiresPhoneLast4).toBe(false);

    let capturedBody = '';
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return Response.json([
        {
          waybill_No: 'YT2600216627986',
          upload_Time: '2026-12-18 18:00:00',
          infoContent: 'GOT',
          processInfo: '【上海市】圆通速递 已揽收',
          city: '上海市',
          district: '青浦区',
        },
      ]);
    }) as unknown as typeof fetch;

    const res = await adapter.queryRoutes([{ waybillNo: 'YT2600216627986' }], {
      fetchImpl: fetchMock,
    });

    const params = new URLSearchParams(capturedBody);
    const expectedParam = JSON.stringify({ NUMBER: 'YT2600216627986' });
    const expectedSign = createHash('md5')
      .update(`${expectedParam}${TEST_YTO_CONFIG.method}${TEST_YTO_CONFIG.version}${TEST_YTO_CONFIG.secret}`, 'utf8')
      .digest('base64');

    expect(params.get('param')).toBe(expectedParam);
    expect(params.get('format')).toBe('JSON');
    expect(params.get('sign')).toBe(expectedSign);
    expect(computeYtoSign(expectedParam, TEST_YTO_CONFIG.method, TEST_YTO_CONFIG.version, TEST_YTO_CONFIG.secret)).toBe(expectedSign);

    const nodes = res.routesByWaybill.get('YT2600216627986')!;
    expect(nodes).toHaveLength(1);
    expect(nodes[0]!.acceptTime).toBe('2026-12-18T10:00:00.000Z');
    expect(nodes[0]!.acceptAddress).toBe('上海市 青浦区');
  });

  it('tracks YTO lifecycle to SIGNED, handles empty code=1001 & S06 rate limits, and logs carrierCode=YTO', async () => {
    const { orderId, shipmentId, waybillNo } = seedOrderAndShipment();
    const adapter = createYtoCarrierAdapter(TEST_YTO_CONFIG);

    const tracking = await ensureShipmentTracking(
      prisma,
      {
        orderId,
        shipmentId,
        carrier: '圆通速递',
        trackingNumber: waybillNo,
      },
      { adapter },
    );

    expect(tracking!.carrierCode).toBe('YTO');
    expect(tracking!.checkPhoneLast4).toBeNull();

    // First sync: empty code 1001 -> not_collected_yet (since requiresPhoneLast4=false)
    const emptyFetch = vi.fn(async () =>
      Response.json({
        map: { [waybillNo]: [] },
        code: '1001',
        success: 'true',
        message: '查询结果为空。',
      }),
    ) as unknown as typeof fetch;

    const emptyRes = await syncTrackingRecords([tracking!.id], {
      adapters: new Map([['YTO', adapter]]),
      fetchImpl: emptyFetch,
    });
    expect(emptyRes.updated).toBe(1);
    const afterEmpty = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: tracking!.id } });
    expect(afterEmpty.emptyReason).toBe('not_collected_yet');

    // Second sync: S06 rate limit
    const rateFetch = vi.fn(async () =>
      Response.json({
        code: 'S06',
        success: false,
        message: '调用过快，触发限流',
      }),
    ) as unknown as typeof fetch;
    const rateRes = await syncTrackingRecords([tracking!.id], {
      adapters: new Map([['YTO', adapter]]),
      fetchImpl: rateFetch,
    });
    expect(rateRes.failed).toBe(1);
    const afterRate = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: tracking!.id } });
    expect(afterRate.syncFailCount).toBe(1);

    // Third sync: full lifecycle ending with SIGNED
    const traceFetch = vi.fn(async () =>
      Response.json([
        { waybill_No: waybillNo, upload_Time: '2026-12-18 09:00:00', infoContent: 'GOT', processInfo: '已揽收', city: '上海市' },
        { waybill_No: waybillNo, upload_Time: '2026-12-18 12:00:00', infoContent: 'ARRIVAL', processInfo: '到达南京中心', city: '南京市' },
        { waybill_No: waybillNo, upload_Time: '2026-12-18 15:00:00', infoContent: 'INBOUND', processInfo: '已投入快递柜', city: '南京市' },
        { waybill_No: waybillNo, upload_Time: '2026-12-18 17:00:00', infoContent: 'SIGNED', processInfo: '客户已签收', city: '南京市' },
      ]),
    ) as unknown as typeof fetch;

    const finalRes = await syncTrackingRecords([tracking!.id], {
      adapters: new Map([['YTO', adapter]]),
      fetchImpl: traceFetch,
    });
    expect(finalRes).toEqual({ processed: 1, updated: 1, failed: 0, skippedDisabled: false });

    const updated = await prisma.shipmentTracking.findUniqueOrThrow({
      where: { id: tracking!.id },
      include: { nodes: true },
    });
    expect(updated.displayStage).toBe('signed');
    expect(updated.isFinalStatus).toBe(true);
    expect(updated.nextSyncAt).toBeNull();
    expect(updated.nodes).toHaveLength(4);

    const logs = await prisma.sfApiLog.findMany({ where: { carrierCode: 'YTO' } });
    expect(logs).toHaveLength(3);
  });

  it('classifies YTO FAILED, TMS_RETURN, and INBOUND statuses accurately', () => {
    expect(classifyYtoNode({ opCode: 'FAILED', remark: '电话无人接听，派送失败' })).toEqual({
      stage: 'exception',
      isFinalStatus: false,
      isException: true,
    });
    expect(classifyYtoNode({ opCode: 'TMS_RETURN', remark: '快件已退回' })).toEqual({
      stage: 'voided',
      isFinalStatus: true,
      isException: false,
    });
    expect(classifyYtoNode({ opCode: 'INBOUND', remark: '已入妈妈驿站' })).toEqual({
      stage: 'delivering',
      isFinalStatus: false,
      isException: false,
    });
  });
});
