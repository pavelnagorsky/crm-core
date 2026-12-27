import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { Money } from '../../billing/interfaces/money.interface.js';

export class PlatformMoneyDto {
  @ApiProperty()
  currency: string;

  @ApiPrice()
  amount: string;

  static fromMoney({ currency, amount }: Money): PlatformMoneyDto {
    return Object.assign(new PlatformMoneyDto(), {
      currency,
      amount: MoneyUtils.format(amount),
    });
  }
}
