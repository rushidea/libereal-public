import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));

vi.mock('@/lib/admin-mfa-settings', () => ({
  isAdminMfaScenarioEnabled: vi.fn(async () => false),
  requiresAdminMfaForPermission: vi.fn(async () => false),
}));

import { GET as suppliersGET, POST as suppliersPOST } from '@/app/api/admin/suppliers/route';
import { PUT as supplierPUT } from '@/app/api/admin/suppliers/[id]/route';
import { POST as agreementPOST } from '@/app/api/admin/suppliers/[id]/agreements/route';
import { PUT as agreementPUT } from '@/app/api/admin/suppliers/[id]/agreements/[agreementId]/route';
import { POST as contactPOST } from '@/app/api/admin/suppliers/[id]/contacts/route';
import { loadBrandCostDiscounts } from '@/lib/discount-brand-cost';
import { readBrainV2Catalog, readBrainV2Suppliers, brainV2ContactVersion } from '@/lib/harness-tools/brain-v2-read';
import * as userPerms from '@/lib/admin-user-permissions';

describe('Supply Chain & Brand Agreements API + Harness V2 read', () => {
  beforeAll(() => {
    getTestDb();
  });
  afterAll(() => {
    closeTestDb();
  });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    db.prepare(`
      INSERT INTO Brand (id, name, isActive, updatedAt)
      VALUES ('brand-tf', 'Thermo Fisher', 1, datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, subBrand, brandRecordId, price, originalPrice, costPrice, cost_tax_basis, createdAt, updatedAt)
      VALUES
        ('p-tf-fb', 'FB-001', 'FB试剂', 'Thermo Fisher', 'Fisher BioReagents', 'brand-tf', 800, 1000, 620, 'included', datetime('now'), datetime('now')),
        ('p-tf-inv', 'INV-001', 'Invitrogen试剂', 'Thermo Fisher', 'Invitrogen', 'brand-tf', 800, 1000, 580, 'included', datetime('now'), datetime('now'))
    `).run();
    vi.restoreAllMocks();
  });

  it('rejects javascript: URLs, enforces sub-brand separation, gates cost writes to pricing.write, and switches single active primary atomically', async () => {
    // 1. Reject unsafe URL
    const badUrlRes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '危险链接供应商', websiteUrl: 'javascript:alert(1)' }),
    }));
    expect(badUrlRes.status).toBe(400);

    // 2. Create two suppliers
    const s1Res = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '优供A', supplierType: 'authorized_agent', paymentTerms: '月结30天' }),
    }));
    expect(s1Res.status).toBe(200);
    const s1 = (await s1Res.json()).supplier;

    const s2Res = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '备供B', supplierType: 'distributor' }),
    }));
    expect(s2Res.status).toBe(200);
    const s2 = (await s2Res.json()).supplier;

    // 3. Reject parent brand key when sub-brands exist
    const parentAgRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s1.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandKey: 'Thermo Fisher', isPrimary: true }),
      }),
      { params: Promise.resolve({ id: s1.id }) },
    );
    expect(parentAgRes.status).toBe(400);
    expect((await parentAgRes.json()).code).toBe('SUB_BRAND_SEPARATE_REQUIRED');

    // 4. purchase_operator (no pricing.write) cannot set cost fields
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const deniedCostRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s1.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: true,
          regularCostDiscountRate: 0.52,
        }),
      }),
      { params: Promise.resolve({ id: s1.id }) },
    );
    expect(deniedCostRes.status).toBe(403);

    // 5. pricing.write creates primary agreement for s1 (Fisher BioReagents = 0.52) and s2 (Invitrogen = 0.48)
    const ag1Res = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s1.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: true,
          supplyScope: 'full',
          regularCostDiscountRate: 0.52,
          costTaxBasis: 'included',
        }),
      }),
      { params: Promise.resolve({ id: s1.id }) },
    );
    expect(ag1Res.status).toBe(200);
    const ag1 = (await ag1Res.json()).agreement;

    // Backup agreement on s2 for Fisher BioReagents
    const ag2Res = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s2.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: false,
          priorityOrder: 2,
          regularCostDiscountRate: 0.55,
          costTaxBasis: 'included',
        }),
      }),
      { params: Promise.resolve({ id: s2.id }) },
    );
    expect(ag2Res.status).toBe(200);
    const ag2 = (await ag2Res.json()).agreement;

    // Primary agreement on s2 for Invitrogen (separate sub-brand!)
    const agInvRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s2.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Invitrogen',
          isPrimary: true,
          regularCostDiscountRate: 0.48,
          costTaxBasis: 'included',
        }),
      }),
      { params: Promise.resolve({ id: s2.id }) },
    );
    expect(agInvRes.status).toBe(200);

    // 6. Phase 3A: loadBrandCostDiscounts prefers active primary agreements over product regular cost (0.62 / 0.58)
    const costMap = await loadBrandCostDiscounts(prisma);
    expect(costMap['Thermo Fisher > Fisher BioReagents']?.source).toBe('agreement');
    expect(costMap['Thermo Fisher > Fisher BioReagents']?.regularCostRate).toBe(0.52);
    expect(costMap['Thermo Fisher > Invitrogen']?.source).toBe('agreement');
    expect(costMap['Thermo Fisher > Invitrogen']?.regularCostRate).toBe(0.48);

    // 7. Create unified contacts under s1 and s2
    const c1Res = await contactPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s1.id}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactName: '张经理', email: 'a@example.test', enabled: true }),
      }),
      { params: Promise.resolve({ id: s1.id }) },
    );
    expect(c1Res.status).toBe(200);
    const c1 = (await c1Res.json()).contact;
    expect(c1.supplierId).toBe(s1.id);
    expect(c1.brandIds).toEqual(['brand-tf']);

    const c2Res = await contactPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s2.id}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactName: '李经理', email: 'b@example.test', enabled: true }),
      }),
      { params: Promise.resolve({ id: s2.id }) },
    );
    expect(c2Res.status).toBe(200);
    const c2 = (await c2Res.json()).contact;

    // 8. Harness readBrainV2Catalog sorts exact sub-brand primary supplier first & omits paymentTerms/cost
    const catalog = await readBrainV2Catalog({ page: 1, limit: 20, brand: 'Thermo Fisher' });
    const fbProduct = catalog.products.rows.find((p) => p.catalogNumber === 'FB-001')!;
    const invProduct = catalog.products.rows.find((p) => p.catalogNumber === 'INV-001')!;
    expect(fbProduct.matchedSuppliers[0].id).toBe(c1.id);
    expect(invProduct.matchedSuppliers[0].id).toBe(c2.id);
    const metaJson = JSON.stringify(fbProduct.matchedSuppliers[0].supplyMeta);
    expect(metaJson).not.toMatch(/paymentTerms|cost|discount|月结/i);
    expect(fbProduct.matchedSuppliers[0].expectedVersion).toBe(brainV2ContactVersion({ id: c1.id, revision: c1.revision }));

    // 9. Promoting ag2 to primary clears ag1 atomically
    const promoteRes = await agreementPUT(
      new NextRequest(`http://localhost/api/admin/suppliers/${s2.id}/agreements/${ag2.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPrimary: true, brandKey: 'Thermo Fisher > Fisher BioReagents' }),
      }),
      { params: Promise.resolve({ id: s2.id, agreementId: ag2.id }) },
    );
    expect(promoteRes.status).toBe(200);
    const refreshedAg1 = await prisma.supplierBrandAgreement.findUnique({ where: { id: ag1.id } });
    expect(refreshedAg1?.isPrimary).toBe(false);

    // 10. purchase_operator reading /api/admin/suppliers has cost fields redacted
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read']);
    const redactedRes = await suppliersGET(new NextRequest('http://localhost/api/admin/suppliers'));
    expect(redactedRes.status).toBe(200);
    const redactedJson = await redactedRes.json();
    expect(redactedJson.permissions.canReadCost).toBe(false);
    expect(redactedJson.suppliers[0].brandAgreements[0].regularCostDiscountRate).toBeUndefined();

    // Also verify readBrainV2Suppliers works cleanly
    const supRead = await readBrainV2Suppliers({ page: 1, limit: 20 });
    expect(supRead.contacts.rows[0].id).toBe(c2.id);
  });

  it('blocks purchase_operator from displacing or deactivating an active cost-bearing primary agreement', async () => {
    // Seed supplier A (active primary with cost rate 0.52) and supplier B (backup without cost rate)
    const sARes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '优先含成本A', supplierType: 'authorized_agent' }),
    }));
    const sA = (await sARes.json()).supplier;

    const sBRes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '备选无成本B', supplierType: 'distributor' }),
    }));
    const sB = (await sBRes.json()).supplier;

    const sCRes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '新供应商C', supplierType: 'distributor' }),
    }));
    const sC = (await sCRes.json()).supplier;

    const agARes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sA.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: true,
          regularCostDiscountRate: 0.52,
          costTaxBasis: 'included',
        }),
      }),
      { params: Promise.resolve({ id: sA.id }) },
    );
    expect(agARes.status).toBe(200);
    const agA = (await agARes.json()).agreement;

    // Backup agreement on B without cost fields
    const agBRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sB.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: false,
          priorityOrder: 2,
        }),
      }),
      { params: Promise.resolve({ id: sB.id }) },
    );
    expect(agBRes.status).toBe(200);
    const agB = (await agBRes.json()).agreement;

    // 1. purchase_operator cannot POST a cost-less isPrimary: true agreement to displace A
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const displacePost = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sC.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: true,
        }),
      }),
      { params: Promise.resolve({ id: sC.id }) },
    );
    expect(displacePost.status).toBe(403);
    expect((await prisma.supplierBrandAgreement.findUnique({ where: { id: agA.id } }))?.isPrimary).toBe(true);

    // 2. purchase_operator cannot PUT a cost-less backup agreement to isPrimary: true to displace A
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const displacePut = await agreementPUT(
      new NextRequest(`http://localhost/api/admin/suppliers/${sB.id}/agreements/${agB.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: true,
        }),
      }),
      { params: Promise.resolve({ id: sB.id, agreementId: agB.id }) },
    );
    expect(displacePut.status).toBe(403);
    expect((await prisma.supplierBrandAgreement.findUnique({ where: { id: agA.id } }))?.isPrimary).toBe(true);

    // 3. purchase_operator cannot deactivate supplier A while it holds an active cost-bearing primary agreement
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const deactivateDenied = await supplierPUT(
      new NextRequest(`http://localhost/api/admin/suppliers/${sA.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: sA.name,
          supplierType: sA.supplierType,
          status: 'inactive',
        }),
      }),
      { params: Promise.resolve({ id: sA.id }) },
    );
    expect(deactivateDenied.status).toBe(403);
    expect((await prisma.supplier.findUnique({ where: { id: sA.id } }))?.status).toBe('active');

    // 4. pricing.write can deactivate supplier A (200)
    const deactivateAllowed = await supplierPUT(
      new NextRequest(`http://localhost/api/admin/suppliers/${sA.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: sA.name,
          supplierType: sA.supplierType,
          status: 'inactive',
        }),
      }),
      { params: Promise.resolve({ id: sA.id }) },
    );
    expect(deactivateAllowed.status).toBe(200);
    expect((await prisma.supplier.findUnique({ where: { id: sA.id } }))?.status).toBe('inactive');
  });

  it('supports batch brandKeys creation, skips existing agreements without overwriting cost, and rejects parent brands or unauthorized displacement', async () => {
    const sOemRes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '赛默飞原厂', supplierType: 'manufacturer' }),
    }));
    const sOem = (await sOemRes.json()).supplier;

    const sOtherRes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '其他代理商', supplierType: 'distributor' }),
    }));
    const sOther = (await sOtherRes.json()).supplier;

    // 1. Reject batch containing a parent brand with sub-brands
    const parentBatchRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sOem.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKeys: ['Thermo Fisher', 'Thermo Fisher > Invitrogen'],
          isPrimary: true,
        }),
      }),
      { params: Promise.resolve({ id: sOem.id }) },
    );
    expect(parentBatchRes.status).toBe(400);
    expect((await parentBatchRes.json()).code).toBe('SUB_BRAND_SEPARATE_REQUIRED');

    // 2. Seed one existing sub-brand with a custom cost discount (0.50) on sOem
    const seedRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sOem.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Thermo Fisher > Fisher BioReagents',
          isPrimary: true,
          regularCostDiscountRate: 0.5,
          costTaxBasis: 'included',
        }),
      }),
      { params: Promise.resolve({ id: sOem.id }) },
    );
    expect(seedRes.status).toBe(200);

    // 3. Batch add both sub-brands to sOem -> skips Fisher BioReagents, creates Invitrogen, preserves 0.5 cost discount
    const batchRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sOem.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKeys: ['Thermo Fisher > Fisher BioReagents', 'Thermo Fisher > Invitrogen', 'Thermo Fisher > Invitrogen'],
          isPrimary: true,
          supplyScope: 'full',
        }),
      }),
      { params: Promise.resolve({ id: sOem.id }) },
    );
    expect(batchRes.status).toBe(200);
    const batchJson = await batchRes.json();
    expect(batchJson.createdCount).toBe(1);
    expect(batchJson.skippedBrandKeys).toEqual(['Thermo Fisher > Fisher BioReagents']);
    const fbRow = await prisma.supplierBrandAgreement.findFirst({
      where: { supplierId: sOem.id, brandKey: 'Thermo Fisher > Fisher BioReagents' },
    });
    expect(fbRow?.regularCostDiscountRate).toBe(0.5);

    // 4. purchase_operator cannot batch-create primary agreements displacing a cost-bearing primary
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const deniedBatchDisplace = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${sOther.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKeys: ['Thermo Fisher > Fisher BioReagents', 'Thermo Fisher > Invitrogen'],
          isPrimary: true,
        }),
      }),
      { params: Promise.resolve({ id: sOther.id }) },
    );
    expect(deniedBatchDisplace.status).toBe(403);
    expect((await prisma.supplierBrandAgreement.findFirst({
      where: { supplierId: sOem.id, brandKey: 'Thermo Fisher > Fisher BioReagents' },
    }))?.isPrimary).toBe(true);
  });

  it('persists portal_self_service procurementMode and safe HTTPS portalOrderUrl, preserves them on partial PUT, and projects them into Harness supplyMeta without changing contact version', async () => {
    const db = getTestDb();
    db.prepare(`INSERT INTO Brand (id, name, isActive, updatedAt) VALUES ('brand-labgic', 'Biosharp', 1, datetime('now'))`).run();

    const sRes = await suppliersPOST(new NextRequest('http://localhost/api/admin/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '兰杰柯科技', supplierType: 'manufacturer' }),
    }));
    expect(sRes.status).toBe(200);
    const s = (await sRes.json()).supplier;

    const ctRes = await contactPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s.id}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactName: '商城渠道', email: 'mall@example.test', enabled: true }),
      }),
      { params: Promise.resolve({ id: s.id }) },
    );
    expect(ctRes.status).toBe(200);
    const contact = (await ctRes.json()).contact;
    const versionBefore = brainV2ContactVersion(contact);

    // Reject http://, credentialed URL, localhost, CGNAT/reserved IPs, trailing-dot internal FQDNs, and secret query params
    for (const badUrl of [
      'http://mall.labgic-ljk.com',
      'https://user:pass@mall.labgic-ljk.com',
      'https://127.0.0.1/mall',
      'https://100.100.100.200/latest/meta-data',
      'https://198.18.0.1/',
      'https://service.internal./',
      'https://[::1]/mall',
      'https://mall.labgic-ljk.com/?token=abc',
    ]) {
      const badRes = await agreementPOST(
        new NextRequest(`http://localhost/api/admin/suppliers/${s.id}/agreements`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brandKey: 'Biosharp',
            isPrimary: true,
            procurementMode: 'portal_self_service',
            portalOrderUrl: badUrl,
          }),
        }),
        { params: Promise.resolve({ id: s.id }) },
      );
      expect(badRes.status).toBe(400);
    }

    // purchase_operator (without pricing.write) can configure procurementMode and portalOrderUrl
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const createRes = await agreementPOST(
      new NextRequest(`http://localhost/api/admin/suppliers/${s.id}/agreements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandKey: 'Biosharp',
          isPrimary: true,
          procurementMode: 'portal_self_service',
          portalOrderUrl: 'https://mall.labgic-ljk.com',
        }),
      }),
      { params: Promise.resolve({ id: s.id }) },
    );
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()).agreement;
    expect(created.procurementMode).toBe('portal_self_service');
    expect(created.portalOrderUrl).toBe('https://mall.labgic-ljk.com');

    // Partial PUT omitting procurementMode/portalOrderUrl preserves them
    vi.spyOn(userPerms, 'getAdminPermissions').mockResolvedValueOnce(['admin.access', 'purchases.read', 'purchases.write']);
    const putRes = await agreementPUT(
      new NextRequest(`http://localhost/api/admin/suppliers/${s.id}/agreements/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isPrimary: true,
          leadTimeNote: '现货次日达',
        }),
      }),
      { params: Promise.resolve({ id: s.id, agreementId: created.id }) },
    );
    expect(putRes.status).toBe(200);
    const updated = (await putRes.json()).agreement;
    expect(updated.procurementMode).toBe('portal_self_service');
    expect(updated.portalOrderUrl).toBe('https://mall.labgic-ljk.com');
    expect(updated.leadTimeNote).toBe('现货次日达');

    // Harness V2 read exposes procurementMode & portalOrderUrl in supplyMeta + serialized suppliers without altering contact version
    const readRes = await readBrainV2Suppliers({ q: '兰杰柯', page: 1, limit: 20 });
    expect(readRes.contacts.rows[0]?.expectedVersion).toBe(versionBefore);
    expect(readRes.contacts.rows[0]?.supplyMeta?.agreements[0]).toMatchObject({
      brandKey: 'Biosharp',
      isPrimary: true,
      procurementMode: 'portal_self_service',
      portalOrderUrl: 'https://mall.labgic-ljk.com',
    });
    expect(readRes.suppliers.rows[0]?.agreements[0]).toMatchObject({
      brandKey: 'Biosharp',
      procurementMode: 'portal_self_service',
      portalOrderUrl: 'https://mall.labgic-ljk.com',
    });
  });
});
