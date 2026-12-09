import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsUUID,
} from 'class-validator';
import { IsCalendarDateWithin } from '../../../shared/time/decorators/is-calendar-date-within.validator.js';
import { IsDateRangeValid } from '../../staff/decorators/is-date-range-valid.decorator.js';
import { STAFF_PERFORMANCE_MAX_DAYS } from '../constants/staff-performance.constants.js';

@IsDateRangeValid()
export class StaffPerformanceRequestDto {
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

  @ApiProperty({
    type: [String],
    required: false,
    description:
      'Staff members to return, one row each, zeros included. Without it: every member with a visit or a sale in the period, and withoutStaffRevenue.',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    return Array.isArray(value) ? value : [value];
  })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  staffIds?: string[];

  @ApiProperty({
    type: Boolean,
    required: false,
    default: false,
    description: 'Also return the same metrics for the period of the same length right before.',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.toLowerCase() === 'true' : value,
  )
  @IsBoolean()
  compare?: boolean;
}
