import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getUsableCoupons } from '@/lib/coupon-service';
import { assertFormalRegistration } from '@/lib/registration-stage';

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const incompleteBlock = await assertFormalRegistration(session.user.id as string);
  if (incompleteBlock) return incompleteBlock;
  try {
    const coupons = await getUsableCoupons(session.user.id as string);
    return NextResponse.json(coupons);
  } catch (err) {
    console.error('[coupons GET]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
