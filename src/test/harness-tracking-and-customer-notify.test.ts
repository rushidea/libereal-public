import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as execute } from '@/app/api/internal/harness/v2/execute/route';
import { GET as readOrder } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { dispatchParcel, previewDispatchParcel, updateParcelTracking } from '@/lib/fulfillment-parcels';
import { getCarrierAdapter, registerCarrierAdapter, unregisterCarrierAdapter } from '@/lib/logistics/adapters';
import { applyCarrierRouteNodes, ensureShipmentTracking } from '@/lib/logistics/sync-service';
import type { CarrierAdapter } from '@/lib/logistics/types';
import { prisma } from '@/lib/prisma';
import { applyPurchaseAction, previewPurchaseAction, purchaseWorkspace, savePurchaseLine } from '@/lib/purchase-orders';
import { attestPurchaseTerms, PurchaseError } from '@/lib/purchase-terms';
import { closeTestDb } from './db-helpers';
import {
  clearV2Database,
  configureV2,
  fixture,
  seedV2Order,
  seedV2Records,
  seedWrittenV2Offer,
  v2Request,
} from './harness-brain-v2-fixture';

const f = fixture;
const sha = (ch: string) => ch.repeat(64);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const submit = (body: unknown) => execute(v2Request('execute', { credential: 'execute', body }));
const readOrderData = async (id = f.orderId) => {
  const res = await readOrder(v2Request('read/orders/' + id), params(id));
  const json = await res.json();
  expect(res.status, JSON.stringify(json)).toBe(200);
  return json.data;
};

const validPurchaseTerms = {
  payee: f.company,
  paymentTerms: '月结30天',
  freightTerms: 'Included',
  settlementReference: 'SYNTH-SETTLEMENT-PROOF',
  settlementSha256: sha('c'),
  coordinationReference: 'SYNTH-COORDINATION-PROOF',
  leadTimeAssessment: 'within_agreement' as const,
};

async function seedOrderWithApprovedPo(deliveryRoute: 'supplier_to_customer' | 'supplier_to_libereal' = 'supplier_to_customer') {
  await seedWrittenV2Offer();
  const inqRes = await (await import('@/app/api/internal/harness/v2/read/inquiries/[id]/route')).GET(
    v2Request('read/inquiries/' + f.inquiryId),
    params(f.inquiryId),
  );
  const inqData = (await inqRes.json()).data;
  const pubRes = await submit({
    action: 'inquiry.publish_quote',
    inquiryId: f.inquiryId,
    expectedVersion: inqData.expectedVersion,
    idempotencyKey: 'pub-' + f.inquiryId,
  });
  const pubJson = await pubRes.json();
  expect(pubRes.status, JSON.stringify(pubJson)).toBe(200);
  const quoteLine = await prisma.quoteItem.findFirstOrThrow({ where: { quoteId: pubJson.data.quoteId } });
  await seedV2Order({ ...quoteLine, id: pubJson.data.quoteId, quoteItemId: quoteLine.id });
  await prisma.order.update({ where: { id: f.orderId }, data: { paidAt: new Date(Date.now() - 60_000) } });

  const acceptRes = await submit({
    action: 'order.accept',
    orderId: f.orderId,
    expectedVersion: (await readOrderData()).expectedVersion,
    idempotencyKey: 'accept-1',
  });
  expect(acceptRes.status, await acceptRes.clone().text()).toBe(200);

  const suppliersRes = await (await import('@/app/api/internal/harness/v2/read/suppliers/route')).GET(
    v2Request('read/suppliers?brandId=' + f.brandId),
  );
  const supplierVer = (await suppliersRes.json()).data.contacts.rows[0].expectedVersion;

  const orderView = await readOrderData();
  const poRes = await submit({
    action: 'purchase.create_order',
    orderId: f.orderId,
    orderItemId: f.orderItemId,
    expectedVersion: orderView.lines.rows[0].expectedVersion,
    idempotencyKey: 'po-1',
    supplierContactId: f.contactId,
    supplierExpectedVersion: supplierVer,
    channel: 'email',
    terms: validPurchaseTerms,
  });
  const poJson = await poRes.json();
  expect(poRes.status, JSON.stringify(poJson)).toBe(200);
  const poId = poJson.data.purchaseOrderId as string;

  const reviewer = { id: 'synth-reviewer', email: 'reviewer@example.invalid' };
  const approver = { id: 'synth-approver', email: 'approver@example.invalid' };

  await prisma.$transaction(async tx => {
    const ws = await purchaseWorkspace(tx, f.orderId);
    const line = ws.lines.find(row => row.orderItemId === f.orderItemId)!;
    const nextTerms = attestPurchaseTerms(
      { ...line.terms, deliveryRoute },
      line.source,
      reviewer,
      true,
      new Date(Date.now() - 20_000),
    );
    await savePurchaseLine(
      tx,
      { orderId: f.orderId, orderItemId: f.orderItemId, revision: line.revision, terms: nextTerms, checkedEvidence: true },
      reviewer,
    );
  });

  await prisma.$transaction(async tx => {
    const ws = await purchaseWorkspace(tx, f.orderId);
    const po = ws.orders.find(row => row.id === poId)!;
    const input = {
      orderId: f.orderId,
      purchaseOrderId: poId,
      action: 'approve' as const,
      version: po.version,
      requestId: 'approve-' + poId,
    };
    const preview = await previewPurchaseAction(tx, input, approver);
    await applyPurchaseAction(tx, { ...input, actionHash: preview.actionHash }, approver);
  });

  await prisma.$transaction(async tx => {
    const ws = await purchaseWorkspace(tx, f.orderId);
    const po = ws.orders.find(row => row.id === poId)!;
    const input = {
      orderId: f.orderId,
      purchaseOrderId: poId,
      action: 'register_order' as const,
      version: po.version,
      requestId: 'reg-' + poId,
      occurredAt: new Date().toISOString(),
      reference: 'PO-CONFIRM-DOC-1',
      referenceSha256: sha('d'),
    };
    const preview = await previewPurchaseAction(tx, input, approver);
    await applyPurchaseAction(tx, { ...input, actionHash: preview.actionHash }, approver);
  });

  return poId;
}

async function dispatchTestParcel(params: {
  poId: string;
  route: 'supplier_to_customer' | 'supplier_to_libereal';
  quantity: number;
  carrier: string;
  trackingNumber: string;
  requestId: string;
  shaChar: string;
  orderItemId?: string;
}) {
  const payload = {
    requestId: params.requestId,
    route: params.route,
    lines: [{
      purchaseOrderId: params.poId,
      orderItemId: params.orderItemId ?? f.orderItemId,
      quantity: params.quantity,
    }],
    carrier: params.carrier,
    trackingNumber: params.trackingNumber,
    occurredAt: new Date().toISOString(),
    reference: `DISPATCH-PROOF-${params.requestId}`,
    sha256: sha(params.shaChar),
    documentRow: 1,
  };
  return prisma.$transaction(async tx => {
    const preview = await previewDispatchParcel(tx, f.orderId, payload, f.actor);
    return dispatchParcel(tx, f.orderId, payload, f.actor, preview.actionHash);
  });
}

function assertNoSensitiveLeak(text: string, poId: string) {
  expect(text).not.toContain(f.company);
  expect(text).not.toContain(poId);
  expect(text).not.toContain('25');
  expect(text).not.toContain('成本');
  expect(text).not.toContain('采购');
}

const originalSfAdapter = getCarrierAdapter('SF');

beforeEach(async () => {
  clearV2Database();
  configureV2();
  await seedV2Records();
});

afterEach(() => {
  if (originalSfAdapter) registerCarrierAdapter(originalSfAdapter);
  else unregisterCarrierAdapter('SF');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
});

describe('Harness tracking correction, customer notify & Brain V2 sync', () => {
  it('updateParcelTracking updates parcel, shipment, tracking, logs event, notifies customer with zero sensitive leak', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const parcel = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 2,
      carrier: '顺丰速运',
      trackingNumber: 'SF100000000001',
      requestId: 'disp-1',
      shaChar: '1',
    });
    expect(parcel.shipmentId).toBeTruthy();

    const oldTracking = await prisma.shipmentTracking.findUniqueOrThrow({ where: { fulfillmentParcelId: parcel.id } });
    await prisma.shipmentTrackingNode.create({
      data: {
        trackingId: oldTracking.id,
        waybillNo: 'SF100000000001',
        acceptTime: new Date(Date.now() - 3_000),
        remark: '旧单号已揽收',
        nodeHash: sha('a'),
        source: 'pull',
      },
    });
    await prisma.shipmentTracking.update({
      where: { id: oldTracking.id },
      data: { displayStage: 'in_transit', syncFailCount: 2, syncFailReason: 'old error', lastSyncAt: new Date() },
    });

    const occurredAt = new Date().toISOString();
    const updated = await prisma.$transaction(tx =>
      updateParcelTracking(
        tx,
        f.orderId,
        {
          parcelId: parcel.id,
          carrier: '顺丰速运',
          trackingNumber: 'SF100000000002',
          checkPhoneLast4: '8899',
          reference: 'SUPPLIER-CORRECTION-NOTICE',
          sha256: sha('2'),
          occurredAt,
          requestId: 'corr-1',
        },
        f.actor,
      ),
    );

    expect(updated.carrier).toBe('顺丰速运');
    expect(updated.trackingNumber).toBe('SF100000000002');

    const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: parcel.shipmentId! } });
    expect(shipment.carrier).toBe('顺丰速运');
    expect(shipment.trackingNumber).toBe('SF100000000002');

    const refreshedTracking = await prisma.shipmentTracking.findUniqueOrThrow({
      where: { fulfillmentParcelId: parcel.id },
      include: { nodes: true },
    });
    expect(refreshedTracking.waybillNo).toBe('SF100000000002');
    expect(refreshedTracking.checkPhoneLast4).toBe('8899');
    expect(refreshedTracking.displayStage).toBe('pending_pickup');
    expect(refreshedTracking.isFinalStatus).toBe(false);
    expect(refreshedTracking.lastSyncAt).toBeNull();
    expect(refreshedTracking.nextSyncAt).toBeInstanceOf(Date);
    expect(refreshedTracking.syncFailCount).toBe(0);
    expect(refreshedTracking.nodes).toHaveLength(0);

    const events = await prisma.fulfillmentEvent.findMany({ where: { parcelId: parcel.id, kind: 'tracking_corrected' } });
    expect(events).toHaveLength(1);
    const details = JSON.parse(events[0]!.details);
    expect(details).toMatchObject({
      oldCarrier: '顺丰速运',
      oldTrackingNumber: 'SF100000000001',
      newCarrier: '顺丰速运',
      newTrackingNumber: 'SF100000000002',
      reference: 'SUPPLIER-CORRECTION-NOTICE',
      evidenceSha256: sha('2'),
    });

    const notifs = await prisma.notification.findMany({ where: { role: 'customer', title: '运单号已更新' } });
    expect(notifs).toHaveLength(1);
    expect(notifs[0]!.type).toBe('shipping_notification');
    expect(notifs[0]!.linkUrl).toBe(`/account/orders/${f.orderId}`);
    expect(notifs[0]!.content).toContain('SF100000000002');
    assertNoSensitiveLeak(notifs[0]!.content, poId);
    // Mask random non-secret record IDs (CUIDs can coincidentally contain "25").
    let sanitizedMetadata = notifs[0]!.metadata ?? '';
    for (const id of [parcel.id, parcel.shipmentId, events[0]!.id]) {
      if (id) sanitizedMetadata = sanitizedMetadata.replaceAll(id, '<id>');
    }
    assertNoSensitiveLeak(sanitizedMetadata, poId);

    const emailTask = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-tracking-corrected:${events[0]!.id}` },
    });
    expect(emailTask.type).toBe('email.send');
    const payload = JSON.parse(emailTask.payload);
    expect(payload).toMatchObject({
      kind: 'quote',
      to: f.customer.email,
      subject: 'LIBEREAL · 订单运单号已更新',
      headline: '运单号更正通知',
      path: `/account/orders/${f.orderId}`,
    });
    assertNoSensitiveLeak(payload.message, poId);
  });

  it('updateParcelTracking enforces idempotency, conflict checks, final-status guard, duplicate and unchanged rejections', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const parcel1 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF200000000001',
      requestId: 'disp-p1',
      shaChar: '3',
    });
    const parcel2 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF200000000002',
      requestId: 'disp-p2',
      shaChar: '4',
    });

    const occurredAt = new Date().toISOString();
    const basePayload = {
      parcelId: parcel1.id,
      carrier: '顺丰速运',
      trackingNumber: 'SF200000000009',
      reference: 'CORR-REF',
      sha256: sha('5'),
      occurredAt,
      requestId: 'corr-idem',
    };

    // First call succeeds
    const first = await prisma.$transaction(tx => updateParcelTracking(tx, f.orderId, basePayload, f.actor));
    expect(first.trackingNumber).toBe('SF200000000009');

    // Exact repeat is idempotent
    const second = await prisma.$transaction(tx => updateParcelTracking(tx, f.orderId, basePayload, f.actor));
    expect(second.trackingNumber).toBe('SF200000000009');
    expect(await prisma.fulfillmentEvent.count({ where: { parcelId: parcel1.id, kind: 'tracking_corrected' } })).toBe(1);
    expect(await prisma.notification.count({ where: { role: 'customer', title: '运单号已更新' } })).toBe(1);

    // Same requestId with conflicting payload throws PurchaseError
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(tx, f.orderId, { ...basePayload, trackingNumber: 'SF200000000099' }, f.actor),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);

    // Duplicate tracking on another parcel of same (orderId, route) rejected
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          { ...basePayload, requestId: 'corr-dup', sha256: sha('6'), trackingNumber: parcel2.trackingNumber },
          f.actor,
        ),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);

    // Unchanged carrier + trackingNumber rejected
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          { ...basePayload, requestId: 'corr-same', sha256: sha('7'), trackingNumber: 'SF200000000009' },
          f.actor,
        ),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);

    // Delivered parcel rejected
    await prisma.fulfillmentParcel.update({ where: { id: parcel1.id }, data: { status: 'delivered' } });
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          { ...basePayload, requestId: 'corr-delivered', sha256: sha('8'), trackingNumber: 'SF200000000088' },
          f.actor,
        ),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);

    // Final-status tracking rejected
    await prisma.shipmentTracking.update({
      where: { fulfillmentParcelId: parcel2.id },
      data: { isFinalStatus: true, displayStage: 'signed' },
    });
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          { ...basePayload, parcelId: parcel2.id, requestId: 'corr-final', sha256: sha('9'), trackingNumber: 'SF200000000077' },
          f.actor,
        ),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);
  });

  it('dispatchParcel enqueues split-shipment customer emails with product/qty, remaining hint, and zero leak', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');

    // Ship 1 of 2 units (partial split shipment)
    const parcel1 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF300000000001',
      requestId: 'split-1',
      shaChar: '1',
    });

    const task1 = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-dispatch-email:${f.orderId}:${parcel1.id}` },
    });
    const p1 = JSON.parse(task1.payload);
    expect(p1.subject).toContain('部分发货');
    expect(p1.message).toContain(f.product);
    expect(p1.message).toContain('1');
    expect(p1.message).toContain('SF300000000001');
    expect(p1.message).toContain('待发货');
    assertNoSensitiveLeak(p1.message, poId);

    // Ship remaining 1 of 2 units
    const parcel2 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF300000000002',
      requestId: 'split-2',
      shaChar: '2',
    });

    const task2 = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-dispatch-email:${f.orderId}:${parcel2.id}` },
    });
    const p2 = JSON.parse(task2.payload);
    expect(p2.subject).toBe('LIBEREAL · 订单发货通知');
    expect(p2.message).toContain('全部商品已发出');
    assertNoSensitiveLeak(p2.message, poId);
  });

  it('applyCarrierRouteNodes sends delivering cold-chain warning and all-delivered email idempotently', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    // Mark item as cold-chain reagent
    await prisma.orderItem.update({
      where: { id: f.orderItemId },
      data: { name: 'Synthetic Antibody (-20℃ 干冰冷链)', metadata: JSON.stringify({ spec: '100uL' }) },
    });

    const parcel1 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF400000000001',
      requestId: 'cc-1',
      shaChar: '1',
    });
    const parcel2 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF400000000002',
      requestId: 'cc-2',
      shaChar: '2',
    });
    const t1 = await prisma.shipmentTracking.findUniqueOrThrow({ where: { fulfillmentParcelId: parcel1.id } });
    const t2 = await prisma.shipmentTracking.findUniqueOrThrow({ where: { fulfillmentParcelId: parcel2.id } });

    const now = new Date();
    // Parcel 1 enters delivering -> cold-chain warning fires
    await applyCarrierRouteNodes(
      prisma,
      t1.id,
      t1.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 2_000).toISOString(), opCode: '204', remark: '快件正在派送中' }],
      { source: 'pull', now },
    );

    const deliverTask = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-delivering:${t1.id}:${t1.waybillNo}` },
    });
    const deliverPayload = JSON.parse(deliverTask.payload);
    expect(deliverPayload.message).toContain('低温/冷链试剂请当天当面签收，切勿放置门卫或快递柜。');
    expect(deliverPayload.callout).toBe('低温/冷链试剂请当天当面签收，切勿放置门卫或快递柜。');
    assertNoSensitiveLeak(deliverPayload.message, poId);

    // Repeat delivering ingestion is idempotent
    await applyCarrierRouteNodes(
      prisma,
      t1.id,
      t1.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 1_500).toISOString(), opCode: '204', remark: '快递员二次派送中' }],
      { source: 'pull', now },
    );
    expect(
      await prisma.notification.count({
        where: { role: 'customer', metadata: { contains: `customer-delivering:${t1.id}:${t1.waybillNo}` } },
      }),
    ).toBe(1);

    // Parcel 1 signed while parcel 2 still pending -> NO all-delivered notification yet
    await applyCarrierRouteNodes(
      prisma,
      t1.id,
      t1.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 1_000).toISOString(), opCode: '80', remark: '已签收，签收人：前台' }],
      { source: 'pull', now },
    );
    expect(
      await prisma.backgroundTask.findUnique({ where: { dedupeKey: `customer-all-delivered:${f.orderId}` } }),
    ).toBeNull();

    // Parcel 2 signed -> ALL outbound trackings signed & ALL items shipped -> all-delivered fires!
    await applyCarrierRouteNodes(
      prisma,
      t2.id,
      t2.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 500).toISOString(), opCode: '80', remark: '已签收，本人签收' }],
      { source: 'pull', now },
    );
    const allDelivTask = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-all-delivered:${f.orderId}` },
    });
    const allDelivPayload = JSON.parse(allDelivTask.payload);
    expect(allDelivPayload.subject).toBe('LIBEREAL · 订单已全部签收');
    assertNoSensitiveLeak(allDelivPayload.message, poId);

    // Repeat signed ingestion stays idempotent
    await applyCarrierRouteNodes(
      prisma,
      t2.id,
      t2.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 200).toISOString(), opCode: '80', remark: '已签收确认' }],
      { source: 'pull', now },
    );
    expect(
      await prisma.notification.count({
        where: { role: 'customer', metadata: { contains: `customer-all-delivered:${f.orderId}` } },
      }),
    ).toBe(1);
  });

  it('brainV2Order attaches tracking summary and executeBrainV2 handles update_parcel_tracking & sync_tracking outside Serializable tx', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const parcel = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 2,
      carrier: '顺丰速运',
      trackingNumber: 'SF500000000001',
      requestId: 'v2-disp-1',
      shaChar: '1',
    });

    // Ensure tracking exists even if env wasn't set during dispatch
    await ensureShipmentTracking(prisma, {
      orderId: f.orderId,
      shipmentId: parcel.shipmentId,
      fulfillmentParcelId: parcel.id,
      direction: 'outbound',
      carrier: '顺丰速运',
      trackingNumber: 'SF500000000001',
      checkPhoneLast4: '0123',
      shippedAt: parcel.dispatchedAt,
    });

    const beforeView = await readOrderData();
    const parcelRow = beforeView.fulfillment.parcels.rows.find((p: { id: string }) => p.id === parcel.id);
    expect(parcelRow.tracking).toMatchObject({
      carrierCode: 'SF',
      waybillNo: 'SF500000000001',
      displayStage: 'pending_pickup',
      isFinalStatus: false,
      hasRouteNodes: false,
    });
    // Ensure non-PII summary does NOT leak phone last 4
    expect(parcelRow.tracking.checkPhoneLast4).toBeUndefined();

    const updateAction = beforeView.availableActions.find(
      (a: { action: string }) => a.action === 'fulfillment.update_parcel_tracking',
    );
    const syncAction = beforeView.availableActions.find(
      (a: { action: string }) => a.action === 'fulfillment.sync_tracking',
    );
    expect(updateAction).toMatchObject({ enabled: true, expectedVersion: beforeView.fulfillmentWarehouseVersion });
    expect(syncAction).toMatchObject({ enabled: true, expectedVersion: beforeView.fulfillmentWarehouseVersion });

    // Execute fulfillment.update_parcel_tracking
    const updateRes = await submit({
      action: 'fulfillment.update_parcel_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      carrier: '顺丰速运',
      trackingNumber: 'SF500000000099',
      checkPhoneLast4: '6677',
      reference: 'V2-CORR-DOC',
      sha256: sha('e'),
      occurredAt: new Date().toISOString(),
      expectedVersion: beforeView.fulfillmentWarehouseVersion,
      idempotencyKey: 'v2-corr-1',
    });
    const updateJson = await updateRes.json();
    expect(updateRes.status, JSON.stringify(updateJson)).toBe(200);
    expect(updateJson.data).toMatchObject({
      action: 'fulfillment.update_parcel_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      oldTrackingNumber: 'SF500000000001',
      trackingNumber: 'SF500000000099',
      status: 'updated',
    });
    expect(updateJson.data.newVersion).not.toBe(beforeView.fulfillmentWarehouseVersion);

    // Mock SF carrier adapter to verify sync_tracking invokes queryRoutes and returns updated tracking
    const queryRoutesSpy = vi.fn(async (items: ReadonlyArray<{ waybillNo: string }>) => {
      const routesByWaybill = new Map();
      for (const item of items) {
        routesByWaybill.set(item.waybillNo, [
          {
            acceptTime: new Date(Date.now() - 1_000).toISOString(),
            acceptAddress: '北京市',
            opCode: '50',
            remark: '顺丰速运 已收取快件',
          },
        ]);
      }
      return {
        routesByWaybill,
        emptyReasonByWaybill: new Map(),
        apiResultCode: 'A1000',
        errorCode: null,
        errorMessage: null,
        rateLimited: false,
        permissionIssue: false,
      };
    });
    const mockSfAdapter: CarrierAdapter = {
      code: 'SF',
      maxBatchSize: 10,
      requiresPhoneLast4: true,
      isEnabled: () => true,
      hasCredentials: () => true,
      classifyNode: () => ({ stage: 'collected', isFinalStatus: false, isException: false }),
      queryRoutes: queryRoutesSpy,
    };
    registerCarrierAdapter(mockSfAdapter);

    const syncRes = await submit({
      action: 'fulfillment.sync_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      expectedVersion: updateJson.data.newVersion,
      idempotencyKey: 'v2-sync-1',
    });
    const syncJson = await syncRes.json();
    expect(syncRes.status, JSON.stringify(syncJson)).toBe(200);
    expect(queryRoutesSpy).toHaveBeenCalledTimes(1);
    expect(syncJson.data).toMatchObject({
      action: 'fulfillment.sync_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      status: 'synced',
      syncSummary: { processed: 1, updated: 1, failed: 0, skippedDisabled: false },
    });
    expect(syncJson.data.trackings[0]).toMatchObject({
      waybillNo: 'SF500000000099',
      displayStage: 'collected',
      latestRemark: '顺丰速运 已收取快件',
    });

    const afterView = await readOrderData();
    const afterParcel = afterView.fulfillment.parcels.rows.find((p: { id: string }) => p.id === parcel.id);
    expect(afterParcel.tracking).toMatchObject({
      waybillNo: 'SF500000000099',
      displayStage: 'collected',
      hasRouteNodes: true,
      nodeCount: 1,
    });
  });

  it('P0-1: handles repeated waybill flip-flops X -> A -> B -> A and A -> B -> A -> B with distinct email tasks', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const parcel = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 2,
      carrier: '顺丰速运',
      trackingNumber: 'SF600000000000',
      requestId: 'p01-disp',
      shaChar: '1',
    });

    const steps = [
      { trackingNumber: 'SF600000000001', requestId: 'p01-step-1', shaChar: '2' }, // X -> A
      { trackingNumber: 'SF600000000002', requestId: 'p01-step-2', shaChar: '3' }, // A -> B
      { trackingNumber: 'SF600000000001', requestId: 'p01-step-3', shaChar: '4' }, // B -> A
      { trackingNumber: 'SF600000000002', requestId: 'p01-step-4', shaChar: '5' }, // A -> B
    ];

    for (const step of steps) {
      await prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          {
            parcelId: parcel.id,
            carrier: '顺丰速运',
            trackingNumber: step.trackingNumber,
            reference: `CORR-${step.requestId}`,
            sha256: sha(step.shaChar),
            occurredAt: new Date().toISOString(),
            requestId: step.requestId,
          },
          f.actor,
        ),
      );
    }

    const events = await prisma.fulfillmentEvent.findMany({
      where: { parcelId: parcel.id, kind: 'tracking_corrected' },
      orderBy: { createdAt: 'asc' },
    });
    expect(events).toHaveLength(4);

    const tasks = await prisma.backgroundTask.findMany({
      where: { dedupeKey: { startsWith: 'customer-tracking-corrected:' } },
    });
    expect(tasks).toHaveLength(4);
    for (const event of events) {
      expect(tasks.some(t => t.dedupeKey === `customer-tracking-corrected:${event.id}`)).toBe(true);
    }
    const secondBTask = tasks.find(t => t.dedupeKey === `customer-tracking-corrected:${events[3]!.id}`)!;
    expect(JSON.parse(secondBTask.payload).message).toContain('SF600000000002');
  });

  it('P1-1: emits fresh delivering notification and cold-chain warning after waybill correction reuses trackingId', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    await prisma.orderItem.update({
      where: { id: f.orderItemId },
      data: { name: 'Cold Chain Enzyme (-80℃ 干冰)' },
    });
    const parcel = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 2,
      carrier: '顺丰速运',
      trackingNumber: 'SF700000000001',
      requestId: 'p11-disp',
      shaChar: '1',
    });
    const tracking = await prisma.shipmentTracking.findUniqueOrThrow({ where: { fulfillmentParcelId: parcel.id } });
    const now = new Date();

    await applyCarrierRouteNodes(
      prisma,
      tracking.id,
      'SF700000000001',
      [{ acceptTime: new Date(now.getTime() - 2_000).toISOString(), opCode: '204', remark: '快件正在派送中' }],
      { source: 'pull', now },
    );

    await prisma.$transaction(tx =>
      updateParcelTracking(
        tx,
        f.orderId,
        {
          parcelId: parcel.id,
          carrier: '顺丰速运',
          trackingNumber: 'SF700000000002',
          reference: 'P11-CORR',
          sha256: sha('2'),
          occurredAt: new Date().toISOString(),
          requestId: 'p11-corr',
        },
        f.actor,
      ),
    );

    await applyCarrierRouteNodes(
      prisma,
      tracking.id,
      'SF700000000002',
      [{ acceptTime: new Date(now.getTime() - 500).toISOString(), opCode: '204', remark: '快件正在派送中' }],
      { source: 'pull', now },
    );

    const oldTask = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-delivering:${tracking.id}:SF700000000001` },
    });
    const newTask = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-delivering:${tracking.id}:SF700000000002` },
    });
    expect(oldTask.id).not.toBe(newTask.id);
    const newPayload = JSON.parse(newTask.payload);
    expect(newPayload.message).toContain('SF700000000002');
    expect(newPayload.message).toContain('低温/冷链试剂请当天当面签收，切勿放置门卫或快递柜。');
    expect(
      await prisma.notification.count({
        where: { role: 'customer', metadata: { contains: `customer-delivering:${tracking.id}:SF700000000002` } },
      }),
    ).toBe(1);
  });

  it('P1-2: excludes superseded voided tracking on cancelled/shortfall parcel while keeping active voided tracking as blocker', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const activeParcel = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 2,
      carrier: '顺丰速运',
      trackingNumber: 'SF800000000001',
      requestId: 'p12-active',
      shaChar: '1',
    });
    const activeTracking = await prisma.shipmentTracking.findUniqueOrThrow({
      where: { fulfillmentParcelId: activeParcel.id },
    });

    // Unreplaced active voided tracking MUST block all-delivered email
    const unreplacedShipment = await prisma.shipment.create({
      data: {
        orderId: f.orderId,
        status: 'shipped',
        method: 'logistics',
        carrier: '顺丰速运',
        trackingNumber: 'SF800000000002',
        shippedAt: new Date(),
        createdBy: f.actor.id,
      },
    });
    const unreplacedTracking = await prisma.shipmentTracking.create({
      data: {
        orderId: f.orderId,
        shipmentId: unreplacedShipment.id,
        direction: 'outbound',
        carrierCode: 'SF',
        waybillNo: 'SF800000000002',
        displayStage: 'voided',
        isFinalStatus: true,
        shippedAt: new Date(),
      },
    });

    const now = new Date();
    await applyCarrierRouteNodes(
      prisma,
      activeTracking.id,
      activeTracking.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 1_000).toISOString(), opCode: '80', remark: '已签收' }],
      { source: 'pull', now },
    );
    expect(
      await prisma.backgroundTask.findUnique({ where: { dedupeKey: `customer-all-delivered:${f.orderId}` } }),
    ).toBeNull();

    // Mark the voided shipment as cancelled (superseded) and reset activeTracking to re-enter signed cleanly
    await prisma.shipment.update({ where: { id: unreplacedShipment.id }, data: { status: 'cancelled' } });
    await prisma.shipmentTracking.update({ where: { id: unreplacedTracking.id }, data: { displayStage: 'voided', isFinalStatus: true } });

    // Also add a cancelled parcel with voided tracking (should also be ignored)
    const cancelledParcel = await prisma.fulfillmentParcel.create({
      data: {
        orderId: f.orderId,
        route: 'supplier_to_customer',
        carrier: '顺丰速运',
        trackingNumber: 'SF800000000003',
        status: 'cancelled',
        dispatchedAt: new Date(),
        reference: 'CANCELLED-PARCEL',
        evidenceSha256: sha('9'),
        evidenceRow: 1,
        requestKey: sha('a'),
        businessKey: sha('b'),
        contentHash: sha('c'),
        actorId: f.actor.id,
      },
    });
    await prisma.shipmentTracking.create({
      data: {
        orderId: f.orderId,
        fulfillmentParcelId: cancelledParcel.id,
        direction: 'outbound',
        carrierCode: 'SF',
        waybillNo: 'SF800000000003',
        displayStage: 'voided',
        isFinalStatus: true,
        shippedAt: new Date(),
      },
    });

    await prisma.shipmentTracking.update({
      where: { id: activeTracking.id },
      data: { displayStage: 'delivering', isFinalStatus: false },
    });
    await applyCarrierRouteNodes(
      prisma,
      activeTracking.id,
      activeTracking.waybillNo,
      [{ acceptTime: new Date(now.getTime() - 100).toISOString(), opCode: '80', remark: '已签收确认' }],
      { source: 'pull', now },
    );

    const allDelivTask = await prisma.backgroundTask.findUniqueOrThrow({
      where: { dedupeKey: `customer-all-delivered:${f.orderId}` },
    });
    expect(JSON.parse(allDelivTask.payload).subject).toBe('LIBEREAL · 订单已全部签收');
  });

  it('P1-3: deletes orphan tracking when switching to non-API carrier and enforces case-insensitive unchanged/duplicate checks', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const parcel1 = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF900000000001',
      requestId: 'p13-p1',
      shaChar: '1',
    });
    await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 1,
      carrier: '顺丰速运',
      trackingNumber: 'SF900000000002',
      requestId: 'p13-p2',
      shaChar: '2',
    });

    expect(await prisma.shipmentTracking.findUnique({ where: { fulfillmentParcelId: parcel1.id } })).not.toBeNull();

    // Case-insensitive unchanged rejected
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          {
            parcelId: parcel1.id,
            carrier: '顺丰速运',
            trackingNumber: 'sf900000000001',
            reference: 'P13-UNCHANGED',
            sha256: sha('3'),
            occurredAt: new Date().toISOString(),
            requestId: 'p13-unchanged',
          },
          f.actor,
        ),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);

    // Case-insensitive duplicate on sibling parcel rejected
    await expect(
      prisma.$transaction(tx =>
        updateParcelTracking(
          tx,
          f.orderId,
          {
            parcelId: parcel1.id,
            carrier: '顺丰速运',
            trackingNumber: 'sf900000000002',
            reference: 'P13-DUP',
            sha256: sha('4'),
            occurredAt: new Date().toISOString(),
            requestId: 'p13-dup',
          },
          f.actor,
        ),
      ),
    ).rejects.toBeInstanceOf(PurchaseError);

    // Switching from API carrier (SF) to non-API carrier (京东物流) deletes orphan ShipmentTracking
    const switched = await prisma.$transaction(tx =>
      updateParcelTracking(
        tx,
        f.orderId,
        {
          parcelId: parcel1.id,
          carrier: '京东物流',
          trackingNumber: 'jd1234567890',
          reference: 'P13-SWITCH-JD',
          sha256: sha('5'),
          occurredAt: new Date().toISOString(),
          requestId: 'p13-switch-jd',
        },
        f.actor,
      ),
    );
    expect(switched.carrier).toBe('京东物流');
    expect(switched.trackingNumber).toBe('JD1234567890');
    expect(await prisma.shipmentTracking.findUnique({ where: { fulfillmentParcelId: parcel1.id } })).toBeNull();
  });

  it('P2-1: sync_tracking rejects archived orders, resolves legacy shipmentId-only tracking, and returns finalized trackings', async () => {
    const poId = await seedOrderWithApprovedPo('supplier_to_customer');
    const parcel = await dispatchTestParcel({
      poId,
      route: 'supplier_to_customer',
      quantity: 2,
      carrier: '顺丰速运',
      trackingNumber: 'SF950000000001',
      requestId: 'p21-disp',
      shaChar: '1',
    });

    // Simulate legacy ShipmentTracking linked only by shipmentId (fulfillmentParcelId = null)
    await prisma.shipmentTracking.update({
      where: { fulfillmentParcelId: parcel.id },
      data: { fulfillmentParcelId: null, shipmentId: parcel.shipmentId! },
    });

    const mockSfAdapter: CarrierAdapter = {
      code: 'SF',
      maxBatchSize: 10,
      requiresPhoneLast4: true,
      isEnabled: () => true,
      hasCredentials: () => true,
      classifyNode: () => ({ stage: 'signed', isFinalStatus: true, isException: false }),
      queryRoutes: vi.fn(async (items: ReadonlyArray<{ waybillNo: string }>) => {
        const routesByWaybill = new Map();
        for (const item of items) {
          routesByWaybill.set(item.waybillNo, [
            { acceptTime: new Date().toISOString(), opCode: '80', remark: '已签收' },
          ]);
        }
        return {
          routesByWaybill,
          emptyReasonByWaybill: new Map(),
          apiResultCode: 'A1000',
          errorCode: null,
          errorMessage: null,
          rateLimited: false,
          permissionIssue: false,
        };
      }),
    };
    registerCarrierAdapter(mockSfAdapter);

    // Sync by parcelId matches legacy shipmentId-only tracking AND returns finalized tracking
    const beforeView = await readOrderData();
    const syncRes = await submit({
      action: 'fulfillment.sync_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      expectedVersion: beforeView.fulfillmentWarehouseVersion,
      idempotencyKey: 'p21-sync-legacy',
    });
    const syncJson = await syncRes.json();
    expect(syncRes.status, JSON.stringify(syncJson)).toBe(200);
    expect(syncJson.data.syncSummary).toMatchObject({ processed: 1, updated: 1, failed: 0 });
    expect(syncJson.data.trackings).toHaveLength(1);
    expect(syncJson.data.trackings[0]).toMatchObject({
      waybillNo: 'SF950000000001',
      displayStage: 'signed',
      isFinalStatus: true,
    });

    // Repeat sync on already-finalized tracking still returns the finalized tracking record cleanly
    const syncFinalRes = await submit({
      action: 'fulfillment.sync_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      expectedVersion: syncJson.data.newVersion,
      idempotencyKey: 'p21-sync-final',
    });
    const syncFinalJson = await syncFinalRes.json();
    expect(syncFinalRes.status, JSON.stringify(syncFinalJson)).toBe(200);
    expect(syncFinalJson.data.syncSummary).toMatchObject({ processed: 0, updated: 0, failed: 0 });
    expect(syncFinalJson.data.trackings).toHaveLength(1);
    expect(syncFinalJson.data.trackings[0].isFinalStatus).toBe(true);

    // Archived order is rejected with 409 BRAIN_V2_FULFILLMENT_ORDER_BLOCKED
    await prisma.order.update({ where: { id: f.orderId }, data: { archivedAt: new Date() } });
    const archivedView = await readOrderData();
    const archivedRes = await submit({
      action: 'fulfillment.sync_tracking',
      orderId: f.orderId,
      parcelId: parcel.id,
      expectedVersion: archivedView.fulfillmentWarehouseVersion,
      idempotencyKey: 'p21-sync-archived',
    });
    const archivedJson = await archivedRes.json();
    expect(archivedRes.status).toBe(409);
    expect(archivedJson).toMatchObject({ ok: false, code: 'BRAIN_V2_FULFILLMENT_ORDER_BLOCKED' });
  });
});
