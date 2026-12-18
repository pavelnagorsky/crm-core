import { ApiProperty } from '@nestjs/swagger';
import { HoursOverride } from '../interfaces/hours-override.interface.js';
import { HoursDayDto } from './hours-day.dto.js';

export class HoursOverrideResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'date' })
  dateFrom: string;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Inclusive; null - open-ended' })
  dateTo: string | null;

  @ApiProperty({ type: String, nullable: true })
  label: string | null;

  @ApiProperty({ type: () => HoursDayDto, isArray: true, description: 'Open weekdays; empty - closed all the time' })
  days: HoursDayDto[];

  static from(override: HoursOverride): HoursOverrideResponseDto {
    const dto = new HoursOverrideResponseDto();
    dto.id = override.id;
    dto.dateFrom = override.dateFrom;
    dto.dateTo = override.dateTo;
    dto.label = override.label;
    dto.days = override.days.map((day) => HoursDayDto.from(day));
    return dto;
  }
}
