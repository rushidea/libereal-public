// @vitest-environment node
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Prisma } from '@prisma/client';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as readAdminTasks, PATCH as updateAdminTask } from '@/app/api/admin/tasks/route';
import { POST as commit } from '@/app/api/internal/harness/brain/actions/commit/route';
import { POST as challenge } from '@/app/api/internal/harness/brain/approvals/challenge/route';
import { POST as preview } from '@/app/api/internal/harness/brain/drafts/preview/route';
import { GET as orderChain } from '@/app/api/internal/harness/brain/orders/[id]/chain/route';
import { claimNextBackgroundTask } from '@/lib/background-tasks';
import { reserveOrderCredit } from '@/lib/customer-credit';
import { applyFinanceAction, previewFinanceAction } from '@/lib/finance-actions';
import { financeWorkspace } from '@/lib/finance-workspace';
import { HARNESS_HEADER_CLIENT_ID, HARNESS_HEADER_ENV, HARNESS_HEADER_REGION, HARNESS_HEADER_TOKEN, sha256Hex } from '@/lib/harness-tools/auth';
import { merchantAcceptanceMetadata, merchantOrderApprovalPreview, ORDER_APPROVAL_INCLUDE } from '@/lib/order-approval';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';
import { approveFixtureRefund, directLineId, orderId, relayLineId, seedContinuationFixture } from './harness-continuation-fixture';

const origin = 'https://staging.libereal.cn';
const monitorOrigin = 'https://localhost:4321';
const brain = '/api/internal/harness/brain';
const readHeader = 'x-libereal-harness-brain-write';
const owner = { id: 'synthetic-phase3-owner', email: 'synthetic-phase3-owner@example.invalid', role: 'admin' };
const unprivileged = { id: 'synthetic-phase3-reader', email: 'synthetic-phase3-reader@example.invalid', role: 'admin' };
const clientId = 'synthetic-phase3-client';
const token = 'synthetic-phase3-machine-token';
const otherToken = 'synthetic-phase3-other-token';
const credentialId = Buffer.from('synthetic-phase3-credential').toString('base64url');
const merchantOrderId = 'synthetic-phase3-merchant-order';
const anotherOrderId = 'synthetic-phase3-other-order';
const inquiryId = 'synthetic-phase3-quote-inquiry';
const inquiryItemId = 'synthetic-phase3-quote-line';
const marker = 'SYNTHETIC CUSTOMER NAME AND NOTES';
const contact = 'synthetic-phase3-customer@example.invalid';
const roleId = 'synthetic-phase3-role';
const now = '2031-05-06T12:00:00.000Z';
const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const foreignKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
function encodeCose(key: KeyObject) {
  const jwk = key.export({ format: 'jwk' });
  return Buffer.from(isoCBOR.encode(new Map<number, number | Uint8Array>([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')],
  ])));
}
const coseKey = encodeCose(keys.publicKey);
const publicKeySha256 = createHash('sha256').update(coseKey).digest('hex');
const forbiddenFetch = vi.fn(async () => { throw new Error('Unexpected external request'); });
const { adminSession } = vi.hoisted(() => ({ adminSession: vi.fn() }));
vi.mock('@/lib/session', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/session')>(), requireAdmin: adminSession,
}));

const merchant = { subjectKind: 'order', subjectId: merchantOrderId, domain: 'order', actionCode: 'prepare_merchant_approval' };
const quote = { subjectKind: 'inquiry', subjectId: inquiryId, domain: 'inquiry', actionCode: 'prepare_quote_draft',
  params: { lineOverrides: [{ inquiryItemId, quantity: 2 }] } };
type Binding = Record<string, unknown> & { objectVersion: string; draftId: string; actionHash: string; idempotencyKey: string };
type Challenge = { challengeId: string; challenge: string; rpId: string; allowedCredentialIds: string[]; expiresAt: string;
  humanSummary: { headline: string; reason: string; nextStep: string; actionHashShort: string; facts: Record<string, unknown> } };
type Proof = { challengeId: string; credentialId: string; clientDataJSON: string; authenticatorData: string; signature: string };

function configure({ scopes = ['harness.brain.read', 'harness.brain.write.l2', 'harness.brain.write.l3'],
  revoked = false, approvedCredentialId = credentialId, approvedKeyFingerprint = publicKeySha256,
  overlap = false, orderIds = [merchantOrderId, anotherOrderId], afterSaleCaseIds }: {
    scopes?: string[]; revoked?: boolean; approvedCredentialId?: string; approvedKeyFingerprint?: string;
    overlap?: boolean; orderIds?: string[]; afterSaleCaseIds?: string[];
  } = {}) {
  const brainWrite = { inquiryIds: [inquiryId], orderIds, afterSaleCaseIds,
    approval: { ownerId: owner.id, credentialId: approvedCredentialId, publicKeySha256: approvedKeyFingerprint, origin: monitorOrigin } };
  const clients = [
    { clientId, tokenSha256: sha256Hex(token), scopes, revoked, expiresAt: '2031-05-07T12:00:00.000Z', allowedRegions: ['cn'],
      ...(scopes.some(scope => scope.startsWith('harness.brain.write.')) && { brainWrite }) },
    ...(overlap ? [{ clientId: 'synthetic-phase3-intl', tokenSha256: sha256Hex(otherToken),
      scopes: ['harness.brain.write.l3'], expiresAt: '2031-05-07T12:00:00.000Z', allowedRegions: ['intl'], brainWrite }] : []),
  ];
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({ enabled: true, environment: 'staging', clients }));
}

function request(path: string, body?: object, extra: Record<string, string> = {}) {
  return new NextRequest(origin + brain + path, { method: body ? 'POST' : 'GET',
    headers: { [HARNESS_HEADER_CLIENT_ID]: clientId, [HARNESS_HEADER_ENV]: 'staging',
      [HARNESS_HEADER_TOKEN]: token, [HARNESS_HEADER_REGION]: 'cn', ...(body && { 'content-type': 'application/json' }), ...extra },
    ...(body && { body: JSON.stringify(body) }),
  });
}

async function body(response: Response, status: number, code?: string) {
  const data = await response.json();
  expect(response.status, JSON.stringify(data)).toBe(status);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  if (code) expect(data).toMatchObject({ ok: false, code });
  for (const hidden of [marker, contact, owner.email, token, coseKey.toString('base64url')]) {
    expect(JSON.stringify(data)).not.toContain(hidden);
  }
  return data;
}

async function binding(input: object, key = 'request-1'): Promise<Binding> {
  const draft = await body(await preview(request('/drafts/preview', input, { [readHeader]: '1' })), 200);
  expect(draft.allowed, JSON.stringify(draft.blockers)).toBe(true);
  expect(draft.phase3WriteReady).toBe(true);
  return { ...input, objectVersion: draft.objectVersion, draftId: draft.draftId, actionHash: draft.actionHash, idempotencyKey: sha256Hex(key) };
}

async function issue(input: Binding, extra?: Record<string, string>): Promise<Challenge> {
  const output = await body(await challenge(request('/approvals/challenge', input, extra)), 200);
  expect(Object.keys(output).sort()).toEqual(['allowedCredentialIds', 'challenge', 'challengeId', 'expiresAt', 'humanSummary', 'ok', 'rpId']);
  expect(output.allowedCredentialIds).toEqual([credentialId]);
  expect(output.rpId).toBe('localhost');
  expect(output.expiresAt).toBe(new Date(Date.now() + 120_000).toISOString());
  expect(output.humanSummary.actionHashShort).toBe(input.actionHash.slice(0, 12));
  expect(output.humanSummary.headline).toContain('签批后');
  return output;
}

function assertion(approval: Challenge, { counter = 1, rp = 'localhost', clientOrigin = monitorOrigin, flags = 1,
  crossOrigin, topOrigin, type = 'webauthn.get', useOtherKey = false }: {
    counter?: number; rp?: string; clientOrigin?: string; flags?: number; crossOrigin?: boolean; topOrigin?: string; type?: string; useOtherKey?: boolean;
  } = {}): Proof {
  const clientData = Buffer.from(JSON.stringify({ type, challenge: approval.challenge, origin: clientOrigin, crossOrigin, topOrigin }));
  const authData = Buffer.alloc(37);
  createHash('sha256').update(rp).digest().copy(authData);
  authData[32] = flags;
  authData.writeUInt32BE(counter, 33);
  const bytes = Buffer.concat([authData, createHash('sha256').update(clientData).digest()]);
  return { challengeId: approval.challengeId, credentialId, clientDataJSON: clientData.toString('base64url'),
    authenticatorData: authData.toString('base64url'), signature: sign('sha256', bytes, useOtherKey ? foreignKeys.privateKey : keys.privateKey).toString('base64url') };
}

function submit(input: Binding, yubikeyAttestation?: Proof, extra?: Record<string, string>) {
  return commit(request('/actions/commit', { ...input, yubikeyAttestation }, extra));
}

async function seedOrdersAndInquiry() {
  const product = await prisma.product.create({ data: {
    id: 'synthetic-phase3-product', name: 'Synthetic catalog item', brand: 'Synthetic unprotected brand', catalogNumber: 'SYNTH-PH3',
    price: 50, originalPrice: 50, stockQuantity: -1,
  } });
  for (const id of [merchantOrderId, anotherOrderId]) {
    await prisma.order.create({ data: { id, email: contact, status: 'pending', paymentMethod: 'alipay', paidAt: new Date(Date.now() - 60_000),
      subtotal: 50, total: 50, orderItems: { create: { position: 0, productId: product.id, catalogNumber: product.catalogNumber,
        name: marker, quantity: 1, unitPrice: 50, pricingSnapshot: '{}' } } },
    });
  }
  await prisma.inquiry.create({ data: { id: inquiryId, email: contact, name: marker, phone: '15500009876', institution: marker,
    notes: marker, inquiryItems: { create: { id: inquiryItemId, position: 0, name: 'Synthetic item', quantity: 2,
      productId: product.id, catalogNumber: product.catalogNumber, unitPrice: 50, lineTotal: 100, metadata: '{}' } } } });
}

async function seedOwner() {
  await prisma.user.create({ data: owner });
  await prisma.user.create({ data: unprivileged });
  await prisma.adminRole.upsert({ where: { key: 'super_admin' }, create: { id: roleId, key: 'super_admin', name: 'Synthetic Owner role' }, update: {} });
  const role = await prisma.adminRole.findUniqueOrThrow({ where: { key: 'super_admin' }, select: { id: true } });
  await prisma.adminUserRole.create({ data: { userId: owner.id, roleId: role.id } });
  await prisma.userAuthenticator.create({ data: { id: 'synthetic-phase3-authenticator', userId: owner.id, type: 'passkey', credentialId,
    credentialData: JSON.stringify({ publicKey: coseKey.toString('base64url'), counter: 0, deviceType: 'singleDevice', backedUp: false }),
  } });
}

const tasks = () => prisma.backgroundTask.findMany({ where: { type: { startsWith: 'harness.brain.review.' } } });
const receipts = () => prisma.auditLog.findMany({ where: { action: 'harness.brain.action_committed' } });
const challengeRows = () => prisma.transientEntry.findMany({ where: { key: { startsWith: 'harness-brain-approval:' } } });
const persistedCounter = async () => JSON.parse((await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId } })).credentialData!).counter;

describe('Harness Brain phase 3 write routes', () => {
  beforeAll(() => {
    const db = getTestDb();
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_authenticators'").get()) {
      db.exec(
        readFileSync(new URL('../../prisma/migrations/20260807100000_add_unified_authenticator_tables/migration.sql', import.meta.url), 'utf8')
          .replaceAll('CREATE TABLE "', 'CREATE TABLE IF NOT EXISTS "')
          .replaceAll('CREATE UNIQUE INDEX "', 'CREATE UNIQUE INDEX IF NOT EXISTS "')
          .replaceAll('CREATE INDEX "', 'CREATE INDEX IF NOT EXISTS "'),
      );
    }
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    for (const env of ['AUTH_URL', 'NEXTAUTH_URL', 'NEXT_PUBLIC_SITE_URL']) vi.stubEnv(env, origin);
    vi.stubEnv('AUTH_SECRET', 'synthetic-phase3-test-version-secret');
    vi.stubEnv('FULFILLMENT_CARRIER_SOURCE', 'synthetic-carrier-feed');
    vi.stubEnv('FULFILLMENT_CARRIER_SECRET', 'synthetic-fixture-carrier-secret-with-32-bytes');
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG_PATH', undefined);
    forbiddenFetch.mockClear();
    vi.stubGlobal('fetch', forbiddenFetch);
    adminSession.mockResolvedValue(owner);
    clearAllTables(getTestDb());
    configure();
    await seedOwner();
    await seedOrdersAndInquiry();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
    expect(forbiddenFetch).not.toHaveBeenCalled();
  });
  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  it('shows opt-in write readiness only on the exact scoped document, without mutating reads', async () => {
    configure({ orderIds: [merchantOrderId] });
    const observed = getTestDb();
    const version = observed.pragma('data_version', { simple: true });
    const old = await body(await preview(request('/drafts/preview', merchant)), 200);
    const optIn = await body(await preview(request('/drafts/preview', merchant, { [readHeader]: '1' })), 200);
    expect(old).toMatchObject({ phase3WriteReady: false, executableNow: false });
    expect(optIn).toEqual({ ...old, phase3WriteReady: true });
    const chainHeaders = { 'x-libereal-harness-brain-contract': '2' };
    const callChain = (headers: Record<string, string>, id = merchantOrderId) => orderChain(request('/orders/' + id + '/chain', undefined, headers),
      { params: Promise.resolve({ id }) });
    const frozen = await body(await callChain(chainHeaders), 200);
    const ready = await body(await callChain({ ...chainHeaders, [readHeader]: '1' }), 200);
    expect(frozen.availableActions.every((entry: { phase3WriteReady: boolean }) => !entry.phase3WriteReady)).toBe(true);
    expect(ready.availableActions).toContainEqual(expect.objectContaining({ actionCode: merchant.actionCode, phase3WriteReady: true, executableNow: false }));
    expect(frozen.objectVersion).toBe(ready.objectVersion);
    const other = await body(await preview(request('/drafts/preview', { ...merchant, subjectId: anotherOrderId }, { [readHeader]: '1' })), 200);
    expect(other).toMatchObject({ allowed: true, phase3WriteReady: false });
    const otherChain = await body(await callChain({ ...chainHeaders, [readHeader]: '1' }, anotherOrderId), 200);
    expect(otherChain.availableActions).toContainEqual(expect.objectContaining({ actionCode: merchant.actionCode, phase3WriteReady: false }));
    const input = await binding(merchant);
    const l2Input = await binding(quote);
    configure({ scopes: ['harness.brain.read'] });
    expect(await body(await preview(request('/drafts/preview', merchant, { [readHeader]: '1' })), 200)).toEqual(old);
    const readOnly = await body(await callChain({ ...chainHeaders, [readHeader]: '1' }), 200);
    expect(readOnly.availableActions).toEqual(frozen.availableActions);
    expect(observed.pragma('data_version', { simple: true })).toBe(version);
    await body(await challenge(request('/approvals/challenge', input)), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(input), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(l2Input), 403, 'BRAIN_FORBIDDEN');
    expect(await tasks()).toEqual([]);
    expect(await challengeRows()).toEqual([]);
  });

  it('admits only exact staging machine scope, region, and object permissions', async () => {
    const l2 = await binding(quote);
    const l3 = await binding(merchant);
    configure({ scopes: ['harness.brain.read', 'harness.brain.write.l2'] });
    await body(await challenge(request('/approvals/challenge', l3)), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(l3), 403, 'BRAIN_FORBIDDEN');
    await body(await challenge(request('/approvals/challenge', l2)), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(l2, undefined, { [HARNESS_HEADER_REGION]: 'intl' }), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(l2, undefined, { cookie: 'a=b' }), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(l2, undefined, { authorization: 'Bearer only-test' }), 403, 'BRAIN_FORBIDDEN');
    await body(await submit(l2, undefined, { host: 'libereal.cn' }), 403, 'BRAIN_FORBIDDEN');
    configure({ scopes: ['harness.brain.read', 'harness.brain.write.l3'], orderIds: [merchantOrderId] });
    await body(await submit(l2), 403, 'BRAIN_FORBIDDEN');
    await body(await challenge(request('/approvals/challenge', { ...l3, subjectId: anotherOrderId })), 403, 'BRAIN_FORBIDDEN');
    configure({ overlap: true });
    await body(await submit(l2), 503, 'BRAIN_DISABLED');
    expect(await receipts()).toEqual([]);
  });

  it('writes one review for concurrent retries and suppresses duplicate drafts with different request keys', async () => {
    const input = await binding(quote);
    const results = await Promise.all([submit(input), submit(input)]);
    const [first, ...replays] = (await Promise.all(results.map(result => body(result, 200))))
      .sort((a, b) => Number(a.idempotentReplay) - Number(b.idempotentReplay));
    expect(first).toMatchObject({ status: 'committed', riskTier: 'L2_AUTO_DRAFT', idempotentReplay: false, newObjectVersion: input.objectVersion });
    expect(replays).toEqual([{ ...first, idempotentReplay: true }]);
    await body(await submit({ ...input, params: { lineOverrides: [{ inquiryItemId, quantity: 3 }] } }), 409, 'BRAIN_IDEMPOTENCY_CONFLICT');
    await body(await submit({ ...input, actionHash: '0'.repeat(64) }), 409, 'BRAIN_IDEMPOTENCY_CONFLICT');
    await body(await submit({ ...input, idempotencyKey: sha256Hex('other valid idempotency') }), 200);
    const [task, ...rest] = await tasks();
    expect(rest).toEqual([]);
    expect(task).toMatchObject({ type: 'harness.brain.review.prepare_quote_draft', status: 'awaiting_human', attempts: 0 });
    expect(JSON.parse(task.payload)).toMatchObject({ subjectId: inquiryId,
      references: [{ label: '询价明细', id: inquiryItemId, quantity: 2 }], facts: { pricedSubtotal: expect.any(Number) } });
    expect(await receipts()).toHaveLength(2);
    expect(await prisma.quote.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    expect(await claimNextBackgroundTask('test-worker')).toBeNull();
    const response = await readAdminTasks(new NextRequest(origin + '/api/admin/tasks?type=harness.brain.review'));
    const result = await response.json();
    expect(result.tasks).toEqual([expect.objectContaining({ id: task.id, canRetry: false,
      brainReview: expect.objectContaining({ href: '/admin/inquiries?inquiryId=' + inquiryId, headline: '报价草稿' }) })]);
    expect(result.tasks[0]).not.toHaveProperty('payload');
    expect((await updateAdminTask(new NextRequest(origin + '/api/admin/tasks', { method: 'PATCH',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: task.id, action: 'retry' }) }))).status).toBe(409);
    adminSession.mockResolvedValue(unprivileged);
    expect((await (await readAdminTasks(new NextRequest(origin + '/api/admin/tasks?type=harness.brain.review'))).json()).tasks).toEqual([]);
    expect(task.payload + JSON.stringify(await receipts())).not.toContain(contact);
    expect(task.payload).not.toContain(marker);
  });

  it('records a real signed L3 preparation atomically, without changing order, inventory, or payment', async () => {
    const input = await binding(merchant);
    const card = await issue(input);
    const state = await challengeRows();
    expect(state).toHaveLength(1);
    expect(JSON.stringify(state)).not.toContain(card.challenge);
    expect(JSON.stringify(state)).not.toContain(card.challengeId);
    expect(card.humanSummary.reason).toContain('授信和库存');
    await body(await submit(input), 403, 'BRAIN_YUBIKEY_REQUIRED');
    const proof = assertion(card);
    const result = await body(await submit(input, proof), 200);
    expect(Object.keys(result).sort()).toEqual(['auditLogId', 'executedAt', 'headline', 'idempotentReplay', 'newObjectVersion', 'nextStep',
      'ok', 'reason', 'receiptId', 'riskTier', 'status']);
    expect(result).toMatchObject({ idempotentReplay: false, riskTier: 'L3_HUMAN_APPROVAL', status: 'committed', newObjectVersion: input.objectVersion });
    expect(await persistedCounter()).toBe(1);
    expect(await challengeRows()).toEqual([]);
    expect(await prisma.order.findUnique({ where: { id: merchantOrderId }, select: { status: true } })).toEqual({ status: 'pending' });
    expect(await prisma.inventoryReservation.count()).toBe(0);
    expect(await prisma.paymentAttempt.count()).toBe(0);
    const saved = await tasks();
    expect(saved).toHaveLength(1);
    expect(saved[0].type).toBe('harness.brain.review.prepare_merchant_approval');
    const audit = await receipts();
    expect(JSON.parse(audit[0].metadata!)).toMatchObject({ reviewTaskId: saved[0].id, actorType: 'harness_brain',
      machineIdentityId: clientId, yubikeyCredentialId: 'synthetic-phase3-authenticator' });
    for (const hidden of [contact, marker, credentialId, card.challengeId, card.challenge, proof.signature, proof.clientDataJSON,
      proof.authenticatorData, token, owner.email, coseKey.toString('base64url')]) {
      expect(audit[0].metadata + saved[0].payload).not.toContain(hidden);
    }
    await body(await submit(input), 403, 'BRAIN_YUBIKEY_REQUIRED');
    expect(await body(await submit(input, proof), 200)).toEqual({ ...result, idempotentReplay: true });
    const tamperedProof = { ...proof, signature: assertion(card, { useOtherKey: true }).signature };
    await body(await submit(input, tamperedProof), 409, 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED');
    await body(await submit({ ...input, idempotencyKey: sha256Hex('fresh-key') }, proof), 409, 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED');
    expect(await receipts()).toHaveLength(1);
  });

  it('stages purchase review without copying payment or terms into the legacy purchase records', async () => {
    const customer = await prisma.user.create({ data: { id: 'synthetic-phase3-customer', email: contact } });
    await prisma.creditAccount.create({ data: { userId: customer.id, baseLimit: 1_000, paymentTermDays: 30 } });
    const terms = 'SYNTHETIC-PHASE3-FREE-TEXT-PURCHASING-TERMS';
    const payer = 'SYNTHETIC-PHASE3-PAYER';
    const account = 'SYNTHETIC-PHASE3-ACCOUNT';
    const trace = 'SYNTHETIC-PHASE3-BANK-TRACE';
    await prisma.$transaction(async tx => {
      await tx.orderItem.updateMany({ where: { orderId: anotherOrderId }, data: { pricingSnapshot: JSON.stringify({ customerSupplyConditions: terms }) } });
      const order = await tx.order.update({ where: { id: anotherOrderId }, data: { customerId: customer.id, paidAt: null, paymentMethod: 'bank_transfer' },
        include: ORDER_APPROVAL_INCLUDE });
      const accepted = await merchantOrderApprovalPreview(tx, order);
      if (!accepted) throw new Error('Fixture was not eligible for merchant confirmation');
      await tx.order.update({ where: { id: order.id }, data: { status: 'confirmed', statusHistory: { create: {
        fromStatus: 'pending', toStatus: 'confirmed', actorId: owner.id, actorEmail: owner.email, metadata: merchantAcceptanceMetadata(accepted),
      } } } });
      await reserveOrderCredit(tx, order.id, owner.id);
      const { version } = await financeWorkspace(tx, order.id);
      const bank = { orderId: order.id, action: 'verify_bank_receipt' as const, requestId: 'synthetic-phase3-verified-bank', version, data: {
        payer, receivingAccount: account, bankTrace: trace, reference: 'synthetic-phase3-bank-reference', description: terms,
        sha256: sha256Hex(trace), occurredAt: new Date().toISOString(), documentKind: 'single_receipt', receiptTotalCents: 1_000,
      } };
      const { actionHash } = await previewFinanceAction(tx, bank, owner);
      await applyFinanceAction(tx, bank, owner, actionHash, { action: 'admin_sensitive', permission: 'finance.write',
        sessionFingerprint: sha256Hex('synthetic-finance-authorization'), verifiedAt: new Date().toISOString() });
    });
    const originalActivity = await prisma.purchaseActivity.findMany();
    expect(JSON.stringify(originalActivity)).toContain(account);
    const action = { subjectKind: 'order', subjectId: anotherOrderId, domain: 'purchase', actionCode: 'prepare_purchase_order' };
    const input = await binding(action);
    const first = await body(await submit(input), 200);
    expect(first).toMatchObject({ headline: '备采复核已列入网站待办', idempotentReplay: false, newObjectVersion: input.objectVersion });
    expect(await body(await submit(input), 200)).toEqual({ ...first, idempotentReplay: true });
    expect(await prisma.purchaseRequirement.count()).toBe(0);
    expect(await prisma.purchaseOrder.count()).toBe(0);
    expect(await prisma.purchaseActivity.findMany()).toEqual(originalActivity);
    const saved = await tasks();
    expect(saved).toEqual([expect.objectContaining({ type: 'harness.brain.review.prepare_purchase_order', status: 'awaiting_human', attempts: 0 })]);
    for (const value of [contact, terms, payer, account, trace]) expect(JSON.stringify(saved) + JSON.stringify(await receipts())).not.toContain(value);
    const review = await readAdminTasks(new NextRequest(origin + '/api/admin/tasks?type=harness.brain.review'));
    expect(await review.json()).toMatchObject({ tasks: [expect.objectContaining({
      brainReview: expect.objectContaining({ href: '/admin/purchases?orderId=' + anotherOrderId, headline: '备采复核' }), canRetry: false,
    })] });
    expect(await claimNextBackgroundTask('test-worker')).toBeNull();
  });

  it('persists a pricing memo and a separate supplier inquiry review without activating supplier outbound', async () => {
    const product = await prisma.product.findUniqueOrThrow({ where: { id: 'synthetic-phase3-product' } });
    const brand = await prisma.brand.create({ data: { name: product.brand, slug: 'phase3-synthetic-brand', isActive: true,
      supplierQuoteRequiredAbove: 20, defaultDiscountRate: 0.9 } });
    await prisma.product.update({ where: { id: product.id }, data: { brandRecordId: brand.id } });
    await prisma.inquiry.update({ where: { id: inquiryId }, data: { hasUnresolvedPricing: true } });
    const quoteItemId = 'synthetic-phase3-projected-price';
    await prisma.quote.create({ data: { inquiryId, version: 1, status: 'draft', subtotal: 100, items: { create: {
      id: quoteItemId, productId: product.id, catalogNumber: product.catalogNumber, name: marker,
      inquiryItemId, position: 0, quantity: 2, unitPrice: 50, lineTotal: 100,
    } } } });
    const pricing = await binding({ subjectKind: 'inquiry', subjectId: inquiryId, domain: 'pricing', actionCode: 'preview_pricing_impact',
      params: { quoteItemId, newPrice: 46 } }, 'pricing memo');
    const memo = await body(await submit(pricing), 200);
    expect(memo).toMatchObject({ newObjectVersion: pricing.objectVersion, headline: '调价影响已留档' });
    const draft = await binding({ subjectKind: 'inquiry', subjectId: inquiryId, domain: 'inquiry', actionCode: 'prepare_supplier_review',
      params: { inquiryItemId } }, 'supplier');
    await body(await submit(draft), 200);
    expect(await prisma.quoteItem.findUnique({ where: { id: quoteItemId }, select: { unitPrice: true } })).toEqual({ unitPrice: 50 });
    const [task] = await tasks();
    expect(task.type).toBe('harness.brain.review.prepare_supplier_review');
    expect(await prisma.backgroundTask.count({ where: { type: 'inquiry.supplier_written_quote' } })).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    const audit = await receipts();
    expect(audit.some(row => row.afterData && JSON.parse(row.afterData).newPrice === 46)).toBe(true);
  });

  it('only stages fulfillment, supplier payment, supply changes, finance, and after-sale with their actual authoritative prerequisites', async () => {
    const fixture = await seedContinuationFixture();
    await approveFixtureRefund(fixture.caseId);
    const stamp = new Date().toISOString();
    await prisma.purchaseOrder.create({ data: { id: 'synthetic-phase3-open-purchase', orderId, status: 'draft',
      groupKey: 'synthetic-phase3-open-group', createdAt: stamp, updatedAt: stamp } });
    const action = { subjectKind: 'order', subjectId: orderId };
    const waybill = 'SYNTHETIC TRACKING TEXT OMITTED FROM PREPARATION';
    const businessCounts = () => Promise.all([
      prisma.fulfillmentParcel.count(), prisma.fulfillmentEvent.count(), prisma.purchaseActivity.count(), prisma.financeEvent.count(),
      prisma.afterSaleEvent.count(), prisma.financeInvoice.count(), prisma.paymentAttempt.count(), prisma.notification.count(),
    ]);
    const afterSale = { ...action, domain: 'after_sale', actionCode: 'prepare_after_sale_action', afterSaleCaseId: fixture.caseId,
      params: { intent: { action: 'refund', amountCents: 1_000 } } };
    configure({ orderIds: [orderId], afterSaleCaseIds: ['synthetic-unrelated-case-id'] });
    const caseStatus = async () => (await body(await orderChain(request('/orders/' + orderId + '/chain', undefined, {
      'x-libereal-harness-brain-contract': '2', [readHeader]: '1',
    }), { params: Promise.resolve({ id: orderId }) }), 200)).availableActions;
    expect(await caseStatus()).toContainEqual(expect.objectContaining({ actionCode: afterSale.actionCode, phase3WriteReady: false }));
    expect(await body(await preview(request('/drafts/preview', afterSale, { [readHeader]: '1' })), 200)).toMatchObject({ allowed: true, phase3WriteReady: false });
    configure({ orderIds: [orderId], afterSaleCaseIds: [fixture.caseId] });
    expect(await caseStatus()).toContainEqual(expect.objectContaining({ actionCode: afterSale.actionCode, phase3WriteReady: true }));
    const before = await businessCounts();
    const fulfillment = await binding({ ...action, domain: 'fulfillment', actionCode: 'prepare_fulfillment_event', params: {
      intent: { action: 'dispatch', route: 'libereal_to_customer', carrier: fixture.carrier, trackingNumber: waybill,
        lines: [{ purchaseOrderId: fixture.supplier.relay, orderItemId: relayLineId, quantity: 1, sourceReceiptId: fixture.receipt.id }] },
    } }, 'fulfillment');
    await body(await submit(fulfillment), 200);
    const approvals = [
      { ...action, domain: 'purchase', actionCode: 'prepare_supplier_payment', params: { purchaseOrderId: fixture.supplier.direct, amountCents: 1_000 } },
      { ...action, domain: 'purchase', actionCode: 'prepare_supply_change', params: {
        purchaseOrderId: fixture.supplier.direct, changeKind: 'delay', affectedLines: [{ orderItemId: directLineId, quantity: 1 }],
      } },
      { ...action, domain: 'finance', actionCode: 'prepare_finance_action', params: { intent: { action: 'invoice', planId: fixture.invoicePlanId, amountCents: 1_000 } } },
      afterSale,
    ];
    for (const [index, proposal] of approvals.entries()) {
      const input = await binding(proposal, proposal.actionCode);
      const { params: _params, ...withoutParams } = input;
      await body(await challenge(request('/approvals/challenge', withoutParams)), 409, 'BRAIN_ACTION_HASH_MISMATCH');
      const card = await issue(input);
      await body(await submit(input, assertion(card, { counter: index + 1 })), 200);
    }
    const saved = await tasks();
    expect(saved).toHaveLength(5);
    expect(saved.every(task => task.status === 'awaiting_human')).toBe(true);
    expect(JSON.stringify(saved)).not.toMatch(/SYNTHETIC TRACKING TEXT|SYNTHETIC-HIDDEN-|SYNTH-BANK-|trackingNumber|iban|email|address|phone/i);
    expect(await businessCounts()).toEqual(before);
    expect(await persistedCounter()).toBe(4);
  });

  it.each([
    ['a different signature', { useOtherKey: true }],
    ['a different RP', { rp: 'staging.libereal.cn' }],
    ['a different origin', { clientOrigin: 'https://localhost:4322' }],
    ['a credential with no touch', { flags: 0 }],
    ['a backup-eligible credential', { flags: 9 }],
    ['a zero counter', { counter: 0 }],
    ['cross-origin', { crossOrigin: true }],
    ['a foreign top origin', { topOrigin: 'https://staging.libereal.cn' }],
    ['an incorrect ceremony', { type: 'webauthn.create' }],
  ] as const)('rejects %s before storing business effects', async (_name, invalid) => {
    const input = await binding(merchant);
    const card = await issue(input);
    await body(await submit(input, assertion(card, invalid)), 403, 'BRAIN_YUBIKEY_INVALID');
    expect(await tasks()).toEqual([]);
    expect(await receipts()).toEqual([]);
    expect(await persistedCounter()).toBe(0);
  });

  it('rejects mismatched challenge bindings, expired challenges, stale orders and self-attestation', async () => {
    const input = await binding(merchant);
    const other = await binding({ ...merchant, subjectId: anotherOrderId }, 'other');
    const card = await issue(input);
    await body(await submit(other, assertion(card)), 409, 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED');
    await body(await challenge(request('/approvals/challenge', { ...input, actionHash: '0'.repeat(64) })), 409, 'BRAIN_ACTION_HASH_MISMATCH');
    for (const field of ['approved', 'mfaVerified', 'bypassApproval']) {
      await body(await submit({ ...input, [field]: true }, assertion(card)), 400, 'INVALID_BRAIN_REQUEST');
    }
    vi.setSystemTime(Date.now() + 120_000);
    await body(await submit(input, assertion(card)), 409, 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED');
    const next = await issue(input);
    await prisma.order.update({ where: { id: merchantOrderId }, data: { total: 60 } });
    await body(await submit(input, assertion(next)), 409, 'BRAIN_OBJECT_VERSION_CONFLICT');
    expect(await tasks()).toEqual([]);
  });

  it('rechecks machine authority and rolls back a task when the machine is revoked during the write', async () => {
    const input = await binding(merchant);
    const card = await issue(input);
    const transaction = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (operation: (tx: Prisma.TransactionClient) => Promise<unknown>, options: never) => {
      return transaction(async tx => {
        const create = tx.backgroundTask.create.bind(tx.backgroundTask);
        tx.backgroundTask.create = (async (args: Parameters<typeof create>[0]) => {
          const saved = await create(args);
          configure({ revoked: true });
          return saved;
        }) as unknown as typeof tx.backgroundTask.create;
        return operation(tx);
      }, options);
    }) as typeof prisma.$transaction);
    await body(await submit(input, assertion(card)), 403, 'BRAIN_FORBIDDEN');
    expect(await tasks()).toEqual([]);
    expect(await receipts()).toEqual([]);
    expect(await persistedCounter()).toBe(0);
    expect(await challengeRows()).toHaveLength(1);
  });

  it('requires the pinned hardware key and current website business permission on issue, commit and replay', async () => {
    const input = await binding(merchant);
    configure({ approvedKeyFingerprint: '0'.repeat(64) });
    await body(await challenge(request('/approvals/challenge', input)), 403, 'BRAIN_YUBIKEY_FORBIDDEN');
    configure();
    const card = await issue(input);
    const proof = assertion(card);
    await prisma.adminUserRole.deleteMany({ where: { userId: owner.id } });
    await body(await submit(input, proof), 403, 'BRAIN_YUBIKEY_FORBIDDEN');
    const role = await prisma.adminRole.findUniqueOrThrow({ where: { key: 'super_admin' }, select: { id: true } });
    await prisma.adminUserRole.create({ data: { userId: owner.id, roleId: role.id } });
    await body(await submit(input, proof), 200);
    await prisma.userAuthenticator.update({ where: { credentialId }, data: { enabled: false } });
    await body(await submit(input, proof), 403, 'BRAIN_YUBIKEY_FORBIDDEN');
    configure({ revoked: true });
    await body(await submit(input, proof), 403, 'BRAIN_FORBIDDEN');
    expect(await tasks()).toHaveLength(1);
    expect(await receipts()).toHaveLength(1);
  });

  it('denies an L3 receipt replay after changing the enrolled key or its pinned public key', async () => {
    const input = await binding(merchant);
    const proof = assertion(await issue(input));
    const saved = await body(await submit(input, proof), 200);
    expect(await body(await submit(input, proof), 200)).toEqual({ ...saved, idempotentReplay: true });

    const replacementCose = encodeCose(foreignKeys.publicKey);
    const approvedKeyFingerprint = createHash('sha256').update(replacementCose).digest('hex');
    const replacementKeyData = JSON.stringify({ publicKey: replacementCose.toString('base64url'), counter: 0, deviceType: 'singleDevice', backedUp: false });
    await prisma.userAuthenticator.update({ where: { credentialId }, data: { credentialData: replacementKeyData } });
    configure({ approvedKeyFingerprint });
    await issue({ ...input, idempotencyKey: sha256Hex('same-credential-new-pin') });
    await body(await submit(input, proof), 403, 'BRAIN_YUBIKEY_FORBIDDEN');

    const approvedCredentialId = Buffer.from('synthetic-phase3-replacement-credential').toString('base64url');
    await prisma.userAuthenticator.create({ data: { id: 'synthetic-phase3-replacement-authenticator',
      userId: owner.id, type: 'passkey', credentialId: approvedCredentialId, credentialData: replacementKeyData } });
    configure({ approvedCredentialId, approvedKeyFingerprint });
    const rotatedChallenge = await body(await challenge(request('/approvals/challenge', {
      ...input, idempotencyKey: sha256Hex('replacement-credential'),
    })), 200);
    expect(rotatedChallenge.allowedCredentialIds).toEqual([approvedCredentialId]);
    await body(await submit(input, proof), 403, 'BRAIN_YUBIKEY_FORBIDDEN');
    expect(await tasks()).toHaveLength(1);
    expect(await receipts()).toHaveLength(1);
  });

  it('supports multi-YubiKey credentials array on L3 issue, commit, replay, and key disablement', async () => {
    const key2Cose = encodeCose(foreignKeys.publicKey);
    const key2Fingerprint = createHash('sha256').update(key2Cose).digest('hex');
    const credentialId2 = Buffer.from('synthetic-phase3-backup-credential').toString('base64url');
    const key2Row = await prisma.userAuthenticator.create({
      data: {
        id: 'synthetic-phase3-backup-authenticator',
        userId: owner.id,
        type: 'passkey',
        credentialId: credentialId2,
        credentialData: JSON.stringify({
          publicKey: key2Cose.toString('base64url'),
          counter: 10,
          deviceType: 'singleDevice',
          backedUp: false,
        }),
        enabled: true,
      },
    });
    const brainWrite = {
      inquiryIds: [inquiryId],
      orderIds: [merchantOrderId, anotherOrderId],
      approval: {
        ownerId: owner.id,
        origin: monitorOrigin,
        credentials: [
          { credentialId, publicKeySha256 },
          { credentialId: credentialId2, publicKeySha256: key2Fingerprint },
        ],
      },
    };
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
      enabled: true,
      environment: 'staging',
      clients: [{
        clientId,
        tokenSha256: sha256Hex(token),
        scopes: ['harness.brain.read', 'harness.brain.write.l2', 'harness.brain.write.l3'],
        expiresAt: '2031-05-07T12:00:00.000Z',
        allowedRegions: ['cn'],
        brainWrite,
      }],
    }));

    const input = await binding(merchant);
    const card = await body(await challenge(request('/approvals/challenge', input)), 200);
    expect(card.allowedCredentialIds).toEqual([credentialId, credentialId2]);

    const proofKey2: Proof = {
      ...assertion(card, { counter: 11, useOtherKey: true }),
      credentialId: credentialId2,
    };
    const saved = await body(await submit(input, proofKey2), 200);
    expect(await body(await submit(input, proofKey2), 200)).toEqual({ ...saved, idempotentReplay: true });

    const savedReceipt = (await receipts())[0];
    expect(JSON.parse(savedReceipt.metadata!)).toMatchObject({
      yubikeyCredentialId: key2Row.id,
    });
    expect(await persistedCounter()).toBe(0);
    const updatedKey2 = await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId: credentialId2 } });
    expect(JSON.parse(updatedKey2.credentialData!).counter).toBe(11);

    // Replaying the same receipt claiming Key 1 fails closed
    const wrongKeyReplay = { ...proofKey2, credentialId };
    await body(await submit(input, wrongKeyReplay), 403, 'BRAIN_YUBIKEY_FORBIDDEN');

    // Disabling Key 1 invalidates in-flight dual-key challenge; Key 2 still works on a fresh challenge
    const input2 = await binding(merchant, 'phase3-multi-revoke');
    const inFlightCard = await body(await challenge(request('/approvals/challenge', input2)), 200);
    await prisma.userAuthenticator.update({ where: { credentialId }, data: { enabled: false } });
    const proofAfterDisable1: Proof = {
      ...assertion(inFlightCard, { counter: 12, useOtherKey: true }),
      credentialId: credentialId2,
    };
    await body(await submit(input2, proofAfterDisable1), 409, 'BRAIN_CHALLENGE_INVALID_OR_REPLAYED');

    // Disabling Key 2 blocks replay of the Key 2 receipt; disabling both keys fails closed with 403
    await prisma.userAuthenticator.update({ where: { credentialId: credentialId2 }, data: { enabled: false } });
    await body(await submit(input, proofKey2), 403, 'BRAIN_YUBIKEY_FORBIDDEN');
    await body(await challenge(request('/approvals/challenge', input2)), 403, 'BRAIN_YUBIKEY_FORBIDDEN');
    expect(await tasks()).toHaveLength(1);
    expect(await receipts()).toHaveLength(1);
  });

  it('replays a legacy single-key L3 receipt after migrating config to credentials array', async () => {
    const input = await binding(merchant, 'legacy-to-multi-replay');
    const proof = assertion(await issue(input));
    const saved = await body(await submit(input, proof), 200);

    const key2Cose = encodeCose(foreignKeys.publicKey);
    const key2Fingerprint = createHash('sha256').update(key2Cose).digest('hex');
    const credentialId2 = Buffer.from('synthetic-phase3-migrated-backup').toString('base64url');
    await prisma.userAuthenticator.create({
      data: {
        id: 'synthetic-phase3-migrated-backup-auth',
        userId: owner.id,
        type: 'passkey',
        credentialId: credentialId2,
        credentialData: JSON.stringify({
          publicKey: key2Cose.toString('base64url'),
          counter: 0,
          deviceType: 'singleDevice',
          backedUp: false,
        }),
        enabled: true,
      },
    });
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
      enabled: true,
      environment: 'staging',
      clients: [{
        clientId,
        tokenSha256: sha256Hex(token),
        scopes: ['harness.brain.read', 'harness.brain.write.l2', 'harness.brain.write.l3'],
        expiresAt: '2031-05-07T12:00:00.000Z',
        allowedRegions: ['cn'],
        brainWrite: {
          inquiryIds: [inquiryId],
          orderIds: [merchantOrderId, anotherOrderId],
          approval: {
            ownerId: owner.id,
            origin: monitorOrigin,
            credentials: [
              { credentialId, publicKeySha256 },
              { credentialId: credentialId2, publicKeySha256: key2Fingerprint },
            ],
          },
        },
      }],
    }));

    expect(await body(await submit(input, proof), 200)).toEqual({ ...saved, idempotentReplay: true });
  });
});
