import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { writeAuditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';

const VALID_STATUSES = new Set(['pending', 'approved', 'rejected', 'draft', 'all']);
const VALID_TYPES = new Set(['protocol', 'buffer']);
const VALID_ACTIONS = new Set(['approve', 'reject', 'revoke']);

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

function safeParseContent(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function GET(request: NextRequest) {
  const admin = await requireAdmin('content.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status')?.trim() || '';
    const typeParam = searchParams.get('type')?.trim() || '';
    const query = searchParams.get('q')?.trim().slice(0, 100) || '';
    const page = clampInt(searchParams.get('page'), 1, 1, 10_000);
    const pageSize = clampInt(searchParams.get('pageSize'), 20, 1, 100);

    if (statusParam && !VALID_STATUSES.has(statusParam)) {
      return NextResponse.json({ error: 'Invalid status filter' }, { status: 400 });
    }
    if (typeParam && typeParam !== 'all' && !VALID_TYPES.has(typeParam)) {
      return NextResponse.json({ error: 'Invalid type filter' }, { status: 400 });
    }

    const where: Prisma.UserCreatedRecipeWhereInput = {};
    if (statusParam && statusParam !== 'all') where.status = statusParam;
    if (typeParam && typeParam !== 'all') where.type = typeParam;
    if (query) {
      where.OR = [
        { name: { contains: query } },
        { description: { contains: query } },
        { user: { is: { email: { contains: query } } } },
        { user: { is: { name: { contains: query } } } },
      ];
    }

    const [total, recipes] = await Promise.all([
      prisma.userCreatedRecipe.count({ where }),
      prisma.userCreatedRecipe.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { user: { select: { name: true, email: true } } },
      }),
    ]);

    return NextResponse.json({
      recipes: recipes.map((r) => ({
        id: r.id,
        userId: r.userId,
        type: r.type,
        name: r.name,
        description: r.description,
        status: r.status,
        rejectionReason: r.rejectionReason,
        submittedAt: r.submittedAt,
        reviewedAt: r.reviewedAt,
        reviewerId: r.reviewerId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        content: safeParseContent(r.content),
        userName: r.user?.name ?? null,
        userEmail: r.user?.email ?? '',
      })),
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    console.error('[GET /api/admin/community] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdmin('content.write');
  if (admin instanceof NextResponse) return admin;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: '请求内容格式不正确' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: '请求体必须为 JSON 对象' }, { status: 400 });
  }

  try {
    const body = rawBody as Record<string, unknown>;
    const recipeId = typeof body.recipeId === 'string' ? body.recipeId.trim() : '';
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const rejectionReasonRaw = typeof body.rejectionReason === 'string' ? body.rejectionReason.trim() : '';

    if (!recipeId || recipeId.length > 128 || !VALID_ACTIONS.has(action)) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (rejectionReasonRaw.length > 500) {
      return NextResponse.json({ error: '拒绝原因不能超过 500 字符' }, { status: 400 });
    }

    const recipe = await prisma.userCreatedRecipe.findUnique({ where: { id: recipeId } });
    if (!recipe) {
      return NextResponse.json({ error: 'Recipe not found' }, { status: 404 });
    }

    if ((action === 'approve' || action === 'reject') && recipe.status !== 'pending') {
      return NextResponse.json({ error: 'Only pending recipes can be moderated' }, { status: 400 });
    }
    if (action === 'revoke' && recipe.status !== 'approved') {
      return NextResponse.json({ error: 'Only approved recipes can be revoked' }, { status: 400 });
    }
    if (action === 'reject' && !rejectionReasonRaw) {
      return NextResponse.json({ error: 'Rejection reason required' }, { status: 400 });
    }

    const now = new Date();
    const newStatus = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'draft';
    const reviewedAt = action === 'revoke' ? null : now;
    const reason = action === 'reject' ? rejectionReasonRaw : null;

    const author = await prisma.user.findUnique({
      where: { id: recipe.userId },
      select: { email: true },
    });

    await prisma.$transaction(async (tx) => {
      await tx.userCreatedRecipe.update({
        where: { id: recipeId },
        data: {
          status: newStatus,
          rejectionReason: reason,
          reviewedAt,
          reviewerId: admin.id,
        },
      });

      if (author) {
        const notifTitle =
          action === 'approve'
            ? '配方审核通过'
            : action === 'reject'
              ? '配方审核未通过'
              : '配方收录被撤销';
        const notifContent =
          action === 'approve'
            ? `您的配方"${recipe.name}"已审核通过，现已公开显示。感谢您的贡献！`
            : action === 'reject'
              ? `您的配方"${recipe.name}"未通过审核。原因：${reason}`
              : `您的配方"${recipe.name}"已被撤销公开显示资格。如有疑问请联系管理员。`;
        await tx.notification.create({
          data: {
            userId: recipe.userId,
            email: author.email,
            role: 'customer',
            type: 'system',
            title: notifTitle,
            content: notifContent,
          },
        });
      }

      await writeAuditLog(
        {
          actorId: admin.id,
          actorEmail: admin.email,
          action: `community.${action}`,
          resource: 'content',
          targetType: 'UserCreatedRecipe',
          targetId: recipeId,
          before: { status: recipe.status },
          after: { status: newStatus, rejectionReason: reason },
          reason,
        },
        tx,
      );
    });

    return NextResponse.json({ message: `Recipe ${action}d successfully`, status: newStatus });
  } catch (error) {
    console.error('[POST /api/admin/community] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
