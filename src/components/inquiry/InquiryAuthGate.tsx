'use client';

import Link from 'next/link';
import { flushSync } from 'react-dom';
import { X } from 'lucide-react';
import { Modal } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';

const INQUIRY_RETURN_PATH = '/inquiry';

function openKnocketConsultation(): void {
  if (typeof document === 'undefined') return;
  const host = document.getElementById('contact-widget-auto');
  if (!host) return;
  const launcher = host.shadowRoot?.querySelector('button') ?? host.querySelector('button');
  if (launcher instanceof HTMLElement) launcher.click();
}

type InquiryAuthGateProps = {
  variant: 'banner' | 'modal';
  onClose?: () => void;
  onNavigateAuth?: () => void;
};

export default function InquiryAuthGate({ variant, onClose, onNavigateAuth }: InquiryAuthGateProps) {
  const loginHref = `/login?callbackUrl=${encodeURIComponent(INQUIRY_RETURN_PATH)}`;
  const registerHref = `/register?callbackUrl=${encodeURIComponent(INQUIRY_RETURN_PATH)}`;

  const actions = (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <Link
        href={loginHref}
        onClick={onNavigateAuth}
        className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! min-h-[44px] w-full sm:w-auto justify-center px-5 py-2.5 text-[length:var(--type-body)]`}
      >
        登录
      </Link>
      <Link
        href={registerHref}
        onClick={onNavigateAuth}
        className={`min-h-[44px] w-full sm:w-auto justify-center rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-[length:var(--type-body)] font-medium text-gray-700 transition hover:border-brand-300 ${uiSurfaces.textInteractiveHover} dark:border-slate-400 dark:bg-slate-100 ${uiSurfaces.focusRing}`}
      >
        注册
      </Link>
      <button
        type="button"
        onClick={() => {
          if (onClose) flushSync(onClose);
          openKnocketConsultation();
        }}
        className={`min-h-[44px] w-full sm:w-auto rounded-lg border border-brand-200 bg-brand-50 px-5 py-2.5 text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} transition hover:bg-brand-100 dark:border-brand-300 ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
      >
        咨询人工
      </button>
    </div>
  );

  if (variant === 'modal') {
    return (
      <Modal
        open
        closeOnBackdrop={false}
        title="提交询价需要先登录或注册"
        description="也可以咨询人工客服。已填写的内容会保留，登录或注册返回后可继续提交。"
        onClose={() => onClose?.()}
      >
        <button
          type="button"
          onClick={onClose}
          className={`mt-3 inline-flex min-h-[44px] min-w-[44px] items-center gap-2 ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
          aria-label="关闭"
          data-modal-initial-focus
        >
          <X aria-hidden="true" className="h-5 w-5" />
          关闭
        </button>
        <div className="mt-3">{actions}</div>
      </Modal>
    );
  }

  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-4 text-amber-950 shadow-sm dark:border-amber-400/60 dark:bg-amber-950/30 dark:text-amber-100">
      <p className="text-[length:var(--type-body)] font-medium leading-relaxed">
        提交询价需要先登录或注册；也可以咨询人工客服
      </p>
      <div className="mt-3">{actions}</div>
    </div>
  );
}
