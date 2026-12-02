import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, getAdminPermissions } from '@/lib/session';
import { analyticsSections, readSiteAnalytics } from '@/lib/site-analytics';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest) {
  const admin = await requireAdmin('admin.access');
  if (admin instanceof NextResponse) return admin;
  const permissions = await getAdminPermissions(admin);
  try {
    return NextResponse.json(await readSiteAnalytics(analyticsSections(permissions)));
  } catch (err) {
    console.error('[admin/analytics GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
