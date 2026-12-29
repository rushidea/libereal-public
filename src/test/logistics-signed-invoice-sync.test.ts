import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as execute } from '@/app/api/internal/harness/v2/execute/route';
import { GET as readOrder } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { applyFinanceAction, previewFinanceAction } from '@/lib/finance-actions';
import { financeWorkspace } from '@/lib/finance-workspace';
import { dispatchParcel, previewDispatchParcel } from '@/lib/fulfillment-parcels';
import {
  applyCarrierRouteNodes,
  ensureShipmentTracking,
  reconcileAlreadySignedOutboundShipments,
} from '@/lib/logistics/sync-service';
import { prisma } from '@/lib/prisma';
import { applyPurchaseAction, previewPurchaseAction, purchaseWorkspace, savePurchaseLine } from '@/lib/purchase-orders';
import { attestPurchaseTerms } from '@/lib/purchase-terms';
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

const financeAuth = () => ({
  permission: 'finance.write' as const,
  action: 'admin_sensitive' as const,
  sessionFingerprint: 'synth-finance-fp',
  verifiedAt: new Date().toISOString(),
});

const validPurchaseTerms = {
  payee: f.company,
  paymentTerms: '月结30天',
  freightTerms: 'Included',
  settlementReference: 'SYNTH-SETTLEMENT-PROOF',
  settlementSha256: sha('c'),
  coordinationReference: 'SYNTH-COORDINATION-PROOF',
  leadTimeAssessment: 'within_agreement' as const,
};

async function seedAcceptedOrder() {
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
  await prisma.order.update({
    where: { id: f.orderId },
    data: { invoiceTitle: f.institution, paidAt: new Date(Date.now() - 60_000) },
  });
  const acceptRes = await submit({
    action: 'order.accept',
    orderId: f.orderId,
    expectedVersion: (await readOrderData()).expectedVersion,
    idempotencyKey: 'accept-sync-1',
  });
  expect(acceptRes.status, await acceptRes.clone().text()).toBe(200);
}

async function seedParcelBackedOrder(route: 'supplier_to_customer' | 'supplier_to_libereal') {
  await seedAcceptedOrder();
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
    idempotencyKey: 'po-sync-1',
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
      { ...line.terms, deliveryRoute: route },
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
      reference: 'PO-CONFIRM-DOC-SYNC',
      referenceSha256: sha('d'),
    };
    const preview = await previewPurchaseAction(tx, input, approver);
    await applyPurchaseAction(tx, { ...input, actionHash: preview.actionHash }, approver);
  });

  const parcel = await prisma.$transaction(async tx => {
    const payload = {
      requestId: `disp-sync-${route}`,
      route,
      lines: [{ purchaseOrderId: poId, orderItemId: f.orderItemId, quantity: 2 }],
      carrier: '顺丰速运',
      trackingNumber: route === 'supplier_to_customer' ? 'SF900000000001' : 'SF900000000002',
      occurredAt: new Date().toISOString(),
      reference: `WAYBILL-${route}`,
      sha256: sha('e'),
      documentRow: 1,
    };
    const prev = await previewDispatchParcel(tx, f.orderId, payload, f.actor);
    return dispatchParcel(tx, f.orderId, payload, f.actor, prev.actionHash);
  });

  return { poId, parcel };
}

beforeEach(async () => {
  clearV2Database();
  await seedV2Records();
  configureV2();
});

afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
});

describe('Logistics signed delivery recognition & synced customer invoice conditions', () => {
  it('recognizes pre-existing signed tracking on legacy direct Shipment (ORD-20261218-001 pattern) on both read and reconcile paths', async () => {
    await seedAcceptedOrder();
    const orderData = await readOrderData();
    const orderItemId = orderData.lines.rows[0].item.id;
    const shippedAt = new Date(Date.now() - 3_600_000);
    const signedAt = new Date(Date.now() - 600_000);

    const shipment = await prisma.shipment.create({
      data: {
        orderId: f.orderId,
        method: 'logistics',
        status: 'shipped',
        carrier: '顺丰速运',
        trackingNumber: 'SF5173017968644',
        shippedAt,
        items: { create: { orderItemId, quantity: 2 } },
      },
    });
    await prisma.orderItem.update({ where: { id: orderItemId }, data: { shippedQty: 2, status: 'shipped' } });
    await prisma.order.update({ where: { id: f.orderId }, data: { status: 'shipped' } });

    await prisma.shipmentTracking.create({
      data: {
        orderId: f.orderId,
        shipmentId: shipment.id,
        direction: 'outbound',
        carrierCode: 'SF',
        waybillNo: 'SF5173017968644',
        displayStage: 'signed',
        isFinalStatus: true,
        latestRemark: '已签收，签收人：前台',
        latestAcceptTime: signedAt,
        shippedAt,
        lastSyncAt: signedAt,
      },
    });

    await prisma.$transaction(async tx => {
      const fin = await financeWorkspace(tx, f.orderId);
      const input = {
        orderId: f.orderId,
        action: 'create_plan' as const,
        requestId: 'plan-delivered-legacy',
        version: fin.version,
        data: {
          side: 'customer',
          issuer: '南京天放生物科技有限公司',
          recipient: f.institution,
          trigger: 'delivered',
          grossCents: 20000,
          reference: 'REF-DELIVERED-PLAN',
          sha256: sha('d'),
          description: '签收后开票',
        },
      };
      const prev = await previewFinanceAction(tx, input, f.actor);
      await applyFinanceAction(tx, input, f.actor, prev.actionHash, financeAuth());
    });

    // Read path IMMEDIATELY unlocks full invoicing quota before background reconcile runs
    const readBeforeReconcile = await readOrderData();
    expect(readBeforeReconcile.finance.customerRemainingInvoiceableCents).toBe(20000);
    expect(readBeforeReconcile.finance.customerInvoiceCondition).toMatchObject({
      source: 'plan',
      effectiveTrigger: 'delivered',
      satisfied: true,
    });
    expect(readBeforeReconcile.fulfillment.shipments.rows[0].tracking).toMatchObject({
      carrierCode: 'SF',
      waybillNo: 'SF5173017968644',
      displayStage: 'signed',
      isFinalStatus: true,
    });
    expect(readBeforeReconcile.availableActions.find((a: { action: string }) => a.action === 'fulfillment.sync_tracking')?.enabled).toBe(true);

    // Reconcile path persists Shipment.deliveredAt and completes Order
    const recRes = await reconcileAlreadySignedOutboundShipments(prisma, { orderId: f.orderId });
    expect(recRes).toEqual({ checked: 1, reconciled: 1, failed: 0 });
    const updatedShipment = await prisma.shipment.findUniqueOrThrow({ where: { id: shipment.id } });
    expect(updatedShipment.status).toBe('delivered');
    expect(updatedShipment.deliveredAt?.getTime()).toBe(signedAt.getTime());
    const updatedOrder = await prisma.order.findUniqueOrThrow({ where: { id: f.orderId } });
    expect(updatedOrder.status).toBe('completed');
  });

  it('auto-confirms parcel-backed outbound delivery idempotently on signed route node and unlocks default invoicing', async () => {
    const { parcel } = await seedParcelBackedOrder('supplier_to_customer');
    const tracking = await ensureShipmentTracking(prisma, {
      orderId: f.orderId,
      shipmentId: parcel.shipmentId!,
      fulfillmentParcelId: parcel.id,
      direction: 'outbound',
      carrier: '顺丰速运',
      trackingNumber: 'SF900000000001',
      shippedAt: parcel.dispatchedAt,
    });

    expect((await readOrderData()).finance.customerRemainingInvoiceableCents).toBe(0);

    const signedAt = new Date(Math.max(parcel.dispatchedAt.getTime(), Date.now()));
    await applyCarrierRouteNodes(
      prisma,
      tracking!.id,
      'SF900000000001',
      [{ acceptTime: signedAt.toISOString(), opCode: '80', remark: '已签收，本人签收' }],
      { source: 'pull', now: new Date(signedAt.getTime() + 1_000) },
    );

    const eventsAfterFirst = await prisma.fulfillmentEvent.findMany({
      where: { parcelId: parcel.id, kind: 'customer_delivery', source: 'carrier_tracking' },
    });
    expect(eventsAfterFirst).toHaveLength(1);
    const updatedParcel = await prisma.fulfillmentParcel.findUniqueOrThrow({ where: { id: parcel.id }, include: { lines: true } });
    expect(updatedParcel.status).toBe('delivered');
    expect(updatedParcel.lines[0]?.receivedQuantity).toBe(2);
    const updatedShipment = await prisma.shipment.findUniqueOrThrow({ where: { id: parcel.shipmentId! } });
    expect(updatedShipment.status).toBe('delivered');
    expect(updatedShipment.deliveredAt).not.toBeNull();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: f.orderId } })).status).toBe('completed');

    const afterRead = await readOrderData();
    expect(afterRead.finance.customerRemainingInvoiceableCents).toBe(20000);
    expect(afterRead.finance.customerInvoiceCondition).toMatchObject({
      source: 'default',
      effectiveTrigger: 'delivered',
      satisfied: true,
    });

    // Replay stays idempotent
    await applyCarrierRouteNodes(
      prisma,
      tracking!.id,
      'SF900000000001',
      [{ acceptTime: new Date(Date.now() - 1_000).toISOString(), opCode: '80', remark: '已签收确认' }],
      { source: 'pull', now: new Date() },
    );
    expect(await prisma.fulfillmentEvent.count({
      where: { parcelId: parcel.id, kind: 'customer_delivery', source: 'carrier_tracking' },
    })).toBe(1);
  });

  it('never marks customer delivery or unlocks invoicing when inbound supplier tracking is signed', async () => {
    const { parcel } = await seedParcelBackedOrder('supplier_to_libereal');
    const inboundTracking = await ensureShipmentTracking(prisma, {
      orderId: f.orderId,
      fulfillmentParcelId: parcel.id,
      direction: 'inbound',
      carrier: '顺丰速运',
      trackingNumber: 'SF900000000002',
      shippedAt: parcel.dispatchedAt,
    });

    await applyCarrierRouteNodes(
      prisma,
      inboundTracking!.id,
      'SF900000000002',
      [{ acceptTime: new Date(Date.now() - 2_000).toISOString(), opCode: '80', remark: '已签收，仓库前台' }],
      { source: 'pull', now: new Date() },
    );

    expect(await prisma.fulfillmentEvent.count({
      where: { parcelId: parcel.id, kind: 'customer_delivery', source: 'carrier_tracking' },
    })).toBe(0);
    const readAfter = await readOrderData();
    expect(readAfter.finance.customerRemainingInvoiceableCents).toBe(0);
    expect(readAfter.order.status).not.toBe('completed');
  });

  it('amends delivered plan to dispatched / accepted / manual (with confirmManualNow) and rejects multi-plan splits', async () => {
    await seedAcceptedOrder();
    const initial = await readOrderData();

    // Create default delivered plan
    const createRes = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'delivered',
      reason: '默认签收后开票',
      idempotencyKey: 'cond-1-delivered',
      expectedVersion: initial.financeExpectedVersion,
    });
    expect(createRes.status, await createRes.clone().text()).toBe(200);
    expect((await readOrderData()).finance.customerRemainingInvoiceableCents).toBe(0);

    // Amend to accepted (early invoice) -> immediately unlocks full 20000
    const afterDelivered = await readOrderData();
    const amendAccepted = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'accepted',
      reason: '医院报账申请提前开票',
      idempotencyKey: 'cond-2-accepted',
      expectedVersion: afterDelivered.financeExpectedVersion,
    });
    expect(amendAccepted.status, await amendAccepted.clone().text()).toBe(200);
    const afterAccepted = await readOrderData();
    expect(afterAccepted.finance.customerRemainingInvoiceableCents).toBe(20000);
    expect(afterAccepted.finance.customerInvoiceCondition).toMatchObject({
      source: 'plan',
      effectiveTrigger: 'accepted',
      satisfied: true,
    });

    // Amend to manual with confirmManualNow + retroactive effectiveAt covering an earlier e-invoice timestamp
    const earlierToday = new Date(Date.now() - 30_000).toISOString();
    const amendManual = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'manual',
      confirmManualNow: true,
      effectiveAt: earlierToday,
      reason: '经办人核验医院书面约定立即放行',
      idempotencyKey: 'cond-3-manual',
      expectedVersion: afterAccepted.financeExpectedVersion,
    });
    expect(amendManual.status, await amendManual.clone().text()).toBe(200);
    const afterManual = await readOrderData();
    expect(afterManual.finance.customerRemainingInvoiceableCents).toBe(20000);
    expect(afterManual.finance.customerInvoiceCondition).toMatchObject({
      source: 'plan',
      effectiveTrigger: 'manual',
      satisfied: true,
    });

    // Multi-plan split check: seed a second unclosed plan and ensure action is disabled & rejected
    await prisma.$transaction(async tx => {
      const fin = await financeWorkspace(tx, f.orderId);
      const active = fin.invoicePlans.find(p => p.side === 'customer' && !p.closed && p.scheduledRemainingCents > 0)!;
      const closeInput = {
        orderId: f.orderId,
        action: 'close_plan' as const,
        requestId: 'close-for-split',
        version: fin.version,
        data: { planId: active.id, occurredAt: new Date().toISOString(), reference: 'REF-CLOSE', sha256: sha('e'), description: 'split test' },
      };
      const prevClose = await previewFinanceAction(tx, closeInput, f.actor);
      await applyFinanceAction(tx, closeInput, f.actor, prevClose.actionHash, financeAuth());

      for (const idx of [1, 2]) {
        const cur = await financeWorkspace(tx, f.orderId);
        const inp = {
          orderId: f.orderId,
          action: 'create_plan' as const,
          requestId: `split-plan-${idx}`,
          version: cur.version,
          data: {
            side: 'customer',
            issuer: '南京天放生物科技有限公司',
            recipient: f.institution,
            trigger: 'delivered',
            grossCents: 10000,
            reference: `REF-SPLIT-${idx}`,
            sha256: sha(idx === 1 ? '1' : '2'),
            description: `分期开票 ${idx}`,
          },
        };
        const prev = await previewFinanceAction(tx, inp, f.actor);
        await applyFinanceAction(tx, inp, f.actor, prev.actionHash, financeAuth());
      }
    });

    const splitRead = await readOrderData();
    expect(splitRead.finance.customerInvoiceCondition.activePlanCount).toBe(2);
    expect(splitRead.availableActions.find((a: { action: string }) => a.action === 'finance.set_customer_invoice_condition')?.enabled).toBe(false);
    const rejectedSplit = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'dispatched',
      idempotencyKey: 'cond-split-rejected',
      expectedVersion: splitRead.financeExpectedVersion,
    });
    expect(rejectedSplit.status).toBe(409);
  });

  it('allows amending an accepted-trigger plan to manual with retroactive effectiveAt earlier than acceptedAt while keeping baseFloorMs invariants', async () => {
    await seedAcceptedOrder();
    const initial = await readOrderData();
    const finInitial = await prisma.$transaction(tx => financeWorkspace(tx, f.orderId));
    expect(finInitial.acceptedAt).toBeTruthy();
    const acceptedMs = Date.parse(finInitial.acceptedAt!);

    // 1) Create an accepted-trigger plan (matching ORD-20261217-001)
    const createRes = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'accepted',
      reason: '客户要求接单开票',
      idempotencyKey: 'retro-1-accepted',
      expectedVersion: initial.financeExpectedVersion,
    });
    expect(createRes.status, await createRes.clone().text()).toBe(200);

    // 2) Amend accepted -> manual WITHOUT effectiveAt must still floor at acceptedAt
    const afterAccepted = await readOrderData();
    const amendNoDate = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'manual',
      confirmManualNow: true,
      reason: '无追溯日期的人工放行',
      idempotencyKey: 'retro-2-manual-no-date',
      expectedVersion: afterAccepted.financeExpectedVersion,
    });
    expect(amendNoDate.status, await amendNoDate.clone().text()).toBe(200);
    const afterNoDate = await readOrderData();
    expect(Date.parse(afterNoDate.finance.customerInvoiceCondition.readyAt)).toBeGreaterThanOrEqual(acceptedMs);

    // 3) Reset to a fresh accepted plan (no prior startsAt) to test retroactive effectiveAt 5 days before acceptedAt
    await prisma.$transaction(async tx => {
      const fin = await financeWorkspace(tx, f.orderId);
      const active = fin.invoicePlans.find(p => p.side === 'customer' && !p.closed && p.scheduledRemainingCents > 0)!;
      const closeInput = {
        orderId: f.orderId,
        action: 'close_plan' as const,
        requestId: 'close-before-retro',
        version: fin.version,
        data: { planId: active.id, occurredAt: new Date().toISOString(), reference: 'REF-CLOSE-RETRO', sha256: sha('d'), description: 'retro test' },
      };
      const prevClose = await previewFinanceAction(tx, closeInput, f.actor);
      await applyFinanceAction(tx, closeInput, f.actor, prevClose.actionHash, financeAuth());
    });
    const afterClose = await readOrderData();
    const recreateAccepted = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'accepted',
      reason: '客户要求接单开票',
      idempotencyKey: 'retro-3-accepted-fresh',
      expectedVersion: afterClose.financeExpectedVersion,
    });
    expect(recreateAccepted.status, await recreateAccepted.clone().text()).toBe(200);

    const retroactiveEffectiveAt = new Date(acceptedMs - 5 * 86_400_000).toISOString();
    const preAcceptIssuedAt = new Date(acceptedMs - 4 * 86_400_000).toISOString();
    const afterFreshAccepted = await readOrderData();
    const amendRetro = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'manual',
      confirmManualNow: true,
      effectiveAt: retroactiveEffectiveAt,
      reason: '先开票后接单追溯放行',
      idempotencyKey: 'retro-4-manual-retro',
      expectedVersion: afterFreshAccepted.financeExpectedVersion,
    });
    expect(amendRetro.status, await amendRetro.clone().text()).toBe(200);
    const afterRetro = await readOrderData();
    expect(afterRetro.finance.customerInvoiceCondition).toMatchObject({
      source: 'plan',
      effectiveTrigger: 'manual',
      satisfied: true,
      readyAt: retroactiveEffectiveAt,
    });
    expect(Date.parse(afterRetro.finance.customerInvoiceCondition.readyAt)).toBeLessThan(acceptedMs);

    // 4) Record a customer invoice dated 4 days BEFORE acceptedAt (between effectiveAt and acceptedAt)
    const retroPlanId = afterRetro.finance.customerInvoiceCondition.activePlanId;
    await prisma.$transaction(async tx => {
      const fin = await financeWorkspace(tx, f.orderId);
      const recordInput = {
        orderId: f.orderId,
        action: 'record_invoice' as const,
        requestId: 'record-pre-accept-inv',
        version: fin.version,
        data: {
          planId: retroPlanId,
          number: '26322000010584085996',
          issuer: '南京天放生物科技有限公司',
          recipient: f.institution,
          grossCents: 20000,
          amountCents: 20000,
          issuedAt: preAcceptIssuedAt,
          reference: 'SYNTH-PRE-ACCEPT-INV',
          sha256: sha('f'),
          description: '先开票后接单测试发票',
        },
      };
      const prev = await previewFinanceAction(tx, recordInput, f.actor);
      await applyFinanceAction(tx, recordInput, f.actor, prev.actionHash, financeAuth());
    });
    const afterInv = await readOrderData();
    expect(afterInv.finance.customerInvoicedCents).toBe(20000);
    expect(afterInv.finance.customerRemainingInvoiceableCents).toBe(0);

    // 5) Amending a plan that already has an explicit startsAt (amendedFromPlanId) must NOT drop below startsAt
    const floorStartAt = new Date(acceptedMs - 2 * 86_400_000).toISOString();
    const evenEarlierAt = new Date(acceptedMs - 10 * 86_400_000).toISOString();
    await prisma.$transaction(async tx => {
      await tx.financeEvent.deleteMany({ where: { orderId: f.orderId } });
      await tx.financeInvoiceAllocation.deleteMany({ where: { plan: { orderId: f.orderId } } });
      await tx.financeInvoicePlan.deleteMany({ where: { orderId: f.orderId } });
      await tx.financeInvoice.deleteMany({ where: { number: '26322000010584085996' } });
      const fin2 = await financeWorkspace(tx, f.orderId);
      const createInp = {
        orderId: f.orderId,
        action: 'create_plan' as const,
        requestId: 'sa-create-base',
        version: fin2.version,
        data: {
          side: 'customer',
          issuer: '南京天放生物科技有限公司',
          recipient: f.institution,
          trigger: 'accepted',
          grossCents: 20000,
          reference: 'REF-SA-BASE',
          sha256: sha('9'),
          description: 'sa base',
        },
      };
      const p1 = await previewFinanceAction(tx, createInp, f.actor);
      const ev1 = await applyFinanceAction(tx, createInp, f.actor, p1.actionHash, financeAuth());
      const evRow1 = await tx.financeEvent.findUniqueOrThrow({ where: { id: ev1 }, select: { planId: true } });
      const fin3 = await financeWorkspace(tx, f.orderId);
      const amendInp = {
        orderId: f.orderId,
        action: 'amend_plan' as const,
        requestId: 'sa-amend-floor',
        version: fin3.version,
        data: {
          planId: evRow1.planId!,
          amountCents: 20000,
          trigger: 'delivered',
          occurredAt: new Date().toISOString(),
          effectiveAt: floorStartAt,
          retroactiveReference: '明确生效时间测试',
          reference: 'REF-SA-AMEND',
          sha256: sha('a'),
          description: 'sa amend',
        },
      };
      const p2 = await previewFinanceAction(tx, amendInp, f.actor);
      await applyFinanceAction(tx, amendInp, f.actor, p2.actionHash, financeAuth());
    });

    const beforeClamp = await readOrderData();
    const clampedManual = await submit({
      action: 'finance.set_customer_invoice_condition',
      orderId: f.orderId,
      trigger: 'manual',
      confirmManualNow: true,
      effectiveAt: evenEarlierAt,
      reason: '尝试早于已有 startsAt',
      idempotencyKey: 'retro-5-clamped',
      expectedVersion: beforeClamp.financeExpectedVersion,
    });
    expect(clampedManual.status, await clampedManual.clone().text()).toBe(200);
    const afterClamp = await readOrderData();
    expect(Date.parse(afterClamp.finance.customerInvoiceCondition.readyAt)).toBe(Date.parse(floorStartAt));
  });
});
