import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as knocketKbGET } from '@/app/api/internal/harness/knocket/public-kb/route';
import { POST as approveChallengePOST } from '@/app/api/internal/harness/v2/approve-challenge/route';
import { POST as executePOST } from '@/app/api/internal/harness/v2/execute/route';
import { GET as marketingGET } from '@/app/api/internal/harness/v2/read/marketing/route';
import { GET as orderGET } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { GET as publicKbGET } from '@/app/api/internal/harness/v2/read/public-kb/route';
import { loadHarnessToolsConfig, sha256Hex } from '@/lib/harness-tools/auth';
import { assertPublicKbContentClean } from '@/lib/harness-tools/brain-v2-wave3-helpers';
import { prisma } from '@/lib/prisma';
import { NextRequest } from 'next/server';
import { closeTestDb, getTestDb } from './db-helpers';
import { clearV2Database, fixture, seedV2Order, seedV2Records, v2Request } from './harness-brain-v2-fixture';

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
const credentialId = Buffer.from('synthetic-wave3-yubikey').toString('base64url');
const rpOrigin = fixture.origin;
const rpId = new URL(rpOrigin).hostname;
let authenticatorCounter = 0;

function buildWebAuthnAssertion(options: { challengeId: string; challenge: string; counter: number }) {
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin: rpOrigin, crossOrigin: false }),
    'utf8',
  );
  const rpHash = createHash('sha256').update(rpId, 'utf8').digest();
  const flags = Buffer.from([0x05]);
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(options.counter, 0);
  const authenticatorData = Buffer.concat([rpHash, flags, counterBuf]);
  const clientDataHash = createHash('sha256').update(clientDataJSON).digest();
  const signature = sign('sha256', Buffer.concat([authenticatorData, clientDataHash]), {
    key: keyPair.privateKey,
    dsaEncoding: 'der',
  });
  return {
    challengeId: options.challengeId,
    credentialId,
    clientDataJSON: clientDataJSON.toString('base64url'),
    authenticatorData: authenticatorData.toString('base64url'),
    signature: signature.toString('base64url'),
  };
}

function ensureWave3Tables() {
  const db = getTestDb();
  for (const file of [
    'prisma/migrations/20260807100000_add_unified_authenticator_tables/migration.sql',
    'prisma/migrations/20260808090000_add_organization_rbac_tables/migration.sql',
    'prisma/migrations/20260809130000_add_member_permission_overrides/migration.sql',
    'prisma/migrations/20261030110000_add_promotion_catalog_selection/migration.sql',
  ]) {
    const sql = readFileSync(file, 'utf8')
      .replaceAll('CREATE TABLE "', 'CREATE TABLE IF NOT EXISTS "')
      .replaceAll('CREATE UNIQUE INDEX "', 'CREATE UNIQUE INDEX IF NOT EXISTS "')
      .replaceAll('CREATE INDEX "', 'CREATE INDEX IF NOT EXISTS "');
    db.exec(sql);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS "SecurityEvent" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "userId" TEXT,
      "eventType" TEXT NOT NULL,
      "ip" TEXT,
      "userAgent" TEXT,
      "metadata" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SecurityEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
    );
    DELETE FROM "SecurityEvent";
    DELETE FROM "TransientEntry";
    DELETE FROM "PromotionCatalogSelection";
    DELETE FROM "PromotionProduct";
    DELETE FROM "Promotion";
    DELETE FROM "CouponInstance";
    DELETE FROM "Coupon";
    DELETE FROM "PointsRedemption";
    DELETE FROM "PointsProduct";
    DELETE FROM "PointsLog";
    DELETE FROM "Notification";
  `);
}

function configureWave3(options?: {
  region?: 'cn' | 'intl';
  policyOverrides?: Record<string, unknown>;
  extraClients?: unknown[];
}) {
  vi.stubEnv('AUTH_URL', rpOrigin);
  vi.stubEnv('AUTH_SECRET', 'synthetic-wave3-auth-secret');
  const region = options?.region ?? 'cn';
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled: true,
    environment: 'staging',
    clients: [
      {
        clientId: 'synthetic-brain-v2-read',
        tokenSha256: sha256Hex('synthetic-brain-v2-read-secret'),
        allowedRegions: [region],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.read', 'harness.knocket.read'],
      },
      {
        clientId: 'synthetic-brain-v2-execute',
        tokenSha256: sha256Hex('synthetic-brain-v2-execute-secret'),
        allowedRegions: [region],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.execute'],
        brainV2: {
          actorId: fixture.actor.id,
          marketingExecute: true,
          contentExecute: true,
          orderExecute: true,
          afterSaleExecute: true,
          approval: {
            ownerId: fixture.actor.id,
            credentialId,
            publicKeySha256: keyPair.publicKeySha256,
            origin: rpOrigin,
          },
          ...options?.policyOverrides,
        },
      },
      ...(options?.extraClients ?? []),
    ],
  }));
}

async function parseJson(response: Response, expectedStatus?: number) {
  const payload = await response.json();
  if (expectedStatus !== undefined) {
    expect(response.status, JSON.stringify(payload)).toBe(expectedStatus);
  }
  return payload;
}

async function execV2(body: Record<string, unknown>, expectedStatus?: number) {
  return parseJson(await executePOST(v2Request('execute', { credential: 'execute', body })), expectedStatus);
}

async function tier3Exec(body: Record<string, unknown>, expectedStatus = 200) {
  const ch = await parseJson(
    await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body })),
    200,
  );
  authenticatorCounter += 1;
  const assertion = buildWebAuthnAssertion({
    challengeId: ch.data.challengeId,
    challenge: ch.data.challenge,
    counter: authenticatorCounter,
  });
  return {
    challenge: ch.data,
    response: await execV2({ ...body, yubikeyAssertion: assertion }, expectedStatus),
  };
}

describe('Harness Brain V2 Wave 3 (D7 marketing/content, D5 order ops, D8 after-sale/public KB)', () => {
  beforeEach(async () => {
    clearV2Database();
    ensureWave3Tables();
    vi.unstubAllEnvs();
    configureWave3();
    authenticatorCounter = 0;
    await seedV2Records();
    await prisma.userAuthenticator.create({
      data: {
        id: 'synthetic-wave3-auth-row',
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
        name: 'Synthetic Wave 3 YubiKey',
        enabled: true,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  it('enforces single-region writer rule for marketingExecute and contentExecute', () => {
    for (const flag of ['marketingExecute', 'contentExecute'] as const) {
      configureWave3({
        region: 'cn',
        extraClients: [{
          clientId: `synthetic-intl-${flag}`,
          tokenSha256: sha256Hex(`synthetic-intl-${flag}-secret`),
          allowedRegions: ['intl'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          scopes: ['harness.brain.v2.execute'],
          brainV2: { actorId: fixture.actor.id, [flag]: true },
        }],
      });
      expect(loadHarnessToolsConfig()).toBeNull();
    }
    configureWave3({ region: 'cn' });
    expect(loadHarnessToolsConfig()?.enabled).toBe(true);
  });

  it('creates/updates promotion drafts via Prisma, checks case-insensitive code conflicts, activates/pauses, and blocks SKU overlap', async () => {
    const startsAt = new Date(Date.now() + 60_000).toISOString();
    const endsAt = new Date(Date.now() + 86_400_000 * 7).toISOString();

    const created = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-create-1',
      name: '年底实验试剂专场',
      code: 'winter-2026',
      type: 'discount_rate',
      value: 0.85,
      startsAt,
      endsAt,
      products: [{ productId: fixture.productId, variantId: null, groupKey: 'main' }],
    }, 200);
    expect(created.data.status).toBe('created');
    const promoId = created.data.promotionId as string;
    const v1 = created.data.newVersion as string;

    // Case-insensitive code collision on another draft
    const dupCode = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-dup-code',
      name: '重码冲突测试',
      code: 'WINTER-2026',
      type: 'discount_rate',
      value: 0.9,
      startsAt,
      endsAt,
      products: [{ productId: fixture.productId, variantId: null, groupKey: 'main' }],
    }, 409);
    expect(dupCode.code).toBe('PROMOTION_CODE_CONFLICT');

    // Replay returns cached receipt
    const replay = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-create-1',
      name: '年底实验试剂专场',
      code: 'winter-2026',
      type: 'discount_rate',
      value: 0.85,
      startsAt,
      endsAt,
      products: [{ productId: fixture.productId, variantId: null, groupKey: 'main' }],
    }, 200);
    expect(replay.data.idempotentReplay).toBe(true);

    // Update draft & reject no-op
    const noOp = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-noop',
      promotionId: promoId,
      expectedVersion: v1,
      name: '年底实验试剂专场',
    }, 400);
    expect(noOp.code).toBe('NO_EFFECTIVE_CHANGE');

    const updated = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-update-1',
      promotionId: promoId,
      expectedVersion: v1,
      name: '年底实验试剂精选专场',
      value: 0.8,
    }, 200);
    expect(updated.data.status).toBe('updated');
    const v2 = updated.data.newVersion as string;

    // Activate promotion
    const activated = await execV2({
      action: 'marketing.set_promotion_status',
      idempotencyKey: 'w3-promo-activate-1',
      promotionId: promoId,
      expectedVersion: v2,
      status: 'active',
    }, 200);
    expect(activated.data.status).toBe('active');
    const v3 = activated.data.newVersion as string;

    // Active promotion cannot be edited directly
    const editActive = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-edit-active',
      promotionId: promoId,
      expectedVersion: v3,
      name: '非法改在线',
    }, 400);
    expect(editActive.code).toBe('PROMOTION_PAUSE_BEFORE_EDIT');

    // Second overlapping promotion cannot activate on same SKU
    const second = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-promo-create-2',
      name: '重叠专场',
      type: 'discount_rate',
      value: 0.75,
      startsAt,
      endsAt,
      products: [{ productId: fixture.productId, variantId: null, groupKey: 'main' }],
    }, 200);
    const conflict = await execV2({
      action: 'marketing.set_promotion_status',
      idempotencyKey: 'w3-promo-activate-conflict',
      promotionId: second.data.promotionId,
      expectedVersion: second.data.newVersion,
      status: 'active',
    }, 409);
    expect(conflict.code).toBe('PROMOTION_SKU_CONFLICT');

    // Marketing read returns extended fields & productsHasMore
    const readRes = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    const row = readRes.data.promotions.rows.find((r: { id: string }) => r.id === promoId);
    expect(row).toMatchObject({ rawStatus: 'active', productsHasMore: false, expectedVersion: v3 });
  });

  it('blocks L2 review on unrestricted coupons and enforces Tier-3 YubiKey safety redlines', async () => {
    const unrestricted = await prisma.coupon.create({
      data: {
        id: 'coup-unrestricted-1',
        name: '无门槛 50 元券',
        type: 'unrestricted',
        threshold: 0,
        discount: 50,
        stackable: true,
        requiresApproval: true,
        approvalStatus: 'pending',
        maxUses: 100,
      },
    });
    const pendingInst = await prisma.couponInstance.create({
      data: {
        id: 'inst-pending-1',
        couponId: unrestricted.id,
        code: 'FREE50-PEND',
        status: 'pending',
        issueApprovalStatus: 'pending',
      },
    });
    const usedInst = await prisma.couponInstance.create({
      data: {
        id: 'inst-used-1',
        couponId: unrestricted.id,
        code: 'FREE50-USED',
        status: 'used',
        issueApprovalStatus: 'approved',
      },
    });

    const mkt = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    const couponView = mkt.data.coupons.rows.find((r: { id: string }) => r.id === unrestricted.id);
    expect(couponView.availableActions[0]).toMatchObject({ action: 'marketing.approve_coupon', riskTier: 3 });
    const instView = couponView.pendingInstances.find((i: { id: string }) => i.id === pendingInst.id);
    expect(instView).toBeTruthy();

    // L2 must reject unrestricted coupon template & instance
    const l2Blocked = await execV2({
      action: 'marketing.review_standard_coupon',
      idempotencyKey: 'w3-l2-blocked-unres',
      targetKind: 'template',
      couponId: unrestricted.id,
      decision: 'approve',
      expectedVersion: couponView.expectedVersion,
    }, 403);
    expect(l2Blocked.code).toBe('UNRESTRICTED_COUPON_REQUIRES_TIER3');

    // Tier-3 YubiKey approves template
    const { response: approveTpl } = await tier3Exec({
      action: 'marketing.approve_coupon',
      idempotencyKey: 'w3-t3-approve-tpl',
      targetKind: 'template',
      couponId: unrestricted.id,
      decision: 'approve',
      expectedVersion: couponView.expectedVersion,
      reason: '负责人确认年底无门槛券模板',
    }, 200);
    expect(approveTpl.data.approvalStatus).toBe('approved');

    // Tier-3 YubiKey approves pending instance
    const { response: approveInst } = await tier3Exec({
      action: 'marketing.approve_coupon',
      idempotencyKey: 'w3-t3-approve-inst',
      targetKind: 'instance',
      couponId: unrestricted.id,
      instanceId: pendingInst.id,
      decision: 'approve',
      expectedVersion: instView.expectedVersion,
      reason: '确认定向发放给重点课题组',
    }, 200);
    expect(approveInst.data.status).toBe('approved');

    // Cannot approve already-approved instance again
    const { response: resurrect } = await tier3Exec({
      action: 'marketing.approve_coupon',
      idempotencyKey: 'w3-t3-resurrect',
      targetKind: 'instance',
      couponId: unrestricted.id,
      instanceId: pendingInst.id,
      decision: 'approve',
      expectedVersion: approveInst.data.newVersion,
      reason: '重复批准测试',
    }, 409);
    expect(resurrect.code).toBe('COUPON_INSTANCE_NOT_PENDING');

    // Cannot reject used instance (read version first)
    const { brainV2CouponInstanceVersion } = await import('@/lib/harness-tools/brain-v2-wave3-helpers');
    const usedVersion = brainV2CouponInstanceVersion(usedInst);
    const { response: rejectUsed } = await tier3Exec({
      action: 'marketing.approve_coupon',
      idempotencyKey: 'w3-t3-reject-used',
      targetKind: 'instance',
      couponId: unrestricted.id,
      instanceId: usedInst.id,
      decision: 'reject',
      expectedVersion: usedVersion,
      reason: '已核销不可驳回',
    }, 409);
    expect(rejectUsed.code).toBe('COUPON_ALREADY_USED');
  });

  it('fulfills points redemptions and atomically refunds points & stock on cancellation', async () => {
    const nowMs = Date.now();
    getTestDb().prepare(
      'INSERT INTO "PointsProduct" ("id", "name", "pointsCost", "stock", "category", "isActive", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
    ).run('pp-1', '移液器支架', 500, 5, 'labware', nowMs, nowMs);
    const product = await prisma.pointsProduct.findUniqueOrThrow({ where: { id: 'pp-1' } });
    const redemption = await prisma.pointsRedemption.create({
      data: {
        id: 'red-1',
        userId: fixture.customer.id,
        productId: product.id,
        productName: product.name,
        pointsCost: 500,
        status: 'pending',
      },
    });
    const mkt = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    const view = mkt.data.pointsAndWechat.pendingRedemptions.find((r: { id: string }) => r.id === redemption.id);
    expect(view.expectedVersion).toMatch(/^[a-f0-9]{64}$/);

    const shipped = await execV2({
      action: 'marketing.fulfill_points_redemption',
      idempotencyKey: 'w3-red-ship',
      redemptionId: redemption.id,
      expectedVersion: view.expectedVersion,
      status: 'shipped',
      trackingNumber: 'SF1234567890',
      adminNote: '已发出',
    }, 200);
    expect(shipped.data.status).toBe('shipped');

    // Now visible under inProgressRedemptions
    const mkt2 = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    expect(mkt2.data.pointsAndWechat.inProgressRedemptions.some((r: { id: string }) => r.id === redemption.id)).toBe(true);

    const cancelled = await execV2({
      action: 'marketing.fulfill_points_redemption',
      idempotencyKey: 'w3-red-cancel',
      redemptionId: redemption.id,
      expectedVersion: shipped.data.newVersion,
      status: 'cancelled',
      adminNote: '客户申请取消',
    }, 200);
    expect(cancelled.data.status).toBe('cancelled');

    const [user, pp, logs, notes] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: fixture.customer.id }, select: { rebatePoints: true } }),
      prisma.pointsProduct.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true } }),
      prisma.pointsLog.findMany({ where: { relatedId: redemption.id } }),
      prisma.notification.findMany({ where: { email: fixture.customer.email } }),
    ]);
    expect(user.rebatePoints).toBe(500);
    expect(pp.stock).toBe(6);
    expect(logs).toHaveLength(1);
    expect(notes).toHaveLength(1);

    // Locked after points returned
    const reopen = await execV2({
      action: 'marketing.fulfill_points_redemption',
      idempotencyKey: 'w3-red-reopen',
      redemptionId: redemption.id,
      expectedVersion: cancelled.data.newVersion,
      status: 'completed',
    }, 409);
    expect(reopen.code).toBe('POINTS_REDEMPTION_LOCKED');
  });

  it('persists WeChat article drafts in TransientEntry and surfaces them in read/marketing', async () => {
    const bodyMd = '# 抗体保存指南\n\n' + '实验对照与分装要点说明。'.repeat(20);
    const created = await execV2({
      action: 'marketing.upsert_wechat_article_draft',
      idempotencyKey: 'w3-wc-create',
      title: 'Antibody Storage Guide',
      summary: '面向科研人员的抗体保存要点',
      bodyMarkdown: bodyMd,
      cover: '099-cover.png',
      issue: '第99期',
      scheduledDate: '2027-01-15',
      wechatUrl: '',
    }, 200);
    expect(created.data.status).toBe('created');
    const slug = created.data.slug as string;
    expect(slug).toMatch(/^\d{3,}-/);

    const mkt = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    const draft = mkt.data.pointsAndWechat.wechatArticles.find((a: { slug: string }) => a.slug === slug);
    expect(draft).toMatchObject({ source: 'db_draft', status: 'scheduled', title: 'Antibody Storage Guide' });

    // Invalid internal URL blocked
    const badUrl = await execV2({
      action: 'marketing.upsert_wechat_article_draft',
      idempotencyKey: 'w3-wc-bad-url',
      slug,
      expectedVersion: created.data.newVersion,
      wechatUrl: 'https://100.100.100.200/latest/meta-data',
    }, 400);
    expect(badUrl.code).toBe('INVALID_WECHAT_URL');

    const updated = await execV2({
      action: 'marketing.upsert_wechat_article_draft',
      idempotencyKey: 'w3-wc-update',
      slug,
      expectedVersion: created.data.newVersion,
      title: 'Antibody Storage Guide v2',
      publishedDate: '2027-01-16',
    }, 200);
    expect(updated.data.status).toBe('updated');
  });

  it('updates shipping address before dispatch with undispatched PO list, blocks after dispatch, archives settled orders, and opens after-sale cases', async () => {
    await seedV2Order();
    await prisma.order.update({ where: { id: fixture.orderId }, data: { status: 'confirmed' } });
    const nowIso = new Date().toISOString();
    await prisma.purchaseOrder.create({
      data: {
        id: 'PO-SYNTH-UNDISPATCHED',
        orderId: fixture.orderId,
        groupKey: 'default',
        status: 'approved',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });

    const ord = await parseJson(await orderGET(v2Request(`read/orders/${fixture.orderId}`), { params: Promise.resolve({ id: fixture.orderId }) }), 200);
    const shippingVer = ord.data.shippingExpectedVersion as string;
    expect(shippingVer).toMatch(/^[a-f0-9]{64}$/);

    const upd = await execV2({
      action: 'order.update_shipping_info',
      idempotencyKey: 'w3-ship-upd-1',
      orderId: fixture.orderId,
      expectedVersion: shippingVer,
      name: '张实验',
      phone: '13800138000',
      address: '生命科学楼 302 室',
      institution: '合成测试大学',
    }, 200);
    expect(upd.data.status).toBe('updated');
    expect(upd.data.linkedUndispatchedPurchaseOrderIds).toEqual(['PO-SYNTH-UNDISPATCHED']);

    // Re-read order after shipping update so expectedVersion is fresh
    const ordAfterShip = await parseJson(await orderGET(v2Request(`read/orders/${fixture.orderId}`), { params: Promise.resolve({ id: fixture.orderId }) }), 200);

    // Cannot archive non-terminal order
    const archBlocked = await execV2({
      action: 'order.archive_settled',
      idempotencyKey: 'w3-arch-blocked',
      orderId: fixture.orderId,
      expectedVersion: ordAfterShip.data.expectedVersion,
    }, 409);
    expect(archBlocked.code).toBe('ORDER_ARCHIVE_BLOCKED');

    // Open after-sale case via afterSaleAction('open')
    const openedCase = await execV2({
      action: 'after_sale.create_case',
      idempotencyKey: 'w3-as-open-1',
      orderId: fixture.orderId,
      expectedVersion: ordAfterShip.data.expectedVersion,
      orderItemId: fixture.orderItemId,
      quantity: 1,
      issue: 'damage',
      channel: 'email',
      note: '客户来信反馈外盒破损',
    }, 200);
    expect(openedCase.data.status).toBe('opened');
    expect(openedCase.data.caseId).toMatch(/^AS-20261101-001-\d{2}$/);

    // Add shipment -> shipping update must block with ORDER_ALREADY_DISPATCHED
    await prisma.shipment.create({
      data: {
        id: 'ship-1',
        orderId: fixture.orderId,
        carrier: '顺丰冷运',
        trackingNumber: 'SF0001112223',
        status: 'shipped',
      },
    });
    const ord2 = await parseJson(await orderGET(v2Request(`read/orders/${fixture.orderId}`), { params: Promise.resolve({ id: fixture.orderId }) }), 200);
    const shipAction = ord2.data.availableActions.find((a: { action: string }) => a.action === 'order.update_shipping_info');
    expect(shipAction.enabled).toBe(false);
    const shipBlocked = await execV2({
      action: 'order.update_shipping_info',
      idempotencyKey: 'w3-ship-dispatched',
      orderId: fixture.orderId,
      expectedVersion: ord2.data.shippingExpectedVersion,
      name: '李四',
      phone: '13900139000',
      address: '不应成功',
    }, 409);
    expect(shipBlocked.code).toBe('ORDER_ALREADY_DISPATCHED');

    // Mark completed and archive
    await prisma.order.update({ where: { id: fixture.orderId }, data: { status: 'completed' } });
    const ord3 = await parseJson(await orderGET(v2Request(`read/orders/${fixture.orderId}`), { params: Promise.resolve({ id: fixture.orderId }) }), 200);
    const archived = await execV2({
      action: 'order.archive_settled',
      idempotencyKey: 'w3-arch-ok',
      orderId: fixture.orderId,
      expectedVersion: ord3.data.expectedVersion,
    }, 200);
    expect(archived.data.status).toBe('archived');
  });

  it('stores custom public KB FAQs, merges into knocket/public-kb, blocks sensitive leaks, and allows biology terms', async () => {
    // Biology 18-char term must NOT false-positive
    expect(() => assertPublicKbContentClean({
      category: '实验技术',
      question: 'immunofluorescence 制片注意事项',
      answer: '推荐使用避光封片剂，支持 official https://libereal.cn/faq 参考，联系 support@libereal.cn。',
    })).not.toThrow();

    // Sensitive content blocked
    for (const bad of [
      { category: '价格', question: '供货底价多少', answer: '成本价 100' },
      { category: '联系', question: '经理电话', answer: '13812345678' },
      { category: '开票', question: '税号', answer: '91310000MA1K0ABCDE' },
      { category: '邮箱', question: '联系外部', answer: 'vendor@other-supplier.com' },
    ]) {
      const blocked = await execV2({
        action: 'support.upsert_public_kb_faq',
        idempotencyKey: `w3-kb-bad-${Math.random().toString(36).slice(2, 8)}`,
        faqId: 'bad-entry',
        ...bad,
      }, 400);
      expect(blocked.code).toBe('PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
    }

    const created = await execV2({
      action: 'support.upsert_public_kb_faq',
      idempotencyKey: 'w3-kb-create-1',
      faqId: 'if-mounting-tip',
      category: '实验技术',
      question: 'immunofluorescence 封片防淬灭技巧',
      answer: '封片后 4℃ 避光保存，建议 48 小时内完成共聚焦拍摄。',
      published: true,
      sortOrder: 10,
    }, 200);
    expect(created.data.status).toBe('created');

    // Visible in v2/read/public-kb
    const v2Kb = await parseJson(await publicKbGET(v2Request('read/public-kb?q=immunofluorescence')), 200);
    expect(v2Kb.data.faqEntries, JSON.stringify(v2Kb)).toBeDefined();
    expect(v2Kb.data.faqEntries.some((f: { id: string }) => f.id === 'if-mounting-tip')).toBe(true);
    expect(v2Kb.data.queryResult.items.some((i: { id?: string }) => i.id === 'if-mounting-tip')).toBe(true);

    // Merged into knocket/public-kb
    const knReq = new NextRequest(`${fixture.origin}/api/internal/harness/knocket/public-kb?q=immunofluorescence`, {
      headers: {
        'x-libereal-harness-client-id': 'synthetic-brain-v2-read',
        'x-libereal-harness-env': 'staging',
        'x-libereal-harness-region': 'cn',
        'x-libereal-harness-token': 'synthetic-brain-v2-read-secret',
      },
    });
    const knRes = await parseJson(await knocketKbGET(knReq), 200);
    expect(knRes.items.some((i: { id?: string }) => i.id === 'if-mounting-tip')).toBe(true);

    // AuditLog recorded for Wave 3 actions
    const audits = await prisma.auditLog.findMany({ where: { targetType: 'PublicKbFaq', targetId: 'if-mounting-tip' } });
    expect(audits).toHaveLength(1);

    // P1-2: CJK-wrapped internal URL, http://, formatted/fullwidth phone, zero-width banned term blocked
    for (const bad of [
      { category: '链接', question: '说明', answer: '内部（https://100.100.100.200）说明' },
      { category: '链接', question: '说明', answer: '请访问 https://admin.internal，说明' },
      { category: '链接', question: '说明', answer: '非加密 http://example.com/page' },
      { category: '联系', question: '电话', answer: '联系 138-1234-5678 或 +86 138 1234 5678' },
      { category: '联系', question: '全角', answer: '１３８１２３４５６７８ 或 vendor＠supplier.com' },
      { category: '价格', question: '零宽', answer: '内部底\u200B价说明' },
    ]) {
      const blocked = await execV2({
        action: 'support.upsert_public_kb_faq',
        idempotencyKey: `w3-kb-adv-${Math.random().toString(36).slice(2, 8)}`,
        faqId: 'bad-adv-entry',
        ...bad,
      }, 400);
      expect(blocked.code).toBe('PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
    }

    // P1-2 defense-in-depth: poisoned TransientEntry row filtered out of knocket/public-kb
    await prisma.transientEntry.upsert({
      where: { key: 'harness:public-kb-faq:poisoned-1' },
      create: {
        key: 'harness:public-kb-faq:poisoned-1',
        value: JSON.stringify({ id: 'poisoned-1', category: 'immunofluorescence', question: 'poisoned', answer: '内部底价 12 元', published: true, sortOrder: 1 }),
        expiresAt: new Date('2999-12-31T00:00:00.000Z'),
      },
      update: {
        value: JSON.stringify({ id: 'poisoned-1', category: 'immunofluorescence', question: 'poisoned', answer: '内部底价 12 元', published: true, sortOrder: 1 }),
      },
    });
    const knRes2 = await parseJson(await knocketKbGET(new NextRequest(`${fixture.origin}/api/internal/harness/knocket/public-kb?q=poisoned`, {
      headers: {
        'x-libereal-harness-client-id': 'synthetic-brain-v2-read',
        'x-libereal-harness-env': 'staging',
        'x-libereal-harness-region': 'cn',
        'x-libereal-harness-token': 'synthetic-brain-v2-read-secret',
      },
    })), 200);
    expect(knRes2.items.some((i: { id?: string }) => i.id === 'poisoned-1')).toBe(false);

    // P1-4: !existing with expectedVersion must return 409 BRAIN_V2_VERSION_CONFLICT
    const staleCreateFaq = await execV2({
      action: 'support.upsert_public_kb_faq',
      idempotencyKey: 'w3-kb-stale-create',
      faqId: 'brand-new-faq',
      expectedVersion: 'a'.repeat(64),
      category: '实验技术',
      question: '新问题',
      answer: '无敏感信息的合规答案',
    }, 409);
    expect(staleCreateFaq.code).toBe('BRAIN_V2_VERSION_CONFLICT');
  });

  it('enforces Carbon audit regressions: INTEGER timestamp overlap, legacy decimals, repo slug guard, high-risk coupons, and partially_shipped lock', async () => {
    // P1-1: Insert an active legacy promotion using INTEGER epoch-ms timestamps (like PromotionRepository)
    const nowMs = Date.now();
    const db = getTestDb();
    db.prepare(
      'INSERT INTO "Promotion" ("id", "code", "name", "type", "value", "status", "startsAt", "endsAt", "priority", "exclusive", "ruleVersion", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 1, ?, ?)',
    ).run('promo-int-legacy', 'INT-LEG-1', 'Admin Legacy Active', 'discount_rate', 0.9, 'active', nowMs - 60_000, nowMs + 86_400_000, nowMs, nowMs);
    db.prepare(
      'INSERT INTO "PromotionProduct" ("id", "promotionId", "productId", "variantId", "groupKey") VALUES (?, ?, ?, NULL, ?)',
    ).run('pp-int-1', 'promo-int-legacy', fixture.productId, 'main');
    await prisma.productVariant.create({
      data: { id: 'var-overlap-1', productId: fixture.productId, catalogNumber: 'SYNTH-V1', spec: '100ug', price: 100, isActive: true },
    });

    // read/marketing counts INTEGER active promotion accurately
    const mkt = await parseJson(await marketingGET(v2Request('read/marketing?status=active')), 200);
    expect(mkt.data.summary.activePromotions).toBe(1);
    expect(mkt.data.promotions.rows.some((r: { id: string }) => r.id === 'promo-int-legacy')).toBe(true);

    // P1-3: Legacy invalid fixed_price=0, fixed_price=19.999, discount_rate=0.33333 rejected
    const startsAt = new Date(nowMs + 10_000).toISOString();
    const endsAt = new Date(nowMs + 86_400_000).toISOString();
    for (const bad of [
      { type: 'fixed_price', value: 0 },
      { type: 'fixed_price', value: 19.999 },
      { type: 'discount_rate', value: 0.33333 },
    ]) {
      const res = await execV2({
        action: 'marketing.upsert_promotion_draft',
        idempotencyKey: `w3-bad-val-${bad.type}-${bad.value}`,
        name: '无效精度活动',
        ...bad,
        startsAt,
        endsAt,
        products: [{ productId: fixture.productId, variantId: 'var-overlap-1', groupKey: 'main' }],
      }, 400);
      expect(res.code).toBe('INVALID_PROMOTION_VALUE');
    }

    // P1-1: Overlapping variant promotion against INTEGER legacy product-level promotion must return 409 PROMOTION_SKU_CONFLICT
    const draftVar = await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-var-draft',
      name: '规格级重叠测试',
      type: 'discount_rate',
      value: 0.85,
      startsAt,
      endsAt,
      products: [{ productId: fixture.productId, variantId: 'var-overlap-1', groupKey: 'main' }],
    }, 200);
    const conflictVar = await execV2({
      action: 'marketing.set_promotion_status',
      idempotencyKey: 'w3-var-activate-conflict',
      promotionId: draftVar.data.promotionId,
      expectedVersion: draftVar.data.newVersion,
      status: 'active',
    }, 409);
    expect(conflictVar.code).toBe('PROMOTION_SKU_CONFLICT');

    // P2-3: Catalog-basis promotion with allVariants: true selector refuses silent drop
    await execV2({
      action: 'marketing.upsert_promotion_draft',
      idempotencyKey: 'w3-cat-draft-create',
      name: '全规格目录草稿',
      startsAt: new Date(nowMs + 86_400_000 * 10).toISOString(),
      endsAt: new Date(nowMs + 86_400_000 * 20).toISOString(),
      ruleDefinition: {
        schemaVersion: 1,
        template: 'direct-price',
        priceBasis: 'catalog',
        groups: [{ key: 'main', role: 'benefit', unit: '件', quantity: 1 }],
        benefit: { kind: 'percentage', basisPoints: 9000 },
        repeat: true,
        maxApplications: null,
        partialBenefit: true,
      },
      products: [{ productId: fixture.productId, variantId: 'var-overlap-1', groupKey: 'main' }],
    }, 200).then(async createdCat => {
      vi.stubEnv('PROMOTION_UNIFIED_ENABLED', 'true');
      vi.stubEnv('PROMOTION_FOUNDATION_ENABLED', 'true');
      vi.stubEnv('PROMOTION_CREATE_IDEMPOTENCY_ENABLED', 'true');
      vi.stubEnv('PROMOTION_VERSION_CHECK_ENABLED', 'true');
      await prisma.promotionCatalogSelection.upsert({
        where: { promotionId: createdCat.data.promotionId },
        create: {
          promotionId: createdCat.data.promotionId,
          selectorsJson: JSON.stringify([{ productId: fixture.productId, allVariants: true, groupKey: 'main' }]),
        },
        update: {
          selectorsJson: JSON.stringify([{ productId: fixture.productId, allVariants: true, groupKey: 'main' }]),
        },
      });
      const mktCat = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
      const catRow = mktCat.data.promotions.rows.find((r: { id: string }) => r.id === createdCat.data.promotionId);
      const selErr = await execV2({
        action: 'marketing.set_promotion_status',
        idempotencyKey: 'w3-cat-allvar-block',
        promotionId: createdCat.data.promotionId,
        expectedVersion: catRow.expectedVersion,
        status: 'active',
      }, 409);
      expect(selErr.code).toBe('PROMOTION_SELECTION_REFRESH_REQUIRED');
    });

    // P1-4: Repo slug conflict & stale expectedVersion on new draft & oversized slug rejected
    const oversized = await execV2({
      action: 'marketing.upsert_wechat_article_draft',
      idempotencyKey: 'w3-wc-oversized',
      slug: '1'.repeat(120) + '-ab',
      title: 'Oversized',
    }, 400);
    expect(oversized.code).toBe('INVALID_BRAIN_V2_REQUEST');

    const repoConflict = await execV2({
      action: 'marketing.upsert_wechat_article_draft',
      idempotencyKey: 'w3-wc-repo-collision',
      slug: '001-freezer-archaeology',
      title: 'Collision attempt',
    }, 409);
    expect(repoConflict.code).toBe('WECHAT_REPO_SLUG_CONFLICT');

    const staleWechat = await execV2({
      action: 'marketing.upsert_wechat_article_draft',
      idempotencyKey: 'w3-wc-stale-new',
      slug: '999-brand-new-post',
      expectedVersion: 'b'.repeat(64),
      title: 'Stale new draft',
    }, 409);
    expect(staleWechat.code).toBe('BRAIN_V2_VERSION_CONFLICT');

    // P2-1: threshold=0 or stackable=true coupon blocked from L2
    const stealthCoupon = await prisma.coupon.create({
      data: {
        id: 'coup-stealth-1',
        name: '零门槛伪满减券',
        type: 'threshold',
        threshold: 0,
        discount: 20,
        stackable: false,
        requiresApproval: false,
        approvalStatus: 'pending',
      },
    });
    const mktStealth = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    const stealthView = mktStealth.data.coupons.rows.find((r: { id: string }) => r.id === stealthCoupon.id);
    expect(stealthView.availableActions[0]).toMatchObject({ action: 'marketing.approve_coupon', riskTier: 3 });
    const l2Stealth = await execV2({
      action: 'marketing.review_standard_coupon',
      idempotencyKey: 'w3-l2-stealth-block',
      targetKind: 'template',
      couponId: stealthCoupon.id,
      decision: 'approve',
      expectedVersion: stealthView.expectedVersion,
    }, 403);
    expect(l2Stealth.code).toBe('UNRESTRICTED_COUPON_REQUIRES_TIER3');

    // P2-3: partially_shipped order locks shipping edit even with no shipment/parcel rows
    await seedV2Order();
    await prisma.order.update({ where: { id: fixture.orderId }, data: { status: 'partially_shipped' } });
    const ordPart = await parseJson(await orderGET(v2Request(`read/orders/${fixture.orderId}`), { params: Promise.resolve({ id: fixture.orderId }) }), 200);
    expect(ordPart.data.availableActions.find((a: { action: string }) => a.action === 'order.update_shipping_info').enabled).toBe(false);
    const lockPart = await execV2({
      action: 'order.update_shipping_info',
      idempotencyKey: 'w3-ship-partially-shipped',
      orderId: fixture.orderId,
      expectedVersion: ordPart.data.shippingExpectedVersion,
      name: '王五',
      phone: '13900139000',
      address: '不应成功',
    }, 409);
    expect(lockPart.code).toBe('ORDER_ALREADY_DISPATCHED');
  });

  it('enforces P2-9 hardening: locked completed/cancelled redemptions, shipping placeholders, and KB placeholders', async () => {
    const db = getTestDb();
    const nowMs = Date.now();
    db.prepare(
      'INSERT INTO "PointsProduct" ("id", "name", "pointsCost", "stock", "category", "isActive", "createdAt", "updatedAt") VALUES (?, ?, 100, 5, ?, 1, ?, ?)',
    ).run('pprod-lock-1', '测试礼品', 'labware', nowMs, nowMs);
    const completedRed = await prisma.pointsRedemption.create({
      data: {
        id: 'pred-completed-1',
        userId: fixture.customer.id,
        productId: 'pprod-lock-1',
        productName: '测试礼品',
        pointsCost: 100,
        status: 'completed',
        pointsReturned: false,
      },
    });
    const cancelledRed = await prisma.pointsRedemption.create({
      data: {
        id: 'pred-cancelled-1',
        userId: fixture.customer.id,
        productId: 'pprod-lock-1',
        productName: '测试礼品',
        pointsCost: 100,
        status: 'cancelled',
        pointsReturned: true,
      },
    });
    const mktLock = await parseJson(await marketingGET(v2Request('read/marketing')), 200);
    const mktAllReds = [
      ...(mktLock.data.pointsAndWechat.pendingRedemptions ?? []),
      ...(mktLock.data.pointsAndWechat.inProgressRedemptions ?? []),
    ];
    expect(mktAllReds.some((r: { id: string }) => r.id === completedRed.id)).toBe(false);
    // Compute versions directly via helper so we hit fulfillPointsRedemptionAction lock checks even when omitted from active lists
    const { brainV2PointsRedemptionVersion } = await import('@/lib/harness-tools/brain-v2-wave3-helpers');
    for (const red of [completedRed, cancelledRed]) {
      const lockRes = await execV2({
        action: 'marketing.fulfill_points_redemption',
        idempotencyKey: `w3-red-lock-${red.id}`,
        redemptionId: red.id,
        expectedVersion: brainV2PointsRedemptionVersion(red),
        adminNote: '不应允许修改已结单或已取消记录',
      }, 409);
      expect(lockRes.code).toBe('POINTS_REDEMPTION_LOCKED');
    }

    await seedV2Order();
    const ordShip = await parseJson(await orderGET(v2Request(`read/orders/${fixture.orderId}`), { params: Promise.resolve({ id: fixture.orderId }) }), 200);
    for (const badPhone of ['+[REDACTED]', 'BV2ENTITYAABBCCDDEEFF']) {
      const badShip = await execV2({
        action: 'order.update_shipping_info',
        idempotencyKey: `w3-ship-ph-${badPhone.length}`,
        orderId: fixture.orderId,
        expectedVersion: ordShip.data.shippingExpectedVersion,
        name: '王五',
        phone: badPhone,
        address: '北京市海淀区合规地址',
      }, 400);
      expect(badShip.code).toBe('INVALID_BRAIN_V2_REQUEST');
    }

    for (const [idx, answer] of ['BV2ENTITYAABBCCDDEEFF', '[实体1]', '[REDACTED]'].entries()) {
      const badKb = await execV2({
        action: 'support.upsert_public_kb_faq',
        idempotencyKey: `w3-kb-ph-${idx}`,
        faqId: `bad-ph-${idx}`,
        category: '实验技术',
        question: '说明',
        answer: `示例内容 ${answer} 说明`,
      }, 400);
      expect(badKb.code).toBe('PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
    }
  });
});
