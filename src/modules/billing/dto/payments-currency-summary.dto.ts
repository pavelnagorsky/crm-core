import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { ReceivedMoneyDto } from './received-money.dto.js';

export class PaymentsCurrencySummaryDto {
  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({ type: () => ReceivedMoneyDto })
  received: ReceivedMoneyDto;

  @ApiProperty({
    type: () => ReceivedMoneyDto,
    description: 'The same for the previous period',
  })
  previous: ReceivedMoneyDto;

  @ApiPrice({ description: 'Sum of open requests, whatever the period' })
  openAmount: string;

  @ApiProperty({ description: 'Number of open requests, whatever the period' })
  openCount: number;
}
