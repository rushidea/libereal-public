import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LiveCameraKycCapture from '@/components/kyc/LiveCameraKycCapture';

describe('LiveCameraKycCapture', () => {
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
    expect(screen.queryByText('仅支持现场相机实拍，不支持相册上传')).not.toBeInTheDocument();
    expect(screen.getByText(/请勿拍摄居民身份证或护照/)).toBeInTheDocument();
    expect(screen.getByText(/盗用他人证件需承担相关法律责任/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '打开相机实拍' })).not.toBeInTheDocument();

    const consent = screen.getByRole('checkbox', { name: /本人同意/ });
    fireEvent.click(consent);

    expect(screen.getByRole('tab', { name: '本机相机实拍' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '手机扫码实拍' })).toBeInTheDocument();
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
  });
});
