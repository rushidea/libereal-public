// @vitest-environment node
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { encode } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as grantGet, POST as grantPost } from '@/app/api/admin/harness/business-grant/route';
import { GET as legacyGrantGet, POST as legacyGrantPost } from '@/app/api/admin/harness/supervisor-grant/route';
import { POST as claimLease } from '@/app/api/internal/harness/inquiries/[id]/lease/claim/route';
import { POST as prepareReview } from '@/app/api/internal/harness/inquiries/[id]/supplier-review/route';
import { POST as checkSummary } from '@/app/api/internal/harness/monitor/business/[domain]/[id]/authorize-summarize/route';
import { GET as readContext } from '@/app/api/internal/harness/monitor/business/[domain]/[id]/context/route';
import { sha256Hex } from '@/lib/harness-tools/auth';
import { HarnessServiceError } from '@/lib/harness-tools/inquiry-tools-service';
import { currentWebsiteAuthority, sealSession } from '@/lib/harness-tools/monitor-workspace-authorization';
import { signMonitorBytes } from '@/lib/harness-tools/supervisor-grant';
import { prisma } from '@/lib/prisma';
import { clearAllTables, closeTestDb, getTestDb, seedUser } from './db-helpers';
import contract from './fixtures/harness-monitor-contract.v2.json';
import { approveFixtureRefund, orderId, directLineId, secondOrderId, seedContinuationFixture, siblingWaybill } from './harness-continuation-fixture';

const { actor, requireAdmin } = vi.hoisted(() => {
  const actor = { id: 'synthetic-business-admin', email: 'synthetic-admin@example.invalid', role: 'admin' };
  return { actor, requireAdmin: vi.fn(async (): Promise<typeof actor | NextResponse> => actor) };
});
vi.mock('@/lib/session', async () => ({
  requireAdmin,
  getAdminPermissions: (await import('@/lib/admin-user-permissions')).getAdminPermissions,
}));

const origin = contract.issuer;
const v2 = contract.businessDomainsV2;
const grantUrl = origin + v2.grantRoute;
const legacyGrantUrl = origin + '/api/admin/harness/supervisor-grant';
const secret = 'business-contract-synthetic-only';
const businessClient = 'synthetic-business-client';
const businessToken = 'business-contract-test-only';
const legacyClient = 'synthetic-legacy-supervisor';
const legacyToken = 'legacy-contract-test-only';
const cookieName = '__Secure-authjs.session-token';
const sessionId = 'synthetic-business-session';
const roleId = 'synthetic-business-role';
const inquiryId = 'synthetic-pricing-inquiry';
const siblingCaseId = 'synthetic-sibling-case';
const unavailableOrder = 'synthetic-unavailable-order';
const permissions = ['admin.access', 'inquiries.read', 'pricing.read', 'orders.read', 'purchases.read', 'finance.read'];
type Domain = keyof typeof v2.domains;
const domains = Object.keys(v2.domains) as Domain[];

function configure(caseId: string, overrides: Record<string, unknown> = {}, enabled = true) {
  const expiresAt = new Date(Date.now() + 900_000).toISOString();
  vi.stubEnv('LIBEREAL_HARNESS_TOOLS_CONFIG', JSON.stringify({ enabled, environment: 'staging', clients: [
    { clientId: businessClient, tokenSha256: sha256Hex(businessToken), expiresAt, supervisorActorId: actor.id,
      scopes: [contract.scopes.businessRead], allowedDomains: domains, allowedRegions: ['cn'],
      pilotPricingInquiryIds: [inquiryId], pilotOrderIds: [orderId, unavailableOrder], pilotAfterSaleCaseIds: [caseId], ...overrides },
    { clientId: legacyClient, tokenSha256: sha256Hex(legacyToken), expiresAt, supervisorActorId: actor.id,
      supervisorInquiryId: inquiryId, scopes: [contract.scopes.legacyInquiryRead] },
  ] }));
}

async function setPermissions(keys: string[]) {
  await prisma.adminRolePermission.deleteMany({ where: { roleId } });
  for (const key of keys) {
    const [resource, action] = key.split('.');
    await prisma.adminPermission.upsert({ where: { key }, update: {}, create: { id: key, key, resource, action, name: key } });
    await prisma.adminRolePermission.create({ data: { roleId, permissionId: key } });
  }
}

async function websiteCookie() {
  const encoded = await encode({ secret, salt: cookieName, maxAge: 1_800, token: { id: actor.id, sessionId } });
  return cookieName + '=' + encoded;
}

function fieldsFor(domain: Domain, objectId: string, overrides: Record<string, string> = {}) {
  return new URLSearchParams({ clientId: businessClient, domain, objectId, region: 'cn',
    challenge: randomBytes(32).toString('base64url'), ...overrides });
}

function getGrant(fields: URLSearchParams, cookie: string, headers: Record<string, string> = {}, url = grantUrl) {
  return grantGet(new NextRequest(url + '?' + fields, { headers: { cookie, ...headers } }));
}

function postGrant(fields: URLSearchParams, cookie: string, headers: Record<string, string> = {}, url = grantUrl) {
  return grantPost(new NextRequest(url, { method: 'POST', body: fields.toString(), headers: {
    cookie, origin, 'content-type': 'application/x-www-form-urlencoded', ...headers,
  } }));
}

function postLegacyGrant(fields: URLSearchParams) {
  const body = fields.toString();
  return legacyGrantPost(new NextRequest(legacyGrantUrl, { method: 'POST', body, headers: {
    origin, 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(body)),
  } }));
}

function split(token: string, key?: string) {
  const [prefix, encoded, sig] = token.split('.');
  if (key) {
    const publicKey = createPublicKey({ type: 'spki', format: 'der', key: Buffer.from(key, 'base64url') });
    expect(verify(null, Buffer.from(prefix + '.' + encoded), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
  }
  return { prefix, claims: JSON.parse(Buffer.from(encoded, 'base64url').toString()) };
}

async function grantResult(response: Response, key?: string) {
  const page = await response.text();
  expect(response.status, page).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  const destination = new URL(page.match(/href="([^"]+)"/)![1]);
  expect(destination.search).toBe('');
  expect(destination.hash).toMatch(/^#businessGrant=/);
  const token = destination.hash.slice('#businessGrant='.length);
  const { prefix, claims } = split(token, key);
  expect(prefix).toBe(v2.grantTokenPrefix);
  const proof = split(claims.apiProof, key);
  expect(proof.prefix).toBe(v2.apiProofPrefix);
  return { destination, token, claims, proof: proof.claims, apiProof: claims.apiProof as string };
}

async function issue(domain: Domain, objectId: string, overrides: Record<string, string> = {}, key?: string) {
  const pair = fieldsFor(domain, objectId, overrides);
  const cookie = await websiteCookie();
  expect((await getGrant(pair, cookie)).status).toBe(200);
  return grantResult(await postGrant(pair, cookie), key);
}

function machineHeaders(client = businessClient, token = businessToken) {
  return { 'x-libereal-harness-client-id': client, 'x-libereal-harness-env': 'staging', 'x-libereal-harness-token': token };
}

function context(domain: string, id: string, proof = '', headers: Record<string, string> = {}, base = origin) {
  const path = v2.contextRouteTemplate.replace('[domain]', domain).replace('[id]', id);
  return readContext(new NextRequest(base + path, { headers: {
    ...machineHeaders(), ...(proof ? { [v2.proofHeader]: proof } : {}), ...headers,
  } }), { params: Promise.resolve({ domain, id }) });
}

function authorizeSummary(domain: string, id: string, proof: string, options: {
  body?: string;
  contentType?: string;
  search?: string;
} = {}) {
  const path = origin + '/api/internal/harness/monitor/business/' + domain + '/' + id + '/authorize-summarize';
  return checkSummary(new NextRequest(path + (options.search ?? ''), {
    method: 'POST', body: options.body, headers: { ...machineHeaders(), [v2.proofHeader]: proof,
      ...(options.contentType ? { 'content-type': options.contentType } : {}),
    },
  }), { params: Promise.resolve({ domain, id }) });
}

async function json(response: Response, status = 200) {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
}

function reissueProof(proof: Record<string, unknown>) {
  return signMonitorBytes(v2.keyContext, v2.apiProofPrefix, Buffer.from(JSON.stringify(proof)));
}

describe('Monitor six-domain website business reads', () => {
  let caseId: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-05-01T03:00:00Z'));
    vi.stubEnv('AUTH_SECRET', secret);
    vi.stubEnv('FULFILLMENT_CARRIER_SOURCE', 'synthetic-carrier-feed');
    vi.stubEnv('FULFILLMENT_CARRIER_SECRET', 'synthetic-fixture-carrier-secret-with-32-bytes');
    const db = getTestDb();
    clearAllTables(db);
    const fixture = await seedContinuationFixture();
    caseId = fixture.caseId;
    configure(caseId);
    seedUser(db, actor);
    await prisma.adminRole.create({ data: { id: roleId, key: 'synthetic_business', name: 'Synthetic Business' } });
    await prisma.adminUserRole.create({ data: { roleId, userId: actor.id } });
    await setPermissions(permissions);
    await prisma.userSession.create({ data: { userId: actor.id, sessionId, lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 1_800_000) } });
    await prisma.inquiry.create({ data: {
      id: inquiryId, name: 'SYNTHETIC-HIDDEN-CUSTOMER', email: 'hidden@example.invalid', phone: 'SYNTHETIC-HIDDEN-PHONE',
      institution: 'SYNTHETIC-HIDDEN-INSTITUTION', notes: 'SYNTHETIC-HIDDEN-REMARKS',
      quotes: { create: { id: 'synthetic-pricing-quote', version: 1, subtotal: 240, items: { create: {
        id: 'synthetic-pricing-line', position: 0, catalogNumber: 'SYNTH-PRICING', name: 'Synthetic Product',
        unitPrice: 120, quantity: 2, lineTotal: 240,
      } } } },
    } });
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

  it('signs the bound browser grant and fixed machine proof, then reads each exact domain projection', async () => {
    await approveFixtureRefund(caseId);
    const response = await grantGet(new NextRequest(grantUrl + '?format=key'));
    const { key } = await json(response);
    const expected = {
      pricing: { inquiryStatus: 'pending_quote', activeQuoteVersion: 1, itemCount: 1, subtotal: 240 },
      order: { itemCount: 2, totalAmount: 300, currency: 'CNY' },
      purchase: { requirementCount: 2, purchaseOrderCount: 2, supplyExceptionCount: 0 },
      fulfillment: { packageCount: 2, directShipmentCount: 1, warehouseReceiptCount: 1, signedDeliveryCount: 0, carrierNoticeCount: 1 },
      finance: { currency: 'CNY', receivableTotal: 300, allocatedAmount: 80, unallocatedAmount: 220 },
      after_sale: { orderId, financialSummaryIncluded: true, currency: 'CNY', approvedRefundAmount: 50 },
    };

    for (const domain of domains) {
      const policy = v2.domains[domain];
      const objectId = domain === 'pricing' ? inquiryId : domain === 'after_sale' ? caseId : orderId;
      const grant = await issue(domain, objectId, {}, key);
      expect(grant.destination.origin + '/').toBe(contract.preferredMonitorAudience);
      const binding = { schemaVersion: 2, issuer: origin, siteOrigin: origin, environment: 'staging',
        region: 'cn', actorId: actor.id, clientId: businessClient, domain, objectKind: policy.objectKind, objectId, tool: policy.tool };
      expect(grant.claims).toMatchObject({ ...binding, purpose: v2.grantPurpose, audience: contract.preferredMonitorAudience });
      expect(grant.proof).toMatchObject({ ...binding, purpose: v2.apiProofPurpose, audience: v2.apiProofAudience,
        grantId: grant.claims.grantId, permissionVersion: grant.claims.permissionVersion, challenge: grant.claims.challenge,
        issuedAt: grant.claims.issuedAt, expiresAt: grant.claims.expiresAt });
      expect(grant.claims.expiresAt - grant.claims.issuedAt).toBe(v2.maxGrantTtlMs);
      expect(grant.proof.sessionRef).toMatch(/^sref_/);
      expect(JSON.stringify(grant.claims)).not.toContain(sessionId);

      const reply = await context(domain, objectId, grant.apiProof);
      const receipt = await json(reply);
      expect(Object.keys(receipt).sort()).toEqual([...contract.unifiedReceiptFields].sort());
      expect(receipt).toMatchObject({ schemaVersion: 2, tool: policy.tool, domain, objectKind: policy.objectKind, objectId,
        objectVersion: expect.stringMatching(/^[a-f0-9]{64}$/), siteOrigin: origin, environment: 'staging',
        region: 'cn', readAt: new Date().toISOString(), source: 'website_authoritative_read', completeness: 'projected', data: expected[domain] });
      expect(Object.keys(receipt.data).sort()).toEqual(Object.keys(contract.fixtures.businessReceipts[domain].data).sort());
      expect(reply.headers.get('etag')).toBe('"' + receipt.objectVersion + '"');
      expect(JSON.stringify(receipt)).not.toMatch(/SYNTHETIC-HIDDEN|hidden@example|bankAccount|receiptAttachment|rawRemarks|sessionRef|apiProof/);
      expect(JSON.stringify(receipt)).not.toContain(secondOrderId);
      expect(JSON.stringify(receipt)).not.toContain(siblingWaybill);
    }
  });

  it('revalidates a summary before and after the one-time context read without querying business data', async () => {
    const { proof, apiProof } = await issue('order', orderId);
    const projection = vi.spyOn(prisma, '$transaction');
    const expected = { ok: true, authorized: true, grantId: proof.grantId, actorId: actor.id,
      permissionVersion: proof.permissionVersion, checkedAt: new Date().toISOString() };

    const noBody = await authorizeSummary('order', orderId, apiProof);
    expect(noBody.headers.get('referrer-policy')).toBe('no-referrer');
    expect(noBody.headers.get('x-content-type-options')).toBe('nosniff');
    expect(noBody.headers.get('etag')).toBeNull();
    expect(await json(noBody)).toEqual(expected);
    expect(projection).not.toHaveBeenCalled();
    expect((await context('order', orderId, apiProof)).status).toBe(200);
    expect(projection).toHaveBeenCalledTimes(1);
    projection.mockClear();

    const withBody = await authorizeSummary('order', orderId, apiProof, {
      body: '{}'.padEnd(128), contentType: 'application/json; charset=utf-8',
    });
    expect(await json(withBody)).toEqual(expected);
    expect(await json(await context('order', orderId, apiProof), 409)).toEqual({ error: 'monitor_read_replayed' });
    expect(projection).not.toHaveBeenCalled();
  });

  it('rejects forged or mis-scoped summary proofs and invalid summary inputs', async () => {
    const { apiProof } = await issue('order', orderId);
    const [prefix, bytes, signature] = apiProof.split('.');
    const forged = [prefix, bytes, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.');
    expect(await json(await authorizeSummary('order', orderId, forged), 403)).toEqual({ error: 'monitor_business_proof_rejected' });
    expect(await json(await authorizeSummary('purchase', orderId, apiProof), 403)).toEqual({ error: 'monitor_business_proof_rejected' });

    for (const options of [
      { search: '?unexpected=1' },
      { body: '{"extra":true}', contentType: 'application/json' },
      { body: '{}' },
      { body: '[', contentType: 'application/json' },
      { body: '\uFEFF', contentType: 'text/plain' },
      { body: '\uFEFF', contentType: 'application/json' },
    ]) {
      expect(await json(await authorizeSummary('order', orderId, apiProof, options), 400)).toEqual({ error: 'invalid_monitor_request' });
    }
    expect(await json(await authorizeSummary('order', orderId, apiProof, {
      body: '{}'.padEnd(129), contentType: 'application/json',
    }), 413)).toEqual({ error: 'monitor_request_too_large' });
  });

  it('denies summary authority after losing finance permission or signing out of the website', async () => {
    vi.stubEnv('AUTH_URL', origin);
    const { GET: authGet, POST: authPost } = await import('@/app/api/auth/[...nextauth]/route');
    const { apiProof } = await issue('after_sale', caseId);
    expect((await context('after_sale', caseId, apiProof)).status).toBe(200);
    await setPermissions(permissions.filter(key => key !== 'finance.read'));
    expect(await json(await authorizeSummary('after_sale', caseId, apiProof), 403)).toEqual({ error: 'monitor_business_forbidden' });

    const { apiProof: freshProof } = await issue('after_sale', caseId);
    expect((await authorizeSummary('after_sale', caseId, freshProof)).status).toBe(200);
    const cookie = await websiteCookie();
    const csrfResponse = await authGet(new NextRequest(origin + '/api/auth/csrf', { headers: { cookie } }));
    expect(csrfResponse.status).toBe(200);
    const { csrfToken } = await csrfResponse.json();
    const csrfCookie = csrfResponse.headers.getSetCookie().find(value => value.includes('authjs.csrf-token='))!.split(';')[0];
    const signout = await authPost(new NextRequest(origin + '/api/auth/signout', {
      method: 'POST', body: new URLSearchParams({ csrfToken, callbackUrl: origin + '/' }),
      headers: { cookie: cookie + '; ' + csrfCookie, 'content-type': 'application/x-www-form-urlencoded' },
    }));
    expect(signout.status).toBe(302);
    expect(await json(await authorizeSummary('after_sale', caseId, freshProof), 401)).toEqual({ error: 'monitor_website_session_inactive' });
  });

  it('allows an after-sale actor without finance access and removes monetary summaries and sibling cases', async () => {
    await approveFixtureRefund(caseId);
    const target = await prisma.afterSaleCase.findUniqueOrThrow({ where: { id: caseId } });
    await prisma.afterSaleCase.create({ data: {
      id: siblingCaseId, orderId, orderItemId: directLineId, quantity: 1, issue: 'other', channel: 'email',
      report: 'SYNTHETIC-HIDDEN-SIBLING-REPORT', reportedAt: new Date(), sourceReference: 'synthetic-case-sibling',
      sourceSha256: 'b'.repeat(64), sourceRow: 1, sourceKey: 'synthetic-case-sibling', createdBy: target.createdBy,
    } });
    await setPermissions(['admin.access', 'orders.read']);
    configure(caseId, { pilotAfterSaleCaseIds: [caseId, siblingCaseId] });
    const { apiProof } = await issue('after_sale', caseId);
    expect(await json(await context('after_sale', siblingCaseId, apiProof), 403)).toEqual({ error: 'monitor_business_proof_rejected' });
    const receipt = await json(await context('after_sale', caseId, apiProof));
    expect(receipt.data).toEqual({
      caseStatus: expect.any(String), caseType: expect.any(String), orderId, returnPackageReceived: false, financialSummaryIncluded: false,
    });
    expect(JSON.stringify(receipt)).not.toContain(siblingCaseId);
    expect(JSON.stringify(receipt)).not.toContain('SYNTHETIC-HIDDEN');
    await setPermissions(['admin.access']);
    expect((await getGrant(fieldsFor('after_sale', caseId), await websiteCookie())).status).toBe(403);
  });

  it('checks website permission before revealing whether an order exists and rechecks it after issuing a grant', async () => {
    const { apiProof } = await issue('order', orderId);
    const cookie = await websiteCookie();
    await setPermissions(['admin.access']);
    const status = contract.fixtures.negativeCases.forbiddenPermissionOrObject.expectedStatus;
    expect(await json(await getGrant(fieldsFor('order', orderId), cookie), status))
      .toEqual(await json(await getGrant(fieldsFor('order', unavailableOrder), cookie), status));
    expect((await context('order', orderId, apiProof)).status).toBe(status);
    await setPermissions(['admin.access', 'orders.read']);
    expect((await context('order', orderId, apiProof)).status).toBe(status);
    await setPermissions(permissions);
    const gone = await json(await getGrant(fieldsFor('order', unavailableOrder), cookie),
      contract.fixtures.negativeCases.deletedAuthorizedObject.expectedStatus);
    expect(gone).toEqual({ error: 'monitor_object_not_found' });

    const pricing = await issue('pricing', inquiryId);
    await prisma.quoteItem.deleteMany({ where: { quoteId: 'synthetic-pricing-quote' } });
    await prisma.quote.deleteMany({ where: { inquiryId } });
    await prisma.inquiry.delete({ where: { id: inquiryId } });
    expect(await json(await context('pricing', inquiryId, pricing.apiProof), 404)).toEqual({ error: 'monitor_object_not_found' });
  });

  it.each([
    { policy: 'revoked', status: 403, code: 'monitor_machine_rejected' },
    { policy: 'disabled', status: 503, code: 'monitor_authority_unavailable' },
  ])('withholds a concurrent object deletion error when the machine is $policy', async ({ policy, status, code }) => {
    const { apiProof } = await issue('order', orderId);
    const businessRead = vi.spyOn(prisma, '$transaction').mockImplementationOnce(() => {
      configure(caseId, { revoked: policy === 'revoked' }, policy !== 'disabled');
      return Promise.reject(new HarnessServiceError(404, 'not_found', 'OBJECT_NOT_FOUND', 'Synthetic deleted order'));
    });
    expect(await json(await context('order', orderId, apiProof), status)).toEqual({ error: code });
    expect(businessRead).toHaveBeenCalledTimes(1);
  });

  it('reports a fully invoiced customer plan as correction pending while an invoice correction is open', async () => {
    const plan = await prisma.financeInvoicePlan.findFirstOrThrow({ where: { orderId, side: 'customer' } });
    const invoice = await prisma.financeInvoice.create({ data: {
      side: plan.side, partyKey: plan.partyKey, issuer: plan.issuer, recipient: plan.recipient,
      number: 'SYNTHETIC-HIDDEN-INVOICE', identityKey: 'synthetic-monitor-customer-invoice',
      reference: 'synthetic-document-reference', sha256: 'e'.repeat(64), issuedAt: new Date(),
      grossCents: plan.grossCents, actorId: plan.ownerId,
      allocations: { create: { planId: plan.id, amountCents: plan.grossCents } },
    } });
    const complete = await issue('finance', orderId);
    expect((await json(await context('finance', orderId, complete.apiProof))).data.invoiceStatus).toBe('complete');

    await prisma.financeEvent.create({ data: {
      orderId, planId: plan.id, invoiceId: invoice.id, actorId: plan.ownerId, action: 'open_correction',
      requestKey: 'synthetic-customer-invoice-correction', intentHash: 'a'.repeat(64), approvedHash: 'b'.repeat(64),
      detail: JSON.stringify({ operation: { reason: 'SYNTHETIC-HIDDEN-CORRECTION-REMARK' } }), createdAt: new Date(),
    } });
    const correcting = await issue('finance', orderId);
    const receipt = await json(await context('finance', orderId, correcting.apiProof));
    expect(receipt.data.invoiceStatus).toBe('correction_pending');
    expect(JSON.stringify(receipt)).not.toContain('SYNTHETIC-HIDDEN');
  });

  it('binds the browser confirmation to the same selection and enforces configured domain, region and object lists', async () => {
    const cookie = await websiteCookie();
    const form = fieldsFor('order', orderId);
    expect((await postGrant(form, cookie)).status).toBe(403);
    expect((await getGrant(form, '')).status).toBe(401);
    expect((await getGrant(form, cookie)).status).toBe(200);
    for (const [key, value] of [['domain', 'purchase'], ['objectId', unavailableOrder], ['returnOrigin', contract.legacyMonitorAudience]]) {
      const another = new URLSearchParams(form);
      another.set(key, value);
      expect((await postGrant(another, cookie)).status).toBe(403);
    }
    expect((await postGrant(form, cookie, { origin: 'https://wrong.example.invalid' })).status).toBe(403);
    const { apiProof } = await grantResult(await postGrant(form, cookie));
    expect((await postGrant(form, cookie)).status).toBe(409);
    expect((await context('purchase', orderId, apiProof)).status).toBe(403);
    expect((await context('order', secondOrderId, apiProof)).status).toBe(403);
    expect((await getGrant(fieldsFor('order', secondOrderId), cookie)).status).toBe(403);
    expect((await getGrant(fieldsFor('order', orderId, { region: 'intl' }), cookie)).status).toBe(403);
    configure(caseId, { allowedDomains: ['purchase'], pilotPricingInquiryIds: undefined, pilotAfterSaleCaseIds: undefined });
    expect((await context('order', orderId, apiProof)).status).toBe(403);
    configure(caseId, { pilotOrderIds: [] });
    expect((await getGrant(form, cookie)).status).toBe(503);
  });

  it('keeps anonymous business pairing responses independent of client, domain, region and object policy', async () => {
    configure(caseId, { allowedDomains: ['order'], pilotPricingInquiryIds: undefined, pilotAfterSaleCaseIds: undefined });
    const inactive = { error: 'monitor_website_session_inactive' };
    for (const form of [
      fieldsFor('order', orderId),
      fieldsFor('order', orderId, { clientId: 'synthetic-unknown-client' }),
      fieldsFor('order', orderId, { clientId: legacyClient }),
      fieldsFor('order', orderId, { region: 'intl' }),
      fieldsFor('order', orderId, { region: 'unknown' }),
      fieldsFor('purchase', orderId),
      fieldsFor('order', orderId, { domain: 'unknown' }),
      fieldsFor('order', secondOrderId),
      fieldsFor('order', unavailableOrder),
    ]) {
      expect(await json(await getGrant(form, ''), 401)).toEqual(inactive);
      expect(await json(await postGrant(form, ''), 401)).toEqual(inactive);
    }
  });

  it('keeps anonymous legacy inquiry pairing responses independent of client policy', async () => {
    await requireAdmin.withImplementation(
      async () => NextResponse.json({ error: '未登录' }, { status: 401 }),
      async () => {
        for (const clientId of [legacyClient, businessClient, 'synthetic-unknown-client']) {
          const form = new URLSearchParams({ clientId, challenge: randomBytes(32).toString('base64url') });
          const responses = [await legacyGrantGet(new NextRequest(legacyGrantUrl + '?' + form)), await postLegacyGrant(form)];
          for (const response of responses) {
            expect(response.status).toBe(401);
            expect(await response.json()).toEqual({ error: '未登录' });
          }
        }
      },
    );
  });

  it('rejects missing authentication, input identities, invalid proofs and old or cross-scope grants', async () => {
    const { token, proof, apiProof } = await issue('order', orderId);
    const noAuth = contract.fixtures.negativeCases.unauthenticated.expectedStatus;
    expect((await context('order', orderId)).status).toBe(noAuth);
    expect((await context('order', orderId, apiProof, { 'x-libereal-harness-token': '' })).status).toBe(noAuth);
    expect((await context('order', orderId, apiProof, { cookie: await websiteCookie() })).status).toBe(403);
    expect((await context('order', orderId, apiProof, { authorization: 'Bearer synthetic-browser-jwt' })).status).toBe(403);
    expect((await context('order', orderId, apiProof, { 'x-admin-actor': actor.id })).status).toBe(403);
    expect((await context('order', orderId, token)).status).toBe(403);
    const [prefix, bytes, signature] = apiProof.split('.');
    const forged = [prefix, bytes, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.');
    expect((await context('order', orderId, forged)).status).toBe(403);
    expect((await context('order', orderId, reissueProof({ ...proof, audience: contract.preferredMonitorAudience }))).status).toBe(403);

    const legacy = new URLSearchParams({ clientId: legacyClient, challenge: randomBytes(32).toString('base64url') });
    const oldGrant = async () => {
      const result = await postLegacyGrant(legacy);
      expect(result.status).toBe(200);
      return new URL((await result.text()).match(/href="([^"]+)"/)![1]);
    };
    expect((await oldGrant()).origin + '/').toBe(contract.legacyMonitorAudience);
    legacy.set('returnOrigin', contract.preferredMonitorAudience);
    const local = await oldGrant();
    expect(local.origin + '/').toBe(contract.preferredMonitorAudience);
    const oldToken = local.hash.slice('#supervisorGrant='.length);
    for (const domain of domains) {
      const id = domain === 'pricing' ? inquiryId : domain === 'after_sale' ? caseId : orderId;
      expect((await context(domain, id, oldToken)).status).toBe(403);
      expect((await context(domain, id, apiProof, machineHeaders(legacyClient, legacyToken))).status).toBe(403);
    }
    for (const [path, handler] of [['lease/claim', claimLease], ['supplier-review', prepareReview]] as const) {
      const request = new NextRequest(origin + '/api/internal/harness/inquiries/' + inquiryId + '/' + path, {
        method: 'POST', body: '{}', headers: { ...machineHeaders(), 'content-type': 'application/json' },
      });
      expect((await handler(request, { params: Promise.resolve({ id: inquiryId }) })).status).toBe(403);
    }
  });

  it('uses one grant for one read and returns version conflict for the previously projected version', async () => {
    const first = await issue('order', orderId);
    const concurrent = await Promise.all([context('order', orderId, first.apiProof), context('order', orderId, first.apiProof)]);
    expect(concurrent.map(response => response.status).sort()).toEqual([200, 409]);
    const original = concurrent.find(response => response.status === 200)!;
    const etag = original.headers.get('etag')!;
    const next = await issue('order', orderId);
    expect((await context('order', orderId, next.apiProof, { 'if-match': etag })).status).toBe(200);

    await prisma.order.update({ where: { id: orderId }, data: { total: 301 } });
    const stale = await issue('order', orderId);
    const conflict = contract.fixtures.negativeCases.versionConflict.expectedStatus;
    expect(await json(await context('order', orderId, stale.apiProof, { 'if-match': etag }), conflict))
      .toEqual({ error: 'monitor_object_version_changed' });
    expect(await json(await context('order', orderId, stale.apiProof), 409)).toEqual({ error: 'monitor_read_replayed' });
  });

  it('closes on expiry, revocation, missing active sessions, and unavailable authority', async () => {
    const expiring = await issue('order', orderId);
    vi.setSystemTime(Date.now() + v2.maxGrantTtlMs);
    expect((await context('order', orderId, expiring.apiProof)).status).toBe(403);
    configure(caseId);
    const { apiProof, proof } = await issue('order', orderId);
    await prisma.userSession.update({ where: { sessionId }, data: { revokedAt: new Date() } });
    expect((await context('order', orderId, apiProof)).status).toBe(401);
    await prisma.userSession.update({ where: { sessionId }, data: { revokedAt: null } });

    const status = contract.fixtures.negativeCases.disabledOrAuthorityUnverifiable.expectedStatus;
    configure(caseId, {}, false);
    expect((await context('order', orderId, apiProof)).status).toBe(status);
    configure(caseId);
    vi.spyOn(prisma.userSession, 'findFirst').mockRejectedValueOnce(new Error('synthetic authority failure'));
    expect(await json(await context('order', orderId, apiProof), status)).toEqual({ error: 'monitor_authority_unavailable' });

    const absent = 'grant_synthetic_absent_from_this_process';
    const auth = await currentWebsiteAuthority(actor.id, sessionId);
    const unknown = reissueProof({ ...proof, grantId: absent, sessionRef: sealSession(auth, 'monitor_business_context_read', absent) });
    expect(await json(await context('order', orderId, unknown), status)).toEqual({ error: 'monitor_authority_unavailable' });
    expect(await json(await authorizeSummary('order', orderId, unknown), status)).toEqual({ error: 'monitor_authority_unavailable' });

    await prisma.userSession.delete({ where: { sessionId } });
    expect((await context('order', orderId, apiProof)).status).toBe(401);
  });

  it('rechecks machine disablement after the final asynchronous website permission read', async () => {
    const { apiProof } = await issue('order', orderId);
    const original = prisma.adminUserRole.findMany.bind(prisma.adminUserRole);
    const permissions = vi.spyOn(prisma.adminUserRole, 'findMany');
    permissions.mockImplementationOnce(original).mockImplementationOnce((...args) => {
      configure(caseId, {}, false);
      return original(...args);
    });
    expect(await json(await context('order', orderId, apiProof), 503)).toEqual({ error: 'monitor_authority_unavailable' });
    expect(permissions).toHaveBeenCalledTimes(2);

    configure(caseId);
    permissions.mockImplementationOnce((...args) => {
      configure(caseId, {}, false);
      return original(...args);
    });
    expect(await json(await authorizeSummary('order', orderId, apiProof), 503)).toEqual({ error: 'monitor_authority_unavailable' });
    expect(permissions).toHaveBeenCalledTimes(3);
  });

  it('accepts only the allowed loopback destinations and caps the grant at the machine credential expiry', async () => {
    const expiresAt = Date.now() + 120_000;
    configure(caseId, { expiresAt: new Date(expiresAt).toISOString() });
    const cookie = await websiteCookie();
    const invalid = fieldsFor('order', orderId, { returnOrigin: contract.preferredMonitorAudience + 'other' });
    expect((await getGrant(invalid, cookie)).status).toBe(400);
    const grant = await issue('order', orderId, { returnOrigin: contract.legacyMonitorAudience });
    expect(grant.destination.origin + '/').toBe(contract.legacyMonitorAudience);
    expect(grant.proof.expiresAt).toBe(expiresAt);
  });

  it('accepts the staging Host through an internal Next.js origin for grant issuance and machine reads', async () => {
    const base = 'http://127.0.0.1:3000';
    const internal = base + v2.grantRoute;
    const host = new URL(origin).host;
    const form = fieldsFor('order', orderId);
    const cookie = await websiteCookie();
    expect((await getGrant(form, cookie, { host }, internal)).status).toBe(200);
    const { apiProof } = await grantResult(await postGrant(form, cookie, { host }, internal));
    expect((await context('order', orderId, apiProof, { host }, base)).status).toBe(200);
  });

  it('rejects an unrecognized Host without trusting X-Forwarded-Host', async () => {
    const host = { host: 'wrong.example.invalid', 'x-forwarded-host': new URL(origin).host };
    const cookie = await websiteCookie();
    expect((await getGrant(fieldsFor('order', orderId), cookie, host)).status).toBe(403);
  });
});
