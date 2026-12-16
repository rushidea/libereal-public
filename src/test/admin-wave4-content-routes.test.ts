import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin, seedUser } from './db-helpers';
import { prisma } from '@/lib/prisma';

const { requireAdmin, getAdminPermissions, ensurePendingOrganizationApprovalNotifications } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  getAdminPermissions: vi.fn(async () => ['admin.access', 'content.read', 'content.write', 'inquiries.read', 'inquiries.write']),
  ensurePendingOrganizationApprovalNotifications: vi.fn(async () => undefined),
}));

vi.mock('@/lib/session', () => ({ requireAdmin, getAdminPermissions }));
vi.mock('@/lib/organization-service', () => ({ ensurePendingOrganizationApprovalNotifications }));

import { GET as notifGet, POST as notifPost } from '@/app/api/admin/notifications/route';
import { DELETE as notifDelete } from '@/app/api/admin/notifications/[id]/route';
import { GET as legalGet, PATCH as legalPatch } from '@/app/api/admin/legal-documents/route';
import { POST as lettersPost } from '@/app/api/admin/business-letters/route';
import { POST as letterContactsPost } from '@/app/api/admin/business-letter-contacts/route';
import { POST as letterTemplatesPost } from '@/app/api/admin/business-letter-templates/route';
import { GET as wechatGet, PATCH as wechatPatch } from '@/app/api/admin/wechat-articles/route';
import { GET as communityGet, POST as communityPost } from '@/app/api/admin/community/route';

function ensureContentTables() {
  const db = getTestDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS LegalDocument (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL DEFAULT '1.0',
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'pdf',
      fileName TEXT,
      sitePath TEXT,
      description TEXT,
      published INTEGER NOT NULL DEFAULT 1,
      requireRegister INTEGER NOT NULL DEFAULT 0,
      requireCheckout INTEGER NOT NULL DEFAULT 0,
      showOnLegalPage INTEGER NOT NULL DEFAULT 1,
      showOnOpenPlatform INTEGER NOT NULL DEFAULT 0,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS UserCreatedRecipe (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      owner_scope TEXT NOT NULL DEFAULT 'personal',
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      rejectionReason TEXT,
      submittedAt DATETIME,
      reviewedAt DATETIME,
      reviewerId TEXT,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (userId) REFERENCES User(id) ON DELETE CASCADE
    );
  `);
  db.exec('DELETE FROM LegalDocument; DELETE FROM UserCreatedRecipe;');
}

describe('Wave 4 content and communication admin routes', () => {
  let tempRoot: string | null = null;

  beforeAll(() => {
    getTestDb();
    ensureContentTables();
  });

  afterAll(() => {
    closeTestDb();
  });

  beforeEach(() => {
    const db = getTestDb();
    clearAllTables(db);
    ensureContentTables();
    seedAdmin(db);
    seedUser(db, {
      id: 'author_1',
      email: 'author@example.test',
      role: 'customer',
      name: 'Synthetic Author',
    });
    requireAdmin.mockReset();
    requireAdmin.mockResolvedValue({
      id: 'admin_test_id',
      email: 'admin@test.com',
      role: 'admin',
      sessionId: 'session-1',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it('notifications POST validates linkUrl, malformed JSON, clamped take, and audits delete', async () => {
    const badJson = await notifPost(new NextRequest('http://localhost/api/admin/notifications', {
      method: 'POST',
      body: '{invalid',
    }));
    expect(badJson.status).toBe(400);

    const badLink = await notifPost(new NextRequest('http://localhost/api/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({ title: '公告', content: '内容', linkUrl: 'javascript:alert(1)' }),
    }));
    expect(badLink.status).toBe(400);

    const protoLink = await notifPost(new NextRequest('http://localhost/api/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({ title: '公告', content: '内容', linkUrl: '//evil.example/path' }),
    }));
    expect(protoLink.status).toBe(400);

    const created = await notifPost(new NextRequest('http://localhost/api/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({ title: '系统更新', content: '请查阅说明', linkUrl: '/help', requiresAck: true }),
    }));
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    const id = createdBody.notification.id as string;

    const listRes = await notifGet(new NextRequest('http://localhost/api/admin/notifications?take=-5'));
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.take).toBe(1);

    const missingDel = await notifDelete(
      new NextRequest('http://localhost/api/admin/notifications/missing-id', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'missing-id' }) },
    );
    expect(missingDel.status).toBe(404);

    const delRes = await notifDelete(
      new NextRequest(`http://localhost/api/admin/notifications/${id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id }) },
    );
    expect(delRes.status).toBe(200);
    const auditRows = await prisma.auditLog.findMany({ where: { targetId: id }, orderBy: { createdAt: 'asc' } });
    expect(auditRows.map((row) => row.action)).toEqual(['notification.broadcast_create', 'notification.delete']);
  });

  it('legal-documents PATCH validates input, returns 404 when missing, and records audit logs', async () => {
    const seeded = await legalGet();
    expect(seeded.status).toBe(200);
    const { documents } = await seeded.json() as { documents: Array<{ id: string }> };
    expect(documents.length).toBeGreaterThan(0);

    const invalidSort = await legalPatch(new NextRequest('http://localhost/api/admin/legal-documents', {
      method: 'PATCH',
      body: JSON.stringify({ id: documents[0].id, sortOrder: 1.5 }),
    }));
    expect(invalidSort.status).toBe(400);

    const missing = await legalPatch(new NextRequest('http://localhost/api/admin/legal-documents', {
      method: 'PATCH',
      body: JSON.stringify({ id: 'no-such-doc', published: false }),
    }));
    expect(missing.status).toBe(404);

    const updated = await legalPatch(new NextRequest('http://localhost/api/admin/legal-documents', {
      method: 'PATCH',
      body: JSON.stringify({ id: documents[0].id, requireCheckout: true }),
    }));
    expect(updated.status).toBe(200);
    const audit = await prisma.auditLog.findFirst({ where: { targetType: 'LegalDocument', targetId: documents[0].id } });
    expect(audit?.action).toBe('legal_document.update');
  });

  it('business letters routes return 400 on malformed JSON bodies', async () => {
    const req = () => new NextRequest('http://localhost/api/admin/business-letters', { method: 'POST', body: '{bad' });
    expect((await lettersPost(req())).status).toBe(400);
    expect((await letterContactsPost(req())).status).toBe(400);
    expect((await letterTemplatesPost(req())).status).toBe(400);
  });

  it('wechat-articles validates dates/urls against injection and writes audit log on update', async () => {
    tempRoot = mkdtempSync(join(tmpdir(), 'wave4-wechat-'));
    vi.spyOn(process, 'cwd').mockReturnValue(tempRoot);

    const emptyRes = await wechatGet(new NextRequest('http://localhost/api/admin/wechat-articles'));
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ articles: [] });

    const dir = join(tempRoot, 'content', 'wechat');
    mkdirSync(dir, { recursive: true });
    const filePath = join(dir, '001-sample-note.md');
    writeFileSync(
      filePath,
      '---\ntitle: "Sample Article"\ndate: "2026-12-01"\npublishedDate: ""\nwechatUrl: ""\n---\nBody\n',
      'utf8',
    );

    const badDate = await wechatPatch(new NextRequest('http://localhost/api/admin/wechat-articles', {
      method: 'PATCH',
      body: JSON.stringify({ slug: '001-sample-note', date: '2026/12/01' }),
    }));
    expect(badDate.status).toBe(400);

    const injectionUrl = await wechatPatch(new NextRequest('http://localhost/api/admin/wechat-articles', {
      method: 'PATCH',
      body: JSON.stringify({ slug: '001-sample-note', wechatUrl: 'https://mp.weixin.qq.com/s/ok"\ninjected: "1' }),
    }));
    expect(injectionUrl.status).toBe(400);

    const httpUrl = await wechatPatch(new NextRequest('http://localhost/api/admin/wechat-articles', {
      method: 'PATCH',
      body: JSON.stringify({ slug: '001-sample-note', wechatUrl: 'http://mp.weixin.qq.com/s/plain' }),
    }));
    expect(httpUrl.status).toBe(400);

    const ok = await wechatPatch(new NextRequest('http://localhost/api/admin/wechat-articles', {
      method: 'PATCH',
      body: JSON.stringify({
        slug: '001-sample-note',
        date: '2026-12-10',
        publishedDate: '2026-12-15',
        wechatUrl: 'https://mp.weixin.qq.com/s/synthetic-id',
      }),
    }));
    expect(ok.status).toBe(200);
    const updatedText = readFileSync(filePath, 'utf8');
    expect(updatedText).toContain('publishedDate: "2026-12-15"');
    expect(updatedText).toContain('wechatUrl: "https://mp.weixin.qq.com/s/synthetic-id"');
    const audit = await prisma.auditLog.findFirst({ where: { targetType: 'WechatArticle', targetId: '001-sample-note' } });
    expect(audit?.action).toBe('wechat_article.update');
  });

  it('community GET/POST enforces status filters, pagination, safe JSON parsing, state transitions, and audit logs', async () => {
    const db = getTestDb();
    db.prepare(`
      INSERT INTO UserCreatedRecipe (id, userId, type, name, description, content, status, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run('rec_pending', 'author_1', 'buffer', 'Buffer Recipe', 'Tris buffer', 'not-valid-json', 'pending');
    db.prepare(`
      INSERT INTO UserCreatedRecipe (id, userId, type, name, description, content, status, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run('rec_approved', 'author_1', 'protocol', 'Approved Protocol', 'Western steps', '{"steps":["Step 1"]}', 'approved');

    const badFilter = await communityGet(new NextRequest('http://localhost/api/admin/community?status=invalid'));
    expect(badFilter.status).toBe(400);

    const pageRes = await communityGet(new NextRequest('http://localhost/api/admin/community?status=pending&q=Tris&page=1&pageSize=10'));
    expect(pageRes.status).toBe(200);
    const pageBody = await pageRes.json();
    expect(pageBody.total).toBe(1);
    expect(pageBody.recipes[0].content).toEqual({});

    const badApproveApproved = await communityPost(new NextRequest('http://localhost/api/admin/community', {
      method: 'POST',
      body: JSON.stringify({ recipeId: 'rec_approved', action: 'approve' }),
    }));
    expect(badApproveApproved.status).toBe(400);
    expect((await badApproveApproved.json()).error).toBe('Only pending recipes can be moderated');

    const badRevokePending = await communityPost(new NextRequest('http://localhost/api/admin/community', {
      method: 'POST',
      body: JSON.stringify({ recipeId: 'rec_pending', action: 'revoke' }),
    }));
    expect(badRevokePending.status).toBe(400);
    expect((await badRevokePending.json()).error).toBe('Only approved recipes can be revoked');

    const missingReason = await communityPost(new NextRequest('http://localhost/api/admin/community', {
      method: 'POST',
      body: JSON.stringify({ recipeId: 'rec_pending', action: 'reject', rejectionReason: '   ' }),
    }));
    expect(missingReason.status).toBe(400);

    const approveOk = await communityPost(new NextRequest('http://localhost/api/admin/community', {
      method: 'POST',
      body: JSON.stringify({ recipeId: 'rec_pending', action: 'approve' }),
    }));
    expect(approveOk.status).toBe(200);

    const revokeOk = await communityPost(new NextRequest('http://localhost/api/admin/community', {
      method: 'POST',
      body: JSON.stringify({ recipeId: 'rec_pending', action: 'revoke' }),
    }));
    expect(revokeOk.status).toBe(200);

    const audit = await prisma.auditLog.findMany({ where: { targetType: 'UserCreatedRecipe', targetId: 'rec_pending' }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['community.approve', 'community.revoke']);
  });
});
