// @vitest-environment node

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const authMock = vi.hoisted(() => vi.fn());
const mailMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ auth: authMock }));
vi.mock('@/lib/mail', () => ({ sendMail: mailMock }));

import { PATCH as batchProducts, PUT as updateProduct } from '@/app/api/admin/products/route';
import { issueAdminGrant } from './admin-step-up-fixture';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

function ensureStepUpTables() {
  getTestDb().exec(`
    CREATE TABLE IF NOT EXISTS user_authenticators (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS recovery_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      authenticator_id TEXT,
      code_hash TEXT NOT NULL,
      used_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function seedProduct() {
  getTestDb().prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, price, isListed, inStock, stockQuantity, createdAt, updatedAt)
    VALUES ('product-step-up', 'STEP-UP-1', 'Step-up product', 'Synthetic brand', 10, 0, 0, 0, datetime('now'), datetime('now'))
  `).run();
}

function request(stepUpToken: string, action = 'list') {
  return new NextRequest('http://localhost/api/admin/products', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, ids: ['product-step-up'], stepUpToken }),
  });
}

describe('admin product step-up grants', () => {
  beforeAll(() => {
    vi.stubEnv('REDIS_REST_URL', '');
    ensureStepUpTables();
  });

  afterAll(() => { closeTestDb(); vi.unstubAllEnvs(); });

  beforeEach(() => {
    const db = getTestDb();
    db.exec('DELETE FROM user_authenticators; DELETE FROM recovery_codes;');
    clearAllTables(db);
    seedAdmin(db);
    seedProduct();
    db.prepare("INSERT INTO user_authenticators (id, user_id, type, enabled) VALUES ('totp-1', 'admin_test_id', 'totp', 1), ('passkey-1', 'admin_test_id', 'passkey', 1)").run();
    authMock.mockResolvedValue({
      user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 'session-1' },
    });
    mailMock.mockReset().mockResolvedValue({ ok: true, provider: 'test' });
    vi.stubEnv('MFA_ADMIN_REQUIRED', 'false');
  });

  it('consumes a real ephemeral grant once and rejects a replay before mutation', async () => {
    const token = await issueAdminGrant();

    const first = await batchProducts(request(token));
    expect(first.status).toBe(200);
    expect(getTestDb().prepare('SELECT isListed FROM Product WHERE id = ?').get('product-step-up')).toEqual({ isListed: 1 });

    const replay = await batchProducts(request(token, 'unlist'));
    expect(replay.status).toBe(403);
    expect(await replay.json()).toEqual({ error: '安全验证已失效，请重新验证' });
    expect(getTestDb().prepare('SELECT isListed FROM Product WHERE id = ?').get('product-step-up')).toEqual({ isListed: 1 });
  });

  it('consumes once after checking both catalog and price permissions on PUT', async () => {
    const token = await issueAdminGrant();
    const update = (price: number) => updateProduct(new NextRequest('http://localhost/api/admin/products', {
      method: 'PUT', headers: { 'content-type': 'application/json', 'x-step-up-token': token },
      body: JSON.stringify({ id: 'product-step-up', price, reason: 'Synthetic change' }),
    }));
    expect((await update(20)).status).toBe(200);
    expect((await update(30)).status).toBe(403);
    expect(getTestDb().prepare("SELECT price FROM Product WHERE id='product-step-up'").get()).toEqual({ price: 20 });
  });
});
