import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientMonthMoney } from '../interfaces/client-month-money.interface.js';

export class ClientMonthMoneyDto {
  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({ type: String, example: '120.00' })
  amount: string;

  static fromStats(stats: ClientMonthMoney): ClientMonthMoneyDto {
    return Object.assign(new ClientMonthMoneyDto(), {
      currency: stats.currency,
      amount: MoneyUtils.format(stats.amount),
    });
  }
}
