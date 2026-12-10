import type { Prisma } from '@prisma/client';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import { getAdminPermissions, type AdminPermissionUser } from '@/lib/admin-user-permissions';
import { isHarnessDigest, isMonitorId, isMonitorRegion, sha256Hex } from './auth';
import type { BrainDraftActionCode } from './brain-actions';
import type { previewBrainDraftInTransaction } from './brain-drafts';
import { brainDraftFactKeys } from './brain-draft-policy';
import { BrainWriteError, type BrainWriteAuthority, type BrainWriteInput } from './brain-write-contract';

export const BRAIN_REVIEW_TASK_TYPE = 'harness.brain.review';
export const BRAIN_REVIEW_TASK_PREFIX = BRAIN_REVIEW_TASK_TYPE + '.';

type Area = 'inquiries' | 'orders' | 'purchases' | 'finance' | 'after-sales';
type ReviewSpec = {
  objective: string;
  reason: string;
  nextStep: string;
  area: Area;
  permission: readonly AdminPermissionKey[];
};

const reviewSpecs = {
  prepare_quote_draft: {
    objective: '报价草稿', reason: '网站已核算拟报价的商品和金额。询价经办人还需确认后才能准备正式报价。',
    nextStep: '打开原询价，核对报价范围和依据，再按网站原流程办理。', area: 'inquiries', permission: ['inquiries.read', 'inquiries.write'],
  },
  prepare_supplier_review: {
    objective: '供应商书面询价', reason: '网站已核对需要供应商书面回复的商品和数量。经办人负责确认询价范围。',
    nextStep: '打开原询价，在供应商书面询价区准备人工办理。', area: 'inquiries', permission: ['inquiries.read', 'inquiries.write'],
  },
  prepare_merchant_approval: {
    objective: '商家接单复核', reason: '网站已核对接单条件。正式确认后才会按订单条件占用授信和库存。',
    nextStep: '打开原订单，重新核对金额、付款和库存，再按网站原流程确认接单。', area: 'orders', permission: ['orders.read', 'orders.write'],
  },
  prepare_purchase_order: {
    objective: '备采复核', reason: '网站已核对待备采商品和前置条件。经办人需在原单核对采购条款后准备备采明细。',
    nextStep: '打开原订单的采购记录，核对条款，再按网站原流程办理备采。', area: 'purchases', permission: ['purchases.read', 'purchases.write'],
  },
  prepare_supplier_payment: {
    objective: '供应商付款复核', reason: '网站已核对拟付款金额和既有采购批准。付款和登记仍需各自的原始凭据。',
    nextStep: '打开原订单的采购记录，核对付款条件及凭据，再按原流程办理。', area: 'purchases', permission: ['purchases.read', 'purchases.pay'],
  },
  prepare_supply_change: {
    objective: '供货变化复核', reason: '网站已核对采购单和受影响的商品数量。经办人还需核实书面来源。',
    nextStep: '打开原订单的采购记录，凭供应商材料确认变化和影响范围。', area: 'purchases', permission: ['purchases.read', 'purchases.write'],
  },
  prepare_fulfillment_event: {
    objective: '履约凭据复核', reason: '网站已核对拟发运或签收的商品范围。实际流转须凭原始记录登记。',
    nextStep: '打开原订单的履约明细，对照发运或签收凭据后办理。', area: 'orders', permission: ['orders.read', 'orders.write'],
  },
  prepare_finance_action: {
    objective: '财务依据复核', reason: '网站已核对拟办理的财务事项。入账或开票登记仍须具名核对原始财务凭据。',
    nextStep: '打开原订单的票款记录，在网站原流程核对并办理。', area: 'finance', permission: ['finance.read', 'finance.write'],
  },
  'prepare_after_sale_action.physical': {
    objective: '售后实物复核', reason: '网站已核对拟办理的售后范围。实际退换或补发仍须按原案凭据办理。',
    nextStep: '打开原订单的售后案件，核对实物凭据和既有批准，再登记办理结果。', area: 'after-sales', permission: ['orders.read', 'orders.write'],
  },
  'prepare_after_sale_action.refund': {
    objective: '售后退款复核', reason: '网站已核对拟退款金额与原批准范围。退款仍须遵循原案的独立审批和付款核对。',
    nextStep: '打开原订单的售后案件，按现有退款流程核对原付款和批准。', area: 'after-sales', permission: ['finance.read', 'finance.write'],
  },
} as const satisfies Record<string, ReviewSpec>;

type ReviewKey = keyof typeof reviewSpecs;
type Draft = Awaited<ReturnType<typeof previewBrainDraftInTransaction>>;
type Fact = number | boolean | null;
type SourceReference = { label: string; id: string; quantity?: number };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function hasReviewKey(key: string): key is ReviewKey { return Object.hasOwn(reviewSpecs, key); }

function reviewKey(code: BrainDraftActionCode, intent?: unknown): ReviewKey | null {
  if (code === 'prepare_after_sale_action') return code + (record(intent).action === 'refund' ? '.refund' : '.physical') as ReviewKey;
  return hasReviewKey(code) ? code : null;
}

export function hasBrainReview(code: BrainDraftActionCode) { return reviewKey(code) !== null; }

export function brainReviewSpec(input: BrainWriteInput) {
  const key = reviewKey(input.action.actionCode, input.params.intent);
  if (!key) return null;
  const spec = reviewSpecs[key];
  const operation = reviewOperation(input);
  return { ...spec, objective: operation ? spec.objective + '（' + operationLabels[operation] + '）' : spec.objective };
}

function hasPermissions(permissions: readonly AdminPermissionKey[], spec: ReviewSpec) {
  return permissions.includes('admin.access') && spec.permission.every(permission => permissions.includes(permission));
}

export function permittedBrainReviewTypes(permissions: readonly AdminPermissionKey[]) {
  return Object.entries(reviewSpecs).flatMap(([key, spec]) => hasPermissions(permissions, spec) ? [BRAIN_REVIEW_TASK_PREFIX + key] : []);
}

export async function assertBrainReviewPermission(db: Prisma.TransactionClient, input: BrainWriteInput, user: AdminPermissionUser) {
  const spec = brainReviewSpec(input);
  if (!spec || !hasPermissions(await getAdminPermissions(user, db), spec)) {
    throw new BrainWriteError(403, 'forbidden', 'BRAIN_YUBIKEY_FORBIDDEN', '签批人尚无网站该业务的经办权限。');
  }
}

const referenceLabels = ['询价明细', '采购单', '订单商品行', '包裹', '包裹商品行', '来源签收记录', '开票安排', '回款依据摘要', '售后处置记录', '补发批准'] as const;
function sourceReferences(input: BrainWriteInput) {
  const references: SourceReference[] = [];
  const add = (label: typeof referenceLabels[number], id: unknown, quantity?: unknown) => {
    if (isMonitorId(id)) references.push({ label, id,
      ...(typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0 ? { quantity } : {}) });
  };
  const { params } = input;
  const intent = record(params.intent);
  add('询价明细', params.inquiryItemId, params.quantity);
  add('采购单', params.purchaseOrderId ?? intent.purchaseOrderId);
  add('包裹', intent.parcelId);
  add('包裹商品行', intent.parcelLineId, intent.quantity);
  add('开票安排', intent.planId);
  add('回款依据摘要', intent.receiptKey);
  add('售后处置记录', intent.resolutionId);
  add('补发批准', intent.resendApprovalId);
  const lines = params.lineOverrides ?? params.affectedLines ?? intent.lines;
  if (Array.isArray(lines)) {
    for (const item of lines) {
      const line = record(item);
      add('询价明细', line.inquiryItemId, line.quantity);
      add('订单商品行', line.orderItemId, line.quantity);
      add('包裹商品行', line.parcelLineId, line.quantity);
      add('采购单', line.purchaseOrderId);
      add('来源签收记录', line.sourceReceiptId);
    }
  }
  return references;
}

const operationLabels: Readonly<Record<string, string>> = {
  dispatch: '发运', warehouse_receipt: '仓库签收', customer_delivery: '客户签收',
  allocate_receipt: '回款分配', invoice: '开票登记', reconcile_supplier: '供应商对账',
  return: '退货', exchange: '换货', resend: '补发', refund: '退款',
  delay: '延期', unavailable: '缺货', price: '价格变化', other: '其他供货变化',
};

function reviewOperation(input: BrainWriteInput) {
  const operation = record(input.params.intent).action ?? input.params.changeKind;
  return typeof operation === 'string' && Object.hasOwn(operationLabels, operation) ? operation : undefined;
}

export async function createBrainReviewTask(db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority, draft: Draft) {
  const key = reviewKey(input.action.actionCode, input.params.intent);
  if (!key) throw new BrainWriteError(409, 'awaiting_human', 'BRAIN_ACTION_NOT_ADMITTED', '请到网站核对原单据并办理。');
  const dedupeKey = BRAIN_REVIEW_TASK_PREFIX + sha256Hex(JSON.stringify([input.subjectKind, input.subjectId, input.action.actionCode,
    input.afterSaleCaseId ?? null, input.objectVersion, input.actionHash]));
  const type = BRAIN_REVIEW_TASK_PREFIX + key;
  const prior = await db.backgroundTask.findUnique({ where: { dedupeKey } });
  identity.assertCurrent();
  if (prior) {
    const existing = record(JSON.parse(prior.payload));
    if (prior.type !== type || existing.region !== identity.region || existing.actionHash !== input.actionHash) {
      throw new BrainWriteError(409, 'idempotency_conflict', 'BRAIN_IDEMPOTENCY_CONFLICT', '原待办的范围已变化，请到网站核对。');
    }
    return prior.id;
  }
  const task = await db.backgroundTask.create({ data: {
    type, status: 'awaiting_human', dedupeKey, maxAttempts: 1,
    payload: JSON.stringify({
      subjectId: input.subjectId, afterSaleCaseId: input.afterSaleCaseId, region: identity.region,
      objectVersion: input.objectVersion, actionHash: input.actionHash, facts: draft.facts,
      references: sourceReferences(input), operation: reviewOperation(input),
    }),
  }, select: { id: true } });
  return task.id;
}

const factLabels: Readonly<Record<string, string>> = {
  lineCount: '明细数', pricedLineCount: '已核价明细数', missingCount: '待补资料数', warningCount: '待核对项数',
  pricedSubtotal: '已核价小计（元）', quantity: '商品数量', reviewableCount: '可核对明细数', pendingCount: '待人工核对项数',
  confirmedCount: '已核对项数', totalAmount: '订单金额（元）', itemCount: '订单商品行数', paid: '已收款',
  receivablePosted: '已登记应收', creditShortfall: '授信缺口（元）', amountCents: '拟办理金额（分）', dueCents: '应付余额（分）',
  requirementCount: '既有备采明细数', candidateCount: '本次待备采明细数', missingTermCount: '待核对采购条款数',
  paidCents: '已付金额（分）', affectedLineCount: '受影响商品行数', packageCount: '包裹数', signedDeliveryCount: '已签收包裹数',
  allocatedAmount: '已分配回款（元）', unallocatedAmount: '待分配回款（元）', issuableCents: '可开票金额（分）',
  receiptRemainingAfterCents: '分配后回款余额（分）', returnPackageReceived: '已签收退件',
  approvalRemainingCents: '原批准可用退款金额（分）', verifiedPaidCents: '已核实付款（分）',
};

export type BrainReviewTaskView = {
  headline: string; reason: string; nextStep: string; href: string;
  facts: Array<{ label: string; value: Exclude<Fact, null> }>; references: SourceReference[];
};

/** Admin sees a strict projection of the server-owned task, never raw payload, assertions or inbound text. */
export function projectBrainReviewTask(task: { type: string; payload: string }): BrainReviewTaskView | null {
  const key = task.type.startsWith(BRAIN_REVIEW_TASK_PREFIX) ? task.type.slice(BRAIN_REVIEW_TASK_PREFIX.length) : '';
  if (!hasReviewKey(key)) return null;
  try {
    const value = record(JSON.parse(task.payload));
    if (!isMonitorId(value.subjectId) || !isMonitorRegion(value.region)
      || !isHarnessDigest(value.objectVersion) || !isHarnessDigest(value.actionHash)) return null;
    const spec = reviewSpecs[key];
    const code = key.split('.')[0] as BrainDraftActionCode;
    const inputFacts = record(value.facts);
    const facts = brainDraftFactKeys[code].flatMap(field => {
      const fact = inputFacts[field];
      const label = Object.hasOwn(factLabels, field) ? factLabels[field] : null;
      return label && (typeof fact === 'boolean' || typeof fact === 'number' && Number.isFinite(fact)) ? [{ label, value: fact }] : [];
    });
    const references: SourceReference[] = Array.isArray(value.references) ? value.references.slice(0, 400).flatMap(raw => {
      const reference = record(raw);
      const label = referenceLabels.find(item => item === reference.label);
      const id = reference.id;
      const quantity = reference.quantity;
      return label && isMonitorId(id) ? [{ label, id, ...(typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0 ? { quantity } : {}) }] : [];
    }) : [];
    if (isMonitorId(value.afterSaleCaseId) && spec.area === 'after-sales') {
      references.unshift({ label: '售后案件', id: value.afterSaleCaseId });
    }
    const operation = typeof value.operation === 'string' && Object.hasOwn(operationLabels, value.operation) ? operationLabels[value.operation] : null;
    const parameter = spec.area === 'inquiries' ? 'inquiryId' : 'orderId';
    return { headline: operation ? spec.objective + '（' + operation + '）' : spec.objective,
      reason: spec.reason, nextStep: spec.nextStep, href: '/admin/' + spec.area + '?' + parameter + '=' + encodeURIComponent(value.subjectId),
      facts, references };
  } catch { return null; }
}
