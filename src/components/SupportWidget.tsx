'use client';

import { usePathname } from 'next/navigation';
import NativeSupportWidget from '@/components/NativeSupportWidget';
import { extractViewingProductSlug, shouldShowSupportWidget } from '@/lib/support-widget-policy';

export default function SupportWidget() {
  const pathname = usePathname();
  const enabled =
    process.env.NEXT_PUBLIC_NATIVE_SUPPORT_WIDGET_ENABLED === 'true'
    && shouldShowSupportWidget(pathname);

  if (!enabled) return null;

  return (
    <NativeSupportWidget
      viewingProduct={extractViewingProductSlug(pathname)}
      entryPath={pathname}
    />
  );
}
