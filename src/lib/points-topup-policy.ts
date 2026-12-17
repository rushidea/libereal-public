export const CASH_WALLET_TOPUP_DISABLED_MESSAGE =
  '在线钱包充值接口已关闭，订单请直接通过支付宝结算，大额对公预付请联系商务走线下对公转账。';

/**
 * Online cash wallet top-up is disabled by default so the storefront does not
 * operate prepaid stored-value/wallet top-up business online. Normal order
 * checkout via Alipay and existing wallet balance redemption remain enabled.
 */
export function isCashWalletTopupEnabled(): boolean {
  return process.env.CASH_WALLET_TOPUP_ENABLED === 'true';
}
