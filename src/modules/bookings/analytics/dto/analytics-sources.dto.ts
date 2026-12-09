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

  @ApiProperty({ type: () => [AnalyticsFunnelStepDto], description: 'From the page view to the visit' })
  funnel: AnalyticsFunnelStepDto[];

  @ApiProperty({ type: () => [AnalyticsSourceRowDto], description: 'Revenue first' })
  sources: AnalyticsSourceRowDto[];

  @ApiProperty({ type: () => AnalyticsSourceRowDto, description: 'All sources together' })
  totals: AnalyticsSourceRowDto;

  @ApiProperty({ type: Number, description: 'Bookings from a direct visit or without a source' })
  untaggedBookings: number;
}
