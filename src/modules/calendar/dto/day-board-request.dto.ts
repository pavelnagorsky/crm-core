import { ApiProperty } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

export class DayBoardRequestDto {
  @ApiProperty({
    type: String,
    example: '2026-12-05',
    description: 'Day in the location time zone',
  })
  @IsCalendarDate()
  day: string;
}
