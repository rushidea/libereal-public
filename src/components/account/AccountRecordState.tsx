import Link from 'next/link';
import { uiSurfaces } from '@/lib/ui-surfaces';

export function AccountRecordLoading() {
  return (
    <div className="min-h-screen libereal-service-page flex items-center justify-center">
      <p role="status" className={uiSurfaces.textSecondary}>加载中…</p>
    </div>
  );
}

export function AccountRecordState({
  message,
  onRetry,
  back,
}: {
  message: string;
  onRetry?: () => void;
  back?: { href: string; label: string };
}) {
  return (
    <section className={`grid justify-items-center gap-4 rounded-brand-lg p-6 text-center ${uiSurfaces.panel}`}>
      <p role={onRetry ? 'alert' : 'status'} className={`text-[length:var(--type-body)] ${uiSurfaces.titleText}`}>{message}</p>
      {onRetry && <button type="button" onClick={onRetry} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.button}`}>重试</button>}
      {back && <Link href={back.href} className={`inline-flex min-h-[44px] items-center rounded-brand underline underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>{back.label}</Link>}
    </section>
  );
}
