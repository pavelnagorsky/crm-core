import { RenewalConsent } from '@prisma/client';

/** What is bought again and again: the plan or the pack of the AI, by the month or by the year. */
export type RenewalTerms = Pick<
  RenewalConsent,
  | 'purpose'
  | 'planId'
  | 'addonDialogs'
  | 'billingPeriod'
  | 'currency'
  | 'amount'
>;
