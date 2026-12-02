import type { NextRequest } from 'next/server';
import { previewBrainDraft } from '@/lib/harness-tools/brain-drafts';
import { brainDraftPost } from '@/lib/harness-tools/brain-route';

export const dynamic = 'force-dynamic';
export function POST(request: NextRequest) { return brainDraftPost(request, previewBrainDraft); }
