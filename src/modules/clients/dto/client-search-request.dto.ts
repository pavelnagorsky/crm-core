import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional, ValidateIf } from 'class-validator';
import { IsPhoneSearch } from '../../../shared/decorators/is-phone-search.decorator.js';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';
import { ClientSearchOrderBy } from '../enums/client-search-order-by.enum.js';
import { ClientSegment } from '../enums/client-segment.enum.js';
import { ClientListFilterDto } from './client-list-filter.dto.js';

export class ClientSearchRequestDto extends IntersectionType(
  PaginationRequestDto,
  ClientListFilterDto,
) {
  @IsPhoneSearch()
  phone?: string;

  @ApiProperty({
    enum: ClientSegment,
    enumName: 'ClientSegment',
    required: false,
    description:
      'List tab. ALL or omitted - everyone. BIRTHDAYS goes with birthdayWindow. Requires today',
  })
  @IsOptional()
  @IsEnum(ClientSegment)
  segment?: ClientSegment;

  @ApiProperty({
    enum: ClientBirthdayWindow,
    enumName: 'ClientBirthdayWindow',
    required: false,
    default: ClientBirthdayWindow.MONTH,
    description:
      'With segment=BIRTHDAYS: WEEK - birthdays in 7 days from today, MONTH - in 30 days, today included. 29 February counts on the 28th in other years',
  })
  @IsOptional()
  @IsEnum(ClientBirthdayWindow)
  birthdayWindow?: ClientBirthdayWindow;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    example: '2026-12-08',
    description:
      'Today of the active location, YYYY-MM-DD. Required with segment; activity.segment, sleepingDays, nextBirthday, age and the birthday order count from it. Without it the UTC date is used',
  })
  @ValidateIf(
    (dto: ClientSearchRequestDto) =>
      dto.segment !== undefined || dto.today !== undefined,
  )
  @IsCalendarDate()
  today?: string;

  @ApiProperty({
    enum: ClientSearchOrderBy,
    required: false,
    description:
      'Default createdAt desc. lastVisitAt, nextBookingAt, spend and birthday put empty values last in both directions; birthday ascending is the nearest birthday from today first',
  })
  @IsOptional()
  @IsEnum(ClientSearchOrderBy)
  declare orderBy?: ClientSearchOrderBy;
}
