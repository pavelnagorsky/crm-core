import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { Money } from '../../billing/interfaces/money.interface.js';

export class PlatformAnalyticsAmountDto {
  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiPrice()
  amount: string;

  static fromMoney({ currency, amount }: Money): PlatformAnalyticsAmountDto {
    return Object.assign(new PlatformAnalyticsAmountDto(), {
      currency,
      amount: MoneyUtils.format(amount),
    });
  }
}
