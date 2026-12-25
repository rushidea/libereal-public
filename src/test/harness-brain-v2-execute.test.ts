import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as execute } from '@/app/api/internal/harness/v2/execute/route';
import { GET as readInquiry } from '@/app/api/internal/harness/v2/read/inquiries/[id]/route';
import { GET as readOrder } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as readSuppliers } from '@/app/api/internal/harness/v2/read/suppliers/route';
import { loadHarnessToolsConfig, sha256Hex } from '@/lib/harness-tools/auth';
import { prisma } from '@/lib/prisma';
import { previewPurchaseAction, purchaseWorkspace, savePurchaseLine } from '@/lib/purchase-orders';
import type { PurchaseTerms } from '@/lib/purchase-terms';
import { closeTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture, seedV2Order, seedV2Records, seedWrittenV2Offer, v2Request } from './harness-brain-v2-fixture';

const f = fixture;
const auditAction = 'harness.brain.v2.executed';
const incompatibleVersion = 'b'.repeat(64);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const submit = (body: unknown) => execute(v2Request('execute', { credential: 'execute', body }));
const validPurchaseTerms = {
  payee: f.company, paymentTerms: 'Pay after delivery', freightTerms: 'Included',
  settlementReference: 'SYNTH-SETTLEMENT-PROOF', settlementSha256: 'c'.repeat(64),
  coordinationReference: 'SYNTH-COORDINATION-PROOF', leadTimeAssessment: 'within_agreement',
};

async function result(response: Response, status = 200) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return status === 200 ? body.data : body;
}

const inquiryData = async () => result(await readInquiry(v2Request('read/inquiries/' + f.inquiryId), params(f.inquiryId)));
const orderData = async (id = f.orderId) => result(await readOrder(v2Request('read/orders/' + id), params(id)));
const suppliersData = async () => result(await readSuppliers(v2Request('read/suppliers?brandId=' + f.brandId)));

function configureExecutePolicy(policy: Record<string, unknown>) {
  const config: { clients: { scopes: string[]; brainV2?: Record<string, unknown> }[] } =
    JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
  const client = config.clients.find(entry => entry.scopes.includes('harness.brain.v2.execute'))!;
  client.brainV2 = { actorId: f.actor.id, ...policy };
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(config));
}

beforeEach(async () => {
  clearV2Database();
  configureV2();
  await seedV2Records();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); closeTestDb(); });

describe('Harness Brain V2 execute', () => {
  it('rejects wrong scopes, forged permissions, disallowed targets and all tier-three intents', async () => {
    const action = { action: 'order.accept', orderId: f.orderId, expectedVersion: incompatibleVersion, idempotencyKey: 'accept-auth' };
    expect((await execute(v2Request('execute', { credential: 'execute', token: null, body: action }))).status).toBe(401);
    expect((await execute(v2Request('execute', { body: action }))).status).toBe(403);
    expect((await execute(v2Request('execute', { credential: 'legacy', body: action }))).status).toBe(403);
    expect((await execute(v2Request('execute', { credential: 'execute', headers: { 'x-admin-id': f.actor.id }, body: action }))).status).toBe(403);
    expect((await submit({ ...action, actorId: f.actor.id })).status).toBe(400);
    expect((await submit({ ...action, amountCents: 1 })).status).toBe(400);
    expect(await result(await submit({ ...action, orderId: 'outside-target-allowlist' }), 403)).toMatchObject({ code: 'BRAIN_V2_TARGET_FORBIDDEN' });
    for (const highRisk of ['purchase.pay', 'order.refund', 'order.change_price', 'purchase.register_order', 'unknown.action']) {
      expect(await result(await submit({ ...action, action: highRisk, approved: true, yubikey: 'pretend' }), 403))
        .toEqual({ ok: false, code: 'TIER3_YUBIKEY_REQUIRED' });
    }
    await prisma.user.update({ where: { id: f.actor.id }, data: { isBlacklisted: true } });
    expect(await result(await submit(action), 403)).toMatchObject({ code: 'BRAIN_V2_ACTOR_FORBIDDEN' });
    await prisma.user.update({ where: { id: f.actor.id }, data: { isBlacklisted: false, isFrozen: true } });
    expect(await result(await submit(action), 403)).toMatchObject({ code: 'BRAIN_V2_ACTOR_FORBIDDEN' });
    expect(await prisma.auditLog.count({ where: { action: auditAction } })).toBe(0);
  });

  it.each(['inquiryExecute', 'orderExecute', 'purchaseExecute'])('rejects non-boolean values for %s', flag => {
    for (const value of ['true', 1, null]) {
      configureExecutePolicy({ orderIds: [f.orderId], [flag]: value });
      expect(loadHarnessToolsConfig()).toBeNull();
    }
  });

  it.each([
    { flag: 'inquiryExecute', idsField: 'inquiryIds', peerFlags: ['inquiryExecute'] },
    { flag: 'orderExecute', idsField: 'orderIds', peerFlags: ['orderExecute', 'purchaseExecute'] },
    { flag: 'purchaseExecute', idsField: 'orderIds', peerFlags: ['orderExecute', 'purchaseExecute'] },
  ])('allows $flag alongside writers in its domain only in the same region', ({ flag, idsField, peerFlags }) => {
    configureExecutePolicy({ [flag]: true });
    const config: { clients: unknown[] } = JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
    for (const peer of [
      { scopes: ['harness.brain.write.l2'], brainWrite: { [idsField]: ['synthetic-peer-target'] } },
      { scopes: ['harness.brain.v2.execute'], brainV2: { actorId: f.actor.id, [idsField]: ['synthetic-peer-target'] } },
      ...peerFlags.map(peerFlag => ({
        scopes: ['harness.brain.v2.execute'], brainV2: { actorId: f.actor.id, [peerFlag]: true },
      })),
    ]) {
      const peerClient = {
        ...peer, clientId: 'synthetic-region-peer', tokenSha256: sha256Hex('synthetic-region-peer-token'),
        expiresAt: '2099-01-01T00:00:00.000Z',
      };
      const configurePeerRegion = (region: 'cn' | 'intl') => vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
        ...config, clients: [...config.clients, { ...peerClient, allowedRegions: [region] }],
      }));

      configurePeerRegion('cn');
      expect(loadHarnessToolsConfig(), JSON.stringify(peer)).not.toBeNull();
      configurePeerRegion('intl');
      expect(loadHarnessToolsConfig(), JSON.stringify(peer)).toBeNull();
    }
  });

  it('allows dynamic inquiry and order/purchase writers in separate regions', () => {
    configureExecutePolicy({ inquiryExecute: true });
    const config = JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
    config.clients.push({
      clientId: 'synthetic-intl-orders', tokenSha256: sha256Hex('synthetic-intl-orders-token'),
      scopes: ['harness.brain.v2.execute'], allowedRegions: ['intl'], expiresAt: '2099-01-01T00:00:00.000Z',
      brainV2: { actorId: f.actor.id, orderExecute: true, purchaseExecute: true },
    });
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(config));
    expect(loadHarnessToolsConfig()).not.toBeNull();
  });

  it.each([
    { mode: 'omitted', flags: {} },
    { mode: 'false', flags: { inquiryExecute: false, orderExecute: false, purchaseExecute: false } },
  ])('enforces the static allowlists with dynamic flags $mode', async ({ flags }) => {
    await seedV2Order();
    configureExecutePolicy({ inquiryIds: [f.inquiryId], orderIds: [f.orderId], ...flags });
    const common = { expectedVersion: incompatibleVersion, idempotencyKey: 'static-allowlist' };
    const inquiry = { ...common, action: 'inquiry.publish_quote', inquiryId: f.inquiryId };
    const order = { ...common, action: 'order.accept', orderId: f.orderId };

    expect(await result(await submit({ ...inquiry, inquiryId: 'outside-target-allowlist' }), 403))
      .toMatchObject({ code: 'BRAIN_V2_TARGET_FORBIDDEN' });
    expect(await result(await submit({ ...order, orderId: 'outside-target-allowlist' }), 403))
      .toMatchObject({ code: 'BRAIN_V2_TARGET_FORBIDDEN' });
    expect(await result(await submit(inquiry), 409)).toMatchObject({ code: 'BRAIN_V2_VERSION_CONFLICT' });
    expect(await result(await submit(order), 409)).toMatchObject({ code: 'BRAIN_V2_VERSION_CONFLICT' });
  });

  it('separates unlisted order acceptance from purchase execution and checks purchase actor permissions', async () => {
    await seedV2Order();
    configureExecutePolicy({ orderExecute: true });
    const accept = { action: 'order.accept', orderId: f.orderId,
      expectedVersion: (await orderData()).expectedVersion, idempotencyKey: 'accept-dynamic-order' };
    expect(await result(await submit(accept))).toMatchObject({ status: 'confirmed', orderId: f.orderId });

    const workspace = await orderData();
    const create = { action: 'purchase.create_order', orderId: f.orderId, orderItemId: f.orderItemId,
      expectedVersion: workspace.lines.rows[0].expectedVersion, idempotencyKey: 'create-dynamic-purchase',
      supplierContactId: f.contactId, supplierExpectedVersion: (await suppliersData()).contacts.rows[0].expectedVersion,
      channel: 'email', terms: validPurchaseTerms };
    const manualAction = workspace.availableActions.find(
      (row: { action: string }) => row.action === 'purchase.record_offline_or_manual',
    );
    expect(manualAction).toMatchObject({ enabled: true });
    const manual = { action: manualAction.action, orderId: f.orderId, orderItemId: f.orderItemId,
      expectedVersion: manualAction.expectedVersion, idempotencyKey: 'record-dynamic-purchase',
      channel: 'offline', reference: 'SYNTH-OFFLINE-PROGRESS', details: 'Awaiting dispatch confirmation.' };
    for (const input of [create, manual]) {
      expect(await result(await submit(input), 403)).toMatchObject({ code: 'BRAIN_V2_TARGET_FORBIDDEN' });
    }

    configureExecutePolicy({ purchaseExecute: true });
    expect(await result(await submit(accept), 403)).toMatchObject({ code: 'BRAIN_V2_TARGET_FORBIDDEN' });
    const role = await prisma.adminRole.update({ where: { key: 'super_admin' }, data: {
      key: 'synthetic-purchase-operator',
      permissions: { create: [
        { permission: { create: {
          id: 'synthetic-admin-access', key: 'admin.access', resource: 'admin', action: 'access', name: 'Synthetic admin access',
        } } },
        { permission: { create: {
          id: 'synthetic-purchases-read', key: 'purchases.read', resource: 'purchases', action: 'read', name: 'Synthetic purchase read',
        } } },
      ] },
    } });
    expect(await result(await submit(manual), 403)).toMatchObject({ code: 'BRAIN_V2_ACTOR_FORBIDDEN' });
    await prisma.adminRolePermission.create({ data: {
      role: { connect: { id: role.id } },
      permission: { create: {
        id: 'synthetic-purchases-write', key: 'purchases.write', resource: 'purchases', action: 'write', name: 'Synthetic purchase write',
      } },
    } });
    expect(await result(await submit(manual))).toMatchObject({ action: manual.action, orderId: f.orderId, status: 'in_progress' });
  });

  it.each([
    {
      flag: 'inquiryExecute', read: inquiryData, subjectId: f.inquiryId, status: 'sent',
      target: { action: 'inquiry.publish_quote', inquiryId: f.inquiryId },
      otherTarget: { action: 'order.accept', orderId: f.orderId },
    },
    {
      flag: 'orderExecute', read: orderData, subjectId: f.orderId, status: 'confirmed',
      target: { action: 'order.accept', orderId: f.orderId },
      otherTarget: { action: 'inquiry.publish_quote', inquiryId: f.inquiryId },
    },
  ])('allows unlisted live documents through $flag with actor, version and receipt checks', async ({
    flag, read, subjectId, status, target, otherTarget,
  }) => {
    await seedV2Order();
    configureExecutePolicy({ [flag]: true });
    const input = { ...target, expectedVersion: (await read()).expectedVersion, idempotencyKey: 'execute-live-document' };

    expect(await result(await submit({ ...otherTarget, expectedVersion: incompatibleVersion, idempotencyKey: 'other-domain' }), 403))
      .toMatchObject({ code: 'BRAIN_V2_TARGET_FORBIDDEN' });
    expect(await result(await submit({ ...input, expectedVersion: incompatibleVersion }), 409))
      .toMatchObject({ code: 'BRAIN_V2_VERSION_CONFLICT' });

    await prisma.adminRole.update({ where: { key: 'super_admin' }, data: {
      key: 'synthetic-access-only',
      permissions: { create: { permission: { create: {
        id: 'synthetic-admin-access', key: 'admin.access', resource: 'admin', action: 'access', name: 'Synthetic admin access',
      } } } },
    } });
    expect(await result(await submit(input), 403)).toMatchObject({ code: 'BRAIN_V2_ACTOR_FORBIDDEN' });
    expect(await prisma.auditLog.count({ where: { action: auditAction } })).toBe(0);
    await prisma.adminRole.update({ where: { key: 'synthetic-access-only' }, data: { key: 'super_admin' } });

    const committed = await result(await submit(input));
    expect(committed).toMatchObject({ action: target.action, subjectId, status, idempotentReplay: false });
    expect(await result(await submit(input))).toMatchObject({ ...committed, idempotentReplay: true });
    expect(await result(await submit({ ...input, reason: 'Synthetic revised intent' }), 409))
      .toMatchObject({ code: 'BRAIN_V2_IDEMPOTENCY_CONFLICT' });
    expect(await prisma.auditLog.count({ where: { action: auditAction, targetId: subjectId } })).toBe(1);
  });

  it('publishes a server-priced quote, persists one receipt, and rejects stale or re-bound requests', async () => {
    const firstVersion = (await inquiryData()).expectedVersion;
    await prisma.inquiry.update({ where: { id: f.inquiryId }, data: { notes: 'Synthetic corrected packaging' } });
    const input = { action: 'inquiry.publish_quote', inquiryId: f.inquiryId,
      idempotencyKey: 'publish-synthetic', expectedVersion: firstVersion };
    expect(await result(await submit(input), 409)).toMatchObject({ code: 'BRAIN_V2_VERSION_CONFLICT' });
    expect(await prisma.quote.count({ where: { inquiryId: f.inquiryId } })).toBe(0);
    const current = { ...input, expectedVersion: (await inquiryData()).expectedVersion };
    const committed = await result(await submit(current));
    expect(committed).toMatchObject({ status: 'sent', riskTier: 2, quoteVersion: 1, idempotentReplay: false });
    expect(await result(await submit(current))).toMatchObject({ ...committed, idempotentReplay: true });
    expect(await result(await submit({ ...current, reason: 'different intent' }), 409)).toMatchObject({ code: 'BRAIN_V2_IDEMPOTENCY_CONFLICT' });
    expect(await prisma.inquiry.findUnique({ where: { id: f.inquiryId }, select: { status: true, subtotal: true } }))
      .toEqual({ status: 'quote_sent', subtotal: 200 });
    expect(await prisma.quote.findUnique({ where: { id: committed.quoteId }, include: { items: true } }))
      .toMatchObject({ status: 'sent', createdBy: f.actor.id, subtotal: 200, items: [{ unitPrice: 100, quantity: 2, lineTotal: 200 }] });
    expect(await prisma.backgroundTask.count({ where: { type: 'quote.expire' } })).toBe(1);
    expect(await prisma.backgroundTask.count({ where: { type: 'email.send' } })).toBe(0);
    const audit = await prisma.auditLog.findUniqueOrThrow({ where: { id: committed.auditLogId } });
    expect(audit).toMatchObject({ action: auditAction, actorId: f.actor.id, targetId: f.inquiryId });
    expect(JSON.parse(audit.afterData ?? '{}')).toMatchObject({ quoteId: committed.quoteId, subtotal: 200, emailQueued: false });
    await prisma.user.update({ where: { id: f.actor.id }, data: { isBlacklisted: true } });
    expect(await result(await submit(current), 403)).toEqual({ ok: false, code: 'BRAIN_V2_ACTOR_FORBIDDEN' });
    expect(await prisma.auditLog.count({ where: { action: auditAction } })).toBe(1);
  });

  it('redacts card-shaped values from the real execution response and its idempotent replay', async () => {
    const card = '1234567890123456';
    configureV2({ targets: [card] });
    await seedV2Order(undefined, card);
    const current = await orderData(card);
    expect(current.order.id).toBe('[REDACTED]');
    const action = { action: 'order.accept', orderId: card, expectedVersion: current.expectedVersion, idempotencyKey: 'redacted-order-receipt' };
    const first = await result(await submit(action));
    const replay = await result(await submit(action));
    expect(first).toMatchObject({ status: 'confirmed', orderId: '[REDACTED]', subjectId: '[REDACTED]' });
    expect(replay).toMatchObject({ idempotentReplay: true, receiptId: first.receiptId, orderId: '[REDACTED]', subjectId: '[REDACTED]' });
    expect(JSON.stringify({ first, replay })).not.toContain(card);
    expect(await prisma.auditLog.count({ where: { action: auditAction, targetId: card } })).toBe(1);
  });

  it('accepts the original order as a merchant and reserves real credit and inventory', async () => {
    await seedV2Order();
    const data = await orderData();
    const action = { action: 'order.accept', orderId: f.orderId, expectedVersion: data.expectedVersion, idempotencyKey: 'accept-synthetic' };
    expect(data.availableActions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'order.accept', enabled: true })]));
    const accepted = await result(await submit(action));
    expect(accepted).toMatchObject({ status: 'confirmed', orderId: f.orderId });
    expect(await result(await submit(action))).toMatchObject({ receiptId: accepted.receiptId, idempotentReplay: true });
    expect(await prisma.order.findUnique({ where: { id: f.orderId }, include: { receivable: true, statusHistory: true, inventoryReservations: true } }))
      .toMatchObject({ status: 'confirmed', autoCloseAt: null, receivable: { amount: 200, status: 'open' },
        statusHistory: [{ fromStatus: 'pending', toStatus: 'confirmed', actorId: f.actor.id }],
        inventoryReservations: [{ quantity: 2 }] });
    expect(await prisma.orderEvent.count({ where: { orderId: f.orderId, type: 'status_changed' } })).toBe(1);
    expect(await prisma.purchaseRequirement.count({ where: { orderId: f.orderId } })).toBe(1);
    const read = await orderData();
    const noQuote = { action: 'purchase.create_order', orderId: f.orderId, orderItemId: f.orderItemId,
      expectedVersion: read.lines.rows[0].expectedVersion, idempotencyKey: 'purchase-no-evidence', supplierContactId: f.contactId,
      supplierExpectedVersion: (await suppliersData()).contacts.rows[0].expectedVersion, channel: 'email', terms: validPurchaseTerms };
    expect(await result(await submit(noQuote), 409)).toMatchObject({ code: 'BRAIN_V2_PURCHASE_QUOTE_REQUIRED' });
    expect(await prisma.purchaseOrder.count({ where: { orderId: f.orderId } })).toBe(0);
  });

  it('upserts only reviewed supplier records with an HTTPS reference and an exact directory version', async () => {
    const fromRead = await suppliersData();
    const contact = { companyName: f.company, contactName: f.contact, phone: '010-5550678',
      email: 'supplier@example.invalid', brandIds: [f.brandId], sourceReference: 'https://supplier.example.invalid/contact', enabled: true };
    const update = { action: 'supplier.upsert_contact', idempotencyKey: 'supplier-update', contactId: f.contactId,
      expectedVersion: fromRead.contacts.rows[0].expectedVersion, contact };
    const saved = await result(await submit(update));
    expect(saved).toMatchObject({ status: 'saved', contactId: f.contactId });
    expect(await prisma.businessLetterContact.findUnique({ where: { id: f.contactId } })).toMatchObject({ revision: 2, phone: contact.phone });
    expect(await result(await submit({ ...update, idempotencyKey: 'supplier-stale' }), 409)).toMatchObject({ code: 'BRAIN_V2_VERSION_CONFLICT' });
    const create = { action: update.action, idempotencyKey: 'supplier-create', expectedVersion: fromRead.createExpectedVersion,
      contact: { ...contact, contactName: 'Synthetic second contact' } };
    expect((await submit({ ...create, contact: { ...create.contact, sourceReference: 'https://user:pass@example.invalid' } })).status).toBe(400);
    const created = await result(await submit(create));
    expect(created).toMatchObject({ status: 'saved', action: 'supplier.upsert_contact' });
    expect(await result(await submit(create))).toMatchObject({ receiptId: created.receiptId, idempotentReplay: true });
    expect(await prisma.businessLetterContact.count()).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: auditAction, targetType: 'BusinessLetterContact' } })).toBe(2);
  });

  it('creates an actual purchasing draft from recorded written terms and records offline progress idempotently', async () => {
    const written = await seedWrittenV2Offer();
    const quoted = await result(await submit({ action: 'inquiry.publish_quote', inquiryId: f.inquiryId,
      expectedVersion: (await inquiryData()).expectedVersion, idempotencyKey: 'publish-written-offer' }));
    const line = await prisma.quoteItem.findFirstOrThrow({ where: { quoteId: quoted.quoteId } });
    await seedV2Order({ ...line, id: quoted.quoteId, quoteItemId: line.id });
    const pending = await orderData();
    expect(pending.availableActions[0]).toMatchObject({ action: 'order.accept', enabled: true, blockers: [] });
    await result(await submit({ action: 'order.accept', orderId: f.orderId, expectedVersion: pending.expectedVersion,
      idempotencyKey: 'accept-written-offer' }));
    const read = await orderData();
    expect(read.lines.rows[0]).toMatchObject({ canCreatePurchase: true, shortageQuantity: 2,
      supplierQuote: { reference: 'SYNTH-WRITTEN-OFFER', replyHash: written.replyHash, unitPriceCents: 2500 } });
    const action = { action: 'purchase.create_order', orderId: f.orderId, orderItemId: f.orderItemId,
      expectedVersion: read.lines.rows[0].expectedVersion, idempotencyKey: 'purchase-draft-synthetic',
      supplierExpectedVersion: (await suppliersData()).contacts.rows[0].expectedVersion,
      supplierContactId: f.contactId, channel: 'email', terms: validPurchaseTerms };
    expect((await submit({ ...action, terms: { ...validPurchaseTerms, unitPriceCents: 1 } })).status).toBe(400);
    const purchase = await result(await submit(action));
    expect(purchase).toMatchObject({ status: 'draft', orderItemId: f.orderItemId, idempotentReplay: false,
      purchaseEvidence: { declarationSource: 'harness_machine', humanReview: 'pending',
        machineDeclaredFields: expect.arrayContaining(['payee', 'settlementReference', 'leadTimeAssessment']),
        serverVerified: { writtenQuoteSha256: written.replyHash, shortageQuantity: 2,
          supplierContactVersion: action.supplierExpectedVersion, computedLinePayableCents: 5000 } } });
    expect(await result(await submit(action))).toMatchObject({ purchaseOrderId: purchase.purchaseOrderId, idempotentReplay: true,
      purchaseEvidence: purchase.purchaseEvidence });
    expect(await prisma.purchaseOrder.findUnique({ where: { id: purchase.purchaseOrderId }, include: { lines: true } }))
      .toMatchObject({ status: 'draft', orderId: f.orderId, lines: [{ orderItemId: f.orderItemId }] });
    const requirement = await prisma.purchaseRequirement.findUniqueOrThrow({ where: { orderItemId: f.orderItemId } });
    const terms = JSON.parse(requirement.terms) as PurchaseTerms;
    expect(terms).toMatchObject({ unitPriceCents: 2500, linePayableCents: 5000, supplier: f.company, sourceSha256: written.replyHash });
    expect(terms.verification).toBeUndefined();
    const audit = await prisma.auditLog.findUniqueOrThrow({ where: { id: purchase.auditLogId } });
    expect(JSON.parse(audit.metadata ?? '{}')).toMatchObject({ actorType: 'harness_machine', result: { purchaseEvidence: purchase.purchaseEvidence } });
    expect(JSON.parse(audit.afterData ?? '{}')).toMatchObject({ purchaseEvidence: purchase.purchaseEvidence });
    const draft = (await prisma.$transaction(tx => purchaseWorkspace(tx, f.orderId))).orders.find(row => row.id === purchase.purchaseOrderId)!;
    const approval = { action: 'approve' as const, orderId: f.orderId, purchaseOrderId: draft.id,
      requestId: 'approve-machine-draft', version: draft.version };
    const reviewer = { id: 'synthetic-human-reviewer-v2', email: 'reviewer@example.invalid' };
    await expect(prisma.$transaction(tx => previewPurchaseAction(tx, approval, reviewer))).rejects.toThrow('需重新核对');
    const workspace = await orderData();
    const manual = { action: 'purchase.record_offline_or_manual', orderId: f.orderId, orderItemId: f.orderItemId,
      purchaseOrderId: purchase.purchaseOrderId, channel: 'wechat', reference: 'SYNTH-WECHAT-PROGRESS', details: 'Waiting for an updated dispatch time.',
      idempotencyKey: 'purchase-manual-synthetic',
      expectedVersion: workspace.availableActions.find((row: { action: string }) => row.action === 'purchase.record_offline_or_manual').expectedVersion };
    const progress = await result(await submit(manual));
    expect(progress).toMatchObject({ status: 'in_progress', purchaseOrderId: purchase.purchaseOrderId });
    expect(await result(await submit(manual))).toMatchObject({ receiptId: progress.receiptId, idempotentReplay: true });
    const activity = await prisma.purchaseActivity.findUniqueOrThrow({ where: { id: progress.activityId } });
    expect(JSON.parse(activity.detail)).toMatchObject({ status: 'in_progress', channel: 'wechat', reference: manual.reference, details: manual.details });
    expect(await prisma.purchaseActivity.count({ where: { action: { in: ['register_order', 'record_payment'] } } })).toBe(0);
    expect(await prisma.backgroundTask.count({ where: { type: 'email.send' } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: auditAction } })).toBe(4);
    const reviewed = await prisma.$transaction(tx => savePurchaseLine(tx, {
      orderId: f.orderId, orderItemId: f.orderItemId, revision: requirement.revision, terms, checkedEvidence: true,
    }, reviewer));
    const reviewedLine = reviewed.lines.find(row => row.orderItemId === f.orderItemId);
    expect(reviewedLine).toMatchObject({ purchaseOrderId: draft.id, missing: [], terms: { verification: { actorId: reviewer.id } } });
    const updatedDraft = reviewed.orders.find(row => row.id === draft.id)!;
    const approver = { id: 'synthetic-human-approver-v2', email: 'approver@example.invalid' };
    await expect(prisma.$transaction(tx => previewPurchaseAction(tx, { ...approval, version: updatedDraft.version }, approver)))
      .resolves.toMatchObject({ actionHash: expect.any(String) });
  });
});
