import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as approveChallengePOST } from '@/app/api/internal/harness/v2/approve-challenge/route';
import { POST as executePOST } from '@/app/api/internal/harness/v2/execute/route';
import { GET as readOrderGET } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as readUserDetailGET } from '@/app/api/internal/harness/v2/read/users/[id]/route';
import { prisma } from '@/lib/prisma';
import { closeTestDb, getTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture, seedV2Order, seedV2Records, v2Request } from './harness-brain-v2-fixture';

function makeP256CoseAndKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x?: string; y?: string };
  const x = Buffer.from(jwk.x!, 'base64url');
  const y = Buffer.from(jwk.y!, 'base64url');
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
const credentialId = Buffer.from('synthetic-phase2-yubikey').toString('base64url');
const rpOrigin = fixture.origin;
const rpId = new URL(rpOrigin).hostname;
let authenticatorCounter = 0;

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

function buildAssertion(challengeId: string, challenge: string, counter: number) {
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: 'webauthn.get', challenge, origin: rpOrigin, crossOrigin: false }),
    'utf8',
  );
  const rpHash = createHash('sha256').update(rpId, 'utf8').digest();
  const flags = Buffer.from([0x05]);
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(counter, 0);
  const authenticatorData = Buffer.concat([rpHash, flags, counterBuf]);
  const clientDataHash = createHash('sha256').update(clientDataJSON).digest();
  const signature = sign('sha256', Buffer.concat([authenticatorData, clientDataHash]), {
    key: keyPair.privateKey,
    dsaEncoding: 'der',
  });
  return {
    challengeId,
    credentialId,
    clientDataJSON: clientDataJSON.toString('base64url'),
    authenticatorData: authenticatorData.toString('base64url'),
    signature: signature.toString('base64url'),
  };
}

function configurePhase2(brainV2Override?: Record<string, unknown>) {
  configureV2({ targets: [fixture.orderId, 'ORD-PHASE2-PAID', 'ORD-PHASE2-POST'] });
  const raw = JSON.parse(process.env.LIBEREAL_HARNESS_TOOLS_CONFIG!);
  const execClient = raw.clients.find((c: { clientId: string }) => c.clientId === 'synthetic-brain-v2-execute');
  execClient.brainV2 = {
    ...execClient.brainV2,
    orderExecute: true,
    financeExecute: true,
    pricingExecute: true,
    userReview: true,
    approval: {
      ownerId: fixture.actor.id,
      credentialId,
      publicKeySha256: keyPair.publicKeySha256,
      origin: rpOrigin,
    },
    ...brainV2Override,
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

async function readOrder(orderId = fixture.orderId) {
  return parseJson(
    await readOrderGET(v2Request(`read/orders/${orderId}`), { params: Promise.resolve({ id: orderId }) }),
    200,
  );
}

async function readUser(userId = fixture.customer.id) {
  return parseJson(
    await readUserDetailGET(v2Request(`read/users/${userId}`), { params: Promise.resolve({ id: userId }) }),
    200,
  );
}

async function execV2(body: Record<string, unknown>, expectedStatus?: number) {
  return parseJson(await executePOST(v2Request('execute', { credential: 'execute', body })), expectedStatus);
}

async function tier3WithYubiKey(body: Record<string, unknown>, expectedStatus = 200) {
  const ch = await parseJson(
    await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body })),
    200,
  );
  authenticatorCounter += 1;
  const assertion = buildAssertion(ch.data.challengeId, ch.data.challenge, authenticatorCounter);
  return execV2({ ...body, yubikeyAssertion: assertion }, expectedStatus);
}

beforeEach(async () => {
  clearV2Database();
  ensureUserAuthenticatorTables();
  await prisma.userAuthenticator.deleteMany();
  await seedV2Records();
  authenticatorCounter = 0;
  await prisma.userAuthenticator.create({
    data: {
      id: 'synthetic-phase2-auth',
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
    },
  });
  configurePhase2();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await closeTestDb();
});

describe('Harness v2 Phase 2 Tier-3 actions (cancel/close order, user pricing/tier, credit account)', () => {
  it('blocks all 3 actions without YubiKey assertion (403 TIER3_YUBIKEY_REQUIRED)', async () => {
    await seedV2Order();
    const order = await readOrder();
    const user = await readUser();
    const noKey1 = await execV2({
      action: 'order.cancel_or_close',
      orderId: fixture.orderId,
      status: 'cancelled',
      reason: '客户撤单',
      expectedVersion: order.data.expectedVersion,
      idempotencyKey: 'p2-nokey-cancel',
    }, 403);
    expect(noKey1.code).toBe('TIER3_YUBIKEY_REQUIRED');

    const noKey2 = await execV2({
      action: 'user.update_pricing_and_tier',
      userId: fixture.customer.id,
      tier: 'tier-2',
      reason: '年度调级',
      expectedVersion: user.data.expectedVersion,
      idempotencyKey: 'p2-nokey-tier',
    }, 403);
    expect(noKey2.code).toBe('TIER3_YUBIKEY_REQUIRED');

    const noKey3 = await execV2({
      action: 'user.update_credit_account',
      userId: fixture.customer.id,
      paymentTermDays: 45,
      reason: '调整账期',
      expectedVersion: user.data.creditExpectedVersion,
      idempotencyKey: 'p2-nokey-credit',
    }, 403);
    expect(noKey3.code).toBe('TIER3_YUBIKEY_REQUIRED');
  });

  it('cancels an unpaid pending order with cleanup, replay protection, and blocks paid orders / forbidden targets', async () => {
    await seedV2Order();
    await prisma.order.update({
      where: { id: fixture.orderId },
      data: { status: 'pending', paidAt: null },
    });
    const order = await readOrder();
    const cancelAction = order.data.availableActions.find((a: { action: string }) => a.action === 'order.cancel_or_close');
    expect(cancelAction).toMatchObject({ riskTier: 3, enabled: true });

    // Policy deny when orderExecute/financeExecute disabled and orderId not allowlisted
    configurePhase2({ orderExecute: false, financeExecute: false, orderIds: ['ORD-OTHER-ALLOWLISTED'] });
    const denyRes = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'order.cancel_or_close',
          orderId: fixture.orderId,
          status: 'cancelled',
          reason: '无权取消',
          expectedVersion: order.data.expectedVersion,
          idempotencyKey: 'p2-cancel-deny',
        },
      })),
      403,
    );
    expect(denyRes.code).toBe('BRAIN_V2_TARGET_FORBIDDEN');
    configurePhase2();

    // Version conflict
    await tier3WithYubiKey({
      action: 'order.cancel_or_close',
      orderId: fixture.orderId,
      status: 'cancelled',
      reason: '版本过期',
      expectedVersion: 'a'.repeat(64),
      idempotencyKey: 'p2-cancel-stale',
    }, 409);

    // Paid order blocked (distinct item ID avoids PK collision with fixture.orderItemId)
    await prisma.order.create({
      data: {
        id: 'ORD-PHASE2-PAID',
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'confirmed',
        paymentMethod: 'alipay',
        paidAt: new Date(),
        subtotal: 200,
        total: 200,
        pointsGroupId: fixture.groupId,
        organizationId: fixture.organizationId,
        ownerScope: 'organization',
        addressSnapshot: { create: { name: fixture.customer.name, phone: '010-5550123', address: 'Synthetic paid order', institution: fixture.institution } },
        orderItems: {
          create: {
            id: 'item-phase2-paid-1',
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
    const paidOrder = await readOrder('ORD-PHASE2-PAID');
    expect(paidOrder.data.availableActions.find((a: { action: string }) => a.action === 'order.cancel_or_close')?.enabled).toBe(false);
    const paidRes = await tier3WithYubiKey({
      action: 'order.cancel_or_close',
      orderId: 'ORD-PHASE2-PAID',
      status: 'cancelled',
      reason: '尝试取消已付订单',
      expectedVersion: paidOrder.data.expectedVersion,
      idempotencyKey: 'p2-cancel-paid',
    }, 409);
    expect(paidRes.code).toBe('PAID_ORDER_REFUND_REQUIRED');

    // Valid cancellation + idempotent replay
    const body = {
      action: 'order.cancel_or_close',
      orderId: fixture.orderId,
      status: 'cancelled',
      reason: '客户重复下单取消',
      expectedVersion: order.data.expectedVersion,
      idempotencyKey: 'p2-cancel-ok-1',
    };
    const ch = await parseJson(await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body })), 200);
    authenticatorCounter += 1;
    const assertion = buildAssertion(ch.data.challengeId, ch.data.challenge, authenticatorCounter);
    const ok = await execV2({ ...body, yubikeyAssertion: assertion }, 200);
    expect(ok.data.riskTier).toBe(3);
    expect(ok.data.status).toBe('cancelled');
    expect(ok.data.orderId).toBe(fixture.orderId);

    const updatedOrder = await prisma.order.findUniqueOrThrow({ where: { id: fixture.orderId } });
    expect(updatedOrder.status).toBe('cancelled');
    const history = await prisma.orderStatusHistory.findMany({ where: { orderId: fixture.orderId, toStatus: 'cancelled' } });
    expect(history.length).toBeGreaterThanOrEqual(1);

    // Replay returns idempotentReplay: true
    const replay = await execV2({ ...body, yubikeyAssertion: assertion }, 200);
    expect(replay.data.idempotentReplay).toBe(true);

    // Challenge reuse on a different idempotencyKey fails
    const reuse = await execV2({ ...body, idempotencyKey: 'p2-cancel-reuse', yubikeyAssertion: assertion }, 409);
    expect(reuse.code).toBe('BRAIN_V2_CHALLENGE_INVALID_OR_REPLAYED');
  });

  it('updates customer tier, discountRate, brandDiscounts, and discount template with UserTierHistory audit', async () => {
    await prisma.discountTemplate.create({
      data: {
        id: 'dt-phase2-vip',
        name: '高校协议模板',
        discountRate: 0.9,
        brandDiscounts: JSON.stringify({ [fixture.brand]: 0.85 }),
      },
    });
    const userBefore = await readUser();
    expect(userBefore.data.availableTiers).toContain('tier-2');
    expect(userBefore.data.creditExpectedVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(userBefore.data.availableActions.some((a: { action: string; riskTier?: number }) => a.action === 'user.update_pricing_and_tier' && a.riskTier === 3)).toBe(true);

    // Empty patch rejected at challenge step
    const emptyRes = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'user.update_pricing_and_tier',
          userId: fixture.customer.id,
          reason: '空更新',
          expectedVersion: userBefore.data.expectedVersion,
          idempotencyKey: 'p2-tier-empty',
        },
      })),
      400,
    );
    expect(emptyRes.code).toBe('INVALID_BRAIN_V2_REQUEST');

    // Conflicting sourceTemplateId + discountRate rejected
    const conflictTpl = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'user.update_pricing_and_tier',
          userId: fixture.customer.id,
          sourceTemplateId: 'dt-phase2-vip',
          discountRate: 0.85,
          reason: '模板与手工折扣冲突',
          expectedVersion: userBefore.data.expectedVersion,
          idempotencyKey: 'p2-tier-tpl-conflict',
        },
      })),
      400,
    );
    expect(conflictTpl.code).toBe('INVALID_BRAIN_V2_REQUEST');

    // Admin account rejected
    const adminRes = await tier3WithYubiKey({
      action: 'user.update_pricing_and_tier',
      userId: fixture.actor.id,
      tier: 'tier-2',
      reason: '误改管理员',
      expectedVersion: userBefore.data.expectedVersion,
      idempotencyKey: 'p2-tier-admin',
    }, 403);
    expect(adminRes.code).toBe('ADMIN_USER_FORBIDDEN');

    // Missing template -> 404
    const missTpl = await tier3WithYubiKey({
      action: 'user.update_pricing_and_tier',
      userId: fixture.customer.id,
      sourceTemplateId: 'dt-non-existent',
      reason: '不存在的模板',
      expectedVersion: userBefore.data.expectedVersion,
      idempotencyKey: 'p2-tier-tpl-404',
    }, 404);
    expect(missTpl.code).toBe('DISCOUNT_TEMPLATE_NOT_FOUND');

    // Valid tier + brandDiscounts + discountRate update
    const ok = await tier3WithYubiKey({
      action: 'user.update_pricing_and_tier',
      userId: fixture.customer.id,
      tier: 'tier-2',
      discountRate: 0.88,
      brandDiscounts: { CST: 0.8 },
      reason: '大客户协议调价',
      expectedVersion: userBefore.data.expectedVersion,
      idempotencyKey: 'p2-tier-ok',
    }, 200);
    expect(ok.data.status).toBe('saved');
    expect(ok.data.tier).toBe('tier-2');

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: fixture.customer.id } });
    expect(dbUser.tier).toBe('tier-2');
    expect(dbUser.discountRate).toBe(0.88);
    expect(JSON.parse(dbUser.brandDiscounts ?? '{}')).toEqual({ CST: 0.8 });
    const tierHist = await prisma.userTierHistory.findMany({ where: { userId: fixture.customer.id } });
    expect(tierHist.length).toBe(1);
    expect(tierHist[0]!.toTier).toBe('tier-2');

    // Applying template updates discountRate, brandDiscounts & sourceTemplateId
    const userMid = await readUser();
    const tplOk = await tier3WithYubiKey({
      action: 'user.update_pricing_and_tier',
      userId: fixture.customer.id,
      sourceTemplateId: 'dt-phase2-vip',
      reason: '套用模板',
      expectedVersion: userMid.data.expectedVersion,
      idempotencyKey: 'p2-tier-tpl-ok',
    }, 200);
    expect(tplOk.data.status).toBe('saved');
    const dbAfterTpl = await prisma.user.findUniqueOrThrow({ where: { id: fixture.customer.id } });
    expect(dbAfterTpl.sourceTemplateId).toBe('dt-phase2-vip');
    expect(dbAfterTpl.discountRate).toBe(0.9);
    expect(JSON.parse(dbAfterTpl.brandDiscounts ?? '{}')).toEqual({ [fixture.brand]: 0.85 });
  });

  it('updates customer credit account using creditExpectedVersion and enforces temporaryUntil', async () => {
    const userBefore = await readUser();
    // Using user.expectedVersion instead of creditExpectedVersion MUST fail 409!
    if (userBefore.data.expectedVersion !== userBefore.data.creditExpectedVersion) {
      const wrongVer = await tier3WithYubiKey({
        action: 'user.update_credit_account',
        userId: fixture.customer.id,
        paymentTermDays: 60,
        reason: '错用版本戳',
        expectedVersion: userBefore.data.expectedVersion,
        idempotencyKey: 'p2-credit-wrong-ver',
      }, 409);
      expect(wrongVer.code).toBe('BRAIN_V2_VERSION_CONFLICT');
    }

    // temporaryLimit > 0 without temporaryUntil -> 400 TEMPORARY_UNTIL_REQUIRED
    const noUntil = await tier3WithYubiKey({
      action: 'user.update_credit_account',
      userId: fixture.customer.id,
      temporaryLimit: 20000,
      reason: '缺临时到期日',
      expectedVersion: userBefore.data.creditExpectedVersion,
      idempotencyKey: 'p2-credit-no-until',
    }, 400);
    expect(noUntil.code).toBe('TEMPORARY_UNTIL_REQUIRED');

    // Valid credit account adjustment
    const ok = await tier3WithYubiKey({
      action: 'user.update_credit_account',
      userId: fixture.customer.id,
      overrideLimit: 50000,
      temporaryLimit: 10000,
      temporaryUntil: '2027-06-30',
      paymentTermDays: 60,
      status: 'active',
      reason: '课题组授信审批',
      expectedVersion: userBefore.data.creditExpectedVersion,
      idempotencyKey: 'p2-credit-ok',
    }, 200);
    expect(ok.data.riskTier).toBe(3);
    expect(ok.data.status).toBe('saved');
    expect(ok.data.creditAccountId).toBeTruthy();

    const userAfter = await readUser();
    expect(userAfter.data.creditExpectedVersion).toBe(ok.data.newVersion);
    const txRows = await prisma.creditTransaction.findMany({ where: { userId: fixture.customer.id, type: 'admin_adjust' } });
    expect(txRows.length).toBeGreaterThanOrEqual(1);
    const dbCredit = await prisma.creditAccount.findUniqueOrThrow({ where: { userId: fixture.customer.id } });
    expect(dbCredit.overrideLimit).toBe(50000);
    expect(dbCredit.temporaryLimit).toBe(10000);
    expect(dbCredit.paymentTermDays).toBe(60);

    // AuditLog records CreditAccount.id as targetId and user detail surfaces it
    const creditAudit = await prisma.auditLog.findFirstOrThrow({
      where: { targetType: 'CreditAccount', targetId: dbCredit.id },
    });
    expect(creditAudit.id).toBe(ok.data.auditLogId);
    expect(userAfter.data.auditLogs.rows.some((a: { id: string }) => a.id === creditAudit.id)).toBe(true);
  });

  it('keeps order.cancel_or_close availability in sync with after-sale/shipment/parcel/Alipay guards and cancels post-delivery orders cleanly', async () => {
    await seedV2Order();
    await prisma.order.update({
      where: { id: fixture.orderId },
      data: { status: 'confirmed', paymentMethod: 'bank_transfer', paidAt: null },
    });
    // Cancelled shipment alone must NOT disable cancel_or_close
    await prisma.shipment.create({
      data: { id: 'ship-cancelled-1', orderId: fixture.orderId, status: 'cancelled' },
    });
    let order = await readOrder();
    expect(order.data.availableActions.find((a: { action: string }) => a.action === 'order.cancel_or_close')?.enabled).toBe(true);
    expect(order.data.workbenchProjection.nextRecommendedActions.some((a: { action: string }) => a.action === 'order.cancel_or_close')).toBe(false);

    // Open after-sale disables cancel_or_close
    await prisma.afterSaleCase.create({
      data: {
        id: 'as-open-1',
        orderId: fixture.orderId,
        orderItemId: fixture.orderItemId,
        quantity: 1,
        issue: 'quality',
        channel: 'email',
        report: '试剂外观异常',
        reportedAt: new Date(),
        sourceReference: 'synthetic-as-ref',
        sourceSha256: 'a'.repeat(64),
        sourceRow: 1,
        sourceKey: 'as-open-1-src',
        createdBy: fixture.actor.id,
        customerState: 'reported',
        supplierState: 'unreviewed',
      },
    });
    order = await readOrder();
    expect(order.data.availableActions.find((a: { action: string }) => a.action === 'order.cancel_or_close')?.enabled).toBe(false);
    await prisma.afterSaleCase.delete({ where: { id: 'as-open-1' } });

    // Cancel confirmed post-delivery order with open receivable releases credit
    await prisma.accountReceivable.create({
      data: {
        orderId: fixture.orderId,
        userId: fixture.customer.id,
        amount: 200,
        status: 'open',
        confirmedAt: new Date(),
        dueAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await prisma.creditAccount.update({
      where: { userId: fixture.customer.id },
      data: { usedAmount: 200 },
    });
    await prisma.creditTransaction.create({
      data: {
        userId: fixture.customer.id,
        orderId: fixture.orderId,
        type: 'reserve',
        amount: 200,
        balanceAfter: 200,
        reason: '下单预占',
      },
    });
    order = await readOrder();
    expect(order.data.availableActions.find((a: { action: string }) => a.action === 'order.cancel_or_close')?.enabled).toBe(true);
    const res = await tier3WithYubiKey({
      action: 'order.cancel_or_close',
      orderId: fixture.orderId,
      status: 'cancelled',
      reason: '账期订单撤销',
      expectedVersion: order.data.expectedVersion,
      idempotencyKey: 'p2-cancel-post-delivery',
    }, 200);
    expect(res.data.status).toBe('cancelled');
    const receivable = await prisma.accountReceivable.findUniqueOrThrow({ where: { orderId: fixture.orderId } });
    expect(receivable.status).toBe('cancelled');
    const credit = await prisma.creditAccount.findUniqueOrThrow({ where: { userId: fixture.customer.id } });
    expect(credit.usedAmount).toBe(0);
  });
});
