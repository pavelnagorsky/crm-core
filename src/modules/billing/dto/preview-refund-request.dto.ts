import { ApiProperty } from '@nestjs/swagger';
import { PaymentRefundReason } from '@prisma/client';
import { IsIn } from 'class-validator';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

/** Money that bought nothing has its own way back. */
export const REFUND_REASONS = Object.values(PaymentRefundReason).filter(
  (reason) => reason !== PaymentRefundReason.NOT_APPLIED,
);

export class PreviewRefundRequestDto {
  @ApiProperty({
    enum: PaymentRefundReason,
    enumName: 'PaymentRefundReason',
    description:
      'OUTSIDE: for a refund that is only written down. NOT_APPLIED is not for a payment',
  })
  @IsIn(REFUND_REASONS)
  reason: PaymentRefundReason;

  @ApiProperty({
    type: String,
    format: 'date',
    description:
      'The day of the letter, not in the future: the months that have begun by then stay paid',
  })
  @IsCalendarDate()
  requestedOn: string;
}
