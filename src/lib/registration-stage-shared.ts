export const REGISTRATION_STAGES = {
  EMAIL_VERIFIED: 'email_verified',
  FORMAL: 'formal',
} as const;

export type RegistrationStage = (typeof REGISTRATION_STAGES)[keyof typeof REGISTRATION_STAGES];

export function normalizeRegistrationStage(value: string | null | undefined): RegistrationStage {
  return value === REGISTRATION_STAGES.EMAIL_VERIFIED
    ? REGISTRATION_STAGES.EMAIL_VERIFIED
    : REGISTRATION_STAGES.FORMAL;
}

export function isRegistrationFormal(
  user: { registrationStage?: string | null; role?: string | null } | null | undefined,
): boolean {
  return Boolean(
    user && (user.role === 'admin' || normalizeRegistrationStage(user.registrationStage) === REGISTRATION_STAGES.FORMAL),
  );
}

export function isRouteAllowedForIncompleteUser(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (pathname === '/register/complete' || pathname.startsWith('/register/complete/')) {
    return true;
  }
  if (pathname === '/privacy' || pathname === '/terms') {
    return true;
  }
  if (pathname === '/legal' || pathname.startsWith('/legal/')) {
    return true;
  }
  if (pathname === '/support' || pathname.startsWith('/support/')) {
    return true;
  }
  if (pathname === '/kyc/capture' || pathname.startsWith('/kyc/capture/')) {
    return true;
  }
  return false;
}
