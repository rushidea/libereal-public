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
      <main className="flex flex-1 items-center justify-center px-4 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:pb-12">
        <div className="w-full max-w-md">
          <div className="libereal-panel rounded-brand-lg p-5 sm:p-8">
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
              className="inline-flex items-center gap-1 text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text-interactive-hover)] mb-6 min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]"
            >
              <ArrowLeft className="w-4 h-4" />
              返回登录
            </Link>

            <div className="text-center mb-6">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-brand-lg bg-[var(--brand-color-success-bg)]">
                <Image src="/images/wechat-logo.svg" alt="" width={32} height={32} className="h-8 w-8" />
              </div>
              <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-2 libereal-heading-balance">在微信中完成登录</h1>
              <p className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-body)] leading-relaxed">
                iOS Safari 无法直接打开公众号授权。请复制下方登录链接，在微信里打开后确认授权。
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="w-full flex items-center justify-center gap-2 bg-[var(--brand-color-primary)] hover:bg-[var(--brand-color-primary-active)]! text-[var(--brand-color-primary-text)] font-medium py-3.5 rounded-xl transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)] min-w-[44px]"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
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

            <div className="mt-5 rounded-brand-lg border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] p-4 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
              <p className="font-medium text-[var(--brand-color-text)] mb-2">操作步骤</p>
              <ol className="space-y-1.5 list-decimal list-inside">
                <li>复制链接</li>
                <li>打开微信，发到「文件传输助手」或任意聊天</li>
                <li>在微信里点击该链接，进入授权登录</li>
              </ol>
            </div>
          </div>
        </div>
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
