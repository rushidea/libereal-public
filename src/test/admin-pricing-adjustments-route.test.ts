import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/admin-permissions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin-permissions')>();
  return {
    ...actual,
    canReadProductCostPrice: vi.fn(() => true),
  };
});
vi.mock('@/lib/product-filter-cache', () => ({ invalidateProductFilters: vi.fn() }));
vi.mock('@/lib/background-tasks', () => ({ enqueueBackgroundTask: vi.fn() }));
vi.mock('@/lib/admin-mfa-settings', () => ({
  isAdminMfaScenarioEnabled: vi.fn(async () => false),
  requiresAdminMfaForPermission: vi.fn(async () => false),
}));
vi.mock('@/lib/security/mfa-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/security/mfa-config')>();
  return {
    ...actual,
    isMfaAdminRequired: vi.fn(() => false),
    isMfaPhase1Enabled: vi.fn(() => false),
  };
});
vi.mock('@/lib/pricing-adjustment-template', () => ({
  readPricingAdjustmentTemplate: vi.fn(() => ({
    fileName: '商品集中调价导入模板.xlsx',
    buffer: Buffer.from('xlsx-bytes'),
  })),
}));

import { auth } from '@/lib/auth';
import { parseCsvRows } from '@/lib/csv-parser';
import { parseProductImportSheet } from '@/components/admin/products/product-import-sheet';
import { prisma } from '@/lib/prisma';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { requiresAdminMfaForPermission } from '@/lib/admin-mfa-settings';
import { isMfaAdminRequired, isMfaPhase1Enabled } from '@/lib/security/mfa-config';
import { readPricingAdjustmentTemplate } from '@/lib/pricing-adjustment-template';
import { POST as previewPricingRoute } from '@/app/api/admin/pricing-adjustments/preview/route';
import { POST as previewChunkRoute } from '@/app/api/admin/pricing-adjustments/preview/chunk/route';
import { POST as applyPricingRoute } from '@/app/api/admin/pricing-adjustments/apply/route';
import { POST as matchPricing } from '@/app/api/admin/pricing-adjustments/match/route';
import { POST as createMissingPricing } from '@/app/api/admin/pricing-adjustments/create-missing/route';
import { POST as classifyPreviewPricing } from '@/app/api/admin/pricing-adjustments/classify-preview/route';
import { GET as downloadPricingTemplate } from '@/app/api/admin/pricing-adjustments/template/route';
import { GET as exportPlan } from '@/app/api/admin/pricing-adjustments/plans/[id]/export/route';
import { GET as readPlan } from '@/app/api/admin/pricing-adjustments/plans/[id]/route';
import { GET as pricingMeta } from '@/app/api/admin/pricing-adjustments/meta/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const authMock = auth as unknown as Mock;
const costPriceReadMock = canReadProductCostPrice as unknown as Mock;
const mfaRequiredMock = requiresAdminMfaForPermission as unknown as Mock;
const adminMfaRequiredMock = isMfaAdminRequired as unknown as Mock;
const phase1EnabledMock = isMfaPhase1Enabled as unknown as Mock;
const readTemplateMock = readPricingAdjustmentTemplate as unknown as Mock;

let lastPreviewPlanId: string | null = null;

async function capturePreviewPlan(response: Response): Promise<Response> {
  try {
    const body = await response.clone().json() as { preview?: { planId?: unknown } };
    if (typeof body.preview?.planId === 'string') lastPreviewPlanId = body.preview.planId;
  } catch {
    // Non-JSON error responses are asserted by the individual test.
  }
  return response;
}

/**
 * Legacy tests intentionally keep their original adjustment payloads. The
 * route contract now requires the immutable plan id and explicit risk
 * confirmation at apply time, so this adapter models what the UI sends after
 * receiving a preview. New contract tests call applyPricingRoute directly.
 */
async function previewPricing(request: Request): Promise<Response> {
  return capturePreviewPlan(await previewPricingRoute(request));
}

async function previewChunk(request: Request): Promise<Response> {
  return capturePreviewPlan(await previewChunkRoute(request));
}

async function applyPricing(request: Request): Promise<Response> {
  const body = await request.clone().json().catch(() => null) as Record<string, unknown> | null;
  if (body && !Array.isArray(body) && !body.planId && lastPreviewPlanId) {
    const headers = new Headers(request.headers);
    headers.set('content-type', 'application/json');
    return applyPricingRoute(new Request(request.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ planId: lastPreviewPlanId, stepUpToken: body.stepUpToken, confirmRisks: true }),
    }));
  }
  return applyPricingRoute(request);
}

function post(data: object) {
  return new Request('http://localhost/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

function csvPreview(data: string) {
  return previewPricingRoute(new Request('http://localhost/', {
    method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=synthetic-file' },
    body: `--synthetic-file\r\nContent-Disposition: form-data; name="file"; filename="test.csv"\r\nContent-Type: text/csv\r\n\r\n${data}\r\n--synthetic-file--\r\n`,
  }));
}

function seedProduct(overrides: {
  id: string;
  catalogNumber: string;
  price: number;
  pricingMode?: string;
  costPrice?: number;
  minimumSalePrice?: number | null;
  promotionalPrice?: number | null;
  brand?: string;
}) {
  getTestDb().prepare(`
    INSERT INTO Product (
      id, catalogNumber, name, brand, price, pricingMode, originalPrice, category, subcategory,
      applications, reactivity, inStock, promotion, hazardous, costPrice, minimumSalePrice,
      promotionalPrice, pmids, stockQuantity, createdAt, updatedAt
    ) VALUES (
      ?, ?, '测试抗体', ?, ?, ?, 120, '抗体', '一抗',
      '[]', '[]', 1, 0, 0, ?, ?,
      ?, '[]', -1, datetime('now'), datetime('now')
    )
  `).run(
    overrides.id,
    overrides.catalogNumber,
    overrides.brand ?? 'SynBio',
    overrides.price,
    overrides.pricingMode ?? 'fixed',
    overrides.costPrice ?? 40,
    overrides.minimumSalePrice ?? null,
    overrides.promotionalPrice ?? null,
  );
}

function request(path: string, body: Record<string, unknown>) {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brand: 'SynBio',
      scope: 'category',
      category: '抗体',
      priceField: 'price',
      mode: 'percent',
      direction: 'increase',
      amount: 10,
      includeVariants: false,
      reason: '供应商调价',
      ...body,
    }),
  });
}

describe('admin pricing adjustment routes', () => {
  beforeAll(() => { getTestDb(); });
  afterAll(() => { closeTestDb(); });
  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedProduct({ id: 'product_1', catalogNumber: 'CAT-1', price: 100, costPrice: 40, minimumSalePrice: 90 });
    seedProduct({ id: 'product_2', catalogNumber: 'CAT-2', price: 50, pricingMode: 'inquiry', costPrice: 20 });
    authMock.mockResolvedValue({ user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-1' } });
    costPriceReadMock.mockReturnValue(true);
    lastPreviewPlanId = null;
    mfaRequiredMock.mockResolvedValue(false);
    adminMfaRequiredMock.mockReturnValue(false);
    phase1EnabledMock.mockReturnValue(false);
    readTemplateMock.mockReturnValue({
      fileName: '商品集中调价导入模板.xlsx',
      buffer: Buffer.from('xlsx-bytes'),
    });
  });

  it.each(['unixepoch-ms', 'iso8601'] as const)('counts current Prisma promotions and rechecks exact SKUs before writing (%s)', async timestampFormat => {
    const writer = new PrismaClient({
      adapter: new PrismaBetterSqlite3({ url: 'file:' + process.env.DATABASE_PATH }, { timestampFormat }),
    });
    onTestFinished(() => writer.$disconnect());
    const now = Date.now();
    const create = (name: string, start: number, end: number) => writer.promotion.create({ data: {
      name, type: 'fixed_price', value: 80, status: 'active',
      startsAt: new Date(now + start), endsAt: new Date(now + end),
      products: { create: { productId: 'product_1', variantId: null } },
    } });
    const meta = async () => (await pricingMeta(new Request('http://localhost/'))).json();
    const plan = async () => (await (await previewPricingRoute(post({
      mode: 'set', amount: 98, catalogNumbers: ['CAT-1'], includeVariants: true,
    }))).json()).preview;
    await create('Expired', -120000, -60000);
    await create('Upcoming', 60000, 120000);
    getTestDb().exec("INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES ('v', 'product_1', 'CAT-1-V', 'Box', 100)");
    expect((await meta()).activePromotionCount).toBe(0);
    const before = await plan();
    expect(before.riskSummary).not.toHaveProperty('ACTIVE_PROMOTION_CONFLICT');
    await create('Current', -60000, 60000);
    const storage = timestampFormat === 'unixepoch-ms' ? 'integer' : 'text';
    expect(getTestDb().prepare('SELECT DISTINCT typeof(startsAt) AS start, typeof(endsAt) AS end FROM Promotion').all())
      .toEqual([{ start: storage, end: storage }]);
    expect((await meta()).activePromotionCount).toBe(1);
    const stale = await applyPricingRoute(post({ planId: before.planId, reason: 'Recheck', confirmRisks: true }));
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe('STALE_PLAN');
    expect(getTestDb().prepare('SELECT * FROM ProductPrice').all()).toEqual([]);
    const current = await plan();
    expect(current.riskSummary.ACTIVE_PROMOTION_CONFLICT).toBe(1);
    expect(current.items).toMatchObject([
      { variantId: null, warnings: ['ACTIVE_PROMOTION_CONFLICT'] }, { variantId: 'v', warnings: [] },
    ]);
    const apply = (confirmRisks: boolean) => applyPricingRoute(post({ planId: current.planId, reason: 'Reviewed', confirmRisks }));
    expect((await (await apply(false)).json()).code).toBe('RISK_CONFIRMATION_REQUIRED');
    expect((await apply(true)).status).toBe(200);
  });

  it.each([
    [['CAT-1'], true, ['CAT-1', 'CAT-1-V']],
    [['CAT-1'], false, ['CAT-1']],
    [['CAT-1', 'CAT-1-V'], true, ['CAT-1', 'CAT-1-V']],
    [['CAT-1', 'CAT-1-V'], false, ['CAT-1']],
    [['CAT-1-V'], false, ['CAT-1-V']],
    [['CAT-1-V'], true, ['CAT-1-V']],
  ] as const)('applies the baseline catalog scope %j with includeVariants=%s', async (catalogNumbers, includeVariants, expected) => {
    const db = getTestDb();
    db.exec("INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES ('v', 'product_1', 'CAT-1-V', 'Box', 100)");
    const response = await previewPricingRoute(post({ mode: 'set', amount: 98, catalogNumbers, includeVariants }));
    const { preview } = await response.json();
    expect(preview.unmatchedCount).toBe(0);
    expect(preview.items.map((item: { catalogNumber: string }) => item.catalogNumber)).toEqual(expected);
    expect((await applyPricingRoute(post({ planId: preview.planId, reason: 'Catalog test' }))).status).toBe(200);
    expect(db.prepare('SELECT catalogNumber FROM PricingAdjustmentItem ORDER BY rowIndex').pluck().all()).toEqual(expected);
  });

  it('intersects a parent catalog with the selected spec without reporting the parent as missing', async () => {
    getTestDb().exec(`INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price) VALUES
      ('v', 'product_1', 'CAT-1-V', 'Box', 100), ('w', 'product_1', 'CAT-1-W', 'Unit', 100)`);
    const response = await previewPricingRoute(post({
      mode: 'set', amount: 98, catalogNumbers: ['CAT-1'], specs: ['Box'], includeVariants: true,
    }));
    expect((await response.json()).preview).toMatchObject({
      unmatchedCount: 0, items: [{ variantId: 'v', catalogNumber: 'CAT-1-V' }],
    });
  });

  it('reports cost changes for the entire plan even on pages without a cost change', async () => {
    const plan = async (costPrice: number) => (await (await previewPricingRoute(post({
      mode: 'file', pageSize: 1, catalogItems: [{ catalogNumber: 'CAT-1', price: 95 }, { catalogNumber: 'CAT-2', costPrice }],
    }))).json()).preview;
    const first = await plan(25);
    expect(first).toMatchObject({ hasCostPriceChanges: true, pageHasCostPriceChanges: false });
    getTestDb().prepare("UPDATE PricingAdjustmentPlan SET summaryJson=json_remove(summaryJson, '$.hasCostPriceChanges') WHERE id=?").run(first.planId);
    const legacy = await readPlan(new Request('http://localhost/?pageSize=1'), { params: Promise.resolve({ id: first.planId }) });
    expect((await legacy.json()).preview).toMatchObject({ hasCostPriceChanges: true, pageHasCostPriceChanges: false });
    const second = await readPlan(new Request('http://localhost/?page=2&pageSize=1'), { params: Promise.resolve({ id: first.planId }) });
    expect((await second.json()).preview).toMatchObject({ hasCostPriceChanges: true, pageHasCostPriceChanges: true });
    expect(await plan(20)).toMatchObject({ hasCostPriceChanges: false, pageHasCostPriceChanges: false });
  });

  it('previews public price changes and skips inquiry items', async () => {
    const response = await previewPricing(request('/api/admin/pricing-adjustments/preview', {}));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.preview.changeCount).toBe(1);
    expect(body.preview.skippedInquiryCount).toBe(1);
    expect(body.preview.samples[0]).toMatchObject({ catalogNumber: 'CAT-1', currentPrice: 100, nextPrice: 110 });
    expect(JSON.stringify(body)).not.toContain('costPrice');
  });

  it('requires explicit risk confirmation instead of silently flooring below the minimum sale price', async () => {
    const preview = await previewPricing(request('/api/admin/pricing-adjustments/preview', {
      mode: 'percent',
      direction: 'decrease',
      amount: 20,
    }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.preview.items).toEqual(expect.arrayContaining([
      expect.objectContaining({
        warnings: expect.arrayContaining([expect.any(String)]),
      }),
    ]));

    const response = await applyPricingRoute(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: previewBody.preview.planId,
        confirmRisks: false,
      }),
    }));
    expect(response.status).toBe(409);

    const confirmed = await applyPricingRoute(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: previewBody.preview.planId,
        reason: '确认低于最低成交价的风险',
        confirmRisks: true,
      }),
    }));
    expect(confirmed.status).toBe(200);
    const body = await confirmed.json();
    expect(body.result.updatedCount).toBe(1);

    const row = getTestDb().prepare('SELECT price, costPrice, minimumSalePrice FROM Product WHERE id = ?').get('product_1') as {
      price: number;
      costPrice: number;
      minimumSalePrice: number;
    };
    expect(row.price).toBe(80);
    expect(row.costPrice).toBe(40);
    expect(row.minimumSalePrice).toBe(90);
  });

  it('keeps the legacy apply adapter on the immutable plan and does not floor the result', async () => {
    await previewPricing(request('/api/admin/pricing-adjustments/preview', {
      mode: 'percent',
      direction: 'decrease',
      amount: 20,
    }));
    const response = await applyPricing(request('/api/admin/pricing-adjustments/apply', {
      mode: 'percent',
      direction: 'decrease',
      amount: 20,
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.result.updatedCount).toBe(1);

    const row = getTestDb().prepare('SELECT price, costPrice, minimumSalePrice FROM Product WHERE id = ?').get('product_1') as {
      price: number;
      costPrice: number;
      minimumSalePrice: number;
    };
    expect(row.price).toBe(80);
    expect(row.costPrice).toBe(40);
    expect(row.minimumSalePrice).toBe(90);
  });

  it('allows preview without MFA and asks for MFA before apply when pricing.write requires step-up', async () => {
    mfaRequiredMock.mockResolvedValue(true);
    adminMfaRequiredMock.mockReturnValue(true);

    const preview = await previewPricing(request('/api/admin/pricing-adjustments/preview', {}));
    expect(preview.status).toBe(200);

    const apply = await applyPricing(request('/api/admin/pricing-adjustments/apply', {}));
    expect(apply.status).toBe(403);
    const body = await apply.json();
    expect(body.error).toMatch(/MFA|authenticator|验证/i);
  });

  it('asks for MFA again when apply sends a used step-up token', async () => {
    mfaRequiredMock.mockResolvedValue(true);
    adminMfaRequiredMock.mockReturnValue(true);
    await previewPricing(request('/api/admin/pricing-adjustments/preview', {}));
    const apply = await applyPricing(request('/api/admin/pricing-adjustments/apply', {
      stepUpToken: 'already-used',
    }));
    expect(apply.status).toBe(403);
    expect((await apply.json()).error).toBe('Admin MFA required');
  });

  it('ignores leftover step-up tokens when pricing.write does not require MFA', async () => {
    await previewPricing(request('/api/admin/pricing-adjustments/preview', {
      mode: 'percent',
      direction: 'decrease',
      amount: 10,
    }));
    const apply = await applyPricing(request('/api/admin/pricing-adjustments/apply', {
      mode: 'percent',
      direction: 'decrease',
      amount: 10,
      stepUpToken: 'leftover',
    }));
    expect(apply.status).toBe(200);
    expect((await apply.json()).result.updatedCount).toBe(1);
  });

  it('asks for MFA before apply when step-up is enabled even if admin MFA policy is off', async () => {
    phase1EnabledMock.mockReturnValue(true);
    await previewPricing(request('/api/admin/pricing-adjustments/preview', {}));
    const apply = await applyPricing(request('/api/admin/pricing-adjustments/apply', {}));
    expect(apply.status).toBe(403);
    expect((await apply.json()).error).toBe('Admin MFA required');
  });

  it('lets catalog matching run without MFA when pricing.write requires step-up', async () => {
    mfaRequiredMock.mockResolvedValue(true);
    adminMfaRequiredMock.mockReturnValue(true);
    const response = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brand: 'SynBio', catalogItems: [{ catalogNumber: 'CAT-1' }] }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).matches[0]).toMatchObject({ catalogNumber: 'CAT-1', matched: true });
  });

  it('matches file catalogs without a brand and reviews duplicates across brands', async () => {
    seedProduct({ id: 'product_other', catalogNumber: 'CAT-1', price: 80, brand: 'MockLab' });
    const match = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogItems: [{ catalogNumber: 'CAT-1' }] }),
    }));
    expect(match.status).toBe(200);
    expect((await match.json()).matches[0]).toMatchObject({
      catalogNumber: 'CAT-1',
      matched: false,
      ambiguous: true,
    });

    const scoped = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogItems: [{ catalogNumber: 'CAT-1', brand: 'SynBio' }] }),
    }));
    expect(scoped.status).toBe(200);
    expect((await scoped.json()).matches[0]).toMatchObject({ catalogNumber: 'CAT-1', matched: true });

    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'catalog',
        mode: 'file',
        reason: '按表格调价',
        catalogItems: [{ catalogNumber: 'CAT-2', price: 66 }],
      }),
    }));
    expect(preview.status).toBe(200);
    expect((await preview.json()).preview.changeCount).toBe(1);
  });

  it('lets set mode assign a public price to inquiry products without changing pricingMode', async () => {
    const preview = await previewPricing(request('/api/admin/pricing-adjustments/preview', {
      mode: 'set',
      amount: 88,
    }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.preview.changeCount).toBe(2);
    expect(previewBody.preview.skippedInquiryCount).toBe(0);

    const apply = await applyPricing(request('/api/admin/pricing-adjustments/apply', {
      mode: 'set',
      amount: 88,
    }));
    expect(apply.status).toBe(200);
    const row = getTestDb().prepare('SELECT price, pricingMode FROM Product WHERE id = ?').get('product_2') as {
      price: number;
      pricingMode: string;
    };
    expect(row.price).toBe(88);
    expect(row.pricingMode).toBe('inquiry');
  });

  it('skips inquiry product variants during preview', async () => {
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice)
      VALUES ('variant_inquiry', 'product_2', 'CAT-2-V', '100ul', 50, 50)
    `).run();

    const response = await previewPricing(request('/api/admin/pricing-adjustments/preview', {
      includeVariants: true,
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.preview.changeCount).toBe(1);
    expect(body.preview.skippedInquiryCount).toBeGreaterThanOrEqual(2);
  });

  it('matches imported catalog numbers without regard to letter case', async () => {
    const response = await previewPricing(request('/api/admin/pricing-adjustments/preview', {
      scope: 'catalog',
      catalogNumbers: ['cat-1'],
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.preview.changeCount).toBe(1);
    expect(body.preview.unmatchedCatalogs).toEqual([]);
  });

  it('does not stack percent changes when apply is retried', async () => {
    const previewBody = {
      mode: 'percent',
      direction: 'increase',
      amount: 10,
    };
    await previewPricing(request('/api/admin/pricing-adjustments/preview', previewBody));
    const first = await applyPricing(request('/api/admin/pricing-adjustments/apply', previewBody));
    expect(first.status).toBe(200);
    expect((await first.json()).result.updatedCount).toBe(1);

    const second = await applyPricing(request('/api/admin/pricing-adjustments/apply', {
      mode: 'percent',
      direction: 'increase',
      amount: 10,
    }));
    expect(second.status).toBe(200);
    expect((await second.json()).result.updatedCount).toBe(0);

    const row = getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_1') as { price: number };
    expect(row.price).toBe(110);
  });

  it('writes the supported catalog price fields from imported rows, keeps promo control out of this route, and includes specs', async () => {
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice, promotionalPrice, costPrice, minimumSalePrice)
      VALUES ('variant_1', 'product_1', 'CAT-1-100', '100ul', 50, 60, NULL, 20, 40)
    `).run();

    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [
        {
          catalogNumber: 'CAT-1',
          originalPrice: 130,
          price: 70,
          costPrice: 45,
          minimumSalePrice: 90,
        },
        {
          catalogNumber: 'CAT-1',
          spec: '100ul',
          price: 88,
          costPrice: 30,
        },
      ],
    };

    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.preview.changeCount).toBe(2);
    expect(previewBody.preview.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ warnings: expect.any(Array) }),
    ]));
    expect(previewBody.preview.samples.some((sample: { fieldLabel?: string }) => sample.fieldLabel === '目录价')).toBe(true);
    expect(previewBody.preview.samples.some((sample: { fieldLabel?: string }) => sample.fieldLabel === '进货价')).toBe(true);
    expect(previewBody.preview.items[0].afterPrices.costPrice).toBe(45);

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(apply.status).toBe(200);
    expect((await apply.json()).result.updatedCount).toBe(2);

    const product = getTestDb().prepare('SELECT price, originalPrice, promotionalPrice, costPrice, minimumSalePrice, pricingMode FROM Product WHERE id = ?').get('product_1') as {
      price: number;
      originalPrice: number;
      promotionalPrice: number;
      costPrice: number;
      minimumSalePrice: number;
      pricingMode: string;
    };
    expect(product.price).toBe(70);
    expect(product.originalPrice).toBe(130);
    expect(product.promotionalPrice).toBeNull();
    expect(product.costPrice).toBe(45);
    expect(product.minimumSalePrice).toBe(90);

    const variant = getTestDb().prepare('SELECT price, costPrice, originalPrice FROM ProductVariant WHERE id = ?').get('variant_1') as {
      price: number;
      costPrice: number;
      originalPrice: number;
    };
    expect(variant.price).toBe(88);
    expect(variant.costPrice).toBe(30);
    expect(variant.originalPrice).toBe(60);
  });

  it('rejects unauthenticated template downloads', async () => {
    authMock.mockResolvedValue(null);
    const response = await downloadPricingTemplate();
    expect(response.status).toBe(401);
    expect(readTemplateMock).not.toHaveBeenCalled();
  });

  it('returns the spreadsheet only to pricing admins', async () => {
    const response = await downloadPricingTemplate();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('spreadsheetml.sheet');
    expect(response.headers.get('cache-control')).toContain('private');
    expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('商品集中调价导入模板.xlsx'));
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('xlsx-bytes');
  });

  it('rejects apply when preview has not been generated', async () => {
    const response = await applyPricing(request('/api/admin/pricing-adjustments/apply', {}));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('预览');
  });

  it('does not write a shared spec name onto another product', async () => {
    seedProduct({ id: 'product_3', catalogNumber: 'CAT-3', price: 200, costPrice: 80, minimumSalePrice: null });
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice)
      VALUES ('variant_3', 'product_3', 'CAT-3-100', '100ul', 55, 60)
    `).run();

    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [
        { catalogNumber: 'CAT-1', spec: '100ul', price: 999 },
        { catalogNumber: 'CAT-3', price: 200 },
      ],
    };
    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(preview.status).toBe(200);
    const body = await preview.json();
    expect(body.preview.unmatchedCatalogs).toContain('CAT-1 / 100ul');

    await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    const variant = getTestDb().prepare('SELECT price FROM ProductVariant WHERE id = ?').get('variant_3') as { price: number };
    expect(variant.price).toBe(55);
  });

  it('does not treat another product catalog as a spec of the imported row', async () => {
    seedProduct({ id: 'product_3', catalogNumber: 'CAT-3', price: 200, costPrice: 80, minimumSalePrice: null });

    const match = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        catalogItems: [{ catalogNumber: 'CAT-1', spec: 'CAT-3' }],
      }),
    }));
    expect(match.status).toBe(200);
    expect((await match.json()).matches).toEqual([
      { catalogNumber: 'CAT-1', spec: 'CAT-3', matched: false, name: null, productName: null },
    ]);

    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [{ catalogNumber: 'CAT-1', spec: 'CAT-3', price: 999 }],
    };
    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(preview.status).toBe(200);
    expect((await preview.json()).preview.unmatchedCatalogs).toContain('CAT-1 / CAT-3');

    await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    const row = getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_3') as { price: number };
    expect(row.price).toBe(200);
  });

  it('does not write promotional prices through the bulk pricing route', async () => {
    const preview = await previewPricingRoute(request('/preview', {
      scope: 'catalog', mode: 'file', catalogItems: [{ catalogNumber: 'CAT-1', promotionalPrice: 0 }],
    }));
    expect(preview.status).toBe(400);
    expect((await preview.json()).error).toContain('/admin/promotions');
    const row = getTestDb().prepare('SELECT promotionalPrice, promotion, price FROM Product WHERE id = ?').get('product_1') as {
      promotionalPrice: number | null;
      promotion: number;
      price: number;
    };
    expect(row.promotionalPrice).toBeNull();
    expect(row.promotion).toBe(0);
    expect(row.price).toBe(100);
  });

  it('merges two file rows that resolve to the same pack', async () => {
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice, costPrice)
      VALUES ('variant_same', 'product_1', 'CAT-1-100', '100ul', 50, 60, 20)
    `).run();
    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [
        { catalogNumber: 'CAT-1', spec: '100ul', price: 88 },
        { catalogNumber: 'CAT-1', spec: 'CAT-1-100', costPrice: 33 },
      ],
    };
    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    const body = await preview.json();
    expect(body.preview.changeCount).toBe(1);

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect((await apply.json()).result.updatedCount).toBe(1);
    const variant = getTestDb().prepare('SELECT price, costPrice FROM ProductVariant WHERE id = ?').get('variant_same') as {
      price: number;
      costPrice: number;
    };
    expect(variant.price).toBe(88);
    expect(variant.costPrice).toBe(33);
  });

  it('warns on a merged selling price below the minimum instead of re-flooring it', async () => {
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice, costPrice, minimumSalePrice)
      VALUES ('variant_floor_merge', 'product_1', 'CAT-1-100', '100ul', 50, 60, 20, 40)
    `).run();
    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [
        { catalogNumber: 'CAT-1', spec: '100ul', price: 88 },
        { catalogNumber: 'CAT-1', spec: 'CAT-1-100', minimumSalePrice: 90 },
      ],
    };
    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.preview.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ warnings: expect.arrayContaining([expect.any(String)]) }),
    ]));

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(apply.status).toBe(200);
    const variant = getTestDb().prepare('SELECT price, minimumSalePrice FROM ProductVariant WHERE id = ?').get('variant_floor_merge') as {
      price: number;
      minimumSalePrice: number;
    };
    expect(variant.price).toBe(88);
    expect(variant.minimumSalePrice).toBe(90);
  });

  it('lets file mode assign a public price to inquiry products without changing pricingMode', async () => {
    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [{ catalogNumber: 'CAT-2', price: 88 }],
    };
    await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(apply.status).toBe(200);
    const row = getTestDb().prepare('SELECT price, pricingMode FROM Product WHERE id = ?').get('product_2') as {
      price: number;
      pricingMode: string;
    };
    expect(row.price).toBe(88);
    expect(row.pricingMode).toBe('inquiry');
  });

  it('matches imported catalogs without requiring an adjustment amount', async () => {
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice)
      VALUES ('variant_match', 'product_1', 'CAT-1-100', '100ul', 50, 60)
    `).run();

    const response = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        catalogItems: [
          { catalogNumber: 'CAT-1' },
          { catalogNumber: 'CAT-1', spec: '100ul' },
          { catalogNumber: 'MISSING' },
        ],
      }),
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.matches).toEqual([
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体', productName: '测试抗体' },
      { catalogNumber: 'CAT-1', spec: '100ul', matched: true, name: '测试抗体 / 100ul', productName: '测试抗体' },
      { catalogNumber: 'MISSING', spec: '', matched: false, name: null, productName: null },
    ]);
    expect(JSON.stringify(body)).not.toContain('costPrice');
  });

  it('flags catalog number collisions when imported names do not overlap', async () => {
    const response = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        catalogItems: [
          { catalogNumber: 'CAT-1', name: '另一商品' },
          { catalogNumber: 'CAT-1', name: '测试抗体 一抗' },
        ],
      }),
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.matches).toEqual([
      { catalogNumber: 'CAT-1', spec: '', matched: false, name: '测试抗体', productName: '测试抗体', nameConflict: true },
      { catalogNumber: 'CAT-1', spec: '', matched: true, name: '测试抗体', productName: '测试抗体' },
    ]);
    expect(JSON.stringify(body)).not.toContain('costPrice');
  });

  it('skips writing file prices when the catalog number hits a different product name', async () => {
    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [
        { catalogNumber: 'CAT-1', name: '另一商品', price: 999 },
      ],
    };
    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.preview.changeCount).toBe(0);
    expect(previewBody.preview.reviewCount).toBe(1);
    expect(previewBody.preview.reviewItems).toEqual([
      { catalogNumber: 'CAT-1', spec: '', importedName: '另一商品', productName: '测试抗体' },
    ]);
    expect(previewBody.preview.unmatchedCatalogs).toEqual([]);
    expect(JSON.stringify(previewBody)).not.toContain('costPrice');

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(apply.status).toBe(409);
    expect((await apply.json()).code).toBe('NO_CHANGES');
    const product = getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_1') as { price: number };
    expect(product.price).toBe(100);
  });

  it('skips percent catalog updates when imported names conflict', async () => {
    const payload = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'percent',
      direction: 'increase',
      amount: 10,
      includeVariants: false,
      priceField: 'price',
      reason: '供应商调价',
      catalogNumbers: ['CAT-1'],
      catalogItems: [{ catalogNumber: 'CAT-1', name: '另一商品' }],
    };
    const preview = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(preview.status).toBe(200);
    const previewBody = await preview.json();
    expect(previewBody.preview.changeCount).toBe(0);
    expect(previewBody.preview.reviewCount).toBe(1);
    expect(previewBody.preview.reviewItems).toEqual([
      { catalogNumber: 'CAT-1', spec: '', importedName: '另一商品', productName: '测试抗体' },
    ]);

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }));
    expect(apply.status).toBe(409);
    expect((await apply.json()).code).toBe('NO_CHANGES');
    const product = getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_1') as { price: number };
    expect(product.price).toBe(100);
  });

  it('returns Gone for the retired create-missing endpoint without writing products', async () => {
    const response = await createMissingPricing(new Request('http://localhost/api/admin/pricing-adjustments/create-missing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        category: '抗体',
        subcategory: '一抗',
        drafts: [{
          catalogNumber: 'NEW-1',
          name: '新抗体',
          spec: '',
          originalPrice: 120,
          price: 88,
          promotionalPrice: 80,
          costPrice: 40,
          minimumSalePrice: 70,
          variants: [{
            catalogNumber: 'NEW-1-100ul',
            spec: '100ul',
            price: 160,
            costPrice: 70,
          }],
        }],
      }),
    }));
    expect(response.status).toBe(410);
    expect((await response.json()).code).toBe('GONE');
    expect(getTestDb().prepare('SELECT count(*) AS count FROM Product WHERE catalogNumber = ?').get('NEW-1')).toEqual({ count: 0 });
  });

  it('returns Gone for the retired classify-preview endpoint', async () => {
    const response = await classifyPreviewPricing(new Request('http://localhost/api/admin/pricing-adjustments/classify-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        items: [{
          catalogNumber: 'SEC-1',
          name: 'Goat Anti-Rabbit IgG H&L (HRP)',
        }],
      }),
    }));
    expect(response.status).toBe(410);
  });

  it('returns Gone for classify-preview even for formerly valid and oversized inputs', async () => {
    const response = await classifyPreviewPricing(new Request('http://localhost/api/admin/pricing-adjustments/classify-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        items: Array.from({ length: 3 }, (_, index) => ({ name: `商品 ${index + 1}`, catalogNumber: `ITEM-${index + 1}` })),
      }),
    }));
    expect(response.status).toBe(410);
  });

  it('previews a large file sheet in chunks and still applies the assembled plan', async () => {
    getTestDb().prepare(`
      INSERT INTO ProductVariant (id, productId, catalogNumber, spec, price, originalPrice, costPrice, minimumSalePrice)
      VALUES ('variant_chunk', 'product_1', 'CAT-1-100', '100ul', 50, 60, 20, 40)
    `).run();
    const full = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'file',
      includeVariants: false,
      reason: '按表格调价',
      catalogItems: [
        { catalogNumber: 'CAT-1', spec: '100ul', price: 88 },
        { catalogNumber: 'cat-1', spec: 'CAT-1-100', minimumSalePrice: 90 },
      ],
    };
    const single = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
    }));
    const singlePreview = (await single.json()).preview;

    const first = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...full,
        catalogItems: [full.catalogItems[0]],
        chunkIndex: 0,
        chunkCount: 2,
      }),
    }));
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.complete).toBe(false);
    expect(firstBody.chunkPreview).toBeNull();
    expect(firstBody.preview).toBeNull();

    const earlyApply = await applyPricingRoute(post({ planId: firstBody.batchId }));
    expect(earlyApply.status).toBe(404);

    const second = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...full,
        batchId: firstBody.batchId,
        catalogItems: [full.catalogItems[1]],
        chunkIndex: 1,
        chunkCount: 2,
      }),
    }));
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.complete).toBe(true);
    expect(secondBody.receivedCount).toBe(2);
    expect(secondBody.preview).toMatchObject({ changeCount: singlePreview.changeCount, samples: singlePreview.samples, riskSummary: singlePreview.riskSummary });

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
    }));
    expect(apply.status).toBe(200);
    expect((await apply.json()).result.updatedCount).toBe(1);
    const variant = getTestDb().prepare('SELECT price, minimumSalePrice FROM ProductVariant WHERE id = ?').get('variant_chunk') as {
      price: number;
      minimumSalePrice: number;
    };
    expect(variant).toEqual({ price: 88, minimumSalePrice: 90 });
  });

  it('keeps percent catalog chunks on the same apply payload', async () => {
    const full = {
      brand: 'SynBio',
      scope: 'catalog',
      mode: 'percent',
      direction: 'increase',
      amount: 10,
      includeVariants: false,
      priceField: 'price',
      reason: '供应商调价',
      catalogNumbers: ['CAT-1', 'CAT-2'],
    };
    const single = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
    }));
    const singlePreview = (await single.json()).preview;

    const first = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...full, catalogNumbers: ['CAT-1'], chunkIndex: 0, chunkCount: 2 }),
    }));
    const firstBody = await first.json();
    expect(first.status).toBe(200);
    expect(firstBody.complete).toBe(false);
    expect(firstBody.chunkPreview).toBeNull();

    const second = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...full,
        batchId: firstBody.batchId,
        catalogNumbers: ['CAT-2'],
        chunkIndex: 1,
        chunkCount: 2,
      }),
    }));
    expect(second.status).toBe(200);
    expect((await second.json()).preview).toMatchObject({ changeCount: singlePreview.changeCount, samples: singlePreview.samples, riskSummary: singlePreview.riskSummary });

    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
    }));
    expect(apply.status).toBe(200);
    const row = getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_1') as { price: number };
    expect(row.price).toBe(110);
  });

  it('rejects a preview chunk that changes the adjustment or exceeds the chunk size', async () => {
    const first = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        scope: 'catalog',
        mode: 'file',
        includeVariants: false,
        reason: '按表格调价',
        catalogItems: [{ catalogNumber: 'CAT-1', price: 80 }],
        chunkIndex: 0,
        chunkCount: 2,
      }),
    }));
    const firstBody = await first.json();
    const mismatched = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        scope: 'catalog',
        mode: 'file',
        includeVariants: false,
        reason: '另一条调价原因',
        batchId: firstBody.batchId,
        catalogItems: [{ catalogNumber: 'CAT-2', price: 70 }],
        chunkIndex: 1,
        chunkCount: 2,
      }),
    }));
    expect(mismatched.status).toBe(409);

    const oversized = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        scope: 'catalog',
        mode: 'file',
        includeVariants: false,
        reason: '按表格调价',
        catalogItems: Array.from({ length: 401 }, (_, index) => ({ catalogNumber: `CAT-${index}`, price: 10 })),
        chunkIndex: 0,
        chunkCount: 1,
      }),
    }));
    expect(oversized.status).toBe(400);
    expect((await oversized.json()).error).toContain('400');
  });

  it('does not ask for step-up while uploading preview chunks', async () => {
    mfaRequiredMock.mockResolvedValue(true);
    adminMfaRequiredMock.mockReturnValue(true);
    const response = await previewChunk(new Request('http://localhost/api/admin/pricing-adjustments/preview/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        scope: 'catalog',
        mode: 'file',
        includeVariants: false,
        reason: '按表格调价',
        catalogItems: [{ catalogNumber: 'CAT-1', price: 80 }],
        chunkIndex: 0,
        chunkCount: 1,
      }),
    }));
    expect(response.status).toBe(200);
    const apply = await applyPricing(new Request('http://localhost/api/admin/pricing-adjustments/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        scope: 'catalog',
        mode: 'file',
        includeVariants: false,
        reason: '按表格调价',
        catalogItems: [{ catalogNumber: 'CAT-1', price: 80 }],
      }),
    }));
    expect(apply.status).toBe(403);
    expect((await apply.json()).error).toBe('Admin MFA required');
  });

  it('keeps a catalog lookup index for case-insensitive matching', async () => {
    const response = await previewPricing(new Request('http://localhost/api/admin/pricing-adjustments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'SynBio',
        scope: 'catalog',
        mode: 'file',
        includeVariants: false,
        reason: '按表格调价',
        catalogItems: [{ catalogNumber: 'cat-1', price: 80 }],
      }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).preview.changeCount).toBe(1);
    const names = getTestDb().prepare(`
      SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE '%adjustment_key%'
    `).all() as Array<{ name: string }>;
    expect(names.map((row) => row.name).sort()).toEqual([
      'ProductVariant_adjustment_key_idx',
      'Product_adjustment_key_idx',
    ]);
  });

  it('rejects unauthenticated catalog matching', async () => {
    authMock.mockResolvedValue(null);
    const response = await matchPricing(new Request('http://localhost/api/admin/pricing-adjustments/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brand: 'SynBio', catalogItems: [{ catalogNumber: 'CAT-1' }] }),
    }));
    expect(response.status).toBe(401);
  });

  it('authenticates before reading streamed JSON or multipart bodies and enforces actual bytes', async () => {
    const admin = await authMock();
    authMock.mockResolvedValue(null);
    for (const handler of [previewPricingRoute, previewChunkRoute, matchPricing, applyPricingRoute]) {
      const body = post({ ignored: true });
      expect((await handler(body)).status).toBe(401);
      expect(body.bodyUsed).toBe(false);
    }
    const file = post({});
    file.headers.set('Content-Type', 'multipart/form-data; boundary=example');
    expect((await previewPricingRoute(file)).status).toBe(401);
    expect(file.bodyUsed).toBe(false);
    authMock.mockResolvedValue(admin);
    const oversized = post({ data: 'x'.repeat(5 * 1024 * 1024) });
    oversized.headers.set('Content-Length', '1');
    expect((await previewPricingRoute(oversized)).status).toBe(413);
  });

  it.each([
    ['货号,货号,售价', 'INVALID_HEADERS', 'B'],
    ['货号,目标字段,目标值,规格2', 'MIXED_FORMAT', 'D'],
    ['货号,售价,目标字段', 'INVALID_HEADERS', 'C'],
    ['货号,目标字段,目标值,售价', 'MIXED_FORMAT', 'D'],
    ['货号,目标字段,目标值,目标值2', 'MIXED_FORMAT', 'D'],
  ])('rejects ambiguous CSV headers %s before creating a plan', async (header, code, physicalColumn) => {
    const response = await csvPreview(`title\r\n${header}\r\nCAT-1,成本价,25,100`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code, rowErrors: expect.arrayContaining([expect.objectContaining({ row: 2, physicalColumn })]),
    });
    expect(await prisma.pricingAdjustmentPlan.count()).toBe(0);
  });

  it('rejects a blank target value at the physical CSV cell and permits explicit zero', async () => {
    const csv = 'title\r\n货号,目标字段,目标值\r\n\r\nCAT-1,成本价,';
    const response = await csvPreview(csv + '  ');
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      rowErrors: [{ code: 'MISSING_TARGET_VALUE', row: 4, column: '目标值', physicalColumn: 'C' }],
    });
    expect((await (await csvPreview(csv + '0')).json()).preview.items[0].afterPrices.costPrice).toBe(0);
  });

  it.each([false, true])('requires JSON target values before saving a plan or chunk (chunk=%s)', async chunk => {
    const route = chunk ? previewChunkRoute : previewPricingRoute;
    const send = (value: unknown) => route(post({
      mode: 'file', ...(chunk ? { chunkIndex: 0, chunkCount: 1 } : {}),
      catalogItems: [{ catalogNumber: 'CAT-1', targetField: 'costPrice', value }],
    }));
    for (const blank of [undefined, null, '  ']) {
      const response = await send(blank);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ rowErrors: [{ code: 'MISSING_TARGET_VALUE', row: 1, column: 'value' }] });
    }
    expect(await prisma.pricingAdjustmentPlan.count()).toBe(0);
    expect((await (await send(0)).json()).preview.items[0].afterPrices.costPrice).toBe(0);
  });

  it('round-trips unmatched export into product import with all four prices and the primary spec', async () => {
    const response = await csvPreview('品牌,货号,商品名,主规格,原价,售价,成本价,最低限价\r\nSynBio,0007,"Sample, large",20 mL,80,65,30,45');
    const { preview } = await response.json();
    expect(preview.unmatchedCount).toBe(1);
    const exported = await exportPlan(new Request('http://localhost/?filter=unmatched'), {
      params: Promise.resolve({ id: preview.planId }),
    });
    expect(exported.status).toBe(200);
    expect(parseProductImportSheet(parseCsvRows(await exported.text()))).toEqual({
      issues: [],
      drafts: [{
        brand: 'SynBio', catalogNumber: '0007', name: 'Sample, large', spec: '20 mL',
        originalPrice: 80, price: 65, costPrice: 30, minimumSalePrice: 45, variants: [],
      }],
    });
  });

  it('imports a CSV with metadata, then exports only unmatched SKUs with quoted, safe cells', async () => {
    const data = 'title\r\n品牌,货号,商品名,售价\r\nSynBio,CAT-1,,95\r\nSynBio,0001,"+name, example",5';
    const response = await csvPreview(data);
    expect(response.status).toBe(200);
    const { preview } = await response.json();
    expect(preview).toMatchObject({ detectedHeaderRow: 2, changeCount: 1, unmatchedCount: 1 });
    expect(preview.sheets).toContain(preview.selectedSheet);
    const context = { params: Promise.resolve({ id: preview.planId }) };
    const exported = await exportPlan(new Request('http://localhost/?filter=unmatched'), context);
    expect(exported.headers.get('content-type')).toContain('text/csv');
    const text = await exported.text();
    expect(text).toContain('"0001"');
    expect(text).toContain(`"'+name, example"`);
    expect(text).not.toContain('CAT-1');
    const page = await readPlan(new Request('http://localhost/?page=2&pageSize=1'), context);
    expect((await page.json()).preview.items).toMatchObject([{ status: 'unmatched', catalogNumber: '0001' }]);
    const chunk = await previewChunkRoute(post({ planId: preview.planId, chunkSize: 1, chunkIndex: 0 }));
    expect((await chunk.json()).preview.items).toMatchObject([{ status: 'changed', catalogNumber: 'CAT-1' }]);
    seedAdmin(getTestDb(), 'other', 'other@example.test');
    authMock.mockResolvedValue({ user: { id: 'other', email: 'other@example.test', role: 'admin', sessionId: 'session-other' } });
    expect((await exportPlan(new Request('http://localhost/'), context)).status).toBe(404);
    expect((await applyPricingRoute(post({ planId: preview.planId }))).status).toBe(404);
  });

  it('re-previews an original worksheet with only the explicitly confirmed match changed', async () => {
    seedProduct({ id: 'other_brand', catalogNumber: 'CAT-1', brand: 'Test Brand', price: 55 });
    const data = '品牌,货号,商品名,售价\r\n,CAT-1,Different product,80\r\nSynBio,CAT-2,,65\r\nSynBio,0001,,5';
    const decision = { source: { catalogNumber: 'CAT-1', name: 'Different product' }, brand: 'Test Brand', manuallyResolved: true };
    function upload(csv: string, decisions: object[] = []) {
      const boundary = 'synthetic-sheet-match';
      const parts = [
        'Content-Disposition: form-data; name="file"; filename="test.csv"\r\nContent-Type: text/csv\r\n\r\n' + csv,
        'Content-Disposition: form-data; name="sheetName"\r\n\r\nCSV',
        'Content-Disposition: form-data; name="manuallyResolved"\r\n\r\n' + JSON.stringify(decisions),
      ];
      return previewPricingRoute(new Request('http://localhost/', {
        method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body: parts.map(part => `--${boundary}\r\n${part}\r\n`).join('') + `--${boundary}--\r\n`,
      }));
    }

    const unresolved = await upload(data);
    expect((await unresolved.json()).preview).toMatchObject({ changedCount: 1, unmatchedCount: 1, reviewCount: 1 });
    const staleDecision = await upload(data, [{ ...decision, source: { catalogNumber: 'MISSING' } }]);
    expect(staleDecision.status).toBe(400);
    const invalid = await upload(data.replace(',80', ',not-a-number'), [decision]);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ rowErrors: [{ row: 2, column: '售价', code: 'INVALID_PRICE' }] });

    const repreviewed = await upload(data, [decision]);
    expect(repreviewed.status).toBe(200);
    expect((await repreviewed.json()).preview).toMatchObject({
      selectedSheet: 'CSV', changedCount: 2, unmatchedCount: 1, reviewCount: 0,
      items: expect.arrayContaining([
        expect.objectContaining({ productId: 'other_brand', manuallyResolved: true, afterPrices: { price: 80, originalPrice: 120, minimumSalePrice: null } }),
        expect.objectContaining({ catalogNumber: 'CAT-2', manuallyResolved: false, status: 'changed' }),
        expect.objectContaining({ catalogNumber: '0001', status: 'unmatched' }),
      ]),
    });
  });

  it('searches all brands and applies intersecting rule filters only to matching records', async () => {
    const db = getTestDb();
    db.exec("UPDATE Product SET brand=' Mock ', spec='Unit' WHERE id='product_1'");
    const insert = db.prepare('INSERT INTO Brand(id,name,updatedAt) VALUES(?,?,CURRENT_TIMESTAMP)');
    for (let i = 0; i <= 250; i++) insert.run('brand_' + i, 'Mock' + i);
    const response = await pricingMeta(new Request('http://localhost/?search=mOCK'));
    const body = await response.json();
    expect(body.brands).toHaveLength(252);
    expect(body.categories).toContain('抗体');
    expect(body.specs).toContain('Unit');
    expect(body.canEditCostPrice).toBe(true);
    const rule = { mode: 'set', amount: 96, reason: 'Rule test' };
    expect((await previewPricingRoute(post(rule))).status).toBe(400);
    const scoped = await previewPricingRoute(post({ ...rule, brands: ['mock'], specs: ['unit'] }));
    expect((await scoped.json()).preview.items).toMatchObject([{ productId: 'product_1' }]);
    const none = await previewPricingRoute(post({ ...rule, brands: ['MOCK'], specs: ['other'] }));
    expect((await none.json()).preview.changeCount).toBe(0);
    const all = await previewPricingRoute(post({ ...rule, confirmSiteWide: true }));
    expect((await all.json()).preview.changeCount).toBe(2);
  });

  it('keeps confirmed matches across preview and apply, rejects conflicts and unsaved edits', async () => {
    const item = { catalogNumber: ' cat-1 ', brand: ' sYnBiO ', name: 'Different', manuallyResolved: true };
    const match = await matchPricing(post({ catalogItems: [item] }));
    expect((await match.json()).matches[0]).toMatchObject({ matched: true, manuallyResolved: true });
    const base = { mode: 'file', reason: 'Manual match' };
    const edits = [{ ...item, price: 95 }, { ...item, originalPrice: 140 }];
    const conflict = await previewPricingRoute(post({ ...base, catalogItems: [...edits, { ...item, price: 100 }] }));
    expect(conflict.status).toBe(400);
    const response = await previewPricingRoute(post({ ...base, catalogItems: edits }));
    const { preview } = await response.json();
    expect(preview.items).toMatchObject([{ manuallyResolved: true, afterPrices: { price: 95, originalPrice: 140 } }]);
    const planId = preview.planId;
    expect((await applyPricingRoute(post({ planId, catalogItems: [{ ...item, price: 99 }] }))).status).toBe(400);
    expect((await applyPricingRoute(post({ planId }))).status).toBe(200);
    expect(getTestDb().prepare("SELECT price,originalPrice FROM Product WHERE id='product_1'").get()).toEqual({ price: 95, originalPrice: 140 });
  });

  it('expires plans and clears their draft rows on the next preview', async () => {
    const input = { mode: 'file', reason: 'Expiry check', catalogItems: [{ catalogNumber: 'CAT-1', price: 99 }] };
    const { preview } = await (await previewPricingRoute(post(input))).json();
    getTestDb().prepare('UPDATE PricingAdjustmentPlan SET expiresAt=? WHERE id=?').run(new Date(0).toISOString(), preview.planId);
    expect((await applyPricingRoute(post({ planId: preview.planId }))).status).toBe(409);
    expect((await previewPricingRoute(post(input))).status).toBe(200);
    expect(getTestDb().prepare('SELECT id FROM PricingAdjustmentPlanItem WHERE planId=?').all(preview.planId)).toEqual([]);
  });

  it('pages a server plan larger than 8 MiB and applies a single selected item by id', async () => {
    const db = getTestDb();
    const insert = db.prepare(`
      INSERT INTO Product (id, catalogNumber, name, brand, price, updatedAt)
      VALUES (?, ?, ?, 'Synthetic-large', 100, CURRENT_TIMESTAMP)
    `);
    const label = 'Product '.repeat(256);
    db.transaction(() => {
      for (let i = 0; i < 3600; i++) insert.run('large-' + i, 'SKU-' + i, label);
    })();
    const res = await previewPricingRoute(post({
      mode: 'set', brand: 'synthetic-large', priceField: 'price', amount: 101, pageSize: 2, reason: 'Size test',
    }));
    expect(res.status).toBe(200);
    const { preview } = await res.json();
    expect(preview.total).toBe(3600);
    expect(preview.items).toHaveLength(2);
    expect(JSON.stringify(preview).length).toBeLessThan(100_000);
    const bytes = db.prepare('SELECT sum(length(CAST(payloadJson AS BLOB))) FROM PricingAdjustmentPlanItem WHERE planId=?')
      .pluck().get(preview.planId);
    expect(bytes).toBeGreaterThan(8 * 1024 * 1024);
    const selected = preview.items[1];
    const apply = await applyPricingRoute(post({ planId: preview.planId, selectedItemIds: [selected.id] }));
    expect((await apply.json()).result).toMatchObject({ updatedCount: 1, status: 'applied' });
    expect(db.prepare("SELECT id FROM Product WHERE brand='Synthetic-large' AND price=101").all()).toEqual([{ id: selected.productId }]);
  }, 20000);
});
