import { ApiProperty } from '@nestjs/swagger';

/** A future booking an operation took off the abonement. */
export class ReleasedAbonementBookingDto {
  @ApiProperty({ type: String, format: 'uuid' })
  bookingId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({ type: String })
  serviceTitle: string;
}
