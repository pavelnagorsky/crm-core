import { PaymentLink } from '@prisma/client';

/** What a link remembers of its offer. */
export type PaymentLinkTerms = Pick<
  PaymentLink,
  | 'purpose'
  | 'planId'
  | 'planName'
  | 'billingPeriod'
  | 'addonKind'
  | 'addonDialogs'
  | 'title'
  | 'countryCode'
  | 'currency'
  | 'amount'
>;
