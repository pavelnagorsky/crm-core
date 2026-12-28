import { ApiProperty } from '@nestjs/swagger';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AnalyticsLeadList } from '../enums/analytics-lead-list.enum.js';
import { AnalyticsLists } from '../interfaces/analytics-lists.type.js';
import { UsageSnapshot } from '../interfaces/usage-snapshot.interface.js';
import { PlatformAnalyticsActiveBusinessDto } from './platform-analytics-active-business.dto.js';
import { PlatformAnalyticsFeatureDto } from './platform-analytics-feature.dto.js';
import { PlatformAnalyticsLeadDto } from './platform-analytics-lead.dto.js';
import { PlatformAnalyticsPeriodDto } from './platform-analytics-period.dto.js';

export class PlatformAnalyticsUsageDto {
  @ApiProperty({ type: () => PlatformAnalyticsPeriodDto })
  period: PlatformAnalyticsPeriodDto;

  @ApiProperty({ description: 'Working businesses: the base of `features`' })
  working: number;

  @ApiProperty({
    type: () => PlatformAnalyticsLeadDto,
    isArray: true,
    description: '«Где дожать» today, whatever the period',
  })
  leads: PlatformAnalyticsLeadDto[];

  @ApiProperty({
    type: () => PlatformAnalyticsActiveBusinessDto,
    isArray: true,
    description: 'The 5 with the most bookings in the period',
  })
  mostActive: PlatformAnalyticsActiveBusinessDto[];

  @ApiProperty({
    type: () => PlatformAnalyticsFeatureDto,
    isArray: true,
    description: 'Every feature, the most used first',
  })
  features: PlatformAnalyticsFeatureDto[];

  static of({
    snapshot,
    leads,
    mostActive,
  }: {
    snapshot: UsageSnapshot;
    leads: AnalyticsLists;
    mostActive: { business: PlatformBusinessRow; bookings: number }[];
  }): PlatformAnalyticsUsageDto {
    return Object.assign(new PlatformAnalyticsUsageDto(), {
      period: PlatformAnalyticsPeriodDto.fromRange(snapshot.range),
      working: snapshot.working,
      leads: Object.values(AnalyticsLeadList).map((list) => ({
        list,
        count: leads[list].length,
      })),
      mostActive: mostActive.map(({ business, bookings }) => ({
        business: PlatformBusinessDto.fromRow(business),
        bookings,
      })),
      features: snapshot.features,
    });
  }
}
