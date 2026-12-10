import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveIsFormalMember } from '@/lib/product-display';
import { queryUnifiedPromotionHub } from '@/lib/unified-promotion-hub';
import { findPromotionHub } from '@/lib/unified-promotion-hub-registry';
import { readHubListParams } from '@/lib/unified-promotion-hub-types';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const hub = findPromotionHub(search.get('hub'));
  if (!hub) return NextResponse.json({ error: '活动专区不存在' }, { status: 404, headers });
  const params = readHubListParams(search);
  const now = new Date();
  const isFormalMember = await resolveIsFormalMember();
  const data = await prisma.$transaction((client) => queryUnifiedPromotionHub(client, hub, params, isFormalMember, now));
  return NextResponse.json(data, { headers });
}
