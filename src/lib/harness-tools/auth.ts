import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { LOCALHOST_MONITOR_URL, SUPERVISOR_STAGING_ORIGIN } from './supervisor-grant';

export const BRAIN_WRITE_SCOPES = ['harness.brain.write.l2', 'harness.brain.write.l3'] as const;
export const BRAIN_V2_SCOPES = ['harness.brain.v2.read', 'harness.brain.v2.execute'] as const;
export const KNOCKET_SCOPES = ['harness.knocket.read', 'harness.knocket.poll', 'harness.knocket.reply'] as const;
export const HARNESS_TOOL_SCOPES = [
  'inquiry.read',
  'inquiry.supervisor.read',
  'supervisor.workspace.verify',
  'supervisor.business.read',
  'inquiry.quote.preview',
  'inquiry.supplier_review.prepare',
  'inquiry.lease',
  'events.read',
  'harness.brain.read',
  ...BRAIN_WRITE_SCOPES,
  ...BRAIN_V2_SCOPES,
  'pricing.read',
  'pricing.impact.preview',
  'order.read',
  'order.approval.preview',
  'purchase.read',
  'purchase.prepare.preview',
  'purchase.payment.preview',
  'purchase.supply_change.preview',
  'fulfillment.read',
  'fulfillment.event.preview',
  'finance.read',
  'finance.action.preview',
  'after_sale.read',
  'after_sale.action.preview',
  ...KNOCKET_SCOPES,
] as const;

export type HarnessToolScope = (typeof HARNESS_TOOL_SCOPES)[number];
export type BrainWriteScope = typeof BRAIN_WRITE_SCOPES[number];
export type BrainV2Scope = typeof BRAIN_V2_SCOPES[number];
export type KnocketScope = (typeof KNOCKET_SCOPES)[number];

export type HarnessErrorClass =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'version_conflict'
  | 'idempotency_conflict'
  | 'lease_conflict'
  | 'stale_lease'
  | 'missing_info'
  | 'awaiting_human'
  | 'validation_error'
  | 'disabled'
  | 'internal_error';

export const HARNESS_HEADER_TOKEN = 'x-libereal-harness-token';
export const HARNESS_HEADER_CLIENT_ID = 'x-libereal-harness-client-id';
export const HARNESS_HEADER_ENV = 'x-libereal-harness-env';
export const HARNESS_HEADER_REGION = 'x-libereal-harness-region';
export const HARNESS_HEADER_LEASE_TOKEN = 'x-libereal-harness-lease-token';
export const HARNESS_HEADER_FENCE_TOKEN = 'x-libereal-harness-fence-token';

const UNTRUSTED_AUTHORIZATION_FIELDS = new Set([
  'approved',
  'isApproved',
  'adminId',
  'actorId',
  'actorEmail',
  'role',
  'permissions',
  'bypass',
  'bypassApproval',
  'force',
  'mfaVerified',
  'stepUpToken',
  'leaseToken',
  'fenceToken',
]);

export interface HarnessClientConfig {
  clientId: string;
  tokenSha256: string;
  scopes: HarnessToolScope[];
  supervisorInquiryId?: string;
  supervisorActorId?: string;
  allowedRegions?: MonitorRegion[];
  allowedDomains?: MonitorDomain[];
  allowedProviderIds?: string[];
  pilotPricingInquiryIds?: string[];
  pilotOrderIds?: string[];
  pilotAfterSaleCaseIds?: string[];
  brainWrite?: BrainWritePolicy;
  brainV2?: BrainV2Policy;
  expiresAt?: string;
  revoked?: boolean;
}

export interface HarnessToolsConfig {
  enabled: boolean;
  environment: string;
  pilotInquiryIds?: string[];
  clients: HarnessClientConfig[];
}

export interface HarnessPrincipal {
  clientId: string;
  environment: string;
  scopes: readonly HarnessToolScope[];
}

const SCOPE_SET = new Set<string>(HARNESS_TOOL_SCOPES);
const CLIENT_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const ENV_NAME_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const OBJECT_ID_RE = /^[A-Za-z0-9._-]{1,160}$/;
export function isHarnessDigest(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX_RE.test(value);
}
export function isCanonicalBase64url(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max
    && /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value;
}
export const yubikeyAssertionSchema = z.strictObject({
  challengeId: z.string().refine(value => isCanonicalBase64url(value, 43, 43)),
  credentialId: z.string().refine(value => isCanonicalBase64url(value, 2, 1366)),
  clientDataJSON: z.string().refine(value => isCanonicalBase64url(value, 4, 2732)),
  authenticatorData: z.string().refine(value => isCanonicalBase64url(value, 50, 2732)),
  signature: z.string().refine(value => isCanonicalBase64url(value, 2, 256)),
});
export type YubikeyAssertion = z.infer<typeof yubikeyAssertionSchema>;
function validBrainExpiry(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return false;
  const day = value.slice(0, 10);
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day && Number.isFinite(Date.parse(value));
}
const SUPERVISOR_SCOPE = 'inquiry.supervisor.read';
export const MONITOR_DOMAINS = ['pricing', 'order', 'purchase', 'fulfillment', 'finance', 'after_sale'] as const;
export type MonitorDomain = (typeof MONITOR_DOMAINS)[number];
export type MonitorRegion = 'cn' | 'intl';
export type MonitorScope = 'supervisor.workspace.verify' | 'supervisor.business.read';
const BRAIN_MONITOR_ORIGIN = LOCALHOST_MONITOR_URL.slice(0, -1);
export type BrainApprovalCredential = {
  credentialId: string;
  publicKeySha256: string;
};
export type BrainApprovalPolicy = {
  ownerId: string;
  origin: string;
  credentials: BrainApprovalCredential[];
  credentialId: string;
  publicKeySha256: string;
};
type BrainWritePolicy = {
  inquiryIds?: string[];
  orderIds?: string[];
  afterSaleCaseIds?: string[];
  approval?: BrainApprovalPolicy;
};
export type BrainV2Policy = {
  actorId: string;
  inquiryIds?: string[];
  inquiryExecute?: boolean;
  orderIds?: string[];
  orderExecute?: boolean;
  purchaseExecute?: boolean;
  fulfillmentExecute?: boolean;
  financeExecute?: boolean;
  afterSaleExecute?: boolean;
  afterSaleCaseIds?: string[];
  supplierContactIds?: string[];
  supplierCreate?: boolean;
  supplierExecute?: boolean;
  userIds?: string[];
  userReview?: boolean;
  userFreeze?: boolean;
  organizationReview?: boolean;
  researchGroupReview?: boolean;
  catalogExecute?: boolean;
  inventoryExecute?: boolean;
  pricingExecute?: boolean;
  marketingExecute?: boolean;
  contentExecute?: boolean;
  approval?: BrainApprovalPolicy;
};
export type BrainWriteTarget = { subjectKind: 'inquiry' | 'order'; subjectId: string; afterSaleCaseId?: string };

export function brainWriteTargetAllowed(client: HarnessClientConfig, scope: BrainWriteScope, region: MonitorRegion, target: BrainWriteTarget) {
  const policy = client.brainWrite;
  const ids = target.subjectKind === 'inquiry' ? policy?.inquiryIds : policy?.orderIds;
  return client.scopes.includes(scope) && Boolean(client.allowedRegions?.includes(region) && ids?.includes(target.subjectId)
    && (!target.afterSaleCaseId || policy?.afterSaleCaseIds?.includes(target.afterSaleCaseId)));
}

export function isMonitorId(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_ID_RE.test(value) && value !== '.' && value !== '..';
}

export function isMonitorDomain(value: unknown): value is MonitorDomain {
  return MONITOR_DOMAINS.some(domain => domain === value);
}

export type HarnessEnvironment = 'staging' | 'production';

export function resolveHarnessEnvironment(config?: { environment?: string } | null): HarnessEnvironment {
  return config?.environment === 'production' ? 'production' : 'staging';
}

export function isSupportedHarnessEnvironment(value: string): value is HarnessEnvironment {
  return value === 'staging' || value === 'production';
}

export function isMonitorRegion(value: unknown): value is MonitorRegion {
  return value === 'cn' || value === 'intl';
}

function nonemptyList<T>(value: unknown, valid: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 256
    && value.every(valid) && new Set(value).size === value.length;
}

export function monitorAllowlist(domain: MonitorDomain) {
  if (domain === 'pricing') return 'pilotPricingInquiryIds' as const;
  if (domain === 'after_sale') return 'pilotAfterSaleCaseIds' as const;
  return 'pilotOrderIds' as const;
}

function isPilotObjectList(input: unknown): input is string[] {
  return Array.isArray(input) && input.every(id => typeof id === 'string' && OBJECT_ID_RE.test(id));
}

function configFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => fields.includes(key)));
}

const MAX_BRAIN_APPROVAL_CREDENTIALS = 8;

function parseBrainApprovalPolicy(approval: unknown): BrainApprovalPolicy | null {
  if (!approval || typeof approval !== 'object' || Array.isArray(approval)) return null;
  const candidate = approval as Record<string, unknown>;
  const ownerId = candidate.ownerId;
  const origin = candidate.origin;
  if (!isMonitorId(ownerId)
    || (origin !== BRAIN_MONITOR_ORIGIN && origin !== SUPERVISOR_STAGING_ORIGIN)) {
    return null;
  }

  let credentials: BrainApprovalCredential[];
  if (configFields(approval, ['ownerId', 'credentialId', 'publicKeySha256', 'origin'])) {
    if (!isCanonicalBase64url(approval.credentialId, 2, 1366) || !isHarnessDigest(approval.publicKeySha256)) {
      return null;
    }
    credentials = [{ credentialId: approval.credentialId, publicKeySha256: approval.publicKeySha256 }];
  } else if (configFields(approval, ['ownerId', 'credentials', 'origin'])) {
    if (!Array.isArray(approval.credentials)
      || approval.credentials.length < 1
      || approval.credentials.length > MAX_BRAIN_APPROVAL_CREDENTIALS) {
      return null;
    }
    const seenCredentialIds = new Set<string>();
    const seenFingerprints = new Set<string>();
    credentials = [];
    for (const entry of approval.credentials) {
      if (!configFields(entry, ['credentialId', 'publicKeySha256'])
        || !isCanonicalBase64url(entry.credentialId, 2, 1366)
        || !isHarnessDigest(entry.publicKeySha256)) {
        return null;
      }
      if (seenCredentialIds.has(entry.credentialId) || seenFingerprints.has(entry.publicKeySha256)) {
        return null;
      }
      seenCredentialIds.add(entry.credentialId);
      seenFingerprints.add(entry.publicKeySha256);
      credentials.push({ credentialId: entry.credentialId, publicKeySha256: entry.publicKeySha256 });
    }
  } else {
    return null;
  }

  return {
    ownerId,
    origin,
    credentials,
    credentialId: credentials[0].credentialId,
    publicKeySha256: credentials[0].publicKeySha256,
  };
}

function parseBrainWritePolicy(value: unknown): BrainWritePolicy | null {
  if (!configFields(value, ['inquiryIds', 'orderIds', 'afterSaleCaseIds', 'approval'])) return null;
  const { inquiryIds, orderIds, afterSaleCaseIds, approval } = value;
  const policy: BrainWritePolicy = {};
  for (const field of ['inquiryIds', 'orderIds', 'afterSaleCaseIds'] as const) {
    const ids = value[field];
    if (ids === undefined) continue;
    if (!nonemptyList(ids, isMonitorId)) return null;
    policy[field] = ids;
  }
  if ((!inquiryIds && !orderIds) || (afterSaleCaseIds && !orderIds)) return null;
  if (approval !== undefined) {
    const parsed = parseBrainApprovalPolicy(approval);
    if (!parsed) return null;
    policy.approval = parsed;
  }
  return policy;
}

function parseBrainV2Policy(value: unknown): BrainV2Policy | null {
  if (!configFields(value, [
    'actorId', 'inquiryIds', 'inquiryExecute', 'orderIds', 'orderExecute', 'purchaseExecute',
    'fulfillmentExecute', 'financeExecute', 'afterSaleExecute', 'afterSaleCaseIds',
    'supplierContactIds', 'supplierCreate', 'supplierExecute',
    'userIds', 'userReview', 'userFreeze', 'organizationReview', 'researchGroupReview',
    'catalogExecute', 'inventoryExecute', 'pricingExecute', 'marketingExecute', 'contentExecute', 'approval',
  ]) || !isMonitorId(value.actorId)) return null;
  if (value.inquiryExecute !== undefined && typeof value.inquiryExecute !== 'boolean') return null;
  if (value.orderExecute !== undefined && typeof value.orderExecute !== 'boolean') return null;
  if (value.purchaseExecute !== undefined && typeof value.purchaseExecute !== 'boolean') return null;
  if (value.fulfillmentExecute !== undefined && typeof value.fulfillmentExecute !== 'boolean') return null;
  if (value.financeExecute !== undefined && typeof value.financeExecute !== 'boolean') return null;
  if (value.afterSaleExecute !== undefined && typeof value.afterSaleExecute !== 'boolean') return null;
  if (value.supplierCreate !== undefined && typeof value.supplierCreate !== 'boolean') return null;
  if (value.supplierExecute !== undefined && typeof value.supplierExecute !== 'boolean') return null;
  if (value.userReview !== undefined && typeof value.userReview !== 'boolean') return null;
  if (value.userFreeze !== undefined && typeof value.userFreeze !== 'boolean') return null;
  if (value.organizationReview !== undefined && typeof value.organizationReview !== 'boolean') return null;
  if (value.researchGroupReview !== undefined && typeof value.researchGroupReview !== 'boolean') return null;
  if (value.catalogExecute !== undefined && typeof value.catalogExecute !== 'boolean') return null;
  if (value.inventoryExecute !== undefined && typeof value.inventoryExecute !== 'boolean') return null;
  if (value.pricingExecute !== undefined && typeof value.pricingExecute !== 'boolean') return null;
  if (value.marketingExecute !== undefined && typeof value.marketingExecute !== 'boolean') return null;
  if (value.contentExecute !== undefined && typeof value.contentExecute !== 'boolean') return null;
  const policy: BrainV2Policy = {
    actorId: value.actorId,
    inquiryExecute: value.inquiryExecute,
    orderExecute: value.orderExecute,
    purchaseExecute: value.purchaseExecute,
    fulfillmentExecute: value.fulfillmentExecute,
    financeExecute: value.financeExecute,
    afterSaleExecute: value.afterSaleExecute,
    supplierCreate: value.supplierCreate,
    supplierExecute: value.supplierExecute,
    userReview: value.userReview,
    userFreeze: value.userFreeze,
    organizationReview: value.organizationReview,
    researchGroupReview: value.researchGroupReview,
    catalogExecute: value.catalogExecute,
    inventoryExecute: value.inventoryExecute,
    pricingExecute: value.pricingExecute,
    marketingExecute: value.marketingExecute,
    contentExecute: value.contentExecute,
  };
  for (const field of ['inquiryIds', 'orderIds', 'afterSaleCaseIds', 'supplierContactIds', 'userIds'] as const) {
    if (value[field] === undefined) continue;
    if (!nonemptyList(value[field], isMonitorId)) return null;
    policy[field] = value[field];
  }
  if (value.approval !== undefined) {
    const parsed = parseBrainApprovalPolicy(value.approval);
    if (!parsed || parsed.ownerId !== value.actorId) return null;
    policy.approval = parsed;
  }
  return policy.inquiryIds
    || policy.inquiryExecute
    || policy.orderIds
    || policy.orderExecute
    || policy.purchaseExecute
    || policy.fulfillmentExecute
    || policy.financeExecute
    || policy.afterSaleExecute
    || policy.afterSaleCaseIds
    || policy.supplierContactIds
    || policy.supplierCreate
    || policy.supplierExecute
    || policy.userIds
    || policy.userReview
    || policy.userFreeze
    || policy.organizationReview
    || policy.researchGroupReview
    || policy.catalogExecute
    || policy.inventoryExecute
    || policy.pricingExecute
    || policy.marketingExecute
    || policy.contentExecute
    ? policy
    : null;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function constantTimeHexMatch(providedHex: string, expectedHex: string): boolean {
  if (!SHA256_HEX_RE.test(providedHex) || !SHA256_HEX_RE.test(expectedHex)) {
    return false;
  }
  const left = Buffer.from(providedHex, 'hex');
  const right = Buffer.from(expectedHex, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

function parseHarnessToolsConfig(raw: unknown): HarnessToolsConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled !== 'boolean') return null;
  if (typeof obj.environment !== 'string' || !ENV_NAME_RE.test(obj.environment)) return null;

  let pilotInquiryIds: string[] | undefined;
  if (obj.pilotInquiryIds !== undefined) {
    if (!Array.isArray(obj.pilotInquiryIds) || obj.pilotInquiryIds.some((id) => typeof id !== 'string' || !id.trim())) {
      return null;
    }
    pilotInquiryIds = obj.pilotInquiryIds.map((id) => (id as string).trim());
  }

  if (!Array.isArray(obj.clients)) return null;
  const clients: HarnessClientConfig[] = [];
  for (const entry of obj.clients) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const client = entry as Record<string, unknown>;
    if (typeof client.clientId !== 'string' || !CLIENT_ID_RE.test(client.clientId)) return null;
    if (typeof client.tokenSha256 !== 'string' || !SHA256_HEX_RE.test(client.tokenSha256)) return null;
    if (!Array.isArray(client.scopes) || client.scopes.some((s) => typeof s !== 'string' || !SCOPE_SET.has(s))) {
      return null;
    }
    if (client.expiresAt !== undefined && (typeof client.expiresAt !== 'string' || !Number.isFinite(Date.parse(client.expiresAt)))) {
      return null;
    }
    if (client.revoked !== undefined && typeof client.revoked !== 'boolean') {
      return null;
    }
    const { supervisorInquiryId, supervisorActorId, pilotPricingInquiryIds, pilotOrderIds, pilotAfterSaleCaseIds } = client;
    const { allowedRegions, allowedDomains, allowedProviderIds } = client;
    const monitorWorkspace = client.scopes.includes('supervisor.workspace.verify');
    const monitorBusiness = client.scopes.includes('supervisor.business.read');
    const brainWrite = client.scopes.some(scope => BRAIN_WRITE_SCOPES.some(writeScope => scope === writeScope));
    const knocketClient = client.scopes.some(scope => KNOCKET_SCOPES.some(knocketScope => scope === knocketScope));
    const brain = client.scopes.includes('harness.brain.read') || brainWrite || knocketClient;
    const brainV2 = client.scopes.some(scope => BRAIN_V2_SCOPES.some(v2Scope => scope === v2Scope));
    let writePolicy: BrainWritePolicy | undefined;
    let v2Policy: BrainV2Policy | undefined;
    if (brainV2) {
      const fields = ['clientId', 'tokenSha256', 'scopes', 'expiresAt', 'revoked', 'allowedRegions'];
      const execute = client.scopes.includes('harness.brain.v2.execute');
      if (execute) fields.push('brainV2');
      if (Object.keys(client).some(key => !fields.includes(key)) || !isSupportedHarnessEnvironment(obj.environment)
        || !validBrainExpiry(client.expiresAt) || !nonemptyList(allowedRegions, isMonitorRegion)
        || !nonemptyList(client.scopes, (scope): scope is BrainV2Scope | 'harness.brain.read' | KnocketScope =>
          scope === 'harness.brain.read' || BRAIN_V2_SCOPES.some(v2Scope => scope === v2Scope)
          || KNOCKET_SCOPES.some(knocketScope => scope === knocketScope))) return null;
      if (execute) {
        if (allowedRegions.length !== 1) return null;
        const policy = parseBrainV2Policy(client.brainV2);
        if (!policy) return null;
        v2Policy = policy;
      }
    } else if (brain) {
      const fields = ['clientId', 'tokenSha256', 'scopes', 'expiresAt', 'revoked', 'allowedRegions'];
      if (brainWrite) fields.push('brainWrite');
      if (Object.keys(client).some(key => !fields.includes(key)) || !isSupportedHarnessEnvironment(obj.environment)
        || !validBrainExpiry(client.expiresAt) || !nonemptyList(allowedRegions, isMonitorRegion)
        || !nonemptyList(client.scopes, (scope): scope is BrainWriteScope | 'harness.brain.read' | KnocketScope =>
          scope === 'harness.brain.read' || BRAIN_WRITE_SCOPES.some(writeScope => scope === writeScope)
          || KNOCKET_SCOPES.some(knocketScope => scope === knocketScope))) return null;
      if (brainWrite) {
        if (allowedRegions.length !== 1) return null;
        const policy = parseBrainWritePolicy(client.brainWrite);
        if (!policy) return null;
        writePolicy = policy;
      }
    } else if (monitorWorkspace || monitorBusiness) {
      const known = ['clientId', 'scopes', 'tokenSha256', 'expiresAt', 'revoked', 'supervisorActorId', 'allowedRegions', 'allowedDomains',
        'allowedProviderIds', 'pilotPricingInquiryIds', 'pilotOrderIds', 'pilotAfterSaleCaseIds'];
      if (Object.keys(client).some(key => !known.includes(key))) return null;
      if (obj.environment !== 'staging' || client.scopes.length !== 1 || !client.expiresAt
        || !isMonitorId(supervisorActorId) || supervisorInquiryId !== undefined
        || !nonemptyList(allowedRegions, isMonitorRegion)) return null;
      if (allowedProviderIds !== undefined && (!monitorWorkspace || !nonemptyList(allowedProviderIds, isMonitorId))) return null;
      const lists = ['pilotPricingInquiryIds', 'pilotOrderIds', 'pilotAfterSaleCaseIds'] as const;
      if (monitorBusiness) {
        if (!nonemptyList(allowedDomains, isMonitorDomain)) return null;
        const needed = new Set(allowedDomains.map(monitorAllowlist));
        if (lists.some(field => needed.has(field) ? !nonemptyList(client[field], isMonitorId) : client[field] !== undefined)) return null;
      } else if (allowedDomains !== undefined || lists.some(field => client[field] !== undefined)) return null;
    } else if (allowedRegions !== undefined || allowedDomains !== undefined || allowedProviderIds !== undefined) {
      return null;
    } else if (client.scopes.includes(SUPERVISOR_SCOPE)) {
      if (obj.environment !== 'staging' || client.scopes.length !== 1 || !client.expiresAt
        || typeof supervisorInquiryId !== 'string' || !OBJECT_ID_RE.test(supervisorInquiryId)
        || supervisorInquiryId === '.' || supervisorInquiryId === '..'
        || typeof supervisorActorId !== 'string' || !OBJECT_ID_RE.test(supervisorActorId)
        || pilotPricingInquiryIds !== undefined || pilotOrderIds !== undefined
        || pilotAfterSaleCaseIds !== undefined) return null;
    } else if (supervisorInquiryId !== undefined || supervisorActorId !== undefined) {
      return null;
    }
    if (pilotPricingInquiryIds !== undefined && !isPilotObjectList(pilotPricingInquiryIds)) return null;
    if (pilotOrderIds !== undefined && !isPilotObjectList(pilotOrderIds)) return null;
    if (pilotAfterSaleCaseIds !== undefined && !isPilotObjectList(pilotAfterSaleCaseIds)) return null;
    clients.push({
      clientId: client.clientId,
      tokenSha256: client.tokenSha256,
      scopes: [...new Set(client.scopes as HarnessToolScope[])],
      ...(typeof supervisorInquiryId === 'string' ? { supervisorInquiryId } : {}),
      ...(typeof supervisorActorId === 'string' ? { supervisorActorId } : {}),
      ...(nonemptyList(allowedRegions, isMonitorRegion) ? { allowedRegions } : {}),
      ...(nonemptyList(allowedDomains, isMonitorDomain) ? { allowedDomains } : {}),
      ...(nonemptyList(allowedProviderIds, isMonitorId) ? { allowedProviderIds } : {}),
      ...(pilotPricingInquiryIds !== undefined ? { pilotPricingInquiryIds } : {}),
      ...(pilotOrderIds !== undefined ? { pilotOrderIds } : {}),
      ...(pilotAfterSaleCaseIds !== undefined ? { pilotAfterSaleCaseIds } : {}),
      ...(writePolicy ? { brainWrite: writePolicy } : {}),
      ...(v2Policy ? { brainV2: v2Policy } : {}),
      ...(client.expiresAt !== undefined ? { expiresAt: client.expiresAt } : {}),
      ...(client.revoked !== undefined ? { revoked: client.revoked } : {}),
    });
  }

  // A monitor credential must never be an alias for a second identity or a broader worker.
  for (const client of clients.filter(row => row.scopes.some(scope => scope.startsWith('supervisor.') || scope.startsWith('harness.brain.')))) {
    if (clients.some(other => client !== other && (client.clientId === other.clientId || client.tokenSha256 === other.tokenSha256))) return null;
  }
  // Orders and inquiries have no region column. The write allowlists assign each object to one region.
  const writeRegions = new Map<string, MonitorRegion>();
  const inquiryWriteRegions = new Set<MonitorRegion>();
  const orderWriteRegions = new Set<MonitorRegion>();
  const supplierWriteRegions = new Set<MonitorRegion>();
  const customerAdminWriteRegions = new Set<MonitorRegion>();
  const catalogWriteRegions = new Set<MonitorRegion>();
  const inventoryWriteRegions = new Set<MonitorRegion>();
  const pricingWriteRegions = new Set<MonitorRegion>();
  const marketingWriteRegions = new Set<MonitorRegion>();
  const contentWriteRegions = new Set<MonitorRegion>();
  let hasDynamicInquiryWrites = false;
  let hasDynamicOrderWrites = false;
  let hasDynamicSupplierWrites = false;
  let hasDynamicCustomerAdminWrites = false;
  let hasDynamicCatalogWrites = false;
  let hasDynamicInventoryWrites = false;
  let hasDynamicPricingWrites = false;
  let hasDynamicMarketingWrites = false;
  let hasDynamicContentWrites = false;
  for (const { brainWrite, brainV2, allowedRegions } of clients) {
    if ((!brainWrite && !brainV2) || !allowedRegions) continue;
    const region = allowedRegions[0];
    const allowlists = {
      inquiryIds: brainWrite?.inquiryIds ?? brainV2?.inquiryIds,
      orderIds: brainWrite?.orderIds ?? brainV2?.orderIds,
      afterSaleCaseIds: brainWrite?.afterSaleCaseIds ?? brainV2?.afterSaleCaseIds,
      supplierContactIds: brainV2?.supplierContactIds,
      userIds: brainV2?.userIds,
    };
    const dynamicInquiry = brainV2?.inquiryExecute === true;
    const dynamicOrder = brainV2?.orderExecute === true
      || brainV2?.purchaseExecute === true
      || brainV2?.fulfillmentExecute === true
      || brainV2?.financeExecute === true
      || brainV2?.afterSaleExecute === true;
    const dynamicSupplier = brainV2?.supplierExecute === true || brainV2?.supplierCreate === true;
    const dynamicCustomerAdmin = brainV2?.organizationReview === true
      || brainV2?.researchGroupReview === true
      || brainV2?.userReview === true
      || brainV2?.userFreeze === true;
    const dynamicCatalog = brainV2?.catalogExecute === true;
    const dynamicInventory = brainV2?.inventoryExecute === true;
    const dynamicPricing = brainV2?.pricingExecute === true;
    const dynamicMarketing = brainV2?.marketingExecute === true;
    const dynamicContent = brainV2?.contentExecute === true;
    if (dynamicInquiry || allowlists.inquiryIds?.length) inquiryWriteRegions.add(region);
    if (dynamicOrder || allowlists.orderIds?.length || allowlists.afterSaleCaseIds?.length) orderWriteRegions.add(region);
    if (dynamicSupplier || allowlists.supplierContactIds?.length) supplierWriteRegions.add(region);
    if (dynamicCustomerAdmin || allowlists.userIds?.length) customerAdminWriteRegions.add(region);
    if (dynamicCatalog) catalogWriteRegions.add(region);
    if (dynamicInventory) inventoryWriteRegions.add(region);
    if (dynamicPricing) pricingWriteRegions.add(region);
    if (dynamicMarketing) marketingWriteRegions.add(region);
    if (dynamicContent) contentWriteRegions.add(region);
    hasDynamicInquiryWrites ||= dynamicInquiry;
    hasDynamicOrderWrites ||= dynamicOrder;
    hasDynamicSupplierWrites ||= dynamicSupplier;
    hasDynamicCustomerAdminWrites ||= dynamicCustomerAdmin;
    hasDynamicCatalogWrites ||= dynamicCatalog;
    hasDynamicInventoryWrites ||= dynamicInventory;
    hasDynamicPricingWrites ||= dynamicPricing;
    hasDynamicMarketingWrites ||= dynamicMarketing;
    hasDynamicContentWrites ||= dynamicContent;

    for (const [field, ids] of Object.entries(allowlists)) {
      for (const id of ids ?? []) {
        const key = field + ':' + id;
        const existing = writeRegions.get(key);
        if (existing && existing !== region) return null;
        writeRegions.set(key, region);
      }
    }
  }
  // A dynamic flag covers every target in its domain, so all writers in that domain must share one region.
  if ((hasDynamicInquiryWrites && inquiryWriteRegions.size > 1)
    || (hasDynamicOrderWrites && orderWriteRegions.size > 1)
    || (hasDynamicSupplierWrites && supplierWriteRegions.size > 1)
    || (hasDynamicCustomerAdminWrites && customerAdminWriteRegions.size > 1)
    || (hasDynamicCatalogWrites && catalogWriteRegions.size > 1)
    || (hasDynamicInventoryWrites && inventoryWriteRegions.size > 1)
    || (hasDynamicPricingWrites && pricingWriteRegions.size > 1)
    || (hasDynamicMarketingWrites && marketingWriteRegions.size > 1)
    || (hasDynamicContentWrites && contentWriteRegions.size > 1)) return null;
  return {
    enabled: obj.enabled,
    environment: obj.environment,
    ...(pilotInquiryIds !== undefined ? { pilotInquiryIds } : {}),
    clients,
  };
}

export function loadHarnessToolsConfig(): HarnessToolsConfig | null {
  const inlineRaw = process.env.LIBEREAL_HARNESS_TOOLS_CONFIG?.trim();
  if (inlineRaw) {
    try {
      return parseHarnessToolsConfig(JSON.parse(inlineRaw));
    } catch {
      return null;
    }
  }

  const filePath = process.env.LIBEREAL_HARNESS_TOOLS_CONFIG_PATH?.trim();
  if (!filePath || !isAbsolute(filePath)) {
    return null;
  }

  try {
    if (statSync(filePath).size > 65_536) return null;
    const rawText = readFileSync(filePath, 'utf8');
    return parseHarnessToolsConfig(JSON.parse(rawText));
  } catch {
    return null;
  }
}

export function harnessError(
  status: number,
  errorClass: HarnessErrorClass,
  code: string,
  message: string,
  retryable = false,
  details?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      errorClass,
      code,
      message,
      retryable,
      ...(details ? { details } : {}),
    },
    { status },
  );
}

export function harnessSuccess(
  tool: string,
  principal: HarnessPrincipal,
  inquiryVersion: string | null,
  data: unknown,
  status = 200,
): NextResponse {
  return NextResponse.json(
    {
      ok: true,
      tool,
      environment: principal.environment,
      clientId: principal.clientId,
      readAt: new Date().toISOString(),
      inquiryVersion,
      data,
    },
    { status },
  );
}

export function findUntrustedAuthField(
  value: unknown,
  depth = 0,
  allowFields?: ReadonlySet<string>,
): string | null {
  if (depth > 6 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const nested = findUntrustedAuthField(item, depth + 1, allowFields);
      if (nested) return nested;
    }
    return null;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (UNTRUSTED_AUTHORIZATION_FIELDS.has(key) && !allowFields?.has(key)) return key;
    const nested = findUntrustedAuthField(obj[key], depth + 1, allowFields);
    if (nested) return nested;
  }
  return null;
}

export function rejectUntrustedAuthFields(
  body: unknown,
  options?: { allowFields?: ReadonlySet<string> },
): NextResponse | null {
  const offendingField = findUntrustedAuthField(body, 0, options?.allowFields);
  if (!offendingField) return null;
  return harnessError(
    400,
    'validation_error',
    'UNTRUSTED_AUTHORIZATION_FIELD',
    `请求体不允许包含越权或伪造授权字段: ${offendingField}`,
    false,
    { field: offendingField },
  );
}

export type HarnessAuthResult =
  | { ok: true; principal: HarnessPrincipal }
  | { ok: false; response: NextResponse };

type HarnessRequest = { headers: { get(name: string): string | null } };
type HarnessEventAuthResult =
  | { ok: true; principal: HarnessPrincipal; client: HarnessClientConfig; supervisorInquiryId?: string; pilotInquiryIds?: string[]; pilotPricingInquiryIds?: string[]; pilotOrderIds?: string[]; pilotAfterSaleCaseIds?: string[] }
  | { ok: false; response: NextResponse };

function authorizeHarnessPrincipal(
  req: HarnessRequest,
  requiredScope: HarnessToolScope,
  allowSupervisorRead = false,
): HarnessEventAuthResult {
  const config = loadHarnessToolsConfig();
  if (!config || !config.enabled) {
    return {
      ok: false,
      response: harnessError(503, 'disabled', 'HARNESS_TOOLS_DISABLED', 'Harness 业务工具接口未启用'),
    };
  }

  const providedToken = req.headers.get(HARNESS_HEADER_TOKEN)?.trim() ?? '';
  const providedClientId = req.headers.get(HARNESS_HEADER_CLIENT_ID)?.trim() ?? '';
  const providedEnv = req.headers.get(HARNESS_HEADER_ENV)?.trim() ?? '';

  if (!providedToken || !providedClientId || !providedEnv) {
    return {
      ok: false,
      response: harnessError(401, 'unauthorized', 'MISSING_CREDENTIALS', '缺少 Harness 服务身份请求头'),
    };
  }

  if (providedEnv !== config.environment) {
    return {
      ok: false,
      response: harnessError(403, 'forbidden', 'ENVIRONMENT_MISMATCH', 'Harness 环境标识与当前服务不匹配'),
    };
  }

  const providedDigest = sha256Hex(providedToken);
  const client = config.clients.find((c) => c.clientId === providedClientId);
  if (!client) {
    // Perform a dummy constant-time compare to avoid client-existence timing differences.
    constantTimeHexMatch(providedDigest, '0'.repeat(64));
    return {
      ok: false,
      response: harnessError(401, 'unauthorized', 'INVALID_CREDENTIALS', 'Harness 客户端身份或凭据无效'),
    };
  }

  if (!constantTimeHexMatch(providedDigest, client.tokenSha256)) {
    return {
      ok: false,
      response: harnessError(401, 'unauthorized', 'INVALID_CREDENTIALS', 'Harness 客户端身份或凭据无效'),
    };
  }

  if (client.revoked === true) {
    return {
      ok: false,
      response: harnessError(403, 'forbidden', 'CLIENT_REVOKED', 'Harness 客户端凭据已吊销'),
    };
  }

  if (client.expiresAt !== undefined && Date.parse(client.expiresAt) <= Date.now()) {
    return {
      ok: false,
      response: harnessError(403, 'forbidden', 'CLIENT_EXPIRED', 'Harness 客户端凭据已过期'),
    };
  }

  const usesSupervisorScope = allowSupervisorRead && requiredScope === 'inquiry.read'
    && client.scopes.includes(SUPERVISOR_SCOPE);
  if (!client.scopes.includes(requiredScope) && !usesSupervisorScope) {
    return {
      ok: false,
      response: harnessError(403, 'forbidden', 'SCOPE_FORBIDDEN', `缺少所需工具权限: ${requiredScope}`),
    };
  }

  return {
    ok: true,
    client,
    principal: {
      clientId: client.clientId,
      environment: config.environment,
      scopes: client.scopes,
    },
    supervisorInquiryId: usesSupervisorScope ? client.supervisorInquiryId : undefined,
    pilotInquiryIds: config.pilotInquiryIds,
    pilotPricingInquiryIds: client.pilotPricingInquiryIds,
    pilotOrderIds: client.pilotOrderIds,
    pilotAfterSaleCaseIds: client.pilotAfterSaleCaseIds,
  };
}

type BusinessDomain = 'pricing' | 'order' | 'purchase' | 'fulfillment' | 'finance' | 'after_sale';
export type HarnessBusinessScope = Extract<HarnessToolScope, `${BusinessDomain}.${string}`>;

export function authorizeHarnessBusinessObject(
  req: HarnessRequest,
  scope: HarnessBusinessScope,
  objectId: string,
) {
  const auth = authorizeHarnessPrincipal(req, scope);
  if (!auth.ok) return auth;
  if (!OBJECT_ID_RE.test(objectId)) {
    return { ok: false, response: harnessError(400, 'validation_error', 'INVALID_OBJECT_ID', '业务单据编号无效') } as const;
  }
  const pricing = scope.startsWith('pricing.');
  const allowed = pricing ? auth.pilotPricingInquiryIds
    : scope.startsWith('after_sale.') ? auth.pilotAfterSaleCaseIds : auth.pilotOrderIds;
  if (!allowed?.includes(objectId) || (pricing && auth.pilotInquiryIds && !auth.pilotInquiryIds.includes(objectId))) {
    return { ok: false, response: harnessError(403, 'forbidden', 'PILOT_SCOPE_FORBIDDEN', '该单据不在此服务身份允许范围内') } as const;
  }
  return auth;
}

export function authorizeHarnessEventRequest(req: HarnessRequest): HarnessEventAuthResult {
  return authorizeHarnessPrincipal(req, 'events.read');
}

export function authorizeMonitorMachine(req: HarnessRequest, scope: MonitorScope | 'harness.brain.read' | BrainWriteScope | BrainV2Scope | KnocketScope) {
  if (req.headers.get('cookie') !== null || req.headers.get('authorization') !== null) {
    return { ok: false, response: harnessError(403, 'forbidden', 'MONITOR_MACHINE_ONLY', '此入口仅接受专用机器身份') } as const;
  }
  return authorizeHarnessPrincipal(req, scope);
}

export function authorizeHarnessRequest(
  req: HarnessRequest,
  options: { requiredScope: HarnessToolScope; inquiryId: string; allowSupervisorRead?: true },
): HarnessAuthResult {
  const auth = authorizeHarnessPrincipal(req, options.requiredScope, options.allowSupervisorRead);
  if (!auth.ok) return auth;

  const inquiryId = options.inquiryId.trim();
  if (!inquiryId || inquiryId.length > 160) {
    return {
      ok: false,
      response: harnessError(400, 'validation_error', 'INVALID_INQUIRY_ID', '询价编号无效'),
    };
  }

  const allowedIds = auth.principal.scopes.includes(SUPERVISOR_SCOPE)
    ? (auth.supervisorInquiryId ? [auth.supervisorInquiryId] : [])
    : auth.pilotInquiryIds;
  if (allowedIds !== undefined && !allowedIds.includes(inquiryId)) {
    return {
      ok: false,
      response: harnessError(403, 'forbidden', 'PILOT_SCOPE_FORBIDDEN', '该询价单不在当前试点允许范围内'),
    };
  }

  return { ok: true, principal: auth.principal };
}

export interface HarnessLeaseHeader {
  leaseToken: string;
  fenceToken: number;
}

const LEASE_TOKEN_RE = /^\S{1,128}$/;
const FENCE_TOKEN_RE = /^[1-9]\d{0,9}$/;

export function extractHarnessLeaseHeaders(req: {
  headers: { get(name: string): string | null };
}):
  | { provided: false }
  | { provided: true; ok: false; response: NextResponse }
  | { provided: true; ok: true; lease: HarnessLeaseHeader } {
  const rawToken = req.headers.get(HARNESS_HEADER_LEASE_TOKEN);
  const rawFence = req.headers.get(HARNESS_HEADER_FENCE_TOKEN);

  if (rawToken === null && rawFence === null) {
    return { provided: false };
  }

  const leaseToken = rawToken?.trim() ?? '';
  const fenceStr = rawFence?.trim() ?? '';
  if (!LEASE_TOKEN_RE.test(leaseToken) || !FENCE_TOKEN_RE.test(fenceStr)) {
    return {
      provided: true,
      ok: false,
      response: harnessError(
        400,
        'validation_error',
        'INVALID_LEASE_HEADERS',
        '租约请求头格式无效，须同时提供合法的 leaseToken 与正整数 fenceToken',
      ),
    };
  }

  const fenceToken = Number(fenceStr);
  if (!Number.isSafeInteger(fenceToken) || fenceToken <= 0) {
    return {
      provided: true,
      ok: false,
      response: harnessError(
        400,
        'validation_error',
        'INVALID_LEASE_HEADERS',
        'fenceToken 必须为有效的正整数',
      ),
    };
  }

  return {
    provided: true,
    ok: true,
    lease: { leaseToken, fenceToken },
  };
}
