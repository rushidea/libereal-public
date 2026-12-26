'use client';

import { uiSurfaces } from '@/lib/ui-surfaces';
import { AccountRecordLoading, useAccountNotice } from '@/components/account/AccountRecordState';
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Copy, Check } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { buildWeChatInAppLaunchUrl } from '@/lib/wechat-open-url';
import { sanitizeAuthCallbackUrl } from '@/lib/auth-callback-url';

function WeChatOpenContent() {
  const searchParams = useSearchParams();
  const callbackUrl = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '/');
  const [copied, setCopied] = useState(false);
  const [manualCopyValue, setManualCopyValue] = useState<string | null>(null);
  const { showNotice, clearNotice, notice } = useAccountNotice();

  const launchUrl = useMemo(
    () => buildWeChatInAppLaunchUrl(
      callbackUrl,
      typeof window === 'undefined' ? undefined : window.location.origin,
    ),
    [callbackUrl],
  );

  const handleCopy = async () => {
    clearNotice();
    setManualCopyValue(null);
    try {
      await navigator.clipboard.writeText(launchUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setManualCopyValue(launchUrl);
      showNotice('请复制此链接，并在微信中打开。', 'info');
    }
  };

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
        <div className="mb-4 flex w-full max-w-[440px] items-center justify-between gap-2">
          <Link href="/" className={`inline-flex min-h-[44px] items-center text-[length:var(--type-body)] font-medium tracking-[0.06em] ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}>
            LIBEREAL
          </Link>
          <Link
            href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            返回登录
          </Link>
        </div>

        <section className={`w-full max-w-[440px] rounded-brand-lg p-6 sm:p-8 ${uiSurfaces.panelStrong}`}>
          <div className="mb-6">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-brand border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)]">
              <Image src="/images/wechat-logo.svg" alt="" width={28} height={28} className="h-7 w-7" />
            </div>
            <h1 className={`mb-2 libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>在微信中完成登录</h1>
            <p className={`text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
              iOS Safari 无法直接打开公众号授权。请复制下方登录链接，在微信里打开后确认授权。
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className={`flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-brand bg-[var(--brand-color-primary)] py-3 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
          >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied ? '链接已复制' : '复制微信登录链接'}
          </button>

          {notice && <div className="mt-4">{notice}</div>}
          {manualCopyValue && manualCopyValue === launchUrl && (
            <div className="mt-4">
              <label htmlFor="wechat-open-manual-copy" className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>微信登录链接</label>
              <textarea
                id="wechat-open-manual-copy"
                value={manualCopyValue}
                readOnly
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                rows={3}
                className={`mt-1 min-h-[44px] w-full resize-y px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input}`}
              />
            </div>
          )}

          <div className="mt-5 rounded-brand border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] p-4 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
            <p className="mb-2 font-medium text-[var(--brand-color-text)]">操作步骤</p>
            <ol className="list-inside list-decimal space-y-1.5">
              <li>复制链接</li>
              <li>打开微信，发到「文件传输助手」或任意聊天</li>
              <li>在微信里点击该链接，进入授权登录</li>
            </ol>
          </div>
        </section>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function WeChatOpenPage() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载微信登录…" />}>
      <WeChatOpenContent />
    </Suspense>
  );
}
