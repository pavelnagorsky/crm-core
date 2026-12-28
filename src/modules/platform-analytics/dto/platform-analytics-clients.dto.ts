import { ApiProperty } from '@nestjs/swagger';
import { ClientsSnapshot } from '../interfaces/clients-snapshot.interface.js';
import { PlatformAnalyticsBusinessTypeDto } from './platform-analytics-business-type.dto.js';
import { PlatformAnalyticsPeriodDto } from './platform-analytics-period.dto.js';
import { PlatformAnalyticsSliceDto } from './platform-analytics-slice.dto.js';

/** Living businesses, each once: the kind and the city are of its earliest location. */
export class PlatformAnalyticsClientsDto {
  @ApiProperty({ type: () => PlatformAnalyticsPeriodDto })
  period: PlatformAnalyticsPeriodDto;

  @ApiProperty()
  businesses: number;

  @ApiProperty({
    type: () => PlatformAnalyticsBusinessTypeDto,
    isArray: true,
    description: 'The most numerous first',
  })
  types: PlatformAnalyticsBusinessTypeDto[];

  @ApiProperty({
    type: () => PlatformAnalyticsSliceDto,
    isArray: true,
    nullable: true,
    description:
      'ONE, FROM_2_TO_5, FROM_6_TO_10, MORE_THAN_10; null: nothing worth showing',
  })
  teamSizes: PlatformAnalyticsSliceDto[] | null;

  @ApiProperty({
    type: () => PlatformAnalyticsSliceDto,
    isArray: true,
    nullable: true,
    description: 'ONE, TWO_OR_MORE, NO_DATA; null: nothing worth showing',
  })
  locations: PlatformAnalyticsSliceDto[] | null;

  @ApiProperty({
    type: () => PlatformAnalyticsSliceDto,
    isArray: true,
    nullable: true,
    description:
      'The 5 biggest by name, then OTHER and NO_DATA; null: nothing worth showing',
  })
  cities: PlatformAnalyticsSliceDto[] | null;

  static fromSnapshot(snapshot: ClientsSnapshot): PlatformAnalyticsClientsDto {
    const { businesses, types, teamSizes, locations, cities } = snapshot;
    return Object.assign(new PlatformAnalyticsClientsDto(), {
      period: PlatformAnalyticsPeriodDto.fromRange(snapshot.range),
      businesses,
      types,
      teamSizes,
      locations,
      cities,
    });
  }
}
