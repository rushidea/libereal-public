import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  consumeSecurityStepUpGrant: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: 'admin_test_id', email: 'admin@test.com', name: 'Admin', role: 'admin', sessionId: 'session-1' },
  }),
}));

vi.mock('@/lib/admin-mfa-settings', () => ({
  isAdminMfaScenarioEnabled: vi.fn(async () => false),
  requiresAdminMfaForPermission: vi.fn(async () => false),
}));

import { GET, POST } from '@/app/api/admin/discount-templates/route';
import { GET as brandsGET } from '@/app/api/admin/discount-templates/brands/route';
import { DELETE, PUT } from '@/app/api/admin/discount-templates/[id]/route';
import { POST as couponsPOST } from '@/app/api/admin/coupons/route';
import * as sessionModule from '@/lib/session';
import * as stepUpModule from '@/lib/security/security-step-up';

describe('Wave 3A discount-templates & coupons API routes', () => {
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
      INSERT INTO Product (id, catalogNumber, name, brand, price, createdAt, updatedAt)
      VALUES ('p-abcam', 'AB-001', '抗体样本', 'Abcam', 200, datetime('now'), datetime('now'))
    `).run();
    vi.restoreAllMocks();
  });

  it('creates, updates with blank discountRate defaulting to 1.0, validates bounds, and deletes template', async () => {
    const createRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'VIP 实验组',
        discountRate: 0.85,
        brandDiscounts: JSON.stringify({ Abcam: 0.75 }),
        description: '核心客户',
      }),
    }));
    expect(createRes.status).toBe(200);
    const createdJson = await createRes.json();
    expect(createdJson.success).toBe(true);
    expect(typeof createdJson.id).toBe('string');

    const badRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '错误倍率', discountRate: 2.5 }),
    }));
    expect(badRes.status).toBe(400);

    // PUT clearing discountRate must default to 1.0 rather than crashing Prisma non-null Float column
    const putRes = await PUT(
      new NextRequest(`http://localhost/api/admin/discount-templates/${createdJson.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: createdJson.id,
          name: 'VIP 实验组（仅品牌折扣）',
          discountRate: null,
          brandDiscounts: JSON.stringify({ Abcam: 0.7 }),
          description: '清空统一折扣',
        }),
      }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(putRes.status).toBe(200);

    const row = await prisma.discountTemplate.findUnique({ where: { id: createdJson.id } });
    expect(row?.name).toBe('VIP 实验组（仅品牌折扣）');
    expect(row?.discountRate).toBe(1);
    expect(row?.brandDiscounts).toBe('{"Abcam":0.7}');

    const badPut = await PUT(
      new NextRequest(`http://localhost/api/admin/discount-templates/${createdJson.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '负折扣', discountRate: 0 }),
      }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(badPut.status).toBe(400);

    const listRes = await GET();
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list).toHaveLength(1);

    const delRes = await DELETE(
      new NextRequest(`http://localhost/api/admin/discount-templates/${createdJson.id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: createdJson.id }) },
    );
    expect(delRes.status).toBe(200);
    expect(await prisma.discountTemplate.count()).toBe(0);
  });

  it('issues coupon instances without double-reading request.json()', async () => {
    const coupon = await prisma.coupon.create({
      data: {
        name: '满 200 减 30',
        type: 'threshold',
        threshold: 200,
        discount: 30,
        stackable: false,
        requiresApproval: false,
        approvalStatus: 'auto',
        maxUses: 5,
        scopeType: 'all',
        scopeTargets: '[]',
      },
    });

    const res = await couponsPOST(new NextRequest('http://localhost/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'issue', couponId: coupon.id, count: 2 }),
    }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.issued).toBe(2);
    expect(json.codes).toHaveLength(2);

    const overRes = await couponsPOST(new NextRequest('http://localhost/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'issue', couponId: coupon.id, count: 4 }),
    }));
    expect(overRes.status).toBe(400);
  });

  it('consumes X-Step-Up-Token on DELETE template when grant token is supplied', async () => {
    const created = await prisma.discountTemplate.create({
      data: { name: '待删模板', discountRate: 0.9, brandDiscounts: '{}' },
    });
    const reqSpy = vi.spyOn(sessionModule, 'requireAdmin').mockResolvedValue({
      id: 'admin_test_id',
      email: 'admin@test.com',
      role: 'admin',
      sessionId: 'session-1',
    });
    const grantSpy = vi.spyOn(stepUpModule, 'consumeSecurityStepUpGrant').mockResolvedValue(true);

    const res = await DELETE(
      new NextRequest(`http://localhost/api/admin/discount-templates/${created.id}`, {
        method: 'DELETE',
        headers: { 'X-Step-Up-Token': 'grant-xyz' },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );

    expect(res.status).toBe(200);
    expect(reqSpy).toHaveBeenCalledWith('pricing.write', { token: 'grant-xyz', action: 'admin_sensitive' });
    expect(grantSpy).toHaveBeenCalledWith('grant-xyz', {
      userId: 'admin_test_id',
      sessionId: 'session-1',
      action: 'admin_sensitive',
    });
    void mocks;
  });

  it('aggregates regular brand cost discounts with sub-brand isolation, promo exclusion, variant denominator fix, and tax conversion', async () => {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, subBrand, price, originalPrice, promotionalPrice, promotion, costPrice, cost_tax_basis, cost_vat_rate, createdAt, updatedAt)
      VALUES
        ('p-cost-1', 'AB-101', '含税常规1', 'Abcam', NULL, 200, 1000, NULL, 0, 520, 'included', NULL, datetime('now'), datetime('now')),
        ('p-cost-2', 'AB-102', '含税常规2', 'Abcam', NULL, 200, 1000, NULL, 0, 521, 'included', NULL, datetime('now'), datetime('now')),
        ('p-cost-3', 'AB-103', '含税偏高单品', 'Abcam', NULL, 200, 1000, NULL, 0, 680, 'included', NULL, datetime('now'), datetime('now')),
        ('p-cost-promo-flag', 'AB-104', '促销标记排除', 'Abcam', NULL, 200, 1000, NULL, 1, 900, 'included', NULL, datetime('now'), datetime('now')),
        ('p-cost-promo-price', 'AB-105', '促销价排除', 'Abcam', NULL, 200, 1000, 400, 0, 900, 'included', NULL, datetime('now'), datetime('now')),
        ('p-cost-promo-link', 'AB-106', '活动绑定排除', 'Abcam', NULL, 200, 1000, NULL, 0, 950, 'included', NULL, datetime('now'), datetime('now')),
        ('p-cost-skip', 'AB-107', '未税缺税率', 'Abcam', NULL, 200, 1000, NULL, 0, 900, 'excluded', NULL, datetime('now'), datetime('now')),
        ('p-cost-noparentorig', 'AB-108', '无目录价不回退市场价', 'Abcam', NULL, 800, NULL, NULL, 0, 700, 'included', NULL, datetime('now'), datetime('now')),
        ('p-var-parent', 'TF-VP', '多规格父商品', 'Thermo Fisher', 'Invitrogen', 100, 100, NULL, 0, NULL, 'included', NULL, datetime('now'), datetime('now')),
        ('p-sub-1', 'TF-001', '子品牌A', 'Thermo Fisher', 'Fisher BioReagents', 500, 1000, NULL, 0, 500, 'excluded', 0.13, datetime('now'), datetime('now')),
        ('p-sub-2', 'TF-002', '子品牌B', 'Thermo Fisher', 'Invitrogen', 500, 1000, NULL, 0, 480, 'included', NULL, datetime('now'), datetime('now'))
    `).run();

    // Variant without its own originalPrice MUST NOT divide by parent's small-pack originalPrice (100)
    db.prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice, costPrice, cost_tax_basis, isActive)
      VALUES
        ('v-bad-denom', 'p-var-parent', 'TF-VP-L', '500mL', 800, NULL, 180, 'included', 1),
        ('v-good-denom', 'p-var-parent', 'TF-VP-S', '100mL', 400, 500, 240, 'included', 1)
    `).run();

    // Active PromotionProduct link excludes p-cost-promo-link
    db.prepare(`
      INSERT INTO Promotion (id, name, type, value, status, startsAt, endsAt, updatedAt)
      VALUES ('promo-active-1', '年终活动', 'discount_rate', 0.7, 'active', datetime('now', '-1 day'), datetime('now', '+1 day'), datetime('now'))
    `).run();
    db.prepare(`
      INSERT INTO PromotionProduct (id, promotionId, productId, variantId, groupKey)
      VALUES ('pp-1', 'promo-active-1', 'p-cost-promo-link', NULL, 'main')
    `).run();

    const res = await brandsGET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.brands).toContain('Thermo Fisher > Fisher BioReagents');
    expect(json.brands).toContain('Thermo Fisher > Invitrogen');
    // Abcam: [0.52, 0.521, 0.68] -> 0.01 bucket mode 0.52 has 2/3 >= 50%, 1 SKU above regular (0.68)
    expect(json.brandCostDiscounts.Abcam).toEqual({
      regularCostRate: 0.52,
      minCostRate: 0.52,
      maxCostRate: 0.68,
      aboveRegularCount: 1,
      pricedSkuCount: 3,
      basis: 'originalPrice',
      source: 'catalog_regular',
    });
    // Sub-brands must not roll up into parent brand
    expect(json.brandCostDiscounts['Thermo Fisher']).toBeUndefined();
    // Fisher BioReagents: 500 * 1.13 / 1000 = 0.565
    expect(json.brandCostDiscounts['Thermo Fisher > Fisher BioReagents'].regularCostRate).toBe(0.57);
    // Invitrogen: v-bad-denom ignored, samples [240/500=0.48, 480/1000=0.48]
    expect(json.brandCostDiscounts['Thermo Fisher > Invitrogen'].regularCostRate).toBe(0.48);
    expect(json.brandCostDiscounts['Thermo Fisher > Invitrogen'].pricedSkuCount).toBe(2);
  });

  it('rejects parent brand discount when sub-brands exist, enforces confirmBelowCost, and checks unified rate only on uncovered brands', async () => {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, subBrand, price, originalPrice, costPrice, cost_tax_basis, createdAt, updatedAt)
      VALUES
        ('p-ab-floor', 'AB-201', '抗体A', 'Abcam', NULL, 800, 1000, 600, 'included', datetime('now'), datetime('now')),
        ('p-tf-sub-a', 'TF-201', '试剂A', 'Thermo Fisher', 'Fisher BioReagents', 800, 1000, 550, 'included', datetime('now'), datetime('now')),
        ('p-tf-sub-b', 'TF-202', '试剂B', 'Thermo Fisher', 'Invitrogen', 800, 1000, 450, 'included', datetime('now'), datetime('now'))
    `).run();

    // 1. Parent brand with sub-brands must be rejected
    const parentRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '误填父品牌',
        discountRate: 0.85,
        brandDiscounts: JSON.stringify({ 'Thermo Fisher': 0.7 }),
      }),
    }));
    expect(parentRes.status).toBe(400);
    const parentJson = await parentRes.json();
    expect(parentJson.code).toBe('SUB_BRAND_SEPARATE_REQUIRED');

    // 2. Unified discount below uncovered Abcam cost (0.6) is blocked without confirmBelowCost
    const belowUnifiedRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '统一过低',
        discountRate: 0.5,
        brandDiscounts: JSON.stringify({ 'Thermo Fisher > Fisher BioReagents': 0.65 }),
      }),
    }));
    expect(belowUnifiedRes.status).toBe(400);
    const belowUnifiedJson = await belowUnifiedRes.json();
    expect(belowUnifiedJson.code).toBe('BELOW_COST_CONFIRMATION_REQUIRED');
    expect(belowUnifiedJson.violations.some((v: { brand: string; source: string }) => v.brand === 'Abcam' && v.source === 'unified')).toBe(true);
    // Explicitly covered Fisher BioReagents (0.65 >= 0.55) must not be flagged by unified 0.5
    expect(belowUnifiedJson.violations.some((v: { brand: string }) => v.brand === 'Thermo Fisher > Fisher BioReagents')).toBe(false);

    // 3. Passing confirmBelowCost: true allows saving (long-press confirmed)
    const confirmedRes = await POST(new NextRequest('http://localhost/api/admin/discount-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '长按确认保存',
        discountRate: 0.5,
        brandDiscounts: JSON.stringify({ 'Thermo Fisher > Fisher BioReagents': 0.65 }),
        confirmBelowCost: true,
      }),
    }));
    expect(confirmedRes.status).toBe(200);
    const confirmedJson = await confirmedRes.json();
    expect(confirmedJson.success).toBe(true);

    // 4. Unified 0.5 only covers uncovered brands: when Abcam & Fisher BioReagents are explicitly >= cost, Invitrogen (0.45) is safe -> 200
    const coveredRes = await PUT(
      new NextRequest(`http://localhost/api/admin/discount-templates/${confirmedJson.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: confirmedJson.id,
          name: '覆盖后安全',
          discountRate: 0.5,
          brandDiscounts: JSON.stringify({
            Abcam: 0.65,
            'Thermo Fisher > Fisher BioReagents': 0.6,
          }),
        }),
      }),
      { params: Promise.resolve({ id: confirmedJson.id }) },
    );
    expect(coveredRes.status).toBe(200);
  });
});
