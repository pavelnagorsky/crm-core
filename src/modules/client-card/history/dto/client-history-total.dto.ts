import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../../shared/decorators/api-decimal.decorator.js';
import { ClientHistoryTotal } from '../../../../shared/interfaces/client-history-total.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';

export class ClientHistoryTotalDto {
  @ApiProperty({ type: String, description: 'ISO 4217 code' })
  currency: string;

  @ApiProperty({ type: Number })
  count: number;

  @ApiSignedAmount()
  amount: string;

  static fromTotal(total: ClientHistoryTotal): ClientHistoryTotalDto {
    return Object.assign(new ClientHistoryTotalDto(), {
      currency: total.currency,
      count: total.count,
      amount: MoneyUtils.format(total.amount),
    });
  }
}
