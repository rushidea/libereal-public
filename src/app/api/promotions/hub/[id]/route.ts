import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveIsFormalMember } from '@/lib/product-display';
import { getPromotionHubCartBindings, getUnifiedPromotionHubDetail } from '@/lib/unified-promotion-hub';
import { findPromotionHub } from '@/lib/unified-promotion-hub-registry';
import { readHubCartIdentities, readHubDetailParams } from '@/lib/unified-promotion-hub-types';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };
const MAX_CART_BINDING_BYTES = 54000;

async function readCartBindingsBody(request: Request) {
  if (Number(request.headers.get('content-length')) > MAX_CART_BINDING_BYTES || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > MAX_CART_BINDING_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return readHubCartIdentities(JSON.parse(text + decoder.decode()));
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
    reader.releaseLock();
  }
}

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

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const hub = findPromotionHub(new URL(request.url).searchParams.get('hub'));
  const { id } = await params;
  if (!hub || !id || id.length > 128) return NextResponse.json({ error: '活动不存在' }, { status: 404, headers });
  const identities = await readCartBindingsBody(request);
  if (!identities) return NextResponse.json({ error: '购物车商品列表无效' }, { status: 400, headers });
  const now = new Date();
  const bindings = await prisma.$transaction((client) => getPromotionHubCartBindings(client, hub, id, identities, now));
  if (!bindings) return NextResponse.json({ error: '活动不存在' }, { status: 404, headers });
  return NextResponse.json({ bindings }, { headers });
}
