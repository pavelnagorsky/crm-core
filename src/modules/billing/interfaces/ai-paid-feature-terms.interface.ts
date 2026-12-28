import { SubscriptionPaymentPurpose } from '@prisma/client';

/** A feature of the AI with a term and payments of its own: a pack of dialogues for every paid month. */
export interface AiPaidFeatureTerms {
  kind: 'paid';
  /** The trial ends with its days or its dialogues, whichever is first. */
  trialDays: number;
  trialLimit: number;
  purpose: SubscriptionPaymentPurpose;
}
