import { ApiProperty, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { PaginationRequestDto } from '../../../../shared/dto/pagination-request.dto.js';
import { ClientHistoryOrderBy } from '../../../../shared/client-history/enums/client-history-order-by.enum.js';
import { IsCalendarDateNotBefore } from '../../../../shared/time/decorators/is-calendar-date-not-before.validator.js';
import { IsCalendarDate } from '../../../../shared/time/decorators/is-calendar-date.validator.js';
import { IsIanaTimezone } from '../../../../shared/time/decorators/is-iana-timezone.validator.js';
import {
  CLIENT_HISTORY_DEFAULT_PAGE_SIZE,
  CLIENT_HISTORY_MAX_PAGE_SIZE,
} from '../constants/client-history.constants.js';

/** Query of a list of the client card history: no export, a page of at most 100 rows. */
export class ClientHistoryRequestDto extends OmitType(PaginationRequestDto, [
  'pageSize',
  'orderBy',
] as const) {
  @ApiProperty({
    type: Number,
    default: CLIENT_HISTORY_DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: CLIENT_HISTORY_MAX_PAGE_SIZE,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(CLIENT_HISTORY_MAX_PAGE_SIZE)
  pageSize: number = CLIENT_HISTORY_DEFAULT_PAGE_SIZE;

  @ApiProperty({
    enum: ClientHistoryOrderBy,
    default: ClientHistoryOrderBy.DATE,
    required: false,
  })
  @IsOptional()
  @IsEnum(ClientHistoryOrderBy)
  orderBy?: ClientHistoryOrderBy;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'Only this location. A location of another brand gives an empty list',
  })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    description:
      'First day (YYYY-MM-DD) in the zone of `timezone`, inclusive. Filters by the date of the row',
  })
  @IsOptional()
  @IsCalendarDate()
  dateFrom?: string;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    description:
      'Last day (YYYY-MM-DD) in the zone of `timezone`, inclusive; not before dateFrom',
  })
  @IsOptional()
  @IsCalendarDate()
  @IsCalendarDateNotBefore('dateFrom')
  dateTo?: string;

  @ApiProperty({
    type: String,
    required: false,
    description:
      'IANA timezone of dateFrom and dateTo; defaults to the zone of the first location of the brand',
  })
  @IsOptional()
  @IsIanaTimezone()
  timezone?: string;
}
