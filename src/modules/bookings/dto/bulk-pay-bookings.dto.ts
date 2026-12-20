import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import { PaymentMethod } from '@prisma/client';
import { BulkBookingIdsDto } from './bulk-booking-ids.dto.js';

const BULK_PAYMENT_METHODS = [PaymentMethod.CASH, PaymentMethod.CARD] as const;

export class BulkPayBookingsDto extends BulkBookingIdsDto {
  @ApiProperty({
    enum: BULK_PAYMENT_METHODS,
    description: 'How every booking was paid, each for its whole amount due',
  })
  @IsIn(BULK_PAYMENT_METHODS)
  method: (typeof BULK_PAYMENT_METHODS)[number];

  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'New key per action, reused for retries: a booking paid by the first attempt is not paid twice',
  })
  @IsUUID()
  idempotencyKey: string;
}
