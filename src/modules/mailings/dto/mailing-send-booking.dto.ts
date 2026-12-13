import { ApiProperty } from '@nestjs/swagger';
import { BookingStatus } from '@prisma/client';

/** The booking attributed to a message. */
export class MailingSendBookingDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  status: BookingStatus;
}
