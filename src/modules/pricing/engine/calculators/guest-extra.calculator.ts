import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import { GuestExtra } from '../interfaces/guest-extra.interface.js';
import { PricingServiceEntry } from '../interfaces/pricing-service-entry.interface.js';

/**
 * The extra for guests on a resource (docs/resources-rental-tech.md, 6):
 * extraPersonPrice x max(0, people - included), included = peopleIncluded ?? peopleMax.
 * Booking validates people against peopleMax; here a bad count never gives a negative extra.
 */
export class GuestExtraCalculator {
  private constructor() {}

  /** Null when the line pays nothing for guests. */
  static of(
    service: PricingServiceEntry,
    people: number | undefined,
  ): GuestExtra | null {
    if (service.peopleMax === null || service.extraPersonPrice === null)
      return null;
    const included = service.peopleIncluded ?? service.peopleMax;
    const over = Math.max(0, (people ?? 1) - included);
    if (over === 0 || service.extraPersonPrice === 0) return null;
    return { included, over, amount: over * service.extraPersonPrice };
  }

  /** Title of the PEOPLE layer: «4 в цене, доплата за 2 гостей». */
  static title(extra: GuestExtra): string {
    return `${extra.included} в цене, доплата за ${extra.over} ${russianPlural(extra.over, 'гостя', 'гостей', 'гостей')}`;
  }
}
