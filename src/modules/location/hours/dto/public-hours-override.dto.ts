import { ApiProperty } from '@nestjs/swagger';
import { PublicHoursOverride } from '../interfaces/public-hours-override.interface.js';
import { HoursDayDto } from './hours-day.dto.js';

export class PublicHoursOverrideDto {
  @ApiProperty({ type: String, format: 'date' })
  dateFrom: string;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Inclusive; null - open-ended' })
  dateTo: string | null;

  @ApiProperty({ type: () => HoursDayDto, isArray: true, description: 'Open weekdays; empty - closed on these dates' })
  days: HoursDayDto[];

  static from(override: PublicHoursOverride): PublicHoursOverrideDto {
    const dto = new PublicHoursOverrideDto();
    dto.dateFrom = override.dateFrom;
    dto.dateTo = override.dateTo;
    dto.days = override.days.map((day) => HoursDayDto.from(day));
    return dto;
  }
}
