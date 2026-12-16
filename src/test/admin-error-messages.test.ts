import { describe, expect, it } from 'vitest';
import { adminErrorMessage, ADMIN_AUTHENTICATOR_SETUP_MESSAGE } from '@/components/admin/workbench/admin-error-messages';

describe('adminErrorMessage', () => {
  it.each([
    ['Forbidden', '你没有权限执行此操作。'],
    ['Session expired', '登录已过期，请重新登录后再试。'],
    ['Session revoked', '登录已失效，请重新登录后再试。'],
    ['Admin MFA required', '请再次确认身份后重试。'],
    ['Recent MFA verification required', '请再次确认身份后重试。'],
    ['Admin authenticator policy required', ADMIN_AUTHENTICATOR_SETUP_MESSAGE],
    ['INVALID_VARIANTS', '规格资料有误，请检查每个规格的货号、名称和价格。'],
    ['DUPLICATE_VARIANT_CATALOG', '规格货号有重复，请给每个规格填写不同的货号。'],
    ['PRODUCT_NOT_FOUND', '找不到该商品，请刷新列表后再试。'],
    ['PRODUCT_REQUIRES_INQUIRY', '该商品需要询价，请先获取报价。'],
    ['INVALID_INVENTORY_QUANTITY', '实际库存必须是整数，且不能小于 -1。'],
    ['INVALID_INBOUND_QUANTITY', '采购在途必须是不小于 0 的整数。'],
    ['INVENTORY_BELOW_RESERVED', '实际库存不能低于已预占数量。'],
    ['INVENTORY_CONFLICT', '库存已更新，请刷新并核对最新数据后重试。'],
    ['EXPECTED_UPDATED_AT_REQUIRED', '库存版本无效，请刷新列表后重试。'],
    ['INVALID_EXPIRY_DATE', '有效期不正确，请重新选择。'],
    ['INVALID_BATCH_RECEIPT', '请填写批次号，入库数量须为正整数。'],
    ['INSUFFICIENT_AVAILABLE_INVENTORY', '可用库存不足，请减少数量或补充库存后再试。'],
    ['INSUFFICIENT_ACTUAL_INVENTORY', '实际库存不足，请核对库存后再试。'],
    ['INVALID_PRICE_ADJUSTMENT', '调价金额或比例有误，请核对后再试。'],
    ['User not found', '找不到该用户，请刷新列表后再试。'],
  ])('translates %s', (error, message) => {
    expect(adminErrorMessage(error)).toBe(message);
  });

  it('preserves Chinese messages', () => {
    expect(adminErrorMessage('  库存账户不存在  ', { status: 404 })).toBe('  库存账户不存在  ');
    expect(adminErrorMessage('安全验证已失效，请重新验证', { status: 403 })).toBe('安全验证已失效，请重新验证');
  });

  it.each(['UNKNOWN_SERVER_CODE', 'constructor', 'toString', '', null, { message: 'DB unavailable' }])(
    'uses fallback for unknown error %j', (error) => {
      expect(adminErrorMessage(error)).toBe('操作未完成，请稍后重试。');
    },
  );

  it('uses status messages and accepts a Chinese operation fallback', () => {
    expect(adminErrorMessage('UNKNOWN_SERVER_CODE', { status: 429 })).toBe('操作太频繁，请稍等片刻再试。');
    expect(adminErrorMessage(undefined, { status: 401 })).toBe('请重新登录后再试。');
    expect(adminErrorMessage('UNKNOWN_SERVER_CODE', { fallback: '保存失败，请重试。' })).toBe('保存失败，请重试。');
    expect(adminErrorMessage('UNKNOWN_SERVER_CODE', { status: 403, fallback: 'API_ERROR' })).toBe('你没有权限执行此操作。');
  });

  it('hides internal server errors and details', () => {
    expect(adminErrorMessage('Internal server error')).toBe('操作未完成，请稍后重试。');
    expect(adminErrorMessage('internal server error: 数据库连接错误', { status: 500, fallback: '保存失败，请稍后重试。' }))
      .toBe('保存失败，请稍后重试。');
  });
});
