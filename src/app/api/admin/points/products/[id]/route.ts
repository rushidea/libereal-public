import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { extractAdminStepUpToken, readAdminPointsMutation, requireAdminPointsMutation } from '@/lib/admin-points-step-up';
import type { Prisma } from '@prisma/client';

import { parseAndValidateProductMetadata, parseProductInteger, VALID_CATEGORIES } from '../product-fields';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const mutation = await readAdminPointsMutation(req);
    if (mutation instanceof NextResponse) return mutation;
    const { body } = mutation;
    const { name, description, category, imageUrl, pointsCost, stock, isActive, metadata } = body;

    const existing = await prisma.pointsProduct.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: '商品不存在' }, { status: 404 });
    }

    const updateData: Prisma.PointsProductUpdateInput = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim() === '') {
        return NextResponse.json({ error: '商品名称不能为空' }, { status: 400 });
      }
      updateData.name = name.trim();
    }
    if (description !== undefined) updateData.description = typeof description === 'string' ? description || null : null;
    if (category !== undefined) {
      if (typeof category !== 'string' || !VALID_CATEGORIES.includes(category)) {
        return NextResponse.json({ error: `无效的分类：${category}` }, { status: 400 });
      }
      updateData.category = category;
    }
    if (imageUrl !== undefined) updateData.imageUrl = typeof imageUrl === 'string' ? imageUrl || null : null;
    if (pointsCost !== undefined) {
      const cost = parseProductInteger(pointsCost);
      if (isNaN(cost) || cost <= 0) {
        return NextResponse.json({ error: '积分价格必须为正整数' }, { status: 400 });
      }
      updateData.pointsCost = cost;
    }
    if (stock !== undefined) {
      const stockVal = parseProductInteger(stock);
      if (isNaN(stockVal) || stockVal < -1) {
        return NextResponse.json({ error: '库存必须 >= -1' }, { status: 400 });
      }
      updateData.stock = stockVal;
    }
    if (isActive !== undefined) updateData.isActive = !!isActive;
    if (metadata !== undefined) {
      const parsedMetadata = parseAndValidateProductMetadata(metadata);
      if (!parsedMetadata.ok) {
        return NextResponse.json({ error: parsedMetadata.error }, { status: 400 });
      }
      updateData.metadata = parsedMetadata.serialized;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: '没有要更新的字段' }, { status: 400 });
    }

    await prisma.pointsProduct.update({ where: { id }, data: updateData });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[admin/points/products PATCH]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await requireAdminPointsMutation(extractAdminStepUpToken(req));
  if (user instanceof NextResponse) return user;

  try {
    const existing = await prisma.pointsProduct.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!existing) {
      return NextResponse.json({ error: '商品不存在' }, { status: 404 });
    }

    const pendingCount = await prisma.pointsRedemption.count({
      where: { productId: id, status: { in: ['pending', 'processing', 'shipped'] } },
    });
    if (pendingCount > 0) {
      return NextResponse.json({ error: '该商品有未完成的兑换记录，无法删除（可改为下架）' }, { status: 400 });
    }

    await prisma.pointsProduct.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2003') {
      return NextResponse.json({ error: '该礼遇有关联兑换记录，无法删除（可改为下架）' }, { status: 409 });
    }
    console.error('[admin/points/products DELETE]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
