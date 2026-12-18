import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { IsCalendarDateWithin } from '../../../shared/time/decorators/is-calendar-date-within.validator.js';
import { IsDateRangeValid } from '../../staff/decorators/is-date-range-valid.decorator.js';
import { STAFF_PERFORMANCE_MAX_DAYS } from '../constants/staff-performance.constants.js';

@IsDateRangeValid()
export class ResourceInsightsRequestDto {
  @ApiProperty({
    type: String,
    example: '2026-11-10',
    description: 'First day of the period in the location, YYYY-MM-DD.',
  })
  @IsDateString()
  from: string;

  @ApiProperty({
    type: String,
    example: '2026-12-09',
    description: `Last day of the period in the location, YYYY-MM-DD, inclusive. At most ${STAFF_PERFORMANCE_MAX_DAYS} days.`,
  })
  @IsDateString()
  @IsCalendarDateWithin('from', STAFF_PERFORMANCE_MAX_DAYS)
  to: string;
}
