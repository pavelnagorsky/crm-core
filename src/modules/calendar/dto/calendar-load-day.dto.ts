import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CalendarLoadDay } from '../../occupancy/interfaces/calendar-load-day.interface.js';
import { CalendarLoadStaffDto } from './calendar-load-staff.dto.js';

export class CalendarLoadDayDto {
  @ApiProperty({ type: String, description: 'Local date, YYYY-MM-DD' })
  date: string;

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

  @ApiProperty({ type: Number, description: 'Seats of those sessions' })
  seats: number;

  @ApiProperty({
    type: Number,
    description:
      'Seats taken: «41 место из 66». More than `seats` when staff went over the limit',
  })
  seatsTaken: number;

  @ApiProperty({ type: Number })
  bookingCount: number;

  @ApiProperty({ type: String, nullable: true })
  servicesTotal: string | null;

  @ApiProperty({ type: Number })
  freeMinutesFromNow: number;

  @ApiProperty({ type: Number, description: 'Longest free window in minutes' })
  longestWindow: number;

  @ApiProperty({ type: CalendarLoadStaffDto, isArray: true })
  staff: CalendarLoadStaffDto[];

  static fromResult(day: CalendarLoadDay): CalendarLoadDayDto {
    return Object.assign(new CalendarLoadDayDto(), {
      ...day,
      servicesTotal:
        day.servicesTotal === null
          ? null
          : MoneyUtils.format(day.servicesTotal),
      staff: day.staff.map(CalendarLoadStaffDto.fromResult),
    });
  }
}
