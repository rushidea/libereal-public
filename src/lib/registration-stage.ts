import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  REGISTRATION_STAGES,
  type RegistrationStage,
  normalizeRegistrationStage,
  isRegistrationFormal,
  isRouteAllowedForIncompleteUser,
} from '@/lib/registration-stage-shared';

export {
  REGISTRATION_STAGES,
  type RegistrationStage,
  normalizeRegistrationStage,
  isRegistrationFormal,
  isRouteAllowedForIncompleteUser,
};

export function incompleteRegistrationResponse() {
  return NextResponse.json(
    {
      error: '请先完善手机号与机构资料以激活正式账户',
      code: 'PROFILE_INCOMPLETE',
      redirect: '/register/complete',
    },
    { status: 403 },
  );
}

export function isMissingRegistrationStageColumnError(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
  const message = error instanceof Error ? error.message : String(error ?? '');
  return code === 'P2022' || /no such column.*registrationStage/i.test(message);
}

export async function assertFormalRegistration(userId: string): Promise<NextResponse | null> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, registrationStage: true },
    });
    if (user && !isRegistrationFormal(user)) {
      return incompleteRegistrationResponse();
    }
    return null;
  } catch (error) {
    if (isMissingRegistrationStageColumnError(error)) {
      return null;
    }
    throw error;
  }
}
