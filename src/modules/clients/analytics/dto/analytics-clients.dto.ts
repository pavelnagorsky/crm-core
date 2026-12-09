import { ApiProperty } from '@nestjs/swagger';
import { WidgetPeriodDto } from '../../../dashboard/dto/widget-period.dto.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { AnalyticsClientCohortDto } from './analytics-client-cohort.dto.js';
import { AnalyticsClientsBucketDto } from './analytics-clients-bucket.dto.js';
import { AnalyticsClientsTilesDto } from './analytics-clients-tiles.dto.js';
import { AnalyticsTopClientDto } from './analytics-top-client.dto.js';

export class AnalyticsClientsDto {
  @ApiProperty({ type: WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: WidgetPeriodDto })
  previousPeriod: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ enum: SeriesGranularity })
  granularity: SeriesGranularity;

  @ApiProperty({ type: AnalyticsClientsTilesDto })
  tiles: AnalyticsClientsTilesDto;

  @ApiProperty({ type: [AnalyticsClientsBucketDto], description: 'New and returning clients per bucket' })
  series: AnalyticsClientsBucketDto[];

  @ApiProperty({ type: [AnalyticsClientCohortDto], description: 'The last 5 months, oldest first' })
  cohorts: AnalyticsClientCohortDto[];

  @ApiProperty({ type: [AnalyticsTopClientDto], description: 'Up to 5 by amount' })
  topClients: AnalyticsTopClientDto[];
}
