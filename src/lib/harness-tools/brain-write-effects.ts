import type { Prisma } from '@prisma/client';
import type { BrainDraftActionCode } from './brain-actions';
import type { previewBrainDraftInTransaction } from './brain-drafts';
import { brainReviewSpec, createBrainReviewTask, hasBrainReview } from './brain-review';
import { BrainWriteError, type BrainWriteAuthority, type BrainWriteInput } from './brain-write-contract';

export type BrainEffectSummary = { headline: string; reason: string; nextStep: string };
type BrainEffect = {
  summary: BrainEffectSummary;
  approvalSummary?: BrainEffectSummary;
  isMemo?: boolean;
  apply?: (db: Prisma.TransactionClient, input: BrainWriteInput, identity: BrainWriteAuthority,
    draft: Awaited<ReturnType<typeof previewBrainDraftInTransaction>>) => Promise<string>;
};

const effects: Partial<Record<BrainDraftActionCode, BrainEffect>> = {
  preview_pricing_impact: {
    isMemo: true,
    summary: {
      headline: '调价影响已留档',
      reason: '网站保存了这次测算的依据和摘要，现有价格仍按原批准版本执行。',
      nextStep: '如需正式调价，请到网站按原流程核对并审批。',
    },
    // The audit transaction saves the approved preview facts for this memo-only action.
  },
};

export function isBrainActionAdmitted(code: BrainDraftActionCode) { return Object.hasOwn(effects, code) || hasBrainReview(code); }

export function brainEffect(input: BrainWriteInput): BrainEffect {
  const effect = effects[input.action.actionCode];
  if (effect) return effect;
  const review = brainReviewSpec(input);
  if (!review) throw new BrainWriteError(409, 'awaiting_human', 'BRAIN_ACTION_NOT_ADMITTED', '请到网站核对原单据并办理。');
  const { objective, reason, nextStep } = review;
  return {
    summary: { headline: objective + '已列入网站待办', reason, nextStep },
    approvalSummary: { headline: '签批后将创建' + objective + '待办', reason, nextStep },
    apply: createBrainReviewTask,
  };
}
