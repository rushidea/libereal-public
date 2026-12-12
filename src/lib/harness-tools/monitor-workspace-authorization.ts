import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminPermissions } from '@/lib/admin-user-permissions';
import { prisma } from '@/lib/prisma';
import { getPublicSiteOrigin } from '@/lib/site-url';
import {
  authorizeMonitorMachine, findUntrustedAuthField, isMonitorId, isMonitorRegion, loadHarnessToolsConfig, sha256Hex,
  type BrainV2Scope, type BrainWriteScope, type HarnessClientConfig, type MonitorRegion, type MonitorScope,
} from './auth';
import { LOCALHOST_MONITOR_URL, monitorAudience, SUPERVISOR_PAIRING_CHALLENGE, SUPERVISOR_STAGING_ORIGIN } from './supervisor-grant';
import { aggregateResources, allowedWorkspaceResources, verifiedWorkspacePayload, WORKSPACE_TTL_MS } from './workspace-snapshot';

export const monitorHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
export class MonitorFailure extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
export function monitorFail(status: number, code: string): never { throw new MonitorFailure(status, code); }
export function monitorError(error: unknown) {
  const known = error instanceof MonitorFailure;
  return NextResponse.json({ error: known ? error.code : 'monitor_authority_unavailable' },
    { status: known ? error.status : 503, headers: monitorHeaders });
}
export function objectFields(value: unknown, required: readonly string[], optional: readonly string[] = []): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return required.every(key => Object.hasOwn(value, key)) && keys.every(key => required.includes(key) || optional.includes(key));
}
export function strictParams(params: URLSearchParams, required: readonly string[], optional: readonly string[] = []) {
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length || required.some(key => !params.has(key))
    || keys.some(key => !required.includes(key) && !optional.includes(key))) monitorFail(400, 'invalid_monitor_parameters');
}
export function stagingRequest(request: NextRequest) {
  const stagingHost = new URL(SUPERVISOR_STAGING_ORIGIN).host;
  const host = request.headers.get('host');
  // Next can build an internal URL behind the staging proxy. Only the ordinary Host identifies that ingress.
  const matchesHost = host !== null ? host === stagingHost : request.nextUrl.origin === SUPERVISOR_STAGING_ORIGIN
    && !request.headers.has('forwarded') && !request.headers.has('x-forwarded-host');
  if (getPublicSiteOrigin(SUPERVISOR_STAGING_ORIGIN) !== SUPERVISOR_STAGING_ORIGIN || !matchesHost) {
    monitorFail(403, 'monitor_site_forbidden');
  }
}
export function pairParameters(params: URLSearchParams) {
  const clientId = params.get('clientId'), challenge = params.get('challenge'), region = params.get('region');
  const audience = monitorAudience(params.get('returnOrigin'), LOCALHOST_MONITOR_URL);
  if (!isMonitorId(clientId) || clientId.length > 128 || !challenge || !SUPERVISOR_PAIRING_CHALLENGE.test(challenge)
    || !isMonitorRegion(region) || !audience) monitorFail(400, 'invalid_monitor_pair');
  return { clientId, challenge, region, audience };
}
export async function boundedText(request: NextRequest, limit: number, { preserveBom = false } = {}) {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) monitorFail(413, 'monitor_request_too_large');
  const reader = request.body?.getReader();
  if (!reader) monitorFail(400, 'invalid_monitor_request');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); monitorFail(413, 'monitor_request_too_large'); }
      chunks.push(value);
    }
    if (declared !== null && Number(declared) !== size) monitorFail(400, 'invalid_monitor_request');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: preserveBom }).decode(Buffer.concat(chunks));
  } catch (error) {
    if (error instanceof MonitorFailure) throw error;
    return monitorFail(400, 'invalid_monitor_request');
  } finally { reader.releaseLock(); }
}
export async function monitorForm(request: NextRequest) {
  stagingRequest(request);
  if (request.headers.get('origin') !== SUPERVISOR_STAGING_ORIGIN
    || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded'
    || request.nextUrl.search) monitorFail(403, 'invalid_monitor_origin');
  return new URLSearchParams(await boundedText(request, 2048));
}
export function monitorPage(title: string, content: string, confirmation = false) {
  return new NextResponse('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' + title + '</title><main><h1>' + title
    + '</h1>' + content + '</main></html>', { headers: { ...monitorHeaders, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...(confirmation ? { 'Referrer-Policy': 'same-origin' } : {}) } });
}
export function hiddenFields(fields: Record<string, string | undefined>) {
  // Only validated identifiers, enum values, challenges and fixed origins may reach this renderer.
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return Object.entries(fields).flatMap(([key, value]) => typeof value === 'string'
    ? ['<input type="hidden" name="' + escape(key) + '" value="' + escape(value) + '">'] : []).join('');
}

export function monitorPeer(clientId: string, scope: MonitorScope, region: MonitorRegion) {
  const config = loadHarnessToolsConfig();
  if (!config?.enabled || config.environment !== 'staging') monitorFail(503, 'monitor_authority_unavailable');
  const peer = config.clients.find(client => client.clientId === clientId);
  if (!peer || peer.revoked || !peer.expiresAt || Date.parse(peer.expiresAt) <= Date.now() || !peer.scopes.includes(scope)
    || !peer.supervisorActorId || !peer.allowedRegions?.includes(region)) monitorFail(403, 'monitor_client_forbidden');
  return { peer, globalInquiryIds: config.pilotInquiryIds };
}
export function machineIdentity(request: NextRequest, scope: MonitorScope | 'harness.brain.read' | BrainWriteScope | BrainV2Scope, extraHeaders: readonly string[] = []) {
  stagingRequest(request);
  const allowed = ['x-libereal-harness-token', 'x-libereal-harness-client-id', 'x-libereal-harness-env', ...extraHeaders];
  for (const name of request.headers.keys()) {
    if ((name.startsWith('x-libereal-harness-') && !allowed.includes(name)) || /^x-(?:admin|actor|session|jwt|role|permission|mfa|approved)(?:-|$)/.test(name)) {
      monitorFail(403, 'monitor_machine_only');
    }
  }
  const result = authorizeMonitorMachine(request, scope);
  if (!result.ok) monitorFail(result.response.status, result.response.status === 503 ? 'monitor_authority_unavailable' : 'monitor_machine_rejected');
  return { ...result.client, globalInquiryIds: result.pilotInquiryIds };
}

export async function currentWebsiteAuthority(actorId: string, sessionId: string) {
  const row = await prisma.userSession.findFirst({
    where: { userId: actorId, sessionId },
    select: { revokedAt: true, expiresAt: true, deviceId: true, device: { select: { userId: true, revokedAt: true } },
      user: { select: { id: true, email: true, role: true, isBlacklisted: true, approvalStatus: true } } },
  });
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt.getTime() <= Date.now()) || row.device?.revokedAt
    || (row.deviceId && row.device?.userId !== actorId)) monitorFail(401, 'monitor_website_session_inactive');
  if (row.user.id !== actorId || row.user.role !== 'admin' || row.user.isBlacklisted || row.user.approvalStatus !== 'approved') {
    monitorFail(403, 'monitor_actor_forbidden');
  }
  const permissions = await getAdminPermissions(row.user);
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) monitorFail(401, 'monitor_website_session_inactive');
  if (!permissions.includes('admin.access')) monitorFail(403, 'monitor_actor_forbidden');
  const permissionVersion = sha256Hex(JSON.stringify([actorId, row.user.role, [...permissions].sort()]));
  return { actorId, sessionId, sessionExpiresAt: row.expiresAt?.getTime() ?? Infinity, permissions, permissionVersion };
}
export type WebsiteAuthority = Awaited<ReturnType<typeof currentWebsiteAuthority>>;

function siteSecret() { return process.env.AUTH_SECRET?.trim() || monitorFail(503, 'monitor_authority_unavailable'); }

export async function browserAuthority(request: NextRequest) {
  const names = ['__Secure-authjs.session-token', 'authjs.session-token'].filter(name =>
    request.cookies.getAll().some(cookie => cookie.name === name || cookie.name.startsWith(name + '.')));
  if (names.length !== 1) monitorFail(401, 'monitor_website_session_inactive');
  if (request.headers.has('authorization')) monitorFail(403, 'monitor_browser_session_required');
  // Decode the website's signed/encrypted session cookie once, without invoking a NextAuth callback.
  const token = await getToken({ req: request, cookieName: names[0], salt: names[0], secret: siteSecret() });
  if (!token || typeof token.id !== 'string' || typeof token.sessionId !== 'string' || !token.sessionId
    || typeof token.exp !== 'number' || token.exp * 1000 <= Date.now()) monitorFail(401, 'monitor_website_session_inactive');
  const auth = await currentWebsiteAuthority(token.id, token.sessionId);
  return { ...auth, sessionExpiresAt: Math.min(auth.sessionExpiresAt, token.exp * 1000) };
}
export function requireMonitorActor(auth: WebsiteAuthority, peer: HarnessClientConfig) {
  if (auth.actorId !== peer.supervisorActorId) monitorFail(403, 'monitor_actor_forbidden');
}
type SessionPurpose = 'workspace_assistant_read' | 'monitor_business_context_read';
function sessionKey(purpose: SessionPurpose) {
  return createHmac('sha256', siteSecret()).update('libereal/staging/monitor-session-ref/v2/' + purpose).digest();
}
export function sealSession(auth: WebsiteAuthority, purpose: SessionPurpose, bindingId: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sessionKey(purpose), iv);
  cipher.setAAD(Buffer.from(JSON.stringify([purpose, bindingId, auth.actorId])));
  const encrypted = Buffer.concat([cipher.update(auth.sessionId, 'utf8'), cipher.final()]);
  return 'sref_' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
export function openSession(ref: unknown, purpose: SessionPurpose, bindingId: string, actorId: string) {
  if (typeof ref !== 'string' || !/^sref_[A-Za-z0-9_-]{39,1024}$/.test(ref)) monitorFail(403, 'monitor_proof_rejected');
  const bytes = Buffer.from(ref.slice(5), 'base64url');
  if (bytes.toString('base64url') !== ref.slice(5) || bytes.length <= 28) monitorFail(403, 'monitor_proof_rejected');
  const key = sessionKey(purpose);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(JSON.stringify([purpose, bindingId, actorId])));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  } catch { return monitorFail(403, 'monitor_proof_rejected'); }
}
export function validLifetime(issued: unknown, expires: unknown, maximum: number) {
  return typeof issued === 'number' && Number.isSafeInteger(issued) && typeof expires === 'number' && Number.isSafeInteger(expires)
    && issued <= Date.now() && expires > Date.now() && expires > issued && expires - issued <= maximum;
}

// All route modules in this website process share this bounded pilot registry. Unrecognized tickets
// (including those issued before a process restart) fail closed. Concurrent workers require shared atomic storage.
type PilotTicket = { expiresAt: number; consumed: boolean; confirmation?: string };
type PilotProcess = typeof globalThis & { __liberealMonitorTicketsV2?: Map<string, PilotTicket> };
const runtime = globalThis as PilotProcess;
const tickets = runtime.__liberealMonitorTicketsV2 ??= new Map<string, PilotTicket>();
function pruneTickets() {
  const now = Date.now();
  for (const [key, ticket] of tickets) if (ticket.expiresAt <= now) tickets.delete(key);
}
export function confirmMonitorPair(challenge: string, auth: WebsiteAuthority, selection: readonly string[], create: boolean) {
  pruneTickets();
  const key = 'pair:' + challenge;
  const confirmation = createHmac('sha256', siteSecret()).update(JSON.stringify([auth.actorId, auth.sessionId, ...selection])).digest('hex');
  const existing = tickets.get(key);
  if (existing?.consumed) monitorFail(409, 'monitor_challenge_replayed');
  if (existing && existing.confirmation !== confirmation) monitorFail(403, 'monitor_confirmation_changed');
  if (!existing) {
    if (!create) monitorFail(403, 'monitor_confirmation_required');
    if (tickets.size + 1 > 4096) monitorFail(503, 'monitor_authority_unavailable');
    tickets.set(key, { expiresAt: Math.min(Date.now() + 600000, auth.sessionExpiresAt), consumed: false, confirmation });
  }
}
export function issueMonitorTicket(id: string, challenge: string, expiresAt: number) {
  pruneTickets();
  if (expiresAt <= Date.now()) monitorFail(403, 'monitor_proof_expired');
  const pair = tickets.get('pair:' + challenge);
  if (!pair) monitorFail(403, 'monitor_confirmation_required');
  if (pair.consumed || tickets.has(id)) monitorFail(409, 'monitor_challenge_replayed');
  if (tickets.size + 1 > 4096) monitorFail(503, 'monitor_authority_unavailable');
  pair.consumed = true;
  pair.expiresAt = Date.now() + 600000;
  tickets.set(id, { expiresAt, consumed: false });
}
export function requireMonitorTicket(id: string) {
  const ticket = tickets.get(id);
  if (!ticket) monitorFail(503, 'monitor_authority_unavailable');
  if (ticket.expiresAt <= Date.now()) monitorFail(403, 'monitor_proof_expired');
  return ticket;
}
export function consumeMonitorTicket(id: string) {
  const ticket = requireMonitorTicket(id);
  if (ticket.consumed) monitorFail(409, 'monitor_read_replayed');
  ticket.consumed = true;
}
export function newBindingId(prefix: 'snap' | 'grant') { return prefix + '_' + randomUUID(); }

async function checkWorkspaceAuthority(request: NextRequest, readFields: readonly string[] = []) {
  if (request.method !== 'POST') monitorFail(405, 'monitor_method_forbidden');
  const client = machineIdentity(request, 'supervisor.workspace.verify');
  if (request.nextUrl.search || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    monitorFail(400, 'invalid_monitor_request');
  }
  const raw = await boundedText(request, 68000);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { monitorFail(400, 'invalid_monitor_request'); }
  if (findUntrustedAuthField(body) || (body && typeof body === 'object' && Object.keys(body).some(key =>
    ['sessionId', 'sessionRef', 'cookie', 'jwt', 'token', 'permissionVersion', 'allowedResources', 'authorized'].includes(key)))) {
    monitorFail(403, 'workspace_snapshot_rejected');
  }
  if (!objectFields(body, ['snapshotToken'], ['region', ...readFields])) monitorFail(400, 'invalid_monitor_request');
  const w = verifiedWorkspacePayload(body.snapshotToken);
  if (!w || !objectFields(w, ['schemaVersion', 'purpose', 'snapshotId', 'issuer', 'audience', 'environment', 'region', 'clientId',
    'actorId', 'sessionRef', 'permissionVersion', 'challenge', 'allowedResources', 'issuedAt', 'expiresAt', 'resources'])
    || w.schemaVersion !== 2 || w.purpose !== 'workspace_assistant_read' || w.issuer !== SUPERVISOR_STAGING_ORIGIN
    || typeof w.audience !== 'string' || monitorAudience(w.audience, LOCALHOST_MONITOR_URL) !== w.audience
    || w.environment !== 'staging' || !isMonitorId(w.snapshotId) || !isMonitorRegion(w.region) || !isMonitorId(w.actorId)
    || typeof w.challenge !== 'string' || !SUPERVISOR_PAIRING_CHALLENGE.test(w.challenge)
    || (body.region !== undefined && body.region !== w.region) || w.clientId !== client.clientId
    || !validLifetime(w.issuedAt, w.expiresAt, WORKSPACE_TTL_MS)) monitorFail(403, 'workspace_snapshot_rejected');
  const { peer } = monitorPeer(client.clientId, 'supervisor.workspace.verify', w.region);
  if (peer.supervisorActorId !== w.actorId) monitorFail(403, 'workspace_snapshot_rejected');
  const auth = await currentWebsiteAuthority(w.actorId, openSession(w.sessionRef, 'workspace_assistant_read', w.snapshotId, w.actorId));
  const allowed = allowedWorkspaceResources(auth.permissions);
  if (w.permissionVersion !== auth.permissionVersion || JSON.stringify(w.allowedResources) !== JSON.stringify(allowed)) {
    monitorFail(403, 'workspace_snapshot_rejected');
  }
  return { body, allowed, snapshotId: w.snapshotId, actorId: w.actorId, permissionVersion: auth.permissionVersion,
    region: w.region, issuedAt: w.issuedAt, expiresAt: w.expiresAt };
}

type WorkspaceAuthority = Awaited<ReturnType<typeof checkWorkspaceAuthority>>;

function currentWorkspaceMachine(request: NextRequest, { actorId, region, issuedAt, expiresAt }: WorkspaceAuthority) {
  const fresh = machineIdentity(request, 'supervisor.workspace.verify');
  if (fresh.supervisorActorId !== actorId || !fresh.allowedRegions?.includes(region)
    || !validLifetime(issuedAt, expiresAt, WORKSPACE_TTL_MS)) monitorFail(403, 'workspace_snapshot_rejected');
  return fresh;
}

function workspaceAuthorizationResponse({ snapshotId, actorId, permissionVersion, allowed }: WorkspaceAuthority, allowedResources = allowed) {
  return NextResponse.json({ ok: true, authorized: true, snapshotId, actorId, permissionVersion,
    allowedResources, checkedAt: new Date().toISOString() }, { headers: monitorHeaders });
}

export async function authorizeWorkspaceRead(request: NextRequest) {
  const authority = await checkWorkspaceAuthority(request, ['providerId', 'resources']);
  const { body, allowed, snapshotId } = authority;
  let selected = allowed;
  if (body.resources !== undefined) {
    const resources = body.resources;
    if (!Array.isArray(resources) || !resources.length || resources.length > aggregateResources.length
      || !resources.every(key => allowed.includes(key)) || new Set(resources).size !== resources.length) monitorFail(403, 'workspace_scope_forbidden');
    selected = allowed.filter(key => resources.includes(key));
  }
  const fresh = currentWorkspaceMachine(request, authority);
  const providerId = body.providerId;
  if (providerId !== undefined && !isMonitorId(providerId)) monitorFail(403, 'workspace_snapshot_rejected');
  if (fresh.allowedProviderIds && (providerId === undefined || !fresh.allowedProviderIds.includes(providerId))) {
    monitorFail(403, 'workspace_snapshot_rejected');
  }
  consumeMonitorTicket(snapshotId);
  return workspaceAuthorizationResponse(authority, selected);
}

export async function verifyWorkspaceSession(request: NextRequest) {
  const authority = await checkWorkspaceAuthority(request);
  currentWorkspaceMachine(request, authority);
  requireMonitorTicket(authority.snapshotId);
  return workspaceAuthorizationResponse(authority);
}
