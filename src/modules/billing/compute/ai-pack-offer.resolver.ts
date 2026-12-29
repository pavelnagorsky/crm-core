import { BillingPeriod, Prisma } from '@prisma/client';
import { countryDefault } from '../../../shared/geo/country-defaults.js';
import { AiPackOffer } from '../interfaces/ai-pack-offer.interface.js';
import { AiPackTerms } from '../interfaces/ai-pack-terms.interface.js';
import { AiPackWithPrices } from '../interfaces/ai-pack-with-prices.interface.js';
import { SubscriptionPrice } from '../interfaces/subscription-price.interface.js';

/** Packs of dialogues and their prices for a business. A country without prices has none: it writes to us. */
export class AiPackOfferResolver {
  private constructor() {}

  /** On sale today, from the smallest; the pack agreed for the business is among them. */
  static offers(
    packs: readonly AiPackWithPrices[],
    terms: AiPackTerms,
  ): AiPackOffer[] {
    const own = AiPackOfferResolver.own(packs, terms);
    return [
      ...packs
        .filter(({ active, dialogs }) => active && dialogs !== own?.dialogs)
        .map((pack) => AiPackOfferResolver.listed(pack, terms)),
      ...(own ? [own] : []),
    ].sort((a, b) => a.dialogs - b.dialogs);
  }

  /** What a pack costs, on sale or not; null: nobody sells it. */
  static find(
    packs: readonly AiPackWithPrices[],
    terms: AiPackTerms,
    dialogs: number,
  ): AiPackOffer | null {
    const own = AiPackOfferResolver.own(packs, terms);
    if (own?.dialogs === dialogs) return own;
    const pack = packs.find((candidate) => candidate.dialogs === dialogs);
    return pack ? AiPackOfferResolver.listed(pack, terms) : null;
  }

  /** The price of a pack on sale for a period; null: it is not sold by this period. */
  static priceOf(
    packs: readonly AiPackWithPrices[],
    terms: AiPackTerms,
    dialogs: number,
    billingPeriod: BillingPeriod,
  ): (SubscriptionPrice & Pick<AiPackOffer, 'isOwn'>) | null {
    const offer = AiPackOfferResolver.offers(packs, terms).find(
      (it) => it.dialogs === dialogs,
    );
    const amount =
      billingPeriod === BillingPeriod.YEAR ? offer?.year : offer?.month;
    return offer?.currency && amount
      ? {
          countryCode: terms.subscription.countryCode,
          currency: offer.currency,
          amount,
          isOwn: offer.isOwn,
        }
      : null;
  }

  /** An own pack is sold by the month: the price of a year is agreed by hand. */
  private static own(
    packs: readonly AiPackWithPrices[],
    { addon, subscription: { countryCode } }: AiPackTerms,
  ): AiPackOffer | null {
    if (!addon?.customDialogs || !addon.customPrice) return null;
    const listed = packs
      .flatMap(({ prices }) => prices)
      .find((price) => price.countryCode === countryCode);
    const currency = listed?.currency ?? countryDefault(countryCode)?.currency;
    return {
      dialogs: addon.customDialogs,
      isOwn: true,
      currency: currency ?? null,
      month: currency ? addon.customPrice : null,
      year: null,
    };
  }

  private static listed(
    { dialogs, prices }: AiPackWithPrices,
    { subscription: { countryCode } }: AiPackTerms,
  ): AiPackOffer {
    const here = prices.filter((price) => price.countryCode === countryCode);
    const amount = (period: BillingPeriod): Prisma.Decimal | null =>
      here.find(({ billingPeriod }) => billingPeriod === period)?.amount ??
      null;
    return {
      dialogs,
      isOwn: false,
      currency: here[0]?.currency ?? null,
      month: amount(BillingPeriod.MONTH),
      year: amount(BillingPeriod.YEAR),
    };
  }
}
