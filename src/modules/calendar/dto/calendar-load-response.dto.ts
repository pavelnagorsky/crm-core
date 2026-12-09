import { ApiProperty } from '@nestjs/swagger';
import { CalendarLoadResult } from '../../occupancy/interfaces/calendar-load-result.interface.js';
import { CalendarLoadDayDto } from './calendar-load-day.dto.js';

export class CalendarLoadResponseDto {
  @ApiProperty({ type: String, description: 'First local date, YYYY-MM-DD' })
  from: string;

  @ApiProperty({ type: String, description: 'Last local date, YYYY-MM-DD' })
  to: string;

  @ApiProperty({ type: String })
  timezone: string;

  @ApiProperty({ type: CalendarLoadDayDto, isArray: true })
  days: CalendarLoadDayDto[];

  static fromResult(result: CalendarLoadResult): CalendarLoadResponseDto {
    return Object.assign(new CalendarLoadResponseDto(), {
      from: result.from,
      to: result.to,
      timezone: result.timezone,
      days: result.days.map(CalendarLoadDayDto.fromResult),
    });
  }
}
