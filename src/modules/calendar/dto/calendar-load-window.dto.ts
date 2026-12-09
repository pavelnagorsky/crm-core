import { ApiProperty } from '@nestjs/swagger';
import { CalendarLoadWindow } from '../../occupancy/interfaces/calendar-load-window.interface.js';

export class CalendarLoadWindowDto {
  @ApiProperty({ type: String, description: 'Local start time, HH:mm' })
  start: string;

  @ApiProperty({ type: String, description: 'Local end time, HH:mm' })
  end: string;

  @ApiProperty({ type: Number })
  minutes: number;

  static fromResult(window: CalendarLoadWindow): CalendarLoadWindowDto {
    return Object.assign(new CalendarLoadWindowDto(), window);
  }
}
