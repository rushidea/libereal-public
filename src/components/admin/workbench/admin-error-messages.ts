import { inventoryAdminErrorMessage } from '@/lib/inventory-admin-messages';

export const ADMIN_AUTHENTICATOR_POLICY_ERROR = 'Admin authenticator policy required';
export const ADMIN_AUTHENTICATOR_SETUP_HREF = '/account/security';
export const ADMIN_AUTHENTICATOR_SETUP_MESSAGE = '请前往「账户安全」绑定验证器应用并开启双因素认证，再重试此操作。';

const DEFAULT_ERROR_MESSAGE = '操作未完成，请稍后重试。';
const SIGN_IN_MESSAGE = '请重新登录后再试。';
const PERMISSION_MESSAGE = '你没有权限执行此操作。';
const MFA_MESSAGE = '请再次确认身份后重试。';
const USER_NOT_FOUND_MESSAGE = '找不到该用户，请刷新列表后再试。';

const errorMessages = new Map<string, string>([
  ['Forbidden', PERMISSION_MESSAGE],
  ['Unauthorized', SIGN_IN_MESSAGE],
  ['Active session required', SIGN_IN_MESSAGE],
  ['Session expired', '登录已过期，请重新登录后再试。'],
  ['Session revoked', '登录已失效，请重新登录后再试。'],
  [ADMIN_AUTHENTICATOR_POLICY_ERROR, ADMIN_AUTHENTICATOR_SETUP_MESSAGE],
  ['Admin MFA required', MFA_MESSAGE],
  ['Recent MFA verification required', MFA_MESSAGE],
  ['Immediate MFA verification required', MFA_MESSAGE],
  ['MFA required', MFA_MESSAGE],
  ['Admin MFA state unavailable', '暂时无法检查身份验证状态，请稍后重试。'],
  ['MFA adjustment unavailable', '暂时无法调整双因素认证设置，请稍后重试。'],
  ['INVALID_VARIANTS', '规格资料有误，请检查每个规格的货号、名称和价格。'],
  ['DUPLICATE_VARIANT_CATALOG', '规格货号有重复，请给每个规格填写不同的货号。'],
  ['PRODUCT_NOT_FOUND', '找不到该商品，请刷新列表后再试。'],
  ['PRODUCT_REQUIRES_INQUIRY', '该商品需要询价，请先获取报价。'],
  ['PRODUCT_VARIANT_NOT_FOUND', '找不到该规格，请重新选择。'],
  ['PRODUCT_VARIANT_MISMATCH', '所选规格不属于该商品，请重新选择。'],
  ['PRODUCT_CATALOG_MISMATCH', '货号与所选商品不符，请重新选择。'],
  ['PRODUCT_BRAND_MISMATCH', '品牌与所选商品不符，请重新选择。'],
  ['INVENTORY_CONFLICT', '库存已更新，请刷新并核对最新数据后重试。'],
  ['EXPECTED_UPDATED_AT_REQUIRED', '库存版本无效，请刷新列表后重试。'],
  ['INVALID_EXPECTED_UPDATED_AT', '库存版本无效，请刷新列表后重试。'],
  ['Catalog number, name and brand are required', '请填写商品货号、名称和品牌。'],
  ['Missing product id', '缺少商品信息，请重新选择商品。'],
  ['INSUFFICIENT_AVAILABLE_INVENTORY', '可用库存不足，请减少数量或补充库存后再试。'],
  ['INSUFFICIENT_ACTUAL_INVENTORY', '实际库存不足，请核对库存后再试。'],
  ['INVALID_PRICE_ADJUSTMENT', '调价金额或比例有误，请核对后再试。'],
  ['INVALID_FALLBACK_PRICE', '填写的商品价格有误，请核对后再试。'],
  ['MANUAL_PRICE_ADJUSTMENT_FORBIDDEN', '当前操作不允许手动调整价格。'],
  ['User not found', USER_NOT_FOUND_MESSAGE],
  ['USER_NOT_FOUND', USER_NOT_FOUND_MESSAGE],
  ['userId required', '请先选择用户。'],
  ['userIds is required', '请先选择要处理的用户。'],
  ['Invalid action', '当前操作不可用，请刷新页面后再试。'],
  ['Invalid overrideLimit', '信用额度有误，请检查后再试。'],
  ['Invalid temporaryLimit', '临时信用额度有误，请检查后再试。'],
  ['Invalid paymentTermDays', '账期天数有误，请检查后再试。'],
  ['Invalid status', '状态选项无效，请重新选择。'],
  ['Invalid view', '请求视图无效，请刷新页面后再试。'],
  ['Task not found', '找不到该后台任务，可能已被处理。'],
  ['Only failed tasks can be retried', '仅失败状态的任务支持重试。'],
  ['AI tasks cannot be retried automatically', 'AI 任务暂不支持自动重试，请确认结果后再重新提交。'],
  ['Document not found', '找不到对应文书记录。'],
  ['Only pending recipes can be moderated', '仅待审核状态的实验分享可执行通过或拒绝。'],
  ['Only approved recipes can be revoked', '仅已通过审核的实验分享可执行撤回。'],
]);

const statusMessages = new Map<number, string>([
  [400, '请检查填写的内容后再试。'],
  [401, SIGN_IN_MESSAGE],
  [403, PERMISSION_MESSAGE],
  [404, '找不到这条记录，请刷新列表后再试。'],
  [405, '当前不支持此操作。'],
  [409, '当前数据状态不允许此操作，请刷新页面后再试。'],
  [413, '提交的内容太大，请减少后再试。'],
  [422, '部分内容无法处理，请检查后再试。'],
  [429, '操作太频繁，请稍等片刻再试。'],
  [502, '服务暂时不可用，请稍后重试。'],
  [503, '服务暂时不可用，请稍后重试。'],
  [504, '服务响应超时，请稍后重试。'],
]);

export type AdminErrorMessageOptions = {
  status?: number;
  /** Optional user-facing Chinese copy for this operation. */
  fallback?: string;
};

export function hasChinese(value: string): boolean {
  return /\p{Script=Han}/u.test(value);
}

function isInternalError(value: string): boolean {
  return /^(?:internal server error|internal_server_error)\b/i.test(value.trim());
}

export function adminErrorMessage(error: unknown, { status, fallback }: AdminErrorMessageOptions = {}): string {
  const safeFallback = fallback && hasChinese(fallback) && !isInternalError(fallback)
    ? fallback
    : (status == null ? undefined : statusMessages.get(status)) ?? DEFAULT_ERROR_MESSAGE;

  if (typeof error !== 'string' || !error.trim() || isInternalError(error)) return safeFallback;
  const mapped = errorMessages.get(error.trim());
  if (mapped) return mapped;
  if (hasChinese(error)) return error;

  const inventoryMessage = inventoryAdminErrorMessage(error.trim(), safeFallback);
  return typeof inventoryMessage === 'string' ? inventoryMessage : safeFallback;
}
