import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveIsFormalMember } from '@/lib/product-display';
import { getUnifiedPromotionHubDetail } from '@/lib/unified-promotion-hub';
import { findPromotionHub } from '@/lib/unified-promotion-hub-registry';
import { readHubDetailParams } from '@/lib/unified-promotion-hub-types';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const search = new URL(request.url).searchParams;
  const hub = findPromotionHub(search.get('hub'));
  const { id } = await params;
  if (!hub || !id || id.length > 128) return NextResponse.json({ error: '活动不存在' }, { status: 404, headers });
  const now = new Date();
  const isFormalMember = await resolveIsFormalMember();
  const data = await prisma.$transaction((client) => getUnifiedPromotionHubDetail(client, hub, id, readHubDetailParams(search), isFormalMember, now));
  if (!data) return NextResponse.json({ error: '活动不存在' }, { status: 404, headers });
  return NextResponse.json(data, { headers });
}
