import { createPublicKey, verify } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/admin/harness/supervisor-grant/route';
import { sha256Hex } from '@/lib/harness-tools/auth';

const { admin, permissions, inquiry } = vi.hoisted(() => ({
  admin: vi.fn(), permissions: vi.fn(), inquiry: vi.fn(),
}));
vi.mock('@/lib/session', () => ({ requireAdmin: admin, getAdminPermissions: permissions }));
vi.mock('@/lib/prisma', () => ({ prisma: { inquiry: { findUnique: inquiry } } }));

const origin = 'https://staging.libereal.cn';
const endpoint = origin + '/api/admin/harness/supervisor-grant';
const form = new URLSearchParams({ clientId: 'test-supervisor', challenge: 'x'.repeat(43) });
const config = () => ({
  enabled: true, environment: 'staging',
  clients: [{
    clientId: 'test-supervisor', tokenSha256: sha256Hex('test-only'),
    scopes: ['inquiry.supervisor.read'], expiresAt: new Date(Date.now() + 60_000).toISOString(),
    supervisorInquiryId: 'synthetic-inquiry', supervisorActorId: 'authorized-admin',
  }],
});
const request = (providedOrigin = origin) => new NextRequest(endpoint, {
  method: 'POST',
  body: form.toString(),
  headers: {
    origin: providedOrigin, 'content-type': 'application/x-www-form-urlencoded',
    'content-length': String(Buffer.byteLength(form.toString())),
  },
});

describe('supervisor grants issued by the staging website', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', 'synthetic-signing-material-in-test');
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify(config()));
    admin.mockReset().mockResolvedValue({ id: 'authorized-admin', role: 'admin' });
    permissions.mockReset().mockResolvedValue(['admin.access', 'inquiries.read']);
    inquiry.mockReset().mockResolvedValue({ id: 'synthetic-inquiry' });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('signs the authorized website actor, monitor challenge, inquiry, and expiry', async () => {
    const keyReply = await GET(new NextRequest(endpoint + '?' + form + '&format=key'));
    expect(keyReply.status).toBe(200);
    const { key } = await keyReply.json();
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const html = await response.text();
    const destination = new URL(html.match(/href="([^"]+)"/)![1]);
    expect(destination.origin).toBe('https://127.0.0.1:4321');
    expect(destination.search).toBe('');
    const [version, payload, signature] = destination.hash.replace('#supervisorGrant=', '').split('.');
    expect(version).toBe('v1');
    const message = Buffer.from(version + '.' + payload);
    const publicKey = createPublicKey({ type: 'spki', format: 'der', key: Buffer.from(key, 'base64url') });
    expect(verify(null, message, publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
    expect(verify(null, Buffer.concat([message, Buffer.from('x')]), publicKey, Buffer.from(signature, 'base64url'))).toBe(false);
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    expect(claims).toMatchObject({
      actorId: 'authorized-admin', inquiryId: 'synthetic-inquiry', clientId: 'test-supervisor',
      challenge: 'x'.repeat(43), issuer: origin, audience: 'https://127.0.0.1:4321/',
    });
    expect(claims.expiresAt).toBeGreaterThan(claims.issuedAt);
    expect(claims.expiresAt - claims.issuedAt).toBeLessThanOrEqual(60_000);
    expect(admin).toHaveBeenCalledWith('inquiries.read');
  });

  it('refuses the wrong origin, another actor, missing workspace access and a revoked client', async () => {
    expect((await POST(request('https://other.example.invalid'))).status).toBe(403);
    expect(admin).not.toHaveBeenCalled();
    admin.mockResolvedValueOnce({ id: 'other-admin' });
    expect((await POST(request())).status).toBe(403);
    permissions.mockResolvedValueOnce(['inquiries.read']);
    expect((await POST(request())).status).toBe(403);
    const revoked = config();
    vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({
      ...revoked, clients: [{ ...revoked.clients[0], revoked: true }],
    }));
    expect((await POST(request())).status).toBe(403);
    expect(inquiry).not.toHaveBeenCalled();
  });
});
