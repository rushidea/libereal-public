import type { NextRequest } from 'next/server';
import { updateAdminUser } from '@/lib/admin-user-update';

export function PUT(req: NextRequest) {
  return updateAdminUser(req);
}
