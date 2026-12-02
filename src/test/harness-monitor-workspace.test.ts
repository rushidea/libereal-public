// @vitest-environment node
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { encode } from 'next-auth/jwt';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as analyticsGet } from '@/app/api/admin/analytics/route';
import { GET as snapshotGet, POST as snapshotPost } from '@/app/api/admin/harness/workspace-snapshot/route';
import { POST as authorizeRead } from '@/app/api/internal/harness/monitor/workspace/authorize-read/route';
import * as verifySessionRoute from '@/app/api/internal/harness/monitor/workspace/verify-session/route';
import { sha256Hex } from '@/lib/harness-tools/auth';
import { currentWebsiteAuthority, newBindingId, sealSession } from '@/lib/harness-tools/monitor-workspace-authorization';
import { signWorkspaceSnapshotV2 } from '@/lib/harness-tools/workspace-snapshot';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';
import contract from './fixtures/harness-monitor-contract.v2.json';

const actor = vi.hoisted(() => ({ id: 'synthetic-workspace-admin', email: 'synthetic-admin@example.invalid', role: 'admin' }));
vi.mock('@/lib/session', async () => ({
  requireAdmin: async () => actor,
  getAdminPermissions: (await import('@/lib/admin-user-permissions')).getAdminPermissions,
}));
vi.mock('@/app/api/admin/orders/route', () => ({
  GET: () => Response.json({
    total: 15,
    pageSize: 12,
    orders: Array.from({ length: 12 }, (_, index) => ({
      id: 'synthetic-order-' + index, status: 'pending', paidAt: null, createdAt: '2031-05-01T00:00:00Z',
      total: 120, name: 'SYNTHETIC-HIDDEN-CUSTOMER', email: 'SYNTHETIC-HIDDEN-EMAIL',
    })),
  }),
}));
vi.mock('@/app/api/admin/finance/route', () => ({
  GET: () => Response.json({ orders: [{ id: 'synthetic-order-0', attention: { supplierDifferences: 1, invoiceFollowups: 2 },
    bankAccount: 'SYNTHETIC-HIDDEN-BANK' }] }),
}));
vi.mock('@/app/api/admin/promotions/route', () => ({
  GET: () => Response.json({ promotions: [
    { id: 'synthetic-campaign', status: 'active', startsAt: '2031-04-30T16:10:00Z', endsAt: '2031-04-30T16:11:00Z' },
    { id: 'synthetic-draft', status: 'draft', startsAt: null, endsAt: null },
    { id: 'synthetic-paused', status: 'paused', startsAt: null, endsAt: null },
    { id: 'synthetic-upcoming', status: 'active', startsAt: '2031-04-30T16:11:00Z', endsAt: null },
    { id: 'synthetic-ended', status: 'active', startsAt: null, endsAt: '2031-04-30T16:10:00Z' },
  ].map(row => ({ ...row, name: 'Synthetic Campaign', rawRemarks: 'SYNTHETIC-HIDDEN-REMARKS' })) }),
}));

const origin = contract.issuer;
const website = origin + '/api/admin/harness/workspace-snapshot';
const machine = origin + contract.workspaceSnapshotV2.authorizeReadRoute;
const verifyMachine = origin + '/api/internal/harness/monitor/workspace/verify-session';
const syntheticSecret = 'workspace-contract-synthetic-only';
const clientId = 'synthetic-workspace-client';
const machineToken = 'workspace-contract-test-only';
const sessionId = 'synthetic-workspace-session';
const cookieName = '__Secure-authjs.session-token';
const permissions = ['admin.access', 'inquiries.read', 'orders.read', 'customers.read', 'finance.read', 'pricing.read'];

function configure(overrides: Record<string, unknown> = {}, enabled = true) {
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
    enabled, environment: 'staging',
    clients: [{ clientId, tokenSha256: sha256Hex(machineToken), scopes: [contract.scopes.workspaceVerify],
      supervisorActorId: actor.id, allowedRegions: ['cn'], expiresAt: new Date(Date.now() + 900_000).toISOString(), ...overrides }],
  }));
}

async function changePermissions(keys: string[]) {
  await prisma.adminRolePermission.deleteMany({ where: { roleId: 'synthetic-workspace-role' } });
  for (const key of keys) {
    const [resource, action] = key.split('.');
    await prisma.adminPermission.upsert({ where: { key }, update: {}, create: { id: key, key, resource, action, name: key } });
    await prisma.adminRolePermission.create({ data: { roleId: 'synthetic-workspace-role', permissionId: key } });
  }
}

async function browserCookie(id = sessionId) {
  const token = await encode({ secret: syntheticSecret, salt: cookieName, maxAge: 1_800, token: { id: actor.id, sessionId: id } });
  return cookieName + '=' + token;
}

function pair(overrides: Record<string, string> = {}) {
  return new URLSearchParams({ version: '2', clientId, region: 'cn', challenge: randomBytes(32).toString('base64url'), ...overrides });
}

function confirm(fields: URLSearchParams, cookie: string) {
  return snapshotGet(new NextRequest(website + '?' + fields, { headers: { cookie } }));
}

function post(fields: URLSearchParams, cookie: string, submittedOrigin = origin) {
  return snapshotPost(new NextRequest(website, { method: 'POST', body: fields.toString(), headers: {
    cookie, origin: submittedOrigin, 'content-type': 'application/x-www-form-urlencoded',
    'content-length': String(Buffer.byteLength(fields.toString())),
  } }));
}

async function snapshot(response: Response) {
  const page = await response.text();
  expect(response.status, page).toBe(200);
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  const destination = new URL(page.match(/href="([^"]+)"/)![1]);
  expect(destination.search).toBe('');
  expect(destination.hash).toMatch(/^#workspaceSnapshot=/);
  return { destination, token: destination.hash.slice('#workspaceSnapshot='.length) };
}

async function issue(fields = pair()) {
  const cookie = await browserCookie();
  expect((await confirm(fields, cookie)).status).toBe(200);
  return snapshot(await post(fields, cookie));
}

function decode(token: string, key: string) {
  const [type, encoded, signature] = token.split('.');
  const publicKey = createPublicKey({ type: 'spki', format: 'der', key: Buffer.from(key, 'base64url') });
  const signed = Buffer.from(type + '.' + encoded);
  expect(verify(null, signed, publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  expect(verify(null, Buffer.concat([signed, Buffer.from('x')]), publicKey, Buffer.from(signature, 'base64url'))).toBe(false);
  return JSON.parse(gunzipSync(Buffer.from(encoded, 'base64url')).toString());
}

function workspaceRequest(url: string, body: string, headers: Record<string, string> = {}, credential = machineToken) {
  return new NextRequest(url, { method: 'POST', body, headers: {
    'content-type': 'application/json', 'x-libereal-harness-client-id': clientId, 'x-libereal-harness-env': 'staging',
    'x-libereal-harness-token': credential, ...headers,
  } });
}

function authorize(token: string, fields: Record<string, unknown> = {}, headers: Record<string, string> = {}, credential = machineToken) {
  return authorizeRead(workspaceRequest(machine, JSON.stringify({ snapshotToken: token, ...fields }), headers, credential));
}

function verifySession(token: string, fields: Record<string, unknown> = {}, headers: Record<string, string> = {}, credential = machineToken) {
  return verifySessionRoute.POST(workspaceRequest(verifyMachine, JSON.stringify({ snapshotToken: token, ...fields }), headers, credential));
}

describe('Monitor website workspace snapshots', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-04-30T16:10:00.000Z'));
    vi.stubEnv('AUTH_SECRET', syntheticSecret);
    configure();
    const db = getTestDb();
    clearAllTables(db);
    // The legacy analytics handler counts pending recipes. The isolated Harness fixture supplies no such table.
    db.exec('CREATE TABLE IF NOT EXISTS UserCreatedRecipe (id TEXT PRIMARY KEY, status TEXT NOT NULL)');
    seedUser(db, actor);
    await prisma.adminRole.create({ data: { id: 'synthetic-workspace-role', key: 'synthetic_workspace', name: 'Synthetic Workspace' } });
    await prisma.adminUserRole.create({ data: { roleId: 'synthetic-workspace-role', userId: actor.id } });
    await changePermissions(permissions);
    await prisma.userSession.create({ data: { userId: actor.id, sessionId, lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 1_800_000) } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  afterAll(async () => {
    await prisma.$disconnect();
    closeTestDb();
  });

  it('pins the exact frozen contract bytes', () => {
    const bytes = readFileSync(new URL('./fixtures/harness-monitor-contract.v2.json', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('71624a1da94668dc20c250dbfd63788452b79053210b165933dd4f2081c7234e');
  });

  it('preserves the legacy signing key, IP loopback audience and display payload', async () => {
    const fields = new URLSearchParams({ challenge: randomBytes(32).toString('base64url') });
    expect((await confirm(fields, '')).status).toBe(200);
    const { destination, token } = await snapshot(await post(fields, ''));
    expect(destination.origin + '/').toBe(contract.legacyMonitorAudience);
    expect(token).toMatch(/^w1\./);
    const { key, keyV2 } = await (await snapshotGet(new NextRequest(website + '?format=key'))).json();
    expect(key).not.toBe(keyV2);
    const claims = decode(token, key);
    expect(claims).toMatchObject({ audience: contract.legacyMonitorAudience, challenge: fields.get('challenge') });
    expect(Object.keys(claims.data).sort()).toEqual([...contract.workspaceSnapshotV2.displayResources].sort());
    expect(JSON.stringify(claims)).not.toContain('SYNTHETIC-HIDDEN');
    expect((await authorize(token)).status).toBe(403);
    expect((await verifySession(token)).status).toBe(403);
  });

  it('signs a permission-bound v2 snapshot and authorizes an aggregate subset once', async () => {
    configure({ allowedProviderIds: ['synthetic-provider'] });
    const fields = pair();
    const { destination, token } = await issue(fields);
    expect(destination.origin + '/').toBe(contract.preferredMonitorAudience);
    expect(token).toMatch(new RegExp('^' + contract.workspaceSnapshotV2.tokenPrefix + '\\.'));
    const { keyV2 } = await (await snapshotGet(new NextRequest(website + '?format=key&version=2'))).json();
    const claims = decode(token, keyV2);
    expect(claims).toMatchObject({ schemaVersion: 2, purpose: contract.workspaceSnapshotV2.purpose,
      issuer: origin, audience: contract.preferredMonitorAudience, actorId: actor.id, clientId, environment: 'staging',
      region: 'cn', challenge: fields.get('challenge'), allowedResources: contract.workspaceSnapshotV2.aggregateResources,
      resources: {
        analytics: { state: 'ready', timezone: 'Asia/Shanghai', window: 'today_and_30d', collectedAt: expect.any(String) },
        orders: { state: 'ready', timezone: 'Asia/Shanghai', window: 'latest_12', total: 15, pageSize: 12, truncated: true },
        finance: { state: 'ready', timezone: 'Asia/Shanghai', window: 'attention' },
        promotions: { state: 'ready', timezone: 'Asia/Shanghai', window: 'active_catalog' },
      },
    });
    expect(claims.expiresAt - claims.issuedAt).toBe(contract.workspaceSnapshotV2.ttlMs);
    expect(claims.sessionRef).toMatch(/^sref_/);
    expect(claims.permissionVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.keys(claims.resources.orders.data.rows[0]).sort()).toEqual(['amount', 'createdAt', 'id', 'statusLabel']);
    expect(JSON.stringify(claims)).not.toContain(sessionId);
    expect(JSON.stringify(claims)).not.toContain('SYNTHETIC-HIDDEN');

    const verifyCurrent = async (fields?: Record<string, unknown>) => {
      const response = await verifySession(token, fields);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(await response.json()).toEqual({
        ok: true, authorized: true, snapshotId: claims.snapshotId, actorId: actor.id,
        permissionVersion: claims.permissionVersion, allowedResources: contract.workspaceSnapshotV2.aggregateResources,
        checkedAt: new Date().toISOString(),
      });
    };
    await verifyCurrent({ region: 'cn' });
    const scope = { region: 'cn', providerId: 'synthetic-provider', resources: ['analytics', 'finance'] };
    expect((await authorize(token, { ...scope, region: 'intl' })).status).toBe(403);
    expect((await authorize(token, { ...scope, providerId: 'other-provider' })).status).toBe(403);
    expect((await authorize(token, { region: scope.region, resources: scope.resources })).status).toBe(403);
    expect((await authorize(token, { ...scope, resources: ['orders'] })).status).toBe(403);
    const responses = await Promise.all([authorize(token, scope), authorize(token, scope)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const accepted = responses.find(response => response.status === 200)!;
    expect(accepted.headers.get('cache-control')).toBe('private, no-store');
    expect(await accepted.json()).toEqual({
      ok: true, authorized: true, snapshotId: claims.snapshotId, actorId: actor.id,
      permissionVersion: claims.permissionVersion, allowedResources: scope.resources, checkedAt: new Date().toISOString(),
    });
    vi.setSystemTime(Date.now() + 1_000);
    await verifyCurrent();
    expect((await authorize(token, scope)).status).toBe(409);
  });

  it('accepts a valid provider ID or its omission when no provider list is configured', async () => {
    const { token } = await issue();
    for (const providerId of ['https://provider.example.invalid/v1', 'invalid provider']) {
      expect((await authorize(token, { providerId })).status).toBe(403);
    }
    expect((await authorize(token, { providerId: 'synthetic-provider' })).status).toBe(200);
    expect((await authorize((await issue()).token)).status).toBe(200);
  });

  it('trims resources and analytics metrics when the website actor only has dashboard access', async () => {
    await changePermissions(['admin.access']);
    const { token, destination } = await issue(pair({ returnOrigin: contract.legacyMonitorAudience }));
    expect(destination.origin + '/').toBe(contract.legacyMonitorAudience);
    const { keyV2 } = await (await snapshotGet(new NextRequest(website + '?format=key'))).json();
    const claims = decode(token, keyV2);
    const trimmed = contract.fixtures.workspaceAggregateTrimmed;
    expect(claims.allowedResources).toEqual(trimmed.allowedResources);
    for (const [resource, state] of Object.entries(trimmed.resources)) {
      expect(claims.resources[resource].state).toBe(state.state);
      if (state.state === 'unavailable') expect(claims.resources[resource]).not.toHaveProperty('data');
    }
    expect(Object.keys(claims.resources.analytics.data)).toEqual(['generatedAt']);
    expect((await authorize(token, { resources: ['finance'] })).status).toBe(403);
    expect((await (await authorize(token)).json()).allowedResources).toEqual(trimmed.allowedResources);
  });

  it('uses the active catalog window for v2 and preserves the legacy promotion display', async () => {
    const keys = await (await snapshotGet(new NextRequest(website + '?format=key'))).json();
    const fields = new URLSearchParams({ challenge: randomBytes(32).toString('base64url') });
    const legacy = await snapshot(await post(fields, ''));
    expect(decode(legacy.token, keys.key).data.promotions.data.map((row: { id: string }) => row.id)).toEqual([
      'synthetic-campaign', 'synthetic-draft', 'synthetic-paused', 'synthetic-upcoming', 'synthetic-ended',
    ]);
    const { token } = await issue();
    const promotions = decode(token, keys.keyV2).resources.promotions;
    expect(promotions.window).toBe('active_catalog');
    expect(promotions.data.map((row: { id: string }) => row.id)).toEqual(['synthetic-campaign']);
  });

  it('requires the exact browser confirmation and rejects cross-origin posts and confirmation replay', async () => {
    const cookie = await browserCookie();
    const fields = pair();
    expect((await post(fields, cookie)).status).toBe(403);
    expect((await confirm(fields, '')).status).toBe(401);
    expect((await confirm(fields, cookie)).status).toBe(200);
    const changed = new URLSearchParams(fields);
    changed.set('returnOrigin', contract.legacyMonitorAudience);
    expect((await post(changed, cookie)).status).toBe(403);
    expect((await post(fields, cookie, 'https://other.example.invalid')).status).toBe(403);
    const other = 'synthetic-other-session';
    await prisma.userSession.create({ data: { userId: actor.id, sessionId: other, lastSeenAt: new Date() } });
    expect((await post(fields, await browserCookie(other))).status).toBe(403);
    await snapshot(await post(fields, cookie));
    expect((await post(fields, cookie)).status).toBe(409);
  });

  it('returns the same 401 before evaluating client policy for an absent or expired website session', async () => {
    const inactive = { error: 'monitor_website_session_inactive' };
    const deny = async (fields: URLSearchParams, cookie: string) => {
      for (const request of [confirm, post]) {
        const response = await request(fields, cookie);
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual(inactive);
      }
    };
    for (const fields of [pair(), pair({ clientId: 'synthetic-unknown-client' }), pair({ region: 'intl' }), pair({ region: 'unknown' })]) {
      await deny(fields, '');
    }
    configure({ revoked: true });
    await deny(pair(), '');
    configure();
    const expiredCookie = await browserCookie();
    await prisma.userSession.update({ where: { sessionId }, data: { expiresAt: new Date(Date.now() - 1) } });
    await deny(pair(), expiredCookie);
  });

  it('rejects machine credentials, browser authority headers, forged tokens and untrusted request fields', async () => {
    const { token } = await issue();
    const cookie = await browserCookie();
    const [prefix, bytes, signature] = token.split('.');
    const tampered = [prefix, bytes, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.');
    for (const request of [authorize, verifySession]) {
      expect((await request(token, {}, {}, 'wrong-test-credential')).status).toBe(401);
      expect((await request(token, {}, { cookie })).status).toBe(403);
      expect((await request(token, {}, { authorization: 'Bearer synthetic-browser-jwt' })).status).toBe(403);
      expect((await request(token, { actorId: actor.id, permissionVersion: 'synthetic' })).status).toBe(403);
      expect((await request(tampered)).status).toBe(403);
      expect((await request(token)).status).toBe(200);
    }
  });

  it('accepts only the verification POST body and explicitly rejects other methods', async () => {
    const { token } = await issue();
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'DELETE'] as const) {
      const response = verifySessionRoute[method]();
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    for (const body of ['{', 'null', '[]', '{}', JSON.stringify({ snapshotToken: token, providerId: 'synthetic-provider' }),
      JSON.stringify({ snapshotToken: token, resources: ['analytics'] })]) {
      const response = await verifySessionRoute.POST(workspaceRequest(verifyMachine, body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'invalid_monitor_request' });
    }
    expect((await verifySession(token, { region: 'intl' })).status).toBe(403);
    expect((await verifySession(token, { region: 123 })).status).toBe(403);
    expect((await verifySession(token, { snapshotToken: 123 })).status).toBe(403);
    expect((await verifySession(token, { sessionRef: 'synthetic-reference' })).status).toBe(403);
    expect((await verifySession(token, {}, { 'content-type': 'text/plain' })).status).toBe(400);
    const query = workspaceRequest(verifyMachine + '?region=cn', JSON.stringify({ snapshotToken: token }));
    expect((await verifySessionRoute.POST(query)).status).toBe(400);
    expect((await verifySession(token)).status).toBe(200);
  });

  it('denies stale permissions, revoked or missing website sessions, and expired snapshots', async () => {
    const { token } = await issue();
    await changePermissions(permissions.filter(key => key !== 'finance.read'));
    expect((await authorize(token)).status).toBe(403);
    expect((await verifySession(token)).status).toBe(403);
    await changePermissions(permissions);
    await prisma.userSession.update({ where: { sessionId }, data: { revokedAt: new Date() } });
    expect((await authorize(token)).status).toBe(401);
    await prisma.userSession.update({ where: { sessionId }, data: { revokedAt: null } });
    const expiring = await issue();
    vi.setSystemTime(Date.now() + contract.workspaceSnapshotV2.ttlMs - 1);
    expect((await verifySession(expiring.token)).status).toBe(200);
    vi.setSystemTime(Date.now() + 1);
    expect((await authorize(expiring.token)).status).toBe(403);
    expect((await verifySession(expiring.token)).status).toBe(403);
    const fresh = await issue();
    await prisma.userSession.delete({ where: { sessionId } });
    expect((await authorize(fresh.token)).status).toBe(401);
  });

  it('revokes the website session and its outstanding snapshot on Auth.js sign-out', async () => {
    vi.stubEnv('AUTH_URL', origin);
    const { GET: authGet, POST: authPost } = await import('@/app/api/auth/[...nextauth]/route');
    const { token } = await issue();
    expect((await verifySession(token)).status).toBe(200);
    const cookie = await browserCookie();
    const csrfResponse = await authGet(new NextRequest(origin + '/api/auth/csrf', { headers: { cookie } }));
    expect(csrfResponse.status).toBe(200);
    const { csrfToken } = await csrfResponse.json();
    expect(csrfToken).toEqual(expect.any(String));
    const csrfCookie = csrfResponse.headers.getSetCookie().find(value => value.includes('authjs.csrf-token='))!.split(';')[0];
    const response = await authPost(new NextRequest(origin + '/api/auth/signout', {
      method: 'POST',
      body: new URLSearchParams({ csrfToken, callbackUrl: origin + '/' }),
      headers: { cookie: cookie + '; ' + csrfCookie, 'content-type': 'application/x-www-form-urlencoded' },
    }));
    expect(response.status).toBe(302);
    expect(response.headers.getSetCookie()).toContainEqual(expect.stringContaining(cookieName + '=;'));
    const session = await prisma.userSession.findUniqueOrThrow({ where: { sessionId } });
    expect(session.revokedAt?.toISOString()).toBe(new Date().toISOString());
    expect((await authorize(token)).status).toBe(401);
    const failed = await verifySession(token);
    expect(failed.status).toBe(401);
    expect(failed.headers.get('cache-control')).toBe('private, no-store');
    expect(await failed.json()).toEqual({ error: 'monitor_website_session_inactive' });
  });

  it('fails closed when workspace verification is disabled or current authority cannot be loaded', async () => {
    const { token } = await issue();
    configure({ revoked: true });
    expect((await verifySession(token)).status).toBe(403);
    configure({}, false);
    expect((await authorize(token)).status).toBe(503);
    expect((await verifySession(token)).status).toBe(503);
    configure();
    for (const request of [authorize, verifySession]) {
      vi.spyOn(prisma.userSession, 'findFirst').mockRejectedValueOnce(new Error('synthetic authority fault'));
      const failed = await request(token);
      expect(failed.status).toBe(503);
      expect(failed.headers.get('cache-control')).toBe('private, no-store');
      expect(await failed.json()).toEqual({ error: 'monitor_authority_unavailable' });
    }
  });

  it('requires a signed snapshot ticket from the current website process', async () => {
    const { token } = await issue();
    const { keyV2 } = await (await snapshotGet(new NextRequest(website + '?format=key&version=2'))).json();
    const { resources, ...binding } = decode(token, keyV2);
    const snapshotId = newBindingId('snap');
    const auth = await currentWebsiteAuthority(actor.id, sessionId);
    const foreignToken = signWorkspaceSnapshotV2({ ...binding, snapshotId,
      sessionRef: sealSession(auth, 'workspace_assistant_read', snapshotId) }, resources);
    expect(foreignToken).toEqual(expect.any(String));
    const failed = await verifySession(foreignToken!);
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: 'monitor_authority_unavailable' });
  });

  it('accepts the staging Host through an internal Next.js origin for legacy and v2 browser pairing', async () => {
    const internal = 'http://127.0.0.1:3000/api/admin/harness/workspace-snapshot';
    const host = new URL(origin).host;
    const cookie = await browserCookie();
    const legacy = new URLSearchParams({ challenge: randomBytes(32).toString('base64url') });
    expect((await snapshotGet(new NextRequest(internal + '?' + legacy, { headers: { host, cookie } }))).status).toBe(200);
    const keyResponse = await snapshotGet(new NextRequest(internal + '?format=key', { headers: { host } }));
    expect(keyResponse.status).toBe(200);
    expect(await keyResponse.json()).toEqual({ key: expect.any(String), keyV2: expect.any(String) });
    const legacyResponse = await snapshotPost(new NextRequest(internal, { method: 'POST', body: legacy.toString(), headers: {
      host, origin, 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(legacy.toString())),
    } }));
    expect(legacyResponse.status).toBe(200);

    const fields = pair();
    const confirmed = await snapshotGet(new NextRequest(internal + '?' + fields, { headers: { host, cookie } }));
    expect(confirmed.status).toBe(200);
    const response = await snapshotPost(new NextRequest(internal, { method: 'POST', body: fields.toString(), headers: {
      host, cookie, origin, 'content-type': 'application/x-www-form-urlencoded',
    } }));
    const { token } = await snapshot(response);
    const machineReply = await authorizeRead(new NextRequest('http://127.0.0.1:3000' + contract.workspaceSnapshotV2.authorizeReadRoute, {
      method: 'POST', body: JSON.stringify({ snapshotToken: token }), headers: { host,
        'content-type': 'application/json', 'x-libereal-harness-client-id': clientId,
        'x-libereal-harness-env': 'staging', 'x-libereal-harness-token': machineToken },
    }));
    expect(machineReply.status).toBe(200);
  });

  it('rejects a different Host even if the URL and forwarded host name staging', async () => {
    const wireHost = { host: 'wrong.example.invalid', 'x-forwarded-host': new URL(origin).host };
    const cookie = await browserCookie();
    const legacy = new URLSearchParams({ challenge: randomBytes(32).toString('base64url') });
    for (const search of [pair().toString(), legacy.toString(), 'format=key']) {
      const response = await snapshotGet(new NextRequest(website + '?' + search, { headers: { ...wireHost, cookie } }));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'monitor_site_forbidden' });
    }
  });

  it('counts only customer accounts from the start of the Shanghai calendar month', async () => {
    const fixtures = [
      { id: 'synthetic-before-month', role: 'customer', createdAt: new Date('2031-04-30T15:59:59.999Z') },
      { id: 'synthetic-at-month-start', role: 'customer', createdAt: new Date('2031-04-30T16:00:00.000Z') },
      { id: 'synthetic-after-month-start', role: 'customer', createdAt: new Date('2031-04-30T16:00:00.001Z') },
      { id: 'synthetic-new-admin', role: 'admin', createdAt: new Date('2031-04-30T16:00:00.001Z') },
    ];
    await prisma.user.createMany({ data: fixtures.map(row => ({ ...row, email: row.id + '@example.invalid' })) });
    const response = await analyticsGet(new NextRequest(origin + '/api/admin/analytics'));
    expect(response.status).toBe(200);
    expect((await response.json()).kpi.newCustomersMonth).toBe(2);
  });
});
