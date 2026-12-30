import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as search } from '@/app/api/internal/harness/v2/read/search/route';
import { GET as catalog } from '@/app/api/internal/harness/v2/read/catalog/route';
import { GET as suppliers } from '@/app/api/internal/harness/v2/read/suppliers/route';
import { GET as inquiry } from '@/app/api/internal/harness/v2/read/inquiries/[id]/route';
import { GET as order } from '@/app/api/internal/harness/v2/read/orders/[id]/route';
import { POST as analytics } from '@/app/api/internal/harness/v2/read/analytics/route';
import { dateKey, dayMilliseconds } from '@/lib/harness-tools/brain-board-contract';
import { loadHarnessToolsConfig, sha256Hex } from '@/lib/harness-tools/auth';
import { merchantOrderApprovalPreview, ORDER_APPROVAL_INCLUDE } from '@/lib/order-approval';
import { acceptMerchantOrder } from '@/lib/merchant-order-acceptance';
import { prisma } from '@/lib/prisma';
import { closeTestDb } from './db-helpers';
import { clearV2Database, configureV2, fixture, seedV2Order, seedV2Records, seedWrittenV2Offer, v2Request } from './harness-brain-v2-fixture';

const f = fixture;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const v2version = /^[a-f0-9]{64}$/;

async function read(response: Response) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(body).toMatchObject({ ok: true, schemaVersion: 2, environment: 'staging', region: 'cn' });
  return body.data;
}

beforeEach(async () => {
  clearV2Database();
  configureV2();
  await seedV2Records();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); closeTestDb(); });

describe('Harness Brain V2 read', () => {
  it('requires the new read scope on the staging machine identity and parses query fields strictly', async () => {
    const path = 'read/search?q=synthetic';
    expect((await search(v2Request(path, { token: null }))).status).toBe(401);
    expect((await search(v2Request(path, { token: 'incorrect' }))).status).toBe(401);
    expect((await search(v2Request(path, { credential: 'legacy' }))).status).toBe(403);
    expect((await search(v2Request(path, { credential: 'execute' }))).status).toBe(403);
    expect((await search(v2Request(path, { region: 'intl' }))).status).toBe(403);
    expect((await search(v2Request(path, { headers: { cookie: 'session=synthetic' } }))).status).toBe(403);
    expect((await search(v2Request(path, { origin: 'https://example.invalid' }))).status).toBe(403);
    for (const suffix of ['&q=duplicate', '&actorId=pretender', '&limit=101', '&page=0']) {
      expect((await search(v2Request(path + suffix))).status).toBe(400);
    }
    configureV2({ revoked: true });
    expect((await search(v2Request(path))).status).toBe(403);
  });

  it('cross-searches the customer, research group, document number, catalog and contact with bounded rows', async () => {
    await seedV2Order();
    const all = await read(await search(v2Request('read/search?q=Synthetic&limit=1')));
    expect(all).toMatchObject({
      sensitivity: 'business_sensitive',
      inquiries: { page: 1, limit: 1, rows: [{ id: f.inquiryId, institution: f.institution, sensitivity: 'business_sensitive' }] },
      orders: { rows: [{ id: f.orderId, researchGroup: { name: f.group } }] },
      products: { rows: [{ id: f.productId, catalogNumber: f.catalogNumber, sensitivity: 'public' }] },
      suppliers: { rows: [{ id: f.contactId, contactName: f.contact, sensitivity: 'business_sensitive' }] },
    });
    for (const query of [f.customer.email, f.group, f.catalogNumber]) {
      const found = await read(await search(v2Request('read/search?q=' + encodeURIComponent(query))));
      expect(found.inquiries.rows[0].id).toBe(f.inquiryId);
      expect(found.orders.rows[0].id).toBe(f.orderId);
    }
    expect((await read(await search(v2Request('read/search?q=' + f.orderId)))).orders.rows[0].id).toBe(f.orderId);
    const empty = await read(await search(v2Request('read/search?q=Synthetic&page=2&limit=1')));
    expect(empty.products).toEqual({ page: 2, limit: 1, rows: [], hasMore: false });
    expect(JSON.stringify(all)).not.toMatch(/synthetic-stored-(?:password|reset-token)/);
  });

  it('marks truncated search variants and pages through all matching specifications', async () => {
    await prisma.productVariant.createMany({ data: Array.from({ length: 12 }, (_, index) => {
      const code = 'SYNTH-VARIANT-' + String(index + 1).padStart(2, '0');
      return { id: code, catalogNumber: code, spec: code, productId: f.productId, price: 100 };
    }) });
    await prisma.productVariant.create({ data: { id: 'unmatched-spec-v2', catalogNumber: 'NO-MATCH',
      productId: f.productId, spec: 'Synthetic alternate packaging', price: 150 } });
    await prisma.inventoryAccount.create({ data: { productId: f.productId, variantId: 'SYNTH-VARIANT-11', availableQuantity: 2, actualQuantity: 4 } });

    const found = await read(await search(v2Request('read/search?q=SYNTH-VARIANT')));
    const product = found.products.rows[0];
    expect(product).toMatchObject({ id: f.productId, variantsHasMore: true });
    expect(product.variants).toHaveLength(10);
    expect(product.variantsNextUrl).toContain('productId=' + f.productId);
    const nextPath = product.variantsNextUrl.replace('/api/internal/harness/v2/', '');
    const next = (await read(await catalog(v2Request(nextPath)))).products.rows[0];
    expect(next).toMatchObject({ variantsPage: 2, variantsLimit: 10, variantsHasMore: false, variants: [
      { catalogNumber: 'SYNTH-VARIANT-11', stock: { availableQuantity: 2 } }, { catalogNumber: 'SYNTH-VARIANT-12' },
    ] });
    expect((await catalog(v2Request('read/catalog?variantPage=2'))).status).toBe(400);
  });

  it('returns inquiry versions, prices, missing reasons, original feedback and the written offer', async () => {
    const quote = await prisma.quote.create({ data: {
      inquiryId: f.inquiryId, version: 1, status: 'superseded', subtotal: 198,
      items: { create: { inquiryItemId: f.inquiryItemId, position: 0, productId: f.productId,
        name: f.product, catalogNumber: f.catalogNumber, unitPrice: 99, quantity: 2, lineTotal: 198 } },
    } });
    await prisma.inquiryFeedback.create({ data: {
      inquiryId: f.inquiryId, quoteId: quote.id, quoteVersion: 1, actorType: 'customer', actorEmail: f.customer.email,
      channel: 'website', feedbackType: 'terms_change',
      content: '请确认供货期限。银行卡号：1234 5678 9012 3456。客户要求按原包装发货。',
    } });
    await seedWrittenV2Offer('Synthetic original supplier reply, API_KEY=synthetic-credential');
    await prisma.inquiryItem.create({ data: {
      inquiryId: f.inquiryId, position: 1, name: 'Unmatched Synthetic Product', catalogNumber: 'SYNTH-UNKNOWN',
      quantity: 1, metadata: '{"apiKey":"synthetic-embedded-key","系统 密钥":"synthetic-chinese-key","referenceNumber":1234567890123456,"originalPackaging":"original pack"}',
    } });
    const data = await read(await inquiry(v2Request('read/inquiries/' + f.inquiryId), params(f.inquiryId)));
    expect(data.inquiry).toMatchObject({ name: f.customer.name, institution: f.institution, notes: 'Please quote two authentic packs' });
    expect(data.expectedVersion).toMatch(v2version);
    expect(data.lines.rows[0].currentPricing).toMatchObject({ discountPolicy: 'supplier_written_reply', unitPrice: expect.any(Number) });
    expect(data.lines.rows[0].pricingBasis).toMatchObject({ discountPolicy: 'supplier_written_reply', steps: expect.any(Array) });
    expect(data.lines.rows[1].metadata).toContain('original pack');
    expect(data.pricing.missingReasons.rows).toEqual(expect.arrayContaining([expect.objectContaining({ catalogNumber: 'SYNTH-UNKNOWN' })]));
    expect(data.quotes.rows).toMatchObject([{ id: quote.id, version: 1, subtotal: 198 }]);
    expect(data.quoteLines.rows).toMatchObject([{ quoteId: quote.id, unitPrice: 99, lineTotal: 198 }]);
    expect(data.customerFeedback.rows[0].content).toContain('客户要求按原包装发货。');
    expect(data.supplierWrittenQuotes.rows[0].reply).toMatchObject({ supplier: f.company, reference: 'SYNTH-WRITTEN-OFFER' });
    expect(JSON.stringify(data)).not.toMatch(/synthetic-(?:credential|embedded-key|chinese-key)|1234567890123456|5678 9012 3456|系统 密钥/);
    expect(data.availableActions[0]).toMatchObject({ enabled: false, expectedVersion: data.expectedVersion });
  });

  it('matches directory contacts by brand and company and distinguishes registered purchase history from drafts', async () => {
    await seedV2Order();
    await prisma.inventoryAccount.create({ data: { productId: f.productId, availableQuantity: 3, actualQuantity: 5 } });
    const listing = await read(await suppliers(v2Request('read/suppliers?brandId=' + f.brandId + '&company=Synthetic')));
    expect(listing.createExpectedVersion).toMatch(v2version);
    expect(listing.contacts.rows[0]).toMatchObject({ id: f.contactId, sourceReference: 'https://supplier.example.invalid/contact',
      expectedVersion: expect.stringMatching(v2version) });

    const stamp = new Date().toISOString();
    await prisma.purchaseOrder.create({ data: { id: 'synthetic-purchase-history', orderId: f.orderId,
      groupKey: 'synthetic-group-key', status: 'draft', createdAt: stamp, updatedAt: stamp } });
    await prisma.purchaseRequirement.create({ data: { orderItemId: f.orderItemId, orderId: f.orderId,
      ownerId: f.actor.id, purchaseOrderId: 'synthetic-purchase-history', source: '{}', terms: '{}', createdAt: stamp, updatedAt: stamp } });
    const path = 'read/catalog?catalogNumber=' + f.catalogNumber;
    const before = await read(await catalog(v2Request(path)));
    expect(before.products.rows[0]).toMatchObject({ hasHistoricalPurchase: false, stock: { availableQuantity: 3 },
      matchedSuppliers: [{ id: f.contactId }] });
    await prisma.purchaseActivity.create({ data: { id: 'synthetic-registration', orderId: f.orderId,
      purchaseOrderId: 'synthetic-purchase-history', actorId: f.actor.id, action: 'register_order',
      detail: '{}', createdAt: stamp } });
    const after = await read(await catalog(v2Request(path)));
    expect(after.products.rows[0].hasHistoricalPurchase).toBe(true);
    await prisma.brand.create({ data: { id: 'synthetic-renamed-brand', name: 'Synthetic Later Brand' } });
    await prisma.product.update({ where: { id: f.productId }, data: { brand: 'Synthetic Later Brand', brandRecordId: 'synthetic-renamed-brand' } });
    expect((await read(await catalog(v2Request(path)))).products.rows[0].hasHistoricalPurchase).toBe(false);
  });

  it('returns order stock, terms, procurement contacts, fulfillment, finance and after-sales', async () => {
    await seedV2Order();
    await prisma.inventoryAccount.create({ data: { productId: f.productId, availableQuantity: 8, actualQuantity: 8 } });
    await prisma.shipment.create({ data: {
      orderId: f.orderId, carrier: 'Synthetic courier', trackingNumber: 'SYNTH-LOGISTICS',
      items: { create: { orderItemId: f.orderItemId, quantity: 1 } },
    } });
    await prisma.afterSaleCase.create({ data: {
      orderId: f.orderId, orderItemId: f.orderItemId, quantity: 1, issue: 'damage', channel: 'website',
      report: 'Synthetic customer reported a cracked box', reportedAt: new Date(), sourceReference: 'SYNTH-REPORT',
      sourceSha256: 'a'.repeat(64), sourceRow: 1, sourceKey: 'synthetic-case-source', createdBy: f.actor.id,
    } });
    const data = await read(await order(v2Request('read/orders/' + f.orderId), params(f.orderId)));
    expect(data).toMatchObject({
      order: { id: f.orderId, organization: { name: f.institution } },
      recipient: { address: 'Synthetic receiving building', institution: f.institution },
      lines: { rows: [{ item: { id: f.orderItemId, price: 100 }, inventory: { availableQuantity: 8 }, expectedVersion: expect.stringMatching(v2version) }] },
      payment: { method: 'bank_transfer', credit: { applicable: true }, creditTransactions: { rows: [] } },
      procurement: { matchedSuppliers: [{ brand: { id: f.brandId }, contacts: [{ id: f.contactId }] }] },
      fulfillment: { shipments: { rows: [{ trackingNumber: 'SYNTH-LOGISTICS' }] } },
      finance: { currency: 'CNY', cashPostings: { rows: [] }, invoicePlans: { rows: [] }, invoiceAllocations: { rows: [] } },
      afterSales: { cases: { rows: [{ report: 'Synthetic customer reported a cracked box' }] } },
    });
    expect(data.availableActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'order.accept', expectedVersion: expect.stringMatching(v2version) }),
      expect.objectContaining({ action: 'purchase.record_offline_or_manual', expectedVersion: expect.stringMatching(v2version) }),
    ]));
  });

  it('groups confirmed sales, historical receivables and active promotions without inventing costs', async () => {
    await seedV2Order();
    await prisma.$transaction(async tx => {
      const row = await tx.order.findUniqueOrThrow({ where: { id: f.orderId }, include: ORDER_APPROVAL_INCLUDE });
      const preview = await merchantOrderApprovalPreview(tx, row);
      await acceptMerchantOrder(tx, { orderId: row.id, approvalVersion: preview?.version, actor: f.actor, reason: null });
    });
    const now = Date.now();
    await prisma.order.create({ data: { id: 'ORD-20261101-002', email: f.customer.email, customerId: f.customer.id,
      status: 'confirmed', subtotal: 100, total: 100, createdAt: new Date(now - dayMilliseconds) } });
    await prisma.accountReceivable.update({ where: { orderId: f.orderId }, data: {
      dueAt: new Date(now - 2 * dayMilliseconds), termStartedAt: new Date(now - 32 * dayMilliseconds), status: 'overdue',
    } });
    await prisma.promotion.create({ data: { name: 'Synthetic Running Promotion', status: 'active', type: 'discount_rate', value: 0.9,
      startsAt: new Date(now - dayMilliseconds), endsAt: new Date(now + dayMilliseconds) } });
    const body = { startDate: dateKey(now - dayMilliseconds), endDate: dateKey(now), granularity: 'day', groupBy: 'brand' };
    const data = await read(await analytics(v2Request('read/analytics', { body })));
    expect(data.totals).toMatchObject({ confirmedOrderCount: 1, confirmedSalesCents: 20_000,
      procurementCostEstimateCents: null, grossMarginEstimatePercent: null, overdueReceivableCents: 20_000, signedRevenueCents: 0,
      currentAcceptanceReviewCount: 1 });
    expect(data.metricDefinitions.currentAcceptanceReviewCount).toMatchObject({
      statusObservedAt: expect.any(String), groupedBy: 'order_created_at',
    });
    expect(data.groups.rows).toEqual(expect.arrayContaining([expect.objectContaining({ key: f.brand, confirmedSalesCents: 20_000 })]));
    expect(data.series).toHaveLength(2);
    expect(data.series.map((row: { currentAcceptanceReviewCount: number }) => row.currentAcceptanceReviewCount)).toEqual([1, 0]);
    expect(data.researchGroups.rows).toMatchObject([{ id: f.groupId, name: f.group, confirmedSalesCents: 20_000 }]);
    expect(data.promotions).toMatchObject({ activeCount: 1, active: { rows: [{ name: 'Synthetic Running Promotion' }] } });
    for (const bad of [{ ...body, amount: 1 }, { ...body, startDate: '2026-02-30' }, { ...body, granularity: 'hour' }]) {
      expect((await analytics(v2Request('read/analytics', { body: bad }))).status).toBe(400);
    }
  });

  it('allows read-only legacy brain scope alongside Brain V2 while still rejecting V1 write scope mixing', async () => {
    const readToken = 'synthetic-brain-v2-read-secret';
    const baseClient = {
      clientId: 'synthetic-brain-v2-read',
      tokenSha256: sha256Hex(readToken),
      allowedRegions: ['cn'],
      expiresAt: '2099-01-01T00:00:00.000Z',
    };
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
      enabled: true,
      environment: 'staging',
      clients: [{ ...baseClient, scopes: ['harness.brain.v2.read', 'harness.brain.read'] }],
    }));
    const loaded = loadHarnessToolsConfig();
    expect(loaded?.clients[0]?.scopes).toEqual(['harness.brain.v2.read', 'harness.brain.read']);
    const data = await read(await search(v2Request('read/search?q=Synthetic')));
    expect(data.inquiries.rows[0].id).toBe(f.inquiryId);

    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
      enabled: true,
      environment: 'staging',
      clients: [{ ...baseClient, scopes: ['harness.brain.v2.read', 'harness.brain.write.l2'] }],
    }));
    expect(loadHarnessToolsConfig()).toBeNull();
    expect((await search(v2Request('read/search?q=Synthetic'))).status).toBe(503);
  });

  it('accepts seeded brand:<hex> IDs in catalog and suppliers queries while rejecting path traversal', async () => {
    const colonBrandId = 'brand:416263616D';
    await prisma.brand.create({ data: { id: colonBrandId, name: 'Synthetic Prefix Brand', isActive: true } });
    await prisma.product.create({
      data: {
        id: 'synthetic-prefix-product',
        name: 'Synthetic Prefixed Product',
        brand: 'Synthetic Prefix Brand',
        brandRecordId: colonBrandId,
        catalogNumber: 'SYNTH-PREFIX-01',
        category: '试剂',
        spec: '100uL',
        price: 100,
        originalPrice: 100,
      },
    });
    await prisma.businessLetterContact.update({
      where: { id: f.contactId },
      data: { brandIds: JSON.stringify([f.brandId, colonBrandId]) },
    });

    const cat = await read(await catalog(v2Request(`read/catalog?brandId=${colonBrandId}`)));
    expect(cat.products.rows).toMatchObject([{ id: 'synthetic-prefix-product', brandRecord: { id: colonBrandId } }]);

    const sup = await read(await suppliers(v2Request(`read/suppliers?brandId=${colonBrandId}`)));
    expect(sup.contacts.rows[0].id).toBe(f.contactId);

    expect((await catalog(v2Request('read/catalog?brandId=brand:../escape'))).status).toBe(400);
    expect((await suppliers(v2Request('read/suppliers?brandId=brand:..'))).status).toBe(400);
  });

  it('accepts colon-prefixed product and variant IDs in catalog queries while keeping path IDs strict', async () => {
    const colonProdId = 'prod:ca405ed54e22df73f13d';
    const colonVarId = 'var:ab4a5840ed2cc1c78369';
    const colonBrandSkuId = 'product:gibco:A5256701';
    await prisma.product.create({
      data: {
        id: colonProdId,
        name: 'Synthetic Colon Product',
        brand: 'Synthetic Brand',
        catalogNumber: 'SYNTH-COLON-01',
        category: '试剂',
        spec: '100uL',
        price: 100,
        originalPrice: 100,
        variants: {
          create: {
            id: colonVarId,
            catalogNumber: 'SYNTH-COLON-01-V',
            spec: '500uL',
            price: 300,
            originalPrice: 300,
          },
        },
      },
    });
    await prisma.product.create({
      data: {
        id: colonBrandSkuId,
        name: 'Synthetic Gibco Product',
        brand: 'Gibco',
        catalogNumber: 'A5256701',
        category: '试剂',
        spec: '500mL',
        price: 200,
        originalPrice: 200,
      },
    });

    const cat = await read(await catalog(v2Request(`read/catalog?productId=${colonProdId}`)));
    expect(cat.products.rows).toHaveLength(1);
    expect(cat.products.rows[0].id).toBe(colonProdId);
    expect(cat.products.rows[0].variants[0].id).toBe(colonVarId);

    const cat2 = await read(await catalog(v2Request(`read/catalog?productId=${colonBrandSkuId}`)));
    expect(cat2.products.rows[0].id).toBe(colonBrandSkuId);

    expect((await catalog(v2Request('read/catalog?productId=prod:../escape'))).status).toBe(400);
    expect((await catalog(v2Request('read/catalog?productId=brand:123'))).status).toBe(400);
    expect((await catalog(v2Request('read/catalog?productId=prod::a'))).status).toBe(400);

    // Path-level IDs remain strictly closed against colon prefixes
    expect((await order(v2Request(`read/orders/${colonProdId}`), { params: Promise.resolve({ id: colonProdId }) })).status).toBe(400);
    expect((await inquiry(v2Request(`read/inquiries/${colonBrandSkuId}`), { params: Promise.resolve({ id: colonBrandSkuId }) })).status).toBe(400);
  });

  it('projects tax-inclusive catalogUnitCostCents on order and inquiry lines without borrowing single-unit cost onto unpriced multi-pack variants', async () => {
    await seedV2Order();
    await prisma.product.update({
      where: { id: f.productId },
      data: { price: 3479, costPrice: 1100 },
    });
    const tier10Id = 'synthetic-variant-tier-10';
    const unpricedTierId = 'synthetic-variant-unpriced-10';
    const excludedVatProductId = 'synthetic-product-excl-vat';
    await prisma.productVariant.createMany({
      data: [
        {
          id: tier10Id,
          productId: f.productId,
          catalogNumber: 'SYNTH-FBS-10',
          spec: '10 bottles pack',
          packageType: 'tier',
          salesUnit: 'set',
          baseQuantity: 10,
          price: 34790,
          promotionalPrice: 20990,
          costPrice: 11000,
        },
        {
          id: unpricedTierId,
          productId: f.productId,
          catalogNumber: 'SYNTH-FBS-UNPRICED-10',
          spec: '10 bottles unpriced pack',
          packageType: 'tier',
          salesUnit: 'set',
          baseQuantity: 10,
          price: 34790,
          costPrice: null,
        },
      ],
    });
    await prisma.product.create({
      data: {
        id: excludedVatProductId,
        name: 'Synthetic Excluded VAT Product',
        brand: f.brand,
        brandRecordId: f.brandId,
        catalogNumber: 'SYNTH-EXCL-VAT',
        category: '试剂',
        spec: '100mL',
        price: 200,
        originalPrice: 250,
        costPrice: 100,
        costTaxBasis: 'excluded',
        costVatRate: 0.13,
      },
    });
    await prisma.orderItem.update({
      where: { id: f.orderItemId },
      data: {
        unitPrice: 15999,
        quantity: 1,
        metadata: JSON.stringify({ variantId: tier10Id, spec: '10 bottles pack' }),
      },
    });
    await prisma.orderItem.createMany({
      data: [
        {
          id: 'synthetic-order-item-unpriced-tier',
          orderId: f.orderId,
          position: 1,
          productId: f.productId,
          catalogNumber: 'SYNTH-FBS-UNPRICED-10',
          name: 'Synthetic Unpriced Pack',
          brand: f.brand,
          unitPrice: 20990,
          quantity: 1,
          metadata: JSON.stringify({ variantId: unpricedTierId, spec: '10 bottles unpriced pack' }),
        },
        {
          id: 'synthetic-order-item-excl-vat',
          orderId: f.orderId,
          position: 2,
          productId: excludedVatProductId,
          catalogNumber: 'SYNTH-EXCL-VAT',
          name: 'Synthetic Excluded VAT Product',
          brand: f.brand,
          unitPrice: 200,
          quantity: 2,
        },
      ],
    });
    await prisma.inquiryItem.update({
      where: { id: f.inquiryItemId },
      data: {
        productId: f.productId,
        metadata: JSON.stringify({ variantId: tier10Id, spec: '10 bottles pack' }),
      },
    });

    const orderBody = await read(await order(v2Request('read/orders/' + f.orderId), params(f.orderId)));
    const byId = new Map(orderBody.lines.rows.map((row: { item: { id: string }; catalogUnitCostCents: number | null }) => [row.item.id, row]));
    expect(byId.get(f.orderItemId)).toMatchObject({
      catalogUnitCostCents: 1_100_000,
      purchaseUnitCostCents: null,
    });
    expect(byId.get('synthetic-order-item-unpriced-tier')).toMatchObject({
      catalogUnitCostCents: null,
    });
    expect(byId.get('synthetic-order-item-excl-vat')).toMatchObject({
      catalogUnitCostCents: 11_300,
    });

    const inquiryBody = await read(await inquiry(v2Request('read/inquiries/' + f.inquiryId), params(f.inquiryId)));
    expect(inquiryBody.lines.rows[0]).toMatchObject({
      id: f.inquiryItemId,
      catalogUnitCostCents: 1_100_000,
    });
  });
});
