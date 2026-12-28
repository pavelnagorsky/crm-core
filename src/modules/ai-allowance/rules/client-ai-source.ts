import { AiFeature } from '@prisma/client';
import { AiAddonTermCalculator } from '../../billing/compute/ai-addon-term.calculator.js';
import {
  AI_FEATURES,
  AI_TRIAL_PERIOD,
} from '../../billing/constants/ai-features.js';
import { AiAddonMonth } from '../../billing/interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import { ClientAiSource } from '../interfaces/client-ai-source.interface.js';

const { trialLimit } = AI_FEATURES[AiFeature.CLIENT_BOOKING];

/**
 * What the dialogues are counted in: the trial while it has any, the paid month that goes on, the rest of the last one in
 * its grace days. Null: nothing. Whether the business may use it at all is another question.
 */
export function clientAiSource(
  terms: AiAddonTerms,
  trialUsed: number,
  now: Date,
): ClientAiSource | null {
  if (
    AiAddonTermCalculator.isTrialRunning(terms, now) &&
    trialUsed < trialLimit
  )
    return {
      isTrial: true,
      period: AI_TRIAL_PERIOD,
      limit: trialLimit,
      endsAt: terms.addon!.trialEndsAt!,
    };
  const month = terms.months.find(
    ({ startsAt, endsAt }) => startsAt <= now && now < endsAt,
  );
  if (month) return ofMonth(month);
  const last = terms.months.at(-1);
  const graceEndsAt = AiAddonTermCalculator.graceEndsAt(terms);
  return last && graceEndsAt && last.endsAt <= now && now < graceEndsAt
    ? ofMonth(last)
    : null;
}

function ofMonth({ id, dialogs, extra, endsAt }: AiAddonMonth): ClientAiSource {
  return { isTrial: false, period: id, limit: dialogs + extra, endsAt };
}
