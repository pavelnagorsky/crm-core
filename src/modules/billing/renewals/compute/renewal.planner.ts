import {
  Prisma,
  ProviderOperationState,
  RenewalConsent,
  RenewalProblem,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { BillingPeriodCalculator } from '../../compute/billing-period.calculator.js';
import { RenewalScheduleCalculator } from '../../payments/renewals/compute/renewal-schedule.calculator.js';
import {
  ANNOUNCED_FOR_MS,
  PRICE_NOTICE_MS,
} from '../../payments/renewals/constants/renewal-timing.js';
import { AttemptWithPayment } from '../../payments/renewals/interfaces/attempt-with-payment.interface.js';
import { RenewalOffer } from '../interfaces/renewal-offer.interface.js';
import { RenewalQuestion } from '../interfaces/renewal-question.interface.js';
import { RenewalStep } from '../interfaces/renewal-step.interface.js';

const NOTHING: Omit<RenewalStep, 'problem'> = {
  nextChargeAt: null,
  amount: null,
  prices: {},
  priceNoticeFrom: null,
  announces: false,
  forgetsTelling: false,
  announcesWaiting: false,
  charges: false,
};

/** The rules of auto-renewal (docs/online-payments-tech-plan.md, section 8): what to do about a consent at `now`. */
export class RenewalPlanner {
  private constructor() {}

  static step(question: RenewalQuestion): RenewalStep {
    const { consent, offer, attempts, isHeld, isInvoiced, isLost } = question;
    const { timezone, now } = question;
    const problem = RenewalPlanner.problemOf(question);
    if (problem || !offer?.price) return { ...NOTHING, problem };

    const last = attempts.at(-1);
    const prices = RenewalPlanner.maturedPrice(consent, now);
    const agreed = { ...consent, ...prices };
    const chargeAt =
      last?.retryAt ?? RenewalPlanner.chargeAt(consent, offer, timezone, now);
    const amount = RenewalPlanner.amount(agreed, offer.price.amount, chargeAt);
    if (last?.payment.status === SubscriptionPaymentStatus.PENDING)
      return { ...NOTHING, problem: null, amount, prices };

    if ((isInvoiced || isLost) && !last)
      return RenewalPlanner.waiting(offer, { amount, prices }, question);

    const isAnnounced = isAbout(consent, offer);
    const announceFrom = RenewalScheduleCalculator.announceFrom(
      chargeAt,
      offer.billingPeriod,
      timezone,
      now,
    );
    const announces =
      !last &&
      !!announceFrom &&
      (!isAnnounced || consent.announcedAt! < announceFrom);
    const step: RenewalStep = {
      ...NOTHING,
      problem: null,
      nextChargeAt: chargeAt,
      amount:
        isAnnounced && !announces
          ? Prisma.Decimal.min(amount, consent.announcedAmount!)
          : amount,
      prices,
      announces,
      charges: isAnnounced && !isHeld && now >= chargeAt,
    };
    const known = agreed.newAmount ?? agreed.amount;
    if (offer.price.amount.lte(known)) return step;
    return {
      ...step,
      prices: {
        ...prices,
        newAmount: offer.price.amount,
        newAmountNoticedAt: now,
      },
      priceNoticeFrom: RenewalPlanner.firstAfterNotice(
        chargeAt,
        offer,
        timezone,
        now,
      ),
    };
  }

  /** The day of the next charge if nobody has been told about it: the last paid day, but a day is left to change one's mind. */
  static firstChargeAt(periodEnd: Date, timezone: string, now: Date): Date {
    const usual = RenewalScheduleCalculator.chargeAt(periodEnd, timezone);
    const earliest = new Date(now.getTime() + ANNOUNCED_FOR_MS);
    return usual > earliest ? usual : earliest;
  }

  /** The day stays the usual one: when it has passed, the usual reminders are of use again. */
  private static waiting(
    { periodEnd, billingPeriod }: RenewalOffer,
    known: Pick<RenewalStep, 'amount' | 'prices'>,
    { isInvoiced, timezone, now }: RenewalQuestion,
  ): RenewalStep {
    const chargeAt = RenewalScheduleCalculator.chargeAt(periodEnd, timezone);
    return {
      ...NOTHING,
      ...known,
      problem: null,
      nextChargeAt: chargeAt,
      forgetsTelling: true,
      announcesWaiting:
        isInvoiced &&
        !!RenewalScheduleCalculator.announceFrom(
          chargeAt,
          billingPeriod,
          timezone,
          now,
        ),
    };
  }

  private static problemOf({
    consent,
    offer,
    attempts,
    canCharge,
    isHeld,
    timezone,
    now,
  }: RenewalQuestion): RenewalProblem | null {
    if (!offer) return RenewalProblem.TERMS_CHANGED;
    const last = attempts.at(-1);
    // Before anything that tells the owner to pay by themselves, and also when we do not ask the provider any more.
    if (last && isMoneyUnknown(last, isHeld))
      return RenewalProblem.CHARGE_UNKNOWN;
    if (offer.problem) return offer.problem;
    if (!isAgreed(consent, offer)) return RenewalProblem.TERMS_CHANGED;
    if (!canCharge) return RenewalProblem.PROVIDER;
    if (last) {
      const isOver =
        last.payment.status !== SubscriptionPaymentStatus.PENDING &&
        (!last.retryAt || last.retryAt >= offer.graceEndsAt);
      return isOver ? RenewalProblem.CHARGE_FAILED : null;
    }
    // Agreed on the last grace day: there is no time left to tell about the charge.
    return RenewalPlanner.chargeAt(consent, offer, timezone, now) >=
      offer.graceEndsAt
      ? RenewalProblem.CLOSED
      : null;
  }

  private static chargeAt(
    consent: RenewalConsent,
    offer: RenewalOffer,
    timezone: string,
    now: Date,
  ): Date {
    return isAbout(consent, offer)
      ? consent.announcedChargeAt!
      : RenewalPlanner.firstChargeAt(offer.periodEnd, timezone, now);
  }

  private static maturedPrice(
    { newAmount, newAmountNoticedAt }: RenewalConsent,
    now: Date,
  ): RenewalStep['prices'] {
    return newAmount && isNoticed(newAmountNoticedAt!, now)
      ? { amount: newAmount, newAmount: null, newAmountNoticedAt: null }
      : {};
  }

  /** Never more than the owners were told about in time, and less when it costs less now. */
  private static amount(
    { amount, newAmount, newAmountNoticedAt }: RenewalConsent,
    current: Prisma.Decimal,
    chargeAt: Date,
  ): Prisma.Decimal {
    const most =
      newAmount && isNoticed(newAmountNoticedAt!, chargeAt)
        ? newAmount
        : amount;
    return Prisma.Decimal.min(current, most);
  }

  private static firstAfterNotice(
    chargeAt: Date,
    { billingPeriod }: RenewalOffer,
    timezone: string,
    now: Date,
  ): Date {
    return isNoticed(now, chargeAt)
      ? chargeAt
      : TimeUtils.addMonthsAnchoredInTz(
          chargeAt,
          BillingPeriodCalculator.months(billingPeriod),
          TimeUtils.toZonedParts(chargeAt, timezone).day,
          timezone,
        );
  }
}

const isNoticed = (noticedAt: Date, moment: Date): boolean =>
  noticedAt.getTime() + PRICE_NOTICE_MS <= moment.getTime();

/** The owners have been told about the charge at this end of the paid period. */
const isAbout = (
  { announcedFor }: RenewalConsent,
  { periodEnd }: RenewalOffer,
) => announcedFor?.getTime() === periodEnd.getTime();

/** The same thing in the same currency. A price agreed by hand waits for the owner when it has grown. */
function isAgreed(consent: RenewalConsent, offer: RenewalOffer): boolean {
  const { price } = offer;
  return (
    !!price &&
    consent.planId === offer.planId &&
    consent.addonDialogs === offer.addonDialogs &&
    consent.billingPeriod === offer.billingPeriod &&
    consent.currency === price.currency &&
    !(offer.hasOwnPrice && price.amount.gt(consent.amount))
  );
}

/** Closed by us while the charge has no end, or its money has come and waits for a decision. */
const isMoneyUnknown = (
  { payment: { status, operations } }: AttemptWithPayment,
  isHeld: boolean,
): boolean =>
  status !== SubscriptionPaymentStatus.PENDING &&
  status !== SubscriptionPaymentStatus.PAID &&
  operations.some(
    ({ state }) =>
      state === ProviderOperationState.EXPIRED ||
      (isHeld && state === ProviderOperationState.SUCCEEDED),
  );
