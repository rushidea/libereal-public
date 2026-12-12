import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { createHmac } from 'node:crypto';

const testState = vi.hoisted(() => ({
  strictCostPolicy: false, mfaRequired: false, permissionMfaRequired: false, phase1Enabled: false,
}));

const presence = vi.hoisted(() => vi.fn(() => ({ hasTotp: true, hasPasskey: true })));
vi.mock('@/lib/security/mfa-service', () => ({ getMfaAuthenticatorPresence: presence }));
vi.mock('@/lib/mail', () => ({ sendMail: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/admin-permissions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin-permissions')>();
  return {
    ...actual,
    // The production policy grants pricing.read/write access to cost prices.
    // This suite deliberately models a stricter policy to exercise redaction.
    canReadProductCostPrice: vi.fn((permissions: readonly string[]) => (
      testState.strictCostPolicy ? permissions.includes('finance.read') : true
    )),
  };
});
vi.mock('@/lib/admin-mfa-settings', () => ({
  requiresAdminMfaForPermission: vi.fn(async () => testState.permissionMfaRequired),
}));
vi.mock('@/lib/security/mfa-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/security/mfa-config')>();
  return {
    ...actual,
    isMfaAdminRequired: vi.fn(() => testState.mfaRequired),
    isMfaPhase1Enabled: vi.fn(() => testState.phase1Enabled),
  };
});
vi.mock('@/lib/product-filter-cache', () => ({ invalidateProductFilters: vi.fn() }));
vi.mock('@/lib/background-tasks', () => ({ enqueueBackgroundTask: vi.fn(async () => undefined) }));

import { auth } from '@/lib/auth';
import { issueAdminGrant } from './admin-step-up-fixture';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { mfaRateLimitKey } from '@/lib/security/mfa-rate-limit';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { POST as previewPricing } from '@/app/api/admin/pricing-adjustments/preview/route';
import { POST as applyPricing } from '@/app/api/admin/pricing-adjustments/apply/route';
import { GET as listPricingBatches } from '@/app/api/admin/pricing-adjustments/batches/route';
import { GET as getPricingBatch } from '@/app/api/admin/pricing-adjustments/batches/[id]/route';
import { POST as rollbackPricingBatch } from '@/app/api/admin/pricing-adjustments/batches/[id]/rollback/route';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';

const authMock = auth as unknown as Mock;
const costPolicyMock = canReadProductCostPrice as unknown as Mock;

type PreviewItem = {
  id: string;
  rowIndex: number;
  catalogNumber: string;
  variantId: string | null;
  beforePrices: Record<string, unknown>;
  afterPrices: Record<string, unknown>;
  changedFields: string[];
  warnings: string[];
};

type Preview = {
  planId: string;
  items: PreviewItem[];
  riskSummary: Record<string, number>;
  changeCount: number;
  matchedCount: number;
};

type Receipt = {
  batchId: string;
  status: string;
  updatedCount: number;
  appliedItems: number;
  totalItems: number;
  nextChunkIndex: number | null;
};

function seedProduct(input: {
  id: string;
  catalogNumber: string;
  price: number;
  costPrice?: number;
  minimumSalePrice?: number | null;
  pricingMode?: string;
}) {
  getTestDb().prepare(`
    INSERT INTO Product (
      id, catalogNumber, name, brand, price, pricingMode, originalPrice, category, subcategory,
      applications, reactivity, inStock, promotion, hazardous, costPrice, minimumSalePrice,
      promotionalPrice, pmids, stockQuantity, createdAt, updatedAt
    ) VALUES (
      ?, ?, '测试商品', 'Mock', ?, ?, 120, '抗体', '一抗',
      '[]', '[]', 1, 0, 0, ?, ?, NULL, '[]', -1, datetime('now'), datetime('now')
    )
  `).run(
    input.id,
    input.catalogNumber,
    input.price,
    input.pricingMode ?? 'fixed',
    input.costPrice ?? 40,
    input.minimumSalePrice ?? null,
  );
}

// Seed a grant, then exercise the real session check and atomic consumption.
function seedGrant(token: string) {
  const key = 'security-step-up:grant:' + createHmac('sha256', 'synthetic-unit-test').update(token).digest('hex');
  getTestDb().prepare('INSERT INTO TransientEntry(key, value, expiresAt, updatedAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP)').run(
    key, JSON.stringify({ userId: 'admin_test_id', sessionId: 'session-1', action: 'admin_sensitive' }),
    new Date(Date.now() + 60000).toISOString(),
  );
}

function seedVariant() {
  getTestDb().prepare(`
    INSERT INTO ProductVariant (
      id, productId, catalogNumber, spec, price, originalPrice, costPrice, minimumSalePrice
    ) VALUES ('variant_1', 'product_1', 'CAT-1-100', '100ul', 50, 60, 20, 40)
  `).run();
}

function seedScopedPricingAdmin() {
  const db = getTestDb();
  seedUser(db, { id: 'scoped_admin', email: 'scoped@example.com', role: 'admin' });
  db.prepare(`
    INSERT INTO AdminRole (id, key, name, description, updatedAt)
    VALUES ('role_pricing_only', 'pricing_only', '定价角色', '', datetime('now'))
  `).run();
  const insertPermission = db.prepare(
    'INSERT OR IGNORE INTO AdminPermission (id, key, resource, action, name) VALUES (?, ?, ?, ?, ?)',
  );
  const insertRolePermission = db.prepare(
    'INSERT OR IGNORE INTO AdminRolePermission (roleId, permissionId) VALUES (?, ?)',
  );
  for (const key of ['admin.access', 'pricing.read', 'pricing.write']) {
    const permissionId = `perm_${key.replace('.', '_')}`;
    const [resource, action] = key.split('.');
    insertPermission.run(permissionId, key, resource, action, key);
    insertRolePermission.run('role_pricing_only', permissionId);
  }
  db.prepare('INSERT INTO AdminUserRole (userId, roleId) VALUES (?, ?)').run('scoped_admin', 'role_pricing_only');
}

function jsonRequest(path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function getRequest(path: string) {
  return new Request(`http://localhost${path}`);
}

async function preview(body: Record<string, unknown>) {
  const response = await previewPricing(jsonRequest('/api/admin/pricing-adjustments/preview', body));
  const payload = await response.json() as { preview?: Preview; error?: string; code?: string };
  return { response, payload };
}

async function apply(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const response = await applyPricing(jsonRequest('/api/admin/pricing-adjustments/apply', body, headers));
  const payload = await response.json() as { result?: Receipt; error?: string; code?: string; [key: string]: unknown };
  return { response, payload };
}

async function applyTwoItemPlan() {
  const planned = await preview({
    brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
    reason: '两项批量调价',
    catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }, { catalogNumber: 'CAT-2', price: 66 }],
  });
  expect(planned.response.status).toBe(200);
  const applied = await apply({ planId: planned.payload.preview!.planId, confirmRisks: true, reason: '两项批量调价' });
  expect(applied.response.status).toBe(200);
  return { preview: planned.payload.preview!, batchId: applied.payload.result!.batchId };
}

function expectPreviewContract(value: Preview, changeCount: number) {
  expect(value).toMatchObject({
    planId: expect.any(String),
    changeCount,
    riskSummary: expect.any(Object),
    items: expect.arrayContaining([
      expect.objectContaining({
        id: expect.any(String),
        beforePrices: expect.any(Object),
        afterPrices: expect.any(Object),
        changedFields: expect.any(Array),
        warnings: expect.any(Array),
      }),
    ]),
  });
}

describe('pricing adjustment batch route integration', () => {
  beforeAll(() => {
    vi.stubEnv('SECURITY_CODE_SECRET', 'synthetic-unit-test');
    vi.stubEnv('REDIS_REST_URL', '');
    getTestDb();
  });
  afterAll(() => { closeTestDb(); vi.unstubAllEnvs(); });

  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    seedAdmin(db);
    seedProduct({ id: 'product_1', catalogNumber: 'CAT-1', price: 100, costPrice: 40, minimumSalePrice: 90 });
    seedProduct({ id: 'product_2', catalogNumber: 'CAT-2', price: 50, costPrice: 20, minimumSalePrice: 40 });
    authMock.mockResolvedValue({
      user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-1' },
    });
    testState.strictCostPolicy = false;
    testState.mfaRequired = false;
    testState.permissionMfaRequired = false;
    testState.phase1Enabled = false;
  });

  it('returns the immutable preview contract and applies selected items in chunks with idempotent retries', async () => {
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'percent', priceField: 'price',
      direction: 'increase', amount: 10, includeVariants: false,
      reason: '百分比批量调价', catalogNumbers: ['CAT-1', 'CAT-2'],
    });
    expect(planned.response.status).toBe(200);
    expectPreviewContract(planned.payload.preview!, 2);
    expect(planned.payload.preview!.items.map((item) => item.beforePrices.price)).toEqual([100, 50]);

    const selectedItemIds = planned.payload.preview!.items.map((item) => item.id);
    const first = await apply({
      planId: planned.payload.preview!.planId, selectedItemIds, chunkIndex: 0, chunkSize: 1,
      confirmRisks: true, reason: '百分比批量调价',
    });
    expect(first.response.status).toBe(200);
    expect(first.payload.result).toMatchObject({ status: 'applying', updatedCount: 1, appliedItems: 1, totalItems: 2, nextChunkIndex: 1 });

    const second = await apply({
      planId: planned.payload.preview!.planId, batchId: first.payload.result!.batchId,
      selectedItemIds, chunkIndex: 1, chunkSize: 1, confirmRisks: true, reason: '百分比批量调价',
    });
    expect(second.response.status).toBe(200);
    expect(second.payload.result).toMatchObject({ status: 'applied', updatedCount: 1, appliedItems: 2, totalItems: 2, nextChunkIndex: null });

    const replayFirst = await apply({
      planId: planned.payload.preview!.planId, batchId: first.payload.result!.batchId,
      selectedItemIds, chunkIndex: 0, chunkSize: 1, confirmRisks: true, reason: '百分比批量调价',
    });
    const replaySecond = await apply({
      planId: planned.payload.preview!.planId, batchId: first.payload.result!.batchId,
      selectedItemIds, chunkIndex: 1, chunkSize: 1, confirmRisks: true, reason: '百分比批量调价',
    });
    expect(replayFirst.response.status).toBe(200);
    expect(replaySecond.response.status).toBe(200);
    expect(replayFirst.payload.result).toMatchObject({ updatedCount: 0, appliedItems: 2, status: 'applied' });
    expect(replaySecond.payload.result).toMatchObject({ updatedCount: 0, appliedItems: 2, status: 'applied' });
    expect(getTestDb().prepare('SELECT price FROM Product ORDER BY id').all()).toEqual([{ price: 110 }, { price: 55 }]);
  });

  it('rolls back all writes when a later item is stale during apply', async () => {
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '事务性过期预览', catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }, { catalogNumber: 'CAT-2', price: 66 }],
    });
    expect(planned.response.status).toBe(200);
    getTestDb().prepare('UPDATE Product SET price = ? WHERE id = ?').run(77, 'product_2');

    const attempted = await apply({ planId: planned.payload.preview!.planId, confirmRisks: true, reason: '事务性过期预览' });
    expect(attempted.response.status).toBe(409);
    expect(attempted.payload).toMatchObject({ error: '商品或价格已变更，请重新预览', code: 'STALE_PLAN', sku: 'CAT-2' });
    expect(getTestDb().prepare('SELECT id, price FROM Product ORDER BY id').all()).toEqual([
      { id: 'product_1', price: 100 }, { id: 'product_2', price: 77 },
    ]);
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM PricingAdjustmentBatch').get()).toEqual({ count: 0 });
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM PricingAdjustmentItem').get()).toEqual({ count: 0 });
    expect(getTestDb().prepare('SELECT COUNT(*) AS count FROM ProductPrice').get()).toEqual({ count: 0 });
    expect(getTestDb().prepare("SELECT COUNT(*) AS count FROM TransientEntry WHERE key = 'search:index-version'").get()).toEqual({ count: 0 });
    expect(getTestDb().prepare("SELECT COUNT(*) AS count FROM AuditLog WHERE action = 'pricing.bulk_adjusted'").get()).toEqual({ count: 0 });
  });

  it('marks an active promotion as a risk and requires confirmation before applying', async () => {
    const db = getTestDb();
    db.exec(`
      INSERT INTO Promotion (id, name, type, value, ruleDefinition, status, startsAt, endsAt, priority, exclusive, updatedAt)
      VALUES ('promotion_1', '当前活动', 'fixed_price', 80, '{"schemaVersion":1}', 'active', datetime('now', '-1 hour'), datetime('now', '+1 hour'), 1, 1, datetime('now'));
      INSERT INTO PromotionProduct (id, promotionId, productId) VALUES ('promotion_link_1', 'promotion_1', 'product_1');
    `);
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '活动风险预览', catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }],
    });
    expect(planned.response.status).toBe(200);
    const item = planned.payload.preview!.items[0];
    expect(item.warnings).toContain('ACTIVE_PROMOTION_CONFLICT');
    expect(Object.values(planned.payload.preview!.riskSummary).some((value) => value > 0)).toBe(true);

    const withoutConfirmation = await apply({ planId: planned.payload.preview!.planId, reason: '活动风险预览' });
    expect(withoutConfirmation.response.status).toBe(409);
    expect(withoutConfirmation.payload).toMatchObject({ code: 'RISK_CONFIRMATION_REQUIRED' });

    const confirmed = await apply({ planId: planned.payload.preview!.planId, confirmRisks: true, reason: '活动风险预览' });
    expect(confirmed.response.status).toBe(200);
    expect(confirmed.payload.result).toMatchObject({ status: 'applied', updatedCount: 1 });
    expect(db.prepare('SELECT price FROM Product WHERE id = ?').get('product_1')).toEqual({ price: 110 });
  });

  it.each([
    ['minimumSalePrice', 'minimum_sale'], ['originalPrice', 'original'], ['costPrice', 'cost'],
  ])('records the actual NULL when rolling back a new variant %s', async (field, kind) => {
    seedVariant();
    const db = getTestDb();
    db.exec("UPDATE ProductVariant SET minimumSalePrice=NULL, originalPrice=NULL, costPrice=NULL WHERE id='variant_1'");
    const planned = await preview({ mode: 'file', catalogItems: [{ catalogNumber: 'CAT-1-100', [field]: 40 }] });
    const applied = await apply({ planId: planned.payload.preview!.planId, reason: 'Set price', confirmRisks: true });
    expect(applied.response.status).toBe(200);
    const batchId = applied.payload.result!.batchId;
    const context = { params: Promise.resolve({ id: batchId }) };
    const undo = () => rollbackPricingBatch(jsonRequest('/rollback', { reason: 'Restore empty price' }), context);
    expect((await undo()).status).toBe(200);
    expect((await undo()).status).toBe(409);
    expect(db.prepare("SELECT * FROM ProductVariant WHERE id='variant_1'").get()).toMatchObject({ [field]: null });
    const identity = { productId: 'product_1', variantId: 'variant_1', kind, batchId, createdBy: 'admin_test_id' };
    expect(db.prepare('SELECT productId, variantId, kind, batchId, createdBy, amount, reason, isActive FROM ProductPrice ORDER BY rowid').all())
      .toEqual([
        { ...identity, amount: 40, reason: 'Set price', isActive: 1 },
        { ...identity, amount: null, reason: 'Restore empty price', isActive: 0 },
      ]);
  });

  it('keeps manual and automatic matches distinct after the source plan expires', async () => {
    const planned = await preview({ mode: 'file', catalogItems: [
      { catalogNumber: 'CAT-1', name: 'Different', price: 105, manuallyResolved: true },
      { catalogNumber: 'CAT-2', price: 55 },
    ] });
    const planId = planned.payload.preview!.planId;
    const applied = await apply({ planId, reason: 'Reviewed matches', confirmRisks: true });
    expect(applied.response.status).toBe(200);
    const id = applied.payload.result!.batchId;
    getTestDb().prepare('UPDATE PricingAdjustmentPlan SET expiresAt=? WHERE id=?').run(new Date(0).toISOString(), planId);
    await preview({ mode: 'file', catalogItems: [{ catalogNumber: 'CAT-2', price: 56 }] });
    expect(getTestDb().prepare('SELECT id FROM PricingAdjustmentPlan WHERE id=?').get(planId)).toBeUndefined();
    const detail = await getPricingBatch(getRequest('/batches/' + id), { params: Promise.resolve({ id }) });
    expect(detail.status).toBe(200);
    expect((await detail.json()).items).toMatchObject([
      { catalogNumber: 'CAT-1', manuallyResolved: true }, { catalogNumber: 'CAT-2', manuallyResolved: false },
    ]);
  });

  it('records variant ProductPrice history, advances the search index, and audits the batch', async () => {
    seedVariant();
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '规格价格历史', catalogItems: [{ catalogNumber: 'CAT-1', spec: '100ul', price: 88 }],
    });
    expect(planned.response.status).toBe(200);
    expect(planned.payload.preview!.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ variantId: 'variant_1', catalogNumber: 'CAT-1-100', changedFields: ['price'] }),
    ]));
    expect(getTestDb().prepare("SELECT value FROM TransientEntry WHERE key = 'search:index-version'").get()).toBeUndefined();

    const applied = await apply({ planId: planned.payload.preview!.planId, confirmRisks: true, reason: '规格价格历史' });
    expect(applied.response.status).toBe(200);
    const batchId = applied.payload.result!.batchId;
    expect(getTestDb().prepare('SELECT price FROM ProductVariant WHERE id = ?').get('variant_1')).toEqual({ price: 88 });
    expect(getTestDb().prepare(`
      SELECT productId, variantId, kind, amount, source, createdBy
      FROM ProductPrice WHERE variantId = ?
    `).get('variant_1')).toEqual({
      productId: 'product_1', variantId: 'variant_1', kind: 'list', amount: 88, source: 'admin', createdBy: 'admin_test_id',
    });
    expect(getTestDb().prepare("SELECT value FROM TransientEntry WHERE key = 'search:index-version'").get()).toMatchObject({ value: expect.any(String) });
    const audit = getTestDb().prepare(`
      SELECT action, resource, targetType, targetId, actorId, actorEmail, reason, afterData
      FROM AuditLog WHERE action = 'pricing.bulk_adjusted' AND targetId = ?
    `).get(batchId) as { action: string; resource: string; targetType: string; targetId: string; actorId: string; actorEmail: string; reason: string; afterData: string };
    expect(audit).toMatchObject({
      action: 'pricing.bulk_adjusted', resource: 'pricing', targetType: 'PricingAdjustmentBatch',
      targetId: batchId, actorId: 'admin_test_id', actorEmail: 'admin@test.com', reason: '规格价格历史',
    });
    expect(JSON.parse(audit.afterData)).toMatchObject({ batchId, updatedCount: 1, planId: planned.payload.preview!.planId });
  });

  it('uses pricing.read/write for access while applying a stricter mocked cost policy and redacting cost fields', async () => {
    const fullAccessPlan = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '内部成本调价', catalogItems: [{ catalogNumber: 'CAT-1', costPrice: 55 }],
    });
    expect(fullAccessPlan.response.status).toBe(200);
    expect(fullAccessPlan.payload.preview!.items[0].afterPrices).toMatchObject({ costPrice: 55 });
    const applied = await apply({ planId: fullAccessPlan.payload.preview!.planId, confirmRisks: true, reason: '内部成本调价' });
    expect(applied.response.status).toBe(200);
    const batchId = applied.payload.result!.batchId;

    seedScopedPricingAdmin();
    authMock.mockResolvedValue({
      user: { id: 'scoped_admin', email: 'scoped@example.com', role: 'admin', sessionId: 'session-cost' },
    });
    testState.strictCostPolicy = true;

    const listResponse = await listPricingBatches(getRequest('/api/admin/pricing-adjustments/batches?search=内部成本调价'));
    expect(listResponse.status).toBe(200);
    const listBody = await listResponse.json() as { total: number; batches: Array<Record<string, unknown>> };
    expect(listBody.total).toBe(1);
    expect(listBody.batches[0]).not.toHaveProperty('selectionHash');
    expect(listBody.batches[0]).toMatchObject({ id: batchId, scopeSummary: {}, riskSummary: {} });

    const detailResponse = await getPricingBatch(getRequest(`/api/admin/pricing-adjustments/batches/${batchId}?page=1&pageSize=10`), {
      params: Promise.resolve({ id: batchId }),
    });
    expect(detailResponse.status).toBe(200);
    const detailBody = await detailResponse.json() as { batch: Record<string, unknown>; items: Array<Record<string, unknown>> };
    expect(detailBody.batch).toMatchObject({ id: batchId, scopeSummary: {}, riskSummary: {} });
    expect(detailBody.items).toHaveLength(1);
    expect(detailBody.items[0].changedFields).toEqual([]);
    expect(detailBody.items[0].beforePrices).not.toHaveProperty('costPrice');
    expect(detailBody.items[0].afterPrices).not.toHaveProperty('costPrice');
    expect(JSON.stringify({ listBody, detailBody })).not.toContain('costPrice');
    expect(costPolicyMock).toHaveBeenLastCalledWith(expect.arrayContaining(['pricing.read', 'pricing.write']));

    const forbidden = await rollbackPricingBatch(jsonRequest('/rollback', { reason: 'Cost rollback' }), { params: Promise.resolve({ id: batchId }) });
    expect(forbidden.status).toBe(403);

    const deniedCostPreview = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '无权成本预览', catalogItems: [{ catalogNumber: 'CAT-1', costPrice: 60 }],
    });
    expect(deniedCostPreview.response.status).toBe(403);
    expect(deniedCostPreview.payload).toMatchObject({ code: 'COST_PRICE_FORBIDDEN' });
  });

  it('rejects an unbound operator even when pricing alone requires a grant', async () => {
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: 'Binding test', catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }],
    });
    expect(planned.response.status).toBe(200);
    testState.phase1Enabled = true;
    seedGrant('unbound');
    presence.mockReturnValueOnce({ hasTotp: false, hasPasskey: false });
    const denied = await apply({
      planId: planned.payload.preview!.planId, confirmRisks: true, reason: 'Binding test', stepUpToken: 'unbound',
    });
    expect(denied.response.status).toBe(403);
    expect(presence).toHaveBeenCalledWith('admin_test_id');
  });

  it('accepts a session-bound MFA grant from the header once and rejects body replay', async () => {
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: 'MFA 调价', catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }],
    });
    expect(planned.response.status).toBe(200);
    testState.mfaRequired = true;
    seedGrant('grant-once');

    const first = await apply(
      { planId: planned.payload.preview!.planId, confirmRisks: true, reason: 'MFA 调价' },
      { 'x-step-up-token': 'grant-once' },
    );
    expect(first.response.status).toBe(200);

    const replay = await apply({
      planId: planned.payload.preview!.planId, confirmRisks: true, reason: 'MFA 调价', stepUpToken: 'grant-once',
    });
    expect(replay.response.status).toBe(403);
    expect(replay.payload).toEqual({ error: 'Admin MFA required' });
    expect(getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_1')).toEqual({ price: 110 });
  });

  it('completes six chunks with one rate-limited authorization and rejects invalid continuations', async () => {
    for (let i = 3; i <= 6; i++) seedProduct({ id: 'product_' + i, catalogNumber: 'CAT-' + i, price: 60 });
    testState.mfaRequired = true;
    const planned = await preview({
      mode: 'set', amount: 115, brand: 'Mock', scope: 'category', category: '抗体', reason: 'Six chunks',
    });
    const { planId } = planned.payload.preview!;
    const store = getEphemeralStore();
    const userId = 'admin_test_id';
    const stepUpToken = await issueAdminGrant();
    const first = await apply({ planId, chunkIndex: 0, chunkSize: 1, confirmRisks: true, stepUpToken });
    expect(first.payload.result).toMatchObject({ status: 'applying', appliedItems: 1, totalItems: 6 });
    const { batchId } = first.payload.result!;
    const key = 'pricing-batch-auth:' + batchId;
    const expiry = () => getTestDb().prepare('SELECT expiresAt FROM TransientEntry WHERE key=?').pluck().get(key);
    const initialExpiry = expiry();
    const remainingMs = new Date(initialExpiry as string).getTime() - Date.now();
    expect(remainingMs).toBeGreaterThan(14 * 60 * 1000);
    expect(remainingMs).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(JSON.parse((await store.get(key))!)).toEqual({
      userId, sessionId: 'session-1', planId, chunkSize: 1, reason: 'Six chunks',
      selectionHash: expect.any(String), changesCost: false,
    });
    const next = { planId, batchId, chunkIndex: 1 };
    const deny = async (override = {}) => {
      const denied = await apply({ ...next, ...override });
      expect(denied.response.status).toBe(403);
      expect(denied.payload).toEqual({ error: 'Admin MFA required' });
    };
    authMock.mockResolvedValueOnce({ user: { id: userId, email: 'admin@test.com', role: 'admin', sessionId: 'session-other' } });
    await deny();
    await deny({ batchId: 'wrong-batch' });
    await deny({ planId: 'wrong-plan' });
    await deny({ chunkIndex: 0 });
    await deny({ chunkIndex: -1 });
    await deny({ chunkSize: 2 });
    await deny({ reason: 'Changed reason' });
    await deny({ selectedItemIds: [] });
    await deny({ stepUpToken });
    await deny({ stepUpToken: 123 });
    presence.mockReturnValueOnce({ hasTotp: false, hasPasskey: false });
    await deny();
    for (let chunkIndex = 1; chunkIndex < 6; chunkIndex++) {
      const result = await apply({ ...next, chunkIndex });
      expect(result.response.status).toBe(200);
      expect(result.payload.result).toMatchObject({
        updatedCount: 1, appliedItems: chunkIndex + 1, status: chunkIndex === 5 ? 'applied' : 'applying',
      });
      if (chunkIndex < 5) expect(expiry()).toBe(initialExpiry);
    }
    expect(await store.get(mfaRateLimitKey('setup', userId))).toBe('1');
    expect(await store.get(key)).toBeNull();
    await deny({ chunkIndex: 5 });
  });

  it('rechecks cost and pricing access on a continuation', async () => {
    testState.mfaRequired = true;
    const planned = await preview({ mode: 'file', reason: 'Cost updates', catalogItems: [
      { catalogNumber: 'CAT-1', costPrice: 45 }, { catalogNumber: 'CAT-2', costPrice: 25 },
    ] });
    const { planId } = planned.payload.preview!;
    seedGrant('cost');
    const first = await apply({ planId, chunkSize: 1, confirmRisks: true, stepUpToken: 'cost' });
    const next = { planId, batchId: first.payload.result!.batchId, chunkIndex: 1 };
    costPolicyMock.mockReturnValueOnce(false);
    expect((await apply(next)).payload.code).toBe('COST_PRICE_FORBIDDEN');
    getTestDb().exec("DELETE FROM AdminUserRole WHERE userId='admin_test_id'");
    expect((await apply(next)).response.status).toBe(403);
    expect(getTestDb().prepare('SELECT appliedItems FROM PricingAdjustmentBatch WHERE id=?').get(next.batchId))
      .toEqual({ appliedItems: 1 });
  });

  it('keeps committed receipts and requires renewal if the continuation store fails', async () => {
    testState.mfaRequired = true;
    const planned = await preview({ mode: 'set', amount: 110, brand: 'Mock', category: '抗体', reason: 'Store failure' });
    const { planId } = planned.payload.preview!;
    const store = getEphemeralStore();
    const save = vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('Unavailable'));
    const remove = vi.spyOn(store, 'delete').mockRejectedValueOnce(new Error('Unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      seedGrant('first');
      const first = await apply({ planId, chunkSize: 1, confirmRisks: true, stepUpToken: 'first' });
      expect(first.payload.result).toMatchObject({ status: 'applying', appliedItems: 1 });
      const next = { planId, batchId: first.payload.result!.batchId, chunkIndex: 1 };
      expect((await apply(next)).response.status).toBe(403);
      seedGrant('new');
      const last = await apply({ ...next, stepUpToken: 'new' });
      expect(last.payload.result).toMatchObject({ status: 'applied', appliedItems: 2 });
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      save.mockRestore();
      remove.mockRestore();
      log.mockRestore();
    }
  });

  it('requires a fresh grant after expiry and revokes it when the unfinished batch is rolled back', async () => {
    testState.permissionMfaRequired = true;
    seedProduct({ id: 'third', catalogNumber: 'CAT-3', price: 60 });
    const planned = await preview({ mode: 'set', amount: 110, brand: 'Mock', category: '抗体', reason: 'Renew' });
    const { planId } = planned.payload.preview!;
    seedGrant('initial');
    const first = await apply({ planId, chunkSize: 1, confirmRisks: true, stepUpToken: 'initial' });
    const { batchId } = first.payload.result!;
    const key = 'pricing-batch-auth:' + batchId;
    getTestDb().prepare('UPDATE TransientEntry SET expiresAt=? WHERE key=?').run(new Date(0).toISOString(), key);
    const next = { batchId, planId, chunkIndex: 1 };
    expect((await apply(next)).response.status).toBe(403);
    seedGrant('renewed');
    expect((await apply({ ...next, stepUpToken: 'renewed' })).payload.result).toMatchObject({ status: 'applying', appliedItems: 2 });
    expect(await getEphemeralStore().get(key)).toBeTruthy();
    seedGrant('undo');
    const rollback = await rollbackPricingBatch(jsonRequest('/rollback', { reason: 'Undo', stepUpToken: 'undo' }),
      { params: Promise.resolve({ id: batchId }) });
    expect(rollback.status).toBe(200);
    expect(await getEphemeralStore().get(key)).toBeNull();
  });

  it('rejects a valid grant when the authenticated session changes', async () => {
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '会话绑定调价', catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }],
    });
    expect(planned.response.status).toBe(200);
    testState.mfaRequired = true;
    seedGrant('grant-other-session');
    authMock.mockResolvedValue({
      user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-other' },
    });

    const denied = await apply(
      { planId: planned.payload.preview!.planId, confirmRisks: true, reason: '会话绑定调价' },
      { 'x-step-up-token': 'grant-other-session' },
    );
    expect(denied.response.status).toBe(403);
    expect(denied.payload).toEqual({ error: 'Admin MFA required' });
    expect(getTestDb().prepare('SELECT price FROM Product WHERE id = ?').get('product_1')).toEqual({ price: 100 });
  });

  it('lists and details an applied batch with paged historical items', async () => {
    const planned = await preview({
      brand: 'Mock', scope: 'catalog', mode: 'file', includeVariants: false,
      reason: '批次清单查询', catalogItems: [{ catalogNumber: 'CAT-1', price: 110 }],
    });
    const applied = await apply({ planId: planned.payload.preview!.planId, confirmRisks: true, reason: '批次清单查询' });
    expect(applied.response.status).toBe(200);
    const batchId = applied.payload.result!.batchId;

    const listResponse = await listPricingBatches(getRequest('/api/admin/pricing-adjustments/batches?page=1&pageSize=10&search=批次清单查询'));
    expect(listResponse.status).toBe(200);
    const listBody = await listResponse.json() as { total: number; page: number; pageSize: number; batches: Array<Record<string, unknown>> };
    expect(listBody).toMatchObject({ total: 1, page: 1, pageSize: 10 });
    expect(listBody.batches[0]).toMatchObject({ id: batchId, status: 'applied', appliedItems: 1, totalItems: 1 });
    expect(listBody.batches[0]).not.toHaveProperty('selectionHash');

    const detailResponse = await getPricingBatch(getRequest(`/api/admin/pricing-adjustments/batches/${batchId}?page=1&pageSize=1`), {
      params: Promise.resolve({ id: batchId }),
    });
    expect(detailResponse.status).toBe(200);
    const detailBody = await detailResponse.json() as {
      batch: Record<string, unknown>;
      total: number;
      page: number;
      pageSize: number;
      items: Array<Record<string, unknown>>;
    };
    expect(detailBody).toMatchObject({ total: 1, page: 1, pageSize: 1 });
    expect(detailBody.batch).toMatchObject({ id: batchId, status: 'applied', appliedItems: 1 });
    expect(detailBody.items).toHaveLength(1);
    expect(detailBody.items[0]).toMatchObject({
      catalogNumber: 'CAT-1', status: 'applied', changedFields: ['price'], warnings: expect.any(Array),
      beforePrices: expect.objectContaining({ price: 100 }), afterPrices: expect.objectContaining({ price: 110 }),
    });
  });

  it('returns the exact drift conflict and atomically rejects every rollback write', async () => {
    const { batchId } = await applyTwoItemPlan();
    const db = getTestDb();
    db.prepare('UPDATE Product SET price = ? WHERE id = ?').run(77, 'product_2');
    const historyBefore = db.prepare('SELECT COUNT(*) AS count FROM ProductPrice').get();

    const response = await rollbackPricingBatch(jsonRequest('/api/admin/pricing-adjustments/batches/rollback', {
      reason: '拒绝漂移整批回滚', onDrift: 'reject',
    }), { params: Promise.resolve({ id: batchId }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: '价格已被修改，整批回滚已取消',
      code: 'PRICE_DRIFT_DETECTED',
      drifted: [{ sku: 'CAT-2', field: 'price', expectedAfter: 66, currentLive: 77 }],
    });
    expect(db.prepare('SELECT id, price FROM Product ORDER BY id').all()).toEqual([
      { id: 'product_1', price: 110 }, { id: 'product_2', price: 77 },
    ]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM ProductPrice').get()).toEqual(historyBefore);
    expect(db.prepare('SELECT status, rolledBackItems FROM PricingAdjustmentBatch WHERE id = ?').get(batchId)).toEqual({ status: 'applied', rolledBackItems: 0 });
    expect(db.prepare('SELECT status FROM PricingAdjustmentItem WHERE batchId = ? ORDER BY rowIndex').all(batchId)).toEqual([
      { status: 'applied' }, { status: 'applied' },
    ]);
    expect(db.prepare("SELECT COUNT(*) AS count FROM AuditLog WHERE action = 'pricing.bulk_rolled_back'").get()).toEqual({ count: 0 });
  });

  it('supports skip-drifted partial rollback, a no-op retry, completion, and terminal repeat rejection', async () => {
    const { batchId } = await applyTwoItemPlan();
    const db = getTestDb();
    db.prepare('UPDATE Product SET price = ? WHERE id = ?').run(77, 'product_2');

    const partial = await rollbackPricingBatch(jsonRequest('/api/admin/pricing-adjustments/batches/rollback', {
      reason: '跳过漂移规格', onDrift: 'skip_drifted',
    }), { params: Promise.resolve({ id: batchId }) });
    expect(partial.status).toBe(200);
    expect((await partial.json()).result).toEqual({
      batchId, status: 'partially_rolled_back', rolledBackItems: 1, updatedCount: 1,
      drifted: [{ sku: 'CAT-2', field: 'price', expectedAfter: 66, currentLive: 77 }],
    });
    expect(db.prepare('SELECT id, price FROM Product ORDER BY id').all()).toEqual([
      { id: 'product_1', price: 100 }, { id: 'product_2', price: 77 },
    ]);
    expect(db.prepare('SELECT status FROM PricingAdjustmentItem WHERE batchId = ? ORDER BY rowIndex').all(batchId)).toEqual([
      { status: 'rolled_back' }, { status: 'applied' },
    ]);

    const retry = await rollbackPricingBatch(jsonRequest('/api/admin/pricing-adjustments/batches/rollback', {
      reason: '重复跳过漂移规格', onDrift: 'skip_drifted',
    }), { params: Promise.resolve({ id: batchId }) });
    expect(retry.status).toBe(200);
    expect((await retry.json()).result).toEqual({
      batchId, status: 'partially_rolled_back', rolledBackItems: 1, updatedCount: 0,
      drifted: [{ sku: 'CAT-2', field: 'price', expectedAfter: 66, currentLive: 77 }],
    });

    db.prepare('UPDATE Product SET price = ? WHERE id = ?').run(66, 'product_2');
    const completed = await rollbackPricingBatch(jsonRequest('/api/admin/pricing-adjustments/batches/rollback', {
      reason: '完成剩余回滚', onDrift: 'reject',
    }), { params: Promise.resolve({ id: batchId }) });
    expect(completed.status).toBe(200);
    expect((await completed.json()).result).toEqual({ batchId, status: 'rolled_back', rolledBackItems: 2, updatedCount: 1, drifted: [] });
    expect(db.prepare('SELECT id, price FROM Product ORDER BY id').all()).toEqual([
      { id: 'product_1', price: 100 }, { id: 'product_2', price: 50 },
    ]);

    const terminalRepeat = await rollbackPricingBatch(jsonRequest('/api/admin/pricing-adjustments/batches/rollback', {
      reason: '重复完成回滚', onDrift: 'reject',
    }), { params: Promise.resolve({ id: batchId }) });
    expect(terminalRepeat.status).toBe(409);
    expect(await terminalRepeat.json()).toEqual({ error: '此批次无法再次回滚', code: 'INVALID_ADJUSTMENT' });
  });

  it('requires session-bound MFA for rollback and restores only the changed fields', async () => {
    seedVariant();
    const planned = await preview({ mode: 'file', reason: 'Variant test', catalogItems: [{ catalogNumber: 'CAT-1-100', price: 55 }] });
    const applied = await apply({ planId: planned.payload.preview!.planId });
    const batchId = applied.payload.result!.batchId;
    const context = { params: Promise.resolve({ id: batchId }) };
    getTestDb().exec("UPDATE ProductVariant SET costPrice=23 WHERE id='variant_1'");
    testState.mfaRequired = true;
    const rollback = (stepUpToken?: string) => rollbackPricingBatch(jsonRequest('/rollback', { reason: 'Undo', stepUpToken }), context);
    expect((await rollback()).status).toBe(403);
    seedGrant('rollback-grant');
    expect((await rollback('rollback-grant')).status).toBe(200);
    expect((await rollback('rollback-grant')).status).toBe(403);
    expect(getTestDb().prepare("SELECT price, costPrice FROM ProductVariant WHERE id='variant_1'").get()).toEqual({ price: 50, costPrice: 23 });
    expect(getTestDb().prepare("SELECT amount FROM ProductPrice WHERE variantId='variant_1' AND kind='list' ORDER BY rowid").pluck().all()).toEqual([55, 50]);
    expect(getTestDb().prepare("SELECT action FROM AuditLog WHERE targetId=? ORDER BY rowid").pluck().all(batchId))
      .toEqual(['pricing.bulk_adjusted', 'pricing.bulk_rolled_back']);
  });

  it('allows read-only previews while denying writes before consuming the request', async () => {
    seedScopedPricingAdmin();
    getTestDb().exec("DELETE FROM AdminRolePermission WHERE roleId='role_pricing_only' AND permissionId='perm_pricing_write'");
    authMock.mockResolvedValue({ user: { id: 'scoped_admin', email: 'scoped@example.com', role: 'admin', sessionId: 'session-read' } });
    const planned = await preview({ mode: 'set', priceField: 'price', brand: 'Mock', amount: 88 });
    expect(planned.response.status).toBe(200);
    const body = jsonRequest('/apply', { planId: planned.payload.preview!.planId, reason: 'Attempt' });
    expect((await applyPricing(body)).status).toBe(403);
    expect(body.bodyUsed).toBe(false);
    expect((await preview({ mode: 'file', catalogItems: [{ catalogNumber: 'CAT-1', costPrice: 90 }] })).response.status).toBe(403);
  });

  it('expires interrupted plans without losing rollback of committed chunks', async () => {
    const input = { mode: 'percent', brand: 'Mock', amount: 10, reason: 'Interrupted' };
    const planId = (await preview(input)).payload.preview!.planId;
    const first = await apply({ planId, chunkSize: 1 });
    const batchId = first.payload.result!.batchId;
    const db = getTestDb();
    db.prepare('UPDATE PricingAdjustmentPlan SET expiresAt=? WHERE id=?').run(new Date(0).toISOString(), planId);
    await preview(input);
    expect(db.prepare('SELECT status FROM PricingAdjustmentBatch WHERE id=?').get(batchId)).toEqual({ status: 'failed' });
    expect((await apply({ planId, batchId, chunkIndex: 1 })).response.status).toBe(409);
    const rollback = await rollbackPricingBatch(jsonRequest('/rollback', { reason: 'Undo interrupted batch' }),
      { params: Promise.resolve({ id: batchId }) });
    expect((await rollback.json()).result).toMatchObject({ status: 'rolled_back', updatedCount: 1 });
    expect(db.prepare('SELECT price FROM Product ORDER BY id').pluck().all()).toEqual([100, 50]);
  });

  it('pins exclusions and refuses unknown selections or out-of-order chunks', async () => {
    const input = { mode: 'percent', brand: 'Mock', amount: 10, reason: 'Subset' };
    const { planId, items } = (await preview(input)).payload.preview!;
    expect((await apply({ planId, chunkIndex: 1 })).response.status).toBe(409);
    expect((await apply({ planId, selectedItemIds: ['unknown'] })).response.status).toBe(400);
    expect((await apply({ planId, selectedItemIds: [] })).response.status).toBe(409);
    const receipt = await apply({ planId, excludedItemIds: [items[0].id] });
    expect(receipt.payload.result).toMatchObject({ status: 'applied', totalItems: 1 });
    expect((await apply({ planId, excludedItemIds: [items[1].id] })).response.status).toBe(409);
    expect(getTestDb().prepare('SELECT price FROM Product ORDER BY id').pluck().all()).toEqual([100, 55]);
  });
});
