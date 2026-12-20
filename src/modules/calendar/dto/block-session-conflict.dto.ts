import { ApiProperty } from '@nestjs/swagger';
import { CalendarSessionView } from '../interfaces/calendar-session-view.interface.js';

export class BlockSessionConflictDto {
  @ApiProperty({ type: String, format: 'uuid' })
  groupSessionId: string;

  @ApiProperty({ type: String, description: 'The service of the session' })
  title: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: string;

  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({ type: Number })
  seats: number;

  @ApiProperty({ type: Number, description: 'Seats taken by bookings' })
  seatsTaken: number;

  static fromView(view: CalendarSessionView): BlockSessionConflictDto {
    return Object.assign(new BlockSessionConflictDto(), {
      groupSessionId: view.id,
      title: view.serviceTitle,
      startAt: view.startAt.toISOString(),
      endAt: view.endAt.toISOString(),
      staffId: view.staffId,
      staffName: view.staffName,
      seats: view.seats,
      seatsTaken: view.seatsTaken,
    } satisfies BlockSessionConflictDto);
  }
}
