import { ApiProperty } from '@nestjs/swagger';
import { WidgetPeriodDto } from '../../../dashboard/dto/widget-period.dto.js';
import { AnalyticsFunnelStepDto } from './analytics-funnel-step.dto.js';
import { AnalyticsSourceRowDto } from './analytics-source-row.dto.js';
import { AnalyticsSourcesTilesDto } from './analytics-sources-tiles.dto.js';

export class AnalyticsSourcesDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: () => WidgetPeriodDto })
  previousPeriod: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: () => AnalyticsSourcesTilesDto })
  tiles: AnalyticsSourcesTilesDto;

  @ApiProperty({
    type: () => [AnalyticsFunnelStepDto],
    description:
      'From the page view to the visit; bookings of the Telegram bot are not here',
  })
  funnel: AnalyticsFunnelStepDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-11T09:00:00.000Z',
    description:
      'The first hour the pages counted a service or time pick (UTC). The select steps are null for a period that ends before it; a period that starts before it counts them only from it. Null before any pick.',
  })
  funnelStepsSince: string | null;

  @ApiProperty({
    type: () => [AnalyticsSourceRowDto],
    description: 'Revenue first',
  })
  sources: AnalyticsSourceRowDto[];

  @ApiProperty({
    type: () => AnalyticsSourceRowDto,
    description: 'All sources together',
  })
  totals: AnalyticsSourceRowDto;

  @ApiProperty({
    type: Number,
    description: 'Bookings from a direct visit or without a source',
  })
  untaggedBookings: number;
}
