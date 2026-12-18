import { ApiProperty } from '@nestjs/swagger';
import { LocationPublicHours } from '../interfaces/location-public-hours.interface.js';
import { HoursDayDto } from './hours-day.dto.js';
import { PublicHoursOverrideDto } from './public-hours-override.dto.js';

export class LocationPublicHoursDto {
  @ApiProperty({ type: () => HoursDayDto, isArray: true, description: 'The usual week; a missing weekday is closed' })
  week: HoursDayDto[];

  @ApiProperty({
    type: () => PublicHoursOverrideDto,
    isArray: true,
    description: 'Special hours that touch the booking window, by dateFrom',
  })
  overrides: PublicHoursOverrideDto[];

  static from(hours: LocationPublicHours): LocationPublicHoursDto {
    const dto = new LocationPublicHoursDto();
    dto.week = hours.week.map((day) => HoursDayDto.from(day));
    dto.overrides = hours.overrides.map((override) => PublicHoursOverrideDto.from(override));
    return dto;
  }
}
