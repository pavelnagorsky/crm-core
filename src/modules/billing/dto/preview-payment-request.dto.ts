import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';

/** The field of «Оплачено» that the new end depends on. */
export class PreviewPaymentRequestDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'When the money was paid: not in the future, not before the day of the request',
  })
  @IsDateString()
  paidAt: string;
}
