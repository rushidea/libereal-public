import type { NextRequest } from 'next/server';
import { brainWritePost } from '@/lib/harness-tools/brain-write-route';

export const runtime = 'nodejs';
export function POST(request: NextRequest) {
  return brainWritePost(request, false);
}
