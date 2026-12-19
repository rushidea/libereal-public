import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { listAllLegalDocumentsAdmin } from '@/lib/legal-documents';
import { requireAdmin } from '@/lib/session';

export async function GET() {
  const session = await requireAdmin('content.read');
  if (session instanceof NextResponse) return session;

  try {
    const documents = await listAllLegalDocumentsAdmin();
    return NextResponse.json({ documents });
  } catch (error) {
    console.error('[admin/legal-documents] failed to list documents', error);
    return NextResponse.json(
      { error: '文书数据加载失败，请确认数据库迁移已执行并重试。' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = await requireAdmin('content.write');
  if (session instanceof NextResponse) return session;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式不正确' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: '请求体必须为 JSON 对象' }, { status: 400 });
  }

  const patch = rawBody as Record<string, unknown>;
  const id = typeof patch.id === 'string' ? patch.id.trim() : '';

  if (!id || id.length > 128) {
    return NextResponse.json({ error: '缺少有效文书 id' }, { status: 400 });
  }

  const allowed: Record<string, boolean | number | string | null> = {};
  if (typeof patch.published === 'boolean') allowed.published = patch.published;
  if (typeof patch.requireRegister === 'boolean') allowed.requireRegister = patch.requireRegister;
  if (typeof patch.requireCheckout === 'boolean') allowed.requireCheckout = patch.requireCheckout;
  if (typeof patch.showOnLegalPage === 'boolean') allowed.showOnLegalPage = patch.showOnLegalPage;
  if (typeof patch.showOnOpenPlatform === 'boolean') allowed.showOnOpenPlatform = patch.showOnOpenPlatform;
  if ('sortOrder' in patch && patch.sortOrder !== undefined) {
    if (typeof patch.sortOrder !== 'number' || !Number.isInteger(patch.sortOrder) || patch.sortOrder < -1000 || patch.sortOrder > 10000) {
      return NextResponse.json({ error: 'sortOrder 必须为 -1000 到 10000 之间的整数' }, { status: 400 });
    }
    allowed.sortOrder = patch.sortOrder;
  }
  if ('description' in patch && patch.description !== undefined) {
    if (patch.description !== null && typeof patch.description !== 'string') {
      return NextResponse.json({ error: 'description 必须为字符串或 null' }, { status: 400 });
    }
    if (typeof patch.description === 'string') {
      const trimmed = patch.description.trim();
      if (trimmed.length > 1000) {
        return NextResponse.json({ error: '文书说明不能超过 1000 字符' }, { status: 400 });
      }
      allowed.description = trimmed || null;
    } else {
      allowed.description = null;
    }
  }

  if (Object.keys(allowed).length === 0) {
    return NextResponse.json({ error: '无有效更新字段' }, { status: 400 });
  }

  try {
    const existing = await prisma.legalDocument.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: '文书不存在' }, { status: 404 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.legalDocument.update({
        where: { id },
        data: allowed,
      });
      await writeAuditLog(
        {
          actorId: session.id,
          actorEmail: session.email,
          action: 'legal_document.update',
          resource: 'content',
          targetType: 'LegalDocument',
          targetId: id,
          before: {
            published: existing.published,
            requireRegister: existing.requireRegister,
            requireCheckout: existing.requireCheckout,
            showOnLegalPage: existing.showOnLegalPage,
            showOnOpenPlatform: existing.showOnOpenPlatform,
            sortOrder: existing.sortOrder,
          },
          after: allowed,
        },
        tx,
      );
      return next;
    });
    return NextResponse.json({ document: updated });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2025') {
      return NextResponse.json({ error: '文书不存在' }, { status: 404 });
    }
    console.error('[admin/legal-documents] failed to update document', error);
    return NextResponse.json({ error: '文书保存失败，请确认数据库迁移已执行并重试。' }, { status: 500 });
  }
}
