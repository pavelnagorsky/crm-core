import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentsSummary } from '../interfaces/payments-summary.interface.js';
import { ReceivedTotal } from '../interfaces/received-total.interface.js';
import { PaymentsCurrencySummaryDto } from './payments-currency-summary.dto.js';
import { ReceivedMoneyDto } from './received-money.dto.js';

export class PaymentsSummaryDto {
  @ApiProperty({ type: String, format: 'date-time' })
  previousFrom: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Exclusive',
  })
  previousTo: Date;

  @ApiProperty({
    type: () => PaymentsCurrencySummaryDto,
    isArray: true,
    description:
      'One entry a currency; empty: no payments in both periods and no open requests',
  })
  currencies: PaymentsCurrencySummaryDto[];

  static of(summary: PaymentsSummary): PaymentsSummaryDto {
    const { received, previousReceived, open } = summary;
    const currencies = new Set(
      [...received, ...previousReceived, ...open].map((item) => item.currency),
    );
    return Object.assign(new PaymentsSummaryDto(), {
      previousFrom: summary.previousFrom,
      previousTo: summary.previousTo,
      currencies: [...currencies].sort().map((currency) => {
        const ofCurrency = (totals: ReceivedTotal[]) =>
          totals.filter((item) => item.currency === currency);
        const waiting = open.find((item) => item.currency === currency);
        return Object.assign(new PaymentsCurrencySummaryDto(), {
          currency,
          received: ReceivedMoneyDto.of(ofCurrency(received)),
          previous: ReceivedMoneyDto.of(ofCurrency(previousReceived)),
          openAmount: MoneyUtils.format(waiting?.amount ?? 0),
          openCount: waiting?.count ?? 0,
        });
      }),
    });
  }
}
