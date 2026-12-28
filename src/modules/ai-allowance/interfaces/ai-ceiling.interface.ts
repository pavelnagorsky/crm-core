import { BillingSettings } from '@prisma/client';
import { AiCeilingStep } from '../enums/ai-ceiling-step.enum.js';

/** How much a feature of the AI may cost Klendo in a day. Shares are of the number in the settings. */
export interface AiCeiling {
  limitField: keyof Pick<
    BillingSettings,
    'aiDailySpendingLimit' | 'aiClientDailySpendingLimit'
  >;
  /** Where brands that have not paid stop: they never stop those that have. */
  unpaidShare: number;
  /** Where everybody stops. */
  paidShare: number;
  /** What Klendo is told about. */
  steps: readonly { share: number; step: AiCeilingStep }[];
}
