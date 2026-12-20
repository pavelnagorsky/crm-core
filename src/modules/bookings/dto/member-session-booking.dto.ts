import { ApiProperty } from '@nestjs/swagger';
import { MemberSessionBooking } from '../interfaces/member-session-booking.interface.js';

export class MemberSessionBookingDto implements MemberSessionBooking {
  @ApiProperty({ type: String, format: 'uuid' })
  bookingId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  sessionId: string;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({
    type: Boolean,
    description: 'The seat of the client goes by an abonement',
  })
  byAbonement: boolean;
}
