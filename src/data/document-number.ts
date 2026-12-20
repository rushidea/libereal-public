/**
 * 统一业务单据编号规则（方案 A：共享案号根 + 8 位上海日期 + 4 位无混淆短码）。
 *
 * 格式规范：
 * - 询价单：`INQ-YYYYMMDD-XXXX`
 * - 直购 / 后台代客订单：`ORD-YYYYMMDD-XXXX`
 * - 询价转订单：`ORD-YYYYMMDD-XXXX-N`（`N` 为 `inquiryOrderSeq`，从 1 起）
 *   - 旧随机询价 `INQ-XXXXXXXX` 转新订单：`ORD-XXXXXXXX-N`
 *   - 其他历史询价（如 `id_<uuid>`）转新订单：`ORD-YYYYMMDD-XXXX-N`
 * - 采购单：`PO-<订单主体>-NN`（如 `PO-20261221-7K3M-1-01`、`PO-20261221-9P4X-01`）
 * - 售后单：`AS-<订单主体>-NN`（如 `AS-20261221-7K3M-1-01`、`AS-20261221-9P4X-01`）
 *
 * 历史主键 `id` 不改写；本模块只定义新编号的生成、衍生、序号递增与兼容判断。
 */

/**
 * 去掉易与数字混淆的 I、O、0、1，共 32 字符；256 可被 32 整除，取模无偏差。
 */
export const DOCUMENT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 每段随机短码长度：32^4 = 1,048,576 / 天。 */
export const DOCUMENT_CODE_LENGTH = 4;

/** 东八区（Asia/Shanghai）固定偏移毫秒数。 */
export const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 编号唯一冲突时的最大重试次数（含第一次）。 */
export const DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS = 5;

export type DocumentCodeToken = (length: number) => string;
export type ChildDocumentPrefix = 'PO' | 'AS';

const CODE_CHARS = 'A-HJ-NP-Z2-9';
const DOCUMENT_CODE_PATTERN = new RegExp(`^[${DOCUMENT_CODE_ALPHABET}]{${DOCUMENT_CODE_LENGTH}}$`);
const NEW_INQUIRY_ROOT_PATTERN = new RegExp(`^INQ-(\\d{8}-[${CODE_CHARS}]{4})$`);
const LEGACY_INQUIRY_ROOT_PATTERN = new RegExp(`^INQ-([${CODE_CHARS}]{8})$`);
const NEW_ORDER_BODY_PATTERN = new RegExp(`^ORD-(\\d{8}-[${CODE_CHARS}]{4}(?:-\\d+)?)$`);
const LEGACY_DAILY_ORDER_BODY_PATTERN = /^ORD-(\d{8}-\d{3,8})$/;
const LEGACY_LINKED_ORDER_BODY_PATTERN = new RegExp(`^(?:ORD|INQ)-([${CODE_CHARS}]{8}-[A-HJ-NP-Z2-90-9]{1,4})$`);
const LEGACY_ORDER_SUFFIX_PATTERN = new RegExp(`^[${CODE_CHARS}]{4}$`);
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const TRAILING_SEQ_PATTERN = /-(\d{2,6})$/;
const LEGACY_UUID_CHILD_PATTERN = /^(?:PO|AS)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 按上海时区返回 8 位日期 `YYYYMMDD`。 */
export function shanghaiDateStamp(date: Date = new Date()): string {
  return new Date(date.getTime() + SHANGHAI_OFFSET_MS)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '');
}

/** 生成指定长度的无混淆随机短码。调用方需在事务内用唯一约束兜底碰撞。 */
export function randomDocumentCode(length: number = DOCUMENT_CODE_LENGTH): string {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error('安全随机数不可用，不能生成编号');
  }
  const bytes = new Uint8Array(length);
  cryptoObj.getRandomValues(bytes);
  let out = '';
  for (let index = 0; index < length; index += 1) {
    out += DOCUMENT_CODE_ALPHABET[bytes[index] % DOCUMENT_CODE_ALPHABET.length];
  }
  return out;
}

function generateValidatedCode(token: DocumentCodeToken, errorCode: string): string {
  const code = token(DOCUMENT_CODE_LENGTH);
  if (!DOCUMENT_CODE_PATTERN.test(code)) {
    throw new Error(errorCode);
  }
  return code;
}

/** 生成新询价单号：`INQ-YYYYMMDD-XXXX`。 */
export function generateInquiryDocumentId(
  now: Date = new Date(),
  token: DocumentCodeToken = randomDocumentCode,
): string {
  const code = generateValidatedCode(token, 'INVALID_INQUIRY_CODE');
  return `INQ-${shanghaiDateStamp(now)}-${code}`;
}

/** 生成直购或后台代客订单号：`ORD-YYYYMMDD-XXXX`（无分批后缀）。 */
export function generateDirectOrderDocumentId(
  now: Date = new Date(),
  token: DocumentCodeToken = randomDocumentCode,
): string {
  const code = generateValidatedCode(token, 'INVALID_ORDER_CODE');
  return `ORD-${shanghaiDateStamp(now)}-${code}`;
}

/**
 * 从询价单号中提取可复用的案号根：
 * - 新询价 `INQ-20261221-7K3M` → `20261221-7K3M`
 * - 旧随机询价 `INQ-7K3M9Q2P` → `7K3M9Q2P`
 * - 其他历史编号（如 `id_<uuid>`）→ `null`
 */
export function extractInquiryCaseRoot(inquiryId: string): string | null {
  const newMatch = NEW_INQUIRY_ROOT_PATTERN.exec(inquiryId);
  if (newMatch) return newMatch[1];
  const legacyMatch = LEGACY_INQUIRY_ROOT_PATTERN.exec(inquiryId);
  if (legacyMatch) return legacyMatch[1];
  return null;
}

/**
 * 为询价确认转单生成订单号：
 * - 若来源询价含可复用案号根，返回 `ORD-${caseRoot}-${inquiryOrderSeq}`；
 * - 否则生成新案号根，返回 `ORD-${YYYYMMDD}-${XXXX}-${inquiryOrderSeq}`。
 * 所有新生成订单号 100% 以 `ORD-` 开头。
 */
export function formatInquiryLinkedOrderDocumentId(
  inquiryId: string,
  inquiryOrderSeq: number,
  now: Date = new Date(),
  token: DocumentCodeToken = randomDocumentCode,
): string {
  if (!Number.isSafeInteger(inquiryOrderSeq) || inquiryOrderSeq < 1) {
    throw new Error('INVALID_INQUIRY_ORDER_SEQ');
  }
  const caseRoot = extractInquiryCaseRoot(inquiryId);
  if (caseRoot) {
    return `ORD-${caseRoot}-${inquiryOrderSeq}`;
  }
  const code = generateValidatedCode(token, 'INVALID_ORDER_CODE');
  return `ORD-${shanghaiDateStamp(now)}-${code}-${inquiryOrderSeq}`;
}

/**
 * 从订单号提取供 PO / AS 衍生的主体部分：
 * - 新订单 `ORD-20261221-7K3M-1` → `20261221-7K3M-1`
 * - 直购订单 `ORD-20261221-9P4X` → `20261221-9P4X`
 * - 旧日流水 `ORD-20261221-001` → `20261221-001`
 * - 旧询价转单 `ORD-7K3M9Q2P-1` / `INQ-7K3M9Q2P-K7MP` → `7K3M9Q2P-1` / `7K3M9Q2P-K7MP`
 * - 其他非标准旧订单 → `null`
 */
export function extractOrderDocumentBody(orderId: string): string | null {
  const newMatch = NEW_ORDER_BODY_PATTERN.exec(orderId);
  if (newMatch) return newMatch[1];
  const dailyMatch = LEGACY_DAILY_ORDER_BODY_PATTERN.exec(orderId);
  if (dailyMatch) return dailyMatch[1];
  const linkedMatch = LEGACY_LINKED_ORDER_BODY_PATTERN.exec(orderId);
  if (linkedMatch) return linkedMatch[1];
  return null;
}

/** 生成派生单据号：`PO-<订单主体>-01` 或 `AS-<订单主体>-01`。 */
export function formatChildDocumentId(
  prefix: ChildDocumentPrefix,
  orderId: string,
  seq: number,
  now: Date = new Date(),
  token: DocumentCodeToken = randomDocumentCode,
): string {
  if (!Number.isSafeInteger(seq) || seq < 1) {
    throw new Error('INVALID_CHILD_DOCUMENT_SEQ');
  }
  const paddedSeq = String(seq).padStart(2, '0');
  const body = extractOrderDocumentBody(orderId);
  if (body) {
    return `${prefix}-${body}-${paddedSeq}`;
  }
  const code = generateValidatedCode(token, 'INVALID_CHILD_DOCUMENT_CODE');
  return `${prefix}-${shanghaiDateStamp(now)}-${code}-${paddedSeq}`;
}

/**
 * 计算同订单下 PO 或 AS 的下一个单调递增序号。
 * 兼容混合旧 UUID / cuid 记录：取「已有匹配末尾数字序号最大值 + 1」与「总记录数 + 1」中的较大值。
 */
export function nextOrderScopedSequence(
  existingIds: readonly string[],
  prefix: ChildDocumentPrefix,
): number {
  const prefixTag = `${prefix}-`;
  let maxSeq = 0;
  for (const id of existingIds) {
    if (!id.startsWith(prefixTag) || LEGACY_UUID_CHILD_PATTERN.test(id)) continue;
    const match = TRAILING_SEQ_PATTERN.exec(id);
    if (!match) continue;
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isSafeInteger(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  return Math.max(maxSeq + 1, existingIds.length + 1);
}

/**
 * 判断订单号是否与询价单号共享同一业务案号根（同时兼容新旧规则）。
 * - 新规则：`INQ-20261221-7K3M` 与 `ORD-20261221-7K3M-1`
 * - 旧询价转新订单：`INQ-7K3M9Q2P` 与 `ORD-7K3M9Q2P-1`
 * - 历史已入库订单：`INQ-7K3M9Q2P` 与 `INQ-7K3M9Q2P-K7MP`，`id_<uuid>` 与 `id_<uuid>-K7MP`
 */
export function orderNumberSharesInquiry(inquiryId: string, orderId: string): boolean {
  if (!inquiryId || !orderId) return false;
  const caseRoot = extractInquiryCaseRoot(inquiryId);
  if (caseRoot) {
    const newPrefix = `ORD-${caseRoot}-`;
    if (orderId.startsWith(newPrefix) && POSITIVE_INT_PATTERN.test(orderId.slice(newPrefix.length))) {
      return true;
    }
  }
  const legacyPrefix = `${inquiryId}-`;
  if (orderId.startsWith(legacyPrefix)) {
    return LEGACY_ORDER_SUFFIX_PATTERN.test(orderId.slice(legacyPrefix.length));
  }
  return false;
}
