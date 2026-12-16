'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import {
  isRouteAllowedForIncompleteUser,
  REGISTRATION_STAGES,
} from '@/lib/registration-stage-shared';
import { sanitizeAuthCallbackUrl, withAuthCallback } from '@/lib/auth-callback-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function ProfileCompletionGate() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const router = useRouter();

  const role = session?.user?.role;
  const registrationStage = session?.user?.registrationStage;
  const blocked = Boolean(
    pathname &&
    status === 'authenticated' &&
    role !== 'admin' &&
    registrationStage === REGISTRATION_STAGES.EMAIL_VERIFIED &&
    !isRouteAllowedForIncompleteUser(pathname),
  );

  useEffect(() => {
    if (!blocked || !pathname) return;
    const isAuthEntryPath =
      pathname === '/login' ||
      pathname.startsWith('/login/') ||
      pathname === '/register' ||
      pathname === '/register/link';
    let target = '/register/complete';
    if (isAuthEntryPath && typeof window !== 'undefined') {
      const existingCallback = sanitizeAuthCallbackUrl(
        new URLSearchParams(window.location.search).get('callbackUrl'),
        '',
      );
      target = withAuthCallback('/register/complete', existingCallback);
    } else if (!isAuthEntryPath) {
      target = withAuthCallback('/register/complete', pathname);
    }
    router.replace(target);
  }, [blocked, pathname, router]);

  if (!blocked) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-site-overlay flex items-center justify-center bg-[var(--brand-color-bg-layout)]/95 px-4 backdrop-blur-sm"
    >
      <div className={`${uiSurfaces.panelStrong} w-full max-w-sm rounded-[var(--brand-border-radius-lg)] p-6 text-center`}>
        <p className={`text-sm font-medium ${uiSurfaces.titleText}`}>请先完善手机与机构资料</p>
        <p className={`mt-1.5 text-xs ${uiSurfaces.mutedText}`}>正在前往完善资料页面…</p>
        <Link
          href="/register/complete"
          className={`${uiSurfaces.buttonPrimary} mt-4 inline-flex min-h-[44px] w-full items-center justify-center`}
        >
          立即前往
        </Link>
      </div>
    </div>
  );
}
