import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  getAdminPermissions: vi.fn(),
}));
vi.mock('@/lib/session', () => mocks);

import { GET } from '@/app/api/admin/inventory/catalog/route';
import { clearAllTables, closeTestDb, getTestDb } from './db-helpers';
import { prisma } from '@/lib/prisma';

describe('admin inventory catalog route', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllTables(getTestDb());
    mocks.requireAdmin.mockResolvedValue({ id: 'inventory-admin', role: 'admin' });
    mocks.getAdminPermissions.mockResolvedValue(['inventory.read']);
  });

  it('allows inventory-only operators and returns only safe catalog fields and active variants', async () => {
    await prisma.product.create({
      data: {
        id: 'p-catalog', catalogNumber: 'CAT-1', name: '安全目录商品', brand: '示例品牌',
        price: 123, costPrice: 45, promotionalPrice: 99, stockQuantity: 0,
        variants: {
          create: [
            { id: 'v-active', catalogNumber: 'CAT-1-50', spec: '50 mL', salesUnit: '盒', price: 200, isActive: true },
            { id: 'v-inactive', catalogNumber: 'CAT-1-OLD', spec: '旧规格', salesUnit: '盒', price: 300, isActive: false },
          ],
        },
      },
    });

    const response = await GET(new NextRequest('http://localhost/api/admin/inventory/catalog?search=CAT-1'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.products).toEqual([{
      id: 'p-catalog', catalogNumber: 'CAT-1', name: '安全目录商品', brand: '示例品牌', spec: null, salesUnit: null,
      variants: [{ id: 'v-active', catalogNumber: 'CAT-1-50', spec: '50 mL', salesUnit: '盒' }],
    }]);
    expect(JSON.stringify(body)).not.toContain('123');
    expect(JSON.stringify(body)).not.toContain('45');
    expect(JSON.stringify(body)).not.toContain('99');
    expect(JSON.stringify(body)).not.toContain('CAT-1-OLD');
    expect(mocks.requireAdmin).toHaveBeenCalledWith();
  });

  it('accepts inventory.write without inventory.read and rejects unrelated admins', async () => {
    mocks.getAdminPermissions.mockResolvedValueOnce(['inventory.write']);
    const allowed = await GET(new NextRequest('http://localhost/api/admin/inventory/catalog'));
    expect(allowed.status).toBe(200);

    mocks.getAdminPermissions.mockResolvedValueOnce(['products.read']);
    const denied = await GET(new NextRequest('http://localhost/api/admin/inventory/catalog'));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ error: 'Forbidden', requiredPermission: 'inventory.read' });
  });

  it('returns the session response before querying permissions', async () => {
    mocks.requireAdmin.mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));
    const response = await GET(new NextRequest('http://localhost/api/admin/inventory/catalog'));
    expect(response.status).toBe(403);
    expect(mocks.getAdminPermissions).not.toHaveBeenCalled();
  });
});
