import { ApiProperty } from '@nestjs/swagger';
import { CalendarLoadStaffDay } from '../../occupancy/interfaces/calendar-load-staff-day.interface.js';
import { CalendarLoadWindowDto } from './calendar-load-window.dto.js';

export class CalendarLoadStaffDto {
  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({ type: String, nullable: true, description: 'Shift start, HH:mm' })
  shiftStart: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Shift end, HH:mm' })
  shiftEnd: string | null;

  @ApiProperty({ type: Number })
  workMinutes: number;

  @ApiProperty({ type: Number })
  busyMinutes: number;

  @ApiProperty({ type: Number })
  loadPercent: number;

  @ApiProperty({ type: CalendarLoadWindowDto, isArray: true })
  freeWindows: CalendarLoadWindowDto[];

  static fromResult(staff: CalendarLoadStaffDay): CalendarLoadStaffDto {
    return Object.assign(new CalendarLoadStaffDto(), {
      ...staff,
      freeWindows: staff.freeWindows.map(CalendarLoadWindowDto.fromResult),
    });
  }
}
