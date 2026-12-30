import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as approveChallengePOST } from '@/app/api/internal/harness/v2/approve-challenge/route';
import { POST as executePOST } from '@/app/api/internal/harness/v2/execute/route';
import { GET as catalogGET } from '@/app/api/internal/harness/v2/read/catalog/route';
import { GET as pricingAdminGET } from '@/app/api/internal/harness/v2/read/pricing-admin/route';
import { loadHarnessToolsConfig, sha256Hex } from '@/lib/harness-tools/auth';
import { brainV2InventoryVersion, brainV2ProductVersion, isSafePublicHttpsImageUrl } from '@/lib/harness-tools/brain-v2-catalog-helpers';
import { prisma } from '@/lib/prisma';
import { closeTestDb, getTestDb } from './db-helpers';
import { clearV2Database, fixture, seedV2Records, v2Request } from './harness-brain-v2-fixture';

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
const credentialId = Buffer.from('synthetic-wave2-yubikey').toString('base64url');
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

function ensureWave2Tables() {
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
    DELETE FROM "ProductAttribute";
    DELETE FROM "ProductImage";
    DELETE FROM "ProductPrice";
    DELETE FROM "InventoryTransaction";
    DELETE FROM "InventoryBatch";
    DELETE FROM "InventoryAccount";
    DELETE FROM "DiscountTemplate";
    DELETE FROM "PricingAdjustmentBatch";
  `);
}

function configureWave2(options?: {
  region?: 'cn' | 'intl';
  policyOverrides?: Record<string, unknown>;
  extraClients?: unknown[];
}) {
  vi.stubEnv('AUTH_URL', rpOrigin);
  vi.stubEnv('AUTH_SECRET', 'synthetic-wave2-auth-secret');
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
        scopes: ['harness.brain.v2.read'],
      },
      {
        clientId: 'synthetic-brain-v2-execute',
        tokenSha256: sha256Hex('synthetic-brain-v2-execute-secret'),
        allowedRegions: [region],
        expiresAt: '2099-01-01T00:00:00.000Z',
        scopes: ['harness.brain.v2.execute'],
        brainV2: {
          actorId: fixture.actor.id,
          catalogExecute: true,
          inventoryExecute: true,
          pricingExecute: true,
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

describe('Harness Brain V2 Wave 2 (D2 catalog, inventory batches, brand pricing)', () => {
  beforeEach(async () => {
    clearV2Database();
    ensureWave2Tables();
    vi.unstubAllEnvs();
    configureWave2();
    authenticatorCounter = 0;
    await seedV2Records();
    await prisma.userAuthenticator.create({
      data: {
        id: 'synthetic-wave2-auth-row',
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
        name: 'Synthetic Wave 2 YubiKey',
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

  it('enforces single-region writer rule for catalogExecute, inventoryExecute, and pricingExecute', () => {
    for (const flag of ['catalogExecute', 'inventoryExecute', 'pricingExecute'] as const) {
      configureWave2({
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
    // Backward compatibility: policies without Wave 2 flags remain valid.
    configureWave2({ policyOverrides: { catalogExecute: undefined, inventoryExecute: undefined, pricingExecute: undefined, orderExecute: true } });
    expect(loadHarnessToolsConfig()).not.toBeNull();
  });

  it('exposes pricing-admin read contract without leaking costPrice or PII', async () => {
    await prisma.brand.upsert({
      where: { name: 'CST' },
      update: { isActive: true, defaultDiscountRate: 0.85, supplierQuoteRequiredAbove: 5000 },
      create: { id: 'brand-cst-wave2', name: 'CST', isActive: true, defaultDiscountRate: 0.85, supplierQuoteRequiredAbove: 5000 },
    });
    await prisma.discountTemplate.create({
      data: { id: 'tpl-w2-1', name: '高校默认八五折', discountRate: 0.85, brandDiscounts: '{}' },
    });

    const res = await parseJson(await pricingAdminGET(v2Request('read/pricing-admin')), 200);
    expect(res.tool).toBe('pricing-admin');
    expect(res.data.brands).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: 'CST',
        defaultDiscountRate: 0.85,
        supplierQuoteRequiredAbove: 5000,
        subBrands: [],
        expectedVersion: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    ]));
    expect(res.data.discountTemplates).toEqual([
      expect.objectContaining({ id: 'tpl-w2-1', discountRate: 0.85 }),
    ]);
    expect(res.data.taxonomy.categories.length).toBeGreaterThan(5);
    expect(res.data.taxonomy.clonalityValues).toEqual(['单克隆抗体', '多克隆抗体']);
    expect(JSON.stringify(res.data)).not.toContain('costPrice');
    expect(JSON.stringify(res.data)).not.toContain(fixture.actor.email);
  });

  it('creates and updates unlisted drafts with strict taxonomy, subBrand, HTTPS image, and facet rules', async () => {
    expect(isSafePublicHttpsImageUrl('https://cdn.example.com/img/a.webp')).toBe(true);
    expect(isSafePublicHttpsImageUrl('http://cdn.example.com/img/a.webp')).toBe(false);
    expect(isSafePublicHttpsImageUrl('https://127.0.0.1/img/a.webp')).toBe(false);
    expect(isSafePublicHttpsImageUrl('https://192.168.1.5/img/a.webp')).toBe(false);
    expect(isSafePublicHttpsImageUrl('https://100.100.100.200/latest/meta-data/a.png')).toBe(false);
    expect(isSafePublicHttpsImageUrl('https://service.internal./a.png')).toBe(false);
    expect(isSafePublicHttpsImageUrl('https://cdn.example.com/a.png?token=supersecret')).toBe(false);
    expect(isSafePublicHttpsImageUrl('https://localhost-assets.example.com/a.png')).toBe(true);
    expect(isSafePublicHttpsImageUrl('/images/local.png')).toBe(false);

    // Reject missing subcategory
    await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-bad-tax',
      brand: 'CST',
      catalogNumber: 'CST-9991',
      name: 'Invalid Tax Product',
      category: '一抗',
      subcategory: '',
    }, 400);

    // Reject self-referential subBrand on brand with subBrands: []
    const badSubBrand = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-bad-subbrand',
      brand: 'CST',
      subBrand: 'CST',
      catalogNumber: 'CST-9992',
      name: 'Bad SubBrand',
      category: '一抗',
      subcategory: '单抗和重组抗体',
    }, 400);
    expect(badSubBrand.code).toBe('INVALID_PRODUCT_SUBBRAND');

    // Reject non-HTTPS / private image URL
    const badImg = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-bad-img',
      brand: 'CST',
      catalogNumber: 'CST-9993',
      name: 'Bad Img',
      category: '一抗',
      subcategory: '单抗和重组抗体',
      imageUrl: 'http://cdn.example.com/a.jpg',
    }, 400);
    expect(badImg.code).toBe('INVALID_EXTERNAL_IMAGE_URL');

    // Reject price fields in L2 draft action
    await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-bad-price',
      brand: 'CST',
      catalogNumber: 'CST-9994',
      name: 'Bad Price',
      category: '一抗',
      subcategory: '单抗和重组抗体',
      price: 1200,
    }, 400);

    // Valid draft creation
    const created = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-create-1',
      brand: 'CST',
      catalogNumber: 'CST-9999S',
      name: 'Phospho-Akt (Ser473) Rabbit mAb',
      category: '一抗',
      subcategory: '内参抗体',
      spec: '100 µL',
      applications: ['WB', 'IF'],
      images: [
        {
          url: 'https://media.example.com/cst/9999s-wb.jpg',
          application: 'Western Blot',
          caption: 'WB on HeLa lysate',
          kind: 'validation',
        },
        {
          url: 'https://media.example.com/cst/9999s-if.jpg',
          application: 'Immunofluorescence',
          caption: 'IF on HepG2 cells',
          kind: 'validation',
        },
      ],
      attributes: [
        { key: 'clonality', value: 'Monoclonal' },
        { key: 'conjugate', value: 'Alexa Fluor 488' },
      ],
    }, 200);
    expect(created.data.status).toBe('created');
    const productId = created.data.productId as string;

    const stored = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      include: { images: { orderBy: { sortOrder: 'asc' } }, attributes: true },
    });
    expect(stored.isListed).toBe(false);
    expect(stored.pricingMode).toBe('inquiry');
    expect(stored.categoryRecordId).toBeTruthy();
    expect(stored.subcategoryRecordId).toBeTruthy();
    expect(JSON.parse(stored.applications ?? '[]')).toEqual(['WB', 'IF/ICC']);
    expect(stored.imageUrl).toBe('https://media.example.com/cst/9999s-wb.jpg');
    expect(stored.images.map(i => i.application)).toEqual(['WB', 'IF/ICC']);
    const harnessAttrs = stored.attributes.filter(a => a.source === 'harness_v2');
    expect(harnessAttrs).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'clonality', value: '单克隆抗体', normalizedValue: '单克隆抗体' }),
      expect.objectContaining({ key: 'conjugate', value: 'Alexa Fluor 488', normalizedValue: 'alexa fluor 488' }),
    ]));

    // Read extended catalog view
    const cat = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${productId}`)), 200);
    expect(cat.data.products.rows[0]).toMatchObject({
      id: productId,
      isListed: false,
      expectedVersion: created.data.newVersion,
      availableActions: expect.arrayContaining([
        expect.objectContaining({ action: 'catalog.upsert_product_draft', enabled: true, expectedVersion: created.data.newVersion }),
        expect.objectContaining({ action: 'catalog.publish_or_reprice_product', enabled: true, expectedVersion: created.data.newVersion }),
        expect.objectContaining({ action: 'inventory.adjust_stock_batch', enabled: true, expectedVersion: cat.data.products.rows[0].inventoryExpectedVersion }),
        expect.objectContaining({ action: 'inventory.writeoff_stock_batch', enabled: true, expectedVersion: cat.data.products.rows[0].inventoryExpectedVersion }),
      ]),
    });

    // Update metadata with optimistic lock
    const updated = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-upd-1',
      productId,
      expectedVersion: created.data.newVersion,
      leadTime: '1-2周',
    }, 200);
    expect(updated.data.status).toBe('updated');

    // Stale expectedVersion -> 409
    const stale = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-upd-stale',
      productId,
      expectedVersion: created.data.newVersion,
      leadTime: '3周',
    }, 409);
    expect(stale.code).toBe('BRAIN_V2_VERSION_CONFLICT');
  });

  it('requires YubiKey Tier-3 for publishing/repricing and enforces minimumSalePrice floor', async () => {
    const created = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-pub-draft',
      brand: 'CST',
      catalogNumber: 'CST-7700',
      name: 'Publishing Test mAb',
      category: '一抗',
      subcategory: '单抗和重组抗体',
    }, 200);
    const productId = created.data.productId as string;
    const v1 = created.data.newVersion as string;

    // Without YubiKey -> 403
    const noKey = await execV2({
      action: 'catalog.publish_or_reprice_product',
      idempotencyKey: 'w2-pub-nokey',
      productId,
      expectedVersion: v1,
      isListed: true,
      pricingMode: 'fixed',
      price: 2000,
    }, 403);
    expect(noKey.code).toBe('TIER3_YUBIKEY_REQUIRED');

    // Fixed price 0 -> cannot list
    const zeroPrice = await tier3Exec({
      action: 'catalog.publish_or_reprice_product',
      idempotencyKey: 'w2-pub-zero',
      productId,
      expectedVersion: v1,
      isListed: true,
      pricingMode: 'fixed',
      price: 0,
    }, 409);
    expect(zeroPrice.response.code).toBe('PRODUCT_PRICE_REQUIRED_FOR_LISTING');

    // Below minimumSalePrice -> blocked
    const belowFloor = await tier3Exec({
      action: 'catalog.publish_or_reprice_product',
      idempotencyKey: 'w2-pub-floor',
      productId,
      expectedVersion: v1,
      isListed: true,
      pricingMode: 'fixed',
      price: 1500,
      minimumSalePrice: 1800,
    }, 409);
    expect(belowFloor.response.code).toBe('PRICE_BELOW_MINIMUM_SALE_PRICE');

    // promotionalPrice: 0 must be rejected (use null to clear)
    await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'catalog.publish_or_reprice_product',
          idempotencyKey: 'w2-pub-zero-promo',
          productId,
          expectedVersion: v1,
          promotionalPrice: 0,
        },
      })),
      400,
    );

    // Valid publish + reprice with YubiKey
    const publishedPayload = {
      action: 'catalog.publish_or_reprice_product',
      idempotencyKey: 'w2-pub-ok',
      productId,
      expectedVersion: v1,
      isListed: true,
      pricingMode: 'fixed',
      price: 2200,
      promotionalPrice: 1980,
      minimumSalePrice: 1800,
      reason: '上线目录价与促销价',
    };
    const published = await tier3Exec(publishedPayload, 200);
    expect(published.challenge.humanSummary.headline).toContain('CST CST-7700');
    expect(published.response.data.status).toBe('published');
    // Idempotency replay returns cached receipt with idempotentReplay: true
    const chReplay = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', { credential: 'execute', body: publishedPayload })),
      200,
    );
    authenticatorCounter += 1;
    const replayRes = await execV2({
      ...publishedPayload,
      yubikeyAssertion: buildWebAuthnAssertion({
        challengeId: chReplay.data.challengeId,
        challenge: chReplay.data.challenge,
        counter: authenticatorCounter,
      }),
    }, 200);
    expect(replayRes.data.idempotentReplay).toBe(true);
    expect(replayRes.data.receiptId).toBe(published.response.data.receiptId);
    const after = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(after.isListed).toBe(true);
    expect(after.price).toBe(2200);
    expect(after.promotionalPrice).toBe(1980);
    const priceLogs = await prisma.productPrice.findMany({ where: { productId } });
    expect(priceLogs.length).toBeGreaterThanOrEqual(2);
  });

  it('handles L2 inventory batch ops and Tier-3 writeoff with shrinkage/reservation guards', async () => {
    const created = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-inv-prod',
      brand: 'CST',
      catalogNumber: 'CST-5500',
      name: 'Inventory Test Product',
      category: '一抗',
      subcategory: '单抗和重组抗体',
    }, 200);
    const productId = created.data.productId as string;

    const cat1 = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${productId}`)), 200);
    const invV0 = cat1.data.products.rows[0].inventoryExpectedVersion as string;

    // L2 receive
    const recv = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-inv-recv',
      productId,
      expectedVersion: invV0,
      op: 'receive',
      batchNumber: 'LOT-2026-A',
      quantity: 10,
      receiptType: 'purchase',
      expiryDate: '2028-12-31T00:00:00.000Z',
    }, 200);
    expect(recv.data.status).toBe('received');
    const batchId = recv.data.batchId as string;
    const invV1 = recv.data.newVersion as string;

    // L2 expiry update
    const expUpd = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-inv-exp',
      productId,
      expectedVersion: invV1,
      op: 'expiry',
      batchId,
      expiryDate: '2029-06-30T00:00:00.000Z',
    }, 200);
    expect(expUpd.data.status).toBe('adjusted');
    const invV1b = expUpd.data.newVersion as string;

    // L2 stocktake_gain (10 -> 12)
    const gain = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-inv-gain',
      productId,
      expectedVersion: invV1b,
      op: 'stocktake_gain',
      batchId,
      targetQuantity: 12,
    }, 200);
    expect(gain.data.status).toBe('adjusted');
    const invV1c = gain.data.newVersion as string;

    // L2 downward stocktake rejected -> requires Tier-3
    const shrink = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-inv-shrink',
      productId,
      expectedVersion: invV1c,
      op: 'stocktake_gain',
      batchId,
      targetQuantity: 8,
    }, 409);
    expect(shrink.code).toBe('INVENTORY_SHRINKAGE_REQUIRES_TIER3');

    // L2 quarantine
    const quar = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-inv-quar',
      productId,
      expectedVersion: invV1c,
      op: 'quarantine',
      batchId,
      quarantined: true,
    }, 200);
    expect(quar.data.status).toBe('quarantined');
    const invV2 = quar.data.newVersion as string;

    // Tier-3 writeoff without YubiKey -> 403
    await execV2({
      action: 'inventory.writeoff_stock_batch',
      idempotencyKey: 'w2-inv-wo-nokey',
      productId,
      expectedVersion: invV2,
      batchId,
      op: 'loss',
      quantity: 2,
      reason: '破损报损',
    }, 403);

    // Reserve 11 units via real InventoryReservation + InventoryReservationBatch and verify writeoff below reserved -> 409
    const invAcctId = recv.data.inventoryAccountId as string;
    const orderRow = await prisma.order.create({
      data: {
        id: 'ORD-W2-RES-1',
        customerId: fixture.customer.id,
        email: fixture.customer.email,
        status: 'confirmed',
        subtotal: 1000,
        total: 1000,
        paymentMethod: 'offline',
      },
    });
    const orderItemRow = await prisma.orderItem.create({
      data: {
        id: 'OI-W2-RES-1',
        orderId: orderRow.id,
        productId,
        catalogNumber: 'CST-5500',
        name: 'Inventory Test Product',
        unitPrice: 100,
        quantity: 11,
        position: 0,
      },
    });
    const resRow = await prisma.inventoryReservation.create({
      data: {
        inventoryAccountId: invAcctId,
        orderId: orderRow.id,
        orderItemId: orderItemRow.id,
        quantity: 11,
        status: 'active',
      },
    });
    await prisma.inventoryReservationBatch.create({
      data: { reservationId: resRow.id, batchId, quantity: 11 },
    });
    await prisma.inventoryBatch.update({ where: { id: batchId }, data: { reservedQuantity: 11 } });
    await prisma.inventoryAccount.update({ where: { id: invAcctId }, data: { reservedQuantity: 11, availableQuantity: 0 } });
    const catReserved = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${productId}`)), 200);
    const invVReserved = catReserved.data.products.rows[0].inventoryExpectedVersion as string;
    const belowReserved = await tier3Exec({
      action: 'inventory.writeoff_stock_batch',
      idempotencyKey: 'w2-inv-wo-reserved',
      productId,
      expectedVersion: invVReserved,
      batchId,
      op: 'loss',
      quantity: 2,
      reason: '超过可用量',
    }, 409);
    expect(belowReserved.response.code).toBe('INVENTORY_BELOW_RESERVED');
    await prisma.inventoryReservationBatch.deleteMany({ where: { reservationId: resRow.id } });
    await prisma.inventoryReservation.delete({ where: { id: resRow.id } });
    await prisma.orderItem.delete({ where: { id: orderItemRow.id } });
    await prisma.order.delete({ where: { id: orderRow.id } });
    await prisma.inventoryBatch.update({ where: { id: batchId }, data: { reservedQuantity: 0 } });
    await prisma.inventoryAccount.update({ where: { id: invAcctId }, data: { reservedQuantity: 0, availableQuantity: 0 } });
    const catFree = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${productId}`)), 200);
    const invVFree = catFree.data.products.rows[0].inventoryExpectedVersion as string;

    // Tier-3 writeoff with YubiKey -> succeeds
    const wo = await tier3Exec({
      action: 'inventory.writeoff_stock_batch',
      idempotencyKey: 'w2-inv-wo-ok',
      productId,
      expectedVersion: invVFree,
      batchId,
      op: 'loss',
      quantity: 2,
      reason: '冷链破损报损',
    }, 200);
    expect(wo.response.data.status).toBe('written_off');
    const batchAfter = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batchId } });
    expect(batchAfter.quantity).toBe(10);
  });

  it('applies brand default discount via Tier-3 YubiKey with canonical colon brand ID, version lock, and no-op guard', async () => {
    const brand = await prisma.brand.upsert({
      where: { name: 'CST' },
      update: { isActive: true, defaultDiscountRate: 0.85, supplierQuoteRequiredAbove: 5000 },
      create: { id: 'brand:435354', name: 'CST', isActive: true, defaultDiscountRate: 0.85, supplierQuoteRequiredAbove: 5000 },
    });

    const pa = await parseJson(await pricingAdminGET(v2Request('read/pricing-admin')), 200);
    const brandRow = pa.data.brands.find((b: { id: string }) => b.id === brand.id);
    expect(brandRow).toBeTruthy();

    // No-op rejected
    const noop = await tier3Exec({
      action: 'pricing.apply_brand_discount',
      idempotencyKey: 'w2-disc-noop',
      brandId: brand.id,
      expectedVersion: brandRow.expectedVersion,
      defaultDiscountRate: 0.85,
      supplierQuoteRequiredAbove: 5000,
      reason: '测试无变更',
    }, 409);
    expect(noop.response.code).toBe('NO_EFFECTIVE_CHANGE');

    // Valid update via Tier-3
    const updated = await tier3Exec({
      action: 'pricing.apply_brand_discount',
      idempotencyKey: 'w2-disc-ok',
      brandId: brand.id,
      expectedVersion: brandRow.expectedVersion,
      defaultDiscountRate: 0.82,
      supplierQuoteRequiredAbove: 4000,
      reason: '年度协议折扣更新',
    }, 200);
    expect(updated.challenge.humanSummary.headline).toContain('CST');
    expect(updated.challenge.humanSummary.headline).toContain('85.0%');
    expect(updated.challenge.humanSummary.headline).toContain('82.0%');
    expect(updated.response.data.status).toBe('updated');

    const stored = await prisma.brand.findUniqueOrThrow({ where: { id: brand.id } });
    expect(stored.defaultDiscountRate).toBe(0.82);
    expect(stored.supplierQuoteRequiredAbove).toBe(4000);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'pricing.brand_default_discount', targetId: brand.id } });
    expect(audit).not.toBeNull();
  });

  it('covers auditor regressions: curated attribute replacement, .pdf docs, partial variants, RBAC cost guard, cross-SKU batch IDOR, and cost-only inquiry update', async () => {
    // 1) Draft with .pdf cofaUrl/sdsUrl and 2 variants
    const created = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-reg-create',
      brand: 'CST',
      catalogNumber: 'CST-REG-1',
      name: 'Regression Multi-Variant mAb',
      category: '一抗',
      subcategory: '单抗和重组抗体',
      cofaUrl: 'https://docs.example.com/coa/reg-1.pdf',
      sdsUrl: 'https://docs.example.com/sds/reg-1.pdf',
      variants: [
        { catalogNumber: 'CST-REG-1S', spec: '20 µL' },
        { catalogNumber: 'CST-REG-1L', spec: '100 µL' },
      ],
    }, 200);
    const productId = created.data.productId as string;
    const vInit = created.data.newVersion as string;
    const vars = await prisma.productVariant.findMany({ where: { productId }, orderBy: { catalogNumber: 'asc' } });
    expect(vars).toHaveLength(2);

    // Seed a curated attribute row that would collide on (productId, key, value) if only harness_v2 were deleted, plus a conflicting clonality row
    await prisma.productAttribute.createMany({
      data: [
        { productId, key: 'clonality', label: '克隆性', value: '多克隆抗体', normalizedValue: '多克隆抗体', source: 'catalog_curation_v1', sortOrder: 0 },
        { productId, key: 'conjugate', label: '偶联标记', value: 'HRP', normalizedValue: 'hrp', source: 'catalog_curation_v1', sortOrder: 1 },
      ],
    });
    const catAfterAttr = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${productId}`)), 200);
    const vAfterSeed = catAfterAttr.data.products.rows[0].expectedVersion as string;

    // 2) Update curated attributes + partial 1-of-2 variant metadata patch without deleting sibling variant
    const upd = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-reg-upd',
      productId,
      expectedVersion: vAfterSeed,
      attributes: [
        { key: 'clonality', value: 'Monoclonal' },
        { key: 'conjugate', value: 'HRP' },
      ],
      variants: [{ id: vars[0]!.id, catalogNumber: vars[0]!.catalogNumber, spec: '25 µL' }],
    }, 200);
    expect(upd.data.status).toBe('updated');
    const varsAfter = await prisma.productVariant.findMany({ where: { productId } });
    expect(varsAfter).toHaveLength(2);
    const attrsAfter = await prisma.productAttribute.findMany({ where: { productId, key: 'clonality' } });
    expect(attrsAfter.map(a => a.value)).toEqual(['单克隆抗体']);

    // 3) Policy flag disabled -> 403 BRAIN_V2_TARGET_FORBIDDEN
    configureWave2({ policyOverrides: { catalogExecute: false } });
    const policyDenied = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-reg-policy-off',
      productId,
      expectedVersion: upd.data.newVersion,
      leadTime: '2周',
    }, 403);
    expect(policyDenied.code).toBe('BRAIN_V2_TARGET_FORBIDDEN');
    configureWave2();

    // 4) Scoped RBAC actor without pricing.read blocked on costPrice edit, allowed on public price edit
    const limitedActorId = 'actor-w2-no-pricing-read';
    await prisma.user.create({ data: { id: limitedActorId, email: 'w2-limited@example.com', role: 'admin', approvalStatus: 'approved' } });
    const permIds: string[] = [];
    for (const key of ['admin.access', 'products.write', 'pricing.write']) {
      const [resource, action] = key.split('.');
      const perm = await prisma.adminPermission.upsert({
        where: { key },
        update: {},
        create: { id: `perm-w2-${key}`, key, resource: resource ?? key, action: action ?? 'access', name: key },
      });
      permIds.push(perm.id);
    }
    await prisma.adminRole.create({
      data: {
        id: 'role-w2-no-cost',
        key: 'role_w2_no_cost',
        name: 'No Cost Read',
        permissions: { create: permIds.map(permissionId => ({ permissionId })) },
        users: { create: { userId: limitedActorId } },
      },
    });
    await prisma.userAuthenticator.create({
      data: {
        id: 'synthetic-wave2-auth-limited',
        userId: limitedActorId,
        type: 'passkey',
        credentialId,
        credentialData: JSON.stringify({
          publicKey: keyPair.coseKey.toString('base64url'),
          counter: 0,
          deviceType: 'singleDevice',
          backedUp: false,
          transports: ['usb'],
        }),
        name: 'Limited Key',
        enabled: true,
      },
    }).catch(() => {
      // credentialId is unique across UserAuthenticator; test cost guard via challenge pre-check before auth.
    });
    configureWave2({ policyOverrides: { actorId: limitedActorId, approval: { ownerId: limitedActorId, credentialId, publicKeySha256: keyPair.publicKeySha256, origin: rpOrigin } } });
    const costBlocked = await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'catalog.publish_or_reprice_product',
          idempotencyKey: 'w2-reg-cost-rbac',
          productId,
          expectedVersion: upd.data.newVersion,
          costPrice: 500,
        },
      })),
      403,
    );
    expect(costBlocked.code).toBe('BRAIN_V2_ACTOR_FORBIDDEN');
    configureWave2();

    // 5) Cross-SKU batch IDOR check on inventory.adjust_stock_batch and writeoff
    const p2 = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-reg-p2',
      brand: 'CST',
      catalogNumber: 'CST-REG-2',
      name: 'Other Product',
      category: '一抗',
      subcategory: '单抗和重组抗体',
    }, 200);
    const p2Cat = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${p2.data.productId}`)), 200);
    const recvP2 = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-reg-p2-recv',
      productId: p2.data.productId,
      expectedVersion: p2Cat.data.products.rows[0].inventoryExpectedVersion,
      op: 'receive',
      batchNumber: 'LOT-OTHER',
      quantity: 3,
    }, 200);
    const p1Cat = await parseJson(await catalogGET(v2Request(`read/catalog?productId=${productId}`)), 200);
    const crossAdj = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-reg-cross-adj',
      productId,
      expectedVersion: p1Cat.data.products.rows[0].inventoryExpectedVersion,
      op: 'quarantine',
      batchId: recvP2.data.batchId,
      quarantined: true,
    }, 404);
    expect(crossAdj.code).toBe('BATCH_NOT_FOUND');
    const crossWo = await tier3Exec({
      action: 'inventory.writeoff_stock_batch',
      idempotencyKey: 'w2-reg-cross-wo',
      productId,
      expectedVersion: p1Cat.data.products.rows[0].inventoryExpectedVersion,
      batchId: recvP2.data.batchId,
      op: 'loss',
      quantity: 1,
      reason: 'cross sku probe',
    }, 404);
    expect(crossWo.response.code).toBe('BATCH_NOT_FOUND');

    // 6) Sub-cent price precision rejected (400)
    await parseJson(
      await approveChallengePOST(v2Request('approve-challenge', {
        credential: 'execute',
        body: {
          action: 'catalog.publish_or_reprice_product',
          idempotencyKey: 'w2-reg-subcent',
          productId,
          expectedVersion: vInit,
          price: 199.996,
        },
      })),
      400,
    );

    // 7) Cost-only update on inquiry-mode product with open quote succeeds without triggering repricing
    const inq = await prisma.inquiry.create({
      data: {
        id: 'INQ-W2-COST-ONLY',
        email: fixture.customer.email,
        name: 'Cost Only Lab',
        phone: '13800000000',
        institution: 'Cost Only Institute',
        status: 'pending',
      },
    });
    const inqItem = await prisma.inquiryItem.create({
      data: {
        id: 'INQI-W2-COST-ONLY',
        inquiryId: inq.id,
        productId,
        catalogNumber: 'CST-REG-1',
        name: 'Regression Multi-Variant mAb',
        quantity: 1,
        position: 0,
      },
    });
    const q = await prisma.quote.create({
      data: {
        id: 'QT-W2-COST-ONLY',
        inquiryId: inq.id,
        version: 1,
        status: 'draft',
        currency: 'CNY',
        subtotal: 0,
        createdBy: fixture.actor.id,
        items: {
          create: {
            position: 0,
            inquiryItemId: inqItem.id,
            productId,
            catalogNumber: 'CST-REG-1',
            name: 'Regression Multi-Variant mAb',
            quantity: 1,
            unitPrice: 0,
            lineTotal: 0,
            available: true,
          },
        },
      },
    });
    const costOnly = await tier3Exec({
      action: 'catalog.publish_or_reprice_product',
      idempotencyKey: 'w2-reg-cost-only',
      productId,
      expectedVersion: upd.data.newVersion,
      costPrice: 800,
      costTaxBasis: 'included',
    }, 200);
    expect(costOnly.response.data.repricedQuoteCount).toBe(0);
    const quoteStillDraft = await prisma.quote.findUniqueOrThrow({ where: { id: q.id } });
    expect(quoteStillDraft.status).toBe('draft');
  });

  it('supports colon-prefixed product and variant IDs in draft update, stock receive, and Tier-3 publish/reprice while rejecting traversal', async () => {
    const colonProdId = 'prod:ca405ed54e22df73f13d';
    const colonVarId = 'var:ab4a5840ed2cc1c78369';
    await prisma.product.create({
      data: {
        id: colonProdId,
        name: 'Colon Prefixed Test Antibody',
        brand: 'CST',
        catalogNumber: 'CST-COLON-1',
        category: '一抗',
        subcategory: '单抗和重组抗体',
        spec: '100uL',
        price: 1000,
        originalPrice: 1000,
        pricingMode: 'fixed',
        isListed: false,
        variants: {
          create: {
            id: colonVarId,
            catalogNumber: 'CST-COLON-1-V',
            spec: '100uL',
            salesUnit: '支',
            baseQuantity: 1,
            price: 1000,
            originalPrice: 1000,
            isActive: true,
          },
        },
      },
    });

    const prodVer = await prisma.$transaction(tx => brainV2ProductVersion(tx, colonProdId));
    const draftRes = await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-colon-draft-1',
      productId: colonProdId,
      expectedVersion: prodVer,
      name: 'Colon Prefixed Test Antibody Updated',
      variants: [{ id: colonVarId, catalogNumber: 'CST-COLON-1-V', spec: '100uL', salesUnit: '支', baseQuantity: 1 }],
    }, 200);
    expect(draftRes.data.subjectId).toBe(colonProdId);
    expect(draftRes.data.productId).toBe(colonProdId);

    const invVer = await prisma.$transaction(tx => brainV2InventoryVersion(tx, colonProdId, colonVarId));
    const recvRes = await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-colon-recv-1',
      productId: colonProdId,
      variantId: colonVarId,
      expectedVersion: invVer,
      op: 'receive',
      batchNumber: 'LOT-COLON-001',
      quantity: 5,
    }, 200);
    expect(recvRes.data.productId).toBe(colonProdId);

    const tier3Res = await tier3Exec({
      action: 'catalog.publish_or_reprice_product',
      idempotencyKey: 'w2-colon-pub-1',
      productId: colonProdId,
      expectedVersion: draftRes.data.newVersion,
      isListed: true,
      variants: [{ variantId: colonVarId, price: 1200 }],
    }, 200);
    expect(tier3Res.response.data.subjectId).toBe(colonProdId);
    expect(tier3Res.response.data.productId).toBe(colonProdId);

    // Reject traversal / malformed / wrong-prefix IDs with 400
    await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-colon-bad-1',
      productId: 'prod:../escape',
      expectedVersion: invVer,
      op: 'receive',
      batchNumber: 'LOT-BAD',
      quantity: 1,
    }, 400);
    await execV2({
      action: 'inventory.adjust_stock_batch',
      idempotencyKey: 'w2-colon-bad-2',
      productId: colonProdId,
      variantId: 'var:..',
      expectedVersion: invVer,
      op: 'receive',
      batchNumber: 'LOT-BAD-2',
      quantity: 1,
    }, 400);
    await execV2({
      action: 'catalog.upsert_product_draft',
      idempotencyKey: 'w2-colon-bad-3',
      productId: 'brand:123',
      expectedVersion: prodVer,
      name: 'Should Fail',
    }, 400);
  });
});
