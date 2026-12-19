// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { GET } from '@/app/api/admin/users/meta/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const { requireAdmin, getAdminPermissions } = vi.hoisted(() => ({ requireAdmin: vi.fn(), getAdminPermissions: vi.fn() }));
vi.mock('@/lib/session', () => ({ requireAdmin, getAdminPermissions }));

const admin = { id: 'meta-admin', email: 'meta-admin@example.test', role: 'admin' };
const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 });

describe('GET /api/admin/users/meta', () => {
  afterAll(closeTestDb);
  beforeEach(() => {
    clearAllTables(getTestDb());
    seedAdmin(getTestDb(), admin.id, admin.email);
    getTestDb().exec(`
      INSERT INTO DiscountTemplate(id,name,discountRate,brandDiscounts,description,createdAt,updatedAt)
        VALUES('meta-template','Private template',0.8,'{}','private',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
      INSERT INTO organizations(id,name,status,owner_user_id) VALUES('meta-org','Synthetic organization','active','${admin.id}');
      INSERT INTO ResearchGroup(id,name,updatedAt) VALUES('meta-group','Synthetic group',CURRENT_TIMESTAMP);
    `);
    requireAdmin.mockReset();
    getAdminPermissions.mockReset();
  });

  it('returns only the metadata allowed by each read scope', async () => {
    requireAdmin.mockImplementation(async (permission: string) => {
      if (permission === 'customers.read' || permission === 'pricing.read' || permission === 'finance.read') return admin;
      return forbidden();
    });
    getAdminPermissions.mockResolvedValue(['customers.read', 'pricing.read', 'finance.read']);

    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.tiers[0]).toEqual({ level: 0, name: 'standard', min: 0, discountRate: 1, creditLimit: 0 });
    expect(body.templates).toEqual([{ id: 'meta-template', name: 'Private template' }]);
    expect(body.organizations).toEqual([{ id: 'meta-org', name: 'Synthetic organization' }]);
    expect(body.groups).toEqual([{ id: 'meta-group', name: 'Synthetic group', status: 'pending' }]);
    expect(requireAdmin).toHaveBeenCalledWith('customers.read');
    expect(getAdminPermissions).toHaveBeenCalledWith(admin);
  });

  it('keeps policy values out of customer-only metadata while preserving template names', async () => {
    requireAdmin.mockImplementation(async (permission: string) => permission === 'customers.read' ? admin : forbidden());
    getAdminPermissions.mockResolvedValue(['customers.read']);

    const body = await (await GET()).json();
    expect(body.tiers[0]).toEqual({ level: 0, name: 'standard' });
    expect(body.tiers.every((tier: Record<string, unknown>) => !('min' in tier) && !('discountRate' in tier) && !('creditLimit' in tier))).toBe(true);
    expect(body.templates).toEqual([{ id: 'meta-template', name: 'Private template' }]);
  });

  it('returns pricing thresholds and discounts without exposing credit limits', async () => {
    requireAdmin.mockResolvedValue(admin);
    getAdminPermissions.mockResolvedValue(['customers.read', 'pricing.read']);

    const body = await (await GET()).json();
    expect(body.tiers[0]).toEqual({ level: 0, name: 'standard', min: 0, discountRate: 1 });
    expect(body.tiers[0]).not.toHaveProperty('creditLimit');
    expect(body.templates).toEqual([{ id: 'meta-template', name: 'Private template' }]);
  });

  it('returns credit limits without exposing pricing thresholds or discounts', async () => {
    requireAdmin.mockResolvedValue(admin);
    getAdminPermissions.mockResolvedValue(['customers.read', 'finance.read']);

    const body = await (await GET()).json();
    expect(body.tiers[0]).toEqual({ level: 0, name: 'standard', creditLimit: 0 });
    expect(body.tiers[0]).not.toHaveProperty('min');
    expect(body.tiers[0]).not.toHaveProperty('discountRate');
  });

  it('requires customers.read before evaluating the narrower metadata scopes', async () => {
    requireAdmin.mockImplementation(async () => forbidden());

    const response = await GET();
    expect(response.status).toBe(403);
    expect(requireAdmin).toHaveBeenCalledTimes(1);
    expect(requireAdmin).toHaveBeenCalledWith('customers.read');
  });
});
