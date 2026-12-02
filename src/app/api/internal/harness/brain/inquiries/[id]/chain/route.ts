import type { NextRequest } from 'next/server';
import { readBrainDraftChain, readBrainInquiryChain } from '@/lib/harness-tools/brain-chain';
import { BRAIN_CONTRACT_HEADER, brainGet, readBrainId, type BrainParams } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest, args: BrainParams) {
  return brainGet(request, async () => {
    const id = await readBrainId(args);
    return request.headers.get(BRAIN_CONTRACT_HEADER) === '2' ? readBrainDraftChain('inquiry', id) : readBrainInquiryChain(id);
  }, 'chain');
}
