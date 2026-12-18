import type {
  SfDisplayStage,
  SfEmptyReason,
  SfExceptionCategory,
  SfRawRouteNode,
} from './types';

export const SF_STAGE_LABELS: Record<SfDisplayStage, string> = {
  pending_pickup: '待揽收',
  collected: '已揽收',
  in_transit: '运输中',
  delivering: '派送中',
  signed: '已签收',
  exception: '异常待处理',
  voided: '已取消/作废',
};

export const SF_STAGE_ORDER: Record<SfDisplayStage, number> = {
  exception: 0,
  pending_pickup: 1,
  collected: 2,
  in_transit: 3,
  delivering: 4,
  voided: 5,
  signed: 6,
};

export const SF_EXCEPTION_CATEGORY_LABELS: Record<SfExceptionCategory, string> = {
  carrier_exception: '承运商异常',
  pickup_overdue_24h: '超24h未揽收',
  transit_stagnant_48h: '超48h无更新',
  sync_failed: '同步失败',
};

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

type FirstStatusEntry = {
  stage: SfDisplayStage;
  isFinal: boolean;
  isException: boolean;
  label: string;
};

/**
 * SF Express official firstStatusCode mapping (calibrated against developSupport/734349).
 * Primary status classification uses firstStatusCode + secondaryStatusCode,
 * with opCode, reasonCode, and remark acting as refinement/exception signals.
 */
export const SF_FIRST_STATUS_MAP: Record<string, FirstStatusEntry> = {
  '7': { stage: 'pending_pickup', isFinal: false, isException: false, label: '待揽收' },
  '10': { stage: 'pending_pickup', isFinal: false, isException: false, label: '仓库处理中' },
  '1': { stage: 'collected', isFinal: false, isException: false, label: '已揽收' },
  '2': { stage: 'in_transit', isFinal: false, isException: false, label: '运送中' },
  '3': { stage: 'delivering', isFinal: false, isException: false, label: '派送中' },
  '11': { stage: 'delivering', isFinal: false, isException: false, label: '待取件' },
  '4': { stage: 'signed', isFinal: true, isException: false, label: '已签收' },
  '13': { stage: 'exception', isFinal: false, isException: true, label: '待派送/异常' },
  '5': { stage: 'voided', isFinal: true, isException: false, label: '已作废' },
  '6': { stage: 'voided', isFinal: true, isException: false, label: '已取消' },
};

const PENDING_PICKUP_OP_CODES = new Set(['127', '138', '201', '202', '205', '206', '646', '647', '651', '655']);
const COLLECTED_OP_CODES = new Set(['43', '46', '50', '51', '54', '129', '135', '141', '188', '607', '701', '950']);
const IN_TRANSIT_OP_CODES = new Set([
  '14', '15', '16', '17', '18', '30', '31', '36', '105', '106', '230', '231',
  '604', '605', '606', '610', '612', '613', '614', '616', '621', '626', '649', '656',
]);
const DELIVERING_OP_CODES = new Set([
  '34', '44', '122', '123', '125', '126', '151', '152', '153', '154',
  '204', '211', '218', '229', '630', '632', '634', '642', '657', '681', '933',
]);
const SIGNED_OP_CODES = new Set(['80', '128', '658', '935', '980']);
const EXCEPTION_OP_CODES = new Set(['33', '70', '77', '114', '121', '306', '611', '934']);
const VOIDED_OP_CODES = new Set(['64', '207', '660', '900', '999']);

export type ResolvedNodeClassification = {
  stage: SfDisplayStage;
  isFinalStatus: boolean;
  isException: boolean;
};

export function classifySfNode(node: Pick<
  SfRawRouteNode,
  'firstStatusCode' | 'secondaryStatusCode' | 'opCode' | 'reasonCode' | 'remark'
>): ResolvedNodeClassification {
  const first = node.firstStatusCode?.trim() || '';
  const secondary = node.secondaryStatusCode?.trim() || '';
  const op = node.opCode?.trim() || '';
  const reason = node.reasonCode?.trim() || '';
  const remark = node.remark || '';

  // 1. Special handling for SF opCode 8000 (yellow bill / voided / lost / seized)
  if (op === '8000') {
    if (reason === '2' || /作废/.test(remark)) {
      return { stage: 'voided', isFinalStatus: true, isException: false };
    }
    if (reason === '5' || reason === '6' || /遗失|扣件|异常/.test(remark)) {
      return { stage: 'exception', isFinalStatus: false, isException: true };
    }
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  // 2. Hive-box pickup success (opCode 128) is a real delivery even when SF groups under 6/601
  if (op === '128' || (SIGNED_OP_CODES.has(op) && !/取消|作废/.test(remark))) {
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  // 3. Voided / cancelled / returned terminal states
  if (
    first === '5' ||
    first === '6' ||
    VOIDED_OP_CODES.has(op) ||
    ((op === '33' || op === '77') && (reason === '79' || reason === '46' || reason === '55')) ||
    (op === '70' && reason === '46') ||
    /作废|订单取消|取消订单|退回给客户|已退回/.test(remark)
  ) {
    return { stage: 'voided', isFinalStatus: true, isException: false };
  }

  // 4. Signed (firstStatusCode 4 / secondaryStatusCode 401) unless remark indicates exception
  if (first === '4' || secondary === '401') {
    if (/遗失|扣件/.test(remark)) {
      return { stage: 'exception', isFinalStatus: false, isException: true };
    }
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  // 5. Locker / pickup-point awaiting pickup (firstStatusCode 11 / 1101) — not an exception
  if (first === '11' || secondary === '1101' || ((op === '33' || op === '70') && (reason === '83' || reason === '85'))) {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }

  // 6. Explicit carrier exceptions (firstStatusCode 13, stranded/problem opCodes, or non-empty reasonCode)
  if (
    first === '13' ||
    EXCEPTION_OP_CODES.has(op) ||
    (reason.length > 0 && reason !== '0') ||
    /滞留|异常|无法联系|拒收|破损|遗失/.test(remark)
  ) {
    return { stage: 'exception', isFinalStatus: false, isException: true };
  }

  // 7. Primary status codes (7/10 pending_pickup, 1 collected, 2 in_transit, 3 delivering)
  if (first && Object.hasOwn(SF_FIRST_STATUS_MAP, first)) {
    const mapped = SF_FIRST_STATUS_MAP[first]!;
    return { stage: mapped.stage, isFinalStatus: mapped.isFinal, isException: mapped.isException };
  }

  if (DELIVERING_OP_CODES.has(op)) {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }
  if (IN_TRANSIT_OP_CODES.has(op)) {
    return { stage: 'in_transit', isFinalStatus: false, isException: false };
  }
  if (COLLECTED_OP_CODES.has(op)) {
    return { stage: 'collected', isFinalStatus: false, isException: false };
  }
  if (PENDING_PICKUP_OP_CODES.has(op)) {
    return { stage: 'pending_pickup', isFinalStatus: false, isException: false };
  }

  if (/派送|派件|待取件/.test(remark)) {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }
  if (/已收取快件|揽收/.test(remark)) {
    return { stage: 'collected', isFinalStatus: false, isException: false };
  }
  if (/签收/.test(remark)) {
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  return { stage: 'in_transit', isFinalStatus: false, isException: false };
}

export type TrackingSummaryResolution = {
  displayStage: SfDisplayStage;
  isFinalStatus: boolean;
  isException: boolean;
  firstStatusCode: string | null;
  secondaryStatusCode: string | null;
  latestOpCode: string | null;
  latestRemark: string | null;
  latestAcceptAddress: string | null;
  latestAcceptTime: Date | null;
  exceptionReasonCode: string | null;
  emptyReason: SfEmptyReason | null;
};

export function resolveTrackingSummary(
  nodes: ReadonlyArray<SfRawRouteNode>,
  options: {
    shippedAt?: Date | null;
    now?: Date;
    hasPhoneLast4?: boolean;
    apiReportedPermissionIssue?: boolean;
  } = {},
): TrackingSummaryResolution {
  const now = options.now ?? new Date();
  const shippedAt = options.shippedAt ?? null;

  if (nodes.length === 0) {
    const over90Days = shippedAt ? now.getTime() - shippedAt.getTime() > NINETY_DAYS_MS : false;
    let emptyReason: SfEmptyReason = 'not_collected_yet';
    if (over90Days) {
      emptyReason = 'expired_over_90d';
    } else if (options.apiReportedPermissionIssue || !options.hasPhoneLast4) {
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
  const classified = classifySfNode(latest);
  const latestReason = latest.reasonCode?.trim() || null;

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
    exceptionReasonCode: classified.isException ? (latestReason || latest.opCode?.trim() || 'SF_EXCEPTION') : null,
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
): SfExceptionCategory | null {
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
  stages: ReadonlyArray<{ displayStage: SfDisplayStage; isException?: boolean }>,
): SfDisplayStage | null {
  if (stages.length === 0) return null;
  let winner = stages[0]!.displayStage;
  if (stages.some((item) => item.isException || item.displayStage === 'exception')) {
    return 'exception';
  }
  for (const item of stages) {
    if (SF_STAGE_ORDER[item.displayStage] < SF_STAGE_ORDER[winner]) {
      winner = item.displayStage;
    }
  }
  return winner;
}
