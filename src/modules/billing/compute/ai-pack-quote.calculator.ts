import { HttpStatus } from '@nestjs/common';
import { AiAddonPaymentKind, BillingPeriod, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AiAddonMonth } from '../interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../interfaces/ai-addon-terms.interface.js';
import { AiPackChoice } from '../interfaces/ai-pack-choice.interface.js';
import { AiPackOffer } from '../interfaces/ai-pack-offer.interface.js';
import { AiPackQuote } from '../interfaces/ai-pack-quote.interface.js';
import { AiPackWithPrices } from '../interfaces/ai-pack-with-prices.interface.js';
import { AiAddonTermCalculator } from './ai-addon-term.calculator.js';
import { AiPackOfferResolver } from './ai-pack-offer.resolver.js';
import { BillingPeriodCalculator } from './billing-period.calculator.js';

/**
 * What a pack costs a business today. More dialogues than in the month that goes on: the whole difference for it and for
 * every month paid ahead. Otherwise new months after the paid ones.
 */
export class AiPackQuoteCalculator {
  private constructor() {}

  static quote(
    terms: AiAddonTerms,
    packs: readonly AiPackWithPrices[],
    choice: AiPackChoice,
    now: Date,
  ): AiPackQuote {
    const offer = AiPackOfferResolver.offers(packs, terms).find(
      ({ dialogs }) => dialogs === choice.dialogs,
    );
    if (!offer) throw notAvailable();
    const months = AiPackQuoteCalculator.upgradable(terms, offer.dialogs, now);
    return months.length
      ? AiPackQuoteCalculator.upgrade(terms, packs, offer, months)
      : AiPackQuoteCalculator.period(terms, offer, choice.billingPeriod, now);
  }

  /** The months a bigger pack is paid for; none: the pack is not bigger than the one that goes on. */
  static upgradable(
    terms: AiAddonTerms,
    dialogs: number,
    now: Date,
  ): AiAddonMonth[] {
    const remaining = AiAddonTermCalculator.remaining(terms, now);
    if (!remaining.length || dialogs <= remaining[0].dialogs) return [];
    return remaining.filter((month) => month.dialogs < dialogs);
  }

  private static period(
    terms: AiAddonTerms,
    offer: AiPackOffer,
    billingPeriod: BillingPeriod,
    now: Date,
  ): AiPackQuote {
    const amount =
      billingPeriod === BillingPeriod.YEAR ? offer.year : offer.month;
    if (!amount) throw notAvailable();
    const months = AiAddonTermCalculator.months(
      AiAddonTermCalculator.nextStart(terms, now, now),
      BillingPeriodCalculator.months(billingPeriod),
      terms,
    );
    return AiPackQuoteCalculator.build(terms, offer, amount, months, {
      kind: AiAddonPaymentKind.PERIOD,
      billingPeriod,
      monthIds: [],
      validUntil: null,
    });
  }

  private static upgrade(
    terms: AiAddonTerms,
    packs: readonly AiPackWithPrices[],
    offer: AiPackOffer,
    months: AiAddonMonth[],
  ): AiPackQuote {
    const amount = months.reduce((sum, { dialogs, payment }) => {
      const current = AiPackOfferResolver.find(packs, terms, dialogs);
      if (!current || current.currency !== offer.currency) throw notAvailable();
      return sum.plus(
        monthlyDifference(current, offer, payment?.billingPeriod ?? null),
      );
    }, new Prisma.Decimal(0));
    if (amount.lte(0)) throw notAvailable();
    return AiPackQuoteCalculator.build(terms, offer, amount, months, {
      kind: AiAddonPaymentKind.UPGRADE,
      billingPeriod: null,
      monthIds: months.map(({ id }) => id),
      validUntil: months[0].endsAt,
    });
  }

  private static build(
    { subscription }: AiAddonTerms,
    { dialogs, currency }: AiPackOffer,
    amount: Prisma.Decimal,
    months: Pick<AiAddonMonth, 'startsAt' | 'endsAt'>[],
    rest: Pick<
      AiPackQuote,
      'kind' | 'billingPeriod' | 'monthIds' | 'validUntil'
    >,
  ): AiPackQuote {
    const periodEnd = months.at(-1)!.endsAt;
    return {
      ...rest,
      dialogs,
      price: {
        countryCode: subscription.countryCode,
        currency: currency!,
        amount: MoneyUtils.quantize(amount),
      },
      periodStart: months[0].startsAt,
      periodEnd,
      planEndsAt:
        subscription.accessEndsAt < periodEnd
          ? subscription.accessEndsAt
          : null,
    };
  }
}

/** A month of a paid year costs a twelfth of it. A pack without a price of a year is counted by the month. */
function monthlyDifference(
  from: AiPackOffer,
  to: AiPackOffer,
  billingPeriod: BillingPeriod | null,
): Prisma.Decimal {
  if (billingPeriod === BillingPeriod.YEAR && from.year && to.year)
    return to.year.minus(from.year).div(12);
  if (!from.month || !to.month) throw notAvailable();
  return to.month.minus(from.month);
}

function notAvailable(): AppException {
  return new AppException(
    ErrorCode.AI_PACK_NOT_AVAILABLE,
    HttpStatus.CONFLICT,
  );
}
