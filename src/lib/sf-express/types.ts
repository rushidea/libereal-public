import type {
  AdminTrackingDiagnosticView,
  CustomerLogisticsShipment,
  CustomerTrackingSummary,
  LogisticsDirection,
  LogisticsDisplayStage,
  LogisticsEmptyReason,
  LogisticsExceptionCategory,
  TrackingNodeView,
  UnifiedRawRouteNode,
} from '@/lib/logistics/types';

export type SfEnv = 'sandbox' | 'production';

export type SfDirection = LogisticsDirection;
export type SfDisplayStage = LogisticsDisplayStage;
export type SfEmptyReason = LogisticsEmptyReason;
export type SfExceptionCategory = LogisticsExceptionCategory;
export type SfRawRouteNode = UnifiedRawRouteNode;
export type SfTrackingNodeView = TrackingNodeView;

export type SfRouteResponseItem = {
  mailNo: string;
  routes: SfRawRouteNode[];
};

export type {
  AdminTrackingDiagnosticView,
  CustomerLogisticsShipment,
  CustomerTrackingSummary,
};
