import { ApiProperty } from '@nestjs/swagger';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { AnalyticsBookingsSummaryDto } from './analytics-bookings-summary.dto.js';
import { AnalyticsOccupancyHeatmapDto } from './analytics-occupancy-heatmap.dto.js';
import { AnalyticsOverviewKpisDto } from './analytics-overview-kpis.dto.js';
import { AnalyticsRevenueKindDto } from './analytics-revenue-kind.dto.js';
import { WidgetPeriodDto } from './widget-period.dto.js';

export class AnalyticsOverviewDto {
  @ApiProperty({ type: WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: WidgetPeriodDto })
  previousPeriod: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ enum: SeriesGranularity })
  granularity: SeriesGranularity;

  @ApiProperty({ type: AnalyticsOverviewKpisDto })
  kpis: AnalyticsOverviewKpisDto;

  @ApiProperty({ type: AnalyticsBookingsSummaryDto })
  bookings: AnalyticsBookingsSummaryDto;

  @ApiProperty({ type: [AnalyticsRevenueKindDto] })
  revenueByKind: AnalyticsRevenueKindDto[];

  @ApiProperty({ type: AnalyticsOccupancyHeatmapDto })
  occupancyHeatmap: AnalyticsOccupancyHeatmapDto;
}
