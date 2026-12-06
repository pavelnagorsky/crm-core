import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsDateString, IsOptional, IsUUID } from 'class-validator';
import { IsCalendarDateWithin } from '../../../shared/time/decorators/is-calendar-date-within.validator.js';
import { IsDateRangeValid } from '../../staff/decorators/is-date-range-valid.decorator.js';
import { CALENDAR_VIEW_MAX_DAYS } from '../constants/slot-limits.constants.js';

@IsDateRangeValid()
export class GetCalendarRequestDto {
  @ApiProperty({
    type: String,
    example: '2026-10-01',
    description: 'Start date (inclusive) YYYY-MM-DD',
  })
  @IsDateString()
  from: string;

  @ApiProperty({
    type: String,
    example: '2026-10-31',
    description: `End date (inclusive) YYYY-MM-DD. from..to is at most ${CALENDAR_VIEW_MAX_DAYS} days (400 VALIDATION_ERROR).`,
  })
  @IsDateString()
  @IsCalendarDateWithin('from', CALENDAR_VIEW_MAX_DAYS)
  to: string;

  @ApiProperty({
    type: [String],
    required: false,
    description:
      'Filter events by staff member UUIDs. Location-level events (staffId=null) are always included.',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    return Array.isArray(value) ? value : [value];
  })
  @IsArray()
  @IsUUID('all', { each: true })
  staffIds?: string[];
}
