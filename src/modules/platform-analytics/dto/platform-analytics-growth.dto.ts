import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { GrowthSnapshot } from '../interfaces/growth-snapshot.interface.js';
import { listKey } from '../rules/business-lists.js';
import { PlatformAnalyticsChangeDto } from './platform-analytics-change.dto.js';
import { PlatformAnalyticsJourneyDto } from './platform-analytics-journey.dto.js';
import { PlatformAnalyticsPeriodDto } from './platform-analytics-period.dto.js';
import { PlatformAnalyticsSliceDto } from './platform-analytics-slice.dto.js';
import { PlatformAnalyticsWeekDto } from './platform-analytics-week.dto.js';

export class PlatformAnalyticsGrowthDto {
  @ApiProperty({ type: () => PlatformAnalyticsPeriodDto })
  period: PlatformAnalyticsPeriodDto;

  @ApiProperty({
    type: () => PlatformAnalyticsChangeDto,
    description: 'Without administrators and people of test businesses only',
  })
  registrations: PlatformAnalyticsChangeDto;

  @ApiProperty({ description: 'Of the registrations: by an invitation' })
  invited: number;

  @ApiProperty({ type: () => PlatformAnalyticsChangeDto })
  newBusinesses: PlatformAnalyticsChangeDto;

  @ApiProperty({
    type: () => PlatformAnalyticsChangeDto,
    description: 'Now and right before the period',
  })
  working: PlatformAnalyticsChangeDto;

  @ApiProperty({ description: 'Living businesses' })
  businesses: number;

  @ApiProperty({ description: '«Не продлили» in the period' })
  notRenewed: number;

  @ApiProperty({ type: () => PlatformAnalyticsJourneyDto })
  journey: PlatformAnalyticsJourneyDto;

  @ApiProperty({
    type: () => PlatformAnalyticsWeekDto,
    isArray: true,
    description: 'The last 15 weeks, whatever the period',
  })
  weeks: PlatformAnalyticsWeekDto[];

  @ApiProperty({
    type: () => PlatformAnalyticsSliceDto,
    isArray: true,
    nullable: true,
    description:
      'By TrafficSource, INVITED or NO_DATA; null: nothing worth showing',
  })
  sources: PlatformAnalyticsSliceDto[] | null;

  @ApiProperty({
    type: () => PlatformAnalyticsSliceDto,
    isArray: true,
    nullable: true,
    description: 'By SignUpMethod or NO_DATA; null: nothing worth showing',
  })
  methods: PlatformAnalyticsSliceDto[] | null;

  static fromSnapshot(snapshot: GrowthSnapshot): PlatformAnalyticsGrowthDto {
    const { lists } = snapshot;
    return Object.assign(new PlatformAnalyticsGrowthDto(), {
      period: PlatformAnalyticsPeriodDto.fromRange(snapshot.range),
      registrations: snapshot.registrations,
      invited: snapshot.invited,
      newBusinesses: snapshot.newBusinesses,
      working: snapshot.working,
      businesses: snapshot.businesses,
      notRenewed: snapshot.notRenewed,
      journey: PlatformAnalyticsJourneyDto.fromSnapshot(snapshot),
      weeks: snapshot.weeks.map(({ weekStart }) => ({
        weekStart,
        working: lists[listKey(Metric.WEEK_WORKING, weekStart)].length,
        started: lists[listKey(Metric.WEEK_STARTED, weekStart)].length,
        stopped: lists[listKey(Metric.WEEK_STOPPED, weekStart)].length,
      })),
      sources: snapshot.sources,
      methods: snapshot.methods,
    });
  }
}
