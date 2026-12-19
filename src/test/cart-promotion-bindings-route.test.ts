import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/promotions/cart/route';
import { PromotionRepository } from '@/lib/promotion-repository';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';

describe('POST /api/promotions/cart visibility', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  afterEach(() => vi.unstubAllEnvs());

  it('returns only available catalog identities and visible campaign bindings for a mixed cart', async () => {
    vi.stubEnv('PROMOTION_FOUNDATION_ENABLED', 'true');
    const db = getTestDb();
    clearAllTables(db);
    const insert = db.prepare('INSERT INTO Product (id, catalogNumber, name, brand, price, updatedAt) VALUES (?, ?, ?, ?, 100, datetime(\'now\'))');
    for (const [id, catalog, brand] of [
      ['visible', 'VISIBLE', '示例'], ['hidden', 'HIDDEN', '示例'], ['deleted', 'DELETED', '示例'],
      ['hazardous', 'HAZARDOUS', '示例'], ['pack-parent', 'PARENT', '示例'], ['fallback-visible', 'HIDDEN', '其他品牌'],
    ]) insert.run(id, catalog, id, brand);
    db.prepare(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES
      ('active-pack', 'pack-parent', 'ACTIVE-PACK', '小盒', 200),
      ('inactive-pack', 'pack-parent', 'INACTIVE-PACK', '大盒', 300),
      ('hidden-pack', 'hidden', 'HIDDEN-PACK', '盒', 300)`).run();
    const campaign = new PromotionRepository(db).save({
      name: '示例活动', status: 'active',
      startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 60_000).toISOString(),
      ruleDefinition: { schemaVersion: 1, template: 'addon', repeat: true, maxApplications: null, partialBenefit: true,
        groups: [{ key: 'main', role: 'qualifier', quantity: 2, unit: '盒' }, { key: 'addon', role: 'benefit', quantity: 1, unit: '盒' }],
        benefit: { kind: 'fixed-price', unitPriceCents: 1000 },
      },
      products: [
        ...['visible', 'hidden', 'deleted', 'hazardous'].map((productId) => ({ productId, variantId: null, groupKey: 'main' })),
        ...['active-pack', 'inactive-pack'].map((variantId) => ({ productId: 'pack-parent', variantId, groupKey: 'addon' })),
        { productId: 'hidden', variantId: 'hidden-pack', groupKey: 'addon' },
      ],
    }, 'synthetic-admin');
    db.prepare("UPDATE Product SET isListed = 0 WHERE id = 'hidden'").run();
    db.prepare("UPDATE Product SET deletedAt = datetime('now') WHERE id = 'deleted'").run();
    db.prepare("UPDATE Product SET hazardous = 1 WHERE id = 'hazardous'").run();
    db.prepare("UPDATE ProductVariant SET isActive = 0 WHERE id = 'inactive-pack'").run();

    const resolve = (items: object[]) => POST(new NextRequest('http://localhost/api/promotions/cart', {
      method: 'POST', headers: { 'x-forwarded-for': '192.0.2.3' }, body: JSON.stringify(items),
    }));
    const unavailable = [
      { productId: 'hidden' }, { catalogNumber: 'HIDDEN', brand: '示例' },
      { productId: 'hidden', catalogNumber: 'HIDDEN', brand: '其他品牌' }, { productId: 'deleted' },
      { productId: 'hazardous' }, { productId: 'hidden', variantId: 'hidden-pack' },
      { productId: 'pack-parent', variantId: 'inactive-pack' },
    ];
    const unavailableResponse = await resolve(unavailable);
    expect(unavailableResponse.status).toBe(200);
    expect(await unavailableResponse.json()).toEqual({
      enabled: true, resolved: unavailable.map((_, index) => ({ id: String(index), productId: '', variantId: null })), campaigns: [],
    });

    const mixed = await resolve([
      { catalogNumber: 'VISIBLE', brand: '示例' }, { productId: 'pack-parent', variantId: 'active-pack' }, ...unavailable,
    ]);
    expect(mixed.status).toBe(200);
    const data = await mixed.json();
    expect(data.resolved.slice(0, 2)).toEqual([
      { id: '0', productId: 'visible', variantId: null }, { id: '1', productId: 'pack-parent', variantId: 'active-pack' },
    ]);
    expect(data.campaigns).toHaveLength(1);
    expect(data.campaigns[0]).toMatchObject({
      id: campaign.id, bindings: expect.arrayContaining([
        { productId: 'visible', variantId: null, groupKey: 'main' },
        { productId: 'pack-parent', variantId: 'active-pack', groupKey: 'addon' },
      ]),
    });
    expect(data.campaigns[0].bindings).toHaveLength(2);
  });
});
