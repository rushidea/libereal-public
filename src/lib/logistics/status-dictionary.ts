import type {
  CarrierAdapter,
  LogisticsDisplayStage,
  LogisticsEmptyReason,
  LogisticsExceptionCategory,
  ResolvedNodeClassification,
  UnifiedRawRouteNode,
} from './types';

export const LOGISTICS_STAGE_LABELS: Record<LogisticsDisplayStage, string> = {
  pending_pickup: '待揽收',
  collected: '已揽收',
  in_transit: '运输中',
  delivering: '派送中',
  signed: '已签收',
  exception: '异常待处理',
  voided: '已取消/作废',
};

export const LOGISTICS_STAGE_ORDER: Record<LogisticsDisplayStage, number> = {
  exception: 0,
  pending_pickup: 1,
  collected: 2,
  in_transit: 3,
  delivering: 4,
  voided: 5,
  signed: 6,
};

export const LOGISTICS_EXCEPTION_CATEGORY_LABELS: Record<LogisticsExceptionCategory, string> = {
  carrier_exception: '承运商异常',
  pickup_overdue_24h: '超24h未揽收',
  transit_stagnant_48h: '超48h无更新',
  sync_failed: '同步失败',
};

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

export type TrackingSummaryResolution = {
  displayStage: LogisticsDisplayStage;
  isFinalStatus: boolean;
  isException: boolean;
  firstStatusCode: string | null;
  secondaryStatusCode: string | null;
  latestOpCode: string | null;
  latestRemark: string | null;
  latestAcceptAddress: string | null;
  latestAcceptTime: Date | null;
  exceptionReasonCode: string | null;
  emptyReason: LogisticsEmptyReason | null;
};

export function defaultClassifyRouteNode(
  node: Pick<
    UnifiedRawRouteNode,
    'firstStatusCode' | 'secondaryStatusCode' | 'opCode' | 'reasonCode' | 'remark'
  >,
): ResolvedNodeClassification {
  const remark = node.remark || '';
  if (/作废|订单取消|取消订单|退回给客户|已退回/.test(remark)) {
    return { stage: 'voided', isFinalStatus: true, isException: false };
  }
  if (/滞留|异常|无法联系|拒收|破损|遗失/.test(remark)) {
    return { stage: 'exception', isFinalStatus: false, isException: true };
  }
  if (/签收/.test(remark)) {
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }
  if (/派送|派件|待取件/.test(remark)) {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }
  if (/已收取快件|揽收/.test(remark)) {
    return { stage: 'collected', isFinalStatus: false, isException: false };
  }
  return { stage: 'in_transit', isFinalStatus: false, isException: false };
}

export function resolveCarrierTrackingSummary(
  nodes: ReadonlyArray<UnifiedRawRouteNode>,
  options: {
    shippedAt?: Date | null;
    now?: Date;
    hasPhoneLast4?: boolean;
    requiresPhoneLast4?: boolean;
    apiReportedPermissionIssue?: boolean;
    classifyNode?: CarrierAdapter['classifyNode'];
    carrierCode?: string;
  } = {},
): TrackingSummaryResolution {
  const now = options.now ?? new Date();
  const shippedAt = options.shippedAt ?? null;
  const requiresPhoneLast4 = options.requiresPhoneLast4 ?? true;

  if (nodes.length === 0) {
    const over90Days = shippedAt ? now.getTime() - shippedAt.getTime() > NINETY_DAYS_MS : false;
    let emptyReason: LogisticsEmptyReason = 'not_collected_yet';
    if (over90Days) {
      emptyReason = 'expired_over_90d';
    } else if (options.apiReportedPermissionIssue || (requiresPhoneLast4 && !options.hasPhoneLast4)) {
      emptyReason = 'phone_mismatch_or_no_permission';
    }

    return {
      displayStage: 'pending_pickup',
      isFinalStatus: over90Days,
      isException: false,
      firstStatusCode: null,
      secondaryStatusCode: null,
      latestOpCode: null,
      latestRemark: null,
      latestAcceptAddress: null,
      latestAcceptTime: null,
      exceptionReasonCode: null,
      emptyReason,
    };
  }

  const sorted = [...nodes].sort(
    (a, b) => new Date(a.acceptTime).getTime() - new Date(b.acceptTime).getTime(),
  );
  const latest = sorted[sorted.length - 1]!;
  const classifier = options.classifyNode ?? defaultClassifyRouteNode;
  const classified = classifier(latest);
  const latestReason = latest.reasonCode?.trim() || null;
  const fallbackExceptionCode = `${options.carrierCode || 'CARRIER'}_EXCEPTION`;

  return {
    displayStage: classified.stage,
    isFinalStatus: classified.isFinalStatus,
    isException: classified.isException,
    firstStatusCode: latest.firstStatusCode?.trim() || null,
    secondaryStatusCode: latest.secondaryStatusCode?.trim() || null,
    latestOpCode: latest.opCode?.trim() || null,
    latestRemark: latest.remark || null,
    latestAcceptAddress: latest.acceptAddress?.trim() || null,
    latestAcceptTime: new Date(latest.acceptTime),
    exceptionReasonCode: classified.isException
      ? (latestReason || latest.opCode?.trim() || fallbackExceptionCode)
      : null,
    emptyReason: null,
  };
}

export function computeStagnationCategory(
  tracking: {
    displayStage: string;
    isFinalStatus: boolean;
    isException: boolean;
    syncFailCount: number;
    latestAcceptTime: Date | string | null;
    shippedAt: Date | string | null;
    createdAt?: Date | string | null;
  },
  now = new Date(),
): LogisticsExceptionCategory | null {
  if (tracking.isException || tracking.displayStage === 'exception') {
    return 'carrier_exception';
  }
  if (tracking.isFinalStatus) {
    return null;
  }
  if (tracking.syncFailCount >= 3) {
    return 'sync_failed';
  }

  const nowMs = now.getTime();
  const baseDate = tracking.shippedAt ?? tracking.createdAt ?? null;
  const baseMs = baseDate ? new Date(baseDate).getTime() : null;

  if (tracking.displayStage === 'pending_pickup' && baseMs && nowMs - baseMs > TWENTY_FOUR_HOURS_MS) {
    return 'pickup_overdue_24h';
  }

  const lastActivity = tracking.latestAcceptTime ?? baseDate;
  const lastActivityMs = lastActivity ? new Date(lastActivity).getTime() : null;
  if (
    ['collected', 'in_transit', 'delivering'].includes(tracking.displayStage) &&
    lastActivityMs &&
    nowMs - lastActivityMs > FORTY_EIGHT_HOURS_MS
  ) {
    return 'transit_stagnant_48h';
  }

  return null;
}

export function aggregateOrderLogisticsStage(
  stages: ReadonlyArray<{ displayStage: LogisticsDisplayStage; isException?: boolean }>,
): LogisticsDisplayStage | null {
  if (stages.length === 0) return null;
  let winner = stages[0]!.displayStage;
  if (stages.some((item) => item.isException || item.displayStage === 'exception')) {
    return 'exception';
  }
  for (const item of stages) {
    if (LOGISTICS_STAGE_ORDER[item.displayStage] < LOGISTICS_STAGE_ORDER[winner]) {
      winner = item.displayStage;
    }
  }
  return winner;
}
