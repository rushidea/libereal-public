export type SfEnv = 'sandbox' | 'production';

export type SfDirection = 'outbound' | 'inbound';

export type SfDisplayStage =
  | 'pending_pickup'
  | 'collected'
  | 'in_transit'
  | 'delivering'
  | 'signed'
  | 'exception'
  | 'voided';

export type SfEmptyReason =
  | 'not_collected_yet'
  | 'phone_mismatch_or_no_permission'
  | 'expired_over_90d';

export type SfExceptionCategory =
  | 'carrier_exception'
  | 'pickup_overdue_24h'
  | 'transit_stagnant_48h'
  | 'sync_failed';

export type SfRawRouteNode = {
  acceptTime: string;
  acceptAddress?: string | null;
  opCode?: string | null;
  remark: string;
  firstStatusCode?: string | null;
  secondaryStatusCode?: string | null;
  reasonCode?: string | null;
  reasonRemark?: string | null;
};

export type SfRouteResponseItem = {
  mailNo: string;
  routes: SfRawRouteNode[];
};

export type SfTrackingNodeView = {
  id: string;
  waybillNo: string;
  acceptTime: string;
  acceptAddress: string | null;
  opCode: string | null;
  remark: string;
  firstStatusCode: string | null;
  secondaryStatusCode: string | null;
  reasonCode: string | null;
  source: string;
};

export type CustomerTrackingSummary = {
  id: string;
  carrierCode: string;
  waybillNo: string;
  packageLabel: string | null;
  displayStage: SfDisplayStage;
  isFinalStatus: boolean;
  isException: boolean;
  latestRemark: string | null;
  latestAcceptAddress: string | null;
  latestAcceptTime: string | null;
  lastSyncAt: string | null;
  emptyReason: SfEmptyReason | null;
};

export type CustomerLogisticsShipment = {
  id: string;
  method: string;
  status: string;
  carrier: string | null;
  trackingNumber: string | null;
  pickupPoint: string | null;
  contactName: string | null;
  contactPhone: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  fulfillmentParcelStatus: string | null;
  isSfExpress: boolean;
  tracking: (CustomerTrackingSummary & {
    nodes: SfTrackingNodeView[];
  }) | null;
};

export type AdminTrackingDiagnosticView = CustomerTrackingSummary & {
  direction: SfDirection;
  orderId: string;
  shipmentId: string | null;
  fulfillmentParcelId: string | null;
  checkPhoneLast4: string | null;
  firstStatusCode: string | null;
  secondaryStatusCode: string | null;
  latestOpCode: string | null;
  exceptionReasonCode: string | null;
  nextSyncAt: string | null;
  syncFailCount: number;
  syncFailReason: string | null;
  shippedAt: string | null;
  nodes: SfTrackingNodeView[];
};
