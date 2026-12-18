import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Matches, Max, Min } from 'class-validator';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { HoursDayText } from '../interfaces/hours-day-text.interface.js';
import { HoursDay } from '../interfaces/hours-day.interface.js';

/** Open hours of one weekday; a weekday that is not listed is closed. */
export class HoursDayDto implements HoursDayText {
  @ApiProperty({ type: Number, minimum: 1, maximum: 7, description: '1 - Monday, 7 - Sunday' })
  @IsInt()
  @Min(1)
  @Max(7)
  weekday: number;

  @ApiProperty({ type: String, example: '10:00' })
  @Matches(regularExpressions.time)
  open: string;

  @ApiProperty({ type: String, example: '24:00', description: 'After open; 24:00 is the end of the day' })
  @Matches(regularExpressions.timeOrDayEnd)
  close: string;

  static from(day: HoursDay): HoursDayDto {
    const dto = new HoursDayDto();
    dto.weekday = day.weekday;
    dto.open = TimeUtils.minutesToHHmm(day.openMinute);
    dto.close = TimeUtils.minutesToHHmm(day.closeMinute);
    return dto;
  }
}
