import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import KycVerificationModal from '@/components/kyc/KycVerificationModal';
import LiveCameraKycCapture from '@/components/kyc/LiveCameraKycCapture';

describe('LiveCameraKycCapture & KycVerificationModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('never renders any file input or gallery upload control and gates capture behind separate consent', () => {
    const onSubmitted = vi.fn();
    const { container } = render(
      <LiveCameraKycCapture
        mode="direct"
        triggerContext="checkout_credit"
        previewMode
        onSubmitted={onSubmitted}
      />,
    );

    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(screen.getByText(/请勿拍摄居民身份证或护照/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '打开相机' })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/实拍|高权限|防盗水印|24 个月|36 个月/);

    const consent = screen.getByRole('checkbox', { name: /本人同意/ });
    fireEvent.click(consent);

    expect(screen.getByRole('tab', { name: '本机拍照' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '手机扫码拍照' })).toBeInTheDocument();
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(container.textContent).not.toMatch(/实拍|高权限|防盗水印|¥1,000|24 个月|36 个月/);
  });

  it('uses clean user-facing copy in KycVerificationModal without leaking thresholds or renewal periods', () => {
    const { rerender } = render(
      <KycVerificationModal
        open
        triggerContext="checkout_credit"
        thresholdYuan={1000}
        kycStatus="none"
        previewMode
        onClose={vi.fn()}
        onSubmitted={vi.fn()}
        onSwitchToAlipay={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('完成身份认证');
    expect(dialog).toHaveTextContent('当前授信超限，请先完成一次身份认证。');
    expect(dialog).toHaveTextContent('暂不认证，改用支付宝支付');
    expect(dialog.textContent).not.toMatch(/实拍|科研身份|高权限|防盗水印|¥1,000|24 个月|36 个月/);

    rerender(
      <KycVerificationModal
        open
        triggerContext="checkout_credit"
        thresholdYuan={1000}
        kycStatus="none"
        kycExpired
        previewMode
        onClose={vi.fn()}
        onSubmitted={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog')).toHaveTextContent('当前授信超限，您的身份认证已到期，请重新完成一次认证。');
  });
});
