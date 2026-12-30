import { RenewalConsent } from '@prisma/client';

export type BoughtTerms = Pick<RenewalConsent, 'planId' | 'addonDialogs'> & {
  /** Null: a bigger pack for the paid months. */
  billingPeriod: RenewalConsent['billingPeriod'] | null;
};

/** Paid once, the very thing auto-renewal goes on with leaves it on. */
export const isSameTerms = (
  consent: RenewalConsent,
  { planId, addonDialogs, billingPeriod }: BoughtTerms,
): boolean =>
  consent.planId === planId &&
  consent.addonDialogs === addonDialogs &&
  consent.billingPeriod === billingPeriod;
