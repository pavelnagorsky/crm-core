import { ApiProperty } from '@nestjs/swagger';
import { WidgetPeriodDto } from '../../../dashboard/dto/widget-period.dto.js';
import { AnalyticsProductRowDto } from './analytics-product-row.dto.js';
import { AnalyticsProductsTotalsDto } from './analytics-products-totals.dto.js';

export class AnalyticsProductsDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: () => [AnalyticsProductRowDto], description: 'Products sold in the period, revenue first' })
  rows: AnalyticsProductRowDto[];

  @ApiProperty({ type: () => AnalyticsProductsTotalsDto })
  totals: AnalyticsProductsTotalsDto;
}
