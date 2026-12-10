import { NextRequest, NextResponse } from 'next/server';
import { loadHarnessToolsConfig } from '@/lib/harness-tools/auth';
import {
  monitorAudience, signSupervisorGrant, supervisorGrantPublicKey, SUPERVISOR_MONITOR_URL,
  SUPERVISOR_PAIRING_CHALLENGE, SUPERVISOR_STAGING_ORIGIN,
} from '@/lib/harness-tools/supervisor-grant';
import { prisma } from '@/lib/prisma';
import { getAdminPermissions, requireAdmin } from '@/lib/session';

const noStore = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const formHeaders = {
  ...noStore, 'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
};
const safeClientId = /^[A-Za-z0-9._-]{1,128}$/;
const grantDurationMs = 10 * 60 * 1000;

async function authorizedPair(clientId: string | null, challenge: string | null) {
  const actor = await requireAdmin('inquiries.read');
  if (actor instanceof NextResponse) return actor;
  if (!clientId || !safeClientId.test(clientId) || !challenge || !SUPERVISOR_PAIRING_CHALLENGE.test(challenge)) {
    return NextResponse.json({ error: 'INVALID_SUPERVISOR_PAIR' }, { status: 400, headers: noStore });
  }
  const policy = loadHarnessToolsConfig();
  const peer = policy?.clients.find((client) => client.clientId === clientId);
  const expiresAt = peer?.expiresAt ? Date.parse(peer.expiresAt) : 0;
  if (!policy?.enabled || policy.environment !== 'staging' || !peer || peer.revoked || expiresAt <= Date.now()
    || !peer.scopes.includes('inquiry.supervisor.read') || !peer.supervisorInquiryId || !peer.supervisorActorId) {
    return NextResponse.json({ error: 'SUPERVISOR_PAIR_UNAVAILABLE' }, { status: 403, headers: noStore });
  }
  if (actor.id !== peer.supervisorActorId || !(await getAdminPermissions(actor)).includes('admin.access')) {
    return NextResponse.json({ error: 'SUPERVISOR_ACTOR_FORBIDDEN' }, { status: 403, headers: noStore });
  }
  if (!await prisma.inquiry.findUnique({ where: { id: peer.supervisorInquiryId }, select: { id: true } })) {
    return NextResponse.json({ error: 'SUPERVISOR_INQUIRY_UNAVAILABLE' }, { status: 404, headers: noStore });
  }
  return { actorId: actor.id, inquiryId: peer.supervisorInquiryId, clientId, challenge, expiresAt };
}

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams;
  const audience = monitorAudience(search.get('returnOrigin'), SUPERVISOR_MONITOR_URL);
  if (!audience || search.getAll('returnOrigin').length > 1) {
    return NextResponse.json({ error: 'INVALID_RETURN_ORIGIN' }, { status: 400, headers: noStore });
  }
  const pair = await authorizedPair(search.get('clientId'), search.get('challenge'));
  if (pair instanceof NextResponse) return pair;
  if (search.get('format') === 'key') {
    return NextResponse.json({ key: supervisorGrantPublicKey() }, { headers: noStore });
  }
  return new NextResponse(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>绑定主管询价会话</title>
<main><h1>绑定主管询价会话</h1><p>仅授权当前 Monitor 会话查看询价 ${pair.inquiryId}。</p>
<form method="post" action="/api/admin/harness/supervisor-grant">
<input type="hidden" name="clientId" value="${pair.clientId}">
<input type="hidden" name="challenge" value="${pair.challenge}">
<input type="hidden" name="returnOrigin" value="${audience}">
<button type="submit">确认绑定</button></form></main></html>`, {
    headers: { ...formHeaders, 'Referrer-Policy': 'same-origin' },
  });
}

export async function POST(request: NextRequest) {
  const size = Number(request.headers.get('content-length'));
  if (request.headers.get('origin') !== SUPERVISOR_STAGING_ORIGIN
    || !request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')
    || !Number.isSafeInteger(size) || size < 1 || size > 1024) {
    return NextResponse.json({ error: 'INVALID_SUPERVISOR_REQUEST' }, { status: 403, headers: noStore });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 1024) return NextResponse.json({ error: 'INVALID_SUPERVISOR_REQUEST' }, { status: 400, headers: noStore });
  const body = new URLSearchParams(raw);
  const audience = monitorAudience(body.get('returnOrigin'), SUPERVISOR_MONITOR_URL);
  if (!audience || body.getAll('returnOrigin').length > 1) {
    return NextResponse.json({ error: 'INVALID_RETURN_ORIGIN' }, { status: 400, headers: noStore });
  }
  const pair = await authorizedPair(body.get('clientId'), body.get('challenge'));
  if (pair instanceof NextResponse) return pair;
  const grant = signSupervisorGrant({ ...pair, expiresAt: Math.min(pair.expiresAt, Date.now() + grantDurationMs) }, audience);
  const returnUrl = audience + '#supervisorGrant=' + grant;
  return new NextResponse(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>返回 Monitor</title>
<main><h1>网站身份已核实</h1><p><a rel="noreferrer" href="${returnUrl}">返回 Monitor</a></p></main></html>`,
    { headers: formHeaders });
}
