import { ApiProperty } from '@nestjs/swagger';
import { StaffMoveSession } from '../interfaces/staff-move-session.interface.js';

export class StaffMoveSessionDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'Send it as groupSessionId of move-to-session',
  })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: string;

  @ApiProperty({ type: Number, description: 'Seats of the session' })
  seats: number;

  @ApiProperty({
    type: Number,
    description:
      'Seats taken by its bookings; more than seats when staff booked over the limit',
  })
  seatsTaken: number;

  static from(session: StaffMoveSession): StaffMoveSessionDto {
    return {
      ...session,
      startAt: session.startAt.toISOString(),
      endAt: session.endAt.toISOString(),
    };
  }
}
