import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsCalendarDateNotBefore } from '../../../shared/time/decorators/is-calendar-date-not-before.validator.js';
import { IsCalendarDateWithin } from '../../../shared/time/decorators/is-calendar-date-within.validator.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import {
  PUBLIC_SLOT_PAGE_DAYS,
  PUBLIC_SLOT_RANGE_MAX_DAYS,
} from '../../calendar/constants/slot-limits.constants.js';

/** `from` of a page of the online schedule (slots, group sessions). */
export function PublicPageFrom(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'date',
      required: false,
      example: '2026-12-07',
      description: `First local date of the page (YYYY-MM-DD in the location timezone), inclusive. Without from and to the page is the first ${PUBLIC_SLOT_PAGE_DAYS} days from today; with only one of them the page is ${PUBLIC_SLOT_PAGE_DAYS} days long. The page is clamped to the advance-booking window (from today to today + advanceBookingWindowDays - 1); a page outside it is empty.`,
    }),
    IsOptional(),
    IsCalendarDate(),
  );
}

/** `to` of the same page; its DTO has `from`. */
export function PublicPageTo(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'date',
      required: false,
      example: '2026-12-20',
      description: `Last local date of the page, inclusive. Not before from; from..to at most ${PUBLIC_SLOT_RANGE_MAX_DAYS} days (400 VALIDATION_ERROR).`,
    }),
    IsOptional(),
    IsCalendarDate(),
    IsCalendarDateNotBefore('from'),
    IsCalendarDateWithin('from', PUBLIC_SLOT_RANGE_MAX_DAYS),
  );
}
