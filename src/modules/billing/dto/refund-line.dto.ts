import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { RefundLine } from '../payments/refunds/interfaces/refund-line.interface.js';

/** Months in a row of one price that stay paid. */
export class RefundLineDto {
  @ApiProperty({ type: String, format: 'date-time' })
  startsAt: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  endsAt: Date;

  @ApiProperty()
  months: number;

  @ApiPrice({ description: 'Of a month' })
  price: string;

  static of({ startsAt, endsAt, months, price }: RefundLine): RefundLineDto {
    return Object.assign(new RefundLineDto(), {
      startsAt,
      endsAt,
      months,
      price: MoneyUtils.format(price),
    });
  }
}
