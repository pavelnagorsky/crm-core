import { ApiProperty } from '@nestjs/swagger';
import { CalendarLoadStaffDay } from '../../occupancy/interfaces/calendar-load-staff-day.interface.js';
import { CalendarLoadWindowDto } from './calendar-load-window.dto.js';

export class CalendarLoadStaffDto {
  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Shift start, HH:mm',
  })
  shiftStart: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Shift end, HH:mm',
  })
  shiftEnd: string | null;

  @ApiProperty({ type: Number })
  workMinutes: number;

  @ApiProperty({ type: Number })
  busyMinutes: number;

  @ApiProperty({
    type: Number,
    description:
      'Visits load by time, group sessions by the seats taken. Only sessions in the capacity: seats taken of all seats',
  })
  loadPercent: number;

  @ApiProperty({ type: Number, description: 'Group sessions of the day' })
  sessionCount: number;

  @ApiProperty({
    type: Number,
    description:
      'Minutes of those sessions inside `workMinutes`: a period where they make all of it is loaded by seats',
  })
  sessionMinutes: number;

  @ApiProperty({ type: Number, description: 'Seats of those sessions' })
  seats: number;

  @ApiProperty({
    type: Number,
    description:
      'Seats taken: «41 место из 66». More than `seats` when staff went over the limit',
  })
  seatsTaken: number;

  @ApiProperty({ type: CalendarLoadWindowDto, isArray: true })
  freeWindows: CalendarLoadWindowDto[];

  static fromResult(staff: CalendarLoadStaffDay): CalendarLoadStaffDto {
    return Object.assign(new CalendarLoadStaffDto(), {
      ...staff,
      freeWindows: staff.freeWindows.map(CalendarLoadWindowDto.fromResult),
    });
  }
}
