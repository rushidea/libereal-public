'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import LiveCameraKycCapture, { type KycTriggerContext } from '@/components/kyc/LiveCameraKycCapture';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import type { KycDocType } from '@/lib/kyc';
import { uiSurfaces } from '@/lib/ui-surfaces';

type VerifyResponse = {
  ok: true;
  docType: KycDocType | null;
  triggerContext: KycTriggerContext;
  userDisplayName: string;
  institutionSummary: string;
  expiresAt: string;
};

function MobileCaptureContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';
  const [loading, setLoading] = useState(() => Boolean(token));
  const [error, setError] = useState(() => (token ? '' : '缺少扫码凭证，请回到电脑端重新扫码。'));
  const [sessionInfo, setSessionInfo] = useState<VerifyResponse | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch(`/api/kyc/capture-session/verify?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          setError(data?.error || '扫码链接无效或已过期，请在电脑端刷新二维码。');
          return;
        }
        setSessionInfo(data as VerifyResponse);
      })
      .catch(() => {
        if (!cancelled) setError('网络异常，请刷新重试。');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return <AccountRecordLoading shape="detail" message="正在验证扫码链接…" />;
  }

  return (
    <main className="min-h-screen libereal-service-page px-4 py-6">
      <div className="mx-auto w-full max-w-md libereal-panel rounded-brand-lg p-5">
        {done ? (
          <div className="py-8 text-center space-y-3">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--brand-color-success-text)]" />
            <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)]">
              证件照片已提交
            </h1>
            <p className={`text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.mutedText}`}>
              照片已添加核验专用水印并加密保存，审核完成后 7 日内将自动删除原图。您现在可以返回电脑端继续操作。
            </p>
            <Link
              href="/"
              className={`${uiSurfaces.buttonSecondary} mt-2 inline-flex min-h-[44px] items-center justify-center px-5`}
            >
              返回首页
            </Link>
          </div>
        ) : error || !sessionInfo ? (
          <div className="py-8 text-center space-y-3">
            <AlertCircle className="mx-auto h-10 w-10 text-[var(--brand-color-error-text)]" />
            <h1 className="text-lg font-medium text-[var(--brand-color-text)]">扫码链接已失效</h1>
            <p className={`text-sm ${uiSurfaces.mutedText}`}>{error || '请返回电脑端重新生成二维码'}</p>
            <Link
              href="/"
              className={`${uiSurfaces.buttonSecondary} inline-flex min-h-[44px] items-center justify-center px-5`}
            >
              返回首页
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <h1 className="text-lg font-medium text-[var(--brand-color-text)]">
                身份认证
              </h1>
              <p className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>
                正在为账户「{sessionInfo.userDisplayName}」（{sessionInfo.institutionSummary}）拍摄并提交认证证件
              </p>
            </div>
            <LiveCameraKycCapture
              mode="mobile_handoff"
              handoffToken={token}
              triggerContext={sessionInfo.triggerContext}
              initialDocType={sessionInfo.docType}
              onSubmitted={() => setDone(true)}
            />
          </div>
        )}
      </div>
    </main>
  );
}

export default function KycMobileCaptureClient() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载认证页面…" />}>
      <MobileCaptureContent />
    </Suspense>
  );
}
