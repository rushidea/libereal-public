import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '@/lib/harness-tools/auth';
import { computeCustomerInvoiceEligibility, isMonthlyCreditTermsText } from '@/lib/harness-tools/brain-v2-read';
import type { FinanceWorkspace } from '@/lib/finance-workspace';
import { saveEncryptedInvoiceFile } from '@/lib/invoice-storage';
import { prisma } from '@/lib/prisma';
import { closeTestDb, getTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture, seedV2Order, seedV2Records, seedWrittenV2Offer, v2Request } from './harness-brain-v2-fixture';

const sessionState = {
  user: null as null | {
    id: string;
    email: string;
    name?: string | null;
    role: string;
    registrationStage?: 'email_verified' | 'formal';
    authLevel?: 'primary_verified' | 'mfa_verified';
    sessionId?: string | null;
  },
};

vi.mock('@/lib/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/session')>();
  return {
    ...actual,
    requireActiveSession: vi.fn(async () => {
      if (!sessionState.user) {
        const { NextResponse } = await import('next/server');
        return NextResponse.json({ error: '未登录' }, { status: 401 });
      }
      return sessionState.user;
    }),
  };
});

import { afterSaleAction } from '@/lib/after-sale-actions';
import { prepareSupplierQuoteReview, recordSupplierQuoteReply } from '@/lib/supplier-quote-review';
import { POST as approveChallengePOST } from '@/app/api/internal/harness/v2/approve-challenge/route';
import { POST as executePOST } from '@/app/api/internal/harness/v2/execute/route';
import { POST as uploadInvoicePOST } from '@/app/api/internal/harness/v2/invoices/[invoiceId]/upload/route';
import { GET as readOrderGET } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as readSuppliersGET } from '@/app/api/internal/harness/v2/read/suppliers/route';
import { GET as customerOrderGET } from '@/app/api/orders/[id]/route';
import { GET as customerInvoiceDownloadGET } from '@/app/api/orders/[id]/invoices/[invoiceId]/download/route';

function makeP256CoseAndKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x?: string; y?: string };
  const x = Buffer.from(jwk.x!, 'base64url');
  const y = Buffer.from(jwk.y!, 'base64url');
  if (x.length !== 32 || y.length !== 32) throw new Error('Expected 32-byte P-256 coordinates');
  const coseKey = Buffer.concat([
    Buffer.from('a5010203262001215820', 'hex'),
    x,
    Buffer.from('225820', 'hex'),
    y,
  ]);
  const publicKeySha256 = createHash('sha256').update(coseKey).digest('hex');
  return { coseKey, privateKey, publicKeySha256 };
}

const keyPair = makeP256CoseAndKeyPair();
const credentialId = Buffer.from('synthetic-yubikey-cred-v2').toString('base64url');
const rpOrigin = fixture.origin;
const rpId = new URL(rpOrigin).hostname;

function buildWebAuthnAssertion(options: {
  challengeId: string;
  challenge: string;
  counter: number;
  origin?: string;
  rpId?: string;
  credentialId?: string;
  privateKey?: typeof keyPair.privateKey;
}) {
  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: options.challenge,
      origin: options.origin ?? rpOrigin,
      crossOrigin: false,
    }),
    'utf8',
  );
  const rpHash = createHash('sha256').update(options.rpId ?? rpId, 'utf8').digest();
  const flags = Buffer.from([0x05]); // UP + UV, singleDevice, not backedUp
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(options.counter, 0);
  const authenticatorData = Buffer.concat([rpHash, flags, counterBuf]);
  const clientDataHash = createHash('sha256').update(clientDataJSON).digest();
  const signedBytes = Buffer.concat([authenticatorData, clientDataHash]);
  const signature = sign('sha256', signedBytes, {
    key: options.privateKey ?? keyPair.privateKey,
    dsaEncoding: 'der',
  });
  return {
    challengeId: options.challengeId,
    credentialId: options.credentialId ?? credentialId,
    clientDataJSON: clientDataJSON.toString('base64url'),
    authenticatorData: authenticatorData.toString('base64url'),
    signature: signature.toString('base64url'),
  };
}

function ensureUserAuthenticatorTables() {
  const db = getTestDb();
  for (const file of [
    'prisma/migrations/20260807100000_add_unified_authenticator_tables/migration.sql',
    'prisma/migrations/20260808090000_add_organization_rbac_tables/migration.sql',
    'prisma/migrations/20260809130000_add_member_permission_overrides/migration.sql',
  ]) {
    const sql = readFileSync(file, 'utf8')
      .replaceAll('CREATE TABLE "', 'CREATE TABLE IF NOT EXISTS "')
      .replaceAll('CREATE UNIQUE INDEX "', 'CREATE UNIQUE INDEX IF NOT EXISTS "')
      .replaceAll('CREATE INDEX "', 'CREATE INDEX IF NOT EXISTS "');
    db.exec(sql);
  }
}

function configureTier3V2(overrides?: {
  financeExecute?: boolean;
  afterSaleExecute?: boolean;
  afterSaleCaseIds?: string[];
  approvalOwnerId?: string;
  approvalCredentialId?: string;
  approvalPublicKeySha256?: string;
  orderIds?: string[];
  targets?: string[];
  allowedRegions?: Array<'cn' | 'intl'>;
}) {
  configureV2({ targets: overrides?.targets ?? [fixture.orderId, 'ORD-20261101-002', 'ORD-20261101-STOCK', 'ORD-20261101-MIXED'] });
  const raw = JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
  const execClient = raw.clients.find((c: { clientId: string }) => c.clientId === 'synthetic-brain-v2-execute');
  const readClient = raw.clients.find((c: { clientId: string }) => c.clientId === 'synthetic-brain-v2-read');
  if (overrides?.allowedRegions) {
    execClient.allowedRegions = overrides.allowedRegions;
    readClient.allowedRegions = overrides.allowedRegions;
  }
  execClient.brainV2 = {
    ...execClient.brainV2,
    inquiryIds: [fixture.inquiryId, 'INQ-SYNTHV2-2'],
    ...(overrides?.orderIds !== undefined ? { orderIds: overrides.orderIds } : {}),
    financeExecute: overrides?.financeExecute ?? true,
    afterSaleExecute: overrides?.afterSaleExecute ?? true,
    ...(overrides?.afterSaleCaseIds ? { afterSaleCaseIds: overrides.afterSaleCaseIds } : {}),
    approval: {
      ownerId: overrides?.approvalOwnerId ?? fixture.actor.id,
      credentialId: overrides?.approvalCredentialId ?? credentialId,
      publicKeySha256: overrides?.approvalPublicKeySha256 ?? keyPair.publicKeySha256,
      origin: rpOrigin,
    },
  };
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(raw));
}

async function parseJson(response: Response, expectedStatus?: number) {
  const payload = await response.json();
  if (expectedStatus !== undefined) {
    expect(response.status, JSON.stringify(payload)).toBe(expectedStatus);
  }
  return payload;
}

async function readV2Order(orderId = fixture.orderId) {
  return parseJson(
    await readOrderGET(v2Request(`read/orders/${orderId}`), { params: Promise.resolve({ id: orderId }) }),
    200,
  );
}

async function execV2(body: Record<string, unknown>, expectedStatus?: number) {
  const res = await executePOST(v2Request('execute', { credential: 'execute', body }));
  return parseJson(res, expectedStatus);
}

let authenticatorCounter = 0;

async function tier3WithYubiKey(body: Record<string, unknown>, expectedStatus = 200) {
  const chRes = await parseJson(
    await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body })),
    200,
  );
  authenticatorCounter += 1;
  const assertion = buildWebAuthnAssertion({
    challengeId: chRes.data.challengeId,
    challenge: chRes.data.challenge,
    counter: authenticatorCounter,
  });
  return execV2({ ...body, yubikeyAssertion: assertion }, expectedStatus);
}

function makeMinimalValidOfdBuffer(xmlBody = '<ofd:OFD xmlns:ofd="http://www.ofdspec.org/2016"><ofd:DocBody><ofd:DocInfo><ofd:DocID>TEST-OFD-01</ofd:DocID></ofd:DocInfo></ofd:DocBody></ofd:OFD>'): Buffer {
  const nameBuf = Buffer.from('OFD.xml', 'utf8');
  const dataBuf = Buffer.from(xmlBody, 'utf8');
  const crc = (() => {
    let c = 0xffffffff;
    for (const byte of dataBuf) {
      c ^= byte;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  })();
  const local = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(dataBuf.length, 18);
  local.writeUInt32LE(dataBuf.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(local, 30);
  dataBuf.copy(local, 30 + nameBuf.length);

  const central = Buffer.alloc(46 + nameBuf.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(dataBuf.length, 20);
  central.writeUInt32LE(dataBuf.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  nameBuf.copy(central, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, eocd]);
}

async function setupQuotedAndAcceptedOrder(options?: {
  deliveryRoute?: 'supplier_to_libereal' | 'supplier_to_customer';
  paymentMethod?: string;
  orderId?: string;
  skipAccept?: boolean;
}) {
  const orderId = options?.orderId ?? fixture.orderId;
  const written = await seedWrittenV2Offer();
  const iq = await readOrderInfoQuote();
  const quoteRes = await execV2({
    action: 'inquiry.publish_quote',
    inquiryId: fixture.inquiryId,
    idempotencyKey: `quote-${orderId}`,
    expectedVersion: iq.expectedVersion,
  }, 200);
  expect(quoteRes.data.status).toBe('sent');

  const quote = await prisma.quote.findFirstOrThrow({
    where: { inquiryId: fixture.inquiryId },
    orderBy: { version: 'desc' },
    include: { items: true },
  });
  const quoteItem = quote.items[0]!;
  await seedV2Order({
    id: quote.id,
    quoteItemId: quoteItem.id,
    unitPrice: quoteItem.unitPrice,
    pricingSnapshot: quoteItem.pricingSnapshot,
    leadTime: quoteItem.leadTime,
    metadata: quoteItem.metadata,
  }, orderId);
  if (options?.paymentMethod) {
    await prisma.order.update({ where: { id: orderId }, data: { paymentMethod: options.paymentMethod } });
  }
  const initialOrder = await readV2Order(orderId);
  if (!options?.skipAccept) {
    await execV2({
      action: 'order.accept',
      orderId,
      idempotencyKey: `accept-${orderId}`,
      expectedVersion: initialOrder.data.expectedVersion,
    }, 200);
  }

  return { orderId, written, orderAfterAccept: await readV2Order(orderId) };
}

async function readOrderInfoQuote() {
  const { GET: readInquiryGET } = await import('@/app/api/internal/harness/v2/read/inquiries/[id]/route');
  const payload = await parseJson(
    await readInquiryGET(v2Request(`read/inquiries/${fixture.inquiryId}`), {
      params: Promise.resolve({ id: fixture.inquiryId }),
    }),
    200,
  );
  return { expectedVersion: payload.data.expectedVersion as string };
}

let tmpInvoiceDir = '';

beforeEach(async () => {
  clearV2Database();
  ensureUserAuthenticatorTables();
  await prisma.userAuthenticator.deleteMany();
  await seedV2Records();
  authenticatorCounter = 0;
  await prisma.userAuthenticator.create({
    data: {
      id: 'synthetic-v2-yubikey-auth',
      userId: fixture.actor.id,
      type: 'passkey',
      credentialId,
      credentialData: JSON.stringify({
        publicKey: keyPair.coseKey.toString('base64url'),
        counter: 0,
        deviceType: 'singleDevice',
        backedUp: false,
        transports: ['usb'],
      }),
      enabled: true,
    },
  });
  tmpInvoiceDir = mkdtempSync(path.join(os.tmpdir(), 'libereal-invoice-test-'));
  vi.stubEnv('INVOICE_PRIVATE_STORAGE_DIR', tmpInvoiceDir);
  vi.stubEnv('INVOICE_ENCRYPTION_KEY', 'synthetic-test-invoice-aes-secret-32b');
  await prisma.creditAccount.upsert({
    where: { userId: fixture.customer.id },
    update: { baseLimit: 10000, usedAmount: 0, status: 'active', paymentTermDays: 30 },
    create: {
      userId: fixture.customer.id,
      baseLimit: 10000,
      status: 'active',
      paymentTermDays: 30,
    },
  });
  sessionState.user = null;
  configureTier3V2();
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (tmpInvoiceDir && existsSync(tmpInvoiceDir)) {
    rmSync(tmpInvoiceDir, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await prisma.$disconnect();
  closeTestDb();
});

describe('Harness Stage 1B-4A: Tier-3 YubiKey, Finance, Warehouse & After-Sale', () => {
  it('validates BrainV2Policy fields and cross-region boundaries in auth config', async () => {
    const { parseHarnessToolsConfigForTest } = await import('@/lib/harness-tools/auth').then(async (mod) => ({
      parseHarnessToolsConfigForTest: () => mod.loadHarnessToolsConfig(),
    }));
    expect(parseHarnessToolsConfigForTest()).not.toBeNull();

    // Rejects approval.ownerId !== actorId -> config fails validation -> loadHarnessToolsConfig() null & 503
    configureTier3V2({ approvalOwnerId: 'different-owner-id' });
    expect(parseHarnessToolsConfigForTest()).toBeNull();
    const badOwner = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'order.adjust_amount',
          orderId: fixture.orderId,
          op: 'create',
          type: 'discount',
          label: 'test',
          amountCents: -100,
          idempotencyKey: 'policy-bad-owner',
          expectedVersion: 'v1',
        },
      })),
      503,
    );
    expect(badOwner.code).toBe('BRAIN_V2_UNAVAILABLE');

    // Cross-region check: a client cannot cover both cn and intl when dynamic financeExecute/afterSaleExecute or afterSaleCaseIds allowlists are active
    const raw = JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
    const execClient = raw.clients.find((c: { clientId: string }) => c.clientId === 'synthetic-brain-v2-execute');
    execClient.allowedRegions = ['cn', 'intl'];
    execClient.brainV2 = {
      ...execClient.brainV2,
      financeExecute: true,
      afterSaleExecute: true,
      afterSaleCaseIds: ['case-cn-1'],
    };
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(raw));
    const { loadHarnessToolsConfig } = await import('@/lib/harness-tools/auth');
    expect(loadHarnessToolsConfig()).toBeNull();
  });

  it('enforces Tier-3 YubiKey step-up: preserves allowedCredentialIds, blocks missing/replayed/wrong-origin assertions, and supports cleanActionInput idempotency', async () => {
    await setupQuotedAndAcceptedOrder();
    const orderBefore = await readV2Order();

    // Missing yubikeyAssertion -> 403 TIER3_YUBIKEY_REQUIRED
    const noKeyPayload = {
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 20000,
      payerName: fixture.institution,
      accountTail4: '4321',
      bankTrace: 'TRACE-SYNTH-001',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-SLIP-001',
      sha256: sha256Hex('slip-001'),
      idempotencyKey: 'cash-post-tier3-1',
      expectedVersion: orderBefore.data.financeExpectedVersion,
    };
    const missingKey = await execV2(noKeyPayload, 403);
    expect(missingKey.code).toBe('TIER3_YUBIKEY_REQUIRED');

    // Challenge endpoint MUST preserve top-level allowedCredentialIds while redacting humanSummary
    const challengePayload = {
      ...noKeyPayload,
      description: 'Bearer super-secret-token-should-redact receipt',
    };
    const ch = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: challengePayload })),
      200,
    );
    expect(ch.tool).toBe('approve-challenge');
    expect(ch.data.allowedCredentialIds).toEqual([credentialId]);
    expect(ch.data.rpId).toBe(rpId);
    expect(ch.data.origin).toBe(rpOrigin);
    expect(ch.data.humanSummary.action).toBe('finance.record_cash_posting');
    expect(JSON.stringify(ch.data.humanSummary)).not.toContain('super-secret-token-should-redact');

    // Wrong origin signature fails
    const badOriginAssertion = buildWebAuthnAssertion({
      challengeId: ch.data.challengeId,
      challenge: ch.data.challenge,
      counter: 1,
      origin: 'https://evil.example.invalid',
    });
    const badOrigin = await execV2({ ...challengePayload, yubikeyAssertion: badOriginAssertion }, 403);
    expect(badOrigin.ok).toBe(false);

    // Valid signature succeeds, advances counter, logs AuditLog riskTier=3 + yubikeyAuthenticatorId
    const goodAssertion = buildWebAuthnAssertion({
      challengeId: ch.data.challengeId,
      challenge: ch.data.challenge,
      counter: 1,
    });
    const posted = await execV2({ ...challengePayload, yubikeyAssertion: goodAssertion }, 200);
    expect(posted.data.riskTier).toBe(3);
    expect(posted.data.status).toBe('posted');
    expect(posted.data.postingId).toBeTruthy();
    expect(posted.data.releasedCents).toBe(20000);
    expect(posted.data.remainingCents).toBe(0);

    const authRow = await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId } });
    expect(JSON.parse(authRow.credentialData!).counter).toBe(1);

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'harness.brain.v2.executed', targetId: fixture.orderId },
      orderBy: { createdAt: 'desc' },
    });
    const auditMeta = JSON.parse(audit.metadata!);
    expect(auditMeta.riskTier).toBe(3);
    expect(auditMeta.yubikeyAuthenticatorId).toBe(authRow.id);

    // Same idempotencyKey + cleanActionInput replays even with a different/consumed assertion
    const replay = await execV2({ ...challengePayload, yubikeyAssertion: goodAssertion }, 200);
    expect(replay.data.idempotentReplay).toBe(true);
    expect(replay.data.riskTier).toBe(3);
    expect(replay.data.postingId).toBe(posted.data.postingId);

    // Reusing the SAME single-use challenge on a NEW idempotencyKey fails!
    const reuseChallenge = await execV2({
      ...challengePayload,
      idempotencyKey: 'cash-post-tier3-reused-challenge',
      yubikeyAssertion: goodAssertion,
    }, 409);
    expect(reuseChallenge.code).toBe('BRAIN_V2_CHALLENGE_INVALID_OR_REPLAYED');
  });

  it('handles Stage 2A procurement: set_delivery_route keeps draft PO, confirm_and_pay validates acceptance boundary & supports coApprovedInSameTx, plus approve and standalone record_payment', async () => {
    const { orderAfterAccept } = await setupQuotedAndAcceptedOrder();

    // Post full customer cash first so prepay PO can be approved & paid
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-SYNTH-CASH-2A',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-2A',
      sha256: sha256Hex('bank-2a'),
      idempotencyKey: 'cash-2a-1',
      expectedVersion: orderAfterAccept.data.financeExpectedVersion,
    }, 200);

    const suppliers = await parseJson(await readSuppliersGET(v2Request('read/suppliers?brandId=' + fixture.brandId)), 200);
    const supplier = suppliers.data.contacts.rows.find((s: { id: string }) => s.id === fixture.contactId);
    const afterCash = await readV2Order();
    const itemLine = afterCash.data.lines.rows[0];
    const poTerms = {
      payee: fixture.company,
      paymentTerms: 'Prepay before dispatch',
      freightTerms: 'Included',
      settlementReference: 'SYNTH-SETTLEMENT-PROOF',
      settlementSha256: sha256Hex('settlement-proof-2a'),
      coordinationReference: 'SYNTH-COORDINATION-PROOF',
      leadTimeAssessment: 'within_agreement',
      deliveryRoute: 'supplier_to_libereal',
    };

    const createdPo = await execV2({
      action: 'purchase.create_order',
      orderId: fixture.orderId,
      orderItemId: itemLine.item.id,
      supplierContactId: fixture.contactId,
      supplierExpectedVersion: supplier.expectedVersion,
      channel: 'email',
      terms: poTerms,
      idempotencyKey: 'create-po-2a',
      expectedVersion: itemLine.expectedVersion,
    }, 200);
    const draftPoId = createdPo.data.purchaseOrderId as string;

    // set_delivery_route updates draft PO line in place without detaching, accepting line or workspace expectedVersion
    const afterCreate = await readV2Order();
    const routeActionVersion = afterCreate.data.availableActions.find((a: { action: string }) => a.action === 'purchase.set_delivery_route')?.expectedVersion;
    const switchedRoute = await execV2({
      action: 'purchase.set_delivery_route',
      orderId: fixture.orderId,
      orderItemId: itemLine.item.id,
      deliveryRoute: 'supplier_to_customer',
      idempotencyKey: 'set-route-1',
      expectedVersion: routeActionVersion,
    }, 200);
    expect(switchedRoute.data.purchaseOrderId).toBe(draftPoId);
    expect(switchedRoute.data.deliveryRoute).toBe('supplier_to_customer');

    // Switch back to supplier_to_libereal
    const afterSwitch1 = await readV2Order();
    await execV2({
      action: 'purchase.set_delivery_route',
      orderId: fixture.orderId,
      orderItemId: itemLine.item.id,
      deliveryRoute: 'supplier_to_libereal',
      idempotencyKey: 'set-route-2',
      expectedVersion: afterSwitch1.data.lines.rows[0].expectedVersion,
    }, 200);
    expect(afterSwitch1.data.payment.isPostDelivery).toBe(true);
    expect(afterSwitch1.data.procurement.purchaseOrders.rows[0].supplierName).toBe(fixture.company);
    expect(afterSwitch1.data.procurement.purchaseOrders.rows[0].isMonthlyCredit).toBe(false);

    // confirm_and_pay REJECTS bank transfer time earlier than customer order acceptance time
    const beforeAcceptanceIso = new Date(Date.now() - 86_400_000).toISOString();
    const afterSwitch2 = await readV2Order();
    const draftPo = afterSwitch2.data.procurement.purchaseOrders.rows[0];
    const rejectedEarlyPay = await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      purchaseOrderId: draftPoId,
      payment: {
        amountCents: 5000,
        payee: fixture.company,
        bankTrace: 'TRACE-TOO-EARLY',
        occurredAt: beforeAcceptanceIso,
        reference: 'PAY-TOO-EARLY',
        referenceSha256: sha256Hex('pay-too-early'),
      },
      idempotencyKey: 'confirm-pay-too-early',
      expectedVersion: draftPo.version,
    }, 409);
    expect(rejectedEarlyPay.code).toBe('BRAIN_V2_PURCHASE_REVIEW_REQUIRED');

    // confirm_and_pay SUCCEEDS with real occurredAt >= acceptance time (5ms after acceptance, before approve) via coApprovedInSameTx
    const orderRow = await prisma.order.findUniqueOrThrow({ where: { id: fixture.orderId }, select: { updatedAt: true } });
    const acceptanceHistory = await prisma.orderStatusHistory.findFirstOrThrow({
      where: { orderId: fixture.orderId, toStatus: 'confirmed' },
      orderBy: { createdAt: 'desc' },
    });
    const realBankOccurredAt = new Date(Math.max(acceptanceHistory.createdAt.getTime(), orderRow.updatedAt.getTime()) + 5).toISOString();

    const paidResult = await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      purchaseOrderId: draftPoId,
      payment: {
        amountCents: 5000,
        payee: fixture.company,
        bankTrace: 'TRACE-REAL-COAPPROVED',
        occurredAt: realBankOccurredAt,
        reference: 'PAY-COAPPROVED-001',
        referenceSha256: sha256Hex('pay-coapproved-001'),
        accountTail4: '9088',
      },
      idempotencyKey: 'confirm-pay-real',
      expectedVersion: draftPo.version,
    }, 200);
    expect(paidResult.data.riskTier).toBe(3);
    expect(paidResult.data.status).toBe('approved');
    expect(paidResult.data.purchaseOrderId).toBe(draftPoId);
    expect(paidResult.data.paidCents).toBe(5000);
    expect(paidResult.data.totalCents).toBe(5000);

    // Idempotent replay of purchase.confirm_and_pay returns cached receipt without creating duplicate PO or payment
    const paidReplay = await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      purchaseOrderId: draftPoId,
      payment: {
        amountCents: 5000,
        payee: fixture.company,
        bankTrace: 'TRACE-REAL-COAPPROVED',
        occurredAt: realBankOccurredAt,
        reference: 'PAY-COAPPROVED-001',
        referenceSha256: sha256Hex('pay-coapproved-001'),
        accountTail4: '9088',
      },
      idempotencyKey: 'confirm-pay-real',
      expectedVersion: draftPo.version,
    }, 200);
    expect(paidReplay.data.idempotentReplay).toBe(true);
    expect(paidReplay.data.purchaseOrderId).toBe(draftPoId);
    expect(await prisma.purchaseOrder.count({ where: { orderId: fixture.orderId } })).toBe(1);

    // Separate inquiry + quote + order test for standalone `purchase.approve` + `purchase.record_payment`
    const inquiry2Id = 'INQ-SYNTHV2-2';
    const inquiry2ItemId = 'synthetic-inquiry-line-v2-2';
    const order2Id = 'ORD-20261101-002';
    const order2ItemId = 'synthetic-order-line-v2-2';
    await prisma.inquiry.create({
      data: {
        id: inquiry2Id,
        userId: fixture.customer.id,
        email: fixture.customer.email,
        name: fixture.customer.name,
        phone: '010-5550123',
        institution: fixture.institution,
        department: fixture.group,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        notes: 'Second inquiry for standalone PO approve test',
        subtotal: 200,
        inquiryItems: {
          create: {
            id: inquiry2ItemId,
            position: 0,
            productId: fixture.productId,
            catalogNumber: fixture.catalogNumber,
            name: fixture.product,
            quantity: 2,
            unitPrice: 100,
            lineTotal: 200,
            available: true,
            metadata: JSON.stringify({ brand: fixture.brand }),
          },
        },
      },
    });
    await prisma.$transaction(async (tx) => {
      const prepared = await prepareSupplierQuoteReview(tx, {
        inquiryId: inquiry2Id,
        inquiryItemId: inquiry2ItemId,
        actor: fixture.actor,
      });
      await recordSupplierQuoteReply(tx, {
        inquiryId: inquiry2Id,
        reviewId: prepared.reviewId,
        requestHash: prepared.requestHash,
        actor: fixture.actor,
        reply: {
          supplier: fixture.company,
          channel: 'email',
          reference: 'SYNTH-WRITTEN-OFFER-2',
          supplierUnitPrice: 25,
          customerUnitPrice: prepared.scope.customerPricing.finalPrice,
          currency: 'CNY',
          taxBasis: 'included',
          leadTime: 'Three days',
          validUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          conditions: 'Synthetic second supplier offer',
          customerConditions: 'Synthetic agreed packaging 2',
        },
      });
    });
    const { GET: readInquiryGET } = await import('@/app/api/internal/harness/v2/read/inquiries/[id]/route');
    const iq2 = await parseJson(
      await readInquiryGET(v2Request(`read/inquiries/${inquiry2Id}`), { params: Promise.resolve({ id: inquiry2Id }) }),
      200,
    );
    await execV2({
      action: 'inquiry.publish_quote',
      inquiryId: inquiry2Id,
      idempotencyKey: 'quote-order-2',
      expectedVersion: iq2.data.expectedVersion,
    }, 200);
    const quote2 = await prisma.quote.findFirstOrThrow({
      where: { inquiryId: inquiry2Id },
      orderBy: { version: 'desc' },
      include: { items: true },
    });
    const q2Item = quote2.items[0]!;
    await prisma.order.create({
      data: {
        id: order2Id,
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'pending',
        paymentMethod: 'bank_transfer',
        subtotal: q2Item.unitPrice * 2,
        total: q2Item.unitPrice * 2,
        inquiryId: inquiry2Id,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        addressSnapshot: { create: { name: fixture.customer.name, phone: '010-5550123', address: 'Bldg B', institution: fixture.institution } },
        orderItems: {
          create: {
            id: order2ItemId,
            position: 0,
            productId: fixture.productId,
            catalogNumber: fixture.catalogNumber,
            name: fixture.product,
            brand: fixture.brand,
            unitPrice: q2Item.unitPrice,
            quantity: 2,
            pricingSnapshot: q2Item.pricingSnapshot,
            leadTime: q2Item.leadTime,
            metadata: q2Item.metadata,
          },
        },
      },
    });
    await prisma.quote.update({
      where: { id: quote2.id },
      data: {
        status: 'accepted',
        acceptedAt: new Date(),
        confirmations: {
          create: {
            action: 'accept',
            userId: fixture.customer.id,
            email: fixture.customer.email,
            details: JSON.stringify({ orderId: order2Id, items: [{ quoteItemId: q2Item.id, orderedQuantity: 2 }] }),
          },
        },
      },
    });
    const o2Read = await readV2Order(order2Id);
    // Verify supplierExpectedVersion on no-PO purchase.approve / confirm_and_pay line overrides is validated (409 on stale)
    await execV2({
      action: 'order.accept',
      orderId: order2Id,
      idempotencyKey: 'accept-order-2',
      expectedVersion: o2Read.data.expectedVersion,
    }, 200);
    const o2Accepted = await readV2Order(order2Id);
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: order2Id,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-CASH-ORD2',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-ORD2',
      sha256: sha256Hex('bank-ord2'),
      idempotencyKey: 'cash-ord2',
      expectedVersion: o2Accepted.data.financeExpectedVersion,
    }, 200);
    const o2Funded = await readV2Order(order2Id);
    const staleSupRes = await tier3WithYubiKey({
      action: 'purchase.approve',
      orderId: order2Id,
      lines: [{
        orderItemId: order2ItemId,
        deliveryRoute: 'supplier_to_libereal',
        supplierContactId: fixture.contactId,
        supplierExpectedVersion: '0000000000000000000000000000000000000000000000000000000000000000',
        channel: 'email',
        terms: { ...poTerms, paymentTerms: '不支持月结，须全额预付' },
      }],
      idempotencyKey: 'approve-stale-sup-ord2',
      expectedVersion: o2Funded.data.availableActions.find((a: { action: string }) => a.action === 'purchase.approve').expectedVersion,
    }, 409);
    expect(staleSupRes.code).toBe('BRAIN_V2_VERSION_CONFLICT');
    await execV2({
      action: 'purchase.create_order',
      orderId: order2Id,
      orderItemId: order2ItemId,
      supplierContactId: fixture.contactId,
      supplierExpectedVersion: supplier.expectedVersion,
      channel: 'email',
      terms: { ...poTerms, paymentTerms: '月结30天，签收后付款' },
      idempotencyKey: 'create-po-ord2',
      expectedVersion: o2Funded.data.lines.rows[0].expectedVersion,
    }, 200);
    const o2WithPo = await readV2Order(order2Id);
    const o2Po = o2WithPo.data.procurement.purchaseOrders.rows[0];
    const approved2 = await tier3WithYubiKey({
      action: 'purchase.approve',
      orderId: order2Id,
      purchaseOrderId: o2Po.id,
      idempotencyKey: 'approve-po-ord2',
      expectedVersion: o2Po.version,
    }, 200);
    expect(approved2.data.status).toBe('approved');
    expect(approved2.data.paidCents).toBe(0);

    // Register supplier confirmation on approved PO, then pay standalone
    const o2ApprovedRead = await readV2Order(order2Id);
    await execV2({
      action: 'purchase.register_order',
      orderId: order2Id,
      purchaseOrderId: o2Po.id,
      reference: 'SUP-ORD2-CONF',
      referenceSha256: sha256Hex('sup-ord2-conf'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'register-po-ord2',
      expectedVersion: o2ApprovedRead.data.procurement.purchaseOrders.rows[0].version,
    }, 200);
    const o2Registered = await readV2Order(order2Id);
    const standalonePay = await tier3WithYubiKey({
      action: 'purchase.record_payment',
      orderId: order2Id,
      purchaseOrderId: o2Po.id,
      payment: {
        amountCents: 5000,
        payee: fixture.company,
        bankTrace: 'TRACE-STANDALONE-PAY',
        occurredAt: new Date().toISOString(),
        reference: 'PAY-STANDALONE',
        referenceSha256: sha256Hex('pay-standalone'),
      },
      idempotencyKey: 'standalone-pay-ord2',
      expectedVersion: o2Registered.data.procurement.purchaseOrders.rows[0].version,
    }, 200);
    expect(standalonePay.data.status).toBe('paid');
    expect(standalonePay.data.paidCents).toBe(5000);
  });

  it('executes Stage 3A warehouse inbound receipt, dual-pool dispatch (forwardedLines + stockLines), and supplier 3-way invoice reconciliation', async () => {
    const { orderAfterAccept } = await setupQuotedAndAcceptedOrder();
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-3A-CASH',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-3A',
      sha256: sha256Hex('bank-3a'),
      idempotencyKey: 'cash-3a',
      expectedVersion: orderAfterAccept.data.financeExpectedVersion,
    }, 200);

    const suppliers = await parseJson(await readSuppliersGET(v2Request('read/suppliers?brandId=' + fixture.brandId)), 200);
    const supplier = suppliers.data.contacts.rows.find((s: { id: string }) => s.id === fixture.contactId);
    const afterCash = await readV2Order();
    const createdPo = await execV2({
      action: 'purchase.create_order',
      orderId: fixture.orderId,
      orderItemId: fixture.orderItemId,
      supplierContactId: fixture.contactId,
      supplierExpectedVersion: supplier.expectedVersion,
      channel: 'email',
      terms: {
        payee: fixture.company,
        paymentTerms: 'Prepay before dispatch',
        freightTerms: 'Included',
        settlementReference: 'SYNTH-SETTLEMENT-PROOF',
        settlementSha256: sha256Hex('settlement-proof-3a'),
        coordinationReference: 'SYNTH-COORDINATION-PROOF',
        leadTimeAssessment: 'within_agreement',
        deliveryRoute: 'supplier_to_libereal',
      },
      idempotencyKey: 'create-po-3a',
      expectedVersion: afterCash.data.lines.rows[0].expectedVersion,
    }, 200);
    const poId = createdPo.data.purchaseOrderId as string;

    await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      purchaseOrderId: poId,
      payment: {
        amountCents: 5000,
        payee: fixture.company,
        bankTrace: 'TRACE-3A-PAY',
        occurredAt: new Date().toISOString(),
        reference: 'PAY-3A',
        referenceSha256: sha256Hex('pay-3a'),
      },
      idempotencyKey: 'confirm-pay-3a',
      expectedVersion: (await readV2Order()).data.procurement.purchaseOrders.rows[0].version,
    }, 200);

    await execV2({
      action: 'purchase.register_order',
      orderId: fixture.orderId,
      purchaseOrderId: poId,
      reference: 'SUP-3A-REG',
      referenceSha256: sha256Hex('sup-3a-reg'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'register-po-3a',
      expectedVersion: (await readV2Order()).data.procurement.purchaseOrders.rows[0].version,
    }, 200);

    // Supplier dispatches to Libereal warehouse
    const beforeSupDispatch = await readV2Order();
    const recordDispatchAction = beforeSupDispatch.data.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch');
    const supDispatch = await execV2({
      action: 'fulfillment.record_dispatch',
      orderId: fixture.orderId,
      route: 'supplier_to_libereal',
      lines: [{ purchaseOrderId: poId, orderItemId: fixture.orderItemId, quantity: 2 }],
      carrier: 'SF Express',
      trackingNumber: 'SF-INBOUND-3A-01',
      occurredAt: new Date().toISOString(),
      reference: 'WAYBILL-IN-3A',
      sha256: sha256Hex('waybill-in-3a'),
      idempotencyKey: 'sup-dispatch-3a',
      expectedVersion: recordDispatchAction.expectedVersion,
    }, 200);
    expect(supDispatch.data.parcelId).toBeTruthy();

    // Confirm inbound receipt at Libereal warehouse
    const afterSupDispatch = await readV2Order();
    const parcel = afterSupDispatch.data.fulfillment.parcels.rows[0];
    const parcelLine = afterSupDispatch.data.fulfillment.parcelLines.rows.find((pl: { parcelId: string }) => pl.parcelId === parcel.id);
    const inbound = await execV2({
      action: 'fulfillment.confirm_inbound_receipt',
      orderId: fixture.orderId,
      parcelId: parcel.id,
      lines: [{
        parcelLineId: parcelLine.id,
        quantity: 2,
        batchNumber: 'BATCH-SYNTH-3A',
        productId: fixture.productId,
        identityReference: 'COA-SYNTH-3A',
        identitySha256: sha256Hex('coa-3a'),
      }],
      occurredAt: new Date().toISOString(),
      reference: 'WH-RECEIPT-3A',
      sha256: sha256Hex('wh-receipt-3a'),
      idempotencyKey: 'inbound-3a',
      expectedVersion: afterSupDispatch.data.fulfillmentWarehouseVersion,
    }, 200);
    expect(inbound.data.status).toBe('received');
    expect(inbound.data.parcelId).toBe(parcel.id);

    // Partial supplier invoice (1000 / 5000) MUST NOT mark reconciled=true; full remainder makes it reconciled=true
    const beforeSupInv = await readV2Order();
    const receiptRow = beforeSupInv.data.fulfillment.receipts.rows[0];
    expect(receiptRow.availableQuantity).toBe(2);
    expect(beforeSupInv.data.finance.purchases[0]?.pendingInvoiceCents).toBe(5000);

    const supInvPartial = await execV2({
      action: 'finance.record_supplier_invoice',
      orderId: fixture.orderId,
      purchaseOrderId: poId,
      number: 'SUP-INV-3A-PARTIAL',
      issuer: fixture.company,
      recipient: 'Libereal Lab Supplies',
      grossCents: 1000,
      amountCents: 1000,
      issuedAt: new Date().toISOString(),
      reference: 'SUP-INV-REF-3A-P1',
      sha256: sha256Hex('sup-inv-3a-p1'),
      idempotencyKey: 'sup-inv-3a-p1',
      expectedVersion: beforeSupInv.data.financeExpectedVersion,
    }, 200);
    expect(supInvPartial.data.status).toBe('recorded');
    expect(supInvPartial.data.reconciled).toBe(false);

    const afterPartialInv = await readV2Order();
    expect(afterPartialInv.data.finance.purchases[0]?.pendingInvoiceCents).toBe(4000);
    expect(afterPartialInv.data.finance.invoiceAllocations.rows[0]?.side).toBe('supplier');

    const supInv = await execV2({
      action: 'finance.record_supplier_invoice',
      orderId: fixture.orderId,
      purchaseOrderId: poId,
      number: 'SUP-INV-3A-001',
      issuer: fixture.company,
      recipient: 'Libereal Lab Supplies',
      grossCents: 4000,
      amountCents: 4000,
      issuedAt: new Date().toISOString(),
      reference: 'SUP-INV-REF-3A',
      sha256: sha256Hex('sup-inv-3a'),
      idempotencyKey: 'sup-inv-3a',
      expectedVersion: afterPartialInv.data.financeExpectedVersion,
    }, 200);
    expect(supInv.data.status).toBe('recorded');
    expect(supInv.data.reconciled).toBe(true);

    // Dispatch from warehouse via forwardedLines
    const dispatchWh = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: fixture.orderId,
      forwardedLines: [{
        purchaseOrderId: poId,
        orderItemId: fixture.orderItemId,
        sourceReceiptId: receiptRow.id,
        quantity: 2,
      }],
      carrier: 'SF Express',
      trackingNumber: 'SF-OUTBOUND-3A-01',
      occurredAt: new Date().toISOString(),
      reference: 'OUTBOUND-REF-3A',
      sha256: sha256Hex('outbound-3a'),
      idempotencyKey: 'wh-dispatch-forwarded-3a',
      expectedVersion: beforeSupInv.data.fulfillmentWarehouseVersion,
    }, 200);
    expect(dispatchWh.data.status).toBe('dispatched');
    expect(dispatchWh.data.shipmentId).toBeTruthy();

    const afterFwd = await prisma.order.findUniqueOrThrow({ where: { id: fixture.orderId }, include: { orderItems: true } });
    expect(afterFwd.status).toBe('shipped');
    expect(afterFwd.orderItems[0]?.shippedQty).toBe(2);

    // Stock pool dispatch (`stockLines`) on an order backed by in-stock InventoryBatch
    const stockBrand = await prisma.brand.create({ data: { id: 'synthetic-stock-brand-3a', name: 'Synthetic Stock Brand' } });
    const stockProduct = await prisma.product.create({
      data: {
        id: 'synthetic-stock-product-3a',
        brandRecordId: stockBrand.id,
        brand: stockBrand.name,
        catalogNumber: 'SYNTH-STOCK-3A',
        name: 'Synthetic In-Stock Reagent',
        category: 'Synthetic materials',
        price: 100,
        originalPrice: 100,
        costPrice: 25,
        stockQuantity: 10,
      },
    });
    const stockAccount = await prisma.inventoryAccount.create({
      data: {
        productId: stockProduct.id,
        stockMode: 'own_only',
        supplierStatus: 'out_of_stock',
        actualQuantity: 10,
        availableQuantity: 10,
        reservedQuantity: 0,
      },
    });
    const batch = await prisma.inventoryBatch.create({
      data: {
        inventoryAccountId: stockAccount.id,
        batchNumber: 'STOCK-BATCH-3A',
        quantity: 10,
        reservedQuantity: 0,
      },
    });
    const stockOrderId = 'ORD-20261101-STOCK';
    const stockItemId = 'synthetic-stock-item-3a';
    await prisma.order.create({
      data: {
        id: stockOrderId,
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'pending',
        paymentMethod: 'bank_transfer',
        subtotal: 200,
        total: 200,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        addressSnapshot: { create: { name: fixture.customer.name, phone: '010-5550123', address: 'Lab C', institution: fixture.institution } },
        orderItems: {
          create: {
            id: stockItemId,
            position: 0,
            productId: stockProduct.id,
            catalogNumber: stockProduct.catalogNumber,
            name: stockProduct.name,
            brand: stockBrand.name,
            unitPrice: 100,
            quantity: 2,
          },
        },
      },
    });
    await execV2({
      action: 'order.accept',
      orderId: stockOrderId,
      idempotencyKey: 'accept-stock-3a',
      expectedVersion: (await readV2Order(stockOrderId)).data.expectedVersion,
    }, 200);
    const stockAccepted = await readV2Order(stockOrderId);
    const stockOccurredAt = new Date().toISOString();
    const stockDispatch = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: stockOrderId,
      stockLines: [{ orderItemId: stockItemId, quantity: 2, batchId: batch.id }],
      carrier: 'JD Logistics',
      trackingNumber: 'JD-STOCK-3A-01',
      occurredAt: stockOccurredAt,
      reference: 'OUTBOUND-STOCK-3A',
      sha256: sha256Hex('outbound-stock-3a'),
      idempotencyKey: 'wh-dispatch-stock-3a',
      expectedVersion: stockAccepted.data.fulfillmentWarehouseVersion,
    }, 200);
    expect(stockDispatch.data.status).toBe('dispatched');
    expect(typeof stockDispatch.data.stockShipmentId).toBe('string');
    const persistedStockShipment = await prisma.shipment.findUnique({ where: { id: stockDispatch.data.stockShipmentId } });
    expect(persistedStockShipment?.trackingNumber).toBe('JD-STOCK-3A-01');
    const stockReplay = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: stockOrderId,
      stockLines: [{ orderItemId: stockItemId, quantity: 2, batchId: batch.id }],
      carrier: 'JD Logistics',
      trackingNumber: 'JD-STOCK-3A-01',
      occurredAt: stockOccurredAt,
      reference: 'OUTBOUND-STOCK-3A',
      sha256: sha256Hex('outbound-stock-3a'),
      idempotencyKey: 'wh-dispatch-stock-3a',
      expectedVersion: stockAccepted.data.fulfillmentWarehouseVersion,
    }, 200);
    expect(stockReplay.data.idempotentReplay).toBe(true);
    expect(stockReplay.data.stockShipmentId).toBe(stockDispatch.data.stockShipmentId);
    const stockOrderAfter = await prisma.order.findUniqueOrThrow({ where: { id: stockOrderId }, include: { orderItems: true } });
    expect(stockOrderAfter.status).toBe('shipped');
    expect(stockOrderAfter.orderItems[0]?.shippedQty).toBe(2);
    const updatedBatch = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(updatedBatch.quantity).toBe(8);
  });

  it('handles Stage 4A encrypted customer invoice upload/download (PDF+OFD), deferred notification until upload, customer 403/404 guards, after-sale workflow, and pre-acceptance order.adjust_amount', async () => {
    const stockAcc = await prisma.inventoryAccount.create({
      data: {
        productId: fixture.productId,
        stockMode: 'own_only',
        supplierStatus: 'out_of_stock',
        actualQuantity: 5,
        availableQuantity: 5,
        reservedQuantity: 0,
      },
    });
    await prisma.inventoryBatch.create({
      data: { inventoryAccountId: stockAcc.id, batchNumber: 'BATCH-LOCK-4A', quantity: 5, reservedQuantity: 0 },
    });
    const { orderAfterAccept: orderPending } = await setupQuotedAndAcceptedOrder({ skipAccept: true });
    const orgRole = await prisma.organizationRole.create({
      data: {
        organizationId: fixture.organizationId,
        key: 'records_reader',
        name: 'Records Reader',
        permissions: JSON.stringify(['organization.records.read']),
      },
    });
    await prisma.organizationMember.create({
      data: {
        userId: fixture.customer.id,
        organizationId: fixture.organizationId,
        status: 'active',
        roleAssignments: { create: { roleId: orgRole.id } },
      },
    });

    // Pending-stage Tier-3 order.adjust_amount create & delete (BEFORE order.accept)
    const adjCreated = await tier3WithYubiKey({
      action: 'order.adjust_amount',
      orderId: fixture.orderId,
      op: 'create',
      type: 'discount',
      label: '实验耗材特批减免',
      amountCents: -1000,
      reason: 'Tier-3 pending adjustment',
      idempotencyKey: 'adjust-create-1',
      expectedVersion: orderPending.data.expectedVersion,
    }, 200);
    expect(adjCreated.data.riskTier).toBe(3);
    expect(adjCreated.data.status).toBe('adjusted');
    expect(adjCreated.data.totalCents).toBe(19000);
    expect(adjCreated.data.adjustmentId).toBeTruthy();

    const afterAdjCreate = await readV2Order();
    const adjDeleted = await tier3WithYubiKey({
      action: 'order.adjust_amount',
      orderId: fixture.orderId,
      op: 'delete',
      adjustmentId: adjCreated.data.adjustmentId,
      reason: 'Revert synthetic discount',
      idempotencyKey: 'adjust-delete-1',
      expectedVersion: afterAdjCreate.data.expectedVersion,
    }, 200);
    expect(adjDeleted.data.totalCents).toBe(20000);

    // Accept order, then verify order.adjust_amount is LOCKED (409) after acceptance
    const preAcceptRead = await readV2Order();
    await execV2({
      action: 'order.accept',
      orderId: fixture.orderId,
      idempotencyKey: `accept-after-adj-${fixture.orderId}`,
      expectedVersion: preAcceptRead.data.expectedVersion,
    }, 200);
    const orderAfterAccept = await readV2Order();
    const adjAfterAccept = await tier3WithYubiKey({
      action: 'order.adjust_amount',
      orderId: fixture.orderId,
      op: 'create',
      type: 'discount',
      label: 'Accepted order cannot adjust',
      amountCents: -500,
      idempotencyKey: 'adjust-after-accept-blocked',
      expectedVersion: orderAfterAccept.data.expectedVersion,
    }, 409);
    expect(adjAfterAccept.code).toBe('BRAIN_V2_ORDER_LOCKED');

    // Post customer cash + record customer invoice (Tier-3 YubiKey)
    const beforeCash = await readV2Order();
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-4A-CASH',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-4A',
      sha256: sha256Hex('bank-4a'),
      idempotencyKey: 'cash-4a',
      expectedVersion: beforeCash.data.financeExpectedVersion,
    }, 200);

    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');
    const pdfSha256 = createHash('sha256').update(pdfBytes).digest('hex');

    // Default invoicing condition is `delivered` -> blocked before delivery confirmation
    const blockedBeforeCond = await readV2Order();
    expect(blockedBeforeCond.data.finance.customerRemainingInvoiceableCents).toBe(0);
    expect(blockedBeforeCond.data.finance.customerInvoiceCondition).toMatchObject({
      source: 'default',
      effectiveTrigger: 'delivered',
      satisfied: false,
    });
    const blockedInv = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: 'CUST-INV-2026-BLOCKED',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 15000,
      amountCents: 15000,
      issuedAt: new Date().toISOString(),
      reference: 'CUST-INV-REF-BLOCKED',
      sha256: pdfSha256,
      idempotencyKey: 'cust-inv-4a-blocked',
      expectedVersion: blockedBeforeCond.data.financeExpectedVersion,
    }, 409);
    expect(blockedInv.code).toBe('BRAIN_V2_INVOICE_AMOUNT_EXCEEDS_ORDER');

    // Explicitly switch synced invoice condition to `paid` (customer already paid in full)
    const condRes = await execV2({
      action: 'finance.set_customer_invoice_condition',
      orderId: fixture.orderId,
      trigger: 'paid',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      reason: '客户已付全款申请提前开票',
      idempotencyKey: 'cond-paid-4a',
      expectedVersion: blockedBeforeCond.data.financeExpectedVersion,
    }, 200);
    expect(condRes.data).toMatchObject({
      action: 'finance.set_customer_invoice_condition',
      orderId: fixture.orderId,
      trigger: 'paid',
      status: 'updated',
    });

    const beforeCustInv = await readV2Order();
    expect(beforeCustInv.data.finance.customerRemainingInvoiceableCents).toBe(20000);
    expect(beforeCustInv.data.finance.customerInvoiceCondition).toMatchObject({
      source: 'plan',
      effectiveTrigger: 'paid',
      satisfied: true,
    });
    const custInv = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: 'CUST-INV-2026-0001',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 15000,
      amountCents: 15000,
      issuedAt: new Date().toISOString(),
      reference: 'CUST-INV-REF-1',
      sha256: pdfSha256,
      idempotencyKey: 'cust-inv-4a',
      expectedVersion: beforeCustInv.data.financeExpectedVersion,
    }, 200);
    expect(custInv.data.status).toBe('recorded');
    expect(custInv.data.riskTier).toBe(3);
    const invoiceId = custInv.data.invoiceId as string;
    // Notification MUST be deferred until the encrypted file is uploaded
    expect(await prisma.notification.count({ where: { type: 'invoice_issued' } })).toBe(0);

    // Upload validation: dangerous PDF script rejected, wrong hash -> 409, valid PDF -> 200 encrypted
    const jsPdf = Buffer.from('%PDF-1.7\n/JavaScript (app.alert(1))\n%%EOF', 'utf8');
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${invoiceId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: jsPdf.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId }) },
      ),
      400,
    );

    const wrongHash = await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${invoiceId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: Buffer.from('%PDF-1.4\ndiff\n%%EOF\n', 'utf8').toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId }) },
      ),
      409,
    );
    expect(wrongHash.code).toBe('BRAIN_V2_INVOICE_HASH_MISMATCH');

    const uploaded = await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${invoiceId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: pdfBytes.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId }) },
      ),
      200,
    );
    expect(uploaded.tool).toBe('upload-invoice');
    expect(uploaded.data.stored).toBe(true);
    expect(uploaded.data.sha256).toBe(pdfSha256);
    expect(await prisma.notification.count({ where: { type: 'invoice_issued' } })).toBe(1);

    // Idempotent re-upload returns alreadyStored=true and does NOT create duplicate notification or audit logs
    const reuploaded = await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${invoiceId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: pdfBytes.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId }) },
      ),
      200,
    );
    expect(reuploaded.data.alreadyStored).toBe(true);
    expect(await prisma.notification.count({ where: { type: 'invoice_issued' } })).toBe(1);
    expect(await prisma.auditLog.count({
      where: { action: 'harness.brain.v2.invoice_uploaded', targetId: invoiceId },
    })).toBe(1);

    // Verify encrypted bytes on disk are ciphertext (not plaintext PDF magic)
    const encFile = path.join(tmpInvoiceDir, `${pdfSha256}.pdf.enc`);
    expect(existsSync(encFile)).toBe(true);
    const diskBytes = readFileSync(encFile);
    expect(diskBytes.subarray(0, 5).toString('utf8')).not.toBe('%PDF-');

    // Authorized personal customer sees invoice in GET /api/orders/[id] & downloads exact plaintext PDF
    sessionState.user = {
      id: fixture.customer.id,
      email: fixture.customer.email,
      role: 'user',
      registrationStage: 'formal',
      sessionId: 'sess-cust-1',
    };
    const detail = await parseJson(
      await customerOrderGET(
        new NextRequest(`http://localhost/api/orders/${fixture.orderId}`),
        { params: Promise.resolve({ id: fixture.orderId }) },
      ),
      200,
    );
    expect(detail.customerInvoices).toHaveLength(1);
    expect(detail.customerInvoices[0]).toMatchObject({
      id: invoiceId,
      number: 'CUST-INV-2026-0001',
      amountCents: 15000,
      downloadable: true,
      ext: 'pdf',
    });

    const downloadRes = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${invoiceId}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId }) },
    );
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get('content-type')).toBe('application/pdf');
    expect(downloadRes.headers.get('content-disposition')).toContain('attachment;');
    expect(downloadRes.headers.get('cache-control')).toBe('private, no-store');
    expect(downloadRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await downloadRes.arrayBuffer())).toEqual(pdfBytes);

    // Other customer receives 403; wrong invoiceId returns 404
    sessionState.user = {
      id: 'unrelated-user-id',
      email: 'other@example.invalid',
      role: 'user',
      registrationStage: 'formal',
      sessionId: 'sess-other-1',
    };
    const forbidden = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${invoiceId}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId }) },
    );
    expect(forbidden.status).toBe(403);

    sessionState.user = {
      id: fixture.customer.id,
      email: fixture.customer.email,
      role: 'user',
      registrationStage: 'formal',
      sessionId: 'sess-cust-1',
    };
    const missing = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/nonexistent-inv/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId: 'nonexistent-inv' }) },
    );
    expect(missing.status).toBe(404);

    // Also test OFD encrypted invoice upload (structural EOCD + OFD.xml check) & customer download
    const fakeOfd = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('not-a-valid-ofd-archive')]);
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${invoiceId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: fakeOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId }) },
      ),
      400,
    );
    const ofdBytes = makeMinimalValidOfdBuffer();
    const ofdSha256 = createHash('sha256').update(ofdBytes).digest('hex');
    const beforeOfdInv = await readV2Order();
    const custOfd = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: 'CUST-INV-2026-0002-OFD',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 5000,
      amountCents: 5000,
      issuedAt: new Date().toISOString(),
      reference: 'CUST-INV-REF-OFD',
      sha256: ofdSha256,
      idempotencyKey: 'cust-inv-4a-ofd',
      expectedVersion: beforeOfdInv.data.financeExpectedVersion,
    }, 200);
    const ofdId = custOfd.data.invoiceId as string;
    const uploadedOfd = await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${ofdId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: ofdBytes.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: ofdId }) },
      ),
      200,
    );
    expect(uploadedOfd.data.ext).toBe('ofd');
    const ofdDownload = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${ofdId}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId: ofdId }) },
    );
    expect(ofdDownload.status).toBe(200);
    expect(ofdDownload.headers.get('content-type')).toBe('application/ofd');
    expect(Buffer.from(await ofdDownload.arrayBuffer())).toEqual(ofdBytes);

    // Dispatch 1 unit from stock first, check duplicate business evidence -> 409, then ship second unit
    const beforeShip = await readV2Order();
    await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: fixture.orderId,
      stockLines: [{ orderItemId: fixture.orderItemId, quantity: 1 }],
      carrier: 'SF Express',
      trackingNumber: 'SF-4A-SHIP-1',
      occurredAt: new Date().toISOString(),
      reference: 'SHIP-4A',
      sha256: sha256Hex('ship-4a'),
      idempotencyKey: 'ship-4a',
      expectedVersion: beforeShip.data.fulfillmentWarehouseVersion,
    }, 200);

    const afterFirstStockShip = await readV2Order();
    const dupStockRes = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: fixture.orderId,
      stockLines: [{ orderItemId: fixture.orderItemId, quantity: 1 }],
      carrier: 'JD Express',
      trackingNumber: 'JD-CONFLICT-4A',
      occurredAt: new Date().toISOString(),
      reference: 'SHIP-4A-DUP',
      sha256: sha256Hex('ship-4a'),
      idempotencyKey: 'ship-4a-conflict-evidence',
      expectedVersion: afterFirstStockShip.data.fulfillmentWarehouseVersion,
    }, 409);
    expect(dupStockRes.code).toBe('BRAIN_V2_DUPLICATE_DISPATCH_EVIDENCE');

    await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: fixture.orderId,
      stockLines: [{ orderItemId: fixture.orderItemId, quantity: 1 }],
      carrier: 'SF Express',
      trackingNumber: 'SF-4A-SHIP-2',
      occurredAt: new Date().toISOString(),
      reference: 'SHIP-4A-2',
      sha256: sha256Hex('ship-4a-2'),
      idempotencyKey: 'ship-4a-2',
      expectedVersion: afterFirstStockShip.data.fulfillmentWarehouseVersion,
    }, 200);

    const lockedOrder = await readV2Order();
    const adjLocked = await tier3WithYubiKey({
      action: 'order.adjust_amount',
      orderId: fixture.orderId,
      op: 'create',
      type: 'discount',
      label: 'Too late',
      amountCents: -500,
      idempotencyKey: 'adjust-after-ship',
      expectedVersion: lockedOrder.data.expectedVersion,
    }, 409);
    expect(adjLocked.code).toBe('BRAIN_V2_ORDER_LOCKED');

    // After-sale workflow: seed AfterSaleCase -> claim -> technical review -> Tier-3 approve_refund -> close_case
    const saleCase = await prisma.afterSaleCase.create({
      data: {
        id: 'case-4a-1',
        orderId: fixture.orderId,
        orderItemId: fixture.orderItemId,
        quantity: 1,
        issue: 'quality',
        channel: 'website',
        report: 'Sample precipitation observed on arrival',
        reportedAt: new Date(),
        sourceReference: 'CUST-REPORT-4A',
        sourceSha256: sha256Hex('cust-report-4a'),
        sourceRow: 1,
        sourceKey: 'case-src-4a-1',
        createdBy: fixture.customer.id,
      },
    });
    const afterSeedCase = await readV2Order();
    const caseRow0 = afterSeedCase.data.afterSales.cases.rows.find((c: { id: string }) => c.id === saleCase.id);
    const claimed = await execV2({
      action: 'after_sale.claim_case',
      caseId: saleCase.id,
      orderId: fixture.orderId,
      note: 'Claiming after-sale case for QA',
      idempotencyKey: 'as-claim-1',
      expectedVersion: caseRow0.expectedVersion,
    }, 200);
    expect(claimed.data.status).toBe('claimed');

    const tech = await execV2({
      action: 'after_sale.record_technical_review',
      caseId: saleCase.id,
      orderId: fixture.orderId,
      authority: 'brand',
      party: fixture.brand,
      contact: 'tech-support@example.invalid',
      note: 'Confirmed lot defect eligible for partial refund',
      reference: 'BRAND-QA-4A',
      sha256: sha256Hex('brand-qa-4a'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'as-tech-1',
      expectedVersion: claimed.data.newVersion,
    }, 200);
    expect(tech.data.status).toBe('recorded');

    // Tier-3 approve_refund without assertion -> 403 TIER3_YUBIKEY_REQUIRED
    await execV2({
      action: 'after_sale.approve_refund',
      caseId: saleCase.id,
      orderId: fixture.orderId,
      amountCents: 9000,
      note: 'Partial refund for 1 unit defect',
      reference: 'REFUND-4A',
      sha256: sha256Hex('refund-4a'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'as-refund-no-key',
      expectedVersion: tech.data.newVersion,
    }, 403);

    const refunded = await tier3WithYubiKey({
      action: 'after_sale.approve_refund',
      caseId: saleCase.id,
      orderId: fixture.orderId,
      amountCents: 9000,
      recipient: fixture.institution,
      destination: '原付款银行账户',
      method: 'bank',
      note: 'Partial refund approved via YubiKey',
      reference: 'REFUND-4A',
      sha256: sha256Hex('refund-4a'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'as-refund-1',
      expectedVersion: tech.data.newVersion,
    }, 200);
    expect(refunded.data.riskTier).toBe(3);
    expect(refunded.data.status).toBe('approved');
    expect(refunded.data.amountCents).toBe(9000);

    // Closing refund case BEFORE payout settles is blocked (409)
    await execV2({
      action: 'after_sale.close_case',
      caseId: saleCase.id,
      orderId: fixture.orderId,
      note: 'Premature close attempt',
      idempotencyKey: 'as-close-early',
      expectedVersion: refunded.data.newVersion,
    }, 409);

    // Record settled bank refund payout -> transitions customerState to awaiting_close
    const payoutInput = {
      orderId: fixture.orderId,
      caseId: saleCase.id,
      action: 'refund_result' as const,
      requestId: 'as-refund-payout-1',
      data: {
        result: 'paid',
        amountCents: 9000,
        recipient: fixture.institution,
        destination: '原付款银行账户',
        method: 'bank',
        referenceNo: 'BANK-REFUND-4A-001',
        note: 'Refund wire settled',
        reference: 'REFUND-WIRE-4A',
        sha256: sha256Hex('refund-wire-4a'),
        occurredAt: new Date().toISOString(),
        documentRow: 1,
      },
    };
    const payoutPreview = await prisma.$transaction(tx => afterSaleAction(tx, payoutInput, fixture.actor));
    await prisma.$transaction(tx => afterSaleAction(tx, payoutInput, fixture.actor, {
      hash: payoutPreview.actionHash,
      authorization: {
        permission: 'finance.write',
        verifiedAt: new Date().toISOString(),
        sessionFingerprint: sha256Hex('payout-session'),
      },
    }));

    const readyToClose = await readV2Order();
    const readyCaseRow = readyToClose.data.afterSales.cases.rows.find((c: { id: string }) => c.id === saleCase.id);
    const closed = await execV2({
      action: 'after_sale.close_case',
      caseId: saleCase.id,
      orderId: fixture.orderId,
      note: 'Case settled and closed',
      idempotencyKey: 'as-close-1',
      expectedVersion: readyCaseRow.expectedVersion,
    }, 200);
    expect(closed.data.status).toBe('closed');
  });

  it('dispatches mixed forwardedLines + stockLines with separate shipmentIds & single notification, and rejects mismatched after_sale.approve_refund agreement', async () => {
    const stockBrand = await prisma.brand.create({
      data: { id: 'synthetic-mixed-stock-brand', name: 'Synthetic Mixed Stock Brand', defaultDiscountRate: 1 },
    });
    const stockProduct = await prisma.product.create({
      data: {
        id: 'synthetic-mixed-stock-product',
        brandRecordId: stockBrand.id,
        brand: stockBrand.name,
        catalogNumber: 'SYNTH-MIX-STOCK-1',
        name: 'Synthetic Mixed Stock Item',
        category: 'Synthetic materials',
        price: 100,
        originalPrice: 100,
        costPrice: 25,
        stockQuantity: 10,
      },
    });
    const stockAccount = await prisma.inventoryAccount.create({
      data: {
        productId: stockProduct.id,
        stockMode: 'own_only',
        supplierStatus: 'out_of_stock',
        actualQuantity: 10,
        availableQuantity: 10,
        reservedQuantity: 0,
      },
    });
    const batch = await prisma.inventoryBatch.create({
      data: { inventoryAccountId: stockAccount.id, batchNumber: 'BATCH-MIXED-1', quantity: 10, reservedQuantity: 0 },
    });

    // Use ORD-20261101-MIXED containing both stockProduct (qty=1) and fixture product (qty=1)
    const mixedOrderId = 'ORD-20261101-MIXED';
    const mixedInquiryId = 'INQ-SYNTHV2-2';
    const mixedInquiryItemId = 'synthetic-inquiry-line-mix-2';
    const mixedFwdItemId = 'mixed-fwd-item-1';
    const mixedStockItemId = 'mixed-stock-item-1';
    await prisma.brand.update({
      where: { id: fixture.brandId },
      data: { defaultDiscountRate: 1, supplierQuoteRequiredAbove: 50 },
    });
    await prisma.inquiry.create({
      data: {
        id: mixedInquiryId,
        userId: fixture.customer.id,
        email: fixture.customer.email,
        name: fixture.customer.name,
        phone: '010-5550123',
        institution: fixture.institution,
        department: fixture.group,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        notes: 'Mixed warehouse + drop-ship order inquiry',
        subtotal: 200,
        inquiryItems: {
          create: [
            {
              id: mixedInquiryItemId,
              position: 0,
              productId: fixture.productId,
              catalogNumber: fixture.catalogNumber,
              name: fixture.product,
              quantity: 1,
              unitPrice: 100,
              lineTotal: 100,
              available: true,
              metadata: JSON.stringify({ brand: fixture.brand }),
            },
            {
              id: 'synthetic-inquiry-line-mix-stock',
              position: 1,
              productId: stockProduct.id,
              catalogNumber: stockProduct.catalogNumber,
              name: stockProduct.name,
              quantity: 1,
              unitPrice: 100,
              lineTotal: 100,
              available: true,
              metadata: JSON.stringify({ brand: stockBrand.name }),
            },
          ],
        },
      },
    });
    await prisma.$transaction(async (tx) => {
      const prepared = await prepareSupplierQuoteReview(tx, {
        inquiryId: mixedInquiryId,
        inquiryItemId: mixedInquiryItemId,
        actor: fixture.actor,
      });
      await recordSupplierQuoteReply(tx, {
        inquiryId: mixedInquiryId,
        reviewId: prepared.reviewId,
        requestHash: prepared.requestHash,
        actor: fixture.actor,
        reply: {
          supplier: fixture.company,
          channel: 'email',
          reference: 'SYNTH-WRITTEN-OFFER-MIX',
          supplierUnitPrice: 25,
          customerUnitPrice: prepared.scope.customerPricing.finalPrice,
          currency: 'CNY',
          taxBasis: 'included',
          leadTime: 'Three days',
          validUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          conditions: 'Synthetic mixed supplier offer',
          customerConditions: 'Synthetic agreed packaging mix',
        },
      });
    });
    const { GET: readInquiryGET } = await import('@/app/api/internal/harness/v2/read/inquiries/[id]/route');
    const iqBeforeMix = await parseJson(
      await readInquiryGET(v2Request(`read/inquiries/${mixedInquiryId}`), { params: Promise.resolve({ id: mixedInquiryId }) }),
      200,
    );
    await execV2({
      action: 'inquiry.publish_quote',
      inquiryId: mixedInquiryId,
      idempotencyKey: 'quote-mix-2',
      expectedVersion: iqBeforeMix.data.expectedVersion,
    }, 200);

    const suppliers = await parseJson(await readSuppliersGET(v2Request('read/suppliers?brandId=' + fixture.brandId)), 200);
    const supplier = suppliers.data.contacts.rows.find((s: { id: string }) => s.id === fixture.contactId);
    const quote = await prisma.quote.findFirstOrThrow({
      where: { inquiryId: mixedInquiryId },
      orderBy: { version: 'desc' },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    const qItem0 = quote.items[0]!;
    const qItem1 = quote.items[1]!;
    await prisma.order.create({
      data: {
        id: mixedOrderId,
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'pending',
        paymentMethod: 'bank_transfer',
        subtotal: 200,
        total: 200,
        inquiryId: mixedInquiryId,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        addressSnapshot: { create: { name: fixture.customer.name, phone: '010-5550123', address: 'Lab Mix', institution: fixture.institution } },
        orderItems: {
          create: [
            {
              id: mixedFwdItemId,
              position: 0,
              productId: fixture.productId,
              catalogNumber: fixture.catalogNumber,
              name: fixture.product,
              brand: fixture.brand,
              unitPrice: qItem0.unitPrice,
              quantity: 1,
              pricingSnapshot: qItem0.pricingSnapshot,
              leadTime: qItem0.leadTime,
              metadata: qItem0.metadata,
            },
            {
              id: mixedStockItemId,
              position: 1,
              productId: stockProduct.id,
              catalogNumber: stockProduct.catalogNumber,
              name: stockProduct.name,
              brand: stockBrand.name,
              unitPrice: qItem1.unitPrice,
              quantity: 1,
              pricingSnapshot: qItem1.pricingSnapshot,
              leadTime: qItem1.leadTime,
              metadata: qItem1.metadata,
            },
          ],
        },
      },
    });
    // Accept via direct quote link with 1 unit ordered on both items and accept order
    const mixQuote = quote;
    await prisma.quote.update({
      where: { id: mixQuote.id },
      data: {
        status: 'accepted',
        acceptedAt: new Date(),
        confirmations: {
          create: {
            action: 'accept',
            userId: fixture.customer.id,
            email: fixture.customer.email,
            details: JSON.stringify({
              orderId: mixedOrderId,
              items: [
                { quoteItemId: qItem0.id, orderedQuantity: 1 },
                { quoteItemId: qItem1.id, orderedQuantity: 1 },
              ],
            }),
          },
        },
      },
    });
    await execV2({
      action: 'order.accept',
      orderId: mixedOrderId,
      idempotencyKey: 'accept-mixed-order',
      expectedVersion: (await readV2Order(mixedOrderId)).data.expectedVersion,
    }, 200);
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: mixedOrderId,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-MIX-PAY',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-MIX-PAY',
      sha256: sha256Hex('bank-mix-pay'),
      idempotencyKey: 'cash-mix-order',
      expectedVersion: (await readV2Order(mixedOrderId)).data.financeExpectedVersion,
    }, 200);
    const createdMixPo = await execV2({
      action: 'purchase.create_order',
      orderId: mixedOrderId,
      orderItemId: mixedFwdItemId,
      supplierContactId: fixture.contactId,
      supplierExpectedVersion: supplier.expectedVersion,
      channel: 'email',
      terms: {
        payee: fixture.company,
        paymentTerms: 'Prepay before dispatch',
        freightTerms: 'Included',
        settlementReference: 'SYNTH-SETTLEMENT-MIX',
        settlementSha256: sha256Hex('settlement-mix'),
        coordinationReference: 'SYNTH-COORD-MIX',
        leadTimeAssessment: 'within_agreement',
        deliveryRoute: 'supplier_to_libereal',
      },
      idempotencyKey: 'create-po-mix',
      expectedVersion: (await readV2Order(mixedOrderId)).data.lines.rows[0].expectedVersion,
    }, 200);
    const mixPoId = createdMixPo.data.purchaseOrderId as string;
    await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: mixedOrderId,
      purchaseOrderId: mixPoId,
      payment: {
        amountCents: 2500,
        payee: fixture.company,
        bankTrace: 'TRACE-MIX-SUP',
        occurredAt: new Date().toISOString(),
        reference: 'PAY-MIX-SUP',
        referenceSha256: sha256Hex('pay-mix-sup'),
      },
      idempotencyKey: 'pay-mix-sup',
      expectedVersion: (await readV2Order(mixedOrderId)).data.procurement.purchaseOrders.rows[0].version,
    }, 200);
    await execV2({
      action: 'purchase.register_order',
      orderId: mixedOrderId,
      purchaseOrderId: mixPoId,
      reference: 'REG-MIX-SUP',
      referenceSha256: sha256Hex('reg-mix-sup'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'reg-mix-sup',
      expectedVersion: (await readV2Order(mixedOrderId)).data.procurement.purchaseOrders.rows[0].version,
    }, 200);
    const beforeSupDispMix = await readV2Order(mixedOrderId);
    const supDispAct = beforeSupDispMix.data.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch');
    await execV2({
      action: 'fulfillment.record_dispatch',
      orderId: mixedOrderId,
      route: 'supplier_to_libereal',
      lines: [{ purchaseOrderId: mixPoId, orderItemId: mixedFwdItemId, quantity: 1 }],
      carrier: 'SF Express',
      trackingNumber: 'SF-MIX-IN-01',
      occurredAt: new Date().toISOString(),
      reference: 'IN-MIX-01',
      sha256: sha256Hex('in-mix-01'),
      idempotencyKey: 'sup-disp-mix',
      expectedVersion: supDispAct.expectedVersion,
    }, 200);
    const afterDispMix = await readV2Order(mixedOrderId);
    const mixParcel = afterDispMix.data.fulfillment.parcels.rows[0];
    const mixParcelLine = afterDispMix.data.fulfillment.parcelLines.rows[0];
    await execV2({
      action: 'fulfillment.confirm_inbound_receipt',
      orderId: mixedOrderId,
      parcelId: mixParcel.id,
      lines: [{
        parcelLineId: mixParcelLine.id,
        quantity: 1,
        batchNumber: 'BATCH-MIX-FWD',
        productId: fixture.productId,
        identityReference: 'COA-MIX',
        identitySha256: sha256Hex('coa-mix'),
      }],
      occurredAt: new Date().toISOString(),
      reference: 'RCV-MIX-01',
      sha256: sha256Hex('rcv-mix-01'),
      idempotencyKey: 'in-mix-01',
      expectedVersion: afterDispMix.data.fulfillmentWarehouseVersion,
    }, 200);

    const beforeMixOut = await readV2Order(mixedOrderId);
    const mixReceipt = beforeMixOut.data.fulfillment.receipts.rows[0];
    const mixedOccurredAt = new Date().toISOString();
    const mixedOut = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: mixedOrderId,
      forwardedLines: [{ purchaseOrderId: mixPoId, orderItemId: mixedFwdItemId, sourceReceiptId: mixReceipt.id, quantity: 1 }],
      stockLines: [{ orderItemId: mixedStockItemId, quantity: 1, batchId: batch.id }],
      carrier: 'SF Express',
      trackingNumber: 'SF-MIX-OUT-01',
      occurredAt: mixedOccurredAt,
      reference: 'OUT-MIX-01',
      sha256: sha256Hex('out-mix-01'),
      idempotencyKey: 'out-mix-01',
      expectedVersion: beforeMixOut.data.fulfillmentWarehouseVersion,
    }, 200);
    expect(mixedOut.data.forwardedShipmentId).toBeTruthy();
    expect(mixedOut.data.stockShipmentId).toBeTruthy();
    expect(mixedOut.data.forwardedShipmentId).not.toBe(mixedOut.data.stockShipmentId);

    // Replay of mixed forwarded + stock dispatch succeeds via strict receiptData schema
    const mixedReplay = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: mixedOrderId,
      forwardedLines: [{ purchaseOrderId: mixPoId, orderItemId: mixedFwdItemId, sourceReceiptId: mixReceipt.id, quantity: 1 }],
      stockLines: [{ orderItemId: mixedStockItemId, quantity: 1, batchId: batch.id }],
      carrier: 'SF Express',
      trackingNumber: 'SF-MIX-OUT-01',
      occurredAt: mixedOccurredAt,
      reference: 'OUT-MIX-01',
      sha256: sha256Hex('out-mix-01'),
      idempotencyKey: 'out-mix-01',
      expectedVersion: beforeMixOut.data.fulfillmentWarehouseVersion,
    }, 200);
    expect(mixedReplay.data.idempotentReplay).toBe(true);
    expect(mixedReplay.data.forwardedShipmentId).toBe(mixedOut.data.forwardedShipmentId);
    expect(mixedReplay.data.stockShipmentId).toBe(mixedOut.data.stockShipmentId);
    expect(await prisma.notification.count({
      where: { type: 'shipping_notification', linkUrl: `/account/orders/${mixedOrderId}` },
    })).toBe(1);

    // after_sale.approve_refund with an existing awaiting_refund agreement rejects mismatched amount/recipient
    const mixSaleCase = await prisma.afterSaleCase.create({
      data: {
        id: 'case-mix-refund',
        orderId: mixedOrderId,
        orderItemId: mixedStockItemId,
        quantity: 1,
        issue: 'quality',
        channel: 'website',
        report: 'Issue on stock line',
        reportedAt: new Date(),
        sourceReference: 'MIX-RPT',
        sourceSha256: sha256Hex('mix-rpt'),
        sourceRow: 1,
        sourceKey: 'case-mix-src',
        createdBy: fixture.customer.id,
      },
    });
    const beforeMixClaim = await readV2Order(mixedOrderId);
    const mixCaseRow = beforeMixClaim.data.afterSales.cases.rows.find((c: { id: string }) => c.id === mixSaleCase.id);
    const mixClaimed = await execV2({
      action: 'after_sale.claim_case',
      caseId: mixSaleCase.id,
      orderId: mixedOrderId,
      note: 'Claiming mixed stock after-sale case',
      idempotencyKey: 'mix-as-claim-1',
      expectedVersion: mixCaseRow.expectedVersion,
    }, 200);
    await execV2({
      action: 'after_sale.record_technical_review',
      caseId: mixSaleCase.id,
      orderId: mixedOrderId,
      authority: 'brand',
      party: stockBrand.name,
      contact: 'stock-qa@example.invalid',
      note: 'Confirmed stock batch issue',
      reference: 'MIX-QA-1',
      sha256: sha256Hex('mix-qa-1'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'mix-as-tech-1',
      expectedVersion: mixClaimed.data.newVersion,
    }, 200);
    const agrInput = {
      orderId: mixedOrderId,
      caseId: mixSaleCase.id,
      action: 'agreement' as const,
      requestId: 'mix-agree-1',
      data: {
        remedy: 'refund',
        amountCents: 5000,
        recipient: fixture.institution,
        destination: '原付款银行账户',
        method: 'bank',
        customerDecision: '客户同意部分退款 50 元',
        note: '客户确认',
        reference: 'MIX-AGREE',
        sha256: sha256Hex('mix-agree'),
        occurredAt: new Date().toISOString(),
        documentRow: 1,
      },
    };
    const agrPreview = await prisma.$transaction(tx => afterSaleAction(tx, agrInput, fixture.actor));
    await prisma.$transaction(tx => afterSaleAction(tx, agrInput, fixture.actor, {
      hash: agrPreview.actionHash,
      authorization: {
        permission: 'orders.write',
        verifiedAt: new Date().toISOString(),
        sessionFingerprint: sha256Hex('agree-sess'),
      },
    }));
    const readMixCase = (await readV2Order(mixedOrderId)).data.afterSales.cases.rows[0];
    const mismatchedRefund = await tier3WithYubiKey({
      action: 'after_sale.approve_refund',
      caseId: mixSaleCase.id,
      orderId: mixedOrderId,
      amountCents: 8000,
      note: 'Should fail vs 5000 agreement',
      reference: 'MIX-REF-MISMATCH',
      sha256: sha256Hex('mix-ref-mismatch'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'mix-refund-mismatch',
      expectedVersion: readMixCase.expectedVersion,
    }, 409);
    expect(mismatchedRefund.code).toBe('BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  });

  it('covers Round 2 regressions: upload DB/audit recovery, exact invoiceId notification dedupe, strict PDF/OFD validation, and multi-parcel dispatch versioning', async () => {
    const { orderAfterAccept } = await setupQuotedAndAcceptedOrder();
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-R2-REGR',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-R2-REGR',
      sha256: sha256Hex('bank-r2-regr'),
      idempotencyKey: 'cash-r2-regr',
      expectedVersion: orderAfterAccept.data.financeExpectedVersion,
    }, 200);

    await execV2({
      action: 'finance.set_customer_invoice_condition',
      orderId: fixture.orderId,
      trigger: 'paid',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      reason: '客户已付全款申请提前开票',
      idempotencyKey: 'cond-paid-r2',
      expectedVersion: (await readV2Order()).data.financeExpectedVersion,
    }, 200);

    // 1) Two customer invoices where number "1001" is a prefix of "10010" both get distinct notifications,
    //    and pre-saved encrypted file recovery writes missing AuditLog & Notification on retry.
    const pdf1 = Buffer.from('%PDF-1.7\n% inv 10010\n%%EOF\n', 'utf8');
    const sha1 = createHash('sha256').update(pdf1).digest('hex');
    const inv10Res = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: '10010',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 10000,
      amountCents: 10000,
      issuedAt: new Date().toISOString(),
      reference: 'INV-R2-10010',
      sha256: sha1,
      idempotencyKey: 'inv-r2-10010',
      expectedVersion: (await readV2Order()).data.financeExpectedVersion,
    }, 200);
    const inv10Id = inv10Res.data.invoiceId as string;

    // Truncated PDF without %%EOF or with interrupted incremental update is rejected 400
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: Buffer.from('%PDF-1.7\n1 0 obj', 'utf8').toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: {
            orderId: fixture.orderId,
            ext: 'pdf',
            contentBase64: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n10 0 obj\n<< /Interrupted', 'utf8').toString('base64'),
          },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    // Reject %%EOF lacking a pre-marker delimiter
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: {
            orderId: fixture.orderId,
            ext: 'pdf',
            contentBase64: Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj%%EOF\r\n\t ', 'utf8').toString('base64'),
          },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );

    // Fake ZIP mentioning "ofd.xml" only inside data bytes, 1-byte truncated local payload with adjusted CD offset, CRC mismatch, data descriptor & entry gaps
    const spoofedOfd = Buffer.from(
      makeMinimalValidOfdBuffer('spoofed-body:ofd.xml').toString('latin1').replaceAll('OFD.xml', 'dum.txt'),
      'latin1',
    );
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: spoofedOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    const validOfd = makeMinimalValidOfdBuffer();
    const ofdCdOffset = validOfd.readUInt32LE(validOfd.length - 6);
    const truncatedOfd = Buffer.concat([
      validOfd.subarray(0, ofdCdOffset - 1),
      validOfd.subarray(ofdCdOffset),
    ]);
    truncatedOfd.writeUInt32LE(ofdCdOffset - 1, truncatedOfd.length - 6);
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: truncatedOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    const badCrcOfd = makeMinimalValidOfdBuffer();
    const lfhCrc = badCrcOfd.readUInt32LE(14) ^ 0x000000ff;
    badCrcOfd.writeUInt32LE(lfhCrc >>> 0, 14);
    const cdStart = badCrcOfd.readUInt32LE(badCrcOfd.length - 6);
    badCrcOfd.writeUInt32LE(lfhCrc >>> 0, cdStart + 16);
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: badCrcOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    const ddFlagMismatch = makeMinimalValidOfdBuffer();
    ddFlagMismatch.writeUInt16LE(ddFlagMismatch.readUInt16LE(6) | 0x0008, 6);
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: ddFlagMismatch.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    const ddZipOfd = (() => {
      const base = makeMinimalValidOfdBuffer();
      const baseCdOffset = base.readUInt32LE(base.length - 6);
      const crcVal = base.readUInt32LE(14);
      const compSizeVal = base.readUInt32LE(18);
      const uncompSizeVal = base.readUInt32LE(22);
      const lfhAndData = Buffer.from(base.subarray(0, baseCdOffset));
      lfhAndData.writeUInt16LE(lfhAndData.readUInt16LE(6) | 0x0008, 6);
      lfhAndData.writeUInt32LE(0, 14);
      lfhAndData.writeUInt32LE(0, 18);
      lfhAndData.writeUInt32LE(0, 22);
      const dd = Buffer.alloc(16);
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(crcVal, 4);
      dd.writeUInt32LE(compSizeVal, 8);
      dd.writeUInt32LE(uncompSizeVal, 12);
      const cdAndEocd = Buffer.from(base.subarray(baseCdOffset));
      cdAndEocd.writeUInt16LE(cdAndEocd.readUInt16LE(8) | 0x0008, 8);
      cdAndEocd.writeUInt32LE(baseCdOffset + 16, cdAndEocd.length - 6);
      return Buffer.concat([lfhAndData, dd, cdAndEocd]);
    })();
    // Valid data-descriptor OFD passes structure validation (fails at hash mismatch 409 against PDF invoice, not 400)
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: ddZipOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      409,
    );
    const badDdZipOfd = Buffer.from(ddZipOfd);
    const ddPos = badDdZipOfd.readUInt32LE(badDdZipOfd.length - 6) - 16;
    badDdZipOfd.writeUInt32LE((badDdZipOfd.readUInt32LE(ddPos + 4) ^ 0xff) >>> 0, ddPos + 4);
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: badDdZipOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );
    const gapOfd = (() => {
      const base = makeMinimalValidOfdBuffer();
      const baseCdOffset = base.readUInt32LE(base.length - 6);
      const cdAndEocd = Buffer.from(base.subarray(baseCdOffset));
      cdAndEocd.writeUInt32LE(baseCdOffset + 4, cdAndEocd.length - 6);
      return Buffer.concat([base.subarray(0, baseCdOffset), Buffer.from([0, 0, 0, 0]), cdAndEocd]);
    })();
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: gapOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      400,
    );

    // Upload inv 10010 cleanly -> 1 notification + 1 audit log
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv10Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: pdf1.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv10Id }) },
      ),
      200,
    );
    expect(await prisma.notification.count({ where: { type: 'invoice_issued' } })).toBe(1);

    // Second invoice "1001" (substring of "10010") with file pre-written on disk (simulating DB rollback recovery)
    const pdf2 = Buffer.from('%PDF-1.7\n% inv 1001\n%%EOF\n', 'utf8');
    const sha2 = createHash('sha256').update(pdf2).digest('hex');
    const inv2Res = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: '1001',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 10000,
      amountCents: 10000,
      issuedAt: new Date().toISOString(),
      reference: 'INV-R2-1001',
      sha256: sha2,
      idempotencyKey: 'inv-r2-1001',
      expectedVersion: (await readV2Order()).data.financeExpectedVersion,
    }, 200);
    const inv2Id = inv2Res.data.invoiceId as string;

    saveEncryptedInvoiceFile({ sha256: sha2, ext: 'pdf', buffer: pdf2 });
    const orgRoleR2 = await prisma.organizationRole.create({
      data: {
        organizationId: fixture.organizationId,
        key: 'records_reader_r2',
        name: 'Records Reader',
        permissions: JSON.stringify(['organization.records.read']),
      },
    });
    await prisma.organizationMember.create({
      data: {
        userId: fixture.customer.id,
        organizationId: fixture.organizationId,
        status: 'active',
        roleAssignments: { create: { roleId: orgRoleR2.id } },
      },
    });
    sessionState.user = {
      id: fixture.customer.id,
      email: fixture.customer.email,
      role: 'user',
      registrationStage: 'formal',
      sessionId: 'sess-cust-r2',
    };
    const v2BeforeRecovery = await readV2Order();
    const alloc2Before = v2BeforeRecovery.data.finance.invoiceAllocations.rows.find(
      (r: { invoice?: { id?: string } }) => r.invoice?.id === inv2Id,
    );
    expect(alloc2Before?.downloadable).toBe(false);
    const dlBeforeCommit = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${inv2Id}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId: inv2Id }) },
    );
    expect(dlBeforeCommit.status).toBe(404);
    const recoveredUpload = await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${inv2Id}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: pdf2.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: inv2Id }) },
      ),
      200,
    );
    expect(recoveredUpload.data.alreadyStored).toBe(true);
    expect(await prisma.notification.count({ where: { type: 'invoice_issued' } })).toBe(2);
    expect(await prisma.auditLog.count({
      where: { action: 'harness.brain.v2.invoice_uploaded', targetId: inv2Id },
    })).toBe(1);
    const v2AfterRecovery = await readV2Order();
    const alloc2After = v2AfterRecovery.data.finance.invoiceAllocations.rows.find(
      (r: { invoice?: { id?: string } }) => r.invoice?.id === inv2Id,
    );
    expect(alloc2After?.downloadable).toBe(true);
    const dlAfterCommit = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${inv2Id}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId: inv2Id }) },
    );
    expect(dlAfterCommit.status).toBe(200);

    // 2) Multi-parcel fulfillment.record_dispatch version stability (two split parcels on the same PO)
    const suppliers = await parseJson(await readSuppliersGET(v2Request('read/suppliers?brandId=' + fixture.brandId)), 200);
    const supplier = suppliers.data.contacts.rows.find((s: { id: string }) => s.id === fixture.contactId);
    const poTerms = {
      payee: fixture.company,
      paymentTerms: 'Prepay before dispatch',
      freightTerms: 'Included',
      settlementReference: 'SYNTH-SETTLEMENT-MP',
      settlementSha256: sha256Hex('settlement-mp'),
      coordinationReference: 'SYNTH-COORD-MP',
      leadTimeAssessment: 'within_agreement',
      deliveryRoute: 'supplier_to_libereal',
    };
    const createdPo = await execV2({
      action: 'purchase.create_order',
      orderId: fixture.orderId,
      orderItemId: fixture.orderItemId,
      supplierContactId: fixture.contactId,
      supplierExpectedVersion: supplier.expectedVersion,
      channel: 'email',
      terms: poTerms,
      idempotencyKey: 'create-po-mp',
      expectedVersion: (await readV2Order()).data.lines.rows[0].expectedVersion,
    }, 200);
    const poId = createdPo.data.purchaseOrderId as string;
    await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      purchaseOrderId: poId,
      payment: {
        amountCents: 5000,
        payee: fixture.company,
        bankTrace: 'TRACE-MP-PAY',
        occurredAt: new Date().toISOString(),
        reference: 'PAY-MP',
        referenceSha256: sha256Hex('pay-mp'),
      },
      idempotencyKey: 'pay-mp',
      expectedVersion: (await readV2Order()).data.procurement.purchaseOrders.rows[0].version,
    }, 200);
    await execV2({
      action: 'purchase.register_order',
      orderId: fixture.orderId,
      purchaseOrderId: poId,
      reference: 'REG-MP',
      referenceSha256: sha256Hex('reg-mp'),
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'reg-mp',
      expectedVersion: (await readV2Order()).data.procurement.purchaseOrders.rows[0].version,
    }, 200);
    const disp1Ver = (await readV2Order()).data.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch').expectedVersion;
    const disp1 = await execV2({
      action: 'fulfillment.record_dispatch',
      orderId: fixture.orderId,
      route: 'supplier_to_libereal',
      lines: [{ purchaseOrderId: poId, orderItemId: fixture.orderItemId, quantity: 1 }],
      carrier: 'SF Express',
      trackingNumber: 'SF-MP-1',
      occurredAt: new Date().toISOString(),
      reference: 'WB-MP-1',
      sha256: sha256Hex('wb-mp-1'),
      idempotencyKey: 'wb-mp-1',
      expectedVersion: disp1Ver,
    }, 200);
    const disp2Ver = (await readV2Order()).data.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch').expectedVersion;
    expect(disp1.data.newVersion).toBe(disp2Ver);
    const disp2 = await execV2({
      action: 'fulfillment.record_dispatch',
      orderId: fixture.orderId,
      route: 'supplier_to_libereal',
      lines: [{ purchaseOrderId: poId, orderItemId: fixture.orderItemId, quantity: 1 }],
      carrier: 'SF Express',
      trackingNumber: 'SF-MP-2',
      occurredAt: new Date().toISOString(),
      reference: 'WB-MP-2',
      sha256: sha256Hex('wb-mp-2'),
      idempotencyKey: 'wb-mp-2',
      expectedVersion: disp2Ver,
    }, 200);
    const afterDisp2Ver = (await readV2Order()).data.availableActions.find((a: { action: string }) => a.action === 'fulfillment.record_dispatch')?.expectedVersion;
    if (afterDisp2Ver) {
      expect(disp2.data.newVersion).toBe(afterDisp2Ver);
    }
    expect(disp2.data.status).toBe('dispatched');
    expect((await readV2Order()).data.fulfillment.parcels.rows).toHaveLength(2);
  });

  it('covers Round 3 regressions: computeCustomerInvoiceEligibility alignment, stockLines batchId conflict check, and sequential/concurrent upload invariants', async () => {
    const nowIso = new Date().toISOString();
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const makeFinanceView = (overrides: {
      principalCents: number;
      scopes?: Array<{ id: string; roomCents: number | null }>;
      shipmentDates?: { dispatched: string | null; delivered: string | null };
      plans?: Array<{
        id: string;
        side?: 'customer' | 'supplier';
        closed?: boolean;
        readyAt?: string | null;
        issuableCents?: number | null;
        usedCents?: number;
        scheduledRemainingCents?: number;
        invoiceScopeId?: string | null;
      }>;
    }) => ({
      principalCents: overrides.principalCents,
      shipmentDates: overrides.shipmentDates ?? { dispatched: null, delivered: null },
      customerInvoiceScopes: (overrides.scopes ?? []).map(s => ({ id: s.id, roomCents: s.roomCents })),
      invoicePlans: (overrides.plans ?? []).map(p => ({
        id: p.id,
        side: p.side ?? 'customer',
        closed: p.closed ?? false,
        readyAt: p.readyAt !== undefined ? p.readyAt : pastIso,
        issuableCents: p.issuableCents ?? 0,
        usedCents: p.usedCents ?? 0,
        scheduledRemainingCents: p.scheduledRemainingCents ?? 0,
        invoiceScopeId: p.invoiceScopeId ?? null,
      })),
    }) as unknown as FinanceWorkspace;

    // Scenario 1: zero principal, one scope with 2,000 room -> 2,000
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 0,
      scopes: [{ id: 'sc-1', roomCents: 2000 }],
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(2000);

    // Scenario 2: zero principal, one scope 0 room, existing plan with 1,000 issuable -> 1,000
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 0,
      scopes: [{ id: 'sc-1', roomCents: 0 }],
      plans: [{ id: 'pl-1', issuableCents: 1000, invoiceScopeId: 'sc-1' }],
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(1000);

    // Scenario 3: zero principal, two scopes, existing plan with 1,000 issuable -> 1,000
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 0,
      scopes: [{ id: 'sc-1', roomCents: 1000 }, { id: 'sc-2', roomCents: 1000 }],
      plans: [{ id: 'pl-1', issuableCents: 1000, invoiceScopeId: 'sc-1' }],
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(1000);

    // Scenario 4: principal 2,000, used 1,000, scheduled 1,000, none issuable -> 0
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 2000,
      plans: [{ id: 'pl-1', issuableCents: 0, usedCents: 1000, scheduledRemainingCents: 1000, readyAt: null }],
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(0);

    // Scenario 5: multiple issuable plans + positive scope room -> max across all active plans and new room
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 0,
      scopes: [{ id: 'sc-1', roomCents: 2500 }],
      plans: [
        { id: 'pl-1', issuableCents: 1500, usedCents: 500, invoiceScopeId: 'sc-1' },
        { id: 'pl-2', issuableCents: 4200, usedCents: 1000, invoiceScopeId: 'sc-2' },
      ],
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(4200);

    // Scenario 6: no plans, principal 2,000, dispatched only (not delivered) -> 0 (default delivered rule)
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 2000,
      shipmentDates: { dispatched: pastIso, delivered: null },
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(0);

    // Scenario 7: no plans, principal 2,000, delivered -> 2,000
    expect(computeCustomerInvoiceEligibility(makeFinanceView({
      principalCents: 2000,
      shipmentDates: { dispatched: pastIso, delivered: pastIso },
    }), Date.parse(nowIso)).remainingInvoiceableCents).toBe(2000);

    // Concurrent/sequential upload dedupe + stockLines batchId conflict rejection
    const { orderAfterAccept } = await setupQuotedAndAcceptedOrder();
    await tier3WithYubiKey({
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 20000,
      payerName: fixture.institution,
      bankTrace: 'TRACE-R3-REG',
      occurredAt: nowIso,
      reference: 'BANK-R3-REG',
      sha256: sha256Hex('bank-r3-reg'),
      idempotencyKey: 'cash-r3-reg',
      expectedVersion: orderAfterAccept.data.financeExpectedVersion,
    }, 200);

    await execV2({
      action: 'finance.set_customer_invoice_condition',
      orderId: fixture.orderId,
      trigger: 'paid',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      reason: '客户已付全款申请提前开票',
      idempotencyKey: 'cond-paid-r3',
      expectedVersion: (await readV2Order()).data.financeExpectedVersion,
    }, 200);

    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
    const pdfHash = createHash('sha256').update(pdf).digest('hex');
    const invRes = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: 'R3-INV-001',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 10000,
      amountCents: 10000,
      issuedAt: nowIso,
      reference: 'INV-R3-001',
      sha256: pdfHash,
      idempotencyKey: 'inv-r3-001',
      expectedVersion: (await readV2Order()).data.financeExpectedVersion,
    }, 200);
    const r3InvId = invRes.data.invoiceId as string;

    const [upA, upB] = await Promise.all([
      uploadInvoicePOST(
        v2Request(`invoices/${r3InvId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: pdf.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: r3InvId }) },
      ),
      uploadInvoicePOST(
        v2Request(`invoices/${r3InvId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: pdf.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: r3InvId }) },
      ),
    ]);
    expect([200, 409].includes(upA.status)).toBe(true);
    expect([200, 409].includes(upB.status)).toBe(true);
    expect([upA.status, upB.status].some(s => s === 200)).toBe(true);
    expect(await prisma.notification.count({ where: { type: 'invoice_issued', linkUrl: `/account/orders/${fixture.orderId}` } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'harness.brain.v2.invoice_uploaded', targetId: r3InvId } })).toBe(1);

    // stockLines evidence comparison rejects conflicting requested batchId for same sha256
    const stockBrandR3 = await prisma.brand.create({ data: { id: 'synthetic-stock-brand-r3', name: 'Synthetic Stock Brand R3' } });
    const stockProductR3 = await prisma.product.create({
      data: {
        id: 'synthetic-stock-product-r3',
        brandRecordId: stockBrandR3.id,
        brand: stockBrandR3.name,
        catalogNumber: 'SYNTH-STOCK-R3',
        name: 'Synthetic In-Stock Reagent R3',
        category: 'Synthetic materials',
        price: 100,
        originalPrice: 100,
        costPrice: 25,
        stockQuantity: 10,
      },
    });
    const acc = await prisma.inventoryAccount.create({
      data: {
        productId: stockProductR3.id,
        stockMode: 'own_only',
        supplierStatus: 'out_of_stock',
        actualQuantity: 10,
        availableQuantity: 10,
        reservedQuantity: 0,
      },
    });
    const batchA = await prisma.inventoryBatch.create({
      data: { inventoryAccountId: acc.id, batchNumber: 'BATCH-R3-A', quantity: 5, reservedQuantity: 0 },
    });
    const batchB = await prisma.inventoryBatch.create({
      data: { inventoryAccountId: acc.id, batchNumber: 'BATCH-R3-B', quantity: 5, reservedQuantity: 0 },
    });
    const stockOrderIdR3 = 'ORD-20261101-STOCK';
    const stockItemIdR3 = 'synthetic-stock-item-r3';
    await prisma.order.create({
      data: {
        id: stockOrderIdR3,
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'pending',
        paymentMethod: 'bank_transfer',
        subtotal: 200,
        total: 200,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        addressSnapshot: { create: { name: fixture.customer.name, phone: '010-5550123', address: 'Lab R3', institution: fixture.institution } },
        orderItems: {
          create: {
            id: stockItemIdR3,
            position: 0,
            productId: stockProductR3.id,
            catalogNumber: stockProductR3.catalogNumber,
            name: stockProductR3.name,
            brand: stockBrandR3.name,
            unitPrice: 100,
            quantity: 2,
          },
        },
      },
    });
    await execV2({
      action: 'order.accept',
      orderId: stockOrderIdR3,
      idempotencyKey: 'accept-stock-r3',
      expectedVersion: (await readV2Order(stockOrderIdR3)).data.expectedVersion,
    }, 200);
    const whVer1 = (await readV2Order(stockOrderIdR3)).data.fulfillmentWarehouseVersion;
    await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: stockOrderIdR3,
      stockLines: [{ orderItemId: stockItemIdR3, quantity: 1, batchId: batchA.id }],
      carrier: 'SF Express',
      trackingNumber: 'SF-R3-BATCH',
      occurredAt: nowIso,
      reference: 'WH-R3-BATCH',
      sha256: sha256Hex('wh-r3-batch-evidence'),
      idempotencyKey: 'wh-r3-batch-1',
      expectedVersion: whVer1,
    }, 200);
    const whVer2 = (await readV2Order(stockOrderIdR3)).data.fulfillmentWarehouseVersion;
    const batchConflict = await execV2({
      action: 'fulfillment.dispatch_from_warehouse',
      orderId: stockOrderIdR3,
      stockLines: [{ orderItemId: stockItemIdR3, quantity: 1, batchId: batchB.id }],
      carrier: 'SF Express',
      trackingNumber: 'SF-R3-BATCH',
      occurredAt: nowIso,
      reference: 'WH-R3-BATCH-2',
      sha256: sha256Hex('wh-r3-batch-evidence'),
      idempotencyKey: 'wh-r3-batch-2',
      expectedVersion: whVer2,
    }, 409);
    expect(batchConflict.code).toBe('BRAIN_V2_DUPLICATE_DISPATCH_EVIDENCE');
    const persistedEvents = await prisma.orderEvent.findMany({
      where: { orderId: stockOrderIdR3, type: 'shipment_created' },
      orderBy: { createdAt: 'asc' },
    });
    expect(persistedEvents.length).toBe(1);
    expect(JSON.parse(persistedEvents[0]!.metadata ?? '{}')).toMatchObject({
      items: [{ orderItemId: stockItemIdR3, quantity: 1, batchId: batchA.id }],
    });
    // Round 4 P1-01/P2-01..04: pre-existing encrypted file on disk BEFORE record_customer_invoice must NOT emit notification or mark downloadable; 12-byte DD & DEFLATE bytesWritten check
    const r4PrePdf = Buffer.from('%PDF-1.7\n% r4 pre-pop disk check\n%%EOF\n', 'utf8');
    const r4PreSha = createHash('sha256').update(r4PrePdf).digest('hex');
    saveEncryptedInvoiceFile({ sha256: r4PreSha, ext: 'pdf', buffer: r4PrePdf });
    const r4InvRec = await tier3WithYubiKey({
      action: 'finance.record_customer_invoice',
      orderId: fixture.orderId,
      number: 'R4-PRE-001',
      issuer: 'Libereal Bio',
      recipient: fixture.institution,
      grossCents: 5000,
      amountCents: 5000,
      issuedAt: nowIso,
      reference: 'INV-R4-PRE-001',
      sha256: r4PreSha,
      idempotencyKey: 'inv-r4-pre-001',
      expectedVersion: (await readV2Order()).data.financeExpectedVersion,
    }, 200);
    const r4InvId = r4InvRec.data.invoiceId as string;
    expect(await prisma.notification.count({ where: { type: 'invoice_issued', linkUrl: `/account/orders/${fixture.orderId}` } })).toBe(1);
    const orgRoleR4 = await prisma.organizationRole.create({
      data: {
        organizationId: fixture.organizationId,
        key: 'records_reader_r4',
        name: 'Records Reader',
        permissions: JSON.stringify(['organization.records.read']),
      },
    });
    await prisma.organizationMember.create({
      data: {
        userId: fixture.customer.id,
        organizationId: fixture.organizationId,
        status: 'active',
        roleAssignments: { create: { roleId: orgRoleR4.id } },
      },
    });
    sessionState.user = {
      id: fixture.customer.id,
      email: fixture.customer.email,
      role: 'user',
      registrationStage: 'formal',
      sessionId: 'sess-r4-check',
    };
    const r4CustOrderBefore = await parseJson(
      await customerOrderGET(
        new NextRequest(`http://localhost/api/orders/${fixture.orderId}`),
        { params: Promise.resolve({ id: fixture.orderId }) },
      ),
      200,
    );
    const r4CustRowBefore = r4CustOrderBefore.customerInvoices.find((c: { id: string }) => c.id === r4InvId);
    expect(r4CustRowBefore?.downloadable).toBe(false);
    expect(r4CustRowBefore?.ext).toBeNull();
    const r4DlBefore = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${r4InvId}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId: r4InvId }) },
    );
    expect(r4DlBefore.status).toBe(404);
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${r4InvId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'pdf', contentBase64: r4PrePdf.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: r4InvId }) },
      ),
      200,
    );
    expect(await prisma.notification.count({ where: { type: 'invoice_issued', linkUrl: `/account/orders/${fixture.orderId}` } })).toBe(2);
    const r4DlAfter = await customerInvoiceDownloadGET(
      new NextRequest(`http://localhost/api/orders/${fixture.orderId}/invoices/${r4InvId}/download`),
      { params: Promise.resolve({ id: fixture.orderId, invoiceId: r4InvId }) },
    );
    expect(r4DlAfter.status).toBe(200);

    // P2-02: DEFLATE trailing extra byte inside cdCompSize rejected, and monthly credit negation aligned with Private
    const validOfdRaw = makeMinimalValidOfdBuffer();
    const { deflateRawSync } = await import('node:zlib');
    const compPayload = deflateRawSync(Buffer.from('<ofd:OFD/>', 'utf8'));
    const entryNameR4 = Buffer.from('OFD.xml', 'utf8');
    const inflatedXmlLen = Buffer.from('<ofd:OFD/>', 'utf8').length;
    const extraByteComp = Buffer.concat([compPayload, Buffer.from([0x00])]);
    const crcR4 = await import('node:zlib').then(z => z.crc32(Buffer.from('<ofd:OFD/>', 'utf8')) >>> 0);
    const lfhExtra = Buffer.alloc(30);
    lfhExtra.writeUInt32LE(0x04034b50, 0); lfhExtra.writeUInt16LE(20, 4); lfhExtra.writeUInt16LE(8, 8);
    lfhExtra.writeUInt32LE(crcR4, 14); lfhExtra.writeUInt32LE(extraByteComp.length, 18); lfhExtra.writeUInt32LE(inflatedXmlLen, 22);
    lfhExtra.writeUInt16LE(entryNameR4.length, 26);
    const cdExtra = Buffer.alloc(46);
    cdExtra.writeUInt32LE(0x02014b50, 0); cdExtra.writeUInt16LE(20, 4); cdExtra.writeUInt16LE(20, 6); cdExtra.writeUInt16LE(8, 10);
    cdExtra.writeUInt32LE(crcR4, 16); cdExtra.writeUInt32LE(extraByteComp.length, 20); cdExtra.writeUInt32LE(inflatedXmlLen, 24);
    cdExtra.writeUInt16LE(entryNameR4.length, 28); cdExtra.writeUInt32LE(0, 42);
    const cdOffsetExtra = lfhExtra.length + entryNameR4.length + extraByteComp.length;
    const eocdExtra = Buffer.alloc(22);
    eocdExtra.writeUInt32LE(0x06054b50, 0); eocdExtra.writeUInt16LE(1, 8); eocdExtra.writeUInt16LE(1, 10);
    eocdExtra.writeUInt32LE(cdExtra.length + entryNameR4.length, 12); eocdExtra.writeUInt32LE(cdOffsetExtra, 16);
    const badDeflateOfd = Buffer.concat([lfhExtra, entryNameR4, extraByteComp, cdExtra, entryNameR4, eocdExtra]);
    void validOfdRaw;
    await parseJson(
      await uploadInvoicePOST(
        v2Request(`invoices/${r4InvId}/upload`, {
          credential: 'execute',
          body: { orderId: fixture.orderId, ext: 'ofd', contentBase64: badDeflateOfd.toString('base64') },
        }),
        { params: Promise.resolve({ invoiceId: r4InvId }) },
      ),
      400,
    );
    expect(isMonthlyCreditTermsText('月结 30 天已取消')).toBe(false);
    expect(isMonthlyCreditTermsText('月结不允许')).toBe(false);
    expect(isMonthlyCreditTermsText('无需预付 月结30天')).toBe(true);
  });

  it('supports Tier-3 purchase.confirm_and_pay and purchase.approve on direct-purchase orders (inquiryId null, supplierQuote null) using signed external quote terms', async () => {
    await seedV2Order(); // inquiryId = null, unitPrice = 100, qty = 2, bank_transfer, stockQuantity = -1 (unbatched backorder)
    const orderPending = await readV2Order();
    const acceptAction = orderPending.data.availableActions.find((a: { action: string }) => a.action === 'order.accept');
    expect(acceptAction.blockers, JSON.stringify(acceptAction)).toEqual([]);
    await execV2({
      action: 'order.accept',
      orderId: fixture.orderId,
      idempotencyKey: 'direct-accept-1',
      expectedVersion: acceptAction.expectedVersion,
    }, 200);

    const orderAccepted = await readV2Order();
    const actionMap = new Map<string, { enabled: boolean; expectedVersion?: string }>(
      orderAccepted.data.availableActions.map((a: { action: string; enabled: boolean; expectedVersion?: string }) => [a.action, a]),
    );
    expect(orderAccepted.data.order.inquiryId).toBeNull();
    expect(orderAccepted.data.lines.rows[0].supplierQuote).toBeNull();
    expect(orderAccepted.data.lines.rows[0].canCreatePurchase).toBe(false);
    expect(orderAccepted.data.lines.rows[0].canCreatePurchaseWithAdminApproval).toBe(true);
    expect(actionMap.get('purchase.create_order')?.enabled).toBe(false);
    expect(actionMap.get('purchase.approve')?.enabled).toBe(true);
    expect(actionMap.get('purchase.confirm_and_pay')?.enabled).toBe(true);

    const suppliers = await parseJson(await readSuppliersGET(v2Request('read/suppliers?brandId=' + fixture.brandId)), 200);
    const supplier = suppliers.data.contacts.rows.find((s: { id: string }) => s.id === fixture.contactId);
    const purchaseVer = actionMap.get('purchase.confirm_and_pay')!.expectedVersion!;
    const lineVer = orderAccepted.data.lines.rows[0].expectedVersion as string;
    const validUntilFuture = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const quoteHash = sha256Hex('direct-qq-quote-pdf-v1');
    const bankPayee = 'Synthetic Bank Account Entity Co.';
    const baseSettlement = {
      payee: bankPayee,
      paymentTerms: '先款后货',
      freightTerms: '供方承担常规运费',
      settlementReference: '付款回单:slip-4096.pdf',
      settlementSha256: sha256Hex('bank-slip-4096'),
      coordinationReference: `order:${fixture.orderId}`,
      leadTimeAssessment: 'within_agreement' as const,
      deliveryRoute: 'supplier_to_customer' as const,
    };
    const fullExternalTerms = {
      ...baseSettlement,
      writtenSupplier: fixture.company,
      unitPriceCents: 108400,
      currency: 'CNY' as const,
      taxBasis: 'included' as const,
      leadTime: '3-4个工作日',
      validUntil: validUntilFuture,
      supplierConditions: '含税报价，银行转账全款',
      sourceReference: 'QQ群 · 南京天放.pdf',
      sourceSha256: quoteHash,
      sourceDocumentKind: 'single_item' as const,
    };
    // Wait 1ms so bank payment timestamp is strictly >= order acceptance timestamp
    await new Promise(resolve => setTimeout(resolve, 10));
    const paymentPayload = {
      amountCents: 216800,
      payee: bankPayee,
      bankTrace: 'TRACE-DIRECT-4096',
      occurredAt: new Date().toISOString(),
      reference: '付款回单:slip-4096.pdf',
      referenceSha256: sha256Hex('bank-slip-4096'),
      accountTail4: '4096',
    };

    // 1) L2 purchase.create_order remains blocked when site supplierQuote is null
    const l2Denied = await execV2({
      action: 'purchase.create_order',
      orderId: fixture.orderId,
      orderItemId: fixture.orderItemId,
      supplierContactId: fixture.contactId,
      supplierExpectedVersion: supplier.expectedVersion,
      channel: 'wechat',
      terms: baseSettlement,
      idempotencyKey: 'direct-l2-denied',
      expectedVersion: lineVer,
    }, 409);
    expect(l2Denied.code).toBe('BRAIN_V2_PURCHASE_QUOTE_REQUIRED');

    // 2) Tier-3 confirm_and_pay missing external written quote fields rejects with 409 BRAIN_V2_PURCHASE_QUOTE_REQUIRED
    const missingQuoteErr = await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      lines: [{
        orderItemId: fixture.orderItemId,
        deliveryRoute: 'supplier_to_customer',
        supplierContactId: fixture.contactId,
        supplierExpectedVersion: supplier.expectedVersion,
        channel: 'wechat',
        terms: baseSettlement,
      }],
      payment: paymentPayload,
      idempotencyKey: 'direct-missing-quote',
      expectedVersion: purchaseVer,
    }, 409);
    expect(missingQuoteErr.code).toBe('BRAIN_V2_PURCHASE_QUOTE_REQUIRED');

    // 3) Tier-3 confirm_and_pay with expired validUntil rejects with 409 BRAIN_V2_PURCHASE_QUOTE_CHANGED
    const expiredQuoteErr = await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      lines: [{
        orderItemId: fixture.orderItemId,
        deliveryRoute: 'supplier_to_customer',
        supplierContactId: fixture.contactId,
        supplierExpectedVersion: supplier.expectedVersion,
        channel: 'wechat',
        terms: { ...fullExternalTerms, validUntil: new Date(Date.now() - 86_400_000).toISOString() },
      }],
      payment: paymentPayload,
      idempotencyKey: 'direct-expired-quote',
      expectedVersion: purchaseVer,
    }, 409);
    expect(expiredQuoteErr.code).toBe('BRAIN_V2_PURCHASE_QUOTE_CHANGED');

    // 4) Tier-3 confirm_and_pay with complete external written quote succeeds atomically (PO created + approved + paid)
    const okConfirm = await tier3WithYubiKey({
      action: 'purchase.confirm_and_pay',
      orderId: fixture.orderId,
      lines: [{
        orderItemId: fixture.orderItemId,
        deliveryRoute: 'supplier_to_customer',
        supplierContactId: fixture.contactId,
        supplierExpectedVersion: supplier.expectedVersion,
        channel: 'wechat',
        terms: fullExternalTerms,
      }],
      payment: paymentPayload,
      idempotencyKey: 'direct-confirm-ok',
      expectedVersion: purchaseVer,
    }, 200);
    expect(okConfirm.data.status).toBe('approved');
    expect(okConfirm.data.paidCents).toBe(216800);
    expect(okConfirm.data.totalCents).toBe(216800);
    expect(okConfirm.data.purchaseOrderId).toBeTruthy();

    // 5) Separate direct-purchase order: monthly-credit purchase.approve shows amountCents in challenge humanSummary and succeeds
    const monthlyOrderId = 'ORD-SYNTH-DIRECT-M1';
    const monthlyItemId = 'ITEM-SYNTH-DIRECT-M1';
    configureTier3V2({ targets: [fixture.orderId, monthlyOrderId] });
    await prisma.order.create({
      data: {
        id: monthlyOrderId,
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'pending',
        paymentMethod: 'bank_transfer',
        subtotal: 200,
        total: 200,
        pointsGroupId: fixture.groupId,
        inquiryId: null,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        addressSnapshot: { create: { name: fixture.customer.name, phone: '010-5550123', address: 'Synthetic building', institution: fixture.institution } },
        orderItems: {
          create: {
            id: monthlyItemId,
            position: 0,
            productId: fixture.productId,
            catalogNumber: fixture.catalogNumber,
            name: fixture.product,
            brand: fixture.brand,
            unitPrice: 100,
            quantity: 2,
          },
        },
      },
    });
    const mPending = await parseJson(await readOrderGET(v2Request(`read/orders/${monthlyOrderId}`), { params: Promise.resolve({ id: monthlyOrderId }) }), 200);
    await execV2({
      action: 'order.accept',
      orderId: monthlyOrderId,
      idempotencyKey: 'direct-m-accept',
      expectedVersion: mPending.data.availableActions.find((a: { action: string }) => a.action === 'order.accept').expectedVersion,
    }, 200);
    const mAccepted = await parseJson(await readOrderGET(v2Request(`read/orders/${monthlyOrderId}`), { params: Promise.resolve({ id: monthlyOrderId }) }), 200);
    const approveBody = {
      action: 'purchase.approve',
      orderId: monthlyOrderId,
      lines: [{
        orderItemId: monthlyItemId,
        deliveryRoute: 'supplier_to_libereal',
        supplierContactId: fixture.contactId,
        supplierExpectedVersion: supplier.expectedVersion,
        channel: 'wechat',
        terms: {
          ...fullExternalTerms,
          payee: fixture.company,
          paymentTerms: '月结30天',
          settlementReference: 'rfq:monthly-1',
          settlementSha256: sha256Hex('monthly-quote-1'),
          coordinationReference: `order:${monthlyOrderId}`,
          sourceSha256: sha256Hex('monthly-quote-1'),
          unitPriceCents: 9500,
        },
      }],
      idempotencyKey: 'direct-m-approve',
      expectedVersion: mAccepted.data.availableActions.find((a: { action: string }) => a.action === 'purchase.approve').expectedVersion,
    };
    const mChallenge = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: approveBody })),
      200,
    );
    expect(mChallenge.data.humanSummary.amountCents).toBe(19000);
    authenticatorCounter += 1;
    const mAssertion = buildWebAuthnAssertion({
      challengeId: mChallenge.data.challengeId,
      challenge: mChallenge.data.challenge,
      counter: authenticatorCounter,
    });
    const mApproved = await execV2({ ...approveBody, yubikeyAssertion: mAssertion }, 200);
    expect(mApproved.data.status).toBe('approved');
    expect(mApproved.data.totalCents).toBe(19000);
    expect(mApproved.data.paidCents).toBe(0);
  });

  it('supports multi-YubiKey Tier-3 approval policy with per-key counters, revocation, and fail-closed validation', async () => {
    await setupQuotedAndAcceptedOrder();
    const keyPair2 = makeP256CoseAndKeyPair();
    const keyPair3 = makeP256CoseAndKeyPair();
    const credentialId2 = Buffer.from('synthetic-yubikey-cred-v2-nfc').toString('base64url');
    const credentialId3 = Buffer.from('synthetic-yubikey-cred-v2-unlisted').toString('base64url');
    await prisma.userAuthenticator.create({
      data: {
        id: 'synthetic-v2-yubikey-auth-2',
        userId: fixture.actor.id,
        type: 'passkey',
        credentialId: credentialId2,
        credentialData: JSON.stringify({
          publicKey: keyPair2.coseKey.toString('base64url'),
          counter: 39,
          deviceType: 'singleDevice',
          backedUp: false,
          transports: ['nfc', 'usb'],
        }),
        enabled: true,
      },
    });

    const setMultiApproval = (approval: unknown) => {
      const raw = JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
      const execClient = raw.clients.find((c: { clientId: string }) => c.clientId === 'synthetic-brain-v2-execute');
      execClient.brainV2 = { ...execClient.brainV2, approval };
      vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(raw));
    };

    const orderBefore = await readV2Order();
    const basePayload = {
      action: 'finance.record_cash_posting',
      orderId: fixture.orderId,
      amountCents: 10000,
      payerName: fixture.institution,
      accountTail4: '4321',
      bankTrace: 'TRACE-MULTI-KEY-1',
      occurredAt: new Date().toISOString(),
      reference: 'BANK-MULTI-1',
      sha256: sha256Hex('slip-multi-1'),
      idempotencyKey: 'cash-multi-key-1',
      expectedVersion: orderBefore.data.financeExpectedVersion,
    };

    // Policy parser validation: rejects mixed, empty, >8, duplicate credentialId, duplicate publicKeySha256
    const invalidApprovals = [
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentialId,
        publicKeySha256: keyPair.publicKeySha256,
        credentials: [{ credentialId, publicKeySha256: keyPair.publicKeySha256 }],
      },
      { ownerId: fixture.actor.id, origin: rpOrigin, credentials: [] },
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentials: Array.from({ length: 9 }, (_, i) => ({
          credentialId: Buffer.from(`synthetic-cred-overflow-${i}`).toString('base64url'),
          publicKeySha256: sha256Hex(`fp-overflow-${i}`),
        })),
      },
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentials: [
          { credentialId, publicKeySha256: keyPair.publicKeySha256 },
          { credentialId, publicKeySha256: keyPair2.publicKeySha256 },
        ],
      },
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentials: [
          { credentialId, publicKeySha256: keyPair.publicKeySha256 },
          { credentialId: credentialId2, publicKeySha256: keyPair.publicKeySha256 },
        ],
      },
    ];
    for (const invalid of [
      ...invalidApprovals,
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentials: [{ credentialId, publicKeySha256: keyPair.publicKeySha256, extra: 'bad' }],
      },
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentials: [{ credentialId }],
      },
      {
        ownerId: fixture.actor.id,
        origin: rpOrigin,
        credentials: [null],
      },
    ]) {
      setMultiApproval(invalid);
      const { loadHarnessToolsConfig } = await import('@/lib/harness-tools/auth');
      expect(loadHarnessToolsConfig()).toBeNull();
      const res = await parseJson(
        await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: basePayload })),
        503,
      );
      expect(res.ok).toBe(false);
    }

    // Exact upper bound (8 entries) is accepted by parser
    setMultiApproval({
      ownerId: fixture.actor.id,
      origin: rpOrigin,
      credentials: Array.from({ length: 8 }, (_, i) => ({
        credentialId: Buffer.from(`synthetic-cred-bound-${i}`).toString('base64url'),
        publicKeySha256: sha256Hex(`fp-bound-${i}`),
      })),
    });
    const { loadHarnessToolsConfig: loadConfigCheck } = await import('@/lib/harness-tools/auth');
    expect(loadConfigCheck()).not.toBeNull();

    // Fail-closed integrity: missing DB row or mismatched publicKeySha256 rejects whole approval policy
    setMultiApproval({
      ownerId: fixture.actor.id,
      origin: rpOrigin,
      credentials: [
        { credentialId, publicKeySha256: keyPair.publicKeySha256 },
        { credentialId: credentialId3, publicKeySha256: keyPair3.publicKeySha256 },
      ],
    });
    const missingRow = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: basePayload })),
      403,
    );
    expect(missingRow.code).toBe('BRAIN_V2_YUBIKEY_FORBIDDEN');

    setMultiApproval({
      ownerId: fixture.actor.id,
      origin: rpOrigin,
      credentials: [
        { credentialId, publicKeySha256: keyPair.publicKeySha256 },
        { credentialId: credentialId2, publicKeySha256: 'f'.repeat(64) },
      ],
    });
    const badPin = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: basePayload })),
      403,
    );
    expect(badPin.code).toBe('BRAIN_V2_YUBIKEY_FORBIDDEN');

    // Configure valid dual-key policy
    setMultiApproval({
      ownerId: fixture.actor.id,
      origin: rpOrigin,
      credentials: [
        { credentialId, publicKeySha256: keyPair.publicKeySha256 },
        { credentialId: credentialId2, publicKeySha256: keyPair2.publicKeySha256 },
      ],
    });

    const ch1 = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: basePayload })),
      200,
    );
    expect(ch1.data.allowedCredentialIds).toEqual([credentialId, credentialId2]);

    // Cross-key mismatch (Key 2 credentialId signed by Key 1 private key) -> 403 BRAIN_V2_YUBIKEY_INVALID
    const crossKey = await execV2({
      ...basePayload,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch1.data.challengeId,
        challenge: ch1.data.challenge,
        counter: 40,
        credentialId: credentialId2,
        privateKey: keyPair.privateKey,
      }),
    }, 403);
    expect(crossKey.code).toBe('BRAIN_V2_YUBIKEY_INVALID');

    // Unlisted Key 3 -> 403 BRAIN_V2_YUBIKEY_INVALID
    const unlistedKey = await execV2({
      ...basePayload,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch1.data.challengeId,
        challenge: ch1.data.challenge,
        counter: 1,
        credentialId: credentialId3,
        privateKey: keyPair3.privateKey,
      }),
    }, 403);
    expect(unlistedKey.code).toBe('BRAIN_V2_YUBIKEY_INVALID');

    // Equal counter (39) on Key 2 is rejected before advancing
    const equalCounterKey2 = await execV2({
      ...basePayload,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch1.data.challengeId,
        challenge: ch1.data.challenge,
        counter: 39,
        credentialId: credentialId2,
        privateKey: keyPair2.privateKey,
      }),
    }, 403);
    expect(equalCounterKey2.code).toBe('BRAIN_V2_YUBIKEY_INVALID');

    // Valid Key 2 signature succeeds, advances ONLY Key 2 counter, logs Key 2 authenticator id
    const postedByKey2 = await execV2({
      ...basePayload,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch1.data.challengeId,
        challenge: ch1.data.challenge,
        counter: 40,
        credentialId: credentialId2,
        privateKey: keyPair2.privateKey,
      }),
    }, 200);
    expect(postedByKey2.data.status).toBe('posted');

    const row1AfterKey2 = await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId } });
    const row2AfterKey2 = await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId: credentialId2 } });
    expect(JSON.parse(row1AfterKey2.credentialData!).counter).toBe(0);
    expect(JSON.parse(row2AfterKey2.credentialData!).counter).toBe(40);
    const audit1 = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'harness.brain.v2.executed', targetId: fixture.orderId },
      orderBy: { createdAt: 'desc' },
    });
    expect(JSON.parse(audit1.metadata!).yubikeyAuthenticatorId).toBe(row2AfterKey2.id);

    // Valid Key 1 signature on second posting succeeds, advances ONLY Key 1 counter
    const afterFirst = await readV2Order();
    const payload2 = {
      ...basePayload,
      amountCents: 5000,
      bankTrace: 'TRACE-MULTI-KEY-2',
      reference: 'BANK-MULTI-2',
      sha256: sha256Hex('slip-multi-2'),
      idempotencyKey: 'cash-multi-key-2',
      expectedVersion: afterFirst.data.financeExpectedVersion,
    };
    const ch2 = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: payload2 })),
      200,
    );
    const postedByKey1 = await execV2({
      ...payload2,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch2.data.challengeId,
        challenge: ch2.data.challenge,
        counter: 1,
        credentialId,
        privateKey: keyPair.privateKey,
      }),
    }, 200);
    expect(postedByKey1.data.status).toBe('posted');
    const row1AfterKey1 = await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId } });
    const row2AfterKey1 = await prisma.userAuthenticator.findUniqueOrThrow({ where: { credentialId: credentialId2 } });
    expect(JSON.parse(row1AfterKey1.credentialData!).counter).toBe(1);
    expect(JSON.parse(row2AfterKey1.credentialData!).counter).toBe(40);
    const audit2 = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'harness.brain.v2.executed', targetId: fixture.orderId },
      orderBy: { createdAt: 'desc' },
    });
    expect(JSON.parse(audit2.metadata!).yubikeyAuthenticatorId).toBe(row1AfterKey1.id);

    // Revocation: disable Key 1 AFTER issuing an in-flight challenge
    const afterSecond = await readV2Order();
    const payload3 = {
      ...basePayload,
      amountCents: 5000,
      bankTrace: 'TRACE-MULTI-KEY-3',
      reference: 'BANK-MULTI-3',
      sha256: sha256Hex('slip-multi-3'),
      idempotencyKey: 'cash-multi-key-3',
      expectedVersion: afterSecond.data.financeExpectedVersion,
    };
    const inFlightCh = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: payload3 })),
      200,
    );
    await prisma.userAuthenticator.update({ where: { credentialId }, data: { enabled: false } });

    // In-flight challenge invalidated by changed enabled-credential binding
    const invalidated = await execV2({
      ...payload3,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: inFlightCh.data.challengeId,
        challenge: inFlightCh.data.challenge,
        counter: 41,
        credentialId: credentialId2,
        privateKey: keyPair2.privateKey,
      }),
    }, 409);
    expect(invalidated.code).toBe('BRAIN_V2_CHALLENGE_INVALID_OR_REPLAYED');

    // Disabling Key 1 blocks replaying payload2's receipt (signed by Key 1) even if caller substitutes Key 2 credentialId
    const replayPayload2WithKey1 = await execV2({
      ...payload2,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch2.data.challengeId,
        challenge: ch2.data.challenge,
        counter: 1,
        credentialId,
        privateKey: keyPair.privateKey,
      }),
    }, 403);
    expect(replayPayload2WithKey1.code).toBe('BRAIN_V2_YUBIKEY_INVALID');

    const replayPayload2WithKey2 = await execV2({
      ...payload2,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch2.data.challengeId,
        challenge: ch2.data.challenge,
        counter: 41,
        credentialId: credentialId2,
        privateKey: keyPair2.privateKey,
      }),
    }, 403);
    expect(replayPayload2WithKey2.code).toBe('BRAIN_V2_YUBIKEY_FORBIDDEN');

    // Conflict-recovery catch path enforces approvedBrainV2Credential & per-key replay check
    const originalTx = prisma.$transaction.bind(prisma);
    const txSpy = vi.spyOn(prisma, '$transaction').mockImplementationOnce(async () => {
      throw Object.assign(new Error('serialization conflict'), { code: 'P2034' });
    });
    try {
      const recoveryBlocked = await execV2({
        ...payload2,
        yubikeyAssertion: buildWebAuthnAssertion({
          challengeId: ch2.data.challengeId,
          challenge: ch2.data.challenge,
          counter: 41,
          credentialId: credentialId2,
          privateKey: keyPair2.privateKey,
        }),
      }, 403);
      expect(recoveryBlocked.code).toBe('BRAIN_V2_YUBIKEY_FORBIDDEN');
    } finally {
      txSpy.mockRestore();
      expect(typeof originalTx).toBe('function');
    }

    // Fresh challenge returns ONLY Key 2; Key 1 assertion rejected; Key 2 succeeds
    const ch3 = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: payload3 })),
      200,
    );
    expect(ch3.data.allowedCredentialIds).toEqual([credentialId2]);
    const disabledKey1 = await execV2({
      ...payload3,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch3.data.challengeId,
        challenge: ch3.data.challenge,
        counter: 2,
        credentialId,
        privateKey: keyPair.privateKey,
      }),
    }, 403);
    expect(disabledKey1.code).toBe('BRAIN_V2_YUBIKEY_INVALID');

    const postedAfterRevoke = await execV2({
      ...payload3,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: ch3.data.challengeId,
        challenge: ch3.data.challenge,
        counter: 41,
        credentialId: credentialId2,
        privateKey: keyPair2.privateKey,
      }),
    }, 200);
    expect(postedAfterRevoke.data.status).toBe('posted');

    // Disabling BOTH keys fails closed with 403 BRAIN_V2_YUBIKEY_FORBIDDEN
    await prisma.userAuthenticator.update({ where: { credentialId: credentialId2 }, data: { enabled: false } });
    const bothDisabled = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: payload3 })),
      403,
    );
    expect(bothDisabled.code).toBe('BRAIN_V2_YUBIKEY_FORBIDDEN');
  });
});
