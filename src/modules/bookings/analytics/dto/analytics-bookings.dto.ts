import { ApiProperty } from '@nestjs/swagger';
import { WidgetPeriodDto } from '../../../dashboard/dto/widget-period.dto.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { AnalyticsBookingChannelsDto } from './analytics-booking-channels.dto.js';
import { AnalyticsBookingsDayDto } from './analytics-bookings-day.dto.js';
import { AnalyticsBookingsTilesDto } from './analytics-bookings-tiles.dto.js';
import { AnalyticsCancellationsDto } from './analytics-cancellations.dto.js';
import { AnalyticsLeadTimeDto } from './analytics-lead-time.dto.js';
import { AnalyticsNoShowClientDto } from './analytics-no-show-client.dto.js';

export class AnalyticsBookingsDto {
  @ApiProperty({ type: WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: WidgetPeriodDto })
  previousPeriod: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ enum: SeriesGranularity })
  granularity: SeriesGranularity;

  @ApiProperty({ type: AnalyticsBookingsTilesDto })
  tiles: AnalyticsBookingsTilesDto;

  @ApiProperty({ type: [AnalyticsBookingsDayDto], description: 'One entry per bucket of the period, by visit time' })
  daily: AnalyticsBookingsDayDto[];

  @ApiProperty({ type: AnalyticsBookingChannelsDto })
  channels: AnalyticsBookingChannelsDto;

  @ApiProperty({ type: AnalyticsLeadTimeDto })
  leadTime: AnalyticsLeadTimeDto;

  @ApiProperty({ type: AnalyticsCancellationsDto })
  cancellations: AnalyticsCancellationsDto;

  @ApiProperty({ type: [AnalyticsNoShowClientDto], description: 'Up to 5, most no-shows first' })
  noShowClients: AnalyticsNoShowClientDto[];
}
