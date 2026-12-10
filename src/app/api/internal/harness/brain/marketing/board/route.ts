import type { NextRequest } from 'next/server';
import { brainBoardQuery } from '@/lib/harness-tools/brain-board-contract';
import { readBrainMarketingBoard } from '@/lib/harness-tools/brain-boards';
import { brainGet } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return brainGet(request, () => readBrainMarketingBoard(brainBoardQuery(request.nextUrl.searchParams, false)), true);
}
