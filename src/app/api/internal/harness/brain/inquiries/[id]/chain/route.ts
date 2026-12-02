import type { NextRequest } from 'next/server';
import { readBrainInquiryChain } from '@/lib/harness-tools/brain-chain';
import { brainGet, readBrainId, type BrainParams } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest, args: BrainParams) {
  return brainGet(request, async () => readBrainInquiryChain(await readBrainId(args)));
}
