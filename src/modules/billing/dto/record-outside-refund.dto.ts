import { ApiProperty } from '@nestjs/swagger';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { RecordMoneyBackDto } from './record-money-back.dto.js';

/** A refund made past us that no provider has told about. */
export class RecordOutsideRefundDto extends RecordMoneyBackDto {
  @IsPositivePrice()
  amount: string;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'When the money went back; not in the future',
  })
  @IsCalendarDate()
  refundedOn: string;
}
