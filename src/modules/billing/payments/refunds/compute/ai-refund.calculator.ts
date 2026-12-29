import { PaymentRefundAccess, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { AiAddonMonth } from '../../../interfaces/ai-addon-month.interface.js';
import { AiUpgradedMonth } from '../../../interfaces/ai-upgraded-month.interface.js';
import { StartedMonth } from '../interfaces/started-month.interface.js';
import { ChainShift } from './chain-shift.js';

/** A refund of a payment for the AI. `months` are all the months of the business, in order. */
export class AiRefundCalculator {
  private constructor() {}

  /** Null: no months of the payment are known. */
  static startedMonths(
    months: readonly AiAddonMonth[],
    payment: { id: string; amount: Prisma.Decimal },
    letterAt: Date,
  ): StartedMonth[] | null {
    const own = months.filter(({ paymentId }) => paymentId === payment.id);
    if (!own.length) return null;
    return own
      .filter(({ startsAt }) => startsAt <= letterAt)
      .map(({ startsAt, endsAt, monthlyPrice }) => ({
        startsAt,
        endsAt,
        price:
          monthlyPrice ?? MoneyUtils.quantize(payment.amount.div(own.length)),
      }));
  }

  /**
   * The months that are left after a refund. The days given to the ones that are gone go to the end of the chain: they
   * were a present, not a purchase.
   */
  static cut(
    months: readonly AiAddonMonth[],
    paymentId: string,
    access: PaymentRefundAccess,
    letterAt: Date,
    now: Date,
    timezone: string,
  ): AiAddonMonth[] {
    const isGone = (month: AiAddonMonth) =>
      month.paymentId === paymentId &&
      (access === PaymentRefundAccess.REMOVE ||
        (access === PaymentRefundAccess.MONTH_END &&
          month.startsAt > letterAt));
    const gone = months.filter(isGone);
    if (!gone.length) return [...months];
    const cutAt = gone[0].startsAt;
    const left = months.filter((month) => !isGone(month));
    const isAfter = ({ startsAt }: AiAddonMonth) => startsAt > cutAt;
    const chain = [
      ...left.filter((month) => !isAfter(month)),
      ...ChainShift.closer(left.filter(isAfter), cutAt, now, timezone),
    ];
    const gifted = gone.reduce((sum, { giftedDays }) => sum + giftedDays, 0);
    const last = chain.at(-1);
    // A month that ended long before the refunded ones is history.
    if (!gifted || !last || last.endsAt < cutAt) return chain;
    return [
      ...chain.slice(0, -1),
      {
        ...last,
        endsAt: TimeUtils.addDaysInTz(last.endsAt, gifted, timezone),
        giftedDays: last.giftedDays + gifted,
      },
    ];
  }

  /** What the bigger pack has cost for the months that have begun. A month refunded meanwhile has not. */
  static startedUpgrades(
    months: readonly AiAddonMonth[],
    upgraded: readonly AiUpgradedMonth[],
    letterAt: Date,
  ): StartedMonth[] {
    return upgraded.flatMap(({ id, amount }) => {
      const month = months.find((candidate) => candidate.id === id);
      return month && month.startsAt <= letterAt
        ? [
            {
              startsAt: month.startsAt,
              endsAt: month.endsAt,
              price: new Prisma.Decimal(amount),
            },
          ]
        : [];
    });
  }

  /** The unfinished months that get their former size back; with the size they have now. */
  static downgraded(
    months: readonly AiAddonMonth[],
    upgraded: readonly AiUpgradedMonth[],
    access: PaymentRefundAccess,
    letterAt: Date,
    now: Date,
  ): { month: AiAddonMonth; dialogs: number }[] {
    if (access === PaymentRefundAccess.KEEP) return [];
    return upgraded.flatMap(({ id, dialogs }) => {
      const month = months.find((candidate) => candidate.id === id);
      return month &&
        month.endsAt > now &&
        (access === PaymentRefundAccess.REMOVE || month.startsAt > letterAt)
        ? [{ month, dialogs }]
        : [];
    });
  }
}
