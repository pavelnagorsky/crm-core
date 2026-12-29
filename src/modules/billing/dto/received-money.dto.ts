import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import { ApiSignedAmount } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ReceivedTotal } from '../interfaces/received-total.interface.js';
import { sumByCurrency } from '../rules/platform-money.rules.js';

/** Money that came in a period less what went back in it, in one currency. */
export class ReceivedMoneyDto {
  @ApiSignedAmount()
  total: string;

  @ApiSignedAmount()
  plans: string;

  @ApiSignedAmount()
  ai: string;

  @ApiSignedAmount()
  other: string;

  @ApiProperty({ description: 'Number of payments' })
  count: number;

  /** `totals` are of one currency. */
  static of(totals: ReceivedTotal[]): ReceivedMoneyDto {
    const sum = (items: ReceivedTotal[]) =>
      MoneyUtils.format(sumByCurrency(items)[0]?.amount ?? 0);
    const of = (wanted: SubscriptionPaymentPurpose) =>
      sum(totals.filter(({ purpose }) => purpose === wanted));
    return Object.assign(new ReceivedMoneyDto(), {
      total: sum(totals),
      plans: of(SubscriptionPaymentPurpose.PLAN),
      ai: of(SubscriptionPaymentPurpose.AI_CLIENT_BOOKING),
      other: of(SubscriptionPaymentPurpose.OTHER),
      count: totals.reduce((count, item) => count + item.count, 0),
    });
  }
}
