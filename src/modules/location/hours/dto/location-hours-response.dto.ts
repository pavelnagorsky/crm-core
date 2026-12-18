import { ApiProperty } from '@nestjs/swagger';
import { LocationHours } from '../interfaces/location-hours.interface.js';
import { HoursDayDto } from './hours-day.dto.js';
import { HoursOverrideResponseDto } from './hours-override-response.dto.js';

export class LocationHoursResponseDto {
  @ApiProperty({ type: () => HoursDayDto, isArray: true, description: 'The usual week; a missing weekday is closed' })
  week: HoursDayDto[];

  @ApiProperty({
    type: () => HoursOverrideResponseDto,
    isArray: true,
    description: 'Every special hours by dateFrom, past ones too',
  })
  overrides: HoursOverrideResponseDto[];

  static from(hours: LocationHours): LocationHoursResponseDto {
    const dto = new LocationHoursResponseDto();
    dto.week = hours.week.map((day) => HoursDayDto.from(day));
    dto.overrides = hours.overrides.map((override) => HoursOverrideResponseDto.from(override));
    return dto;
  }
}
