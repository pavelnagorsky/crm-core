import { AiFeature } from '@prisma/client';
import { AiCeilingStep } from '../enums/ai-ceiling-step.enum.js';
import { AiCeiling } from '../interfaces/ai-ceiling.interface.js';

/** Every feature has its own ceiling, so one never stops another. */
export const AI_CEILINGS: Readonly<Record<AiFeature, AiCeiling>> = {
  [AiFeature.TEAM_ASSISTANT]: {
    limitField: 'aiDailySpendingLimit',
    unpaidShare: 0.5,
    paidShare: 1,
    steps: [{ share: 1, step: AiCeilingStep.PAUSED }],
  },
  [AiFeature.CLIENT_BOOKING]: {
    limitField: 'aiClientDailySpendingLimit',
    unpaidShare: 0.5,
    paidShare: 2,
    steps: [
      { share: 0.5, step: AiCeilingStep.TRIALS_PAUSED },
      { share: 1, step: AiCeilingStep.LIMIT_REACHED },
      { share: 2, step: AiCeilingStep.PAUSED },
    ],
  },
};
