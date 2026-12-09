import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsOptional,
  Matches,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { BOOKING_SUMMARY_MAX_DAYS } from '../constants/booking-summary.constants.js';
import { BookingSearchFilterDto } from './booking-search-filter.dto.js';

/** The filters of the bookings list, without paging and order, plus the days to total. */
export class BookingSummaryRequestDto extends BookingSearchFilterDto {
  @ApiProperty({
    type: [String],
    format: 'date',
    required: false,
    maxItems: BOOKING_SUMMARY_MAX_DAYS,
    description:
      'Local calendar days (YYYY-MM-DD) to total, for the day groups of the list page. Repeat the key: ?days=2026-12-05&days=2026-12-06',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @ArrayMaxSize(BOOKING_SUMMARY_MAX_DAYS)
  @IsDateString({ strict: true }, { each: true })
  @Matches(regularExpressions.calendarDate, { each: true })
  days?: string[];
}
