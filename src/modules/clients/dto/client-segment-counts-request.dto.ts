import { ApiProperty } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { ClientListFilterDto } from './client-list-filter.dto.js';

/** The list filters without the segment, and the day the segments are counted on. */
export class ClientSegmentCountsRequestDto extends ClientListFilterDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-08',
    description: 'Today of the active location, YYYY-MM-DD: segments and birthdays count from it',
  })
  @IsCalendarDate()
  today: string;
}
