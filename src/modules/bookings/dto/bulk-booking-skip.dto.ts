import { ApiProperty } from '@nestjs/swagger';
import { BulkBookingSkip } from '../interfaces/bulk-booking-skip.interface.js';

export class BulkBookingSkipDto implements BulkBookingSkip {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    description:
      'ErrorCode of the refusal (BOOKING_CANNOT_CONFIRM, BOOKING_ALREADY_CANCELLED, ...), NOT_FOUND or FORBIDDEN',
  })
  reason: string;
}
