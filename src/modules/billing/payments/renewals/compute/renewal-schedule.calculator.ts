import { BillingPeriod } from '@prisma/client';
import { SubscriptionNoticeCalculator } from '../../../compute/subscription-notice.calculator.js';
import {
  ANNOUNCE_DAYS,
  ANNOUNCE_DAYS_YEAR,
  RETRY_DAYS,
} from '../constants/renewal-timing.js';

/** When a saved card is charged and when the owners hear about it: at 10:00 of the business. */
export class RenewalScheduleCalculator {
  private constructor() {}

  /** The last paid day. `periodEnd` is exclusive. */
  static chargeAt(periodEnd: Date, timezone: string): Date {
    return SubscriptionNoticeCalculator.fireAt(
      new Date(periodEnd.getTime() - 1),
      0,
      timezone,
    );
  }

  /** The moment of the nearest letter that is due already; null: too early. */
  static announceFrom(
    chargeAt: Date,
    billingPeriod: BillingPeriod,
    timezone: string,
    now: Date,
  ): Date | null {
    const days =
      billingPeriod === BillingPeriod.YEAR ? ANNOUNCE_DAYS_YEAR : ANNOUNCE_DAYS;
    return days
      .map((before) =>
        SubscriptionNoticeCalculator.fireAt(chargeAt, -before, timezone),
      )
      .filter((moment) => moment <= now)
      .reduce<Date | null>(
        (last, moment) => (last && last > moment ? last : moment),
        null,
      );
  }

  /** After refusal `number` (from 1) of the tries begun at `firstAt`; null: enough. */
  static retryAt(firstAt: Date, number: number, timezone: string): Date | null {
    const days = RETRY_DAYS[number - 1];
    return days === undefined
      ? null
      : SubscriptionNoticeCalculator.fireAt(firstAt, days, timezone);
  }
}
