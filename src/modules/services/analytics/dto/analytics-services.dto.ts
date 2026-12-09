import { ApiProperty } from '@nestjs/swagger';
import { WidgetPeriodDto } from '../../../dashboard/dto/widget-period.dto.js';
import { AnalyticsIdleServicesDto } from './analytics-idle-services.dto.js';
import { AnalyticsServiceCategoryDto } from './analytics-service-category.dto.js';
import { AnalyticsServiceRowDto } from './analytics-service-row.dto.js';
import { AnalyticsServicesTilesDto } from './analytics-services-tiles.dto.js';

export class AnalyticsServicesDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: () => WidgetPeriodDto })
  previousPeriod: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: () => AnalyticsServicesTilesDto })
  tiles: AnalyticsServicesTilesDto;

  @ApiProperty({ type: () => [AnalyticsServiceCategoryDto], description: 'Revenue first' })
  categories: AnalyticsServiceCategoryDto[];

  @ApiProperty({ type: () => [AnalyticsServiceRowDto], description: 'Revenue first' })
  services: AnalyticsServiceRowDto[];

  @ApiProperty({ type: () => AnalyticsIdleServicesDto })
  idle: AnalyticsIdleServicesDto;
}
