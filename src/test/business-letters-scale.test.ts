import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllTables, closeTestDb, getTestDb, seedAdmin } from './db-helpers';

const { requireAdmin, auth } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  auth: vi.fn(),
}));

vi.mock('@/lib/session', () => ({
  requireAdmin,
  getAdminPermissions: vi.fn(async () => ['admin.access', 'inquiries.read', 'inquiries.write', 'content.read', 'content.write']),
}));
vi.mock('@/lib/auth', () => ({ auth }));

import { GET as lettersGet, POST as lettersPost } from '@/app/api/admin/business-letters/route';
import { GET as letterByIdGet } from '@/app/api/admin/business-letters/[id]/route';
import { prisma } from '@/lib/prisma';

function insertTemplate(id = 'tpl-scale') {
  const db = getTestDb();
  db.prepare(`
    INSERT INTO BusinessLetterTemplate (id, name, subject, body, enabled, revision, updatedAt)
    VALUES (?, 'Scale Template', 'Subject {{business_reference}}', 'Body', 1, 1, '2026-12-16T00:00:00.000Z')
  `).run(id);
}

function insertLetter(params: {
  id: string;
  businessReference: string;
  recipientEmail?: string;
  contactCompany?: string;
  subject?: string;
  status?: string;
  origin?: 'worker' | 'manual';
  createdAt: string;
  inquiryId?: string;
  brand?: string;
  catalogNumber?: string;
  providerMessageId?: string;
  resultError?: string;
}) {
  const db = getTestDb();
  const recipient = params.recipientEmail ?? 'supplier@example.test';
  const snapshot = JSON.stringify({
    message: {
      from: 'order@example.test',
      replyTo: 'order@example.test',
      to: [recipient],
      subject: params.subject ?? `询价函：${params.businessReference}`,
      html: `<p>HTML body for ${params.id}</p>`,
      text: `Text body for ${params.id}`,
    },
    source: params.inquiryId
      ? {
          reviewId: `rev_${params.id}`,
          scope: {
            inquiryId: params.inquiryId,
            brand: params.brand ?? 'ExampleBrand',
            catalogNumber: params.catalogNumber ?? 'CAT-01',
            quantity: 2,
          },
        }
      : null,
    ...(params.contactCompany
      ? { contact: { companyName: params.contactCompany, contactName: 'Contact Person', revision: 1 } }
      : {}),
  });
  const hash = createHash('sha256').update(`${params.id}:${snapshot}`).digest('hex');
  const deliveryKey = createHash('sha256').update(`dk:${params.id}:${recipient}`).digest('hex');
  const result = params.providerMessageId
    ? JSON.stringify({ ok: true, provider: 'resend', deliveryState: 'accepted', providerMessageId: params.providerMessageId })
    : params.resultError
      ? JSON.stringify({ ok: false, provider: 'resend', deliveryState: params.status === 'rejected' ? 'rejected' : 'unknown', error: params.resultError })
      : null;

  db.prepare(`
    INSERT INTO BusinessLetterDraft (
      id, templateId, templateRevision, businessReference, snapshot, approvalHash, deliveryKey,
      status, origin, createdBy, approvedBy, approvedAt, result, createdAt, updatedAt
    ) VALUES (?, 'tpl-scale', 1, ?, ?, ?, ?, ?, ?, 'admin_test_id', ?, ?, ?, ?, ?)
  `).run(
    params.id,
    params.businessReference,
    snapshot,
    hash,
    deliveryKey,
    params.status ?? 'draft',
    params.origin ?? 'manual',
    params.status && params.status !== 'draft' ? 'admin_test_id' : null,
    params.status && params.status !== 'draft' ? params.createdAt : null,
    result,
    params.createdAt,
    params.createdAt,
  );
}

describe('high-volume business letter scale management', () => {
  beforeAll(() => {
    const db = getTestDb();
    db.exec('DROP TABLE IF EXISTS BusinessLetterDraft; DROP TABLE IF EXISTS BusinessLetterTemplate;');
    db.exec(readFileSync('prisma/migrations/20261117010000_business_letter_templates/migration.sql', 'utf8'));
  });

  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  beforeEach(() => {
    const db = getTestDb();
    db.exec('DELETE FROM BusinessLetterDraft; DELETE FROM BusinessLetterTemplate;');
    clearAllTables(db);
    seedAdmin(db);
    insertTemplate();
    requireAdmin.mockReset();
    requireAdmin.mockResolvedValue({ id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 's1' });
    auth.mockResolvedValue({ user: { id: 'admin_test_id', email: 'admin@test.com', role: 'admin', sessionId: 's1' } });
  });

  it('paginates past 50 records, strips full HTML snapshots from list rows, and returns accurate queue counts', async () => {
    for (let i = 1; i <= 65; i++) {
      const ts = new Date(Date.UTC(2031, 3, 1, 0, i)).toISOString();
      insertLetter({
        id: `ltr-${String(i).padStart(3, '0')}`,
        businessReference: `INQ-${String(i).padStart(3, '0')}`,
        recipientEmail: `vendor${i}@example.test`,
        origin: i <= 30 ? 'worker' : 'manual',
        status: i === 1 ? 'unknown' : i === 2 ? 'accepted' : 'draft',
        providerMessageId: i === 2 ? 'msg-accepted-2' : undefined,
        resultError: i === 1 ? 'timeout checking receipt' : undefined,
        createdAt: ts,
      });
    }

    const page1 = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?page=1&pageSize=20'));
    expect(page1.status).toBe(200);
    const data1 = await page1.json();
    expect(data1.total).toBe(65);
    expect(data1.pageCount).toBe(4);
    expect(data1.letters).toHaveLength(20);
    expect('snapshot' in data1.letters[0]).toBe(false);
    expect(data1.counts).toMatchObject({
      all: 65,
      needsReview: 1,
      workerPending: 28,
      manualPending: 35,
      accepted: 1,
    });

    const page4 = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?page=4&pageSize=20'));
    const data4 = await page4.json();
    expect(data4.letters).toHaveLength(5);

    const badView = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?view=invalid_view'));
    expect(badView.status).toBe(400);
  });

  it('filters by worker queue, search query (email/supplier/catalog/inquiryId), date range, and single-record detail route', async () => {
    insertLetter({
      id: 'ltr-worker-a',
      businessReference: 'INQ-2031-888',
      recipientEmail: 'sales@alpha.example',
      contactCompany: 'Alpha Bio Supply',
      origin: 'worker',
      status: 'draft',
      inquiryId: 'INQ-2031-888',
      brand: 'TargetBrand',
      catalogNumber: 'TB-999',
      createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    });
    insertLetter({
      id: 'ltr-old-manual',
      businessReference: 'INQ-OLD-001',
      recipientEmail: 'sales@beta.example',
      contactCompany: 'Beta Corp',
      origin: 'manual',
      status: 'accepted',
      providerMessageId: 'pm-old-1',
      createdAt: new Date(Date.now() - 45 * 86_400_000).toISOString(),
    });

    const workerRes = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?view=worker_pending'));
    const workerData = await workerRes.json();
    expect(workerData.total).toBe(1);
    expect(workerData.letters[0].id).toBe('ltr-worker-a');

    const qRes = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?q=TB-999&range=7d'));
    const qData = await qRes.json();
    expect(qData.total).toBe(1);
    expect(qData.letters[0].contactCompany).toBe('Alpha Bio Supply');

    const inqRes = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?inquiryId=INQ-2031-888'));
    expect((await inqRes.json()).total).toBe(1);

    const detailOk = await letterByIdGet(
      new NextRequest('http://localhost/api/admin/business-letters/ltr-worker-a'),
      { params: Promise.resolve({ id: 'ltr-worker-a' }) },
    );
    expect(detailOk.status).toBe(200);
    const detailBody = await detailOk.json();
    expect(detailBody.letter.snapshot).toContain('HTML body for ltr-worker-a');

    const detailMissing = await letterByIdGet(
      new NextRequest('http://localhost/api/admin/business-letters/no-such-id'),
      { params: Promise.resolve({ id: 'no-such-id' }) },
    );
    expect(detailMissing.status).toBe(404);
  });

  it('automatically marks superseded drafts hidden by default and supports cancelling unapproved drafts cleanly', async () => {
    insertLetter({
      id: 'ltr-draft-v1',
      businessReference: 'INQ-DUP',
      recipientEmail: 'Quote@Vendor.Example',
      status: 'draft',
      origin: 'manual',
      createdAt: '2031-04-01T01:00:00.000Z',
    });
    insertLetter({
      id: 'ltr-draft-v2',
      businessReference: 'INQ-DUP',
      recipientEmail: 'quote@vendor.example',
      status: 'draft',
      origin: 'manual',
      createdAt: '2031-04-01T02:00:00.000Z',
    });
    insertLetter({
      id: 'ltr-sent-keep',
      businessReference: 'INQ-SENT',
      recipientEmail: 'keep@vendor.example',
      status: 'accepted',
      origin: 'worker',
      providerMessageId: 'pm-sent-1',
      createdAt: '2031-04-01T03:00:00.000Z',
    });

    const defaultRes = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters'));
    const defaultBody = await defaultRes.json();
    expect(defaultBody.total).toBe(2);
    expect(defaultBody.letters.map((l: { id: string }) => l.id)).toEqual(['ltr-sent-keep', 'ltr-draft-v2']);
    expect(defaultBody.counts.superseded).toBe(1);

    const withSupersededRes = await lettersGet(new NextRequest('http://localhost/api/admin/business-letters?includeSuperseded=1'));
    const withSuperseded = await withSupersededRes.json();
    expect(withSuperseded.total).toBe(3);
    expect(withSuperseded.letters.find((l: { id: string }) => l.id === 'ltr-draft-v1')?.isSuperseded).toBe(true);

    const cancelOk = await lettersPost(new NextRequest('http://localhost/api/admin/business-letters', {
      method: 'POST',
      body: JSON.stringify({ action: 'cancel', id: 'ltr-draft-v2', reason: '重新起草了更完整版本' }),
    }));
    expect(cancelOk.status).toBe(200);
    expect((await cancelOk.json()).letter.status).toBe('cancelled');

    const audit = await prisma.auditLog.findFirst({ where: { targetId: 'ltr-draft-v2', action: 'business_letter.draft_cancelled' } });
    expect(audit?.reason).toBe('重新起草了更完整版本');

    const cancelAccepted = await lettersPost(new NextRequest('http://localhost/api/admin/business-letters', {
      method: 'POST',
      body: JSON.stringify({ action: 'cancel', id: 'ltr-sent-keep' }),
    }));
    expect(cancelAccepted.status).toBe(409);
  });
});
