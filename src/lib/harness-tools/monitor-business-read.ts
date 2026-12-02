import { NextRequest, NextResponse } from 'next/server';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { PurchaseError } from '@/lib/purchase-terms';
import type { MonitorDomain } from './auth';
import { getMonitorAfterSaleSummary } from './business-after-sale';
import { getMonitorFinanceSummary } from './business-finance';
import { getFulfillmentState } from './business-fulfillment';
import { getMonitorOrderSummary, getMonitorPricingSummary } from './business-order-pricing';
import { getPurchaseWorkspaceForHarness } from './business-purchase';
import { HarnessServiceError } from './inquiry-tools-service';
import { businessHeader, businessPolicy, businessReadAuthority } from './monitor-business-grant';
import {
  boundedText, consumeMonitorTicket, machineIdentity, monitorError, monitorFail, monitorHeaders, objectFields, requireMonitorTicket, validLifetime,
} from './monitor-workspace-authorization';
import { SUPERVISOR_STAGING_ORIGIN } from './supervisor-grant';

async function projectedRead(domain: MonitorDomain, id: string, includeFinance: boolean) {
  switch (domain) {
    case 'pricing': return getMonitorPricingSummary(id);
    case 'order': return getMonitorOrderSummary(id);
    case 'finance': return getMonitorFinanceSummary(id);
    case 'after_sale': return getMonitorAfterSaleSummary(id, includeFinance);
    case 'purchase': {
      const { data } = await getPurchaseWorkspaceForHarness(id);
      return { orderStatus: data.orderStatus, currency: 'CNY', requirementCount: data.lines.length,
        purchaseOrderCount: data.purchases.length, pendingApprovalCount: data.purchases.filter(po => po.status === 'draft' || po.needsFundingReapproval).length,
        supplyExceptionCount: data.purchases.flatMap(po => po.incidents).filter(incident => incident.status === 'open').length };
    }
    case 'fulfillment': {
      const { data } = await getFulfillmentState(id);
      const events = data.parcels.flatMap(parcel => parcel.events);
      return { orderStatus: data.orderStatus, packageCount: data.parcels.length,
        directShipmentCount: data.parcels.filter(parcel => parcel.route === 'supplier_to_customer').length,
        warehouseReceiptCount: events.filter(event => event.physicalReceipt && event.kind === 'warehouse_receipt').length,
        signedDeliveryCount: events.filter(event => event.physicalReceipt && event.kind === 'customer_delivery').length,
        carrierNoticeCount: events.filter(event => event.carrierReported).length };
    }
  }
}
export async function readMonitorBusiness(request: NextRequest, requestedDomain: string, id: string) {
  try {
    if (request.method !== 'GET') monitorFail(405, 'monitor_method_forbidden');
    // Verify authority before looking up an object, parsing a conditional version or disclosing any object state.
    const authority = await businessReadAuthority(request, requestedDomain, id);
    const { domain } = authority;
    if (request.nextUrl.search || request.body || request.headers.has('transfer-encoding')
      || (request.headers.has('content-length') && request.headers.get('content-length') !== '0')) monitorFail(400, 'invalid_monitor_request');
    const expected = request.headers.get('if-match');
    if (expected !== null && !/^"[a-f0-9]{64}"$/.test(expected)) monitorFail(400, 'invalid_monitor_version');
    // Reserve synchronously before the first business SELECT. A lost response or failed read requires fresh confirmation.
    consumeMonitorTicket(authority.grantId);
    const result = await projectedRead(domain, id, authority.auth.permissions.includes('finance.read'))
      .then(data => ({ data } as const))
      .catch((error: unknown) => {
        if ((error instanceof HarnessServiceError || error instanceof PurchaseError) && (error.status === 404 || error.status === 409)) {
          return { status: error.status } as const;
        }
        throw error;
      });
    const fresh = await businessReadAuthority(request, domain, id);
    if (!validLifetime(fresh.issuedAt, fresh.expiresAt, 600000)) monitorFail(403, 'monitor_business_proof_rejected');
    if ('status' in result) monitorFail(result.status, result.status === 404 ? 'monitor_object_not_found' : 'monitor_object_version_changed');
    const { data } = result;
    const { tool, objectKind } = businessPolicy[domain];
    // The version cannot reveal a change to a sibling case or to financial fields hidden from this actor.
    const objectVersion = pricingContentHash({ domain, objectKind, objectId: id, data });
    if (expected && expected !== '"' + objectVersion + '"') monitorFail(409, 'monitor_object_version_changed');
    return NextResponse.json({ schemaVersion: 2, tool, domain, objectKind, objectId: id, objectVersion, siteOrigin: SUPERVISOR_STAGING_ORIGIN,
      environment: 'staging', region: fresh.region, readAt: new Date().toISOString(), source: 'website_authoritative_read',
      completeness: 'projected', data }, { headers: { ...monitorHeaders, ETag: '"' + objectVersion + '"' } });
  } catch (error) { return monitorError(error); }
}

export async function authorizeMonitorBusinessSummary(request: NextRequest, domain: string, id: string) {
  try {
    if (request.method !== 'POST') monitorFail(405, 'monitor_method_forbidden');
    if (request.nextUrl.search) monitorFail(400, 'invalid_monitor_request');
    if (request.body) {
      machineIdentity(request, 'supervisor.business.read', [businessHeader]);
      const raw = await boundedText(request, 128, { preserveBom: true });
      if (raw.length) {
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          monitorFail(400, 'invalid_monitor_request');
        }
        let body: unknown;
        try { body = JSON.parse(raw); } catch { monitorFail(400, 'invalid_monitor_request'); }
        if (!objectFields(body, [])) monitorFail(400, 'invalid_monitor_request');
      }
    } else if (request.headers.has('transfer-encoding')
      || (request.headers.has('content-length') && request.headers.get('content-length') !== '0')) {
      monitorFail(400, 'invalid_monitor_request');
    }

    // Recheck after the last body byte so a slow request cannot outlive a revoked grant or session.
    const { auth, grantId } = await businessReadAuthority(request, domain, id);
    requireMonitorTicket(grantId);
    return NextResponse.json({ ok: true, authorized: true, grantId, actorId: auth.actorId,
      permissionVersion: auth.permissionVersion, checkedAt: new Date().toISOString() }, { headers: monitorHeaders });
  } catch (error) { return monitorError(error); }
}
