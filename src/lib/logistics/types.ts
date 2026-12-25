export type CarrierCode =
  | 'SF'
  | 'JD'
  | 'ZTO'
  | 'KYE'
  | 'YTO'
  | 'STO'
  | 'YD'
  | 'DBL'
  | 'EMS'
  | 'OTHER';

export type TrackingMode = 'api' | 'manual_link';

export type LogisticsDirection = 'outbound' | 'inbound';

export type LogisticsDisplayStage =
  | 'pending_pickup'
  | 'collected'
  | 'in_transit'
  | 'delivering'
  | 'signed'
  | 'exception'
  | 'voided';

export type LogisticsEmptyReason =
  | 'not_collected_yet'
  | 'phone_mismatch_or_no_permission'
  | 'expired_over_90d';

export type LogisticsExceptionCategory =
  | 'carrier_exception'
  | 'pickup_overdue_24h'
  | 'transit_stagnant_48h'
  | 'sync_failed';

export type UnifiedRawRouteNode = {
  acceptTime: string;
  acceptAddress?: string | null;
  opCode?: string | null;
  remark: string;
  firstStatusCode?: string | null;
  secondaryStatusCode?: string | null;
  reasonCode?: string | null;
  reasonRemark?: string | null;
};

export type AdapterQueryItem = {
  waybillNo: string;
  checkPhoneLast4?: string | null;
};

export type AdapterBatchResult = {
  routesByWaybill: Map<string, UnifiedRawRouteNode[]>;
  emptyReasonByWaybill: Map<string, { reasonCode: string[]; reasonRemark: string[] }>;
  apiResultCode: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  rateLimited: boolean;
  permissionIssue: boolean;
};

export type ResolvedNodeClassification = {
  stage: LogisticsDisplayStage;
  isFinalStatus: boolean;
  isException: boolean;
};

export interface CarrierAdapter {
  readonly code: CarrierCode;
  readonly maxBatchSize: number;
  readonly requiresPhoneLast4: boolean;
  isEnabled(): boolean;
  hasCredentials(): boolean;
  classifyNode(
    node: Pick<
      UnifiedRawRouteNode,
      'firstStatusCode' | 'secondaryStatusCode' | 'opCode' | 'reasonCode' | 'remark'
    >,
  ): ResolvedNodeClassification;
  queryRoutes(
    items: ReadonlyArray<AdapterQueryItem>,
    options?: { fetchImpl?: typeof fetch },
  ): Promise<AdapterBatchResult>;
}

export type CarrierMetadata = {
  code: CarrierCode;
  label: string;
  aliases: ReadonlyArray<string>;
  requiresPhoneLast4: boolean;
  apiIntegrated: boolean;
  queryUrlTemplate: string | null;
  envSwitchKey: string;
};

export type TrackingNodeView = {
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
  displayStage: LogisticsDisplayStage;
  isFinalStatus: boolean;
  isException: boolean;
  latestRemark: string | null;
  latestAcceptAddress: string | null;
  latestAcceptTime: string | null;
  lastSyncAt: string | null;
  emptyReason: LogisticsEmptyReason | null;
};

export type CustomerLogisticsShipmentItem = {
  orderItemId: string;
  catalogNumber: string;
  name: string;
  spec: string | null;
  quantity: number;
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
  carrierCode: CarrierCode;
  carrierLabel: string;
  trackingMode: TrackingMode;
  manualQueryUrl: string | null;
  items?: CustomerLogisticsShipmentItem[];
  tracking: (CustomerTrackingSummary & {
    nodes: TrackingNodeView[];
  }) | null;
};

export type AdminTrackingDiagnosticView = CustomerTrackingSummary & {
  direction: LogisticsDirection;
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
  nodes: TrackingNodeView[];
};

export type LogisticsExceptionListItem = {
  id: string;
  orderId: string;
  shipmentId: string | null;
  fulfillmentParcelId: string | null;
  direction: LogisticsDirection;
  carrierCode: CarrierCode;
  carrierLabel: string;
  waybillNo: string;
  packageLabel: string | null;
  checkPhoneLast4: string | null;
  displayStage: LogisticsDisplayStage;
  category: LogisticsExceptionCategory;
  latestRemark: string | null;
  latestAcceptAddress: string | null;
  latestAcceptTime: string | null;
  lastSyncAt: string | null;
  syncFailCount: number;
  syncFailReason: string | null;
  emptyReason: string | null;
  shippedAt: string | null;
};
