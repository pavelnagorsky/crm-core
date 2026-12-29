import { Prisma, RenewalConsent } from '@prisma/client';
import { CHARGE_LATE_MS } from '../constants/renewal-timing.js';

/** Agreed, paid with and not switched off. */
export const WORKING_CONSENT_WHERE = {
  activatedAt: { not: null },
  disabledAt: null,
} satisfies Prisma.RenewalConsentWhereInput;

/** Given with a payment that is not applied yet. */
export const AWAITED_CONSENT_WHERE = {
  activatedAt: null,
  disabledAt: null,
} satisfies Prisma.RenewalConsentWhereInput;

/** The card will be charged by itself or is being charged now: «Подписка заканчивается» would only confuse. */
export function isRenewalExpected(
  { problem, nextChargeAt }: Pick<RenewalConsent, 'problem' | 'nextChargeAt'>,
  now: Date,
): boolean {
  return (
    !problem &&
    (!nextChargeAt || nextChargeAt.getTime() + CHARGE_LATE_MS > now.getTime())
  );
}
