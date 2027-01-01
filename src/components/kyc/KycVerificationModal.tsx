'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Clock, X } from 'lucide-react';
import LiveCameraKycCapture, { type KycTriggerContext } from '@/components/kyc/LiveCameraKycCapture';
import type { KycDocType, KycStatus } from '@/lib/kyc';
import { uiSurfaces } from '@/lib/ui-surfaces';

type KycVerificationModalProps = {
  open: boolean;
  triggerContext: KycTriggerContext;
  required?: boolean;
  thresholdYuan?: number;
  kycStatus?: KycStatus;
  kycExpired?: boolean;
  initialDocType?: KycDocType | null;
  rejectReason?: string | null;
  previewMode?: boolean;
  onClose: () => void;
  onSubmitted: (result: { kycStatus: 'pending'; docType: KycDocType }) => void;
  onSwitchToAlipay?: () => void;
};

export default function KycVerificationModal({
  open,
  triggerContext,
  required = false,
  kycStatus = 'none',
  kycExpired = false,
  initialDocType,
  rejectReason,
  previewMode = false,
  onClose,
  onSubmitted,
  onSwitchToAlipay,
}: KycVerificationModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, open]);

  if (!open || typeof document === 'undefined') return null;

  const title = triggerContext === 'checkout_credit'
    ? '完成身份认证'
    : triggerContext === 'register_complete'
      ? (required ? '身份认证' : '身份认证（选填）')
      : '身份认证';

  const subtitle = triggerContext === 'checkout_credit'
    ? (kycExpired
        ? '当前授信超限，您的身份认证已到期，请重新完成一次认证。'
        : '当前授信超限，请先完成一次身份认证。')
    : triggerContext === 'register_complete'
      ? (required
          ? '正式科研采购账户须完成一次身份认证，请使用相机拍摄工作证、学生证、教师证或校园卡正面照片。'
          : '受邀注册可跳过本步；完成身份认证后，您和邀请人将各获得 2,000 绿色积分。')
      : (kycExpired
          ? '您的身份认证已到期，请重新完成一次认证。'
          : '认证通过后，可正常使用先货后款或授信方式提交订单。');

  return createPortal(
    <div className="fixed inset-0 z-site-overlay flex items-end justify-center p-3 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="关闭认证弹窗"
        className={`absolute inset-0 ${uiSurfaces.modalBackdrop}`}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kyc-modal-title"
        className={`relative flex max-h-[90dvh] w-full max-w-lg flex-col rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.modal} p-5 sm:p-6`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="kyc-modal-title" className={`text-lg font-medium ${uiSurfaces.titleText}`}>
              {title}
            </h2>
            <p className={`mt-1 text-xs leading-relaxed tabular-nums ${uiSurfaces.mutedText}`}>
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className={`${uiSurfaces.buttonGhost} h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 p-0 ${uiSurfaces.focusRing}`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          {kycStatus === 'pending' && triggerContext === 'checkout_credit' ? (
            <div className="space-y-4 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-color-warning-bg)] border border-[var(--brand-color-warning-border)]">
                <Clock className="h-6 w-6 text-[var(--brand-color-warning-text)]" />
              </div>
              <div>
                <p className={`text-sm font-medium ${uiSurfaces.titleText}`}>您的认证资料正在审核中</p>
                <p className={`mt-1.5 text-xs leading-relaxed tabular-nums ${uiSurfaces.mutedText}`}>
                  审核通过后即可正常使用先货后款或授信方式提交订单；证件原图将在审核完成后 7 日内自动删除。
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                {onSwitchToAlipay && (
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchToAlipay();
                      onClose();
                    }}
                    className={`${uiSurfaces.buttonPrimary} min-h-[44px] flex-1 justify-center`}
                  >
                    改用支付宝支付
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className={`${uiSurfaces.buttonSecondary} min-h-[44px] flex-1 justify-center`}
                >
                  我知道了
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {kycStatus === 'rejected' && rejectReason && (
                <div className="rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-xs text-[var(--brand-color-error-text)]">
                  上次未通过原因：{rejectReason}
                </div>
              )}
              <LiveCameraKycCapture
                mode="direct"
                triggerContext={triggerContext}
                initialDocType={initialDocType}
                previewMode={previewMode}
                onSubmitted={onSubmitted}
                onCancel={onClose}
              />
              {triggerContext === 'checkout_credit' && onSwitchToAlipay && (
                <div className="border-t border-[var(--brand-color-hairline)] pt-3 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchToAlipay();
                      onClose();
                    }}
                    className={`min-h-[44px] text-xs font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                  >
                    暂不认证，改用支付宝支付
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
