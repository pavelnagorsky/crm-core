import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ReceivedTotal } from '../interfaces/received-total.interface.js';
import { sumByCurrency } from '../rules/platform-money.rules.js';

/** Money that came in a period, in one currency. */
export class ReceivedMoneyDto {
  @ApiPrice()
  total: string;

  @ApiPrice()
  plans: string;

  @ApiPrice()
  ai: string;

  @ApiProperty({ description: 'Number of payments' })
  count: number;

  /** `totals` are of one currency. */
  static of(totals: ReceivedTotal[]): ReceivedMoneyDto {
    const sum = (items: ReceivedTotal[]) =>
      MoneyUtils.format(sumByCurrency(items)[0]?.amount ?? 0);
    const isPlan = ({ purpose }: ReceivedTotal) =>
      purpose === SubscriptionPaymentPurpose.PLAN;
    return Object.assign(new ReceivedMoneyDto(), {
      total: sum(totals),
      plans: sum(totals.filter(isPlan)),
      ai: sum(totals.filter((item) => !isPlan(item))),
      count: totals.reduce((count, item) => count + item.count, 0),
    });
  }
}
