import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as execute } from '@/app/api/internal/harness/v2/execute/route';
import { GET as readOrder } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as readSuppliers } from '@/app/api/internal/harness/v2/read/suppliers/route';
import { loadHarnessToolsConfig, sha256Hex } from '@/lib/harness-tools/auth';
import { getCustomerOrderLogistics } from '@/lib/logistics/logistics-view';
import { prisma } from '@/lib/prisma';
import { applyPurchaseAction, previewPurchaseAction, purchaseWorkspace, savePurchaseLine } from '@/lib/purchase-orders';
import { attestPurchaseTerms, normalizePurchaseTerms, PurchaseError } from '@/lib/purchase-terms';
import { closeTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture, seedV2Order, seedV2Records, seedWrittenV2Offer, v2Request } from './harness-brain-v2-fixture';

const f = fixture;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const submit = (body: unknown) => execute(v2Request('execute', { credential: 'execute', body }));
const orderData = async (id = f.orderId) => (await (await readOrder(v2Request('read/orders/' + id), params(id))).json()).data;
const suppliersData = async () => (await (await readSuppliers(v2Request('read/suppliers?brandId=' + f.brandId))).json()).data;

const sha = (ch: string) => ch.repeat(64);
const validPurchaseTerms = {
  payee: f.company,
  paymentTerms: '预付全款',
  freightTerms: 'Included',
  settlementReference: 'SYNTH-SETTLEMENT-PROOF',
  settlementSha256: sha('c'),
  coordinationReference: 'SYNTH-COORDINATION-PROOF',
  leadTimeAssessment: 'within_agreement' as const,
};

function configureExecutePolicy(policy: Record<string, unknown>) {
  const config: { clients: { scopes: string[]; brainV2?: Record<string, unknown> }[] } =
    JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
  const client = config.clients.find(entry => entry.scopes.includes('harness.brain.v2.execute'))!;
  client.brainV2 = { actorId: f.actor.id, ...policy };
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(config));
}

async function seedAcceptedOrder(paymentTerms = '预付全款', deliveryRoute: 'supplier_to_libereal' | 'supplier_to_customer' = 'supplier_to_libereal', paySupplier = false, approve = true) {
  await seedWrittenV2Offer();
  const inqRes = await execute(v2Request('execute', {
    credential: 'execute',
    body: {
      action: 'inquiry.publish_quote',
      inquiryId: f.inquiryId,
      expectedVersion: (await (await import('@/app/api/internal/harness/v2/read/inquiries/[id]/route')).GET(
        v2Request('read/inquiries/' + f.inquiryId),
        params(f.inquiryId),
      ).then(r => r.json())).data.expectedVersion,
      idempotencyKey: 'publish-quote-' + f.inquiryId,
    },
  }));
  const inqJson = await inqRes.json();
  expect(inqRes.status, JSON.stringify(inqJson)).toBe(200);
  const quoteLine = await prisma.quoteItem.findFirstOrThrow({ where: { quoteId: inqJson.data.quoteId } });
  await seedV2Order({ ...quoteLine, id: inqJson.data.quoteId, quoteItemId: quoteLine.id });
  await prisma.order.update({ where: { id: f.orderId }, data: { paidAt: new Date(Date.now() - 60_000) } });

  const acceptRes = await submit({
    action: 'order.accept',
    orderId: f.orderId,
    expectedVersion: (await orderData()).expectedVersion,
    idempotencyKey: 'accept-order-1',
  });
  expect(acceptRes.status, await acceptRes.clone().text()).toBe(200);

  const wsData = await orderData();
  const createRes = await submit({
    action: 'purchase.create_order',
    orderId: f.orderId,
    orderItemId: f.orderItemId,
    expectedVersion: wsData.lines.rows[0].expectedVersion,
    idempotencyKey: 'create-po-1',
    supplierContactId: f.contactId,
    supplierExpectedVersion: (await suppliersData()).contacts.rows[0].expectedVersion,
    channel: 'email',
    terms: { ...validPurchaseTerms, paymentTerms },
  });
  const createdJson = await createRes.json();
  expect(createRes.status, JSON.stringify(createdJson)).toBe(200);
  const poId = createdJson.data.purchaseOrderId as string;

  // Verify AI-created draft defaults strictly to supplier_to_libereal
  const initialPo = await prisma.$transaction(tx => purchaseWorkspace(tx, f.orderId));
  expect(initialPo.lines.find(l => l.orderItemId === f.orderItemId)?.terms.deliveryRoute).toBe('supplier_to_libereal');

  // Human edits terms (including deliveryRoute) and attests verification
  const reviewer = { id: 'synthetic-reviewer-v2', email: 'reviewer@example.invalid' };
  const approver = { id: 'synthetic-approver-v2', email: 'approver@example.invalid' };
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
    await savePurchaseLine(tx, { orderId: f.orderId, orderItemId: f.orderItemId, revision: line.revision, terms: nextTerms, checkedEvidence: true }, reviewer);
  });

  if (approve) {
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
  }

  if (paySupplier) {
    await prisma.$transaction(async tx => {
      const ws = await purchaseWorkspace(tx, f.orderId);
      const po = ws.orders.find(row => row.id === poId)!;
      const input = {
        orderId: f.orderId,
        purchaseOrderId: poId,
        action: 'record_payment' as const,
        version: po.version,
        requestId: 'pay-' + poId,
        amountCents: po.totalCents,
        payee: f.company,
        bankTrace: 'BANK-TRACE-20261225-01',
        reference: 'PAYMENT-RECEIPT-20261225-01',
        referenceSha256: sha('d'),
        conditionReference: '合同约定款到发货',
        occurredAt: new Date().toISOString(),
      };
      const preview = await previewPurchaseAction(tx, input, approver);
      await applyPurchaseAction(tx, { ...input, actionHash: preview.actionHash }, approver);
    });
  }

  return poId;
}

beforeEach(async () => {
  clearV2Database();
  configureV2();
  await seedV2Records();
});

afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await closeTestDb(); });

describe('PurchaseTerms.deliveryRoute & Harness fulfillment progression loop', () => {
  it('validates deliveryRoute and invalidates verification when route changes', () => {
    expect(() => normalizePurchaseTerms({ deliveryRoute: 'invalid_route' })).toThrow(PurchaseError);
    expect(normalizePurchaseTerms({ deliveryRoute: 'supplier_to_libereal' }).deliveryRoute).toBe('supplier_to_libereal');
    expect(normalizePurchaseTerms({ deliveryRoute: 'supplier_to_customer' }).deliveryRoute).toBe('supplier_to_customer');

    const source = {
      orderItemId: 'line-1',
      productId: f.productId,
      variantId: null,
      position: 0,
      brand: f.brand,
      catalogNumber: f.catalogNumber,
      name: f.product,
      spec: '100mL',
      unit: '瓶',
      quantity: 2,
      customerLeadTime: null,
      customerConditions: null,
      written: null,
    };
    const base = {
      ...validPurchaseTerms,
      supplier: f.company,
      unitPriceCents: 2500,
      linePayableCents: 5000,
      currency: 'CNY' as const,
      taxBasis: 'included' as const,
      leadTime: '3天',
      validUntil: new Date(Date.now() + 86_400_000).toISOString(),
      writtenSupplier: f.company,
      supplierConditions: '原包装',
      sourceReference: 'OFFER-1',
      sourceSha256: sha('a'),
    };
    const v1 = attestPurchaseTerms({ ...base, deliveryRoute: 'supplier_to_libereal' }, source, f.actor, true);
    const v2 = attestPurchaseTerms({ ...base, deliveryRoute: 'supplier_to_customer' }, source, f.actor, true);
    expect(v1.verification?.version).toMatch(/^[a-f0-9]{64}$/);
    expect(v2.verification?.version).toMatch(/^[a-f0-9]{64}$/);
    expect(v1.verification?.version).not.toBe(v2.verification?.version);
  });

  it('enforces region isolation for dynamic fulfillmentExecute policy', () => {
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
      enabled: true,
      environment: 'staging',
      clients: [
        {
          clientId: 'cn-exec',
          tokenSha256: sha256Hex('cn-exec-secret'),
          allowedRegions: ['cn'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          scopes: ['harness.brain.v2.execute'],
          brainV2: { actorId: f.actor.id, fulfillmentExecute: true },
        },
        {
          clientId: 'intl-exec',
          tokenSha256: sha256Hex('intl-exec-secret'),
          allowedRegions: ['intl'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          scopes: ['harness.brain.v2.execute'],
          brainV2: { actorId: f.actor.id, orderIds: ['ORD-INTL-1'] },
        },
      ],
    }));
    expect(loadHarnessToolsConfig()).toBeNull();
  });

  it('blocks purchase.register_order when PO is draft or unpaid non-credit, then registers when paid', async () => {
    const unpaidPoId = await seedAcceptedOrder('预付全款', 'supplier_to_libereal', false, true);
    const read1 = await orderData();
    const regAction1 = read1.availableActions.find((a: { action: string }) => a.action === 'purchase.register_order');
    expect(regAction1?.enabled).toBe(true);

    const unpaidRes = await submit({
      action: 'purchase.register_order',
      orderId: f.orderId,
      purchaseOrderId: unpaidPoId,
      reference: 'QQ-PO-RECEIPT-1',
      referenceSha256: sha('1'),
      occurredAt: new Date(Date.now() - 1_000).toISOString(),
      expectedVersion: regAction1.expectedVersion,
      idempotencyKey: 'reg-unpaid-po',
    });
    expect(unpaidRes.status).toBe(409);
    expect((await unpaidRes.json()).code).toBe('BRAIN_V2_PURCHASE_PAYMENT_REQUIRED');

    // Now pay the supplier and retry
    await prisma.$transaction(async tx => {
      const ws = await purchaseWorkspace(tx, f.orderId);
      const po = ws.orders.find(row => row.id === unpaidPoId)!;
      const input = {
        orderId: f.orderId,
        purchaseOrderId: unpaidPoId,
        action: 'record_payment' as const,
        version: po.version,
        requestId: 'pay-now-' + unpaidPoId,
        amountCents: po.totalCents,
        payee: f.company,
        bankTrace: 'BANK-TRACE-PAID-1',
        reference: 'PAY-DOC-1',
        referenceSha256: sha('2'),
        conditionReference: '合同约定款到发货',
        occurredAt: new Date().toISOString(),
      };
      const preview = await previewPurchaseAction(tx, input, f.actor);
      await applyPurchaseAction(tx, { ...input, actionHash: preview.actionHash }, f.actor);
    });

    const read2 = await orderData();
    const regAction2 = read2.availableActions.find((a: { action: string }) => a.action === 'purchase.register_order');
    const paidRes = await submit({
      action: 'purchase.register_order',
      orderId: f.orderId,
      purchaseOrderId: unpaidPoId,
      reference: 'QQ-PO-RECEIPT-2',
      referenceSha256: sha('3'),
      occurredAt: new Date().toISOString(),
      expectedVersion: regAction2.expectedVersion,
      idempotencyKey: 'reg-paid-po',
    });
    const paidJson = await paidRes.json();
    expect(paidRes.status, JSON.stringify(paidJson)).toBe(200);
    expect(paidJson.data.status).toBe('ordered');
  });

  it('allows purchase.register_order for approved monthly-credit PO and auto-dispatches warehouse parcel without notifying customer', async () => {
    const poId = await seedAcceptedOrder('月结30天', 'supplier_to_libereal', false, true);
    const read1 = await orderData();
    const regRes = await submit({
      action: 'purchase.register_order',
      orderId: f.orderId,
      purchaseOrderId: poId,
      reference: 'QQ-CREDIT-ORDER-1',
      referenceSha256: sha('4'),
      occurredAt: new Date().toISOString(),
      expectedVersion: read1.availableActions.find((a: { action: string }) => a.action === 'purchase.register_order').expectedVersion,
      idempotencyKey: 'reg-credit-po',
    });
    expect(regRes.status, await regRes.clone().text()).toBe(200);

    const read2 = await orderData();
    const dispatchMeta = read2.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch');
    expect(dispatchMeta?.enabled).toBe(true);

    // Mismatched route (trying to ship warehouse line directly to customer) must be rejected with 409!
    const mismatchRes = await submit({
      action: 'fulfillment.record_dispatch',
      orderId: f.orderId,
      route: 'supplier_to_customer',
      lines: [{ purchaseOrderId: poId, orderItemId: f.orderItemId, quantity: 2 }],
      carrier: 'SF',
      trackingNumber: 'SF123456789012',
      occurredAt: new Date().toISOString(),
      reference: 'QQ-WAYBILL-WRONG',
      sha256: sha('5'),
      expectedVersion: dispatchMeta.expectedVersion,
      idempotencyKey: 'dispatch-mismatch',
    });
    expect(mismatchRes.status).toBe(409);
    expect((await mismatchRes.json()).code).toBe('BRAIN_V2_FULFILLMENT_ROUTE_MISMATCH');

    // Correct warehouse route succeeds without creating customer Shipment or notification
    const okRes = await submit({
      action: 'fulfillment.record_dispatch',
      orderId: f.orderId,
      route: 'supplier_to_libereal',
      lines: [{ purchaseOrderId: poId, orderItemId: f.orderItemId, quantity: 2 }],
      carrier: 'SF',
      trackingNumber: 'SF123456789012',
      packageLabel: f.catalogNumber,
      occurredAt: new Date().toISOString(),
      reference: 'QQ-WAYBILL-INBOUND',
      sha256: sha('6'),
      expectedVersion: dispatchMeta.expectedVersion,
      idempotencyKey: 'dispatch-inbound-ok',
    });
    const okJson = await okRes.json();
    expect(okRes.status, JSON.stringify(okJson)).toBe(200);
    expect(okJson.data.status).toBe('dispatched');
    expect(okJson.data.shipmentId).toBeUndefined();
    expect(await prisma.shipment.count({ where: { orderId: f.orderId } })).toBe(0);
    expect(await prisma.notification.count({ where: { role: 'customer', type: 'shipping_notification' } })).toBe(0);
    const tracking = await prisma.shipmentTracking.findFirst({ where: { fulfillmentParcelId: okJson.data.parcelId } });
    expect(tracking?.direction).toBe('inbound');
  });

  it('dispatches direct-to-customer lines with per-item Shipment and exposes separated items in customer logistics', async () => {
    configureExecutePolicy({ inquiryExecute: true, orderExecute: true, purchaseExecute: true, fulfillmentExecute: true, supplierContactIds: [f.contactId] });
    const poId = await seedAcceptedOrder('预付全款', 'supplier_to_customer', true, true);
    const read1 = await orderData();
    const regRes = await submit({
      action: 'purchase.register_order',
      orderId: f.orderId,
      purchaseOrderId: poId,
      reference: 'QQ-DIRECT-ORDER-1',
      referenceSha256: sha('7'),
      occurredAt: new Date().toISOString(),
      expectedVersion: read1.availableActions.find((a: { action: string }) => a.action === 'purchase.register_order').expectedVersion,
      idempotencyKey: 'reg-direct-po',
    });
    expect(regRes.status, await regRes.clone().text()).toBe(200);

    const read2 = await orderData();
    const dispatchMeta = read2.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch');
    const dispatchRes = await submit({
      action: 'fulfillment.record_dispatch',
      orderId: f.orderId,
      route: 'supplier_to_customer',
      lines: [{ purchaseOrderId: poId, orderItemId: f.orderItemId, quantity: 1 }],
      carrier: 'SF',
      trackingNumber: 'SF987654321098',
      checkPhoneLast4: '0123',
      packageLabel: f.catalogNumber + ' × 1',
      occurredAt: new Date().toISOString(),
      reference: 'QQ-WAYBILL-DIRECT',
      sha256: sha('8'),
      expectedVersion: dispatchMeta.expectedVersion,
      idempotencyKey: 'dispatch-direct-ok',
    });
    const dispatchJson = await dispatchRes.json();
    expect(dispatchRes.status, JSON.stringify(dispatchJson)).toBe(200);
    expect(dispatchJson.data.shipmentId).toBeTruthy();

    const order = await prisma.order.findUniqueOrThrow({ where: { id: f.orderId } });
    expect(order.status).toBe('partially_shipped');
    expect(await prisma.notification.count({ where: { role: 'customer', type: 'shipping_notification' } })).toBe(1);

    const logistics = await getCustomerOrderLogistics(f.orderId);
    expect(logistics.shipments).toHaveLength(1);
    expect(logistics.shipments[0].items).toEqual([
      { orderItemId: f.orderItemId, catalogNumber: f.catalogNumber, name: f.product, spec: null, quantity: 1 },
    ]);
  });
});
