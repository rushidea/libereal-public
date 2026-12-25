import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));

import { GET as catalogGET } from '@/app/api/admin/orders/catalog/route';
import { GET as customersGET } from '@/app/api/admin/customers/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

describe('GET /api/admin/orders/catalog and /api/admin/customers', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
  });

  it('enforces orders.read on /api/admin/orders/catalog and hides cost/minimum prices', async () => {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO Product (
        id, catalogNumber, name, brand, spec, salesUnit, price, originalPrice, promotionalPrice,
        costPrice, minimumSalePrice, inStock, stockQuantity, isListed, casNumber, applications, reactivity, createdAt, updatedAt
      ) VALUES
        ('p_live', 'AB-100', '抗兔二抗', 'Abcam', '100 ul', '支', 1200, 1500, 999, 600, 800, 1, 5, 1, '123-45-6', '[]', '[]', datetime('now'), datetime('now')),
        ('p_out', 'SIG-200', '缓冲盐', 'Sigma', '500 g', '瓶', 300, 350, NULL, 150, 200, 0, 0, 1, NULL, '[]', '[]', datetime('now'), datetime('now')),
        ('p_del', 'DEL-300', '已删除', 'Test', '1 mL', '支', 100, 100, NULL, 50, 60, 1, 1, 0, NULL, '[]', '[]', datetime('now'), datetime('now'))
    `).run();
    db.prepare(`UPDATE Product SET deletedAt = datetime('now') WHERE id = 'p_del'`).run();
    db.prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice, promotionalPrice, costPrice, minimumSalePrice, packageType, salesUnit, baseQuantity, isActive)
      VALUES
        ('v_active', 'p_live', 'AB-100-500', '500 ul', 4800, 5500, 4200, 2400, 3200, 'box', '盒', 5, 1),
        ('v_inactive', 'p_live', 'AB-100-OLD', '50 ul', 700, 800, NULL, 300, 400, NULL, '支', 1, 0)
    `).run();

    const bySpec = await catalogGET(new NextRequest('http://localhost:3000/api/admin/orders/catalog?q=500+ul'));
    expect(bySpec.status).toBe(200);
    const specJson = await bySpec.json();
    expect(specJson.products).toHaveLength(1);
    const product = specJson.products[0];
    expect(product).toMatchObject({
      id: 'p_live',
      catalogNumber: 'AB-100',
      name: '抗兔二抗',
      brand: 'Abcam',
      price: 1200,
      originalPrice: 1500,
      promotionalPrice: 999,
      casNumber: '123-45-6',
    });
    expect(product).not.toHaveProperty('costPrice');
    expect(product).not.toHaveProperty('minimumSalePrice');
    expect(product.variants).toEqual([
      {
        id: 'v_active',
        catalogNumber: 'AB-100-500',
        spec: '500 ul',
        price: 4800,
        originalPrice: 5500,
        promotionalPrice: 4200,
        packageType: 'box',
        salesUnit: '盒',
        baseQuantity: 5,
        shippingWeightKg: null,
      },
    ]);

    const byCas = await catalogGET(new NextRequest('http://localhost:3000/api/admin/orders/catalog?q=123-45-6&inStockOnly=true'));
    expect(byCas.status).toBe(200);
    expect((await byCas.json()).products.map((p: { id: string }) => p.id)).toEqual(['p_live']);

    const limited = await catalogGET(new NextRequest('http://localhost:3000/api/admin/orders/catalog?limit=1'));
    expect(limited.status).toBe(200);
    expect((await limited.json()).products).toHaveLength(1);

    db.prepare("UPDATE AdminRole SET key = 'test_no_orders' WHERE key = 'super_admin'").run();
    db.prepare("DELETE FROM AdminRolePermission WHERE permissionId = 'perm_orders_read'").run();
    const forbidden = await catalogGET(new NextRequest('http://localhost:3000/api/admin/orders/catalog?q=Abcam'));
    expect(forbidden.status).toBe(403);
  });

  it('filters deactivated customers by default and supports q and limit on /api/admin/customers', async () => {
    const db = getTestDb();
    seedUser(db, { id: 'c_active_1', email: 'alice@lab.edu', name: '张爱丽', institution: '清华大学', phone: '13800001111' });
    seedUser(db, { id: 'c_active_2', email: 'bob@bio.edu', name: '李明', institution: '北京大学', phone: '13900002222' });
    seedUser(db, { id: 'c_deact', email: 'gone@lab.edu', name: '已注销客户', institution: '复旦大学' });
    db.prepare(`UPDATE User SET deactivatedAt = datetime('now') WHERE id = 'c_deact'`).run();

    const defaultRes = await customersGET(new NextRequest('http://localhost:3000/api/admin/customers'));
    expect(defaultRes.status).toBe(200);
    const defaultIds = (await defaultRes.json()).customers.map((c: { id: string }) => c.id);
    expect(defaultIds).toEqual(expect.arrayContaining(['c_active_1', 'c_active_2']));
    expect(defaultIds).not.toContain('c_deact');

    const withDeactivated = await customersGET(new NextRequest('http://localhost:3000/api/admin/customers?includeDeactivated=true'));
    expect((await withDeactivated.json()).customers.map((c: { id: string }) => c.id)).toContain('c_deact');

    const searchRes = await customersGET(new NextRequest('http://localhost:3000/api/admin/customers?q=%E6%B8%85%E5%8D%8E'));
    expect((await searchRes.json()).customers.map((c: { id: string }) => c.id)).toEqual(['c_active_1']);

    const limitRes = await customersGET(new NextRequest('http://localhost:3000/api/admin/customers?limit=1'));
    expect((await limitRes.json()).customers).toHaveLength(1);
  });
});
