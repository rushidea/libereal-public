import { NextRequest, NextResponse } from 'next/server';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import { prisma } from '@/lib/prisma';
import { isMonitorDomain, isMonitorId, isMonitorRegion, loadHarnessToolsConfig, monitorAllowlist, type HarnessClientConfig, type MonitorDomain, type MonitorRegion } from './auth';
import {
  browserAuthority, confirmMonitorPair, currentWebsiteAuthority, hiddenFields, issueMonitorTicket, machineIdentity, monitorError, monitorFail,
  monitorForm, monitorHeaders, monitorPage, monitorPeer, newBindingId, objectFields, openSession, pairParameters, requireMonitorActor,
  sealSession, stagingRequest, strictParams, validLifetime, type WebsiteAuthority,
} from './monitor-workspace-authorization';
import {
  signMonitorBytes, supervisorGrantPublicKey, SUPERVISOR_PAIRING_CHALLENGE, SUPERVISOR_STAGING_ORIGIN, verifyMonitorBytes,
} from './supervisor-grant';

const context = 'libereal/staging/supervisor-business-grant/v2';
const businessPath = '/api/admin/harness/business-grant';
const businessAudience = SUPERVISOR_STAGING_ORIGIN + '/api/internal/harness/monitor/business';
export const businessHeader = 'x-libereal-harness-business-proof';
const maxGrantMs = 600000;
const requiredPairFields = ['clientId', 'domain', 'objectId', 'region', 'challenge'];
export const businessPolicy = {
  pricing: { objectKind: 'inquiry', tool: 'monitor_read_pricing_context', permission: 'pricing.read' },
  order: { objectKind: 'order', tool: 'monitor_read_order_context', permission: 'orders.read' },
  purchase: { objectKind: 'order', tool: 'monitor_read_purchase_context', permission: 'purchases.read' },
  fulfillment: { objectKind: 'order', tool: 'monitor_read_fulfillment_context', permission: 'orders.read' },
  finance: { objectKind: 'order', tool: 'monitor_read_finance_context', permission: 'finance.read' },
  after_sale: { objectKind: 'afterSaleCase', tool: 'monitor_read_after_sale_context', permission: 'admin.access' },
} as const;

function checkUserDomain(auth: WebsiteAuthority, domain: MonitorDomain) {
  if (!auth.permissions.includes(businessPolicy[domain].permission) || (domain === 'after_sale'
    && !(['orders.read', 'purchases.read', 'finance.read'] as AdminPermissionKey[]).some(key => auth.permissions.includes(key)))) {
    monitorFail(403, 'monitor_business_forbidden');
  }
}
function checkBusinessScope(peer: HarnessClientConfig, globalInquiryIds: string[] | undefined, region: MonitorRegion, domain: MonitorDomain, objectId: string) {
  if (!peer.allowedRegions?.includes(region) || !peer.allowedDomains?.includes(domain) || !peer[monitorAllowlist(domain)]?.includes(objectId)
    || (domain === 'pricing' && globalInquiryIds && !globalInquiryIds.includes(objectId))) monitorFail(403, 'monitor_business_forbidden');
}
function businessPeer(auth: WebsiteAuthority, clientId: string, region: MonitorRegion, domain: MonitorDomain, objectId: string) {
  const { peer, globalInquiryIds } = monitorPeer(clientId, 'supervisor.business.read', region);
  requireMonitorActor(auth, peer);
  checkBusinessScope(peer, globalInquiryIds, region, domain, objectId);
  return peer;
}
async function objectExists(domain: MonitorDomain, id: string) {
  const query = { where: { id }, select: { id: true } } as const;
  switch (businessPolicy[domain].objectKind) {
    case 'inquiry': return Boolean(await prisma.inquiry.findUnique(query));
    case 'afterSaleCase': return Boolean(await prisma.afterSaleCase.findUnique(query));
    case 'order': return Boolean(await prisma.order.findUnique(query));
  }
}
async function checkedPair(request: NextRequest, params: URLSearchParams) {
  const auth = await browserAuthority(request);
  strictParams(params, requiredPairFields, ['returnOrigin']);
  const pair = pairParameters(params);
  const domain = params.get('domain'), objectId = params.get('objectId');
  if (!isMonitorDomain(domain) || !isMonitorId(objectId)) monitorFail(400, 'invalid_monitor_business_object');
  businessPeer(auth, pair.clientId, pair.region, domain, objectId);
  checkUserDomain(auth, domain);
  if (request.method !== 'GET') confirmMonitorPair(pair.challenge, auth, ['business', pair.clientId, pair.region, pair.audience, domain, objectId], false);
  if (!await objectExists(domain, objectId)) monitorFail(404, 'monitor_object_not_found');
  if (request.method === 'GET') confirmMonitorPair(pair.challenge, auth, ['business', pair.clientId, pair.region, pair.audience, domain, objectId], true);
  return { pair, domain, objectId, auth };
}
export function businessGrantPublicKey() { return supervisorGrantPublicKey(context); }

export async function businessGrantGet(request: NextRequest) {
  try {
    stagingRequest(request);
    const params = request.nextUrl.searchParams;
    if (params.get('format') === 'key') {
      strictParams(params, ['format']);
      const config = loadHarnessToolsConfig();
      if (!config?.enabled || config.environment !== 'staging'
        || !config.clients.some(peer => peer.scopes.includes('supervisor.business.read') && !peer.revoked
          && peer.expiresAt && Date.parse(peer.expiresAt) > Date.now())) monitorFail(503, 'monitor_authority_unavailable');
      return NextResponse.json({ key: businessGrantPublicKey() }, { headers: monitorHeaders });
    }
    const { pair, domain, objectId } = await checkedPair(request, params);
    const domainName = { pricing: '调价', order: '接单', purchase: '采购', fulfillment: '履约', finance: '财务', after_sale: '售后' }[domain];
    return monitorPage('绑定单据读取权限', '<p>允许本机 Monitor 在 ' + pair.region + ' 区读取' + domainName + '单据 '
      + objectId + ' 的核查摘要。授权最长十分钟，可读取一次。</p><form method="post" action="' + businessPath + '">'
      + hiddenFields({ clientId: pair.clientId, region: pair.region, domain, objectId, challenge: pair.challenge, returnOrigin: pair.audience })
      + '<button type="submit">确认授权</button></form>', true);
  } catch (error) { return monitorError(error); }
}

export async function businessGrantPost(request: NextRequest) {
  try {
    const { pair, domain, objectId, auth } = await checkedPair(request, await monitorForm(request));
    const current = await currentWebsiteAuthority(auth.actorId, auth.sessionId);
    const peer = businessPeer(current, pair.clientId, pair.region, domain, objectId);
    if (current.permissionVersion !== auth.permissionVersion) monitorFail(403, 'monitor_business_forbidden');
    const issuedAt = Date.now();
    const expiresAt = Math.min(issuedAt + maxGrantMs, Date.parse(peer.expiresAt!), auth.sessionExpiresAt, current.sessionExpiresAt);
    const grantId = newBindingId('grant');
    const binding = { schemaVersion: 2, issuer: SUPERVISOR_STAGING_ORIGIN, environment: 'staging', siteOrigin: SUPERVISOR_STAGING_ORIGIN,
      region: pair.region, clientId: pair.clientId, actorId: current.actorId, permissionVersion: current.permissionVersion,
      sessionRef: sealSession(current, 'monitor_business_context_read', grantId), challenge: pair.challenge, grantId,
      domain, objectKind: businessPolicy[domain].objectKind, objectId, tool: businessPolicy[domain].tool, issuedAt, expiresAt };
    const apiProof = signMonitorBytes(context, 'b2api', Buffer.from(JSON.stringify({ ...binding,
      purpose: 'monitor_business_context_read', audience: businessAudience })));
    const token = signMonitorBytes(context, 'b2', Buffer.from(JSON.stringify({ ...binding,
      purpose: 'monitor_business_grant', audience: pair.audience, apiProof })));
    confirmMonitorPair(pair.challenge, current, ['business', pair.clientId, pair.region, pair.audience, domain, objectId], false);
    issueMonitorTicket(grantId, pair.challenge, expiresAt);
    return monitorPage('网站身份已核实', '<p><a rel="noreferrer" href="' + pair.audience + '#businessGrant=' + token + '">返回 Monitor</a></p>');
  } catch (error) { return monitorError(error); }
}

export async function businessReadAuthority(request: NextRequest, domain: string, objectId: string) {
  const client = machineIdentity(request, 'supervisor.business.read', [businessHeader]);
  if (!isMonitorDomain(domain) || !isMonitorId(objectId)) monitorFail(403, 'monitor_business_forbidden');
  const token = request.headers.get(businessHeader);
  if (!token) monitorFail(401, 'monitor_business_proof_required');
  const bytes = verifyMonitorBytes(context, 'b2api', token, 8192);
  if (!bytes) monitorFail(403, 'monitor_business_proof_rejected');
  let proof: unknown;
  try { proof = JSON.parse(bytes.toString('utf8')); } catch { monitorFail(403, 'monitor_business_proof_rejected'); }
  if (!objectFields(proof, ['schemaVersion', 'issuer', 'siteOrigin', 'environment', 'audience', 'purpose', 'region', 'clientId',
    'actorId', 'permissionVersion', 'sessionRef', 'challenge', 'grantId', 'domain', 'objectKind', 'objectId', 'tool', 'issuedAt', 'expiresAt'])
    || proof.schemaVersion !== 2 || proof.issuer !== SUPERVISOR_STAGING_ORIGIN || proof.siteOrigin !== SUPERVISOR_STAGING_ORIGIN
    || proof.environment !== 'staging' || proof.audience !== businessAudience || proof.purpose !== 'monitor_business_context_read'
    || !isMonitorRegion(proof.region) || proof.clientId !== client.clientId || !isMonitorId(proof.actorId) || proof.actorId !== client.supervisorActorId
    || !isMonitorId(proof.grantId) || proof.domain !== domain || proof.objectId !== objectId || proof.objectKind !== businessPolicy[domain].objectKind
    || proof.tool !== businessPolicy[domain].tool || typeof proof.challenge !== 'string' || !SUPERVISOR_PAIRING_CHALLENGE.test(proof.challenge)
    || !validLifetime(proof.issuedAt, proof.expiresAt, maxGrantMs)) monitorFail(403, 'monitor_business_proof_rejected');
  checkBusinessScope(client, client.globalInquiryIds, proof.region, domain, objectId);
  const auth = await currentWebsiteAuthority(proof.actorId, openSession(proof.sessionRef, 'monitor_business_context_read', proof.grantId, proof.actorId));
  // Revocation, token rotation and allowlist changes may occur while the website database is being read.
  const fresh = machineIdentity(request, 'supervisor.business.read', [businessHeader]);
  checkBusinessScope(fresh, fresh.globalInquiryIds, proof.region, domain, objectId);
  checkUserDomain(auth, domain);
  if (fresh.supervisorActorId !== proof.actorId || proof.permissionVersion !== auth.permissionVersion
    || !validLifetime(proof.issuedAt, proof.expiresAt, maxGrantMs)) monitorFail(403, 'monitor_business_forbidden');
  return { auth, domain, grantId: proof.grantId, region: proof.region, issuedAt: proof.issuedAt, expiresAt: proof.expiresAt };
}
