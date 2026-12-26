import type { NextRequest } from 'next/server';
import { requestBrainV2Approval } from '@/lib/harness-tools/brain-v2-execute';
import { brainV2Body, brainV2Route } from '@/lib/harness-tools/brain-v2-route';

export const dynamic = 'force-dynamic';

export function POST(request: NextRequest) {
  return brainV2Route(
    request,
    'harness.brain.v2.execute',
    'approve-challenge',
    async identity => requestBrainV2Approval(await brainV2Body(request), identity),
    { preserveTopLevelKeys: ['challengeId', 'challenge', 'rpId', 'origin', 'allowedCredentialIds', 'expiresAt'] },
  );
}
